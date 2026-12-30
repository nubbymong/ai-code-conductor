// rc.15 review R6 + R7 (P2-P5 review, MAJOR-1): the lifecycle behaviour lives in
// plain helpers (session-persistence.ts, window-close-coordinator.ts) that are
// tested directly; this file tests that App.tsx and main/index.ts WIRE them --
// each callback is cut out of the source, type-stripped with esbuild (what
// vitest itself compiles with) and run against fake globals, the technique
// Codex's own lifecycle evidence used (credit: Codex rc.15 stability review).
// A later edit that drops a dep from the wiring, or passes a stale value, goes
// red here.
//
// Plan 3.2's prompt-exit permutations are covered as App wires them: Resume,
// Don't open, and Close sessions on the close dialog.
import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { transformSync } from 'esbuild'
import { configsToEnableMultiSpawn } from '../../../src/renderer/utils/multiSpawn'

// ADR-009 round 2 (Lens C2): normalise CRLF -> LF. This file matches multi-line
// source markers written with `\n`; on a Windows checkout with core.autocrlf the
// working tree is CRLF (there is no `*.tsx text eol=lf` in .gitattributes), so an
// un-normalised read makes every marker miss. CI (Linux, LF) never saw it.
const readSrc = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8').replace(/\r\n/g, '\n')
const APP = readSrc('src/renderer/App.tsx')
const INDEX = readSrc('src/main/index.ts')

/** The text from `from` (inclusive) to the brace that closes the block opened
 *  by the first `{` at or after `from`. Strings, template literals and line
 *  comments are skipped, which is all these handlers contain. */
function block(src: string, from: number): { text: string; end: number } {
  let i = src.indexOf('{', from)
  expect(i, 'an opening brace').toBeGreaterThan(-1)
  let depth = 0
  for (; i < src.length; i++) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue }
    if (c === "'" || c === '"' || c === '`') {
      const q = c
      for (i++; i < src.length && src[i] !== q; i++) if (src[i] === '\\') i++
      continue
    }
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) return { text: src.slice(from, i + 1), end: i + 1 } }
  }
  throw new Error('unbalanced braces')
}
/** Compile a TS/TSX expression cut from the source and evaluate it against fake globals. */
function run<T = unknown>(code: string, globals: Record<string, unknown>): T {
  const js = transformSync(`(${code})`, { loader: 'ts', target: 'es2022', format: 'esm' }).code
  return vm.runInContext(js, vm.createContext({ console, ...globals })) as T
}
/** `const <name> = <arrow>`: the arrow expression text. */
function namedArrow(src: string, name: string): string {
  const marker = `const ${name} = `
  const start = src.indexOf(marker)
  expect(start, marker).toBeGreaterThan(-1)
  return block(src, start + marker.length).text
}
/** `<attr>={<arrow>}` in JSX: the arrow expression text. */
function jsxHandler(src: string, attr: string): string {
  const marker = `${attr}={`
  const start = src.indexOf(marker)
  expect(start, marker).toBeGreaterThan(-1)
  expect(src.indexOf(marker, start + 1), `${marker} unique`).toBe(-1)
  return block(src, start + marker.length).text
}
const flush = async () => { await new Promise((r) => setImmediate(r)) }

describe('App.tsx opens the account surface the Accounts page asks for (#910)', () => {
  it('for a sign-in, so it ends with it', () => {
    const handler = APP.slice(APP.indexOf('const onOpenAccountPane'), APP.indexOf("window.addEventListener('app:openAccountPane'"))
    expect(handler).toContain('openAccountPane(detail.sessionId, detail.profileId, { forSignIn: true })')
  })
})

describe('App.tsx wires the R6/R7 helpers', () => {
  it('Close sessions (handleCloseWithoutSaving) delegates to discardAndClose with gracefulExit, installAndRestart and allowClose wired to the preload API, and un-closes on failure', async () => {
    const discardAndClose = vi.fn(async () => false)
    const api = {
      session: { gracefulExit: vi.fn(async () => true) },
      update: { installAndRestart: vi.fn(async () => true) },
      window: { allowClose: vi.fn() },
    }
    const setIsClosing = vi.fn()
    const setCloseSaves = vi.fn()
    const handler = run<() => Promise<void>>(namedArrow(APP, 'handleCloseWithoutSaving'), {
      closeDialog: 'close', setCloseDialog: vi.fn(), setCloseSaves, setIsClosing, setIsUpdating: vi.fn(),
      discardAndClose, flushPendingConfigSaves: vi.fn(async () => {}), cancelSessionAutosave: vi.fn(),
      window: { electronAPI: api },
    })
    await handler()
    // Close sessions saves nothing, so the cover says no Saving sessions step (2.1.3-beta.42, WAIT42 PR 5)
    expect(setCloseSaves).toHaveBeenCalledWith(false)
    expect(discardAndClose).toHaveBeenCalledTimes(1)
    const deps = discardAndClose.mock.calls[0][0] as Record<string, () => unknown>
    expect(deps.isUpdate).toBe(false)
    await deps.gracefulExit()
    expect(api.session.gracefulExit).toHaveBeenCalledTimes(1)
    await deps.installAndRestart()
    expect(api.update.installAndRestart).toHaveBeenCalledTimes(1)
    // Section B3: the update is told the sessions were discarded, so main
    // ends the kept terminals no tab shows instead of guessing from the file.
    expect(api.update.installAndRestart).toHaveBeenCalledWith({ discarded: true })
    deps.allowClose()
    expect(api.window.allowClose).toHaveBeenCalledTimes(1)
    expect(setIsClosing).toHaveBeenLastCalledWith(false) // the helper returned false: closing state released
  })

  it('the update dialog reaches discardAndClose with isUpdate true', async () => {
    const discardAndClose = vi.fn(async () => true)
    const setIsUpdating = vi.fn()
    const handler = run<() => Promise<void>>(namedArrow(APP, 'handleCloseWithoutSaving'), {
      closeDialog: 'update', setCloseDialog: vi.fn(), setCloseSaves: vi.fn(), setIsClosing: vi.fn(), setIsUpdating,
      discardAndClose, flushPendingConfigSaves: vi.fn(async () => {}), cancelSessionAutosave: vi.fn(),
      window: { electronAPI: { session: {}, update: {}, window: {} } },
    })
    await handler()
    expect(setIsUpdating).toHaveBeenCalledWith(true)
    expect((discardAndClose.mock.calls[0][0] as { isUpdate: boolean }).isUpdate).toBe(true)
  })

  it('Save on the update dialog, and an update with no tab open (no dialog, so no choice), pass no discard: main keeps what the user kept (section B3, PR review)', async () => {
    const noDiscard = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.every((c) => (c[0] as { discarded?: unknown } | undefined)?.discarded !== true)
    const saveApi = { session: { save: vi.fn(async () => true) }, update: { installAndRestart: vi.fn(async () => true) }, window: { allowClose: vi.fn() } }
    const setCloseSaves = vi.fn()
    const save = run<() => Promise<void>>(namedArrow(APP, 'handleSaveAndClose'), {
      closeDialog: 'update', setCloseDialog: vi.fn(), setCloseSaves, setIsClosing: vi.fn(), setIsUpdating: vi.fn(),
      flushPendingConfigSaves: vi.fn(async () => {}),
      buildSessionStateWithResumeTargets: vi.fn(async () => ({ sessions: [] })), buildSessionState: vi.fn(() => ({ sessions: [] })),
      cancelSessionAutosave: vi.fn(), markSavedForUpdate: (s: object, v: string) => ({ ...s, savedForUpdate: { fromVersion: v } }), __APP_VERSION__: '2.1.3-beta.27',
      pendingRestore: null,
      window: { electronAPI: saveApi },
    })
    await save()
    // Save sessions saves, so the cover begins on its Saving sessions step
    expect(setCloseSaves).toHaveBeenCalledWith(true)
    expect(saveApi.session.save).toHaveBeenCalledTimes(1)
    expect(saveApi.update.installAndRestart).toHaveBeenCalledTimes(1)
    expect(noDiscard(saveApi.update.installAndRestart)).toBe(true)
    const noTabApi = { update: { installAndRestart: vi.fn(async () => true) } }
    const setCloseDialog = vi.fn()
    // A useCallback with no dependencies: the arrow, and the call closed again.
    const update = run<() => void>(`${namedArrow(APP, 'handleUpdateRequested')}, [])`, {
      useCallback: (fn: unknown) => fn,
      useSessionStore: { getState: () => ({ sessions: [] }) },
      setCloseDialog, setCloseSaves: vi.fn(), setIsClosing: vi.fn(), setIsUpdating: vi.fn(),
      window: { electronAPI: noTabApi },
    })
    update()
    await flush()
    expect(setCloseDialog).not.toHaveBeenCalled()
    expect(noTabApi.update.installAndRestart).toHaveBeenCalledTimes(1)
    expect(noDiscard(noTabApi.update.installAndRestart)).toBe(true)
  })

  it('Save sessions on the UPDATE dialog, and only there, writes the set marked as saved for an update by this version, with the autosave cancelled first', async () => {
    const go = async (closeDialog: 'update' | 'close', pendingRestore: unknown = null) => {
      const order: string[] = []
      const api = {
        session: { save: vi.fn(async (s: unknown) => { order.push('save'); return s !== undefined }), gracefulExit: vi.fn(async () => {}) },
        update: { installAndRestart: vi.fn(async () => true) },
        window: { allowClose: vi.fn() },
      }
      const markSavedForUpdate = vi.fn((s: object, v: string) => { order.push(`mark:${v}`); return { ...s, savedForUpdate: { fromVersion: v } } })
      const handler = run<() => Promise<void>>(namedArrow(APP, 'handleSaveAndClose'), {
        closeDialog, setCloseDialog: vi.fn(), setCloseSaves: vi.fn(), setIsClosing: vi.fn(), setIsUpdating: vi.fn(),
        flushPendingConfigSaves: vi.fn(async () => {}),
        buildSessionStateWithResumeTargets: vi.fn(async () => ({ sessions: [{ id: 'a' }] })), buildSessionState: vi.fn(() => ({ sessions: [{ id: 'a' }] })),
        cancelSessionAutosave: () => { order.push('cancelAutosave') }, markSavedForUpdate, persistSessionState: vi.fn(async () => {}), __APP_VERSION__: '2.1.3-beta.27',
        pendingRestore,
        window: { electronAPI: api },
      })
      await handler()
      return { order, written: api.session.save.mock.calls[0]?.[0], markSavedForUpdate }
    }
    const update = await go('update')
    expect(update.order).toEqual(['cancelAutosave', 'mark:2.1.3-beta.27', 'save'])
    expect(update.written).toEqual({ sessions: [{ id: 'a' }], savedForUpdate: { fromVersion: '2.1.3-beta.27' } })
    // A quit's Save sessions writes the set as before, with no mark.
    const quit = await go('close')
    expect(quit.markSavedForUpdate).not.toHaveBeenCalled()
    expect(quit.order).toEqual(['save'])
    expect(quit.written).toEqual({ sessions: [{ id: 'a' }] })
  })

  it('fix round 4: with the resume prompt still unanswered, Save sessions on the update dialog writes the set with no mark, the autosave still cancelled, so the newer version asks about it as before', async () => {
    // The set written then keeps the tabs the prompt offers (buildSessionState,
    // P3.5): A, B and C were never answered, and the dialog counted only D.
    const handler = (pendingRestore: unknown) => {
      const order: string[] = []
      const api = {
        session: { save: vi.fn(async (_s: unknown) => { order.push('save'); return true }) },
        update: { installAndRestart: vi.fn(async () => true) },
        window: { allowClose: vi.fn() },
      }
      const markSavedForUpdate = vi.fn((s: object, v: string) => ({ ...s, savedForUpdate: { fromVersion: v } }))
      const written = { sessions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] }
      const fn = run<() => Promise<void>>(namedArrow(APP, 'handleSaveAndClose'), {
        closeDialog: 'update', setCloseDialog: vi.fn(), setCloseSaves: vi.fn(), setIsClosing: vi.fn(), setIsUpdating: vi.fn(),
        flushPendingConfigSaves: vi.fn(async () => {}),
        buildSessionStateWithResumeTargets: vi.fn(async () => written), buildSessionState: vi.fn(() => written),
        cancelSessionAutosave: () => { order.push('cancelAutosave') }, markSavedForUpdate, persistSessionState: vi.fn(async () => {}), __APP_VERSION__: '2.1.3-beta.27',
        pendingRestore,
        window: { electronAPI: api },
      })
      return { fn, order, api, markSavedForUpdate }
    }
    const pending = handler({ sessions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], activeSessionId: 'a', savedAt: 1 })
    await pending.fn()
    expect(pending.markSavedForUpdate).not.toHaveBeenCalled()
    expect(pending.order).toEqual(['cancelAutosave', 'save'])
    expect(pending.api.session.save.mock.calls[0][0]).not.toHaveProperty('savedForUpdate')
    // The update itself goes ahead as with the mark.
    expect(pending.api.update.installAndRestart).toHaveBeenCalledTimes(1)
    // Answered (or nothing was offered): marked.
    const answered = handler(null)
    await answered.fn()
    expect(answered.markSavedForUpdate).toHaveBeenCalledTimes(1)
    expect(answered.api.session.save.mock.calls[0][0]).toHaveProperty('savedForUpdate', { fromVersion: '2.1.3-beta.27' })
  })

  it('startup loads through loadSavedStateAtStartup (load wired to session.load) and offers the prompt only when it returns cards', async () => {
    // The try/catch around the load: the `try` block and the `catch` block that follows it.
    const marker = "      try {\n        // rc.15 review R7: the left-running registry is"
    const start = APP.indexOf(marker)
    expect(start, 'the R7 startup try block').toBeGreaterThan(-1)
    expect(APP.indexOf(marker, start + 1)).toBe(-1)
    const tryBlock = block(APP, start)
    const catchBlock = block(APP, APP.indexOf('catch', tryBlock.end))
    const stmt = `${tryBlock.text} ${catchBlock.text}`
    expect(stmt).toContain('loadSavedStateAtStartup(')
    expect(stmt).toContain('[App] Failed to load saved sessions:')
    // ADR-009 round 3 (Codex finding 4): the ref that protects the saved file
    // starts TRUE (startup is unsettled) and is cleared only once the load
    // POSITIVELY resolves -- never in the catch.
    expect(APP, 'restoreUnsettledRef initialised true').toContain('const restoreUnsettledRef = useRef(true)')
    const go = async (returned: unknown, throws = false, atOnce = false, live: ReadonlySet<string> | null = null, updateNow: { again: boolean } | null = null) => {
      const load = vi.fn(async () => { if (throws) throw new Error('synthetic load failure'); return returned })
      const loadSavedStateAtStartup = vi.fn(async (deps: { load: () => Promise<unknown> }) => { const r = await deps.load(); return r })
      const setPendingRestore = vi.fn()
      const setRestoreAtOnce = vi.fn()
      const setRestoreTally = vi.fn()
      const setUpdateSessions = vi.fn()
      const reconcile = vi.fn()
      // What this start offers, and whether at once, is
      // the plan's answer for the saved set and this version (restoreOfferAtStart's;
      // its own cases are in restore-after-update.test.tsx). 2.1.3-beta.38:
      // with the tabs main kept live after a crash (`live`), and main told at
      // this load which tabs come back (its own cases are in
      // session-persistence-crash-restore.test.ts).
      const restorePlanAtStart = vi.fn(async (s: unknown, _v: string, _u: boolean) => ({ offer: atOnce ? { ...(s as object), unmarked: true } : s, atOnce, live: live ?? null, stopped: live ? new Set(['stopped-1']) : null }))
      // The mark is used up by this start, whatever the offer (its own cases
      // are in restore-after-update.test.tsx).
      const dropUpdateMarkOnDisk = vi.fn(async () => {})
      const setLiveAtOnce = vi.fn()
      const crashStoppedRef: { current: ReadonlySet<string> | null } = { current: null }
      const restoreUnsettledRef = { current: true } // as the component initialises it
      const fn = run<() => Promise<void>>(`async () => { ${stmt} }`, {
        loadSavedStateAtStartup, setPendingRestore, setRestoreAtOnce, setLiveAtOnce, restorePlanAtStart, dropUpdateMarkOnDisk, crashStoppedRef, __APP_VERSION__: '2.1.3-beta.28',
        setRestoreTally, setUpdateSessions, restoreUnsettledRef, updateNow, console,
        useCommandBarStore: { getState: () => ({ reconcile }) }, useSessionStore: { getState: () => ({ sessions: [] }) },
        useDetachedRemotesStore: { getState: () => ({ entries: REGISTRY }) },
        window: { electronAPI: { session: { load } } },
      })
      await fn()
      return { load, loadSavedStateAtStartup, setUpdateSessions, setPendingRestore, setRestoreAtOnce, setLiveAtOnce, restorePlanAtStart, dropUpdateMarkOnDisk, setRestoreTally, reconcile, restoreUnsettledRef, crashStoppedRef }
    }
    const REGISTRY = [{ sessionId: 'left-1' }]
    const saved = { sessions: [{ id: 'a' }], activeSessionId: 'a', savedAt: 1 }
    const withCards = await go(saved)
    // 2.1.3-beta.45: the pages after an update are told which sessions come back, for their machine rows.
    expect(withCards.setUpdateSessions).toHaveBeenCalledWith([{ id: 'a', label: undefined, configId: undefined }])
    expect(withCards.loadSavedStateAtStartup).toHaveBeenCalledTimes(1)
    expect(withCards.load).toHaveBeenCalledTimes(1)
    expect(withCards.setPendingRestore).toHaveBeenCalledWith(saved)
    expect(withCards.restorePlanAtStart).toHaveBeenCalledWith(saved, '2.1.3-beta.28', false)
    // 2.1.3-beta.45: the start after an update says so, and the sessions that ran come back with nothing asked; a start that only
    // shows the page again is an ordinary one.
    expect((await go(saved, false, false, null, { again: false })).restorePlanAtStart).toHaveBeenCalledWith(saved, '2.1.3-beta.28', true)
    expect((await go(saved, false, false, null, { again: true })).restorePlanAtStart).toHaveBeenCalledWith(saved, '2.1.3-beta.28', false)
    expect(APP).toContain('setUpdateRun(updateNow)')
    expect(withCards.setRestoreAtOnce).toHaveBeenCalledWith(false)
    expect(withCards.setLiveAtOnce).toHaveBeenCalledWith(null)
    expect(withCards.dropUpdateMarkOnDisk).toHaveBeenCalledWith(saved, saved)
    // 2.1.3-beta.38: after a crash, the tabs main kept live are held for the
    // prompt's turn (restored there with nothing asked); the offer is the whole set.
    const live = new Set(['a'])
    const afterCrash = await go(saved, false, false, live)
    expect(afterCrash.setLiveAtOnce).toHaveBeenCalledWith(live)
    expect(afterCrash.setPendingRestore).toHaveBeenCalledWith(saved)
    expect(afterCrash.setRestoreAtOnce).toHaveBeenCalledWith(false)
    // Fix round 1: the tabs the load found stopped are kept for the notice after Resume.
    expect([...afterCrash.crashStoppedRef.current!]).toEqual(['stopped-1'])
    expect(withCards.crashStoppedRef.current).toBeNull()
    // Saved for an update by an older version: offered at
    // once, and the offer (no mark) is what the start writes back at once.
    const atOnce = await go(saved, false, true)
    expect(atOnce.setRestoreAtOnce).toHaveBeenCalledWith(true)
    expect(atOnce.setPendingRestore).toHaveBeenCalledWith({ ...saved, unmarked: true })
    expect(atOnce.dropUpdateMarkOnDisk).toHaveBeenCalledTimes(1)
    expect(atOnce.dropUpdateMarkOnDisk).toHaveBeenCalledWith(saved, { ...saved, unmarked: true })
    // Fix round 4: at this load, not at the resume prompt's turn (after the
    // release notes), main hears which tabs come back: the plan tells it
    // (restorePlanAtStart, awaited here before any page of the boot chain).
    expect(atOnce.restorePlanAtStart).toHaveBeenCalledTimes(1)
    expect(withCards.restoreUnsettledRef.current, 'cleared once the load resolved with cards').toBe(false)
    // 2.1.3-beta.42 (REACH41 PR 5): the start pings nothing: the load's deps are the load and the reconcile.
    const deps = withCards.loadSavedStateAtStartup.mock.calls[0][0] as { reconcile: () => void }
    expect(Object.keys(deps).sort()).toEqual(['load', 'reconcile'])
    deps.reconcile(); expect(withCards.reconcile).toHaveBeenCalledWith([])
    // Walk fix N5: the restore-time tally is taken where the restore is
    // decided. With cards, that is the prompt's answer (below); with none,
    // here: nothing restored, and the registry just hydrated.
    expect(withCards.setRestoreTally).not.toHaveBeenCalled()
    const without = await go(null)
    expect(without.setPendingRestore).not.toHaveBeenCalled()
    expect(without.setRestoreAtOnce).not.toHaveBeenCalled()
    expect(without.dropUpdateMarkOnDisk).not.toHaveBeenCalled()
    expect(without.restorePlanAtStart).not.toHaveBeenCalled()
    expect(without.setRestoreTally).toHaveBeenCalledWith({ sessions: [], detached: REGISTRY })
    expect(without.restoreUnsettledRef.current, 'cleared once the load resolved with no cards').toBe(false)
    // The load FAILED: the ref stays true so a zero-session close leaves the file.
    const failed = await go(null, true)
    expect(failed.restoreUnsettledRef.current, 'left set when the startup load threw').toBe(true)
  })

  it('the zero-session close passes whether the restore prompt is pending, and a non-empty session set still opens the dialog', () => {
    const go = (sessions: unknown[], pendingRestore: unknown, restoreUnsettled = false) => {
      const closeWithNoSessions = vi.fn(async () => 'left-untouched')
      const setCloseDialog = vi.fn()
      const allowClose = vi.fn()
      const cancelSessionAutosave = vi.fn()
      const flushPendingConfigSaves = vi.fn(async () => {})
      const handler = run<() => void>(namedArrow(APP, 'handleCloseRequested'), {
        isClosing: false, pendingRestore, restoreUnsettledRef: { current: restoreUnsettled }, useSessionStore: { getState: () => ({ sessions }) },
        closeWithNoSessions, cancelSessionAutosave, flushPendingConfigSaves, setCloseDialog,
        window: { electronAPI: { window: { allowClose } } },
      })
      handler()
      return { closeWithNoSessions, setCloseDialog, allowClose, cancelSessionAutosave, flushPendingConfigSaves }
    }
    const pending = go([], { sessions: [{ id: 'a' }] })
    expect(pending.closeWithNoSessions).toHaveBeenCalledTimes(1)
    const deps = pending.closeWithNoSessions.mock.calls[0][0] as { restorePromptPending: boolean; allowClose: () => void; cancelAutosave: () => void; flush: () => Promise<void> }
    expect(deps.restorePromptPending).toBe(true)
    deps.allowClose(); expect(pending.allowClose).toHaveBeenCalledTimes(1)
    deps.cancelAutosave(); expect(pending.cancelSessionAutosave).toHaveBeenCalledTimes(1)
    void deps.flush(); expect(pending.flushPendingConfigSaves).toHaveBeenCalledTimes(1)
    expect(pending.setCloseDialog).not.toHaveBeenCalled()
    const noPrompt = go([], null)
    expect((noPrompt.closeWithNoSessions.mock.calls[0][0] as { restorePromptPending: boolean }).restorePromptPending).toBe(false)
    // ADR-009 R7: a restore chosen but not yet landed (prompt already cleared)
    // still protects the saved file from the zero-session clear.
    const unsettled = go([], null, true)
    expect((unsettled.closeWithNoSessions.mock.calls[0][0] as { restorePromptPending: boolean }).restorePromptPending).toBe(true)
    const withSessions = go([{ id: 'a' }], null)
    expect(withSessions.closeWithNoSessions).not.toHaveBeenCalled()
    expect(withSessions.setCloseDialog).toHaveBeenCalledWith('close')
  })

  it('the close-requested subscription re-subscribes when the prompt state changes (its effect depends on pendingRestore)', () => {
    const at = APP.indexOf('const handleCloseRequested = ')
    const depsList = APP.slice(APP.indexOf('}, [', at), APP.indexOf(']', APP.indexOf('}, [', at)) + 1)
    expect(depsList).toContain('pendingRestore')
    expect(depsList).toContain('isClosing')
  })

  // 2.1.3-beta.43 (WAIT42 PR 8): the window's two answers are one, answerResume; Don't open is it with none chosen. The order inside
  // applyResumeChoice (hydrate the saved registry, then close and add by each left-out session's rule) is held by resume-choice.test.ts.
  const answering = (order: string[], over: Record<string, unknown> = {}) => run<(o: unknown, chosen: ReadonlySet<string>) => void>(namedArrow(APP, 'answerResume'), {
    setPendingRestore: (v: unknown) => { order.push(`setPendingRestore:${v}`) },
    setUnansweredRestore: (v: unknown) => { order.push(`unanswered:${v}`) },
    applyResumeChoice: (_o: unknown, chosen: ReadonlySet<string>) => { order.push(`apply:${chosen.size}`); return null },
    answeredAs: (_v: unknown, word: string) => new Set(word === 'no-answer' ? ['r'] : []),
    offerStanding: {},
    resumeSaved: (saved: unknown, afterUpdate: boolean, report: string, silent: string[]) => { order.push(`resumeSaved:${JSON.stringify(saved)}:${afterUpdate}:${report}:${silent.join()}`) },
    // Walk fix N5: nothing reopens; the tally is the remotes just kept.
    setRestoreTally: (t: { sessions: unknown[]; detached: unknown[] }) => { order.push(`tally:${t.sessions.length}:${t.detached.length}`) },
    useDetachedRemotesStore: { getState: () => ({ entries: [] }) },
    useCommandBarStore: { getState: () => ({ reconcile: () => { order.push('reconcile') } }) },
    useSessionStore: { getState: () => ({ sessions: [] }) },
    cancelSessionAutosave: () => { order.push('cancelAutosave') },
    // 2.1.3-beta.38: the tabs open now are saved, not cleared with the rest (session-persistence.ts persistAfterDontOpen; its cases are in
    // session-persistence-crash-restore.test.ts), and the tally counts the live tabs restored before the window.
    persistAfterDontOpen: async () => { order.push('persist'); return 'saved' },
    liveBackRef: { current: [] },
    Set,
    ...over,
  })

  it("Don't open lets the offer go first, applies the choice of none, then counts and saves, the pending autosave cancelled before", () => {
    const order: string[] = []
    const entries: Array<{ sessionId: string }> = []
    // 2.1.3-beta.42: the registry the count reads is the one AFTER the adding: a left-out remote its machine keeps is added by the choice, and
    // the count holds it, before the save.
    answering(order, {
      applyResumeChoice: (_o: unknown, chosen: ReadonlySet<string>) => { order.push(`apply:${chosen.size}`); entries.push({ sessionId: 'kept-remote' }); return null },
      useDetachedRemotesStore: { getState: () => ({ entries }) },
      persistAfterDontOpen: async () => { order.push(`persist:${entries.length}`); return 'saved' },
    })({ sessions: [{ id: 'a' }] }, new Set())
    expect(order).toEqual(['setPendingRestore:null', 'unanswered:null', 'apply:0', 'reconcile', 'cancelAutosave', 'tally:0:1', 'persist:1'])
    order.length = 0
    answering(order, { liveBackRef: { current: [{ id: 'live-1' }, { id: 'live-2' }] } })({ sessions: [{ id: 'a' }] }, new Set())
    expect(order.slice(-2)).toEqual(['tally:2:0', 'persist'])
  })

  it('a choice restores what applyResumeChoice returns, with the machines that did not answer, and saves nothing of its own', () => {
    const order: string[] = []
    const chosenState = { sessions: [{ id: 'a' }] }
    answering(order, { applyResumeChoice: () => chosenState })({ sessions: [{ id: 'a' }, { id: 'b' }] }, new Set(['a']))
    expect(order).toEqual(['setPendingRestore:null', 'unanswered:null', `resumeSaved:${JSON.stringify(chosenState)}:false:none:r`])
    const mount = APP.slice(APP.indexOf('<ResumeWindow'), APP.indexOf('/>', APP.indexOf('<ResumeWindow')))
    expect(mount).toContain('onResume={(chosen) => answerResume(pendingRestore, chosen)}')
    expect(mount).toContain('onDontOpen={() => answerResume(pendingRestore, new Set())}')
  })

  it('the restore hands the whole set it is given to the restore (none dropped), and clears the offer first', async () => {
    const order: string[] = []
    // 2.1.3-beta.42 (#825): the run is given the answer that its tabs are in the store, not the restore's, which waits for its write.
    const TABS_IN = Promise.resolve(true)
    const savedOrderRef: { current: string[] | null } = { current: null }
    const crashStoppedRef: { current: ReadonlySet<string> | null } = { current: null }
    // Walk fix W1: a session whose provider cannot launch is restored too (it
    // reopens as Not started and keeps its conversation); nothing is dropped.
    const saved = { sessions: [{ id: 'a' }, { id: 'x', provider: 'codex' }], activeSessionId: 'a', savedAt: 1 }
    const restoreUnsettledRef = { current: false }
    // 2.1.3-beta.42 (REACH41 PR 5): App hands the restore no liveness helper any more (no probe of a restored tab, no ping): the
    // deps are the restore's own words and nothing else.
    let tally: unknown
    // The window's Resume (answerResume, above) and the restore after an update
    // are one named restore, resumeSaved(saved, afterUpdate).
    expect(APP.split('onResume={').length, 'one onResume').toBe(2)
    const handler = run<(s: unknown, afterUpdate: boolean) => void>(namedArrow(APP, 'resumeSaved'), {
      setPendingRestore: (v: unknown) => { order.push(`setPendingRestore:${v}`) },
      setUnansweredRestore: (v: unknown) => { order.push(`unanswered:${v}`) },
      setRestoreTally: (t: unknown) => { tally = t; order.push('tally') },
      // 2.1.3-beta.42 (#825): each tab's output is heard from before the restore puts it in the store.
      hearFirstOutput: (ids: string[]) => { order.push(`hear:${ids.join()}`) },
      restoreForRun: (s: unknown, _ref: unknown, deps: { afterUpdate?: unknown; order?: unknown }) => {
        order.push(`restore:${s === saved}`)
        order.push(`deps:${Object.keys(deps).every((k) => k === 'afterUpdate' || k === 'order')}`)
        order.push(`afterUpdate:${deps.afterUpdate}`)
        if ('order' in deps) order.push(`order:${(deps.order as string[]).join()}`)
        return { tabsIn: TABS_IN, landed: Promise.resolve(true) }
      },
      restoreUnsettledRef,
      // 2.1.3-beta.38: none restored live before the prompt here.
      liveBackRef: { current: [] },
      savedOrderRef,
      crashStoppedRef,
      // 2.1.3-beta.42 (#825): the restore is a run behind the Restoring cover. It begins with the restore (the cover is up from the answer), and once
      // the restored tabs are in the store the run starts them (runRestored), then tells the notice what ended: 'crash' when the load found a
      // session ended, the way it was asked for otherwise.
      beginRestoreRun: () => { order.push('begin') },
      runRestored: (tabsIn: unknown, ids: string[], report: string) => { order.push(`${tabsIn === TABS_IN ? 'run' : 'run-on-another-answer'}:${ids.join()}:${report}`) },
    })
    handler(saved, false)
    // P3.5 fix round 1 (item D): the offer is let go before the restore writes the file.
    expect(order).toEqual(['tally', 'begin', 'setPendingRestore:null', 'unanswered:null', 'hear:a,x', 'restore:true', 'deps:true', 'afterUpdate:false', 'run:a,x:none'])
    order.length = 0
    handler(saved, true, 'update')
    expect(order).toEqual(['tally', 'begin', 'setPendingRestore:null', 'unanswered:null', 'hear:a,x', 'restore:true', 'deps:true', 'afterUpdate:true', 'run:a,x:update'])
    // Fix round 1: after a live restore the rest keeps the saved order; after
    // a crash whose load found a session ended, the restore notice says so
    // once the run has ended.
    order.length = 0
    savedOrderRef.current = ['x', 'a']
    crashStoppedRef.current = new Set(['x'])
    await handler(saved, false)
    expect(order).toEqual(['tally', 'begin', 'setPendingRestore:null', 'unanswered:null', 'hear:a,x', 'restore:true', 'deps:true', 'afterUpdate:false', 'order:x,a', 'run:a,x:crash'])
    savedOrderRef.current = null
    crashStoppedRef.current = null
    // Walk fix N5: tallied from the saved set itself, every session in it
    // (one that will reopen Not started included), before the restore lands.
    expect(tally).toEqual({ sessions: saved.sessions, detached: [] })
    // ADR-009 R7: the restore is marked in flight BEFORE the prompt clears, so a
    // close before it lands keeps the saved file.
    expect(restoreUnsettledRef.current).toBe(true)
  })

  it('2.1.3-beta.38: the live restore after a crash restores the live tabs on their own accounts (afterUpdate) and leaves the rest to the prompt; none left, it is the whole answer (resumeSaved)', () => {
    const order: string[] = []
    const TABS_IN = Promise.resolve(true)
    const offer = { sessions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], activeSessionId: 'a', savedAt: 1 }
    const restoreUnsettledRef = { current: false }
    const liveBackRef = { current: [] as unknown[] }
    const savedOrderRef: { current: string[] | null } = { current: null }
    const SP = readSrc('src/renderer/session-persistence.ts')
    const splitRestoreOffer = run<(...a: unknown[]) => { live: { sessions: unknown[] }; rest: { sessions: unknown[] } | null }>(block(SP, SP.indexOf('export function splitRestoreOffer(')).text.replace(/^export /, ''), {})
    const handler = run<(o: unknown, live: ReadonlySet<string>) => unknown>(namedArrow(APP, 'resumeLive'), {
      splitRestoreOffer,
      setLiveAtOnce: (v: unknown) => { order.push(`live:${v}`) },
      setPendingRestore: (v: { sessions: Array<{ id: string }> }) => { order.push(`pending:${v.sessions.map((s) => s.id).join()}`) },
      resumeSaved: (s: { sessions: Array<{ id: string }> }, afterUpdate: boolean, report: string) => { order.push(`resumeSaved:${s.sessions.map((x) => x.id).join()}:${afterUpdate}:${report}`) },
      hearFirstOutput: (ids: string[]) => { order.push(`hear:${ids.join()}`) },
      restoreForRun: (s: { sessions: Array<{ id: string }> }, _ref: unknown, deps: { afterUpdate?: boolean; order?: string[] }) => { order.push(`restore:${s.sessions.map((x) => x.id).join()}:${deps.afterUpdate}:${deps.order?.join('/')}`); return { tabsIn: TABS_IN, landed: Promise.resolve(true) } },
      beginRestoreRun: () => { order.push('begin') },
      runRestored: (tabsIn: unknown, ids: string[], report: string) => { order.push(`${tabsIn === TABS_IN ? 'run' : 'run-on-another-answer'}:${ids.join()}:${report}`) },
      restoreUnsettledRef, liveBackRef,
      savedOrderRef,
    })
    handler(offer, new Set(['a', 'c']))
    // Fix round 1: the saved order kept for the rest's restore. 2.1.3-beta.42 (#825): the live tabs are a run behind the cover too, and the
    // rest stays offered by the prompt, which comes after the run.
    expect(order).toEqual(['live:null', 'begin', 'pending:b', 'hear:a,c', 'restore:a,c:true:a/b/c', 'run:a,c:crash'])
    expect(savedOrderRef.current).toEqual(['a', 'b', 'c'])
    expect(liveBackRef.current).toEqual([{ id: 'a' }, { id: 'c' }])
    expect(restoreUnsettledRef.current).toBe(true)
    order.length = 0
    handler(offer, new Set(['a', 'b', 'c']))
    expect(order).toEqual(['live:null', 'resumeSaved:a,b,c:true:crash'])
  })

  it('a set saved for an update (afterUpdate true) and the live tabs after a crash are restored with nothing asked, at the restoring turn; any other set shows the prompt at the resume turn', () => {
    // 2.1.3-beta.38: after a crash the live tabs are restored the same way
    // (resumeLive), and the prompt offers the rest.
    // 2.1.3-beta.42 (WAIT42 PR 6): what asks nothing keeps the turn that STANDS (turnGate), so it starts under the splash; the prompt
    // is the turn that is DRAWN (bootGate, none while the splash is up), so nothing is asked behind it.
    // 2.1.3-beta.42 (#825): that restore is the restoring turn (RestoreAfterUpdate is gone): an effect starts it once when that turn stands, the
    // prompt's Resume answer makes the same turn, and the prompt itself stays at the resume turn, ahead of the release notes.
    const at = APP.indexOf("{turnGate === 'resume' && pendingRestore && (")
    expect(at, 'the resume gate').toBeGreaterThan(-1)
    const gate = APP.slice(at, APP.indexOf('<ResumeWindow', at))
    expect(gate.replace(/\s+/g, ' ')).toContain("{turnGate === 'resume' && pendingRestore && ( bootGate === 'resume' && ")
    expect(APP).not.toContain('RestoreAfterUpdate')
    // 2.1.3-beta.45: behind the pages after an update too, so nothing on them holds a session back.
    const effectAt = APP.indexOf("if ((turnGate !== 'restoring' && turnGate !== 'update') || restoreStartedRef.current || !pendingRestore) return")
    expect(effectAt, 'the effect that starts the restore').toBeGreaterThan(-1)
    const effect = APP.slice(effectAt, APP.indexOf('}, [turnGate', effectAt))
    expect(effect).toContain("if (restoreAtOnce) {")
    expect(effect).toContain("void resumeSaved(pendingRestore, true, 'update')")
    expect(effect).toContain('void resumeLive(pendingRestore, liveAtOnce)')
    expect(effect.match(/restoreStartedRef\.current = true/g)?.length, 'once').toBe(2)
    // Under the turn the chain reads: the unasked restore, or a run under way.
    expect(APP).toContain('restoring: unaskedRestore || restoreRunOn,')
    // Set only by the startup load, from restoreOfferAtStart.
    expect(APP.match(/setRestoreAtOnce\([^\n]*/g)).toEqual(['setRestoreAtOnce(atOnce)'])
    expect(APP).toContain('const [restoreAtOnce, setRestoreAtOnce] = useState(false)')
  })

  it('while the resume prompt is up, every write of the session file keeps its offer: App keeps it in step with pendingRestore (P3.5 fix round 1, item D)', () => {
    const at = APP.indexOf('setUnansweredRestore(pendingRestore)')
    expect(at, 'the effect that keeps the offer in step').toBeGreaterThan(-1)
    const effect = APP.slice(APP.lastIndexOf('useEffect(', at), APP.indexOf(']', at) + 1)
    expect(effect).toMatch(/useEffect\(\(\) => \{\s*setUnansweredRestore\(pendingRestore\)\s*\}, \[pendingRestore\]/)
  })

  it('the resume gate is boot-only: raised by the saved set whatever its providers, set only by the startup load, never brought back once answered', async () => {
    // Walk fix W1/W2. (a) The gate reads the saved set alone, never the launch
    // settings: a set whose every session's provider is off raises it at boot,
    // so nothing is left pending to surface mid-session when that provider is
    // turned on; once answered (null) nothing raises it.
    const m = /\n {4}resumePending: ([^\n]+),\n/.exec(APP)
    expect(m, 'the resumePending entry').not.toBeNull()
    const codexOnly = { sessions: [{ id: 'x', provider: 'codex' }], activeSessionId: 'x', savedAt: 1 }
    expect(run<boolean>(m![1], { pendingRestore: codexOnly, unaskedRestore: false })).toBe(true)
    expect(run<boolean>(m![1], { pendingRestore: null, unaskedRestore: false })).toBe(false)
    // 2.1.3-beta.42 (#825): a restore that asks nothing is the restoring turn's, not the prompt's.
    expect(run<boolean>(m![1], { pendingRestore: codexOnly, unaskedRestore: true })).toBe(false)
    // (b) The one thing that sets a saved set is the startup load, which runs
    // once (hasRestoredRef); everything else clears it or narrows it.
    const setters = APP.match(/setPendingRestore\((?!null\))[^\n]*/g) ?? []
    // 2.1.3-beta.38: and the live restore after a crash, which narrows the
    // offer to the tabs it did not restore (resumeLive).
    expect(setters).toEqual(['setPendingRestore(offer)', 'setPendingRestore(parts.rest)'])
    const init = block(APP, APP.indexOf('async function postConfigInit()')).text
    expect(init).toContain('const { offer, atOnce, live, stopped } = await restorePlanAtStart(savedState, __APP_VERSION__, updateNow !== null && !updateNow.again)')
    // Fix round 1: the tabs the load found stopped, for the notice after Resume.
    expect(init).toContain('crashStoppedRef.current = stopped')
    expect(init).toContain('setPendingRestore(offer)')
    expect(APP).toContain('if (!configLoaded || hasRestoredRef.current) return\n    hasRestoredRef.current = true\n\n    async function postConfigInit()')
  })
})

// Install now in Settings stayed on Installing... after the
// update dialog was cancelled or an install failed. App now tells Settings
// whether an update is under way, and lets go of the Updating state when an
// update fails, so a later plain close no longer reads Updating...
describe('App tells Settings when an update is under way, and lets go of it when the update fails', () => {
  const quiet = { log: () => {}, error: () => {} }

  it('updateBusy is true while the update dialog shows or an update runs, and reaches the Settings field', () => {
    const m = /\n {2}const updateBusy = ([^\n]+)\n/.exec(APP)
    expect(m, 'the updateBusy value').not.toBeNull()
    const busy = (closeDialog: string | null, isClosing: boolean, isUpdating: boolean) =>
      run<boolean>(m![1], { closeDialog, isClosing, isUpdating })
    expect(busy('update', false, false), 'the update dialog is showing').toBe(true)
    expect(busy(null, true, true), 'an update is running').toBe(true)
    expect(busy(null, false, false), 'nothing under way').toBe(false)
    expect(busy('close', false, false), 'the plain close dialog').toBe(false)
    expect(busy(null, true, false), 'a plain close running').toBe(false)
    expect(/<PageBody\b[^>]*updateBusy=\{v === 'settings' && updateBusy\}/.test(APP), 'App hands updateBusy to the Settings page body').toBe(true)
    expect(/<SettingsPage [^\n]*updateBusy=\{updateBusy\}/.test(readSrc('src/renderer/components/PageHost.tsx')), 'the page body hands updateBusy to SettingsPage').toBe(true)
    const SETTINGS = readSrc('src/renderer/components/SettingsPage.tsx')
    expect(
      SETTINGS.includes('<CheckForUpdatesField onUpdateRequested={onUpdateRequested} updateBusy={updateBusy} />'),
      'SettingsPage hands updateBusy to Check for Updates',
    ).toBe(true)
  })

  it('an update that fails after Save on the update dialog lets go of the Closing and Updating states', async () => {
    const setIsClosing = vi.fn()
    const setIsUpdating = vi.fn()
    const api = {
      session: { save: vi.fn(async () => true) },
      update: { installAndRestart: vi.fn(async () => { throw new Error('Installer not found.') }) },
      window: { allowClose: vi.fn() },
    }
    const persistSessionState = vi.fn(async () => {})
    const save = run<() => Promise<void>>(namedArrow(APP, 'handleSaveAndClose'), {
      console: quiet, closeDialog: 'update', setCloseDialog: vi.fn(), setCloseSaves: vi.fn(), setIsClosing, setIsUpdating,
      flushPendingConfigSaves: vi.fn(async () => {}),
      buildSessionStateWithResumeTargets: vi.fn(async () => ({ sessions: [] })), buildSessionState: vi.fn(() => ({ sessions: [] })),
      cancelSessionAutosave: vi.fn(), markSavedForUpdate: (s: object) => s, persistSessionState, __APP_VERSION__: '2.1.3-beta.27',
      pendingRestore: null,
      window: { electronAPI: api },
    })
    await save()
    expect(api.update.installAndRestart).toHaveBeenCalledTimes(1)
    // The app stays, so the set is written again without
    // the update's mark (a later start asks as before).
    expect(persistSessionState).toHaveBeenCalledTimes(1)
    expect(api.window.allowClose, 'the app stays after a failed update').not.toHaveBeenCalled()
    expect(setIsClosing).toHaveBeenLastCalledWith(false)
    expect(setIsUpdating).toHaveBeenCalledWith(true)
    expect(setIsUpdating).toHaveBeenLastCalledWith(false)
  })

  it('an update that fails after Close sessions on the update dialog lets go of the Closing and Updating states', async () => {
    const setIsClosing = vi.fn()
    const setIsUpdating = vi.fn()
    const handler = run<() => Promise<void>>(namedArrow(APP, 'handleCloseWithoutSaving'), {
      console: quiet, closeDialog: 'update', setCloseDialog: vi.fn(), setCloseSaves: vi.fn(), setIsClosing, setIsUpdating,
      discardAndClose: vi.fn(async () => false), flushPendingConfigSaves: vi.fn(async () => {}), cancelSessionAutosave: vi.fn(),
      window: { electronAPI: { session: {}, update: {}, window: {} } },
    })
    await handler()
    expect(setIsClosing).toHaveBeenLastCalledWith(false)
    expect(setIsUpdating).toHaveBeenCalledWith(true)
    expect(setIsUpdating).toHaveBeenLastCalledWith(false)
  })
})

describe('the Allow Multi Spawn grandfathering counts the restore-time tally, never live launches (walk fix N5)', () => {
  // The migration effect as App wires it, cut out and run. Its globals cover
  // both the fixed wiring and the earlier live-count one, so a revert runs
  // (and fails on what it decides) rather than failing to run.
  const marker = 'const ids = configsToEnableMultiSpawn('
  const at = APP.lastIndexOf('useEffect(', APP.indexOf(marker))
  const effect = block(APP, at + 'useEffect('.length).text
  const cfg = { id: 'cfg-a', sessionType: 'local' }
  const decide = (restoreTally: unknown, live: Array<{ id: string; configId: string; neverStarted?: boolean }>, restoredIds: string[]) => {
    const updateConfig = vi.fn()
    run<() => void>(effect, {
      configLoaded: true, restoreTally, configs: [cfg], sessions: live, restoredIds, detachedRemoteEntries: [],
      configsToEnableMultiSpawn,
      copiesAsRestored: (s: Array<{ id: string; neverStarted?: boolean }>, ids: string[]) => s.map((x) => (x.neverStarted && ids.includes(x.id) ? { ...x, neverStarted: undefined } : x)),
      useConfigStore: { getState: () => ({ updateConfig }) },
    })()
    return updateConfig.mock.calls.map((c) => c[0])
  }
  const X = { id: 'x', configId: 'cfg-a' }
  const Y = { id: 'y', configId: 'cfg-a' }

  it("one restored copy that is Not started, then a fresh launch once its provider is on: NOT grandfathered (the reviewer's X+Y)", () => {
    expect(decide({ sessions: [X], detached: [] }, [{ ...X, neverStarted: true }, Y], ['x'])).toEqual([])
  })

  it('a legacy config restored with two copies while its provider is off: grandfathered', () => {
    const X2 = { id: 'x2', configId: 'cfg-a' }
    expect(decide({ sessions: [X, X2], detached: [] }, [{ ...X, neverStarted: true }, { ...X2, neverStarted: true }], ['x', 'x2'])).toEqual(['cfg-a'])
  })

  it('restored with two launchable copies: grandfathered, as before', () => {
    const X2 = { id: 'x2', configId: 'cfg-a' }
    expect(decide({ sessions: [X, X2], detached: [] }, [X, X2], ['x', 'x2'])).toEqual(['cfg-a'])
  })

  it('before the restore is decided (no tally yet), nothing is decided', () => {
    expect(decide(null, [X, Y], [])).toEqual([])
  })
})

describe('main/index.ts wires window-all-closed', () => {
  it('delegates to onAllWindowsClosed with the platform, app.quit, and a sweep of killAllPty and a setup token\'s terminal', async () => {
    const marker = "app.on('window-all-closed', "
    const start = INDEX.indexOf(marker)
    expect(start, marker).toBeGreaterThan(-1)
    expect(INDEX.indexOf(marker, start + 1)).toBe(-1)
    const cb = block(INDEX, start + marker.length).text
    const onAllWindowsClosed = vi.fn()
    const killAllPty = vi.fn()
    // A setup token's hidden terminal is main's own, outside pty-manager (2.1.3-beta.44).
    const stopSetupToken = vi.fn()
    const quit = vi.fn()
    const fn = run<() => void>(cb, { onAllWindowsClosed, killAllPty, appSetupTokens: () => ({ stop: stopSetupToken }), process: { platform: 'darwin' }, app: { quit } })
    fn()
    expect(onAllWindowsClosed).toHaveBeenCalledTimes(1)
    const deps = onAllWindowsClosed.mock.calls[0][0] as { platform: string; quit: () => void; endStragglerPtys: () => void }
    expect(deps.platform).toBe('darwin')
    expect(killAllPty).not.toHaveBeenCalled()
    deps.endStragglerPtys()
    expect(killAllPty).toHaveBeenCalledTimes(1)
    expect(stopSetupToken).toHaveBeenCalledTimes(1)
    deps.quit(); expect(quit).toHaveBeenCalledTimes(1)
    await flush()
  })
})
