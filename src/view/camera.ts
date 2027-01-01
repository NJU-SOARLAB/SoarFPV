import { omniRig } from '../sim/fleet'
import { lensAngle, renderFov } from './lens'
import * as T from 'three'
import { clamp, DEG, track, wrap } from '../sim/math'
import { attitude } from '../sim/aero'
import { surfaceHeight, type Flight } from '../sim/flight'
import type { Site } from '../world/site'
import type { CameraMode, Prefs } from '../ui/common'

export class Observer extends T.PerspectiveCamera {
  lensAngle = 0
  private previous?: CameraMode
  private yaw = 0
  private elevation = 0
  private bank = 0
  private gimbal = 0
  private extraBoom = 0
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
    this.groundStation = site.indoor
      ? new T.Vector3(-2, 1.64, site.place.depth - 2)
      : new T.Vector3(site.place.id === 'meadow' ? -17 : -9, 1.66, 62)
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
  follow(flight: Flight, dt: number, config: Prefs, aiming: boolean, target?: T.Vector3) {
    const { pos, q, f } = flight
    const { camera, fov, tilt } = config
    const rig = f.kind === 'quad' ? f.cameraRig : undefined
    const sensor = rig === 'array' && config.rig > 0 && config.rig <= 4 ? config.rig : 0
    const horizontal = sensor ? 135 : rig === 'gimbal' ? config.gimbalFov : fov
    this.lensAngle =
      camera === 'fpv' ? lensAngle(horizontal, rig === 'gimbal' ? 0 : sensor ? 100 : config.fisheye) : 0
    const snap = this.previous !== camera
    this.previous = camera
    const size = f.kind === 'quad' ? f.span + f.prop * 0.0254 : f.span
    if (camera === 'fpv') {
      let angle = (tilt ?? (aiming ? 0 : f.tilt)) * DEG
      if (rig === 'gimbal') {
        // The bracket keys set a target. Move towards it continuously with
        // a bounded pitch speed instead of stepping the image by five degrees.
        if (snap || dt === 0) this.gimbal = angle
        else this.gimbal += clamp((angle - this.gimbal) * (1 - Math.exp(-dt / 0.097)), -dt * 1.55, dt * 1.55)
        angle = this.gimbal
      }
      this.tilt.setFromAxisAngle(this.offset.set(1, 0, 0), angle)
      // FPV lens offsets match the model stations. Fixed wings retain their
      // own cowl and spinner in the lower frame, like an onboard camera.
      if (rig === 'gimbal') this.offset.set(0, -0.028, -0.137)
      else if (rig === 'array') {
        const mount = omniRig.mounts[sensor]
        this.offset.set(mount.right, mount.up, mount.back).multiplyScalar(0.001)
      } else if (f.kind === 'wing' && f.tiltrotor) this.offset.set(0, 0.006, -0.233)
      else if (f.kind === 'wing' && f.sailplane) this.offset.set(0, 0.102, -0.164)
      else if (f.kind === 'wing')
        this.offset.set(
          0,
          f.length * (f.id === 'trainer' ? 0.154 : f.engine === 'prop' ? 0.147 : 0.146),
          -f.length * (f.id === 'trainer' ? 0.223 : f.id === 'pattern' ? 0.249 : 0.248),
        )
      else if (f.kind === 'heli') this.offset.set(0, 0.04 * f.length, -0.355 * f.length)
      else this.offset.set(0, f.guarded ? 0.012 : 0.017, -f.length * 0.35)
      this.position.copy(pos).add(this.offset.applyQuaternion(q))
      this.quaternion.copy(q)
      if (rig === 'gimbal') {
        const heading = attitude(q).heading
        this.yaw = snap ? heading : this.yaw + wrap(heading - this.yaw) * (1 - Math.exp(-dt / 0.081))
        this.quaternion.setFromAxisAngle(this.upAxis, -this.yaw)
      } else if (sensor) {
        this.rotateY(-omniRig.mounts[sensor].yaw * DEG)
      }
      this.quaternion.multiply(this.tilt)
      // Keep horizontal FOV on wide FPV goggles without exploding vertical
      // FOV on a portrait display.
      this.fov = renderFov(horizontal, this.aspect, this.lensAngle)
      if (rig === 'gimbal' && config.rig === 1) this.fov = (2 * Math.atan(Math.tan(this.fov * DEG * 0.5) / 3)) / DEG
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
      const boom = size * (this.site.indoor ? 3.58 : 3.01)
      // During a hover exercise back away just enough to see both the
      // aircraft and the target. Preserve the pilot's heading and bank,
      // respect a manual orbit, and keep using the obstacle check below.
      let extra = 0
      if (target && !this.holding) {
        const dx = target.x - pos.x,
          dz = target.z - pos.z,
          height = target.y - pos.y
        const along = dx * Math.sin(headingView) - dz * Math.cos(headingView)
        const lateral = dx * Math.cos(headingView) + dz * Math.sin(headingView)
        // At 54° vertical FOV reserve roughly a third of the frame for
        // vertical error, with room above for the lesson and heading.
        const fit =
          Math.max(height * 2.94, -height * 3.6, (Math.abs(lateral) * 2.65) / Math.max(0.55, this.aspect)) -
          0.46 * Math.max(0, along)
        const limit = this.site.indoor ? 4.65 : clamp(size * 30, 9, 34.5)
        extra = Math.max(0, Math.min(limit, fit) - boom)
      }
      this.extraBoom = snap ? extra : track(this.extraBoom, extra, dt, 0.29)
      const dist = boom + this.extraBoom
      const el = 0.236 - this.elevation + this.freeY
      this.offset.set(-Math.sin(headingView) * Math.cos(el), Math.sin(el), Math.cos(headingView) * Math.cos(el))
      this.position.copy(pos).addScaledVector(this.offset, dist)
      this.position.y = Math.max(this.position.y, surfaceHeight(this.site, this.position.x, this.position.z) + 0.11)
      // Pull the camera forward when a post or wall is between it and the craft.
      for (let i = 0; i < 9 && this.site.collision(pos, this.position, 0.035); i++) this.position.lerp(pos, 0.22)
      this.goal.copy(pos).addScaledVector(this.upAxis, dist * 0.104 + this.extraBoom * 0.031)
      this.lookAt(this.goal)
      this.rotateZ(-this.bank)
      this.fov = 54 + (this.aspect < 1 ? (9 * this.extraBoom) / dist : 0)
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
