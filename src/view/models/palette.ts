import * as T from 'three/webgpu'
import { attribute } from 'three/tsl'
import { mergeModelIndices, type ModelIndices } from '../model-lod'

// gltfpack emits a single rigid node with multiple indexed paint groups.
// Put their PBR constants into vertex attributes once. This keeps the
// original triangles, hard edges and highlights without one draw per colour.
// Textured materials (e.g. twill) remain separate.
export function batchPaint(model: T.Group, levels?: ModelIndices) {
  const groups = new Map<T.Object3D, T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[]>()
  model.traverse((m) => {
    if (!(m instanceof T.Mesh) || !(m.material instanceof T.MeshStandardMaterial) || !m.parent) return
    if (m.material.map || m.material.transparent || !m.geometry.index || !m.geometry.hasAttribute('normal')) return
    if (m.position.lengthSq() || m.quaternion.w !== 1 || m.scale.x !== 1 || m.scale.y !== 1 || m.scale.z !== 1)
      return
    if (!groups.has(m.parent)) groups.set(m.parent, [])
    groups.get(m.parent)!.push(m)
  })
  for (const [group, parts] of groups) {
    if (parts.length < 2) continue
    const count = parts.reduce((n, m) => n + m.geometry.attributes.position.count, 0)
    const indexCount = parts.reduce((n, m) => n + m.geometry.index!.count, 0)
    const index = count < 65536 ? new Uint16Array(indexCount) : new Uint32Array(indexCount)
    const position = new T.BufferAttribute(new Float32Array(count * 3), 3)
    const normal = new T.BufferAttribute(new Float32Array(count * 3), 3)
    const color = new T.BufferAttribute(new Float32Array(count * 3), 3)
    const finish = new T.BufferAttribute(new Float32Array(count * 2), 2)
    const glow = new T.BufferAttribute(new Float32Array(count * 3), 3)
    let off = 0,
      start = 0
    for (const m of parts) {
      const a = m.geometry.attributes,
        p = a.position,
        n = a.normal,
        mat = m.material,
        c = mat.color
      const e = mat.emissive.clone().multiplyScalar(mat.emissiveIntensity)
      for (let j = 0; j < p.count; j++) {
        const i = off + j
        position.setXYZ(i, p.getX(j), p.getY(j), p.getZ(j))
        normal.setXYZ(i, n.getX(j), n.getY(j), n.getZ(j))
        color.setXYZ(i, c.r, c.g, c.b)
        finish.setXY(i, mat.roughness, mat.metalness)
        glow.setXYZ(i, e.r, e.g, e.b)
      }
      const idx = m.geometry.index!
      for (let j = 0; j < idx.count; j++) index[start++] = idx.getX(j) + off
      off += p.count
    }
    const geometry = new T.BufferGeometry()
    geometry.setIndex(new T.BufferAttribute(index, 1))
    geometry.setAttribute('position', position)
    geometry.setAttribute('normal', normal)
    geometry.setAttribute('paintColor', color)
    geometry.setAttribute('finish', finish)
    geometry.setAttribute('glow', glow)
    if (levels) mergeModelIndices(geometry, parts, levels)
    for (const m of parts) {
      group.remove(m)
      m.geometry.dispose()
      m.material.dispose()
    }
    const material = new T.MeshStandardNodeMaterial({ side: T.DoubleSide })
    material.colorNode = attribute('paintColor', 'vec3')
    material.roughnessNode = attribute('finish', 'vec2').x
    material.metalnessNode = attribute('finish', 'vec2').y
    material.emissiveNode = attribute('glow', 'vec3')
    const mesh = new T.Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
}
