// @vitest-environment jsdom
/**
 * useRestartSession hook -- unit tests (P4 Task A)
 *
 * Verifies that restart() and recover() behave identically to the
 * inline functions previously in SessionHeader:
 *   1. restart() on a local non-shell session marks it for the resume picker
 *      and re-adds with status 'idle' and a fresh createdAt.
 *   2. restart(isShowingPartner=true) kills the partner PTY and calls
 *      clearSpawned on the partner ID.
 *   3. restart() is a no-op when session is null.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import type { Session } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// -- mocks ------------------------------------------------------------------

const killSessionPtyMock = vi.fn()
const clearSpawnedMock = vi.fn()
vi.mock('../../../src/renderer/ptyTracker', () => ({
  killSessionPty: (...args: unknown[]) => killSessionPtyMock(...args),
  clearSpawned: (...args: unknown[]) => clearSpawnedMock(...args),
  hasSpawned: vi.fn(() => false),
  markSpawned: vi.fn(),
}))

const markSessionForResumePickerMock = vi.fn()
vi.mock('../../../src/renderer/utils/resumePicker', () => ({
  markSessionForResumePicker: (...args: unknown[]) => markSessionForResumePickerMock(...args),
  shouldUseResumePicker: vi.fn(() => false),
}))

// pty.kill needs to be on window.electronAPI which is set by setup.ts -- but
// setup.ts doesn't include pty. We augment it here per-test-file.
const ptyKillMock = vi.fn()
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  pty: { kill: ptyKillMock },
}

// -- import hook after mocks ------------------------------------------------
const { useRestartSession, restartPartnerNow } = await import('../../../src/renderer/hooks/useRestartSession')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { listenForSpawnEnd } = await import('../../../src/renderer/utils/spawnEndNotice')

// -- helpers ----------------------------------------------------------------

const makeSession = (overrides: Partial<Session> = {}): Session => ({
  id: 'test-sess-1',
  label: 'My Session',
  workingDirectory: 'C:/work',
  model: 'claude-sonnet',
  color: '#89B4FA',
  status: 'idle',
  createdAt: 1_000_000,
  sessionType: 'local',
  provider: 'claude',
  ...overrides,
})

// Tiny wrapper component that calls the hook and exposes actions via callbacks
// stored on the element's dataset so tests can invoke them synchronously.
function HookHarness({
  session,
  isShowingPartner,
  onMount,
}: {
  session: Session | null
  isShowingPartner?: boolean
  onMount: (actions: { restart: () => void; recover: () => void }) => void
}) {
  const actions = useRestartSession(session, isShowingPartner)
  React.useEffect(() => { onMount(actions) }, [actions, onMount])
  return null
}

// -- tests ------------------------------------------------------------------

describe('useRestartSession (P4 Task A)', () => {
  let container: HTMLDivElement
  let root: Root
  let capturedActions: { restart: () => void; recover: () => void } | null = null

  beforeEach(() => {
    // Reset store to a clean state
    useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false })
    killSessionPtyMock.mockReset()
    clearSpawnedMock.mockReset()
    ptyKillMock.mockReset()
    markSessionForResumePickerMock.mockReset()
    capturedActions = null

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })

  function renderHarness(session: Session | null, isShowingPartner = false) {
    act(() => {
      root.render(
        React.createElement(HookHarness, {
          session,
          isShowingPartner,
          onMount: (actions) => { capturedActions = actions },
        }),
      )
    })
  }

  // 1. restart() on a local non-shell session ---------------------------------

  // P3.8 round 4 (L1): the preset the last run launched with is that run's;
  // the remount clears it with the other per-run fields.
  it("restart() clears the last run's launched Codex preset and the version it started", () => {
    const session = makeSession({ sessionType: 'local', shellOnly: false, launchedCodexPreset: 'plan', launchedCliVersion: '0.170.0' } as Partial<Session>)
    useSessionStore.getState().addSession(session)
    renderHarness(session)
    act(() => { capturedActions!.restart() })
    const stored = useSessionStore.getState().sessions.find((s) => s.id === session.id)
    expect(stored!.launchedCodexPreset).toBeUndefined()
    expect(stored!.launchedCliVersion).toBeUndefined()
  })

  // CXF38 (2.1.3-beta.38): the last run's footer reading and reported level
  // were that run's; the Model pill and the card read them.
  it("restart() drops the last run's Codex footer reading and reported level", () => {
    const session = makeSession({ sessionType: 'local', shellOnly: false, provider: 'codex', reasoningEffort: 'xhigh', codexFooter: { model: 'GPT-6.3-Astra', level: 'xhigh', planMode: true } } as Partial<Session>)
    useSessionStore.getState().addSession(session)
    renderHarness(session)
    act(() => { capturedActions!.restart() })
    const stored = useSessionStore.getState().sessions.find((s) => s.id === session.id)
    expect(stored!.codexFooter).toBeUndefined()
    expect(stored!.reasoningEffort).toBeUndefined()
  })

  it('restart() calls markSessionForResumePicker and re-adds session with status idle', () => {
    const session = makeSession({ sessionType: 'local', shellOnly: false })
    useSessionStore.getState().addSession(session)
    const before = Date.now()

    renderHarness(session)
    act(() => { capturedActions!.restart() })

    // resume picker was marked
    expect(markSessionForResumePickerMock).toHaveBeenCalledWith(session.id)

    // session exists in store with status idle and fresher createdAt
    const stored = useSessionStore.getState().sessions.find((s) => s.id === session.id)
    expect(stored).toBeDefined()
    expect(stored!.status).toBe('idle')
    expect(stored!.createdAt).toBeGreaterThanOrEqual(before)

    // stale telemetry fields cleared
    expect(stored!.contextPercent).toBeUndefined()
    expect(stored!.costUsd).toBeUndefined()
    expect(stored!.needsAttention).toBe(false)
    expect(stored!.modelName).toBeUndefined()
    expect(stored!.linesAdded).toBeUndefined()
    expect(stored!.linesRemoved).toBeUndefined()
    expect(stored!.inputTokens).toBeUndefined()
    expect(stored!.outputTokens).toBeUndefined()
    expect(stored!.totalDurationMs).toBeUndefined()
    expect(stored!.rateLimitCurrent).toBeUndefined()
    expect(stored!.rateLimitCurrentResets).toBeUndefined()
    expect(stored!.rateLimitWeekly).toBeUndefined()
    expect(stored!.rateLimitWeeklyResets).toBeUndefined()
    expect(stored!.rateLimitExtra).toBeUndefined()
    expect(stored!.usageBuckets).toBeUndefined()
  })

  // planning #525: the auto-compact level, and where the status line put it,
  // are the run's own: a restart starts them again, so the new run's first
  // status line works the level out afresh.
  it("restart() clears the last run's auto-compact level and its bounds", () => {
    const session = makeSession({
      sessionType: 'local', shellOnly: false, contextPercent: 64.5, inputTokens: 257_958, contextWindowSize: 1_000_000,
      autoCompactLevel: 400_000, autoCompactBounds: { low: 399_934.88, high: 406_233.07, window: 1_000_000, model: 'claude-fable-5-2' },
    } as Partial<Session>)
    useSessionStore.getState().addSession(session)
    renderHarness(session)
    act(() => { capturedActions!.restart() })
    const stored = useSessionStore.getState().sessions.find((s) => s.id === session.id)
    expect(stored!.autoCompactLevel).toBeUndefined()
    expect(stored!.autoCompactBounds).toBeUndefined()
  })

  // 1b. Regression (Fable usage): a hit per-model limit must not linger across
  //     the remount that a mid-session account switch also routes through.
  it("restart() clears usageBuckets so a prior account's hit limit does not linger", () => {
    const session = makeSession({
      sessionType: 'local',
      shellOnly: false,
      usageBuckets: [
        { key: 'weekly:Fable', label: 'Fable', group: 'weekly', percent: 100, resetsAt: '', severity: 'critical' },
      ],
    })
    useSessionStore.getState().addSession(session)

    renderHarness(session)
    act(() => { capturedActions!.restart() })

    const stored = useSessionStore.getState().sessions.find((s) => s.id === session.id)
    expect(stored).toBeDefined()
    expect(stored!.usageBuckets).toBeUndefined()
  })

  // CXF38 part 2 (2.1.3-beta.38): the account's report mark and its credits
  // are the run's. An account switch goes through this same restart: left
  // behind, the last account's credits would stay on the strip and its mark
  // would stop the new account's waiting meters.
  it("restart() drops the last run's account report mark and credits (an account switch goes through it)", () => {
    const session = makeSession({
      sessionType: 'local',
      shellOnly: false,
      provider: 'codex',
      allowanceReported: true,
      allowanceCredits: { hasCredits: true, unlimited: false, balance: 5 },
    })
    useSessionStore.getState().addSession(session)

    renderHarness(session)
    act(() => { capturedActions!.restart() })

    const stored = useSessionStore.getState().sessions.find((s) => s.id === session.id)
    expect(stored).toBeDefined()
    expect(stored!.allowanceReported).toBeUndefined()
    expect(stored!.allowanceCredits).toBeUndefined()
  })

  it('restart() does NOT call markSessionForResumePicker for shell sessions', () => {
    const session = makeSession({ sessionType: 'local', shellOnly: true })
    useSessionStore.getState().addSession(session)

    renderHarness(session)
    act(() => { capturedActions!.restart() })

    expect(markSessionForResumePickerMock).not.toHaveBeenCalled()
  })

  // 2. restart() with isShowingPartner=true ------------------------------------

  it('restart(isShowingPartner=true) kills only the partner PTY and calls clearSpawned on partner', () => {
    const session = makeSession()
    useSessionStore.getState().addSession(session)

    renderHarness(session, true)
    act(() => { capturedActions!.restart() })

    const partnerId = session.id + '-partner'
    expect(ptyKillMock).toHaveBeenCalledWith(partnerId, 'restart')
    expect(clearSpawnedMock).toHaveBeenCalledWith(partnerId)
    // killSessionPty (which also kills main) must NOT be called
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    // resume picker must NOT be marked for partner-only restart
    expect(markSessionForResumePickerMock).not.toHaveBeenCalled()
  })

  // Command buttons v1 (ADR-040): a session on another machine has two
  // partners, and a restart of one is that one's alone, by its own count: the
  // session's view, its createdAt and the other partner are not touched. This
  // computer's partner has no connection to retry, so no Restart control of the
  // hook reaches it: it starts again when its held terminal is lost
  // (heldTerminalLost, helperUpdate, TerminalView's Reconnect), which call
  // restartPartnerNow with its place.
  describe('restartPartnerNow, by the partner\'s place', () => {
    it('this computer\'s partner: only it is killed, and its own count moves; the session and its machine\'s partner stay', () => {
      const session = makeSession({ partnerGeneration: 3 })
      useSessionStore.getState().addSession(session)
      const before = useSessionStore.getState().getSession(session.id)!.createdAt
      expect(restartPartnerNow(session, undefined, { place: 'here' })).toBe(true)
      expect(ptyKillMock.mock.calls).toEqual([[session.id + '-partner-here', 'restart']])
      expect(clearSpawnedMock.mock.calls).toEqual([[session.id + '-partner-here']])
      expect(killSessionPtyMock).not.toHaveBeenCalled()
      const live = useSessionStore.getState().getSession(session.id)!
      expect(live.herePartnerGeneration).toBe(1)
      expect(live.partnerGeneration).toBe(3)
      expect(live.createdAt).toBe(before)
      restartPartnerNow(session, undefined, { place: 'here' })
      expect(useSessionStore.getState().getSession(session.id)!.herePartnerGeneration).toBe(2)
    })

    it('the session\'s machine\'s partner: only it is killed, and its own count moves; this computer\'s partner and the session\'s view are not mounted again', () => {
      const session = makeSession({ herePartnerGeneration: 2 })
      useSessionStore.getState().addSession(session)
      const before = useSessionStore.getState().getSession(session.id)!
      expect(restartPartnerNow(session)).toBe(true)
      expect(ptyKillMock.mock.calls).toEqual([[session.id + '-partner', 'restart']])
      expect(clearSpawnedMock.mock.calls).toEqual([[session.id + '-partner']])
      const live = useSessionStore.getState().getSession(session.id)!
      expect(live.partnerGeneration).toBe(1)
      expect(live.herePartnerGeneration).toBe(2)
      // The tab's own key (createdAt, which every view of it carries) did not move.
      expect(live.createdAt).toBe(before.createdAt)
      expect(live.sessionGeneration).toBeUndefined()
    })

    it('a tab that is gone is not started again', () => {
      expect(restartPartnerNow(makeSession({ id: 'gone' }), undefined, { place: 'here' })).toBe(false)
    })
  })

  // #86: an SSH partner pane's Retry hands the hook a snapshot of its session
  // taken at the pane's last render, which can be minutes old (the pane does
  // not re-render per statusline tick). Mutation to prove this can fail: the
  // partner branch takes its status from the snapshot (the code before this
  // change).
  it('restart(isShowingPartner=true) works on the session\'s live record, not on a stale snapshot, and mounts only the partner again', () => {
    const snapshot = makeSession({ status: 'idle' })
    useSessionStore.getState().addSession(snapshot)
    useSessionStore.getState().updateSession(snapshot.id, { status: 'working' })

    renderHarness(snapshot, true)
    act(() => { capturedActions!.restart() })

    const stored = useSessionStore.getState().sessions.find((s) => s.id === snapshot.id)!
    expect(stored.status).toBe('working')
    // Only the partner's own view is mounted again: its own count moves, the tab's key does not.
    expect(stored.partnerGeneration).toBe(1)
    expect(stored.createdAt).toBe(snapshot.createdAt)
  })

  // 2b. T8b: persisted resumeUuid/resumeCwd survive the forceRemount merge -----

  it('restart() preserves a persisted resumeUuid/resumeCwd through the remount merge', () => {
    const session = makeSession({
      sessionType: 'local',
      shellOnly: false,
      resumeUuid: 'persisted-uuid',
      resumeCwd: 'F:/wt',
    })
    useSessionStore.getState().addSession(session)

    renderHarness(session)
    act(() => { capturedActions!.restart() })

    const stored = useSessionStore.getState().sessions.find((s) => s.id === session.id)
    expect(stored).toBeDefined()
    // The fields round-trip through removeSession + addSession (...session merge).
    expect(stored!.resumeUuid).toBe('persisted-uuid')
    expect(stored!.resumeCwd).toBe('F:/wt')
  })

  // P3.16a round 2 (Q5): every kill a Restart or a Recover makes says it is a
  // Restart's, so main does not log the session's end on the Services page.
  it('restart() and recover() kill as a Restart: the main view\'s kill and the partner\'s say so', () => {
    const session = makeSession()
    useSessionStore.getState().addSession(session)
    renderHarness(session)
    act(() => { capturedActions!.restart() })
    expect(killSessionPtyMock).toHaveBeenCalledWith(session.id, { restart: true })
    act(() => { capturedActions!.recover() })
    // Both partners (Command buttons v1: a session on another machine has a
    // second, on this computer), each as a Restart's.
    expect(ptyKillMock.mock.calls).toEqual([[session.id, 'restart'], [session.id + '-partner', 'restart'], [session.id + '-partner-here', 'restart']])
  })

  // 2c. Walk fix W4: a Restart of a tab whose launch started nothing is a launch
  //     of its config, so it passes the Multi Spawn one-at-a-time rule. -------

  describe('a Restart of a Not started tab passes the Multi Spawn rule', () => {
    const cfg = (over: Record<string, unknown> = {}): any => ({ id: 'cfg-1', label: 'Web App', workingDirectory: 'C:/w', color: '', sessionType: 'local', provider: 'claude', ...over })
    const notStarted = makeSession({ id: 'old', configId: 'cfg-1', neverStarted: true, ptyExited: true })
    const running = makeSession({ id: 'new', configId: 'cfg-1' })
    const listen = (id: string) => {
      const heard: Array<string | null> = []
      return { heard, stop: listenForSpawnEnd(id, (l) => { heard.push(l) }) }
    }
    afterEach(() => { useConfigStore.setState({ configs: [] }) })

    it('its config now running elsewhere and not Multi Spawn: nothing is killed or remounted, the tab stays Not started and says why', () => {
      useConfigStore.setState({ configs: [cfg()] })
      useSessionStore.getState().addSession(notStarted)
      useSessionStore.getState().addSession(running)
      const view = listen('old')
      renderHarness(notStarted)
      act(() => { capturedActions!.restart() })
      act(() => { capturedActions!.recover() })
      view.stop()
      expect(killSessionPtyMock).not.toHaveBeenCalled()
      expect(ptyKillMock).not.toHaveBeenCalled()
      const stored = useSessionStore.getState().sessions.find((s) => s.id === 'old')!
      expect(stored.neverStarted).toBe(true)
      expect(stored.createdAt).toBe(1_000_000)
      const line = "\r\n\x1b[90mNot started: Web App is already running. It isn't a Multi Spawn config, so it runs one at a time.\x1b[0m"
      expect(view.heard).toEqual([line, line])
    })

    it('walk fix X3: restarting its PARTNER terminal goes ahead; the main tab keeps its Not started flag and is not mounted again', () => {
      useConfigStore.setState({ configs: [cfg()] })
      useSessionStore.getState().addSession(notStarted)
      useSessionStore.getState().addSession(running)
      const view = listen('old')
      renderHarness(notStarted, true)
      act(() => { capturedActions!.restart() })
      view.stop()
      // The partner restarts: its PTY is killed and its own view is mounted again.
      expect(ptyKillMock).toHaveBeenCalledWith('old-partner', 'restart')
      expect(clearSpawnedMock).toHaveBeenCalledWith('old-partner')
      const after = useSessionStore.getState().sessions.find((s) => s.id === 'old')!
      expect(after.partnerGeneration).toBe(1)
      // The main tab is neither killed, nor started, nor mounted again here, and
      // stays Not started: the partner is never a second copy of its config.
      expect(killSessionPtyMock).not.toHaveBeenCalled()
      expect(after.neverStarted).toBe(true)
      expect(view.heard).toEqual([])
    })

    it('a Multi Spawn config, or nothing of it running: the Restart goes ahead, and the tab stays Not started until its new view has started it (P3.16a, U7)', () => {
      for (const [configs, others] of [[[cfg({ allowMultiSpawn: true })], [running]], [[cfg()], []]] as const) {
        useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false })
        killSessionPtyMock.mockReset()
        useConfigStore.setState({ configs: [...configs] })
        useSessionStore.getState().addSession(notStarted)
        for (const s of others) useSessionStore.getState().addSession(s)
        renderHarness(notStarted)
        act(() => { capturedActions!.restart() })
        expect(killSessionPtyMock).toHaveBeenCalledWith('old', { restart: true })
        // The flag is the new view's to clear, when its spawn has started a PTY
        // (TerminalView markLive): a Restart that only remounts has started nothing.
        expect(useSessionStore.getState().sessions.find((s) => s.id === 'old')!.neverStarted).toBe(true)
      }
    })

    // P3.16a (U7): a Restart pressed while the partner view is shown restarts the
    // MAIN tab (every Restart control passes isShowingPartner false), whose view is
    // hidden behind the partner and starts only when it is shown. Until it has
    // started, the sidebar does not count it as running.
    it('P3.16a (U7): a Restart of a Not started tab does not make the sidebar count it as running before it has started', async () => {
      const { runningConfigCounts } = await import('../../../src/renderer/components/sidebar/savedConfigsView')
      useConfigStore.setState({ configs: [cfg()] })
      useSessionStore.getState().addSession(notStarted)
      expect(runningConfigCounts(useSessionStore.getState().sessions).get('cfg-1')).toBeUndefined()
      renderHarness(notStarted)
      act(() => { capturedActions!.restart() })
      const after = useSessionStore.getState().sessions.find((s) => s.id === 'old')!
      expect(after.createdAt).toBeGreaterThan(1_000_000) // the views were remounted
      expect(after.neverStarted).toBe(true)
      expect(runningConfigCounts(useSessionStore.getState().sessions).get('cfg-1')).toBeUndefined()
      // The tab that started is counted, as before.
      useSessionStore.getState().updateSession('old', { neverStarted: undefined })
      expect(runningConfigCounts(useSessionStore.getState().sessions).get('cfg-1')).toBe(1)
    })

    it('a tab that started is its config\'s running copy: its Restart only replaces it, as before', () => {
      useConfigStore.setState({ configs: [cfg()] })
      useSessionStore.getState().addSession(running)
      renderHarness(running)
      act(() => { capturedActions!.restart() })
      expect(killSessionPtyMock).toHaveBeenCalledWith('new', { restart: true })
      // It stays counted as its config's running copy through the Restart.
      expect(useSessionStore.getState().sessions.find((s) => s.id === 'new')!.neverStarted).toBeUndefined()
    })
  })

  // 3. no-op when session is null ---------------------------------------------

  it('restart() is a no-op (no throws, no side-effects) when session is null', () => {
    renderHarness(null)
    expect(() => {
      act(() => { capturedActions!.restart() })
    }).not.toThrow()

    expect(ptyKillMock).not.toHaveBeenCalled()
    expect(killSessionPtyMock).not.toHaveBeenCalled()
    expect(clearSpawnedMock).not.toHaveBeenCalled()
    expect(markSessionForResumePickerMock).not.toHaveBeenCalled()
  })
})
