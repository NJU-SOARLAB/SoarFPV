import './dynamics.css'
import './wing.css'
import { airframeTune, applyAirframeTune, saveAirframeTune, type AirframeTune } from '../../sim/airframe-tuning'
import {
  initialSetup,
  landmark,
  solveBench,
  derivativeSpecs,
  type Derivative,
  type BenchTest,
  type Sweep,
} from '../../sim/bench-solver'
import { fleet, frameById, type Frame } from '../../sim/fleet'
import { clamp } from '../../sim/math'
import { curves, preset, rotationAxes, storeTune, validTune, type Tune } from '../../sim/rates'
import { icon, tuneFor } from '../common'
import { Scope } from './chart'
import { bindFields, isStabilityKey, type Draft } from './fields'
import { instrument } from './instrument'
import { channel, format, l, pages, probeLabel, probeValue, tabName } from './labels'
import { dialogBody, help, layout, picker, renderScope } from './layout'
import { derivativePicker, wingReadout } from './wing'

function equalAirframe(a: AirframeTune, b: AirframeTune) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => b[k as keyof AirframeTune] === v)
  )
}
function equalRadio(a: Tune, b: Tune) {
  return (
    a.mid === b.mid &&
    a.throttleExpo === b.throttleExpo &&
    a.collective.every((v, i) => v === b.collective[i]) &&
    rotationAxes.every(
      (k) =>
        a[k].weight === b[k].weight &&
        a[k].stickExpo === b[k].stickExpo &&
        a[k].center === b[k].center &&
        a[k].max === b[k].max &&
        a[k].expo === b[k].expo,
    )
  )
}

export function mountDynamics(
  root: HTMLElement,
  initial: Frame,
  onClose: () => void,
  onFly: (original: Frame) => void,
): () => void {
  const page = document.createElement('section')
  page.className = 'lab'
  page.tabIndex = -1
  root.replaceChildren(page)
  root.scrollTop = 0
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => page.querySelector<T>(selector)!
  const button = (name: string) => get<HTMLButtonElement>(`[data-act="${name}"]`)
  let draft: Draft
  let savedAir: AirframeTune, savedRadio: Tune
  let fields: ReturnType<typeof bindFields>
  let dial: ReturnType<typeof instrument>
  let wing: ReturnType<typeof wingReadout>
  let scope: Scope
  let current: Sweep,
    reference: Sweep,
    referenceKey = ''
  let mark = 0,
    secondary = 1,
    zoom = false,
    end = 0,
    point = 0,
    compare = true,
    dirty = false
  let rows: { value: HTMLElement; stock: HTMLElement }[] = []
  let modal: HTMLDialogElement
  let proceed: (() => void) | undefined
  let frameRequest = 0,
    playRequest = 0,
    messageTimer = 0,
    closed = false

  function news(text: string) {
    const node = get('.lab-alert')
    node.textContent = text
    window.clearTimeout(messageTimer)
    messageTimer = window.setTimeout(() => {
      node.textContent = ''
    }, 3200)
  }
  function updateState() {
    const { f, airframe, tune } = draft
    dirty = !equalAirframe(airframe, savedAir) || !equalRadio(tune, savedRadio)
    const factory = !Object.keys(airframe).length && equalRadio(tune, preset(f))
    const status = get('.lab-state')
    status.classList.toggle('is-dirty', dirty)
    status.textContent = dirty ? l('未保存', 'Unsaved') : factory ? l('原厂', 'Stock') : l('已保存', 'Saved')
    button('reset').disabled = factory
    button('save').disabled = !dirty
    button('undo').hidden = !dirty
    const fly = button('fly')
    if (fly.dataset.dirty !== String(dirty)) {
      fly.dataset.dirty = String(dirty)
      fly.innerHTML = icon('navigate', 18) + (dirty ? l('保存并试飞', 'Save & fly') : l('试飞', 'Test fly'))
    }
    get('[data-mass]').textContent = (airframe.mass ?? Math.round(f.mass * 1000)) + ' g'
  }
  function drawPlot() {
    end = current.points.length - 1
    const focus = button('zoom')
    focus.hidden = !current.glide
    if (current.glide) {
      // Both traces retain exactly the same airspeed grid. Keep both
      // optima in view and retain access to the full sweep in the form.
      const best = Math.max(
        current.glide.bestGlide,
        reference.glide!.bestGlide,
        current.glide.minSink,
        reference.glide!.minSink,
      )
      const limit = Math.min(end, Math.ceil((best + 10) * 0.15) * 10 - 10)
      focus.hidden = best < 0 || limit >= end
      if (focus.hidden || point > limit) zoom = false
      if (zoom) end = limit
      focus.setAttribute('aria-pressed', String(zoom))
      focus.title = zoom ? l('显示全速域', 'Show full speed range') : l('放大滑翔区', 'Zoom to glide speeds')
      focus.setAttribute('aria-label', focus.title)
    }
    get<HTMLInputElement>('#lab-probe').max = String(end)
    const view = (s: Sweep) => (zoom ? { ...s, points: s.points.slice(0, end + 1) } : s)
    scope.update(view(current), compare ? view(reference) : undefined, point, secondary)
  }
  function setPoint(i: number, source?: HTMLInputElement) {
    if (!Number.isFinite(i)) return
    point = clamp(Math.round(i), 0, current.points.length - 1)
    if (point > end) drawPlot()
    const p = current.points[point]
    if (current.glide) {
      draft.setup.speed = p.x
      fields.refresh(source)
    }
    const x = probeValue(current, p.x)
    const range = get<HTMLInputElement>('#lab-probe')
    range.value = String(point)
    range.style.setProperty('--filled', (point * 100) / end + '%')
    range.setAttribute('aria-valuetext', x)
    get('.lab-transport output').textContent = x
    rows.forEach(({ value, stock }, k) => {
      const precision = channel(current.channels[k])[2]
      value.textContent = p.untrimmed ? '—' : format(p.values[k], precision)
      stock.textContent = reference.points[point].untrimmed
        ? '—'
        : format(reference.points[point].values[k], precision)
      stock.classList.toggle('is-different', stock.textContent !== value.textContent)
    })
    dial(p, current.separation?.[point], current)
    wing?.(p)
    scope.probe(point)
  }
  function seek(index: number) {
    if (playRequest) pause()
    setPoint(index)
  }
  function locate() {
    const result = landmark(current, draft.f)
    const el = button('locate')
    el.hidden = !result
    if (!result) return
    mark = result.index
    const [label, value] = {
      balance: [l('推重比 ≈ 1', 'T/W ≈ 1'), '@ ' + result.value + '%'],
      ratio: [l('峰值推重比', 'Peak T/W'), format(result.value, 2) + '×'],
      t90: [l('推力响应', 'Thrust') + ' t₉₀', Math.round(result.value * 1000) + ' ms'],
      glide: [l('最大升阻比', 'Best L/D'), format(result.value, 1)],
      cruise: [l('巡航空速', 'Cruise'), result.value + ' m/s'],
      peak: [l('角速度峰值', 'Peak rate'), format(result.value, 0) + '°/s'],
    }[result.kind]
    el.querySelector('span')!.textContent = label
    el.querySelector('b')!.textContent = value
    el.title = l('定位到', 'Jump to') + ' ' + probeValue(current, current.points[mark].x)
  }
  function preview(rebuild = false) {
    const { setup: b, f, tune, airframe } = draft
    const key = JSON.stringify([f.id, b.study === 'glide' ? { ...b, speed: 0 } : b])
    if (referenceKey !== key) {
      reference = solveBench(f, preset(f), b)
      referenceKey = key
    }
    current =
      !Object.keys(airframe).length && equalRadio(tune, preset(f))
        ? reference
        : solveBench(applyAirframeTune(f, airframe), tune, b, f)
    if (rebuild) {
      secondary = 1
      zoom = false
      renderScope(page, current, f, b)
      rows = Array.from(page.querySelectorAll('.lab-stat')).map((el) => ({
        value: el.querySelector('b')!,
        stock: el.querySelector('em')!,
      }))
      const middle = b.transient
        ? 0.25
        : b.test === 'rates'
          ? 0.8
          : b.test === 'aero' && f.kind !== 'wing'
            ? 0.45
            : 0.65
      point = current.glide ? Math.round(b.speed * 10) - 10 : Math.round((current.points.length - 1) * middle)
      showPlay(false)
    }
    wing = wingReadout(page, current)
    locate()
    button('compare').setAttribute('aria-pressed', String(compare))
    page.classList.toggle('lab-comparing', compare)
    drawPlot()
    setPoint(point)
  }
  function refresh() {
    updateState()
    if (!frameRequest)
      frameRequest = requestAnimationFrame(() => {
        frameRequest = 0
        preview()
      })
  }
  function showPlay(playing: boolean) {
    const play = button('play')
    play.title = playing ? l('暂停', 'Pause') : l('播放扫描', 'Play sweep')
    play.setAttribute('aria-label', play.title)
    play.innerHTML = icon(playing ? 'pause' : 'play', 17)
  }
  function pause() {
    if (!playRequest) return
    cancelAnimationFrame(playRequest)
    playRequest = 0
    showPlay(false)
  }
  function play() {
    if (playRequest) return pause()
    const last = end
    const start = point === last ? 0 : point / last
    const begin = performance.now()
    const duration = current.variable === 'time' ? Math.max(1500, current.points[last].x * 1000) : 6000
    showPlay(true)
    const tick = (now: number) => {
      const ratio = start + Math.max(0, now - begin) / duration
      setPoint(last * ratio)
      if (ratio >= 1) pause()
      else playRequest = requestAnimationFrame(tick)
    }
    playRequest = requestAnimationFrame(tick)
  }
  function changeField(key: string, value?: number, input?: HTMLInputElement, commit = true) {
    if (!fields.edit(key, value, input, commit)) return
    if (current.derivative && isStabilityKey(key) && key !== draft.setup.derivative) {
      // Follow the edited coefficient without replacing a captured slider.
      pause()
      draft.setup.derivative = key
      fields.refresh(commit ? undefined : input)
      preview(true)
      updateState()
      return
    }
    if (key === 'speed' && current.glide) {
      pause()
      setPoint(Math.round(draft.setup.speed * 10) - 10, commit ? undefined : input)
      return
    }
    // Drag area is directional. Show the axis that was just edited without
    // rebuilding the form or dropping the user's pointer capture.
    if (key === 'dragX' || key === 'dragY' || key === 'dragZ') {
      const direction = key === 'dragX' ? 'side' : key === 'dragY' ? 'up' : 'forward'
      draft.setup.direction = direction
      for (const el of page.querySelectorAll<HTMLElement>('[data-pick="direction"]'))
        el.setAttribute('aria-pressed', String(el.dataset.option === direction))
    }
    if (key.startsWith('knot')) seek(((current.points.length - 1) * Number(key.slice(-1))) / 4)
    refresh()
  }
  function resetPanel(start = true) {
    pause()
    cancelAnimationFrame(frameRequest)
    frameRequest = 0
    const { f, setup: b } = draft
    for (const el of page.querySelectorAll<HTMLElement>('[data-tab]'))
      el.setAttribute('aria-pressed', String(el.dataset.tab === b.test))
    fields = bindFields(draft, get('.lab-fields'))
    dial = instrument(get('.lab-instrument'), f, b)
    if (start) {
      get('.lab-panel').scrollTop = 0
      get('.lab-work').scrollTop = 0
    }
    preview(true)
    updateState()
  }
  function select(f: Frame, tab: BenchTest) {
    pause()
    scope?.dispose()
    savedAir = airframeTune(f)
    const profile = tuneFor(f)
    savedRadio = structuredClone(validTune(profile) ? profile : preset(f))
    draft = {
      f,
      airframe: { ...savedAir },
      tune: structuredClone(savedRadio),
      setup: initialSetup(f, pages(f).includes(tab) ? tab : 'power'),
    }
    page.innerHTML = layout(f, draft.setup)
    modal = get<HTMLDialogElement>('dialog')
    scope = new Scope(get('.lab-plot'), seek, (k, v) => changeField('knot' + k, v))
    resetPanel()
    page.focus({ preventScroll: true })
  }
  function save() {
    const { airframe, tune, f } = draft
    const airChanged = !equalAirframe(airframe, savedAir)
    const radioChanged = !equalRadio(tune, savedRadio)
    const fail = () => {
      const message = l('无法保存，请检查浏览器的本地存储。', 'Save failed. Check browser storage.')
      if (modal.open) modal.querySelector('p')!.textContent = message
      else news(message)
      return false
    }
    if (!validTune(tune)) return fail()
    if (airChanged && !saveAirframeTune(f, airframe)) return fail()
    if (radioChanged && !storeTune(f, tune)) {
      if (airChanged) saveAirframeTune(f, savedAir)
      return fail()
    }
    if (radioChanged) Object.assign(tuneFor(f), structuredClone(tune))
    savedAir = { ...airframe }
    savedRadio = structuredClone(tune)
    updateState()
    return true
  }
  function dismiss() {
    modal.close()
    page.focus({ preventScroll: true })
    proceed = undefined
  }
  function dialog(title: string, content: string, wide = false) {
    pause()
    modal.classList.toggle('lab-wide', wide)
    modal.innerHTML = dialogBody(title, content)
    if (!modal.open) modal.showModal()
    modal.scrollTop = 0
  }
  function leave(next: () => void) {
    if (!dirty) return next()
    proceed = next
    dialog(
      l('调校尚未保存', 'Unsaved changes'),
      `<p>${l('离开前保存这架飞行器的调校吗？', 'Save the tune for this aircraft before leaving?')}</p>
      <div class="lab-question"><button data-act="discard">${l('放弃修改', 'Discard')}</button><button data-act="accept">${l('保存', 'Save')}</button></div>`,
    )
  }
  function choose(next: Frame | undefined) {
    if (modal.open) dismiss()
    if (next && next !== draft.f) leave(() => select(next, draft.setup.test))
  }
  function reset() {
    proceed = () => {
      draft.airframe = {}
      draft.tune = preset(draft.f)
      resetPanel(false)
    }
    dialog(
      l('恢复原厂参数', 'Restore stock settings'),
      `<p>${l('重置此机型的机体参数、摇杆和曲线。保存后生效。', 'Restore airframe parameters, stick settings and curves for this aircraft. Save to apply.')}</p>
      <div class="lab-question"><button data-act="dismiss">${l('取消', 'Cancel')}</button><button data-act="restore">${l('恢复原厂', 'Restore stock')}</button></div>`,
    )
  }

  function chooseOption(key: string, value: string) {
    const { f, setup: b } = draft
    if (key === 'curve' && Object.hasOwn(curves, value)) {
      draft.tune.collective = [...curves[value as keyof typeof curves]]
      fields.refresh()
      refresh()
      return
    }
    if (key === 'axis' && rotationAxes.some((axis) => axis === value)) b.axis = value as typeof b.axis
    else if (key === 'cruise') {
      b.cruise = value === '1'
      b.speed = b.cruise ? f.cruise : 0
    } else if (key === 'direction' && (value === 'forward' || value === 'side' || value === 'up'))
      b.direction = value
    else if (key === 'flaps') b.flaps = value === '1'
    else if (key === 'gear') b.gear = value === '1'
    else return
    resetPanel(false)
  }

  page.onclick = (e) => {
    const el = (e.target as Element).closest('button')
    if (!el || el.disabled) return
    const { act, aircraft, tab, restore, pick, option, study, derivative, plot } = el.dataset
    const { f, setup: b } = draft
    if (tab && pages(f).includes(tab as BenchTest) && tab !== b.test) {
      draft.setup = initialSetup(f, tab as BenchTest)
      resetPanel()
    }
    if (aircraft) choose(frameById(aircraft))
    if (f.kind === 'wing' && b.test === 'aero') {
      if (plot && ['1', '2', '3'].includes(plot)) {
        secondary = Number(plot)
        for (const entry of page.querySelectorAll<HTMLElement>('[data-plot]'))
          entry.setAttribute('aria-pressed', String(entry.dataset.plot === plot))
        get('.lab-plot svg').setAttribute(
          'aria-label',
          [0, secondary].map((k) => channel(current.channels[k])[0]).join(' / ') + ' · ' + probeLabel(current, b, f),
        )
        drawPlot()
        return
      }
      if (study && study !== b.study && (study === 'polar' || study === 'derivatives' || study === 'glide')) {
        b.study = study
        resetPanel()
        return
      }
      if (derivative && Object.hasOwn(derivativeSpecs, derivative)) {
        dismiss()
        b.derivative = derivative as Derivative
        resetPanel(false)
        button('coefficient').focus({ preventScroll: true })
        return
      }
    }
    if (restore) changeField(restore)
    if (pick && option) chooseOption(pick, option)
    switch (act) {
      case 'coefficient':
        dialog(l('气动导数与舵效', 'Aerodynamic derivatives'), derivativePicker(current), true)
        break
      case 'zoom':
        if (current.glide) {
          pause()
          zoom = !zoom
          if (zoom) point = current.glide.bestGlide
          drawPlot()
          setPoint(point)
        }
        break
      case 'bestGlide':
      case 'minSink':
        if (current.glide && current.glide[act] >= 0) {
          pause()
          zoom = true
          point = current.glide[act]
          drawPlot()
          setPoint(point)
        }
        break
      case 'trim': {
        const p = current.points[point]
        if (!current.glide || p.untrimmed) return
        Object.assign(b, {
          study: 'derivatives',
          derivative: 'Cmq',
          incidence: +p.values[2].toFixed(2),
          elevator: +p.values[3].toFixed(2),
          slip: 0,
          aileron: 0,
          rudder: 0,
        })
        resetPanel()
        seek((current.points.length - 1) / 2)
        news(l('已载入配平迎角与升降舵。', 'Trim incidence and elevator applied.'))
        break
      }
      case 'transient':
      case 'sweep':
        if (b.transient !== (act === 'transient')) {
          b.transient = act === 'transient'
          resetPanel(false)
        }
        break
      case 'locate':
        seek(mark)
        break
      case 'compare':
        compare = !compare
        preview()
        break
      case 'play':
        play()
        break
      case 'save':
        if (save()) news(l('已保存，下次起飞生效。', 'Saved for the next flight.'))
        break
      case 'reset':
        reset()
        break
      case 'undo':
        draft.airframe = { ...savedAir }
        draft.tune = structuredClone(savedRadio)
        resetPanel(false)
        break
      case 'picker':
        dialog(l('选择机型', 'Choose aircraft'), picker(f), true)
        break
      case 'prev':
      case 'next':
        choose(fleet[(fleet.indexOf(f) + (act === 'next' ? 1 : -1) + fleet.length) % fleet.length])
        break
      case 'help':
        dialog(tabName(b.test), help(f, b))
        break
      case 'dismiss':
        dismiss()
        break
      case 'discard':
      case 'accept':
      case 'restore': {
        if (act === 'accept' && !save()) return
        const next = proceed
        dismiss()
        next?.()
        break
      }
      case 'back':
        leave(onClose)
        break
      case 'fly':
        if (!dirty || save()) onFly(f)
        break
    }
  }

  const input = (e: Event) => {
    const el = e.target
    if (!(el instanceof HTMLInputElement)) return
    if (el.id === 'lab-probe') return seek(el.valueAsNumber)
    const key = el.closest<HTMLElement>('[data-field]')?.dataset.field
    if (key) changeField(key, el.valueAsNumber, el, e.type !== 'input')
  }
  page.oninput = page.onchange = input
  page.addEventListener('focusout', input)
  page.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (modal.open) dismiss()
      else leave(onClose)
    } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'number')
      e.target.blur()
  }
  select(frameById(initial.id) ?? fleet[0], 'power')
  return () => {
    if (closed) return
    closed = true
    pause()
    scope.dispose()
    window.clearTimeout(messageTimer)
    cancelAnimationFrame(frameRequest)
    if (modal.open) dismiss()
    page.removeEventListener('focusout', input)
    page.oninput = page.onchange = page.onclick = page.onkeydown = null
    page.remove()
  }
}
