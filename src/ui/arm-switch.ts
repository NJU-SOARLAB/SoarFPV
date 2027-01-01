import { bindArm, detent, detectArm, reverseArm, sourceLabel, switchLevel, type Detent } from '../sim/switches'
import { axes, type Mapping } from '../sim/input'
import { tr } from './i18n'
import { icon, notify } from './common'

const mark = (value: number) => (value > 0 ? '+' : '') + Math.round(value * 100) + '%'

function endpoints(m: Mapping) {
  const e = m.armEnds,
    a = m.aux.arm
  if (e?.kind === 'axis') return [mark(e.off), mark(e.on)]
  if (a) return a.reverse ? ['+100%', '−100%'] : ['−100%', '+100%']
  if (e?.kind === 'pair') return ['B' + e.offButton, 'B' + m.buttons.arm]
  const states = [tr('松开'), tr('按下')]
  return e?.kind === 'single' && e.inverted ? states.reverse() : states
}

// Calibration is a draft until both physical positions are observed. Changing
// devices, cancelling, or leaving this tab cannot corrupt an existing binding.
export class ArmSwitch {
  off?: Detent
  private previous?: number
  cancel() {
    this.off = undefined
    this.previous = undefined
  }
  click(command: string, gp: Gamepad, m: Mapping) {
    if (command === 'off') {
      this.off = detent(gp)
      return
    }
    if (command === 'on' && this.off) {
      const binding = detectArm(this.off, gp, new Set(axes.map((k) => m.channels[k].axis)))
      if (!binding) {
        notify(tr('请只拨动一个两段开关，保持在解锁端再记录'))
        return
      }
      bindArm(m, binding)
      notify(tr('已记录两端。拨回上锁端，确认指示后保存。'))
    }
    if (command === 'flip') reverseArm(m)
    this.cancel()
  }
  render(m: Mapping) {
    const bound = m.operation.arm === 'latch' && !!sourceLabel(m, 'arm'),
      [off, on] = endpoints(m)
    const heading = this.off
      ? tr('拨到解锁端，然后记录 ARM。')
      : bound
        ? tr('拨动开关检查两端，再保存。进入飞行后从上锁端拨到解锁端。')
        : tr('先将开关拨到上锁端，记录 DISARM。再拨到另一端记录 ARM。')
    const detail = (text: string) => (bound && !this.off ? text : '—')
    return `<section class="arm-switch" aria-label="${tr('电机两段开关')}">
      <header><b>${icon('power', 17)} ${tr('电机两段开关')}</b><output data-arm-source>${this.off ? '1 / 2' : bound ? sourceLabel(m, 'arm') : tr('未设置')}</output></header>
      <div class="arm-gates" data-level="${this.off ? 'off' : ''}">
        <span><i></i><strong>DISARM</strong> ${tr('电机停')} <small>${detail(off)}</small></span>
        <span><i></i><strong>ARM</strong> ${tr('电机开')} <small>${detail(on)}</small></span>
      </div>
      <p class="binding-note" role="status">${heading}</p>
      <div class="arm-buttons"><button class="secondary" data-arm-map="${this.off ? 'on' : 'off'}">${this.off ? tr('记录 ARM') : bound ? tr('重新记录 DISARM') : tr('记录 DISARM')}</button>
      ${this.off ? `<button class="text-btn" data-arm-map="cancel">${tr('取消')}</button>` : bound ? `<button class="text-btn" data-arm-map="flip">${tr('对调两端')}</button>` : ''}</div>
    </section>`
  }
  probe(root: HTMLElement, gp: Gamepad, m: Mapping) {
    const bar = root.querySelector<HTMLElement>('.arm-gates')
    if (!bar) return
    if (this.off) {
      const binding = detectArm(this.off, gp, new Set(axes.map((k) => m.channels[k].axis)))
      bar.dataset.level = binding ? 'on' : 'off'
      const label = root.querySelector('output[data-arm-source]')!
      const next = binding ? (binding.aux ? 'A' + binding.aux.axis : 'B' + binding.button) + ' · 2 / 2' : '1 / 2'
      if (label.textContent !== next) label.textContent = next
    } else if (m.operation.arm === 'latch' && sourceLabel(m, 'arm')) {
      this.previous = switchLevel(gp, m, 'arm', this.previous)
      const level = this.previous === 1 ? 'on' : 'off'
      if (bar.dataset.level !== level) bar.dataset.level = level
    }
  }
}
