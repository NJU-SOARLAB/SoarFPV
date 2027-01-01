import { AssetError } from '../ui/errors'
import { hasGround, hasDEM, horizonSize, registerDEM, type Locale } from './terrain'

const sunlight = new Map<string, Uint8Array>()
export function horizon(place: Locale) {
  const bytes = sunlight.get(place.id)
  if (!bytes) throw new Error('Terrain lighting is not loaded')
  return bytes
}

// The collision grid and its independent daylight texture can download in
// parallel with the flight code. Only completed, validated assets are kept.
export async function loadTerrain(place: Locale) {
  if (!hasGround(place)) return
  const tasks: Promise<void>[] = []
  if (place.dem) tasks.push(loadElevation(place))
  if (!sunlight.has(place.id))
    tasks.push(
      download('light', place.id).then((data) => {
        if (data.length !== horizonSize * horizonSize) throw new Error('Invalid terrain lighting')
        sunlight.set(place.id, data)
      }),
    )
  try {
    await Promise.all(tasks)
  } catch (cause) {
    throw new AssetError(cause)
  }
}
// The room worker needs the same collision heights, without loading lighting or textures.
export async function loadElevation(place: Locale, root = './') {
  if (place.dem && !hasDEM(place.id)) registerDEM(place.id, await download('dem', place.id, root))
}
export async function loadVolume() {
  const bytes = await download('sky', 'cumulus')
  if (bytes.byteLength !== 96 * 64 * 96 * 8 * 2) throw new AssetError(new Error('Invalid cloud volume'))
  return bytes
}
async function download(folder: string, id: string, root = './') {
  const response = await fetch(root + folder + '/' + id + '.gz')
  if (!response.ok || !response.body) throw new Error('地形下载失败，请重试')
  // Some static servers assign Content-Encoding to .gz. The browser already
  // decoded those responses. Inspect the gzip header, not the URL.
  const bytes = new Uint8Array(await response.arrayBuffer())
  return bytes[0] === 31 && bytes[1] === 139
    ? new Uint8Array(
        await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
      )
    : bytes
}
