// @vitest-environment jsdom
//
// WAIT42 PR 4 (#823): the case that started it, as one piece. A Transcripts process that takes every message and answers none
// (beta.41: the list sat on "Loading" for good, and nothing in the app said why).
//
// The real supervisor runs on a fake clock with a fake process; its own push of the service state is what the title bar's store
// keeps; the real Logs page reads its list through the supervisor's own question layer and reads its state from that store. Nothing
// here waits for real time. What is asserted: the process is named silent within a minute; the page, the Services reading and the
// Settings Size line all say so, from the one state (the second test renders the Size line, LogsSettings, beside the Services
// reading); Restart (the Services row's own) brings the list back, and the page reads again by itself.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const hook = vi.hoisted(() => ({
  page: [{ runId: 7, idx: 0, ts: 1, role: 'assistant', kind: 'message', content: 'hi', toolName: null, toolMeta: null }],
}))
vi.mock('../../../src/renderer/hooks/useWindowedTurns', () => ({
  useWindowedTurns: () => ({
    messages: hook.page, pageCount: 1, follow: true, loading: false, loadingOlder: false, error: null,
    setFollow: vi.fn(), loadOlder: vi.fn().mockResolvedValue(undefined), jumpTo: vi.fn().mockResolvedValue(undefined), prependToken: 0, jumpTarget: null,
  }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', async (importOriginal) => {
  // the module's own exports (Settings' Size line imports its defaults), with a store of its own
  const actual = await importOriginal<Record<string, unknown>>()
  const react = await import('react')
  const settings = { loggingEnabled: true, accountAliases: {}, sentinelEnabled: true, theme: 'dark' }
  const state = { settings, updateSettings: vi.fn() }
  const subscribe = () => () => {}
  return { ...actual, useSettingsStore: Object.assign((sel: any) => react.useSyncExternalStore(subscribe, () => sel(state)), { getState: () => state }) }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))

import GlobalLogsView from '../../../src/renderer/components/GlobalLogsView'
import { LogsSettings } from '../../../src/renderer/components/settings/LogsSettings'
import { LogSupervisor } from '../../../src/main/logging/log-supervisor'
import { createServicesPublisher, SERVICES_FLIP_HOLD_MS } from '../../../src/main/services/service-registry'
import { FakeTranscriptsWorkerTransport } from '../../../src/main/logging/log-worker-transport'
import type { FromTranscriptsWorker } from '../../../src/main/logging/log-worker-transport'
import type { ForkedTranscriptsWorker } from '../../../src/main/logging/fork-transcripts-worker'
import { IPC } from '../../../src/shared/ipc-channels'
import type { DiagnosticsSnapshot } from '../../../src/shared/service-health'
import { useTitleStatusStore } from '../../../src/renderer/stores/titleStatusStore'
import { serviceState, serviceReason } from '../../../src/renderer/components/services/servicesModel'
import { worstService } from '../../../src/renderer/lib/services-reading'

const TODAY_TS = Date.now() - 60_000
const dayKey = (ts: number): string => {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const row = {
  conversationId: 2, title: 'Finished today', provider: 'a-provider', projectCwd: '/work/alpha', machineId: null, accountEmail: null,
  sessionId: 's2', nPrompt: 4, nReply: 6, nTool: 9, firstTs: TODAY_TS - 3_600_000, lastTs: TODAY_TS, live: false,
}

interface Kid { t: FakeTranscriptsWorkerTransport }
type Sent = { type: string; id?: number; kind?: string }

describe('Transcripts that answers nothing: named, said everywhere, and brought back by Restart (WAIT42 PR 4)', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  let sup: LogSupervisor
  const kids: Kid[] = []
  let answering = false
  const onScreen = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  const snap = (): DiagnosticsSnapshot => useTitleStatusStore.getState().snap!
  const logging = () => snap().services.find((s) => s.id === 'logging')!
  const advance = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms) }) }
  /** What the process answers: nothing, until `answering` is set; then each question of the page, from its own id. */
  const serve = (kid: Kid) => {
    for (const m of kid.t.workerMessages as unknown as Sent[]) {
      if (m.type === 'query' && m.id !== undefined && !(kid as Kid & { done?: Set<number> }).done?.has(m.id)) {
        const k = kid as Kid & { done?: Set<number> }
        ;(k.done ??= new Set()).add(m.id)
        kid.t.emitToMain({ type: 'query-result', id: m.id, rows: [] } as FromTranscriptsWorker)
      }
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    kids.length = 0
    answering = false
    useTitleStatusStore.setState({ snap: null })
    // As main: the supervisor says its row changed, and the one publisher sends the window what flipped.
    const publisher = createServicesPublisher({ picture: () => sup.getDiagnosticsSnapshot(), send: (snap) => useTitleStatusStore.setState({ snap }) })
    sup = new LogSupervisor({
      forkChild: (): ForkedTranscriptsWorker => {
        const t = new FakeTranscriptsWorkerTransport()
        const kid: Kid = { t }
        kids.push(kid)
        // The process takes every message and answers none, as the one of beta.41 did; the one a Restart starts answers.
        const post = t.post.bind(t)
        t.post = ((m: Sent) => { post(m as never); if (answering && m.type === 'ping') t.emitToMain({ type: 'pong' } as FromTranscriptsWorker) }) as typeof t.post
        return { transport: t, kill: () => {}, onExit: () => {}, pid: () => 4242 }
      },
      dbPath: '/tmp/fake-transcripts.db',
      emit: (channel) => { if (channel === IPC.SERVICE_HEALTH_UPDATE) publisher.changed() },
      now: () => Date.now(),
    })
    sup.start()
    kids[0].t.emitToMain({ type: 'ready' } as FromTranscriptsWorker)
    useTitleStatusStore.setState({ snap: sup.getDiagnosticsSnapshot() })
    let followers = 0
    ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
    ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
    ;(window as any).electronAPI = {
      logs2: {
        // The page's list, through the supervisor's own question layer (the handler of main asks it the same way).
        conversationGroups: async () => {
          await sup.query('conversation-groups', { by: 'recent' })
          return { building: false, groups: [{ key: dayKey(TODAY_TS), name: null, count: 1, live: 0, lastTs: TODAY_TS }] }
        },
        conversations: async () => [row],
        outline: async () => ({ prompts: [], resumes: [] }),
        conversation: async () => null,
        conversationForSession: async () => null,
        search: async () => [],
        onNewMessages: () => () => {},
        setFollow: async (on: boolean) => { followers += on ? 1 : -1; sup.setFollow(followers > 0) },
        readMessages: async () => [],
        // Settings' Size line, through the same question layer.
        storage: async () => { await sup.query('storage', {}); return { bytes: 3_500_000, conversations: 1, ready: true, older: { 365: 0, 90: 0, 30: 0 } } },
      },
      tokenomics: { sessionDetail: async () => null },
      serviceHealth: { restart: async (id: string) => sup.manualRestart(id) },
    }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    sup.shutdown()
    vi.useRealTimers()
  })

  it('is named within a minute, said by the page and by Services from the one state, and Restart brings the list back', async () => {
    await act(async () => { root.render(<GlobalLogsView />) })
    await advance(0)
    // The page is on screen and asked its list: nothing has answered yet.
    expect(onScreen('logs-list-wait')).not.toBeNull()
    expect(logging().state).toBe('listening')

    // The question the page posted holds the count to its own limit (15 s): the process is named when that passes, well inside a minute.
    await advance(14_999)
    expect(logging().state).toBe('listening')
    await advance(1)
    expect(logging().state).toBe('not-answering')

    // The page says so, in the amber line, whole, with Restart: not Loading, and not Could not load.
    const wait = onScreen('logs-list-wait')!
    expect(wait.querySelector('output')!.textContent).toBe('Transcripts not answering')
    expect(wait.getAttribute('data-s')).toBe('stuck')
    expect(wait.querySelector('[data-testid="wait-action"]')!.textContent).toBe('Restart')
    expect(onScreen('logs-page-wait')).toBeNull()
    expect(container.textContent).not.toMatch(/Could not load|Loading/)

    // Services reads the same state: the row says it, with the time of the last word, and the worst reading is Not answering.
    const state = serviceState(logging())
    expect(state.word).toBe('not answering')
    expect(state.tone).toBe('needs')
    expect(serviceReason(logging())).toMatch(/^No answer since \d{1,2}:\d{2}/)
    expect(worstService(snap().services).word).toBe('Not answering')
    expect(logging().silentSince).toBeTypeOf('number')

    // Restart is the Services row's own: the page presses it, the row says restarting, the page says Restarting transcripts.
    const first = kids.length
    await act(async () => { (wait.querySelector('[data-testid="wait-action"]') as HTMLElement).click() })
    expect(kids.length).toBe(first + 1)
    // The flip before it was at this same moment of the test's clock: the publisher sends this one a quarter second on.
    await advance(SERVICES_FLIP_HOLD_MS)
    expect(logging().state).toBe('restarting')
    expect(serviceState(logging()).word).toBe('restarting')
    await advance(400)
    expect(onScreen('logs-list-wait')!.querySelector('output')!.textContent).toBe('Restarting transcripts')
    expect(onScreen('logs-list-wait')!.querySelector('[data-testid="wait-action"]')).toBeNull()

    // The new process comes up and answers: the row listens, the page reads its list again by itself, and the list is back.
    answering = true
    await act(async () => { kids[kids.length - 1].t.emitToMain({ type: 'ready' } as FromTranscriptsWorker) })
    expect(logging().state).toBe('listening')
    await advance(0)
    await act(async () => { serve(kids[kids.length - 1]) })
    await advance(0)
    expect(onScreen('logs-list-wait')).toBeNull()
    expect(container.querySelectorAll('[data-testid="log-group"]').length).toBeGreaterThan(0)
    expect(container.textContent).not.toMatch(/Transcripts not answering|Restarting transcripts|Could not load/)
  })

  it('a page that is not open is told the same: named at the slow pace, and Settings and Services read it with no page asking', async () => {
    await advance(39_999)
    expect(logging().state).toBe('listening')
    await advance(1)
    expect(logging().state).toBe('not-answering')
    expect(serviceReason(logging())).toMatch(/^No answer since/)
    expect(serviceState(logging()).word).toBe('not answering')
    // A page opened after the naming says it at once, with no wait of its own.
    await act(async () => { root.render(<GlobalLogsView />) })
    await advance(0)
    const wait = onScreen('logs-list-wait')!
    expect(wait.querySelector('output')!.textContent).toBe('Transcripts not answering')
    // a known state is drawn whole and still (the part's own stuck line), not as a wait that has only begun
    expect(wait.getAttribute('data-s')).toBe('stuck')
    act(() => { root.unmount() })
    root = createRoot(container)
    // Settings: the Size line says Not answering, with Restart, from the same state; its read failed at once (asked nothing).
    await act(async () => { root.render(<LogsSettings settings={{ loggingEnabled: true, loggingOffProviders: [], loggingSubagents: true, loggingKeepDays: null } as never} inUse={[]} save={() => {}} reveal={0} onRevealed={() => {}} />) })
    await advance(0)
    expect(onScreen('settings-logs-size')!.textContent).toBe('Not answering')
    expect(onScreen('settings-logs-restart')!.textContent).toBe('Restart')
    expect(kids[0].t.workerMessages.some((m) => m.type === 'query')).toBe(false)
    // its Restart is the Services row's own: the row reads restarting, and so does the Size line
    const first = kids.length
    await act(async () => { onScreen('settings-logs-restart')!.click() })
    expect(kids.length).toBe(first + 1)
    await advance(SERVICES_FLIP_HOLD_MS)
    expect(logging().state).toBe('restarting')
    expect(onScreen('settings-logs-size')!.textContent).toBe('Restarting')
    expect(onScreen('settings-logs-restart')).toBeNull()
    // the new process comes up: the Size line reads the size again by itself
    answering = true
    await act(async () => { kids[kids.length - 1].t.emitToMain({ type: 'ready' } as FromTranscriptsWorker) })
    await advance(SERVICES_FLIP_HOLD_MS)
    await act(async () => { serve(kids[kids.length - 1]) })
    await advance(0)
    expect(onScreen('settings-logs-size')!.textContent).not.toMatch(/Not answering|Restarting|Unavailable/)
    expect(onScreen('settings-logs-size')!.textContent).not.toBe('')
  })

  it('a process that answers is never named: the same pages, a pong to each ping, an hour of fake time', async () => {
    answering = true
    await act(async () => { root.render(<GlobalLogsView />) })
    await advance(0)
    await act(async () => { serve(kids[0]) })
    for (let i = 0; i < 120; i++) await advance(30_000)
    expect(logging().state).toBe('listening')
    expect(container.textContent).not.toMatch(/Transcripts not answering|Restarting transcripts/)
  })
})
