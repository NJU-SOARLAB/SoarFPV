import * as T from 'three'
import { materials, type Spin } from './parts'
import { airplane, type Wheel, type Surface } from './wing'
import { helicopter } from './heli'
import { quad } from './quad'
import type { Frame } from '../../sim/fleet'

export class Aircraft extends T.Group {
  readonly ready: Promise<void>
  private spins: Spin[] = []
  private surfaces: Surface[] = []
  private wheels: Wheel[] = []
  constructor(
    readonly frame: Frame,
    color = frame.paint,
    ghost = false,
  ) {
    super()
    if (frame.kind === 'quad') this.ready = quad(frame, this, color, this.spins)
    else {
      const m = materials(color)
      if (frame.kind === 'heli') helicopter(frame, this, m, this.spins)
      else airplane(frame, this, m, this.spins, this.surfaces, this.wheels)
      this.ready = Promise.resolve()
    }
    if (ghost)
      this.ready = this.ready.then(() => {
        const g = new T.MeshBasicMaterial({
          color: 0x83f3ff,
          wireframe: true,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        })
        this.traverse((ch) => {
          if (ch instanceof T.Mesh) {
            ch.material = g
            ch.castShadow = false
          }
        })
      })
  }
  move(dt: number, rpm: number, controls?: T.Vector3, motors?: number[], flap = 0, gear = 1, groundSpeed = 0) {
    for (const w of this.wheels) {
      w.moving.visible = gear > 0.001
      if (!w.moving.visible) continue
      // Smooth servo stops. Tyres spin down briefly after leaving the runway.
      const angle = 1 - gear * gear * (3 - 2 * gear)
      w.moving.quaternion.identity().slerp(w.stowed, angle)
      w.speed = groundSpeed > 0 ? groundSpeed / w.radius : w.speed * Math.exp(-dt * 2.2)
      w.tyre.rotation.x = (w.tyre.rotation.x - w.speed * dt) % (2 * Math.PI)
    }
    this.spins.forEach((spin, i) => {
      const rate = (motors?.[i] ?? rpm) * this.frame.maxRPM * spin.ratio
      spin.hub.rotation.y = (spin.hub.rotation.y + ((spin.sign * rate * Math.PI) / 30) * dt) % (Math.PI * 2)
      const blurred = rate > (this.frame.kind === 'heli' ? 670 : 1600)
      spin.blades.visible = !blurred
      spin.disc.visible = blurred
      if (blurred) spin.disc.rotation.z = (spin.disc.rotation.z + spin.sign * (6 + rate / 2200) * dt) % (Math.PI * 2)
      if (this.frame.kind === 'heli' && i === 0 && controls && spin.hub.parent) {
        spin.hub.parent.rotation.x = controls.x
        spin.hub.parent.rotation.z = -controls.z
      }
    })
    if (controls)
      for (const { pivot, control, sign } of this.surfaces) {
        if (control === 'y') pivot.rotation.x = controls.y * sign * 0.41
        else pivot.rotation.x = sign * (control === 'flap' ? flap * 0.56 : controls[control] * 0.38)
      }
  }
}
