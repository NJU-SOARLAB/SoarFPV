import { ArmSwitch } from './arm-switch'
import { assignKey, defaultKeys, keyActions, keyLabels, keyText, type KeyAction, type Command } from '../sim/keys'
import { assignSource, SwitchLearn, switchLevel, type SwitchKind } from '../sim/switches'
import type { Frame } from '../sim/fleet'
import { storeTune, validTune } from '../sim/rates'
import { tuneFor } from './common'
import { TuneEditor } from './tuning'
import { AxisGuide } from '../sim/axis-guide'
import { tr } from './i18n'
import {
  axes,
  axisLabel,
  buttonLabel,
  Calibration,
  commands,
  defaultMap,
  deviceKey,
  loadProfile,
  pads,
  readSticks,
  storeProfile,
  validate,
  validateChannels,
  type Device,
  type Inputs,
  type Mapping,
} from '../sim/input'
import { $, $$, choices, devices, esc, icon, notify, slider, toggle } from './common'
import { save } from '../sim/mission'

const axisOptions = (n: number, active: number, button = false) => {
  return Array.from({ length: n + Number(button) }, (_, i) => i - Number(button))
    .map(
      (i) =>
        `<option value="${i}" ${i === active ? 'selected' : ''}>${i < 0 ? tr('不绑定') : (button ? 'B' : tr('轴 ')) + i}</option>`,
    )
    .join('')
}
export class ControlsPanel {
  private section: 'input' | 'switches' | 'tune'
  private readonly tuner: TuneEditor
  private keys = { ...defaultKeys }
  private keyCapture?: KeyAction
  private listen?: SwitchLearn
  private readonly armSwitch = new ArmSwitch()
  private device: Device
  private gp: Gamepad | undefined
  private mapping: Mapping
  private sampling?: Calibration
  private guide?: AxisGuide
  private beforeGuide?: Mapping
  private cancelSampling() {
    this.armSwitch.cancel()
    if (this.beforeGuide) this.mapping = this.beforeGuide
    this.beforeGuide = this.guide = this.sampling = undefined
  }
  private activePad() {
    const selected = this.gp
    return selected && pads().find((g) => g.index === selected.index && deviceKey(g) === deviceKey(selected))
  }
  private finishSampling() {
    if (!this.sampling) return true
    const gp = this.activePad()
    if (!gp) {
      notify(tr('连接设备并按一下手柄按键'))
      return false
    }
    const draft = structuredClone(this.mapping)
    this.sampling.sample(gp.axes)
    this.sampling.apply(draft)
    // An old AUX assignment may now be a stick. Let the pilot rebind
    // it on the switch tab, but still validate the entire profile on save.
    const error = validateChannels(draft, gp.axes.length)
    if (error) {
      notify(tr(error))
      return false
    }
    this.mapping = draft
    this.beforeGuide = this.sampling = undefined
    return true
  }
  private list = ''
  private last = 0
  constructor(
    readonly root: HTMLElement,
    readonly inputs: Inputs,
    readonly frame: Frame,
    tuning: boolean | 'collective',
    readonly dismiss: () => void,
  ) {
    this.section = tuning ? 'tune' : 'input'
    this.tuner = new TuneEditor(frame, structuredClone(tuneFor(frame)))
    if (tuning === 'collective' && frame.kind === 'heli') this.tuner.axis = 'throttle'
    this.keys = { ...inputs.keymap }
    this.device = inputs.device
    this.gp = inputs.gp ?? pads()[0]
    this.mapping = this.gp ? loadProfile(this.gp) : defaultMap()
    this.draw()
    this.root.onclick = (e) => {
      const target = (e.target as Element).closest('button')
      if (!target) return
      const data = target.dataset
      if (this.tuner.click(data)) {
        this.redrawInPlace()
        if (data.tuning === 'copy') notify(tr('已复制到横滚、俯仰和偏航'))
        return
      }
      if (data.panel) {
        // Going straight from the guided sweep to Buttons & AUX used to
        // restore the old axes, which could put throttle back on pitch.
        if (this.sampling && (data.panel === 'input' || !this.finishSampling())) return
        this.armSwitch.cancel()
        this.listen = this.keyCapture = undefined
        this.section = data.panel as typeof this.section
        this.draw()
        this.root.closest('dialog')!.scrollTop = 0
        return
      }
      if (data.keyAction) {
        this.keyCapture = this.keyCapture === data.keyAction ? undefined : (data.keyAction as KeyAction)
        this.redrawInPlace()
        return
      }
      if (data.pad === 'keys') {
        this.keyCapture = undefined
        this.keys = { ...defaultKeys }
        this.redrawInPlace()
        return
      }
      if (data.armMap && this.gp) {
        this.listen = undefined
        const sample = this.activePad()
        if (!sample) {
          this.armSwitch.cancel()
          this.redrawInPlace()
          return
        }
        this.armSwitch.click(data.armMap, sample, this.mapping)
        this.redrawInPlace()
        return
      }
      if (data.learn && this.gp) {
        this.armSwitch.cancel()
        const k = data.learn as Command
        this.listen =
          this.listen?.key === k
            ? undefined
            : new SwitchLearn(this.gp, k, new Set(axes.map((a) => this.mapping.channels[a].axis)))
        this.redrawInPlace()
        return
      }
      const val = target.dataset.val
      if (val) {
        if (this.sampling && val === this.device) return
        this.listen = this.keyCapture = undefined
        this.device = val as Device
        if (this.section !== 'tune') this.section = 'input'
        this.cancelSampling()
        if (!this.activePad()) {
          this.gp = pads()[0]
          this.mapping = this.gp ? loadProfile(this.gp) : defaultMap()
        }
        this.draw()
        return
      }
      if (target.dataset.pad === 'identify' && this.gp) {
        const gp = this.activePad()
        if (!gp) return
        this.cancelSampling()
        this.guide = new AxisGuide(gp.axes, this.mapping)
        this.draw()
        return
      }
      if (target.dataset.pad === 'cancel') {
        this.cancelSampling()
        this.draw()
        return
      }
      if (target.dataset.pad === 'factory') {
        this.cancelSampling()
        this.mapping = defaultMap(this.gp?.buttons.length)
        this.draw()
      }
      if (target.dataset.pad === 'center' && this.gp) {
        const gp = this.activePad()
        if (!gp) return
        this.sampling = new Calibration(gp.axes)
        this.draw()
      } else if (target.dataset.pad === 'finish' && this.sampling) {
        if (!this.finishSampling()) return
        notify(tr('已记录中位和轴行程，确认方向后保存'))
        this.draw()
      }
      if (target.dataset.pad === 'save') {
        if (this.listen || this.keyCapture || this.armSwitch.off) {
          notify(tr('请先完成或取消绑定'))
          return
        }
        if (!validTune(this.tuner.tune)) {
          notify(tr('请检查死区和曲线'))
          return
        }
        if (this.device === 'gamepad') {
          const gp = this.activePad()
          if (!gp) {
            notify(tr('连接设备并按一下手柄按键'))
            return
          }
          if (this.guide) {
            notify(tr('请先完成行程采样'))
            return
          }
          if (!this.finishSampling()) return
          const err = validate(this.mapping, gp.axes.length, gp.buttons.length)
          if (err) {
            this.redrawInPlace()
            notify(tr(err))
            return
          }
          this.inputs.choose(gp)
          if (!storeProfile(gp, this.mapping)) notify(tr('浏览器未允许保存，仅本次生效'))
          this.inputs.mapping = this.mapping
          save('preferredPad', deviceKey(gp))
        } else {
          this.inputs.device = this.device
          this.inputs.clear()
        }
        this.inputs.keymap = { ...this.keys }
        Object.assign(tuneFor(this.frame), this.tuner.tune)
        const stored =
          save('keys', this.keys) && storeTune(this.frame, this.tuner.tune) && save('device', this.device)
        this.dismiss()
        notify(stored ? tr('已切换到') + tr(devices[this.device]) : tr('浏览器未允许保存，仅本次生效'))
      }
    }
    this.root.onchange = (e) => {
      const el = e.target as HTMLInputElement
      if (el.dataset.numeric || el.dataset.knot) this.tuner.input(el, this.root, true)
    }
    this.root.oninput = (e) => {
      const input = e.target as HTMLInputElement
      const d = input.dataset,
        m = this.mapping
      if (d.rate || d.numeric || d.knot) {
        this.tuner.input(input, this.root)
        return
      }
      if (d.operation) {
        this.armSwitch.cancel()
        if (d.operation === 'arm' && input.value === 'press') delete m.armEnds
        m.operation[d.operation as Command] = input.value as SwitchKind
        this.redrawInPlace()
        return
      }
      if (d.toggle === 'spring') {
        m.spring = input.checked
        if (!m.spring) m.dead = m.expo = 0
        this.redrawInPlace()
        return
      }
      if (d.range) {
        const k = d.range as 'expo' | 'dead'
        m[k] = Number(input.value) / 100
        $('[data-value="' + k + '"]', this.root).textContent = input.value + '%'
        $('.pad-filters summary', this.root).textContent =
          tr('回中手柄微调') + ' · ' + Math.round(m.dead * 100) + '% / ' + Math.round(m.expo * 100) + '%'
      }
      if (d.axis) {
        const c = m.channels[d.axis as keyof Mapping['channels']]
        if (d.reverse) c.reverse = input.checked
        else {
          c.axis = Number(input.value)
          c.low = -1
          c.high = 1
          c.center = 0
        }
      }
      if (d.btn) {
        this.armSwitch.cancel()
        this.listen = undefined
        const k = d.btn as Command,
          v = input.value
        const aux = v.startsWith('a') ? { axis: Number(v.slice(1, -1)), reverse: v.endsWith('-') } : undefined
        this.bind(k, aux ? -1 : Number(v), aux)
      }
      if (input.id === 'select-pad') {
        this.cancelSampling()
        this.listen = undefined
        this.gp = pads().find((g) => g.index === Number(input.value))
        this.mapping = this.gp ? loadProfile(this.gp) : defaultMap()
        this.sampling = undefined
        this.draw()
      }
    }
  }
  private bind(k: Command, button: number, aux?: { axis: number; reverse: boolean }) {
    const old = commands.find(
      (c) =>
        c !== k &&
        ((button >= 0 && this.mapping.buttons[c] === button) || (aux && this.mapping.aux[c]?.axis === aux.axis)),
    )
    assignSource(this.mapping, k, button, aux)
    this.redrawInPlace()
    if (old) notify(tr(buttonLabel[old]) + tr('的原绑定已移除'))
  }
  private redrawInPlace() {
    const dialog = this.root.closest('dialog')!,
      top = dialog.scrollTop
    this.draw()
    dialog.scrollTop = top
  }
  captureKey(e: KeyboardEvent) {
    if (e.code === 'Escape' && (this.armSwitch.off || this.listen)) {
      e.preventDefault()
      this.armSwitch.cancel()
      this.listen = undefined
      this.redrawInPlace()
      return true
    }
    if (!this.keyCapture) return false
    e.preventDefault()
    if (e.repeat) return true
    if (e.code !== 'Escape') {
      if (e.metaKey || e.altKey || e.ctrlKey || !assignKey(this.keys, this.keyCapture, e.code)) {
        notify(tr('请选择字母、数字、方向键或常用按键'))
        return true
      }
    }
    this.keyCapture = undefined
    this.redrawInPlace()
    return true
  }
  private switches(gp: Gamepad) {
    const m = this.mapping
    const options = gp.axes.map((_, i) => i).filter((i) => !axes.some((a) => m.channels[a].axis === i))
    return `${this.armSwitch.render(m)}<p class="binding-note">${tr('点击识别，再按按钮或拨动辅助开关。主摇杆轴不参与识别。')}</p>
    <p class="binding-note">${tr('两段模式为自稳 / 特技，三段中间为半自稳。锁定式 ARM 在拨回时上锁。')}</p>
    <div class="bind-list">${commands
      .map((k) => {
        const aux = m.aux[k],
          active = aux ? 'a' + aux.axis + (aux.reverse ? '-' : '+') : '',
          source = aux || m.buttons[k] >= 0
        const kind = m.operation[k] ?? 'press',
          learning = this.listen?.key === k
        const choices =
          axisOptions(gp.buttons.length, aux ? -2 : m.buttons[k], true) +
          options
            .flatMap((i) =>
              ['+', '-'].map(
                (sign) =>
                  `<option value="a${i}${sign}" ${active === 'a' + i + sign ? 'selected' : ''}>${tr('轴 ')}${i} ${sign === '+' ? '↑' : '↓'}</option>`,
              ),
            )
            .join('')
        const behavior =
          source && (k === 'arm' || k === 'assist' || k === 'transition')
            ? `<select data-operation="${k}" aria-label="${tr(buttonLabel[k])} · ${tr('开关类型')}"><option value="press" ${kind === 'press' ? 'selected' : ''}>${tr('按下切换')}</option><option value="latch" ${kind === 'latch' ? 'selected' : ''}>${tr('两段开关')}</option>${k === 'assist' && aux ? `<option value="three" ${kind === 'three' ? 'selected' : ''}>${tr('三段开关')}</option>` : ''}</select>`
            : ''
        return `<div class="bind-row"><label for="bind-${k}"><i data-led="${k}"></i>${tr(buttonLabel[k])}</label>
      <select id="bind-${k}" data-btn="${k}">${choices}</select>
      <button class="learn" data-learn="${k}" aria-pressed="${learning}">${tr(learning ? '等待输入…' : '识别')}</button>${behavior}</div>`
      })
      .join('')}</div>`
  }
  draw() {
    const m = this.mapping,
      gp = this.gp,
      device = this.device
    const devicesNow = pads()
    this.list = devicesNow.map((g) => g.index + deviceKey(g)).join()
    const guide = this.guide
    const raw = gp
      ? `<div class="raw-axes">${gp.axes.map((_, i) => `<small>${i}<meter min="-1" max="1" value="0"></meter></small>`).join('')}</div>`
      : ''
    if (guide && gp) {
      const instruction = guide.releasing
        ? '将摇杆放回起始位置'
        : ['向上推油门或总距杆', '向右打偏航杆', '向后拉俯仰杆', '向右打横滚杆'][guide.step]
      this.root.innerHTML = `<div class="controller learning">
      <p>${esc(gp.id)}</p>
      <div class="guide-steps">${axes.map((key, i) => `<div class="${i < guide.step || (i === guide.step && guide.releasing) ? 'done' : i === guide.step ? 'active' : ''}"><b>${tr(axisLabel[key])}</b><span>${i < guide.step || (i === guide.step && guide.releasing) ? (guide.draft.channels[key].reverse ? '−' : '+') + tr('轴 ') + guide.draft.channels[key].axis : '···'}</span></div>`).join('')}</div>
      <h3 aria-live="polite">${guide.step + 1} / 4　${tr(instruction)}</h3>
      <p>${tr('一次只动一个通道，保持片刻。非回中油门回到最低位置。')}</p>
      ${raw}
      <button class="secondary" data-pad="cancel">${tr('取消')}</button>
      </div>`
      return
    }
    this.root.innerHTML = `
      ${choices('device', device, devices)}
      <div class="control-tabs">
       <button data-panel="input" aria-pressed="${this.section === 'input'}">${tr(device === 'gamepad' ? '摇杆标定' : device === 'keyboard' ? '键位设置' : '触屏双摇杆')}</button>
       ${device === 'gamepad' ? `<button data-panel="switches" aria-pressed="${this.section === 'switches'}">${tr('按键与开关')}</button>` : ''}
       <button data-panel="tune" aria-pressed="${this.section === 'tune'}">${tr('摇杆与角速度')}</button>
      </div>
      <div class="controller">
      ${
        this.section === 'tune'
          ? this.tuner.render()
          : device === 'keyboard'
            ? `<p class="binding-note">${tr('点键位后按新键，已占用的键将互换。Esc 取消录入，飞行时可暂停。')}</p>
          <div class="keyboard-map">${keyActions.map((k) => `<button data-key-action="${k}" aria-pressed="${this.keyCapture === k}"><span>${tr(keyLabels[k])}</span><kbd>${this.keyCapture === k ? tr('请按键') : keyText(this.keys[k])}</kbd></button>`).join('')}</div>
          <button class="text-btn" data-pad="keys">${tr('恢复默认键位')}</button>`
            : device === 'touch'
              ? `<div class="key-visual"><div>${icon('touch', 52)}<p>${tr('左杆 · 油门与偏航')}</p></div><div>${icon('focus', 52)}<p>${tr('右杆 · 俯仰与横滚')}</p></div></div><p>${tr('双指控制两个摇杆。自稳多旋翼和直升机松开左杆后保持高度。建议横屏飞行。')}</p>`
              : !gp
                ? `<div class="pad-empty">${icon('gamepad', 52)}<h3>${tr('等待手柄或遥控器')}</h3><p>${!window.isSecureContext ? tr('请在 HTTPS 或 localhost 下打开游戏。') : !navigator.getGamepads ? tr('当前环境不支持 Gamepad API。') : tr('通过 USB 连接，或先在系统中配对蓝牙手柄。保持此页面在前台，按一次设备按键。')}</p><small>${tr('需向系统提供至少 4 个游戏控制轴。')}</small></div>`
                : this.section === 'switches'
                  ? this.switches(gp)
                  : `<label class="device-select">${tr('当前设备')}<select id="select-pad">${devicesNow.map((g) => `<option value="${g.index}" ${g.index === gp.index ? 'selected' : ''}>#${g.index + 1} · ${esc(g.id)}</option>`).join('')}</select></label>
       ${raw}
       ${this.sampling ? '' : `<button data-panel="switches" class="arm-entry"><b>${icon('power', 16)} ${tr('电机两段开关')}</b><span>DISARM ⇄ ARM ${icon('arrow', 15)}</span></button>`}
       ${this.sampling ? '' : `<div class="cal-box guide-entry"><p>${tr('先将各杆回中，非回中油门拉到底。按提示拨杆，自动匹配轴号和方向。')}</p><button data-pad="identify" class="secondary">${icon('gamepad', 17)} ${tr('自动识别四轴')}</button></div>`}
       <div class="pad-binds">${axes
         .map((k) => {
           const c = m.channels[k]
           return `<div class="axis-row"><span>${tr(axisLabel[k])}</span>
           <select aria-label="${tr(axisLabel[k])} ${tr('轴')}" data-axis="${k}">${axisOptions(gp.axes.length, c.axis)}</select>
           <label><input type="checkbox" data-axis="${k}" data-reverse="yes" ${c.reverse ? 'checked' : ''}> ${tr('反向')}</label>
           <meter aria-label="${tr(axisLabel[k])}" min="${k === 'throttle' ? 0 : -100}" max="100" value="0"></meter><output></output></div>`
         })
         .join('')}</div>
       ${toggle('spring', tr('油门自动回中'), m.spring, tr('普通手柄开启，非回中遥控器关闭'))}
       <div class="cal-box">
         <p>${this.sampling ? tr('第 2 步　将所有摇杆沿边缘转满两圈，再结束采样。') : tr('第 1 步　松开回中摇杆。非回中油门拉到最低，然后采样。')}</p>
         <button class="secondary" data-pad="${this.sampling ? 'finish' : 'center'}">${icon('focus', 17)} ${this.sampling ? tr('完成行程采样') : tr('记录中位并开始标定')}</button>
       </div>
       ${m.spring ? `<details class="pad-filters"><summary>${tr('回中手柄微调')} · ${Math.round(m.dead * 100)}% / ${Math.round(m.expo * 100)}%</summary><div class="curve">${slider('dead', tr('死区'), Math.round(m.dead * 100), 0, 32, '%')}${slider('expo', tr('曲线 Expo'), Math.round(m.expo * 100), 0, 85, '%')}</div></details>` : `<p class="binding-note">${tr('遥控器只校准行程和中位。需要调整手感时，请使用“摇杆与角速度”。')}</p>`}
       <button data-panel="switches" class="secondary wide">${tr('绑定 ARM 和飞行模式')} ${icon('arrow', 16)}</button>
       ${this.sampling ? `<button class="text-btn" data-pad="cancel">${tr('取消标定')}</button>` : ''}
       <button class="text-btn" data-pad="factory">${tr('恢复默认映射')}</button>`
      }
      </div>
      <button data-pad="save" class="primary wide" ${device === 'gamepad' && !gp ? 'disabled' : ''}>${tr('保存并使用')}${tr(devices[device])} ${icon('check', 16)}</button>`
    if (this.section === 'tune') this.tuner.plot(this.root)
  }
  tick(now: number) {
    if (this.device !== 'gamepad' || now - this.last < 42) return
    this.last = now
    const all = pads()
    const list = all.map((g) => g.index + deviceKey(g)).join()
    if (list !== this.list) {
      this.listen = undefined
      this.cancelSampling()
      this.gp = all.find((g) => g.index === this.gp?.index) ?? all[0]
      this.mapping = this.gp ? loadProfile(this.gp) : defaultMap()
      this.sampling = undefined
      this.draw()
    }
    if (!this.gp) return
    const gp = (this.gp = all.find((g) => g.index === this.gp!.index))
    if (!gp) return
    if (this.section === 'tune') {
      this.tuner.probe(this.root, readSticks(gp, this.mapping)[this.tuner.axis])
      return
    }
    if (this.section === 'switches') {
      this.armSwitch.probe(this.root, gp, this.mapping)
      if (this.listen) {
        const found = this.listen.sample(gp)
        if (found) {
          const k = this.listen.key
          this.listen = undefined
          this.bind(k, found.button, found.aux)
        }
      }
      for (const k of commands) {
        const led = $('[data-led="' + k + '"]', this.root)
        if (led) led.dataset.level = String(switchLevel(gp, this.mapping, k))
      }
      return
    }
    if (this.guide) {
      const guide = this.guide
      if (guide.sample(gp.axes)) {
        if (guide.done) {
          this.beforeGuide = this.mapping
          this.mapping = guide.draft
          this.sampling = guide.travel
          this.guide = undefined
          notify(tr('四轴识别完成，请转满摇杆采集行程'))
        }
        this.draw()
      }
      $$<HTMLMeterElement>('.raw-axes meter', this.root).forEach((meter, i) => (meter.value = gp.axes[i]))
      return
    }
    this.sampling?.sample(gp.axes)
    const m = this.sampling ? structuredClone(this.mapping) : this.mapping
    if (this.sampling) this.sampling.apply(m, 'preview')
    const s = readSticks(gp, m)
    $$('.axis-row', this.root).forEach((row, i) => {
      const v = Math.round(s[axes[i]] * 100)
      const meter = $<HTMLMeterElement>('meter', row)
      meter.value = v
      meter.setAttribute('aria-valuetext', v + '%')
      $('output', row).textContent = v + '%'
    })
    $$<HTMLMeterElement>('.raw-axes meter', this.root).forEach((meter, i) => (meter.value = gp.axes[i]))
  }
}
