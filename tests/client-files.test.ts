import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clientFiles, encodingFor } from '../server/client-files'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('precompressed static assets respect client quality factors and available encodings', () => {
  const entry = { br: 436, gzip: 495, size: 1000, digest: 'test' }
  assert.equal(encodingFor('gzip, br, zstd', entry), 'br')
  assert.equal(encodingFor('br;q=0, gzip', entry), 'gzip')
  assert.equal(encodingFor('gzip;q=.8, br;q=.23', entry), 'gzip')
  assert.equal(encodingFor('gzip;q=0, br;q=0', entry), undefined)
  assert.equal(encodingFor('br,gzip', { ...entry, br: undefined }), 'gzip')
  assert.equal(encodingFor('', entry), undefined)
  assert.equal(encodingFor('br,gzip', { ...entry, gzip: undefined, br: undefined }), undefined)
})

test('the game origin serves exact KTX2 ranges and honors validators without widening the manifest', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fpv-bytes-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = join(dir, 'client')
  const key = 'regions/map.ktx2'
  await mkdir(join(root, 'regions'), { recursive: true })
  await writeFile(join(root, key), 'abcdefghijklmnop')
  await writeFile(join(dir, 'catalog.json'), JSON.stringify({ [key]: { digest: 'valid', size: 16 } }))
  const files = clientFiles(root)
  const server = createServer((req, res) => files(req, res, req.url?.slice(1) ?? ''))
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const port = server.address()
  assert.ok(port && typeof port === 'object')
  const base = 'http://127.0.0.1:' + port.port + '/'
  const get = (range: string, headers: Record<string, string> = {}, method = 'GET') =>
    fetch(base + key, { method, headers: { Range: range, ...headers } })
  const res = await get('bytes=0-3')
  assert.equal(res.status, 206)
  assert.equal(res.headers.get('Accept-Ranges'), 'bytes')
  assert.equal(res.headers.get('Content-Range'), 'bytes 0-3/16')
  assert.equal(res.headers.get('Content-Length'), '4')
  assert.equal(res.headers.get('Content-Type'), 'image/ktx2')
  const tag = res.headers.get('ETag')!
  assert.equal(tag, '"valid-raw"')
  assert.equal(await res.text(), 'abcd')
  assert.equal(await (await get('bytes=4-', { 'If-Range': tag })).text(), 'efghijklmnop')
  assert.equal(await (await get('bytes=-4')).text(), 'mnop')
  assert.equal(await (await get('bytes=14-99999')).text(), 'op')
  assert.equal((await get('bytes=0-3', { 'If-None-Match': tag })).status, 304)
  assert.equal((await get('bytes=0-3', {}, 'HEAD')).status, 200)
  for (const request of [get('bytes=0-1', { 'If-Range': '"stale"' }), get('bytes=5-6,9-10'), get('bytes=-')]) {
    const response = await request
    assert.equal(response.status, 200)
    assert.equal(await response.text(), 'abcdefghijklmnop')
  }
  for (const interval of ['16-', '-0', '99999999999999999999-', '10-9']) {
    const invalid = await get('bytes=' + interval)
    assert.equal(invalid.status, 416)
    assert.equal(invalid.headers.get('Content-Range'), 'bytes */16')
    assert.equal(await invalid.text(), '')
  }
  assert.equal((await fetch(base + 'regions/missing.ktx2', { headers: { Range: 'bytes=1-' } })).status, 404)
})
