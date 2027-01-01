import { saved } from './mission'

export const commands = [
  'arm',
  'assist',
  'view',
  'reset',
  'pause',
  'fire',
  'power',
  'start',
  'angle',
  'horizon',
  'acro',
  'disarm',
  'brake',
  'flaps',
  'gear',
  'help',
  'hud',
  'airflow',
  'fullscreen',
  'mute',
  'transition',
  'sensor',
  'gimbalUp',
  'gimbalDown',
  'recenter',
] as const
export type Command = (typeof commands)[number]
export type Action = Command | 'armOn' | 'hoverMode' | 'wingMode'
export const buttonLabel: Record<Command, string> = {
  arm: '解锁 / 上锁',
  assist: '自稳 / 手动',
  view: '切换视角',
  reset: '复位',
  pause: '暂停',
  fire: '发射',
  power: '通电 / 断电',
  start: '一键启动',
  angle: '自稳',
  horizon: '半自稳',
  acro: '特技 / 手动',
  disarm: '立即上锁',
  brake: '刹车',
  flaps: '襟翼',
  gear: '起落架',
  help: '操作指南',
  hud: '显示 / 隐藏仪表',
  airflow: '显示 / 隐藏气流',
  fullscreen: '切换全屏',
  mute: '静音',
  transition: '垂起 / 固定翼',
  sensor: '变焦 / 切换相机',
  gimbalUp: '云台上仰',
  gimbalDown: '云台下俯',
  recenter: 'VR 视角复位',
}
export const movementLabel = {
  more: '增加油门',
  less: '减小油门',
  leftYaw: '向左偏航',
  rightYaw: '向右偏航',
  forward: '低头',
  back: '抬头',
  left: '向左横滚',
  right: '向右横滚',
  zero: '油门归零',
  half: '油门居中',
  full: '按住加大舵量',
}
export const keyLabels = { ...buttonLabel, ...movementLabel }
export type KeyAction = keyof typeof keyLabels
export type KeyMap = Record<KeyAction, string>
export const keyActions = Object.keys(keyLabels) as KeyAction[]
export const defaultKeys: KeyMap = {
  arm: 'KeyE',
  assist: 'KeyM',
  start: 'Enter',
  power: 'KeyB',
  angle: 'Digit1',
  horizon: 'Digit2',
  acro: 'Digit3',
  disarm: 'KeyK',
  flaps: 'KeyF',
  gear: 'KeyL',
  view: 'KeyC',
  pause: 'KeyP',
  reset: 'KeyR',
  help: 'KeyH',
  hud: 'KeyU',
  airflow: 'KeyY',
  mute: 'KeyV',
  transition: 'KeyT',
  sensor: 'KeyZ',
  gimbalUp: 'BracketRight',
  gimbalDown: 'BracketLeft',
  recenter: 'KeyN',
  fullscreen: 'KeyX',
  fire: 'Space',
  brake: 'KeyG',
  more: 'KeyW',
  less: 'KeyS',
  leftYaw: 'KeyA',
  rightYaw: 'KeyD',
  forward: 'ArrowUp',
  back: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  zero: 'Digit0',
  half: 'Digit5',
  full: 'ShiftLeft',
}
export function usableKey(code: string) {
  return /^(Key[A-Z]|Digit[0-9]|Numpad([0-9]|Enter|Multiply|Add|Subtract|Decimal|Divide)|Arrow(Left|Right|Up|Down)|Space|Enter|ShiftLeft|ShiftRight|Comma|Period|Slash|Semicolon|Quote|Minus|Equal|Bracket(Left|Right)|Backslash|Backquote|Backspace|Home|End|PageDown|PageUp)$/.test(
    code,
  )
}
export function keyText(code: string) {
  const short: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowRight: '→',
    ArrowLeft: '←',
    ShiftLeft: 'Shift',
    ShiftRight: 'RShift',
    BracketLeft: '[',
    BracketRight: ']',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Minus: '−',
    Equal: '=',
    Semicolon: ';',
    Quote: "'",
    Backquote: '`',
    Backslash: '\\',
  }
  return short[code] ?? code.replace(/^(Key|Digit)/, '').replace('Numpad', 'Num ')
}
export function loadKeys(): KeyMap {
  const stored = saved<KeyMap>('keys', defaultKeys)
  const keys = { ...stored }
  // Extend old keymaps without overwriting pilots' custom bindings.
  for (const k of ['transition', 'sensor', 'gimbalUp', 'gimbalDown', 'recenter', 'airflow'] as const)
    if (!keys[k]) {
      const available = [defaultKeys[k], ...Object.values(defaultKeys), 'KeyJ', 'KeyY', 'KeyQ', 'KeyI']
      keys[k] = available.find((code) => !Object.values(keys).includes(code)) ?? defaultKeys[k]
    }
  if (
    keyActions.every((k) => typeof keys[k] === 'string' && usableKey(keys[k])) &&
    new Set(keyActions.map((k) => keys[k])).size === keyActions.length
  )
    return { ...keys }
  return { ...defaultKeys }
}
export function assignKey(keys: KeyMap, action: KeyAction, code: string) {
  if (!usableKey(code)) return false
  const used = keyActions.find((k) => keys[k] === code)
  if (used) keys[used] = keys[action]
  keys[action] = code
  return true
}
export function keyFor(keys: KeyMap, code: string) {
  if (code === 'Escape') return 'pause'
  return keyActions.find((k) => keys[k] === code)
}
export function isCommand(a: KeyAction): a is Command {
  return Object.hasOwn(buttonLabel, a)
}
