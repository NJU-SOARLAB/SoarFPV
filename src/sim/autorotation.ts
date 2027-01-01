import { G, SEA_LEVEL, type Dynamics } from './aero'
import type { Sticks } from './arena'
import type { Heli } from './fleet'
import { clamp, DEG, smooth, track } from './math'
import { collectiveAngle, curves, pitchLimit } from './rates'

// Estimated RC blade pair, uniform from grip to tip, 8.5% of flying mass.
// Body yaw inertia in the fleet data excludes this free spinning degree of freedom.
export function rotorEnergy(f: Heli, speed: number) {
  const radius = f.span / 2
  const grip = radius - f.blade
  const inertia = (0.085 * f.mass * (radius ** 2 + radius * grip + grip ** 2)) / 3
  return 0.5 * inertia * (speed * f.maxRPM * (Math.PI / 30)) ** 2
}

function collective(d: Dynamics, f: Heli, s: Sticks, assisted: number, lift: number, flow: number) {
  if (!s.assist) {
    // A tuned transmitter already supplied its five-point pitch command.
    const curve = f.aerobatic ? curves.threeD : curves.normal
    return clamp(s.collective ?? collectiveAngle(s.throttle, curve) / pitchLimit, -1, 1)
  }
  if (d.running) return clamp(assisted / lift - flow)

  // In hold, center selects low collective (+1.12 degrees) for the glide.
  // When the pilot pulls, ease the pitch demand as sink decays to avoid a
  // balloon. The controller has no height cue and can run out of rotor energy.
  const stick = s.throttle - 0.5
  const sinkTarget = 4.4 - 16 * stick
  const arrest = (1 - 0.65 * (sinkTarget + d.vertical)) * f.mass * G
  const flare = clamp((arrest / lift - flow * d.rotor) / Math.max(0.15, d.rotor ** 2), 0.08, 1)
  return clamp(0.08 + stick * (stick < 0 ? 1.1 : 3.6), -1, flare)
}

export const governedSpeed = (collective: number) => 1 - 0.067 * Math.max(0, Math.abs(collective) - 0.48)

// Integrate the rotor's kinetic energy and return motor reaction torque.
// The one-way clutch can overrun, so the governor never brakes the rotor
// or recharges the battery. Angular speed is normalized to governed RPM.
function drive(d: Dynamics, f: Heli, omega: number, load: number, dt: number) {
  const ratedEnergy = rotorEnergy(f, 1)
  const r = d.rotor
  const efficiency = 0.83
  let shaft = 0
  let reaction = 0
  if (d.running && dt > 0) {
    const setpoint = governedSpeed(d.collective)
    const demand = track(r, setpoint, dt, f.spool)
    // Reserve tail authority as the skids unload. At standstill, include
    // half a step of angular acceleration to compute work from finite torque.
    const skid = d.onGround ? clamp(1 - d.thrust / (f.mass * G)) : 0
    const maxPower = f.power * efficiency
    const maxTorque = Math.min(maxPower / omega, f.mass * (Math.max(0.7, 2.4 * r ** 2) + 1.65 * skid))
    const midpoint = omega * (r + (0.25 * dt * maxTorque * omega) / ratedEnergy)
    const request = load + (ratedEnergy * (demand ** 2 - r ** 2)) / dt
    shaft = clamp(request, 0, Math.min(maxPower, maxTorque * midpoint))
    reaction = shaft / midpoint
  }
  d.power = shaft / efficiency
  d.rotor = Math.sqrt(Math.max(0, r ** 2 + ((shaft - load) * dt) / ratedEnergy))
  return reaction
}

export function helicopter(d: Dynamics, f: Heli, s: Sticks, dt: number) {
  d.parasitic()
  const assisted = d.rotorCommands(s)
  const r = d.rotor
  const authority = r ** 2
  const radius = f.span / 2
  const area = Math.PI * radius ** 2
  const omega = f.maxRPM * (Math.PI / 30)
  const tip = omega * radius
  const limit = f.thrust * (d.rho / SEA_LEVEL)
  const hub = limit * f.length * 0.18 * 0.68
  const cyclicLimit = f.aerobatic ? 0.36 : 0.23
  const pitch = clamp(d.torque.x / hub, -cyclicLimit, cyclicLimit)
  const roll = clamp(-d.torque.z / hub, -cyclicLimit, cyclicLimit)
  d.surfaces.x = track(d.surfaces.x, pitch, dt, f.cyclic)
  d.surfaces.z = track(d.surfaces.z, roll, dt, f.cyclic)

  // Use the same disk normal for force and work. Aft cyclic can trade
  // forward speed for head speed. Signed flow handles inverted flight too.
  const x = d.surfaces.z,
    z = d.surfaces.x,
    y = Math.sqrt(1 - x * x - z * z)
  const v = d.bodyAir
  const axial = v.x * x + v.y * y + v.z * z
  const across = Math.sqrt(Math.max(0, v.lengthSq() - axial ** 2))
  const ground = 1 + 0.16 * Math.exp(-d.clearance / (0.46 * f.span))
  const etl = 1 + 0.15 * smooth(1, 10, across)
  const hover = Math.sqrt((f.mass * G) / (2 * d.rho * area))
  const sink = (-axial * clamp(d.collective / 0.08, -1, 1)) / hover
  const recirculation = smooth(0.5, 1.3, sink) * (1 - smooth(1.3, 2.3, sink)) * (1 - smooth(4, 11, across))
  const lift = limit * ground * etl * (1 - 0.14 * recirculation)

  // The static fit includes hover downwash. The rectangular-blade inflow
  // correction uses an effective radius of 2R/3 and saturates at high incidence.
  const flow = (-1.5 * axial) / (tip * pitchLimit * DEG)
  const target = collective(d, f, s, assisted, lift, flow)
  d.collective = track(d.collective, target, dt, f.aerobatic ? 0.029 : 0.054)
  d.thrust = lift * r * clamp(r * d.collective + flow, -1.1 * r, 1.1 * r)
  d.force.x += d.thrust * x
  d.force.y += d.thrust * y
  d.force.z += d.thrust * z

  // Approximate induced power with edgewise inflow, plus rectangular-blade
  // profile drag (mean chord 9% of blade length) and bearing friction.
  const thrust = Math.abs(d.thrust)
  const vi2 = thrust / (2 * d.rho * area)
  const induced = 1.15 * thrust * Math.sqrt(Math.hypot(vi2, 0.5 * across ** 2) - 0.5 * across ** 2)
  const bladeArea = 2 * f.blade * (0.09 * f.blade)
  const cd = 0.0055 * (1 + 0.9 * d.collective ** 2)
  const profile = (d.rho * bladeArea * cd * tip * r * ((tip * r) ** 2 + 3 * across ** 2)) / 8
  const friction = 0.025 * f.mass * omega * r

  // The mechanically coupled tail and cyclic keep working in hold. Charge
  // the head for their work even at zero collective. Only the signed force
  // times airspeed term can transfer energy back into the rotor.
  const tailLift = Math.abs(d.tail * authority) / (0.75 * f.length)
  const tailPower = tailLift * Math.sqrt(tailLift / (2 * d.rho * area * 0.16 ** 2))
  const controlPower =
    authority * (Math.max(0, hub * (z * d.omega.x - x * d.omega.z)) + Math.max(0, d.tail * d.omega.y))
  const load = d.thrust * axial + induced + profile + friction + tailPower + controlPower
  const reaction = drive(d, f, omega, load, dt)
  const tail = d.torque.y + reaction / Math.max(0.1, authority)
  d.tail = track(d.tail, clamp(tail, -f.mass * 1.4, f.mass * 2.6), dt, 0.028)
  d.torque.set(hub * z * authority, d.tail * authority - reaction, -hub * x * authority)
}
