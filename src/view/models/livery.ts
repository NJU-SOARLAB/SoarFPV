import * as T from 'three'
import type { Wing, Heli } from '../../sim/fleet'
import { random } from '../../sim/math'

type Pen = CanvasRenderingContext2D
const ink = '#132534',
  pearl = '#ebeff1',
  detail = '#333d47',
  safety = '#f2482c'
function surface(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d')!
}
function finish(ctx: Pen, roughness: number) {
  const map = new T.CanvasTexture(ctx.canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return new T.MeshStandardMaterial({ map, roughness, metalness: 0.135, side: T.DoubleSide })
}
function shape(ctx: Pen, c: string, ...pts: number[]) {
  ctx.fillStyle = c
  ctx.beginPath()
  for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1])
  ctx.closePath()
  ctx.fill()
}
function label(
  ctx: Pen,
  text: string,
  x: number,
  y: number,
  color: string,
  sz: number,
  maxWidth: number,
  slant = true,
) {
  ctx.font = (slant ? 'italic ' : '') + '900 ' + sz + 'px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(text, x, y, maxWidth)
}
function seam(ctx: Pen, x1: number, y1: number, x2: number, y2: number, spacing: number) {
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.lineWidth = 1.4
  ctx.strokeStyle = 'rgba(18,28,40,.38)'
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x1, y1 + 0.9)
  ctx.lineTo(x2, y2 + 0.9)
  ctx.lineWidth = 0.69
  ctx.strokeStyle = '#ffffff8a'
  ctx.stroke()
  const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / spacing)
  for (let i = 0; i < n; i++) {
    const x = x1 + ((i + 0.5) * (x2 - x1)) / n,
      y = y1 + ((i + 0.5) * (y2 - y1)) / n
    ctx.beginPath()
    ctx.arc(x + 2.8, y + 2.8, 1.44, 0, Math.PI * 2)
    ctx.fillStyle = '#151e2984'
    ctx.fill()
  }
}

// A full span, both faces, including the moving control surfaces. Stations
// are mapped along the real tapered chord so markings don't float or clip.
export function wings(f: Wing, accent: string) {
  const ctx = surface(2048, 768)
  const sport = f.id === 'pattern',
    jet = f.engine === 'jet',
    prop = f.engine === 'prop'
  const rng = random(7022)
  const name = f.name.split(' ')[0]
  for (const side of [-1, 1])
    for (const underside of [false, true]) {
      ctx.save()
      ctx.translate(1024, underside ? 768 : 0)
      ctx.scale(side, underside ? -1 : 1)
      ctx.fillStyle = underside ? (jet ? '#707d85' : pearl) : jet ? '#bbc8d1' : pearl
      ctx.fillRect(0, 0, 1024, 384)
      const dark = jet ? '#203044' : ink
      const edge = sport ? 287 : prop ? 134 : 193
      if (underside) {
        for (const x of [267, 498, 729]) {
          ctx.fillStyle = x === 267 ? accent : dark
          ctx.fillRect(x, 0, 103, 384)
        }
        ctx.fillStyle = accent
        ctx.fillRect(876, 0, 149, 384)
      } else {
        shape(ctx, accent, 0, 0, edge + 118, 0, edge + 40, 168, edge, 368, 0, 384)
        shape(ctx, dark, edge + 131, 0, edge + 160, 0, edge + 67, 171, edge + 4, 384, edge - 18, 384, edge + 43, 162)
        shape(ctx, dark, prop ? 690 : 570, 0, 1030, 0, 1030, 384, prop ? 828 : 883, 384)
        shape(ctx, accent, prop ? 724 : 629, 0, 1030, 0, 1030, 384, prop ? 856 : 892, 384)
        shape(ctx, pearl, 851, 0, 891, 0, 1011, 292, 1000, 326)
        shape(ctx, dark, 0, 300, 450, 332, 827, 299, 842, 343, 181, 384, 0, 384)
        shape(ctx, accent, 0, 332, 251, 369, 772, 341, 917, 359, 1024, 356, 1024, 384, 0, 384)
        if (sport) {
          shape(ctx, dark, 205, 81, 730, 39, 860, 124, 603, 97, 243, 225)
          shape(ctx, accent, 246, 121, 665, 63, 837, 124, 522, 107, 238, 272)
          shape(ctx, pearl, 363, 117, 753, 102, 826, 246, 374, 281)
        }
      }
      const boundaries = prop ? [139, 304, 729, 966] : [130, 267, 446, 552, 748, 871, 945]
      for (const x of boundaries) seam(ctx, x, 0, x - 6, 292, 17)
      seam(ctx, 143, 291, 1000, 291, 21)
      if (!prop) {
        for (const t of [61, 202]) seam(ctx, 86, t, 991, t + 19, 14)
        for (let k = 0; k < 19; k++) {
          ctx.fillStyle = '#656f788a'
          ctx.fillRect(305 + (k % 10) * 4.7, 195 + Math.floor(k / 10) * 26, 2.4, 18)
        }
      }
      for (const x of [212, 501, 946]) {
        const y = 243
        ctx.fillStyle = '#1d273b18'
        ctx.strokeStyle = '#1b2a3863'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.roundRect(x - 21, y - 20, 42, 40, 5)
        ctx.fill()
        ctx.stroke()
        for (const i of [-1, 1])
          for (const j of [-1, 1]) {
            ctx.fillStyle = detail
            ctx.fillRect(x + i * 16 - 1, y + j * 14 - 1, 2, 2)
          }
      }
      for (const x of [126, 722]) {
        ctx.fillStyle = '#f5d04c'
        ctx.fillRect(x, 238, 27, 10)
        for (let k = 0; k < 4; k++)
          shape(ctx, detail, x + 7 * k, 248, x + 7 * k + 4, 238, x + 7 * k + 7, 238, x + 7 * k + 3, 248)
      }
      for (let j = 0; j < 1830; j++) {
        ctx.fillStyle = j % 2 ? '#52585d18' : '#ffffff22'
        ctx.fillRect(1024 * rng(), 384 * rng(), 0.5 + rng(), 1)
      }
      if (!underside) {
        // Undo the mirror for lettering so both sides read from astern.
        ctx.save()
        ctx.translate(sport ? 555 : jet ? 416 : 476, sport ? 177 : 137)
        ctx.scale(side, 1)
        const face = side === 1 ? name : 'SOAR'
        label(ctx, face, 0, 0, dark, 73, sport ? 239 : jet ? 231 : 289)
        label(ctx, side === 1 ? f.name.toUpperCase() : 'FLIGHT RESEARCH', 0, 43, dark, 13, 151, false)
        ctx.restore()
        ctx.save()
        ctx.translate(801, 49)
        ctx.scale(side, 1)
        label(ctx, side < 0 ? 'L' : 'R', 0, 0, dark, 20, 27, false)
        ctx.restore()
      }
      ctx.restore()
    }
  return finish(ctx, 0.43)
}

// UVs run from nose to tail along the station spline and clockwise around
// the section. Centre the paint seam under the belly by rotating the V axis.
export function bodyWrap(f: Wing | Heli, accent: string) {
  const ctx = surface(1536, 768)
  const jet = f.kind === 'wing' && f.engine === 'jet'
  const heli = f.kind === 'heli'
  const pattern = f.id === 'pattern'
  const base = heli || pattern ? accent : jet ? '#bbc8d1' : pearl
  const stripe = heli || pattern ? pearl : accent
  const serial = f.name.replace(/\s/gu, '').toUpperCase()
  ctx.fillStyle = base
  ctx.fillRect(0, 0, 1536, 768)
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.translate(0, 384)
    ctx.scale(1, side)
    // A long swept band with a thin pinstripe, split at the cooling ports.
    ctx.fillStyle = ink
    ctx.beginPath()
    ctx.moveTo(0, 140)
    ctx.bezierCurveTo(389, 333, 870, 109, 1536, 89)
    ctx.lineTo(1536, 125)
    ctx.bezierCurveTo(840, 153, 340, 353, 0, 163)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = stripe
    ctx.beginPath()
    ctx.moveTo(0, 186)
    ctx.bezierCurveTo(590, 372, 887, 93, 1536, 141)
    ctx.lineTo(1536, 262)
    ctx.bezierCurveTo(1060, 104, 653, 429, 0, 223)
    ctx.closePath()
    ctx.fill()
    shape(ctx, ink, 0, 286, 533, 338, 1413, 321, 1536, 338, 1536, 385, 0, 385)
    if (jet)
      for (let k = 0; k < 4; k++)
        shape(ctx, accent, 807 + 51 * k, 90, 844 + 51 * k, 90, 891 + 51 * k, 153, 855 + 51 * k, 153)
    for (const x of [188, 338, 742, 1198]) seam(ctx, x, 0, x, 382, 19)
    seam(ctx, 82, 298, 1285, 298, 27)
    ctx.save()
    ctx.translate(990, 221)
    ctx.scale(-side, 1)
    label(ctx, serial, 0, 0, ink, 31, 238)
    label(ctx, 'S O A R    /    A I R', 0, 24, ink, 11, 125, false)
    ctx.restore()
    for (const x of [298, 722]) {
      shape(ctx, safety, x, 274, x + 12, 248, x + 24, 274)
      shape(ctx, pearl, x + 5, 271, x + 12, 255, x + 19, 271)
    }
    if (heli) {
      shape(ctx, ink, 78, 192, 248, 201, 612, 110, 941, 28, 1238, 0, 1165, 0, 774, 27, 262, 158)
      shape(ctx, pearl, 194, 154, 440, 63, 912, 19, 584, 74)
      for (let k = 0; k < 7; k++)
        shape(ctx, ink, 696 + 23 * k, 234, 706 + 23 * k, 234, 721 + 23 * k, 278, 711 + 23 * k, 278)
    }
    ctx.restore()
  }
  const mat = finish(ctx, 0.33)
  mat.map!.wrapT = T.RepeatWrapping
  mat.map!.offset.y = 0.25
  return mat
}
