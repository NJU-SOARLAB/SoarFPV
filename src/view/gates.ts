import * as T from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { gateTube, type Gate } from '../world/course'
import type { Scenery } from './props'

function cloth() {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 384
  const g = c.getContext('2d')!
  g.fillStyle = '#1a2431'
  g.fillRect(0, 0, c.width, c.height)
  for (let x = 0; x < 1024; x += 4) {
    g.fillStyle = x % 8 ? '#242f3b' : '#121b26'
    g.fillRect(x, 0, 2, c.height)
  }
  for (let i = 0; i < 2; i++) {
    const y = i * 192
    g.fillStyle = '#0d131d'
    g.fillRect(10, y, 134, 192)
    for (const x of [21, 119]) {
      g.fillStyle = '#718293'
      g.fillRect(x, y, 7, 192)
      for (let j = 0; j < 12; j++) {
        g.fillStyle = '#c9d3d7'
        g.fillRect(x, y + 16 * j, 6, 7)
      }
    }
    for (const dir of [-1, 1])
      for (let j = 0; j < 3; j++) {
        const x = 568 + dir * (253 + 62 * j)
        g.fillStyle = j === 2 ? '#fffefd' : '#9eaab1'
        g.beginPath()
        g.moveTo(x, y + 64)
        g.lineTo(x + dir * 27, y + 64)
        g.lineTo(x + dir * 4, y + 96)
        g.lineTo(x + dir * 27, y + 128)
        g.lineTo(x, y + 128)
        g.lineTo(x - dir * 23, y + 96)
        g.closePath()
        g.fill()
      }
    g.save()
    g.translate(565, y + 98)
    g.scale(1.27, 1)
    if (i === 1) g.rotate(Math.PI)
    g.fillStyle = '#f1f4eb'
    g.textAlign = 'center'
    g.font = 'italic 900 58px sans-serif'
    g.fillText('SOAR  FPV', 0, 19)
    g.restore()
    for (const x of [67, 87]) {
      g.fillStyle = '#95a6af'
      g.beginPath()
      g.arc(x, y + 96, 7, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = '#050c13'
      g.fillRect(x - 4, y + 95, 8, 2)
    }
  }
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = T.RepeatWrapping
  map.repeat.x = 8
  map.anisotropy = 8
  return map
}

// Twin LED light pipes and a printed fabric race arch. All gates of a
// course use the same radius. Only two instanced draws, including the trim.
export class CourseArches extends T.Group {
  private readonly strip: T.InstancedMesh
  private readonly colors = [
    new T.Color('#cfff15').multiplyScalar(2.3),
    new T.Color('#4adaff').multiplyScalar(1.88),
    new T.Color('#ff6120').multiplyScalar(1.25),
  ]
  private current = -1
  constructor(gates: Gate[], decor: Scenery) {
    super()
    const r = gates[0].radius
    const tube = gateTube(r)
    const rubber = new T.MeshStandardMaterial({ color: 0xffffff, metalness: 0.1, roughness: 0.54, map: cloth() })
    const base = new T.InstancedMesh(new T.TorusGeometry(r, tube, 16, 144), rubber, gates.length)
    const pipes: T.BufferGeometry[] = []
    for (const side of [-1, 1])
      for (const band of [-1, 1]) {
        const light = new T.TorusGeometry(r + band * tube * 0.706, tube * 0.153, 6, 144)
        light.translate(0, 0, tube * 0.703 * side)
        pipes.push(light)
      }
    const bead = new T.TorusGeometry(r - tube, tube * 0.139, 6, 144)
    pipes.push(bead)
    const geo = mergeGeometries(pipes)
    for (const pipe of pipes) pipe.dispose()
    this.strip = new T.InstancedMesh(geo, new T.MeshBasicMaterial({ toneMapped: false }), gates.length)
    const m = new T.Matrix4(),
      q = new T.Quaternion(),
      normal = new T.Vector3(0, 0, 1)
    gates.forEach((gate, i) => {
      q.setFromUnitVectors(normal, gate.axis)
      m.makeRotationFromQuaternion(q).setPosition(gate.center)
      base.setMatrixAt(i, m)
      this.strip.setMatrixAt(i, m)
      for (const { x, z, bottom, top, radius } of gate.posts) {
        const h = top - bottom
        const yaw = Math.atan2(gate.axis.x, gate.axis.z)
        decor.block('#19212d', x, bottom + radius * 0.69, z, 5.4 * radius, 1.38 * radius, 9.8 * radius, 'lit', yaw)
        decor.round('#444e59', x, bottom + h / 2, z, 2 * radius, h)
        decor.round('#121a25', x, bottom + h * 0.16, z, 2.93 * radius, h * 0.32)
        for (const f of [0.13, 0.21, 0.84]) {
          decor.round('#e8eaeb', x, bottom + h * f, z, (f > 0.5 ? 2.15 : 3.04) * radius, h * 0.037, 'shine')
        }
      }
    })
    base.castShadow = decor.quality !== 'low'
    base.receiveShadow = true
    this.add(base, this.strip)
    this.focus(0)
  }
  focus(index: number) {
    if (this.current === index) return
    this.current = index
    const n = this.strip.count
    for (let i = 0; i < n; i++)
      this.strip.setColorAt(i, this.colors[i === index ? 0 : i === (index + 1) % n ? 1 : 2])
    this.strip.instanceColor!.needsUpdate = true
  }
}
