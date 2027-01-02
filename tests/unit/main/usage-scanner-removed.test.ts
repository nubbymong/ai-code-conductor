// beta.34 freeze tracking, item 7 (stall fix): the token-usage scanner (its
// main module, its three channels, the preload's usage API, the renderer's
// store and dashboard) was dead: no screen rendered the dashboard and no
// renderer code called the API, yet its handlers stayed registered and a
// call would walk the transcripts on the main thread. It is deleted, and
// nothing under src names any of it.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const GONE_FILES = ['src/main/usage-tracker.ts', 'src/main/ipc/usage-handlers.ts', 'src/renderer/stores/usageStore.ts', 'src/renderer/components/UsageDashboard.tsx']
const GONE_NAMES = /\b(?:usage-tracker|usage-handlers|registerUsageHandlers|getUsageSummary|getSessionUsage|getTotalUsage|getUsageHistory|useUsageStore|usageStore|UsageDashboard|USAGE_SESSION|USAGE_TOTAL)\b|(?<![A-Z_])USAGE_HISTORY\b|['"`]usage:(?:session|total|history)['"`]/

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) sources(p, out)
    else if (/\.(?:ts|tsx|cjs|js)$/.test(name)) out.push(p)
  }
  return out
}

describe('the dead usage scanner is gone', () => {
  it('its files are deleted', () => {
    for (const f of GONE_FILES) expect(existsSync(join(ROOT, f)), f).toBe(false)
  })

  it('nothing under src names any of it', () => {
    const named = sources(join(ROOT, 'src')).filter((f) => GONE_NAMES.test(readFileSync(f, 'utf8')))
    expect(named.map((f) => f.slice(ROOT.length + 1).replace(/\\/g, '/'))).toEqual([])
  })

  it('the preload bridges no usage API, and its type names none', () => {
    for (const f of ['src/preload/index.ts', 'src/renderer/types/electron.d.ts']) {
      expect(readFileSync(join(ROOT, f), 'utf8'), f).not.toMatch(/^\s{2}usage: \{/m)
    }
  })
})
