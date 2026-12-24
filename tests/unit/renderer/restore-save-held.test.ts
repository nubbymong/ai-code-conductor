/**
 * A save that does not answer does not hold the window (2.1.3-beta.42, #825). The restore puts the saved tabs in the store and then writes the restored
 * set. The run that brings the tabs back used to wait for that write, so a write that never settled left the app inert, with no cover and no limit
 * running. The run begins when the tabs are in the store. The write still protects the saved file: restoreUnsettledRef stays set until it answers.
 *
 * App is too large to render, so its two arrows are cut out of the source and run against the real restore, the real store and the real run engine.
 */
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { transformSync } from 'esbuild'
import type { SavedSession, SessionState } from '../../../src/shared/types'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'
import { unavailableAssistantOf } from '../../../src/shared/providers/ids'

/** A write of the restored set that never answers. */
const save = vi.fn((_state: SessionState) => new Promise<boolean>(() => {}))
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  session: { save },
  pty: { tabsRestored: () => {}, tabsComingBack: () => {} },
}

const persistence = await import('../../../src/renderer/session-persistence')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { createRestoreRunner } = await import('../../../src/renderer/lib/restore-run')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()

const APP = readFileSync(join(process.cwd(), 'src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')

/** `const <name> = <arrow>`: the arrow's text, to the brace that closes its body. */
function namedArrow(name: string): string {
  const marker = `const ${name} = `
  const start = APP.indexOf(marker)
  expect(start, marker).toBeGreaterThan(-1)
  let depth = 0
  let i = APP.indexOf('{', start + marker.length)
  for (; i < APP.length; i++) {
    const c = APP[i]
    if (c === '/' && APP[i + 1] === '/') { i = APP.indexOf('\n', i); continue }
    if (c === "'" || c === '"' || c === '`') { for (i++; i < APP.length && APP[i] !== c; i++) if (APP[i] === '\\') i++; continue }
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) break }
  }
  return APP.slice(start + marker.length, i + 1)
}

/** Compile an arrow cut from the source and evaluate it against the given globals. */
function run<T>(code: string, globals: Record<string, unknown>): T {
  const js = transformSync(`(${code})`, { loader: 'ts', target: 'es2022', format: 'esm' }).code
  return vm.runInContext(js, vm.createContext({ console, ...globals })) as T
}

const saved = (id: string): SavedSession => ({
  id,
  label: id,
  workingDirectory: 'C:/work',
  color: '#89B4FA',
  identityColorKey: IDENTITY_COLOR_KEYS[0],
  sessionType: 'local',
  provider: 'claude',
})

describe('a restore whose write does not answer', () => {
  it('still starts the saved tabs and ends the cover, and keeps the saved file protected', async () => {
    const started: string[] = []
    const runner = createRestoreRunner({
      now: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      // The front tab starts by itself; the others are back once the run started them.
      read: (id) => (id === 'a' || started.includes(id) ? 'ready' : 'pending'),
      start: (id) => { started.push(id) },
      sized: () => true,
      machineOf: () => null,
      wouldAsk: () => null,
      watch: () => () => {},
    })
    const restoreUnsettledRef = { current: true }
    const setRestoreRunOn = vi.fn()
    const runRestored = run<(...a: unknown[]) => void>(namedArrow('runRestored'), {
      useSessionStore, restoreRunner: runner, setRestoreRunOn, unavailableAssistantOf, stopHearing: vi.fn(), reportUpdateHandover: vi.fn(), reportCrashRestore: vi.fn(),
    })
    const resumeSaved = run<(s: SessionState, afterUpdate: boolean) => Promise<boolean>>(namedArrow('resumeSaved'), {
      restoreSavedSessions: persistence.restoreSavedSessions,
      restoreForRun: (persistence as unknown as Record<string, unknown>).restoreForRun,
      runRestored, restoreUnsettledRef,
      setRestoreTally: vi.fn(), liveBackRef: { current: [] }, beginRestoreRun: vi.fn(), setPendingRestore: vi.fn(), setUnansweredRestore: vi.fn(),
      hearFirstOutput: vi.fn(), savedOrderRef: { current: null }, crashStoppedRef: { current: null },
    })
    const landed = resumeSaved({ sessions: [saved('a'), saved('b'), saved('c')], activeSessionId: 'a', savedAt: 1 }, false)
    let over = false
    void landed.then(() => { over = true })

    await vi.waitFor(() => expect(started).toEqual(['b', 'c']))
    await vi.waitFor(() => expect(runner.view()).toMatchObject({ running: false, total: 3, back: 3 }))
    expect(save).toHaveBeenCalledTimes(1)
    expect(over, 'the restore itself is still waiting for its write').toBe(false)
    expect(restoreUnsettledRef.current, 'the saved file is protected until the write answers').toBe(true)
  })
})
