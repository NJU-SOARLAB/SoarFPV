import { beaufort, forecasts, sameWeather, siteWeather, type Forecast, type Weather } from '../world/weather'
import type { Locale } from '../world/terrain'
import { icon, prefs } from './common'
import { isEnglish, tr } from './i18n'

export const names: Record<Forecast, [string, string, string]> = {
  calm: ['静风', 'Calm', 'sun'],
  circuit: ['航线练习', 'Circuit', 'route'],
  cumulus: ['积云热气流', 'Cumulus', 'air'],
  blue: ['晴空热气流', 'Blue thermals', 'sun'],
  ridge: ['山脊滑翔', 'Ridge lift', 'mountain'],
  wave: ['背风波', 'Lee waves', 'wind'],
}

export type RoomRole = 'create' | 'host' | 'guest'
export const hostingWeather = (place: Locale) => siteWeather(place, prefs.roomWeather ?? prefs)

export function conditionsLabel(w: Weather) {
  if (!w.wind && !w.turbulence && !w.thermals) return tr('静风')
  const key = (Object.keys(forecasts) as Forecast[]).find((k) => sameWeather(w, forecasts[k]))
  if (key) return names[key][isEnglish() ? 1 : 0]
  return tr('自定义风场')
}
function details(w: Weather) {
  return [
    w.wind
      ? `Bft ${beaufort(w.wind)} · ${w.wind.toFixed(1)} m/s · ${tr('吹向')} ${Math.round(w.windDirection) % 360}°`
      : '',
    w.turbulence ? `${tr('湍流')} ${w.turbulence.toFixed(2)} m/s` : '',
    w.thermals ? `${tr('热气流')} ${w.thermals.toFixed(1)} m/s` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function windSummary(w: Weather) {
  return [conditionsLabel(w), details(w)].filter(Boolean).join(' · ')
}

// The weather is a property of the room. The local airflow and vario
// switches are deliberately absent from this public summary.
export function roomForecast(p: Locale, w: Weather, role: RoomRole, enabled = true) {
  if (p.indoor)
    return `<div class="room-wind indoor" data-room-wind="indoor">${icon('wind', 20)}<span>${tr('室内场地无风')}</span></div>`
  const info = details(w) || (role === 'guest' ? tr('风场由房主设置') : tr('设置风速、湍流和上升气流'))
  return `<button type="button" class="room-wind" data-do="weather" data-room-wind="${role}" data-wind="${w.wind}" data-bearing="${w.windDirection}" data-gust="${w.turbulence}" title="${windSummary(w)}" ${!enabled ? 'disabled' : ''}>
     <span class="room-wind-icon">${w.wind ? `<svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true"><circle cx="16" cy="16" r="14" stroke="currentColor" stroke-opacity=".36"/><path d="M16 4 21 19 16 16 11 19Z" fill="currentColor" transform="rotate(${w.windDirection} 16 16)"/><circle cx="16" cy="16" r="2" fill="currentColor"/></svg>` : icon('wind', 21)}</span>
     <span class="room-wind-info"><b>${tr('房间风场')}<em>${conditionsLabel(w)}</em></b><small>${info}</small></span>
     <span class="room-wind-action">${tr(role === 'guest' ? '查看' : '设置')} ${icon('right', 16)}</span>
  </button>`
}
