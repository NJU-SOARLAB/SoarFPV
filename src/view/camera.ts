import * as T from 'three'
import { clamp, DEG, track, wrap } from '../sim/math'
import { attitude } from '../sim/aero'
import { surfaceHeight, type Flight } from '../sim/flight'
import type { Site } from '../world/site'
import type { CameraMode, Prefs } from '../ui/common'

export class Observer extends T.PerspectiveCamera {
  private previous?: CameraMode
  private yaw = 0
  private elevation = 0
  private bank = 0
  private offset = new T.Vector3()
  private goal = new T.Vector3()
  private upAxis = new T.Vector3(0, 1, 0)
  private freeX = 0
  private freeY = 0
  private holding = false
  private tilt = new T.Quaternion()
  private groundStation: T.Vector3
  constructor(
    readonly site: Site,
    canvas: HTMLCanvasElement,
  ) {
    super(65, 1, 0.024, 8000)
    this.groundStation = site.indoor ? new T.Vector3(-2, 1.64, site.place.depth - 2) : new T.Vector3(-9, 1.66, 62)
    canvas.onpointerdown = (e) => {
      if (this.previous !== 'chase') return
      canvas.setPointerCapture(e.pointerId)
      this.holding = true
    }
    canvas.onlostpointercapture = () => {
      this.holding = false
    }
    canvas.onpointermove = (e) => {
      if (!this.holding) return
      this.freeX -= e.movementX * 0.009
      this.freeY = clamp(this.freeY + e.movementY * 0.008, -0.63, 1.25)
    }
  }
  reset() {
    this.previous = undefined
    this.freeX = this.freeY = 0
  }
  follow(flight: Flight, dt: number, config: Prefs, aiming: boolean) {
    const { pos, q, f } = flight
    const { camera, fov, tilt } = config
    const snap = this.previous !== camera
    this.previous = camera
    const size = f.kind === 'quad' ? f.span + f.prop * 0.0254 : f.span
    if (camera === 'fpv') {
      const angle = (tilt ?? (aiming ? 0 : f.tilt)) * DEG
      this.tilt.setFromAxisAngle(this.offset.set(1, 0, 0), angle)
      // FPV lens offsets match the model stations. Fixed wings retain their
      // own cowl and spinner in the lower frame, like an onboard camera.
      if (f.kind === 'wing')
        this.offset.set(
          0,
          f.length * (f.id === 'trainer' ? 0.154 : f.engine === 'prop' ? 0.147 : 0.146),
          -f.length * (f.id === 'trainer' ? 0.223 : f.id === 'pattern' ? 0.249 : 0.248),
        )
      else if (f.kind === 'heli') this.offset.set(0, 0.095 * f.length, -0.192 * f.length)
      else this.offset.set(0, f.guarded ? 0.012 : 0.017, -f.length * 0.35)
      this.position.copy(pos).add(this.offset.applyQuaternion(q))
      this.quaternion.copy(q).multiply(this.tilt)
      // Keep horizontal FOV on wide FPV goggles without exploding vertical
      // FOV on a portrait display.
      this.fov = clamp((2 * Math.atan(Math.tan(fov * 0.5 * DEG) / Math.max(1.18, this.aspect))) / DEG, 39, 99)
    } else if (camera === 'chase') {
      const { pitch, heading, roll } = attitude(q)
      const a = snap ? 1 : 1 - Math.exp(-dt / 0.089)
      this.yaw += wrap(heading - this.yaw) * a
      this.elevation += wrap(pitch * 0.43 - this.elevation) * a
      this.bank += wrap(clamp(roll * 0.145, -0.2, 0.2) - this.bank) * a
      if (!this.holding) {
        this.freeX = track(this.freeX, 0, dt, 0.15)
        this.freeY = track(this.freeY, 0, dt, 0.15)
      }
      const headingView = this.yaw + this.freeX
      const dist = size * (this.site.indoor ? 3.58 : 3.01)
      const el = 0.236 - this.elevation + this.freeY
      this.offset.set(-Math.sin(headingView) * Math.cos(el), Math.sin(el), Math.cos(headingView) * Math.cos(el))
      this.position.copy(pos).addScaledVector(this.offset, dist)
      this.position.y = Math.max(this.position.y, surfaceHeight(this.site, this.position.x, this.position.z) + 0.11)
      // Pull the camera forward when a post or wall is between it and the craft.
      for (let i = 0; i < 9 && this.site.collision(pos, this.position, 0.035); i++) this.position.lerp(pos, 0.22)
      this.goal.copy(pos).addScaledVector(this.upAxis, dist * 0.104)
      this.lookAt(this.goal)
      this.rotateZ(-this.bank)
      this.fov = 54
    } else {
      this.position.copy(this.groundStation)
      this.lookAt(pos)
      const zoom = clamp((2 * Math.atan((size * 3.35) / this.position.distanceTo(pos))) / DEG, 2.4, 54)
      this.fov = snap ? zoom : track(this.fov, zoom, dt, 0.13)
    }
    this.updateProjectionMatrix()
    this.updateMatrixWorld()
  }
}

export class Feedback extends T.Group {
  private clips: { obj: T.Object3D; ttl: number; initial: number; material: T.Material; motion?: T.Vector3 }[] = []
  private addItem(obj: T.Object3D, ttl: number, material: T.Material, motion?: T.Vector3) {
    this.add(obj)
    this.clips.push({ obj, ttl, initial: ttl, material, motion })
  }
  shot(from: T.Vector3, to: T.Vector3, hit: boolean, colour = '#ecff6c') {
    const d = to.distanceTo(from)
    const center = from.clone().lerp(to, 0.5)
    const r = clamp(d * 0.00048, 0.013, 0.084)
    const mat = new T.MeshBasicMaterial({ color: colour, transparent: true, toneMapped: false, depthWrite: false })
    const v = new T.Mesh(new T.CylinderGeometry(r, r, d, 5), mat)
    v.position.copy(center)
    v.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), to.clone().sub(from).normalize())
    this.addItem(v, 0.092, mat)
    if (hit) this.impact(to, 0.57)
  }
  impact(pos: T.Vector3, size: number) {
    for (let j = 0; j < 15; j++) {
      const mat = new T.MeshBasicMaterial({
        color: j % 2 ? '#ff8828' : '#ffdd6d',
        transparent: true,
        toneMapped: false,
      })
      const o = new T.Mesh(new T.IcosahedronGeometry(size * (0.025 + Math.random() * 0.081), 0), mat)
      o.position.copy(pos)
      this.addItem(o, 0.34 + Math.random() * 0.28, mat, new T.Vector3().randomDirection().multiplyScalar(size * 7))
    }
  }
  update(dt: number) {
    this.clips = this.clips.filter((c) => {
      c.ttl -= dt
      if (c.ttl <= 0) {
        this.remove(c.obj)
        ;(c.obj as T.Mesh).geometry.dispose()
        c.material.dispose()
        return false
      }
      c.material.opacity = Math.min(1, (c.ttl / c.initial) * 1.7)
      if (c.motion) {
        c.obj.position.addScaledVector(c.motion, dt)
        c.motion.y -= 9 * dt
      }
      return true
    })
  }
}
