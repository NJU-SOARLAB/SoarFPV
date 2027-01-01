import { airframeSpecs, applyAirframeTune, type AirframeField, type AirframeTune } from '../../sim/airframe-tuning'
import { initialSetup, speedLimit, derivativeSpecs, type BenchSetup } from '../../sim/bench-solver'
import type { Frame, StabilityKey } from '../../sim/fleet'
import { wingDerivatives } from '../../sim/wing-model'
import { clamp } from '../../sim/math'
import { curves, pitchLimit, preset, rateLimit, rotationAxes, type Tune } from '../../sim/rates'
import { icon } from '../common'
import { axisName, l, stickName } from './labels'

export type Draft = {
  f: Frame
  airframe: AirframeTune
  tune: Tune
  setup: BenchSetup
}
type Field = {
  key: string
  label: string
  unit: string
  stock: number
  min: number
  max: number
  step: number
  read: () => number
  write: (v: number) => void
  adjusted?: () => boolean
}
type NumericSetup =
  | 'speed'
  | 'elevation'
  | 'clearance'
  | 'stick'
  | 'pulse'
  | 'energy'
  | 'incidence'
  | 'slip'
  | 'elevator'
  | 'aileron'
  | 'rudder'

function airframeLabel(field: AirframeField) {
  return {
    thrust: l('标称推力', 'Rated thrust'),
    power: l('标称功率', 'Rated power'),
    spool: l('动力时间常数', 'Spool time constant'),
    mass: l('起飞质量', 'Takeoff mass'),
    dragZ: l('前向阻力面积', 'Frontal CdA'),
    dragX: l('侧向阻力面积', 'Side CdA'),
    dragY: l('垂向阻力面积', 'Vertical CdA'),
    cyclic: l('周期变距响应', 'Cyclic lag'),
    cl0: l('零迎角升力系数', 'Lift at zero angle'),
    cd0: l('寄生阻力系数', 'Parasite drag'),
    slope: l('升力线斜率', 'Lift curve slope'),
    stall: l('失速迎角参数', 'Stall reference'),
    Cmq: l('俯仰阻尼', 'Pitch damping'),
    Clp: l('滚转阻尼', 'Roll damping'),
    Cnr: l('偏航阻尼', 'Yaw damping'),
    Clbeta: l('上反角效应', 'Dihedral effect'),
    Cnbeta: l('航向稳定性', 'Directional stability'),
    Cnda: l('副翼偏航耦合', 'Aileron yaw'),
  }[field]
}

export function controlsFor({ f, airframe, tune, setup: b }: Draft) {
  const fields: Field[] = []
  const specs = airframeSpecs(f)
  const base = preset(f)
  const normal = initialSetup(f, b.test)
  if (b.cruise) normal.speed = f.cruise
  const add = (item: Field) => {
    fields.push(item)
    const { label, key, min, max, step, unit, stock } = item
    return `<div class="lab-field" data-field="${key}">
      <label for="lab-${key}">${label}</label>
      <button class="lab-restore" data-restore="${key}" title="${l('还原', 'Restore')} · ${stock} ${unit}" aria-label="${l('还原', 'Restore')} ${label}">${icon('restart', 13)}</button>
      <div class="lab-track">
        <input type="range" id="lab-${key}" min="${min}" max="${max}" step="${step}">
      </div>
      <div class="lab-numeric"><input type="number" min="${min}" max="${max}" step="${step}" inputmode="${min < 0 ? 'text' : 'decimal'}" aria-label="${label} · ${unit}"><span>${unit}</span></div>
    </div>`
  }
  const air = (field: AirframeField) => {
    const spec = specs.find((s) => s.field === field)!
    return add({
      ...spec,
      key: field,
      label: airframeLabel(field),
      read: () => {
        if (airframe[field] !== undefined) return airframe[field]!
        // Unless explicitly overridden, roll damping follows the wing
        // polar. Keep the unpinned readout in step with the actual model.
        if (
          field === 'Clp' &&
          (airframe.slope !== undefined || airframe.cl0 !== undefined || airframe.cd0 !== undefined)
        ) {
          const tuned = applyAirframeTune(f, airframe)
          if (tuned.kind === 'wing') return +wingDerivatives(tuned).Clp.toFixed(6)
        }
        return spec.stock
      },
      adjusted: () => airframe[field] !== undefined,
      write: (v) => {
        if (v === spec.stock) delete airframe[field]
        else airframe[field] = v
      },
    })
  }
  const testInput = (key: NumericSetup, label: string, unit: string, min: number, max: number, step = 1) =>
    add({
      label,
      key,
      unit,
      min,
      max,
      step,
      stock: normal[key],
      read: () => b[key],
      write: (v) => {
        b[key] = v
      },
    })
  const group = (
    name: string,
    values: string,
    tag = '',
    test = false,
  ) => `<section class="lab-group ${test ? 'lab-inputs' : ''}">
    <h3>${icon(test ? 'crosshair' : 'sliders', 16)}${name}${tag ? `<small>${tag}</small>` : ''}</h3>${values}</section>`
  const choose = (key: string, pairs: [string, string][], selected: string) =>
    `<div class="lab-options">${pairs
      .map(
        ([val, name]) =>
          `<button data-pick="${key}" data-option="${val}" aria-pressed="${val === selected}">${name}</button>`,
      )
      .join('')}</div>`
  const stick = () => testInput('stick', stickName(f), '%', 0, 100)
  const analysis = f.kind === 'wing' && b.test === 'aero' && b.study !== 'polar'
  const speed = () =>
    testInput(
      'speed',
      l('空速', 'Airspeed'),
      'm/s',
      b.test === 'aero' ? 1 : b.cruise ? 14 : 0,
      speedLimit(f),
      analysis ? 0.1 : 0.5,
    )
  const clearance = () =>
    testInput('clearance', l('离地高度', 'Ground clearance'), 'm', Math.ceil(f.clearance * 100) / 100, 10, 0.01)
  const energy = () => testInput('energy', l('剩余电量', 'State of charge'), '%', 5, 100)
  const heli = f.kind === 'heli'
  const wing = f.kind === 'wing'
  let params = '',
    tests = '',
    radio = ''
  let name = l('机体参数', 'Airframe')
  if (b.test === 'power') {
    params = air('thrust') + air('power') + air('spool') + air('mass')
    if (b.transient) tests += stick()
    if (wing && f.tiltrotor) {
      tests += choose(
        'cruise',
        [
          ['0', l('垂起', 'VTOL')],
          ['1', l('巡航', 'Cruise')],
        ],
        b.cruise ? '1' : '0',
      )
    }
    if ((wing && !f.tiltrotor) || b.cruise || heli) tests += speed()
    if (!wing) tests += clearance()
    tests += f.cells ? energy() : testInput('energy', l('剩余燃油', 'Fuel remaining'), '%', 5, 100)
    if (!heli && !(wing && f.tiltrotor)) {
      const throttle = (key: 'mid' | 'throttleExpo', label: string, min: number, max: number) =>
        add({
          key,
          label,
          min,
          max,
          unit: '%',
          step: 1,
          stock: base[key],
          read: () => tune[key],
          write: (v) => {
            tune[key] = v
          },
        })
      radio = `<details class="lab-more" ${tune.throttleExpo || tune.mid !== 50 ? 'open' : ''}>
        <summary>${icon('radio', 15)} ${l('油门曲线', 'Throttle curve')} ${icon('more', 15)}</summary>
        ${throttle('throttleExpo', l('油门 Expo', 'Throttle expo'), 0, 95)}
        ${throttle('mid', l('油门中点', 'Throttle midpoint'), 10, 90)}
      </details>`
    }
  } else if (b.test === 'pitch') {
    name = l('五点总距', 'Five-point pitch')
    params = choose(
      'curve',
      [
        ['normal', l('常规', 'Normal')],
        ['sport', l('运动', 'Sport')],
        ['threeD', l('3D 对称', '3D')],
      ],
      '',
    )
    for (let i = 0; i < 5; i++)
      params += add({
        key: 'knot' + i,
        label: `${l('杆位', 'Stick')}　${i * 25}%`,
        unit: '°',
        step: 0.25,
        min: -pitchLimit,
        max: pitchLimit,
        stock: base.collective[i],
        read: () => tune.collective[i],
        write: (v) => {
          tune.collective[i] = v
        },
      })
    tests = speed() + clearance()
  } else if (b.test === 'aero') {
    if (wing) {
      name = l('机翼参数', 'Wing polar')
      params = air('cl0') + air('slope') + air('cd0') + air('stall')
      tests = choose(
        'flaps',
        [
          ['0', l('收襟翼', 'Flaps up')],
          ['1', l('放襟翼', 'Flaps down')],
        ],
        b.flaps ? '1' : '0',
      )
      if (analysis && f.engine !== 'prop')
        tests += choose(
          'gear',
          [
            ['0', l('收起落架', 'Gear up')],
            ['1', l('放起落架', 'Gear down')],
          ],
          b.gear ? '1' : '0',
        )
      tests += speed()
      if (analysis) {
        name = l('机体参数', 'Airframe')
        params = air('mass') + params
        tests += testInput('elevation', l('海拔', 'Elevation'), 'm', 0, 4000, 10)
        if (f.engine === 'jet') tests += testInput('energy', l('剩余燃油', 'Fuel remaining'), '%', 5, 100)
        if (b.study === 'derivatives') {
          tests += testInput('incidence', l('迎角 α', 'Angle of attack α'), '°', -30, 30, 0.01)
          tests += testInput('slip', l('侧滑角 β', 'Sideslip β'), '°', -20, 20, 0.1)
          tests += testInput('elevator', l('升降舵 δe', 'Elevator δe'), '%', -100, 100, 0.01)
          tests += testInput('aileron', l('副翼 δa', 'Aileron δa'), '%', -100, 100, 1)
          tests += testInput('rudder', l('方向舵 δr', 'Rudder δr'), '%', -100, 100, 1)
        }
      } else if (f.engine === 'jet') tests += clearance()
    } else {
      name = l('等效阻力面积', 'Drag area')
      params = air('dragZ') + air('dragX') + air('dragY')
      tests =
        choose(
          'direction',
          [
            ['forward', l('前飞', 'Forward')],
            ['side', l('侧飞', 'Sideways')],
            ['up', l('爬升', 'Climb')],
          ],
          b.direction,
        ) +
        stick() +
        clearance()
    }
  } else {
    name = wing ? l('摇杆曲线', 'Stick curves') : l('摇杆与角速度', 'Stick & rates')
    params = choose(
      'axis',
      rotationAxes.map((axis) => [axis, axisName({ ...b, axis })]),
      b.axis,
    )
    const row = tune[b.axis]
    const rate = (key: keyof typeof row, label: string, min: number, max: number, unit = '%') =>
      add({
        key,
        label,
        min,
        max,
        unit,
        stock: base[b.axis][key],
        step: 1,
        read: () => row[key],
        write: (v) => {
          row[key] = v
          if (key === 'center') row.max = Math.max(row.max, v)
          if (key === 'max') row.center = Math.min(row.center, v)
        },
      })
    params += rate('weight', l('舵量', 'Travel'), 10, 150) + rate('stickExpo', l('摇杆 Expo', 'Stick expo'), -50, 95)
    if (!wing)
      params +=
        rate('center', l('中心灵敏度', 'Center sensitivity'), 0, 500, '°/s') +
        rate('max', l('最大角速度', 'Max rate'), 50, rateLimit, '°/s') +
        rate('expo', l('飞控 Expo', 'Rate expo'), 0, 100)
    if (heli) params += air('cyclic')
    tests = stick()
    if (b.transient) tests += testInput('pulse', l('脉冲杆量', 'Stick pulse'), '%', -100, 100)
  }
  if (!analysis) tests += testInput('elevation', l('海拔', 'Elevation'), 'm', 0, 4000, 10)
  const parameters = group(name, params + radio, f.kind !== 'wing' && b.test === 'rates' ? 'Actual Rates' : '')
  const conditions = group(l('试验条件', 'Test conditions'), tests, l('仅预览', 'Preview only'), true)
  const stability =
    analysis && b.study === 'derivatives'
      ? group(
          l('气动导数调校', 'Derivative tuning'),
          specs
            .filter((s) => Object.hasOwn(derivativeSpecs, s.field))
            .map((s) => air(s.field))
            .join(''),
          '±25%',
        )
      : ''
  const html = analysis ? stability + conditions + parameters : parameters + conditions
  return { html, fields }
}

export function bindFields(draft: Draft, host: HTMLElement) {
  const { fields, html } = controlsFor(draft)
  host.innerHTML = html
  const entries = fields.map((field) => {
    const row = host.querySelector<HTMLElement>(`[data-field="${field.key}"]`)!
    const [range, number] = row.querySelectorAll('input')
    row.style.setProperty('--mark', (100 * (field.stock - field.min)) / (field.max - field.min) + '%')
    return { field, row, range, number }
  })
  const presets = host.querySelectorAll<HTMLElement>('[data-pick="curve"]')
  const flaps = host.querySelector<HTMLElement>('[data-pick="flaps"]')?.parentElement
  function refresh(source?: HTMLInputElement) {
    const scanning = draft.setup.study === 'derivatives' ? derivativeSpecs[draft.setup.derivative][0] : undefined
    if (flaps) flaps.hidden = scanning === 'flap'
    for (const { field, row, number, range } of entries) {
      const variable = field.key === 'incidence' ? 'alpha' : field.key === 'slip' ? 'beta' : field.key
      row.hidden = variable === scanning
      row.classList.toggle('lab-measuring', !!scanning && draft.setup.derivative === field.key)
      const v = field.read()
      const current = String(v)
      if (source !== number && number.value !== current) number.value = current
      if (range.value !== current) range.value = current
      range.setAttribute('aria-valuetext', current + ' ' + field.unit)
      row.style.setProperty('--filled', ((v - field.min) / (field.max - field.min)) * 100 + '%')
      row.classList.toggle('is-adjusted', field.adjusted?.() ?? v !== field.stock)
    }
    for (const el of presets) {
      const match = curves[el.dataset.option as keyof typeof curves].every((v, i) => draft.tune.collective[i] === v)
      el.setAttribute('aria-pressed', String(match))
    }
  }
  refresh()
  function edit(key: string, value?: number, source?: HTMLInputElement, commit = true) {
    const f = fields.find((item) => item.key === key)
    if (!f) return false
    const v = value ?? f.stock
    if (!Number.isFinite(v) || (!commit && (v < f.min || v > f.max))) {
      if (commit) refresh()
      return false
    }
    // Derived stock values such as Clp can lie between slider detents.
    // Restoring or blurring an untouched value must preserve that precision.
    const n =
      v === f.stock || v === f.read() ? v : clamp(+(Math.round(v / f.step) * f.step).toFixed(6), f.min, f.max)
    const changed = n !== f.read() || (value === undefined && f.adjusted?.() === true)
    if (changed) f.write(n)
    refresh(commit ? undefined : source)
    return changed
  }
  return { edit, refresh }
}

export function isStabilityKey(key: string): key is StabilityKey {
  return key === 'Cmq' || key === 'Clp' || key === 'Cnr' || key === 'Clbeta' || key === 'Cnbeta' || key === 'Cnda'
}
