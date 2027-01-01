// Build two standalone inspection pages. These have no dependencies on
// the game client, a service, or each other. Never preload them for flight.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

async function page(name) {
  const url = new URL('./review/' + name + '.html', import.meta.url)
  let html = (await readFile(url, 'utf8')).replaceAll('\r\n', '\n')
  if (name === 'compare') {
    const references = [...new Set(html.match(/\.\.\/\.\.\/docs\/(?:images|scenery)\/[a-z0-9-]+\.webp/g))]
    if (!references.length) throw Error('Missing comparison images')
    for (const path of references) {
      const image = await readFile(new URL(path, url))
      html = html.replaceAll(path, 'data:image/webp;base64,' + image.toString('base64'))
    }
    if (html.includes('../../docs/')) throw Error('Unpacked comparison asset')
  }
  const scripts = [...html.matchAll(/<script>([\s\S]+?)<\/script>/g)]
  if (scripts.length !== 1) throw Error('Expected one local script')
  const digest = createHash('sha256').update(scripts[0][1]).digest('base64')
  return html.replace("script-src 'unsafe-inline'", "script-src 'sha256-" + digest + "'")
}
export async function reviewPages(output) {
  await mkdir(output, { recursive: true })
  for (const name of ['reports', 'compare']) await writeFile(join(output, name + '.html'), await page(name))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await reviewPages('build/review')
