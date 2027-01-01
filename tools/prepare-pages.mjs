// The Pages artifact contains the browser client only. Nothing under server/,
// build/ or .git can be reached through the published directory.
import { copyFile, readFile, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { reviewPages } from './review-pages.mjs'

const output = 'dist/pages'
const site = 'https://www.soar-lab.org/SoarFPV/'
const revision = process.env.GITHUB_SHA
if (revision && !/^[a-f0-9]{40}$/.test(revision)) throw Error('Bad build revision')
const index = join(output, 'index.html')
const html = await readFile(index, 'utf8')
if (!html.includes('src="./assets/') || !html.includes('href="./mark.svg"'))
  throw Error('The Pages client must use relative asset URLs')
const description =
  'Fly FPV quads, camera drones, VTOLs, planes and 3D helicopters in WebGPU. Train, race and dogfight online. 免费在线飞行模拟器，支持穿越机、航拍和科研无人机、垂起固定翼与 3D 直升机。'
await writeFile(
  index,
  html.replace(
    '</head>',
    `  <meta name="description" content="${description}">
    <meta name="referrer" content="strict-origin-when-cross-origin">
    <link rel="canonical" href="${site}">
    <link rel="license" href="./LICENSE.txt">
    <meta property="og:type" content="website">
    <meta property="og:title" content="SoarFPV · SOARLAB">
    <meta property="og:url" content="${site}">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${site}art/cover.webp">
    <meta name="twitter:card" content="summary_large_image">
  </head>`,
  ),
)
const sources = 'https://github.com/NJU-SOARLAB/SoarFPV/tree/' + (revision || 'main')
await Promise.all([
  reviewPages(output),
  copyFile('LICENSE', join(output, 'LICENSE.txt')),
  writeFile(join(output, 'SOURCE.txt'), 'SoarFPV · GPL-3.0-only\n' + sources + '\nSee LICENSE.txt and NOTICE.txt\n'),
  writeFile(join(output, '.nojekyll'), ''),
])
const files = await readdir(output, { recursive: true, withFileTypes: true })
for (const file of files) {
  if (
    file.isSymbolicLink() ||
    (file.name.startsWith('.') && file.name !== '.nojekyll') ||
    file.name.endsWith('.map')
  )
    throw Error('Unexpected public file: ' + file.name)
}
if (!files.some((file) => file.name.startsWith('room-worker-'))) throw Error('Room worker is missing')
console.log('Pages client ready', files.filter((f) => f.isFile()).length, 'files')
