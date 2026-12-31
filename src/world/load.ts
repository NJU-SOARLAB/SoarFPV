import { AssetError } from '../ui/errors'
import { hasDEM, registerDEM, type Locale } from './terrain'

export async function loadDEM(place: Locale) {
  if (!place.dem || hasDEM(place.id)) return
  try {
    await download(place)
  } catch (cause) {
    throw new AssetError(cause)
  }
}
async function download(place: Locale) {
  const response = await fetch('./dem/' + place.id + '.gz')
  if (!response.ok || !response.body) throw new Error('地形下载失败，请重试')
  // Some static servers assign Content-Encoding to .gz. The browser already
  // decoded those responses. Inspect the gzip header, not the URL.
  const bytes = new Uint8Array(await response.arrayBuffer())
  const data =
    bytes[0] === 31 && bytes[1] === 139
      ? new Uint8Array(
          await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
        )
      : bytes
  registerDEM(place.id, data)
}
