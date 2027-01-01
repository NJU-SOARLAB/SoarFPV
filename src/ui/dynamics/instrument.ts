import type { BenchSetup, Sample } from '../../sim/bench-solver'
import type { Frame } from '../../sim/fleet'
import { clamp, DEG } from '../../sim/math'
import { axisName, format, l } from './labels'
import { wingInstrument } from './wing'

// All instrument drawings use the exact sample under the scope cursor.
export function instrument(host: HTMLElement, f: Frame, b: BenchSetup) {
  if (f.kind === 'wing' && b.test === 'aero' && b.study !== 'polar') return wingInstrument(host, b.study === 'glide')
  if (b.test === 'rates') {
    const stick = (
      x: number,
      active: boolean,
    ) => `<g transform="translate(${x} 65)" stroke="${active ? '#638493' : '#3c5460'}">
        <rect x="-37" y="-37" width="74" height="74" rx="10" fill="#0e191f"/>
        <path d="M-35 0H35M0-35V35" stroke-dasharray="3 3"/>
        <circle fill="none" opacity=".5" r="23"/>
        <g class="lab-stick" stroke="none" fill="${active ? 'var(--acid)' : 'var(--lab-cyan)'}"><circle r="11" opacity=".14"/><circle r="5"/></g>
      </g>`
    host.innerHTML = `<svg viewBox="0 0 200 144">${stick(54, b.axis === 'yaw')}${stick(146, b.axis !== 'yaw')}
      <text x="100" y="128" fill="#dbe6eb">${axisName(b)} <tspan fill="var(--acid)"/></text></svg>`
    const [left, right] = host.querySelectorAll('.lab-stick')
    const label = host.querySelector('tspan')!
    return (p: Sample) => {
      const amount = p.dial * 0.31
      left.setAttribute('transform', `translate(${b.axis === 'yaw' ? amount : 0} ${31 - b.stick * 0.62})`)
      right.setAttribute(
        'transform',
        `translate(${b.axis === 'roll' ? amount : 0} ${b.axis === 'pitch' ? amount : 0})`,
      )
      label.textContent = format(p.dial, 0) + '%'
    }
  }
  if (b.test === 'pitch' || (b.test === 'aero' && f.kind === 'wing')) {
    host.innerHTML = `<svg viewBox="0 0 200 144">
      <g stroke="#79e5ff" opacity=".5" fill="none"><path d="M7 35H51l-5-4m5 4-5 4M7 89H51l-5-4m5 4-5 4M7 62H193" stroke-dasharray="4 3"/>
      <circle cx="100" cy="62" r="43" stroke-dasharray="1 5"/></g>
      <g class="lab-section">
        <path d="M29 62C32 43 81 46 171 62Q66 ${b.test === 'pitch' ? 83 : 72} 29 62" fill="#d4fa3a23" stroke="var(--acid)" stroke-width="1.6"/>
        <path d="M21 62H179" stroke="#f0f9cb" stroke-dasharray="5 4"/>
        <circle cx="100" cy="62" r="3" fill="var(--acid)"/>
      </g>
      <text x="100" y="129" fill="#dbe6eb">${b.test === 'pitch' ? l('螺距', 'Pitch') : l('分离', 'Separation')} <tspan fill="var(--acid)"/></text>
    </svg>`
    const blade = host.querySelector('.lab-section')!,
      label = host.querySelector('tspan')!
    return (p: Sample, separation?: number) => {
      blade.setAttribute('transform', `rotate(${p.dial} 100 62)`)
      label.textContent = separation === undefined ? format(p.dial, 2) + '°' : Math.round(separation * 100) + '%'
    }
  }
  const polar = (deg: number, r: number) =>
    `${(100 + r * Math.sin(deg * DEG)).toFixed(2)} ${(82 - r * Math.cos(deg * DEG)).toFixed(2)}`
  const arc = `M${polar(-122, 67)}A67 67 0 1 1 ${polar(122, 67)}`
  const title =
    f.kind === 'heli'
      ? l('主旋翼', 'HEAD')
      : f.kind === 'quad'
        ? l('电机均值', 'MOTOR AVG')
        : f.tiltrotor
          ? l('前电机', 'FRONT AVG')
          : f.engine === 'jet'
            ? l('涡轮', 'TURBINE')
            : l('电机', 'MOTOR')
  host.innerHTML = `<svg viewBox="0 0 200 148">
    <path d="${arc}" fill="none" stroke="#35474f" stroke-width="6"/>
    <path class="lab-arc" d="${arc}" fill="none" stroke="var(--acid)" stroke-width="6" pathLength="100"/>
    ${Array.from({ length: 51 }, (_, i) => {
      const angle = -122 + (i * 244) / 50
      return `<path d="M${polar(angle, i % 5 ? 59 : 54)}L${polar(angle, 62)}" stroke="${i % 5 ? '#5a7685' : '#c8dbe3'}"/>`
    }).join('')}
    <path class="lab-needle" d="M96 3H104L100 10Z" fill="var(--acid)"/>
    <text x="100" y="61" class="lab-dial-label">${title}</text>
    <text x="100" y="94" class="lab-rpm" fill="#f4fbff"></text>
    <text x="100" y="111" fill="var(--acid)">rpm</text>
    <text x="100" y="137" class="lab-dial-label lab-limit">MAX　${f.maxRPM}</text>
    </svg>`
  const progress = host.querySelector('.lab-arc')!,
    needle = host.querySelector('.lab-needle')!,
    limit = host.querySelector('.lab-limit')!,
    rpm = host.querySelector('.lab-rpm')!
  return (p: Sample) => {
    const portion = clamp(p.dial / f.maxRPM)
    progress.setAttribute('stroke-dasharray', `${portion * 100} 100`)
    needle.setAttribute('transform', `rotate(${portion * 244 - 122} 100 82)`)
    rpm.textContent = format(p.dial, 0)
    if (p.egt !== undefined) limit.textContent = 'EGT ' + format(p.egt, 0) + '°C'
  }
}
