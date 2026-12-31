import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveLanguage } from '../src/ui/i18n'
import { english } from '../src/ui/en'
import { fleet } from '../src/sim/fleet'
import { places } from '../src/world/terrain'
import { modes } from '../src/sim/mission'

test('Chinese locales, non-Chinese default and explicit language selection', () => {
  for (const system of ['zh', 'zh-CN', 'zh-Hant-TW', 'ZH-hans']) assert.equal(resolveLanguage('auto', system), 'zh')
  for (const system of ['en-GB', 'fr-FR', 'ja-JP', '']) assert.equal(resolveLanguage('auto', system), 'en')
  assert.equal(resolveLanguage('en', 'zh-CN'), 'en')
  assert.equal(resolveLanguage('zh', 'en-GB'), 'zh')
})
test('every aircraft, flight site and activity has a translation', () => {
  for (const key of [
    ...fleet.flatMap((f) => [f.title, f.role, f.notes]),
    ...places.flatMap((p) => [p.name, p.notes]),
    ...Object.values(modes).flatMap((m) => [m.title, m.desc]),
  ])
    assert.ok(english[key], key)
})
