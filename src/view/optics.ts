import * as T from 'three/webgpu'
import { pass, vec2, vec3, vec4, screenUV, screenSize, smoothstep, mix } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import type { FlightRenderer } from './gpu'
import type { Stage } from './scene'

// All lens and lighting work runs before the separate, sharply drawn OSD.
// Use the native render target's exact pixel dimensions and sample count.
export function opticalPass(renderer: FlightRenderer, scene: Stage, camera: T.PerspectiveCamera) {
  const site = scene.site.place
  const frame = pass(scene, camera)
  const source = frame.getTextureNode()
  const pipeline = new T.RenderPipeline(renderer)
  const depth = frame.getTextureNode('depth')
  // Three reconstructs view-space normals from depth when the normal node
  // is null. This avoids a second full geometry pass or a normal attachment.
  const occlusion = ao(depth, null as unknown as T.Node, camera)
  occlusion.radius.value = site.indoor ? 0.68 : 1.18
  occlusion.samples.value = 8
  occlusion.thickness.value = site.indoor ? 0.42 : 0.85
  occlusion.scale.value = 1.16
  const texture = occlusion.getTextureNode()
  const sample = (x: number, y: number) => texture.sample(screenUV.add(vec2(x, y).div(screenSize))).r
  const filtered = sample(-0.75, 0.5)
    .add(sample(0.75, -0.5))
    .add(sample(0.5, 0.75))
    .add(sample(-0.5, -0.75))
    .mul(0.25)
  const contact = mix(0.42, 1, filtered)
  const bloomPass = bloom(source, site.night ? 0.29 : site.indoor ? 0.22 : 0.115, 0.36, site.night ? 0.73 : 1.24)
  const distance = screenUV.sub(0.5).length()
  const vignette = smoothstep(0.23, 0.76, distance).mul(0.165).oneMinus()
  const light = source.rgb.mul(contact).add(bloomPass.rgb)
  // Subtle cool shadows and a warm shoulder. Tone mapping and the display
  // transform are applied exactly once by RenderPipeline.
  const balance = mix(vec3(0.926, 0.987, 1.04), vec3(1.035, 1.005, 0.976), smoothstep(0.045, 0.84, light.g))
  pipeline.outputNode = vec4(light.mul(balance).mul(vignette), source.a)
  return {
    render: () => pipeline.render(),
    dispose() {
      pipeline.dispose()
      occlusion.dispose()
      bloomPass.dispose()
      frame.dispose()
    },
  }
}
