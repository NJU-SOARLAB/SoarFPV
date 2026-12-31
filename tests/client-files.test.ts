import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodingFor } from '../server/client-files'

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
