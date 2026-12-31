export const DEG = Math.PI / 180
export const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(high, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const track = (x: number, target: number, dt: number, lag: number) => mix(x, target, 1 - Math.exp(-dt / lag))
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
