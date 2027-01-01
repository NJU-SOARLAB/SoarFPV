// Dev-only pixel test. A colored marker is actually rasterized 14 m
// down the chosen ray, then goes through MSAA, TAA, the lens and FSR.
// Read the scene canvas without the instrument canvas in front of it.
import { Mesh, MeshBasicMaterial, SphereGeometry, Vector3 } from 'three'
import { flightPathRay } from '../src/view/navigation.ts'
import { level } from '../src/sim/flight.ts'
import { prefs } from '../src/ui/common.ts'

export async function checkMarkers(game) {
  const { canvas, ship, camera, scene } = game
  const w = canvas.width,
    h = canvas.height
  const read = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  const marker = new Mesh(new SphereGeometry(0.17, 32, 16), new MeshBasicMaterial({ color: 0xff00da, fog: false }))
  scene.add(marker)
  Object.assign(prefs, { sensor: 'clean', upscale: 'fsr67', glow: 0, flare: 0, shutter: 0, temporal: true })
  game.resume()
  const results = []
  try {
    for (const [pitch, bank, tilt, fish, x, y, mode] of [
      [0, 0, 0, 0, 0.24, 0.19, 'ground'],
      [0.3, 0.6, 38, 100, -0.58, -0.33, 'ground'],
      [-0.8, -1.9, -8, 60, 0.43, 0.32, 'air'],
      [0.2, Math.PI, 30, 42, -0.31, 0.38, 'air'],
    ]) {
      prefs.vector = mode
      prefs.tilt = tilt
      prefs.fisheye = fish
      ship.launch(95, 12)
      ship.q.copy(level(0.3, pitch, bank))
      camera.follow(ship, 0, prefs, false)
      const ray = new Vector3(x, y, -1).applyQuaternion(camera.quaternion).normalize()
      ship.wind.set(2, 0, 0.7)
      ship.vel.copy(ray).multiplyScalar(12)
      if (mode === 'air') ship.vel.add(ship.wind)
      marker.position.copy(camera.position).addScaledVector(ray, 14)
      game.last = 0
      for (let i = 0; i < 18; i++) {
        if (game.frames.busy) await game.frames.next
        if (!game.renderer.frameAutoUpdate) game.renderer.updateFrame(1 / 60)
        game.loop(2000 + (i * 1000) / 60)
        cancelAnimationFrame(game.frameHandle)
        if (i === 17) read.drawImage(canvas, 0, 0)
        await game.renderer.device.queue.onSubmittedWorkDone()
      }
      const p = new Vector3()
      const status = flightPathRay(ship.vel, camera, p, mode === 'air' ? ship.wind : undefined)
      if (status !== 'visible') throw Error('Missing marker')
      const cx = ((1 + p.x) * w) / 2,
        cy = ((1 - p.y) * h) / 2
      const left = Math.floor(cx) - 32,
        top = Math.floor(cy) - 32
      const pixels = read.getImageData(left, top, 64, 64).data
      let hits = 0,
        dx = 0,
        dy = 0
      for (let i = 0; i < 4096; i++) {
        const r = pixels[4 * i],
          g = pixels[4 * i + 1],
          b = pixels[4 * i + 2]
        if (r < 120 || b < 120 || g > 135 || r < g * 1.35 || b < g * 1.3) continue
        dx += left + (i % 64) + 0.5 - cx
        dy += top + Math.floor(i / 64) + 0.5 - cy
        hits++
      }
      const error = Math.hypot(dx, dy) / hits
      if (hits < 12 || error > 1.2)
        throw Error('Marker mismatch at ' + bank + ' rad, pixels=' + hits + ', error=' + error)
      results.push({ pitch, bank, tilt, fish, mode, hits, errorPx: +error.toFixed(3) })
    }
  } finally {
    scene.remove(marker)
    marker.material.dispose()
    marker.geometry.dispose()
  }
  return results
}
