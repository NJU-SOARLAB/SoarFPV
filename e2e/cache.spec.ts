import { test, expect } from '@playwright/test'

test('only public build files are served, with negotiated compression and conditional requests', async ({
  request,
}) => {
  const page = await request.get('./')
  expect(page.status()).toBe(200)
  const html = await page.text()
  const script = html.match(/src="([^"]+\.js)"/)?.[1]
  expect(script).toBeTruthy()
  const js = await request.get(script!, { headers: { 'Accept-Encoding': 'br' } })
  expect(js.headers()['content-encoding']).toBe('br')
  expect(js.headers()['cache-control']).toContain('immutable')
  const asset = await request.get('./models/volt.glb', { headers: { 'Accept-Encoding': 'br,gzip' } })
  expect(asset.status()).toBe(200)
  expect(asset.headers()['content-encoding']).toBe('br')
  expect((await asset.body()).subarray(0, 4).toString()).toBe('glTF')
  const cached = await request.get('./models/volt.glb', {
    headers: { 'If-None-Match': asset.headers().etag, 'Accept-Encoding': 'br,gzip' },
  })
  expect(cached.status()).toBe(304)
  expect((await cached.body()).length).toBe(0)
  const identity = await request.head('./models/volt.glb', { headers: { 'Accept-Encoding': 'identity' } })
  expect(identity.status()).toBe(200)
  expect(identity.headers().etag).not.toEqual(asset.headers().etag)
  for (const path of [
    './catalog.json',
    './src/main.ts',
    './server.mjs',
    './models/volt.glb.br',
    './%2e%2e%2fcatalog.json',
  ]) {
    expect((await request.get(path)).status(), path).toBe(404)
  }
  expect((await request.post('./healthz')).status()).toBe(405)
})
