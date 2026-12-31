import * as T from 'three/webgpu'
import { attribute, texture, uv, vec2 } from 'three/tsl'

// Cargo placards, serial stamps and city lightboxes share a single atlas and
// a single instanced draw. Text is printed once when a site is constructed.
const cargo = ['CIRRUS', 'SOAR LAB', 'MERIDIAN', 'AERO  08', 'COAST', 'OVERLAND', 'HIGHLINE', 'NORTH']
const highStreet = ['QUARTZ', 'NIGHT  07', 'LOFT', 'ALTITUDE', 'LUMEN', 'MOTION', 'TRACKSIDE', 'APOGEE']
const color = ['#fd823a', '#d3ff42', '#4fd7fc', '#ff517f', '#ffe8b9', '#95a9ff', '#41ebde', '#ffb43b']
function makeSheet() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1280
  const g = canvas.getContext('2d')!
  for (let i = 0; i < 40; i++) {
    const n = i % 8
    g.save()
    g.translate((i % 4) * 512, Math.floor(i / 4) * 128)
    g.beginPath()
    g.rect(0, 0, 512, 128)
    g.clip()
    const category = Math.floor(i / 8)
    const tint = color[n]
    if (category === 0) {
      g.fillStyle = ['#742d1e', '#15435d', '#1d4141', '#644734', '#345062', '#1c3251', '#13414c', '#88451d'][n]
      g.fillRect(0, 0, 512, 128)
      g.fillStyle = '#f5efe1'
      for (let j = 0; j < 3; j++) {
        const x = 16 + j * 21
        g.beginPath()
        g.moveTo(x, 93)
        g.lineTo(x + 24, 28)
        g.lineTo(x + 38, 28)
        g.lineTo(x + 14, 93)
        g.fill()
      }
      g.font = 'italic 900 72px sans-serif'
      g.fillText(cargo[n], 104, 86, 377)
      g.fillRect(105, 97, 372, 3)
    } else if (category === 1) {
      g.fillStyle = '#181e23'
      g.fillRect(0, 0, 512, 128)
      g.fillStyle = '#ffca51'
      g.fillRect(16, 16, 103, 96)
      g.fillStyle = '#242124'
      g.font = 'bold 62px sans-serif'
      g.fillText((n + 11).toString(), 25, 87)
      g.fillStyle = '#f2ede1'
      g.font = 'bold 38px monospace'
      g.fillText('SPXU  ' + (204871 + n * 6173), 146, 53, 335)
      g.font = 'bold 18px monospace'
      g.fillText('MAX  30 480 KG      45 G1', 149, 80)
      for (let j = 0; j < 72; j++) g.fillRect(147 + j * 4.52, 86, (j % 3) + 1, 23)
    } else if (category === 2) {
      g.fillStyle = '#0a151e'
      g.fillRect(0, 0, 512, 128)
      g.strokeStyle = tint
      g.lineWidth = 4
      g.beginPath()
      g.roundRect(7, 7, 498, 114, 7)
      g.stroke()
      g.shadowColor = tint
      g.shadowBlur = 15
      g.font = (n % 2 ? 'italic 900 ' : 'bold ') + '75px sans-serif'
      g.textAlign = 'center'
      g.fillStyle = tint
      g.fillText(highStreet[n], 256, 91, 442)
    } else if (category === 3) {
      g.fillStyle = ['#204c60', '#723647', '#165352', '#163b58'][n % 4]
      g.fillRect(0, 0, 512, 128)
      g.strokeStyle = '#ffffff'
      g.lineWidth = 3
      g.strokeRect(8, 8, 496, 112)
      g.font = 'bold 48px sans-serif'
      g.fillStyle = '#f5f3e7'
      g.fillText(['AIRPORT', 'SKYWAY', 'DISTRICT', 'EAST GATE'][n % 4], 27, 63, 274)
      g.font = '600 26px monospace'
      g.fillText('GRID  ' + (18 + n) + '   /   0' + (n + 1), 29, 98)
      g.font = 'bold 90px sans-serif'
      g.fillText(n % 2 ? '→' : '←', 375, 91, 101)
    } else {
      g.fillStyle = '#132332'
      g.fillRect(0, 0, 512, 128)
      g.fillStyle = '#e6a637'
      g.fillRect(0, 0, 126, 128)
      g.fillStyle = '#12181b'
      g.font = '900 88px sans-serif'
      g.fillText('0' + (n + 1), 9, 94, 104)
      g.fillStyle = '#f5f1de'
      g.font = 'bold 46px sans-serif'
      g.fillText(
        ['AIRFRAME', 'SERVICE', 'AVIONICS', 'CHARGING', 'WORKSHOP', 'FLIGHT OPS', 'GATE', 'SOUTH'][n],
        147,
        63,
        336,
      )
      g.font = 'bold 21px monospace'
      g.fillText('S O A R    /    H A N G A R', 148, 98, 322)
    }
    g.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}

export class Signs {
  private entries: { tile: number; transform: T.Matrix4 }[] = []
  put(tile: number, x: number, y: number, z: number, w: number, h: number, yaw = 0) {
    const transform = new T.Matrix4().makeRotationY(yaw)
    transform.scale(new T.Vector3(w, h, 1)).setPosition(x, y, z)
    this.entries.push({ tile, transform })
  }
  attach(parent: T.Object3D) {
    if (!this.entries.length) return
    const geometry = new T.PlaneGeometry()
    const panel = new T.InstancedBufferAttribute(new Float32Array(4 * this.entries.length), 4)
    geometry.setAttribute('panel', panel)
    const info = attribute('panel', 'vec4')
    const tc = uv().sub(0.5).mul(0.973).add(0.5).mul(vec2(0.25, 0.1)).add(info.xy)
    const mat = new T.MeshBasicNodeMaterial()
    mat.colorNode = texture(makeSheet(), tc).rgb.mul(info.z)
    const mesh = new T.InstancedMesh(geometry, mat, this.entries.length)
    this.entries.forEach(({ tile, transform }, i) => {
      mesh.setMatrixAt(i, transform)
      panel.setXYZW(
        i,
        (tile % 4) / 4,
        1 - (Math.floor(tile / 4) + 1) / 10,
        tile >= 32 ? 1.08 : tile >= 16 ? 2.6 : 0.79,
        0,
      )
    })
    mesh.computeBoundingSphere()
    parent.add(mesh)
    this.entries.length = 0
  }
}
