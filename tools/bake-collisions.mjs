// node tools/bake-collisions.mjs [--check]
// Read the very same Meshopt meshes and transforms as Library. No textures,
// canvas, renderer or GPU are needed. The result ships with the simulation
// so the server and a just-created local Site have identical geometry.
import { readFile, writeFile } from 'node:fs/promises'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { Box3, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'

const models = new URL('../public/models/', import.meta.url)
const output = new URL('../src/world/collision-data.ts', import.meta.url)
const loader = new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .setKTX2Loader(new KTX2Loader())
  .register((parser) => {
    parser.loadTextureImage = async () => null
    return { name: 'geometryOnly' }
  })

// Grid resolution in model coordinates. Use finer cells at building scale
// and for diagonal trusses. Refine the final faces within each boundary cell.
const resolution = {
  'mesh-villa': [112, 105, 104],
  barn: [120, 84, 116],
  lodge: [120, 96, 116],
  'mesh-tower': [92, 192, 92],
  shed: [186, 60, 105],
  'mesh-crane': [224, 192, 68],
  'mesh-cargo': [255, 64, 92],
  'mesh-satel': [80, 120, 120],
  'mesh-lighthouse': [50, 220, 50],
  racking: [80, 72, 34],
  bench: [52, 46, 23],
  lift: [25, 42, 62],
  forklift: [62, 42, 25],
  'mesh-coupe': [58, 20, 25],
  'mesh-hatch': [58, 20, 25],
  'mesh-van': [60, 30, 28],
  'mesh-fire': [80, 40, 32],
  'mesh-tug': [62, 28, 28],
  'mesh-utility': [56, 28, 25],
  stone: [28, 28, 28],
  lichen: [28, 28, 28],
  reef: [28, 28, 28],
  escarpment: [28, 28, 28],
  sandstone: [28, 28, 28],
  duplex: [28, 28, 28],
  talus: [28, 28, 28],
  'mesh-rock': [28, 28, 28],
  cart: [30, 22, 18],
  dolly: [12, 27, 14],
  street: [10, 110, 10],
  barrier: [52, 17, 12],
  hydrant: [10, 20, 10],
  'mesh-cabinet': [26, 30, 14],
  crate: [20, 20, 20],
  case: [20, 20, 20],
  barrel: [16, 20, 16],
  tank: [16, 20, 16],
  pendant: [10, 24, 10],
  cooler: [25, 25, 12],
  'factory-window': [52, 31, 6],
  valve: [14, 21, 12],
  sconce: [12, 10, 9],
}
const precision = 4095
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

// Clip a triangle to a lattice cell instead of testing just its centre.
// A long, thin diagonal beam may not cover a single cell centre.
function clip(poly, axis, edge, side) {
  const out = []
  let a = poly.at(-1)
  for (const b of poly) {
    const inside = side * (b[axis] - edge) >= 0
    const previous = side * (a[axis] - edge) >= 0
    if (inside !== previous) {
      const t = (edge - a[axis]) / (b[axis] - a[axis])
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])])
    }
    if (inside) out.push(b)
    a = b
  }
  return out
}

// Put the leaves in median-split BVH order offline. The game can rebuild
// parent bounds in one linear pass without sorting during level loading.
function pack(boxes, size) {
  if (boxes.length === 1) return boxes[0].map((n) => alphabet[n >> 6] + alphabet[n & 63]).join('')
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity]
  for (const b of boxes)
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], b[i] + b[i + 3])
      max[i] = Math.max(max[i], b[i] + b[i + 3])
    }
  const extent = max.map((s, i) => (s - min[i]) * size[i])
  const axis = extent.indexOf(Math.max(...extent))
  boxes.sort((a, b) => a[axis] + a[axis + 3] - b[axis] - b[axis + 3])
  const middle = boxes.length >> 1
  return pack(boxes.slice(0, middle), size) + pack(boxes.slice(middle), size)
}

function slice(poly, axis, visit) {
  let min = Infinity,
    max = -Infinity
  for (const p of poly) {
    min = Math.min(min, Math.floor(p[axis]))
    max = Math.max(max, Math.floor(p[axis]))
  }
  for (let i = min; i <= max; i++) {
    const q = min === max ? poly : clip(clip(poly, axis, i, 1), axis, i + 1, -1)
    if (q.length) visit(q, i)
  }
}

async function bake(name, size) {
  const bytes = await readFile(new URL(name + '.glb', models))
  const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
  scene.updateMatrixWorld(true)
  const bounds = new Box3().setFromObject(scene)
  const extent = bounds.getSize(new Vector3())
  const [nx, ny, nz] = size,
    layer = nx * ny
  const space = new Matrix4()
    .makeScale(nx / extent.x, ny / extent.y, nz / extent.z)
    .multiply(new Matrix4().makeTranslation(-bounds.min.x, -bounds.min.y, -bounds.min.z))
  // Unknown = 0, surface = 1, exterior = 2, already combined = 3.
  const cells = new Uint8Array(layer * nz)
  const limits = new Uint16Array(cells.length * 6)
  const scale = size.map((n) => precision / n)
  function mark(poly, x, y, z) {
    const i = x + y * nx + z * layer,
      base = 6 * i
    if (!cells[i]) {
      cells[i] = 1
      limits.fill(precision, base, base + 3)
    }
    for (const v of poly)
      for (let axis = 0; axis < 3; axis++) {
        const s = v[axis] * scale[axis]
        limits[base + axis] = Math.min(limits[base + axis], Math.floor(s))
        limits[base + axis + 3] = Math.max(limits[base + axis + 3], Math.ceil(s))
      }
  }
  scene.traverse((o) => {
    if (!o.isMesh) return
    const transform = space.clone().multiply(o.matrixWorld)
    const g = o.geometry,
      p = g.attributes.position,
      index = g.index
    const v = new Vector3()
    const pos = Array.from({ length: p.count }, (_, i) => {
      v.fromBufferAttribute(p, i).applyMatrix4(transform)
      return v.toArray().map((n, k) => Math.min(size[k] - 1e-7, Math.max(1e-7, n)))
    })
    for (let i = 0; i < index.count; i += 3) {
      const triangle = [pos[index.getX(i)], pos[index.getX(i + 1)], pos[index.getX(i + 2)]]
      slice(triangle, 0, (column, x) =>
        slice(column, 2, (span, z) => slice(span, 1, (part, y) => mark(part, x, y, z))),
      )
    }
  })

  // Fill sealed interiors but never seal exterior-connected voids such as
  // the open hangar bays, the gap under the crane or the porch of a lodge.
  const queue = new Int32Array(cells.length)
  let first = 0,
    end = 0
  function outside(i) {
    if (!cells[i]) {
      cells[i] = 2
      queue[end++] = i
    }
  }
  for (let x = 0; x < nx; x++)
    for (let y = 0; y < ny; y++) {
      outside(x + nx * y)
      outside(x + nx * y + layer * (nz - 1))
    }
  for (let x = 0; x < nx; x++)
    for (let z = 0; z < nz; z++) {
      outside(x + layer * z)
      outside(x + nx * (ny - 1) + layer * z)
    }
  for (let y = 0; y < ny; y++)
    for (let z = 0; z < nz; z++) {
      outside(nx * y + layer * z)
      outside(nx - 1 + nx * y + layer * z)
    }
  while (first < end) {
    const i = queue[first++],
      x = i % nx,
      y = Math.floor(i / nx) % ny
    if (x) outside(i - 1)
    if (x < nx - 1) outside(i + 1)
    if (y) outside(i - nx)
    if (y < ny - 1) outside(i + nx)
    if (i >= layer) outside(i - layer)
    if (i < cells.length - layer) outside(i + layer)
  }

  // Merge adjacent occupied cells. Store only the union of the clipped
  // surface fragments and full interior cells, with outward rounding.
  const boxes = []
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const start = x + nx * y + layer * z
        if (cells[start] >= 2) continue
        let right = x + 1,
          back = z + 1,
          top = y + 1
        while (right < nx && cells[start + right - x] < 2) right++
        depth: for (; back < nz; back++)
          for (let i = x; i < right; i++) if (cells[i + nx * y + layer * back] >= 2) break depth
        height: for (; top < ny; top++)
          for (let j = z; j < back; j++)
            for (let i = x; i < right; i++) if (cells[i + nx * top + layer * j] >= 2) break height
        const face = [precision, precision, precision, 0, 0, 0]
        for (let j = z; j < back; j++)
          for (let k = y; k < top; k++)
            for (let i = x; i < right; i++) {
              const b = i + nx * k + layer * j
              for (let axis = 0; axis < 3; axis++) {
                const u = axis === 0 ? i : axis === 1 ? k : j
                const lo = cells[b] ? limits[6 * b + axis] : Math.floor(u * scale[axis])
                const hi = cells[b] ? limits[6 * b + axis + 3] : Math.ceil((u + 1) * scale[axis])
                face[axis] = Math.min(face[axis], lo)
                face[axis + 3] = Math.max(face[axis + 3], hi)
              }
              cells[b] = 3
            }
        if (!face.every((n) => n >= 0 && n <= precision)) throw Error('Invalid collision coordinate in ' + name)
        boxes.push(face)
      }
  if (!boxes.length) throw Error('Empty collision model ' + name)
  return pack(boxes, size)
}

const rows = [
  '// Generated by tools/bake-collisions.mjs. Each local box stores six 12-bit coordinates.',
  '// prettier-ignore',
  'export const collisionData = {',
]
for (const [name, size] of Object.entries(resolution)) {
  const data = await bake(name, size)
  rows.push("  '" + name + "': '" + data + "',")
}
const source = rows.join('\n') + '\n}\n'
if (process.argv.includes('--check')) {
  if (source !== (await readFile(output, 'utf8'))) throw Error('Collision models need rebaking')
} else await writeFile(output, source)
console.log(Object.keys(resolution).length + ' colliders, ' + source.length + ' bytes')
