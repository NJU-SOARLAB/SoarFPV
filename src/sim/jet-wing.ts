// Existing callers enter through the turbojet ECU or the stand. Both
// share the airframe integrator and static polar with the electric fleet.
export { flyWing as jetWing } from './wing-flight'
export { wingPolar as jetPolar } from './wing-model'
