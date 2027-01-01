import { derivativeSpecs, type Derivative, type Perturbation, type Sweep, type Sample } from '../../sim/bench-solver'
import { icon } from '../common'
import { format, l, perturbation } from './labels'

const inputSymbols: Record<Perturbation, string> = {
  alpha: 'α',
  beta: 'β',
  p: 'p',
  q: 'q',
  r: 'r',
  alphaDot: 'α̇',
  betaDot: 'β̇',
  elevator: 'δe',
  aileron: 'δa',
  rudder: 'δr',
  flap: 'δf',
}
const coefficient = { cl: 'L', cm: 'm', clRoll: 'ℓ', cy: 'Y', cn: 'n' }
const groups: Derivative[][] = [
  ['Cmq', 'CLq', 'Cmadot', 'CLadot', 'Cmalpha', 'CLalpha'],
  ['Clp', 'Clr', 'Cnr', 'Cnp', 'CYbeta', 'Clbeta', 'Cnbeta', 'CYp', 'CYr', 'CYbdot', 'Clbdot', 'Cnbdot'],
  ['Cmde', 'CLde', 'Clda', 'Cnda', 'Cndr', 'CYdr', 'Cldr', 'CLdf', 'Cmdf'],
]

function symbol(key: Derivative) {
  const [x, y] = derivativeSpecs[key]
  return `C<sub>${coefficient[y]},${inputSymbols[x]}</sub>`
}
function title(key: Derivative) {
  const [x, y] = derivativeSpecs[key]
  const output = {
    cl: l('升力', 'Lift'),
    cm: l('俯仰', 'Pitch'),
    clRoll: l('滚转', 'Roll'),
    cy: l('侧力', 'Side force'),
    cn: l('偏航', 'Yaw'),
  }[y]
  if (key === 'Cmq') return l('俯仰阻尼', 'Pitch damping')
  if (key === 'Clp') return l('滚转阻尼', 'Roll damping')
  if (key === 'Cnr') return l('偏航阻尼', 'Yaw damping')
  return perturbation(x).split(' ').slice(0, -1).join(' ') + ' → ' + output
}

export function derivativePicker(s: Sweep) {
  const d = s.derivative!
  const headers = [
    l('纵向', 'Longitudinal'),
    l('横向与航向', 'Lateral & directional'),
    l('舵效', 'Control effectiveness'),
  ]
  return `<div class="lab-coeff-list">
    <p>${l('下列为机型基准导数。选择任一项，用当前工况测量局部导数。', 'Select a reference derivative to measure its local value under the current conditions.')}</p>
    ${groups
      .map(
        (keys, i) =>
          `<section><h3>${headers[i]}</h3><div>${keys
            .map(
              (k) => `<button data-derivative="${k}" aria-pressed="${k === d.key}">
       <strong>${symbol(k)}</strong><b>${format(d.design[k], 4)}</b><small>${title(k)}</small></button>`,
            )
            .join('')}</div></section>`,
      )
      .join('')}
  </div>`
}

export function wingSummary(s: Sweep) {
  if (s.derivative) {
    const [x] = derivativeSpecs[s.derivative.key]
    const ratio =
      s.variable === 'angularRate'
        ? inputSymbols[x] + ' · ' + (x === 'alphaDot' || x === 'q' ? 'c̄' : 'b') + ' / (2V)'
        : s.variable === 'surface'
          ? inputSymbols[x] + ' / 100%'
          : inputSymbols[x] + ' · π / 180°'
    return `<div class="lab-wing-bar">
      <button data-act="coefficient" aria-haspopup="dialog" title="${l('选择气动导数', 'Select a derivative')}">
        <strong>${symbol(s.derivative.key)}</strong>${title(s.derivative.key)} ${icon('more', 16)}
      </button>
      <div class="lab-basis">${ratio} <b data-basis></b></div>
      <div>${l('模型值', 'Model')} <b data-design></b></div>
    </div>`
  }
  if (s.glide)
    return `<div class="lab-wing-bar lab-glide-bar">
    <button data-act="minSink">${l('最小下沉', 'Min sink')} <b></b></button>
    <button data-act="bestGlide">${l('最佳滑翔', 'Best glide')} <b></b></button>
    <button data-act="trim">${l('用此配平测导数', 'Use trim for derivatives')} ${icon('right', 15)}</button>
    <span data-invalid-trim role="status" hidden></span>
  </div>`
  return ''
}

export function wingReadout(root: HTMLElement, s: Sweep) {
  if (s.derivative) {
    const { key, design } = s.derivative
    root.querySelector('[data-design]')!.textContent = format(design[key], 4)
    const basis = root.querySelector('[data-basis]')!
    return (p: Sample) => {
      basis.textContent = '= ' + format(p.dial, 4)
    }
  }
  if (s.glide) {
    for (const k of ['minSink', 'bestGlide'] as const) {
      const button = root.querySelector<HTMLButtonElement>(`[data-act="${k}"]`)!
      const p = s.points[s.glide[k]]
      button.disabled = !p
      button.querySelector('b')!.textContent = p ? format(p.x, 1) + ' m/s' : '—'
      button.title = p ? (k === 'minSink' ? format(p.values[0], 3) + ' m/s' : 'L/D ' + format(p.values[1], 2)) : ''
    }
    const trim = root.querySelector<HTMLButtonElement>('[data-act=trim]')!
    const status = root.querySelector<HTMLElement>('[data-invalid-trim]')!
    return (p: Sample) => {
      const reason = p.untrimmed
      trim.hidden = !!reason
      status.hidden = !reason
      status.textContent = reason
        ? {
            lift: l('升力不足，无法配平', 'No trim · insufficient lift'),
            control: l('升降舵到限，无法配平', 'No trim · elevator limit'),
            drag: l('阻力超过重力，无法配平', 'No trim · drag exceeds weight'),
            balance: l('未找到平衡解', 'No trim solution'),
          }[reason]
        : ''
    }
  }
  return undefined
}

// The glide arrow is the velocity direction, not the fuselage pitch.
// The derivative dial reports real dynamic pressure, independent of trim.
export function wingInstrument(host: HTMLElement, glide: boolean) {
  host.innerHTML = `<svg viewBox="0 0 200 144" class="lab-wing-gauge">
    <text x="100" y="23" class="lab-dial-label">${glide ? l('下降角', 'DESCENT ANGLE') : l('动压', 'DYNAMIC PRESSURE')}</text>
    <text x="100" y="61" class="lab-rpm" data-reading fill="var(--acid)"/>
    ${
      glide
        ? `<path d="M20 82H180" stroke="#628095" stroke-dasharray="4 4"/>
    <path data-flight-path d="M20 82H178m-9 -5 9 5-9 5" stroke="#64dafa" stroke-width="2" fill="none"/>`
        : `<path d="M20 86H180" stroke="#4a5b66" stroke-width="3" stroke-dasharray="1 6"/>
    <path data-normalized stroke-width="4" stroke="#64dafa"/>
    <text data-unit x="100" y="107" fill="#c5d5dc"/>`
    }
    <text data-weight x="100" y="129" fill="#c5d5dc"/>
  </svg>`
  const reading = host.querySelector('[data-reading]')!
  const weight = host.querySelector('[data-weight]')!
  const path = host.querySelector('[data-flight-path]')
  const normal = host.querySelector('[data-normalized]')
  const unit = host.querySelector('[data-unit]')
  return (p: Sample, _sep?: number, s?: Sweep) => {
    if (s?.glide) {
      reading.textContent = p.untrimmed ? '—' : format(p.dial, 2) + '°'
      path!.setAttribute('visibility', p.untrimmed ? 'hidden' : 'visible')
      const length = Math.min(158, 26 / Math.max(0.01, Math.sin((p.dial * Math.PI) / 180)))
      path!.setAttribute('d', `M20 82h${length}m-9 -5 9 5-9 5`)
      path!.setAttribute('transform', `rotate(${p.dial} 20 82)`)
      weight.textContent = format(s.glide.mass, 3) + ' kg'
    } else if (s?.derivative) {
      const { pressure, design, mass } = s.derivative
      reading.textContent = format(pressure, pressure < 10 ? 2 : 0) + ' Pa'
      const distance = (78 * p.x) / s.points[s.points.length - 1].x
      normal!.setAttribute('d', `M100 86h${distance}`)
      unit!.textContent = 'c̄ ' + format(design.chord, 3) + ' m'
      weight.textContent = format(mass, 3) + ' kg'
    }
  }
}
