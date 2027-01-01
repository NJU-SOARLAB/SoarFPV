// Deterministic control inputs for the optional documentation captures.
// No keyframed aircraft motion: after an initial spawn, every position,
// attitude, gate crossing and motor speed comes from the flight integrator.
export const sorties = [
  {
    id: 'under',
    map: 'field',
    type: 'spark5',
    camera: 'fpv',
    mount: 9,
    start: [101.663, 1.799, 195.322, 0, 16],
    duration: 4.5,
    still: 2.37,
  },
  {
    id: 'clearance',
    map: 'field',
    type: 'spark5',
    camera: 'chase',
    start: [-15.6, 6, -89, 0, 16],
    duration: 4.5,
    still: 2.36,
  },
  {
    id: 'soar',
    map: 'meadow',
    type: 'cirrus',
    start: [0, 160, -46, 0, 8.08],
    duration: 19,
    still: 11.95,
    weather: { wind: 1, windDirection: 90, turbulence: 0.21, thermals: 3.6, mixingHeight: 975, cloudBase: 675 },
  },
  { id: 'hangar', map: 'hangar', type: 'whoop3', mode: 'trial', camera: 'fpv', mount: 5, duration: 5, still: 1.08 },
  { id: 'runway', map: 'field', type: 'trainer', cold: true, orbit: 4.58, duration: 10, still: 9.65 },
  {
    id: 'canopy',
    map: 'field',
    type: 'trainer',
    start: [0, 12, 67, 0, 17],
    camera: 'fpv',
    mount: -4,
    duration: 3.8,
    still: 2.35,
  },
  { id: 'ridge', map: 'sierra', type: 'atlas7', start: [-74, 204, 440, 0.08, 17], duration: 4.5, still: 2 },
  { id: 'bridge', map: 'islands', type: 'turbine', start: [39, 87, -118, 0.13], duration: 6.5, still: 2.6 },
  { id: 'dock', map: 'docks', type: 'zen700', start: [-84, 36, 40, 0.58, 2.3], duration: 5, still: 1.7 },
  { id: 'neon', map: 'garage', type: 'spark5', mode: 'trial', camera: 'fpv', mount: 9, duration: 4.5, still: 2.55 },
  { id: 'roll', map: 'canyon', type: 'pattern', start: [28, 118, 259, -0.031], duration: 4, still: 1.15 },
  { id: 'pad', map: 'hangar', type: 'whoop3', mode: 'target', camera: 'fpv', mount: 0, duration: 2.7, still: 0.68 },
  { id: 'tower', map: 'metro', type: 'vector', start: [29, 42, 172, 0], duration: 5, still: 2.45 },
  {
    id: 'flyby',
    map: 'field',
    type: 'vector',
    start: [0, 5.6, 130, 0.01, 32],
    camera: 'pilot',
    duration: 4.5,
    still: 1.91,
  },
  { id: 'low', map: 'field', type: 'zen550', start: [0, 3.6, 43, 0, 1.2], duration: 4.5, still: 2.35 },
  {
    id: 'gimbal',
    map: 'docks',
    type: 'aura3s',
    camera: 'fpv',
    mount: -18,
    start: [-116, 42, 110, 0.47, 10],
    duration: 5.2,
    still: 2.1,
  },
  { id: 'lab', map: 'hangar', type: 'omninxt', start: [0, 1.7, 18, 0.035, 1], duration: 4.3, still: 2.17 },
  { id: 'inverted', map: 'field', type: 'rift580', start: [0, 16, 52, 0, 0], duration: 6.3, still: 2.62 },
  { id: 'tilt', map: 'field', type: 'zmo', cold: true, duration: 16, still: 8.2 },
]

export function position(s, shot) {
  if (!shot.start) return
  const [x, y, z, heading, speed] = shot.start
  if (shot.weather) s.world.air.configure(shot.weather)
  s.place(x, z, heading).launch(y, speed ?? s.f.cruise, shot.id === 'soar')
}
const bell = (time, start, duration) =>
  time > start && time < start + duration ? Math.sin(((time - start) * Math.PI) / duration) : 0
export function pilot(s, shot, t) {
  const input = { throttle: 0.5, pitch: 0, roll: 0, yaw: 0, assist: true }
  switch (shot.id) {
    case 'under':
    case 'clearance':
      input.pitch = -0.159
      break
    case 'soar':
      input.throttle = 0
      input.roll = 0.44 * bell(t, 7.8, 9.2)
      input.yaw = 0.12 * bell(t, 8, 8.1)
      break
    case 'tilt':
      if (t > 0.1 && s.phase === 'off') s.arm(0)
      input.throttle = s.phase !== 'live' ? 0 : t < 6.85 ? 0.85 : 0.5
      input.cruise = t > 7.2 && t < 12
      break
    case 'lab':
      input.roll = 0.43 * bell(t, 0.1, 1.52) - 0.4 * bell(t, 1.61, 1.83)
      input.pitch = -0.325
      input.yaw = -0.26 * bell(t, 0, 2.18)
      input.throttle = 0.54
      break
    case 'gimbal':
      input.roll = 0.38 * bell(t, 0.2, 4.88)
      input.pitch = -0.72
      input.yaw = -0.235 * bell(t, 1.1, 3.76)
      break
    case 'inverted': {
      input.assist = false
      const bank = s.dyn.roll,
        target = t > 0.72 && t < 3.6 ? Math.PI : 0
      const error = Math.atan2(Math.sin(target - bank), Math.cos(target - bank))
      const rate = Math.max(-1, Math.min(1, error * 0.82 + s.dyn.omega.z * 0.118))
      input.roll = Math.sign(rate) * Math.sqrt(Math.abs(rate))
      const angle = Math.cos(bank)
      const collect =
        (0.35 + Math.max(-0.28, Math.min(0.41, (16 - s.pos.y) * 0.071 - s.vel.y * 0.09))) *
        Math.max(-1, Math.min(1, angle * 2.6))
      input.throttle = 0.5 + collect * 0.56
      input.pitch = Math.max(-0.18, Math.min(0.18, -s.dyn.pitch * 1.7 * Math.sign(angle)))
      break
    }
    case 'runway':
      if (t > 0.19 && s.phase === 'off') s.power(true)
      input.throttle = s.phase === 'live' ? Math.min(1, s.elapsed * 1.54) : 0
      input.pitch = 0.19 * bell(t, 6.3, 2.8)
      input.roll = 0.22 * bell(t, 8.5, 1.76)
      break
    case 'hangar':
      input.pitch = -0.41 - 0.52 * bell(t, 1.85, 3.6)
      input.throttle = 0.5 + 0.073 * bell(t, 2.5, 1.7)
      break
    case 'neon':
      input.pitch = -0.27 - 0.23 * bell(t, 1.34, 3.1)
      input.throttle = 0.5 + 0.025 * bell(t, 2, 1.3)
      break
    case 'canopy':
      input.throttle = 0.65
      input.roll = 0.35 * bell(t, 0, 1.8) - 0.52 * bell(t, 1.69, 2.1)
      input.pitch = -0.17 * bell(t, 0.02, 2) + 0.22 * bell(t, 2, 1.75)
      break
    case 'flyby':
      input.throttle = 0.61
      input.gearUp = t < 0.16
      input.roll = 0.29 * bell(t, 1.44, 2.03)
      input.pitch = 0.33 * bell(t, 2.2, 2)
      break
    case 'ridge':
      input.pitch = -0.77
      input.roll = -0.48 * bell(t, 0.1, 2.83) + 0.52 * bell(t, 2.93, 1.66)
      input.yaw = -0.18 * bell(t, 0.28, 2.1) + 0.31 * bell(t, 2.48, 2)
      input.throttle = 0.44 + 0.12 * bell(t, 2.55, 2)
      break
    case 'bridge':
      input.throttle = 0.55
      input.roll = -0.46 * bell(t, 0.14, 2.33) + 0.57 * bell(t, 2.83, 3.56)
      input.pitch = -0.104 * bell(t, 0.02, 3.2) + 0.29 * bell(t, 3.35, 2.94)
      break
    case 'dock':
      input.pitch = -0.44 * bell(t, 0.02, 4.9)
      input.yaw = -0.28 * bell(t, 0.09, 3.75)
      input.roll = 0.61 * bell(t, 0, 2.4) - 0.386 * bell(t, 2.65, 2.39)
      input.throttle = 0.53 - 0.097 * bell(t, 0.02, 2.24)
      break
    case 'roll':
      input.throttle = 0.78
      input.assist = false
      input.pitch = 0.064 + 0.13 * bell(t, 0.001, 1.04)
      input.roll = 0.76 * bell(t, 0.72, 1.49)
      break
    case 'tower':
      input.throttle = 0.63
      input.roll = 0.26 * bell(t, 0.04, 2.15) - 0.42 * bell(t, 2.28, 2.64)
      input.pitch = -0.09 * bell(t, 1, 2.9)
      break
    case 'low':
      input.pitch = -0.37 * bell(t, 0.03, 4.08)
      input.roll = 0.274 * bell(t, 0.01, 1.86) - 0.396 * bell(t, 1.95, 2.28)
      input.throttle = 0.56
      input.yaw = 0.23 * bell(t, 0.28, 3.73)
      break
    case 'pad':
      input.pitch = -0.14 * bell(t, 0.94, 1.65)
      break
  }
  return input
}
