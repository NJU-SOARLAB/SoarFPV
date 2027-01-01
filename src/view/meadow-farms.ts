import { CanvasTexture, SRGBColorSpace } from 'three/webgpu'
import { random } from '../sim/math'
import { meadowThermals } from '../world/meadow'

// One georeferenced crop map shared by both terrain LODs. Drawing at load
// lets normal mip filtering integrate fine drill lines on oblique approaches.
export function farmland(size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  const rng = random(3715)
  g.translate(size / 2, size / 2)
  g.scale(size / 5120, size / 5120)
  g.fillStyle = '#6d8244'
  g.fillRect(-2560, -2560, 5120, 5120)
  g.lineJoin = 'round'
  type Point = [number, number]
  // Shared boundaries follow two valley roads. Long narrow strips give
  // way to broad hay fields near the centre of the valley.
  const columns = [
    -2710, -2175, -1730, -1465, -1090, -870, -625, -390, -178, 162, 320, 544, 740, 923, 1220, 1500, 2110, 2720,
  ]
  const rows = [
    -2700, -2220, -1710, -1310, -1090, -835, -688, -412, -177, 55, 237, 345, 675, 960, 1230, 1410, 1740, 2070, 2700,
  ]
  const survey: Point[][] = rows.map((z) =>
    columns.map((x) => [
      x + 57 * Math.sin(z / 414 + x / 570) + 38 * (rng() - 0.5),
      z + 58 * Math.sin(x / 324 + z / 541) + 25 * (rng() - 0.5),
    ]),
  )
  const crops = [
    '#7c9147',
    '#8c994f',
    '#657e4a',
    '#b5a664',
    '#67794a',
    '#a3a657',
    '#7a8147',
    '#929d58',
    '#71864c',
    '#53733f',
    '#c4a367',
  ]
  const stroke = (path: Path2D, ink: string, thickness: number) => {
    g.lineWidth = thickness
    g.strokeStyle = ink
    g.stroke(path)
  }
  for (let j = 0; j < rows.length - 1; j++) {
    for (let i = 0; i < columns.length - 1; i++) {
      const [a, b, c, d] = [survey[j][i], survey[j][i + 1], survey[j + 1][i + 1], survey[j + 1][i]]
      const field = new Path2D()
      field.moveTo(...a)
      for (const p of [b, c, d]) field.lineTo(...p)
      field.closePath()
      const dry = meadowThermals.some(([x, z]) =>
        g.isPointInPath(field, size * (0.5 + x / 5120), size * (0.5 + z / 5120)),
      )
      g.fillStyle = dry ? '#c2a155' : crops[Math.floor(rng() * crops.length)]
      g.fill(field)
      g.save()
      g.clip(field)
      g.translate(a[0], a[1])
      const along = rng() > 0.52 ? b : d
      g.rotate(Math.atan2(along[1] - a[1], along[0] - a[0]))
      const span = Math.hypot(c[0] - a[0], c[1] - a[1]) + 150
      const step = 7 + 6 * rng()
      for (let y = -span; y < span; y += step) {
        g.fillStyle = rng() > 0.5 ? 'rgba(239,223,138,.062)' : 'rgba(41,63,21,.095)'
        g.fillRect(-span, y, span * 2, step)
      }
      // Paired wheel marks on each tramline.
      g.fillStyle = 'rgba(71,58,33,.24)'
      const pitch = 22 + 10 * rng()
      for (let y = -span; y < span; y += pitch) {
        g.fillRect(-span, y, 2 * span, 1.15)
        g.fillRect(-span, y + 3, 2 * span, 0.85)
      }
      g.restore()
      stroke(field, 'rgba(36,53,21,.5)', 4.5)
      stroke(field, 'rgba(212,197,144,.46)', 1.38)
    }
  }
  function lane(points: Point[]) {
    const path = new Path2D()
    path.moveTo(...points[0])
    for (const p of points.slice(1)) path.lineTo(...p)
    stroke(path, '#5d6a35', 14)
    stroke(path, '#a19675', 7.3)
    stroke(path, '#847e6a', 4.2)
  }
  lane(survey.map((r) => r[10]))
  lane(survey[6])
  lane(survey[12])
  // The western lane bends along a broad green verge. Variable width
  // swathes and isolated dark patches break up the field boundaries.
  const path = new Path2D()
  const west = (z: number) => -596 + 103 * Math.sin(z / 327 - 0.65) + 59 * Math.sin(z / 167) + 23 * Math.sin(z / 83)
  for (let z = -2580; z <= 2580; z += 4) {
    const x = west(z)
    path.lineTo(x, z)
    g.fillStyle = z % 12 ? '#687840' : '#596538'
    g.beginPath()
    g.arc(x + 7 * (rng() - 0.5), z, 11 + 7 * rng() + 9 * Math.cos(z / 62), 0, 2 * Math.PI)
    g.fill()
  }
  stroke(path, '#48552a', 13)
  stroke(path, '#ae9872', 6)
  stroke(path, '#867455', 3)
  // A clipped, mown airfield surrounded by uncut grass. These are colour
  // changes only. The west side is uninterrupted level turf for landings.
  g.fillStyle = '#748145'
  g.beginPath()
  g.moveTo(-128, -438)
  g.lineTo(138, -438)
  g.lineTo(151, 329)
  g.lineTo(96, 424)
  g.lineTo(-113, 424)
  g.lineTo(-142, -97)
  g.fill()
  g.fillStyle = '#7e9046'
  g.fillRect(-84, -361, 120, 722)
  g.fillStyle = '#92a35a'
  g.fillRect(-62, -265, 39, 530)
  g.fillStyle = '#687f42'
  for (const x of [-70, -21, 15]) g.fillRect(x, -320, 4, 640)
  lane([[86, 112], [153, 112], survey[9][10]])
  const map = new CanvasTexture(canvas)
  map.name = 'Meridian farmland'
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}
