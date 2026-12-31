import * as T from 'three'
import type { Site } from '../world/site'
import { clamp } from '../sim/math'

const rows = 25,
  sides = 16
const stride = sides + 1
const wind = new T.Vector3()
// Inextensible rings follow a curved, tapering centreline. A stronger wind
// raises the tail and convects ripples away from the mouth. The flight
// model, wind arrow and cloth query the same gust field in world space.
export class Windsock extends T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> {
  private calm = false
  private positions = new T.BufferAttribute(new Float32Array((rows + 1) * stride * 3), 3).setUsage(
    T.DynamicDrawUsage,
  )
  private normals = new T.BufferAttribute(new Float32Array((rows + 1) * stride * 3), 3).setUsage(T.DynamicDrawUsage)
  constructor(
    private site: Site,
    x: number,
    y: number,
    z: number,
  ) {
    const g = new T.BufferGeometry()
    super(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: T.DoubleSide }))
    this.position.set(x, y, z)
    const colors: number[] = [],
      index: number[] = []
    const dye = new T.Color()
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= sides; i++) {
        const k = j * stride + i
        const stripe = Math.floor(j / 5) % 2
        dye.set(stripe ? '#f4eee0' : '#ea4b18')
        if (i === 0 || i === sides || j === 0 || j === rows) dye.multiplyScalar(0.61)
        colors.push(dye.r, dye.g, dye.b)
        if (i < sides && j < rows) index.push(k, k + stride, k + 1, k + 1, k + stride, k + stride + 1)
      }
    g.setAttribute('position', this.positions)
    g.setAttribute('normal', this.normals)
    g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    g.setIndex(index)
    g.boundingSphere = new T.Sphere(new T.Vector3(), 3.04)
    this.castShadow = this.receiveShadow = true
    this.pose(0)
  }
  pose(time: number) {
    if (this.calm && this.site.windSpeed === 0) return
    this.calm = this.site.windSpeed === 0
    this.site.windAt(this.position, time, wind)
    const speed = Math.hypot(wind.x, wind.z)
    const bearing = speed > 0.001 ? Math.atan2(wind.z, wind.x) : 0
    const flow = clamp(speed / 5)
    const phase = time * 5 + this.position.z
    let x = 0.31 * Math.cos(bearing),
      z = 0.31 * Math.sin(bearing),
      y = -0.027
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      const oscillation = phase - t * 8.3
      const yaw = bearing + t * t * (0.056 + 0.094 * flow) * Math.sin(oscillation + 0.7)
      const sag = Math.atan2(0.92 + t * 1.42, 0.17 + 0.316 * speed * speed)
      const a = sag + flow * t * (0.063 * Math.sin(oscillation) - wind.y * 0.18)
      const c = Math.cos(a),
        s = Math.sin(a),
        ux = Math.cos(yaw),
        uz = Math.sin(yaw)
      if (j) {
        x += (ux * c * 2.35) / rows
        y -= (s * 2.35) / rows
        z += (uz * c * 2.35) / rows
      }
      for (let i = 0; i <= sides; i++) {
        const angle = (i * Math.PI * 2) / sides,
          u = Math.cos(angle),
          v = Math.sin(angle)
        const radius = (0.279 - 0.161 * t) * (1 + t * 0.061 * Math.sin(oscillation * 2 + angle * 3))
        const nx = uz * u + ux * s * v,
          ny = c * v,
          nz = -ux * u + uz * s * v
        this.positions.setXYZ(j * stride + i, x + radius * nx, y + radius * ny, z + radius * nz)
        this.normals.setXYZ(j * stride + i, nx, ny, nz)
      }
    }
    this.positions.needsUpdate = this.normals.needsUpdate = true
  }
}
