import * as T from 'three'
import { sailplane, foldAngle } from './sailplane'
import { materials, type Spin } from './parts'
import { tiltWing, airplane, type Wheel, type Surface } from './wing'
import { helicopter } from './heli'
import { quad, spinBells } from './quad'
import type { Frame } from '../../sim/fleet'

export class Aircraft extends T.Group {
  readonly ready: Promise<void>
  private nacelles: T.Group[] = []
  private spins: Spin[] = []
  private bells?: T.InstancedMesh
  private surfaces: Surface[] = []
  private wheels: Wheel[] = []
  constructor(
    readonly frame: Frame,
    color = frame.paint,
    ghost = false,
  ) {
    super()
    if (frame.kind === 'quad') {
      this.ready = quad(frame, this, color, this.spins).then((bells) => {
        this.bells = bells
      })
    } else {
      const m = materials(color)
      if (frame.kind === 'heli') helicopter(frame, this, m, this.spins)
      else if (frame.tiltrotor) tiltWing(frame, this, m, this.spins, this.surfaces, this.nacelles)
      else if (frame.sailplane) sailplane(frame, this, m, this.spins, this.surfaces, this.wheels)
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
  move(
    dt: number,
    rpm: number,
    controls?: T.Vector3,
    motors?: number[],
    flap = 0,
    gear = 1,
    groundSpeed = 0,
    nacelle = 0,
    collective = 0,
  ) {
    for (const joint of this.nacelles) joint.rotation.x = -nacelle * Math.PI * 0.5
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
      if (spin.folding) for (const pivot of spin.folding) pivot.rotation.z = foldAngle(rate)
      const blurred = rate > (this.frame.kind === 'heli' ? 670 : 1600)
      spin.blades.visible = !blurred
      spin.disc.visible = blurred
      if (blurred) spin.disc.rotation.z = (spin.disc.rotation.z + spin.sign * (6 + rate / 2200) * dt) % (Math.PI * 2)
      if (this.frame.kind === 'heli' && i === 0 && controls && spin.hub.parent) {
        // Both grips rotate by equal collective about their own outward axis.
        const pitch = (collective * 14 * Math.PI) / 180
        if (spin.pitchGrips) for (const grip of spin.pitchGrips) grip.rotation.x = -pitch
        spin.hub.parent.rotation.x = controls.x
        spin.hub.parent.rotation.z = -controls.z
      }
    })
    if (this.bells) spinBells(this.bells, this.spins)
    if (controls)
      for (const { pivot, control, sign, rudderMix } of this.surfaces) {
        if (rudderMix) {
          pivot.rotation.x = Math.max(-0.46, Math.min(0.46, (-controls.x + rudderMix * controls.y) * 0.34))
          continue
        }
        if (control === 'y') pivot.rotation.x = controls.y * sign * 0.41
        else pivot.rotation.x = sign * (control === 'flap' ? flap * 0.56 : controls[control] * 0.38)
      }
  }
}
