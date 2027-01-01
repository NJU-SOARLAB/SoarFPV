import { expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { performanceReport } from '../src/ui/flight-report'

export async function readPerformance(page: Page) {
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.click('[data-do=export-performance]'),
  ])
  expect(file.suggestedFilename()).toBe('soarfpv-performance.json')
  const result = JSON.parse(await readFile(await file.path(), 'utf8')) as NonNullable<
    ReturnType<typeof performanceReport>
  >
  expect(result.schema).toBe('soarfpv.performance.v1')
  expect(result.reference.hz).toBe(120)
  for (const w of [result.xr?.window, result.desktop?.window]) {
    if (!w) continue
    expect(w.count).toBeGreaterThan(0)
    expect(w.intervalsMs).toHaveLength(w.count)
    expect(w.intervalsMs.every((n) => n > 0 && Number.isFinite(n))).toBe(true)
    expect(w.p95Ms).toBeGreaterThanOrEqual(w.p50Ms)
    expect(w.durationMs).toBeCloseTo((w.count * 1000) / w.fps, -1)
  }
  await expect(page.locator('dialog [data-do=resume]')).toBeVisible()
  return result
}
