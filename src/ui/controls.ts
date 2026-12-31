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
  private device: Device
  private gp: Gamepad | undefined
  private mapping: Mapping
  private sampling?: Calibration
  private guide?: AxisGuide
  private beforeGuide?: Mapping
  private cancelSampling() {
    if (this.beforeGuide) this.mapping = this.beforeGuide
    this.beforeGuide = this.guide = this.sampling = undefined
  }
  private list = ''
  private last = 0
  constructor(
    readonly root: HTMLElement,
    readonly inputs: Inputs,
    readonly dismiss: () => void,
  ) {
    this.device = inputs.device
    this.gp = inputs.gp ?? pads()[0]
    this.mapping = this.gp ? loadProfile(this.gp) : defaultMap()
    this.draw()
    this.root.onclick = (e) => {
      const target = (e.target as Element).closest('button')
      if (!target) return
      const val = target.dataset.val
      if (val) {
        this.device = val as Device
        this.cancelSampling()
        const active = pads().find((g) => g.index === this.gp?.index && deviceKey(g) === deviceKey(this.gp))
        if (!active) {
          this.gp = pads()[0]
          this.mapping = this.gp ? loadProfile(this.gp) : defaultMap()
        }
        this.draw()
        return
      }
      if (target.dataset.pad === 'identify' && this.gp) {
        this.cancelSampling()
        this.guide = new AxisGuide(this.gp.axes, this.mapping)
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
        this.sampling = new Calibration(this.gp.axes)
        this.draw()
      } else if (target.dataset.pad === 'finish' && this.sampling) {
        const draft = structuredClone(this.mapping)
        this.sampling.apply(draft)
        const error = validate(draft, this.gp!.axes.length)
        if (error) {
          notify(tr(error))
          return
        }
        this.mapping = draft
        this.beforeGuide = this.sampling = undefined
        notify(tr('已记录中位和轴行程，确认方向后保存'))
        this.draw()
      }
      if (target.dataset.pad === 'save') {
        if (this.device === 'gamepad') {
          const gp = this.gp
          if (!gp || !pads().some((p) => p.index === gp.index && deviceKey(p) === deviceKey(gp))) {
            notify(tr('连接设备并按一下手柄按键'))
            return
          }
          if (this.sampling || this.guide) {
            notify(tr('请先完成行程采样'))
            return
          }
          const err = validate(this.mapping, gp.axes.length)
          if (err) {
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
        save('device', this.device)
        this.dismiss()
        notify(tr('已切换到') + tr(devices[this.device]))
      }
    }
    this.root.oninput = (e) => {
      const input = e.target as HTMLInputElement
      const d = input.dataset,
        m = this.mapping
      if (d.toggle === 'spring') m.spring = input.checked
      if (d.range) {
        const k = d.range as 'expo' | 'dead'
        m[k] = Number(input.value) / 100
        $('[data-value="' + k + '"]', this.root).textContent = input.value + '%'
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
      if (d.btn) m.buttons[d.btn as keyof Mapping['buttons']] = Number(input.value)
      if (input.id === 'select-pad') {
        this.cancelSampling()
        this.gp = pads().find((g) => g.index === Number(input.value))
        this.mapping = this.gp ? loadProfile(this.gp) : defaultMap()
        this.sampling = undefined
        this.draw()
      }
    }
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
      <div class="controller">
      ${
        device === 'keyboard'
          ? `<div class="key-visual">
        <div><kbd>W</kbd><br><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><p>${tr('油门 · 偏航')}</p></div>
        <div><kbd>↑</kbd><br><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd><p>${tr('俯仰 · 横滚')}</p></div>
      </div><p>${tr('按 Enter 启动，C 切换视角，R 复位。按 H 查看完整键位。')}</p>`
          : device === 'touch'
            ? `<div class="key-visual"><div>${icon('touch', 52)}<p>${tr('左杆 · 油门与偏航')}</p></div><div>${icon('focus', 52)}<p>${tr('右杆 · 俯仰与横滚')}</p></div></div><p>${tr('双指控制两个摇杆。自稳多旋翼和直升机松开左杆后保持高度。建议横屏飞行。')}</p>`
            : !gp
              ? `<div class="pad-empty">${icon('gamepad', 52)}<h3>${tr('等待手柄或遥控器')}</h3><p>${!window.isSecureContext ? tr('请在 HTTPS 或 localhost 下打开游戏。') : !navigator.getGamepads ? tr('当前环境不支持 Gamepad API。') : tr('通过 USB 连接，或先在系统中配对蓝牙手柄。保持此页面在前台，按一次设备按键。')}</p><small>${tr('需向系统提供至少 4 个游戏控制轴。')}</small></div>`
              : `<label class="device-select">${tr('当前设备')}<select id="select-pad">${devicesNow.map((g) => `<option value="${g.index}" ${g.index === gp.index ? 'selected' : ''}>#${g.index + 1} · ${esc(g.id)}</option>`).join('')}</select></label>
       ${raw}
       ${this.sampling ? '' : `<div class="cal-box guide-entry"><p>${tr('先将各杆回中，非回中油门拉到底。按提示拨杆，自动匹配轴号和方向。')}</p><button data-pad="identify" class="secondary">${icon('gamepad', 17)} ${tr('自动识别四轴')}</button></div>`}
       <div class="pad-binds">${axes
         .map((k) => {
           const c = m.channels[k]
           return `<div class="axis-row"><span>${tr(axisLabel[k])}</span>
           <select aria-label="${tr(axisLabel[k])} ${tr('轴')}" data-axis="${k}">${axisOptions(gp.axes.length, c.axis)}</select>
           <label><input type="checkbox" data-axis="${k}" data-reverse="yes" ${c.reverse ? 'checked' : ''}> ${tr('反向')}</label>
           <meter min="-100" max="100" value="0"></meter><output></output></div>`
         })
         .join('')}</div>
       ${toggle('spring', tr('油门自动回中'), m.spring, tr('普通手柄开启，非回中遥控器关闭'))}
       <div class="cal-box">
         <p>${this.sampling ? tr('第 2 步　将所有摇杆沿边缘转满两圈，再结束采样。') : tr('第 1 步　松开回中摇杆。非回中油门拉到最低，然后采样。')}</p>
         <button class="secondary" data-pad="${this.sampling ? 'finish' : 'center'}">${icon('focus', 17)} ${this.sampling ? tr('完成行程采样') : tr('记录中位并开始标定')}</button>
       </div>
       <div class="curve">${slider('dead', tr('死区'), Math.round(m.dead * 100), 0, 32, '%')}${slider('expo', tr('曲线 Expo'), Math.round(m.expo * 100), 0, 85, '%')}</div>
       <details><summary>${tr('按键分配')}　<span id="pressed"></span></summary><div class="button-grid">${commands
         .map(
           (k) =>
             `<label>${tr(buttonLabel[k])}<select data-btn="${k}">${axisOptions(gp.buttons.length, m.buttons[k] < gp.buttons.length ? m.buttons[k] : -1, true)}</select></label>`,
         )
         .join('')}</div></details>
       ${this.sampling ? `<button class="text-btn" data-pad="cancel">${tr('取消标定')}</button>` : ''}
       <button class="text-btn" data-pad="factory">${tr('恢复默认映射')}</button>`
      }
      </div>
      <button data-pad="save" class="primary wide" ${device === 'gamepad' && !gp ? 'disabled' : ''}>${tr('使用')}${tr(devices[device])} ${icon('check', 16)}</button>`
  }
  tick(now: number) {
    if (this.device !== 'gamepad' || now - this.last < 42) return
    this.last = now
    const all = pads()
    const list = all.map((g) => g.index + deviceKey(g)).join()
    if (list !== this.list) {
      this.cancelSampling()
      this.gp = all.find((g) => g.index === this.gp?.index) ?? all[0]
      this.mapping = this.gp ? loadProfile(this.gp) : defaultMap()
      this.sampling = undefined
      this.draw()
    }
    if (!this.gp) return
    const gp = (this.gp = all.find((g) => g.index === this.gp!.index))
    if (!gp) return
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
    if (this.sampling) this.sampling.apply(m)
    const s = readSticks(gp, m)
    $$('.axis-row', this.root).forEach((row, i) => {
      const v = Math.round(s[axes[i]] * 100)
      $<HTMLMeterElement>('meter', row).value = v
      $('output', row).textContent = v + '%'
    })
    $$<HTMLMeterElement>('.raw-axes meter', this.root).forEach((meter, i) => (meter.value = gp.axes[i]))
    $('#pressed', this.root).textContent = gp.buttons
      .map((b, i) => (b.pressed ? 'B' + i : ''))
      .filter(Boolean)
      .join(' ')
  }
}
