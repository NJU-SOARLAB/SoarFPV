import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { registerDEM, places } from '../src/world/terrain'

export function loadDEM(root: string) {
  for (const place of places)
    if (place.dem) registerDEM(place.id, gunzipSync(readFileSync(root + '/dem/' + place.id + '.gz')))
}
