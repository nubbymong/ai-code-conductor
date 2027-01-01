// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1, trigger T5): the Sentinel part slides out of the
 * fold for NEWS only, and opening Sentinel is what marks it seen.
 *  - A new counted finding of the worst kind (breaking, `high`) whose id Sentinel has not been opened on slides the part out;
 *    a warning or an info finding does not (it stays in the fly-out and in the dot, as amber does).
 *  - A check that could not run (its record says `failed`, and it is not running) slides it out, once per check
 *    (`<assistant>|failed|<checkedAt>`); a record that is running, or that was never checked and did not fail, does not.
 *  - Opening Sentinel (setPanelOpen(true), or openAt from an assistant's mark) writes every key that counts to
 *    appMeta.sentinelSeen (at most 200, the newest kept) and the part goes back; the dot stays as red as the finding is.
 *    A finding that comes later slides it out again.
 *  - Sentinel switched off: never; an assistant that is not in use: never.
 *
 * Mutants this must catch: the part marked seen by a push instead of by opening; the dot cleared with the part; a warning
 * that slides it out; a seen key that is not kept (the part slides out again at the next start); no bound on the list; a
 * failed check that slides out on every push; Sentinel marked seen before the app's meta is loaded (it would overwrite it).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import { emptyHarnessRecord, SENTINEL_LEGACY_PROVIDER, SENTINEL_PROVIDERS, type SentinelHarnessRecord, type SentinelStateSnapshot } from '../../../src/shared/sentinel-types'
import type { MachineStatus } from '../../../src/shared/machines'
import {
  failedKey, nextSentinelSeen, sentinelCountingKeys, sentinelNewsKeys, sentinelSeenOf, SENTINEL_SEEN_MAX,
} from '../../../src/renderer/lib/sentinel-news'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const saved = vi.hoisted(() => ({ calls: [] as Array<[string, any]> }))
vi.mock('../../../src/renderer/utils/config-saver', () => ({
  saveConfigNow: vi.fn((key: string, value: unknown) => { saved.calls.push([key, value]); return Promise.resolve() }),
}))
vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))
vi.mock('../../../src/renderer/components/sentinel/SentinelPanel', () => ({ default: () => createElement('div', { 'data-testid': 'sentinel-panel' }) }))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')

const H = SENTINEL_LEGACY_PROVIDER
/** The other assistant, named from the providers the app knows (this file names none itself). */
const O = SENTINEL_PROVIDERS.find((p) => p !== H)!
const NOW = 1_765_200_000_000
const record = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => ({ ...emptyHarnessRecord(), installed: '2.1.300', tested: '2.1.300', versionState: 'in range', checkedAt: NOW, ...over })
const snapOf = (findings: unknown[] = [], over: Partial<SentinelStateSnapshot> = {}): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: NOW, lastAnalysisError: null, findings: findings as never, harnesses: { [H]: record() }, ...over,
})
const f = (over: object) => ({ id: 'x', kind: 'compat', severity: 'warn', title: 't', evidence: 'e', status: 'open', createdAt: 1, ...over })
const breaking = (id = 'f1') => f({ id, severity: 'high' })

describe('what is news, and what opening Sentinel marks', () => {
  const inUse = [H]

  it('a new counted breaking finding is news; a warning, an info finding and a muted one are not', () => {
    expect(sentinelNewsKeys(snapOf([breaking('f1')]), inUse, new Set())).toEqual(['f1'])
    expect(sentinelNewsKeys(snapOf([f({ id: 'w' })]), inUse, new Set())).toEqual([])
    expect(sentinelNewsKeys(snapOf([f({ id: 'i', kind: 'info', severity: 'info' })]), inUse, new Set())).toEqual([])
    expect(sentinelNewsKeys(snapOf([f({ id: 'm', severity: 'high', status: 'muted' })]), inUse, new Set())).toEqual([])
  })

  it('a mild finding of the analysis (a deprecation that still works) is not news (#845)', () => {
    expect(sentinelNewsKeys(snapOf([f({ id: 'cc:2.1.300:0123456789ab', severity: 'info', surface: 1 })]), inUse, new Set())).toEqual([])
  })

  it('a finding whose id has been seen is not news, and a later one is', () => {
    const snap = snapOf([breaking('f1'), breaking('f2')])
    expect(sentinelNewsKeys(snap, inUse, new Set(['f1']))).toEqual(['f2'])
    expect(sentinelNewsKeys(snap, inUse, new Set(['f1', 'f2']))).toEqual([])
  })

  it('a check that could not run is news, once per check', () => {
    const snap = snapOf([], { harnesses: { [H]: record({ failed: 'unreachable', checkedAt: 7 }) } })
    expect(sentinelNewsKeys(snap, inUse, new Set())).toEqual([failedKey(H, 7)])
    expect(failedKey(H, 7)).toBe(`${H}|failed|7`)
    expect(sentinelNewsKeys(snap, inUse, new Set([failedKey(H, 7)]))).toEqual([])
    // The next check that fails is another one.
    const next = snapOf([], { harnesses: { [H]: record({ failed: 'unreachable', checkedAt: 9 }) } })
    expect(sentinelNewsKeys(next, inUse, new Set([failedKey(H, 7)]))).toEqual([failedKey(H, 9)])
  })

  it('a check that is running, or that never ran and did not fail, is not news', () => {
    expect(sentinelNewsKeys(snapOf([], { harnesses: { [H]: record({ failed: 'unreachable', running: true }) } }), inUse, new Set())).toEqual([])
    expect(sentinelNewsKeys(snapOf([], { harnesses: { [H]: record({ failed: null, checkedAt: null }) } }), inUse, new Set())).toEqual([])
    expect(sentinelNewsKeys(snapOf([], { harnesses: {} }), inUse, new Set())).toEqual([])
  })

  it('an assistant that is not in use is never news', () => {
    expect(sentinelNewsKeys(snapOf([breaking('f1')]), [], new Set())).toEqual([])
  })

  it('what opening marks: every key that counts, findings of every kind and failed checks', () => {
    const snap = snapOf([breaking('f1'), f({ id: 'w' }), f({ id: 'm', status: 'muted' })], { harnesses: { [H]: record({ failed: 'notes', checkedAt: 3 }) } })
    expect(sentinelCountingKeys(snap, [H]).sort()).toEqual(['f1', failedKey(H, 3), 'w'].sort())
    // Only the assistants given: a finding of another is not shown, so it is not marked.
    expect(sentinelCountingKeys(snapOf([breaking('f1'), f({ id: 'fc', severity: 'high', provider: O })]), [H])).toEqual(['f1'])
    expect(sentinelCountingKeys(null, [H])).toEqual([])
  })

  it('keeps the newest 200, adds only what is new, and says nothing to write when nothing is', () => {
    expect(nextSentinelSeen(['a'], ['a'])).toBeNull()
    expect(nextSentinelSeen(['a'], ['a', 'b'])).toEqual(['a', 'b'])
    const old = Array.from({ length: SENTINEL_SEEN_MAX }, (_, i) => `k${i}`)
    const next = nextSentinelSeen(old, ['new1', 'new2'])!
    expect(next).toHaveLength(SENTINEL_SEEN_MAX)
    expect(next.slice(-2)).toEqual(['new1', 'new2'])
    expect(next[0]).toBe('k2')
  })

  it('reads a saved list as text only, each once, within the bound', () => {
    expect(sentinelSeenOf(undefined)).toEqual([])
    expect(sentinelSeenOf(['a', 'a', 3, '', null, 'b'])).toEqual(['a', 'b'])
    expect(sentinelSeenOf(Array.from({ length: 250 }, (_, i) => `k${i}`))).toHaveLength(SENTINEL_SEEN_MAX)
  })
})

describe('opening Sentinel writes what was seen', () => {
  beforeEach(() => {
    saved.calls.length = 0
    useAppMetaStore.setState({ meta: { lastSeenVersion: '2.1.3-beta.39' }, isLoaded: true })
    useSentinelStore.setState({ snap: snapOf([breaking('f1')]), panelOpen: false, focus: null })
  })
  afterEach(() => { useSentinelStore.setState({ snap: null, panelOpen: false, focus: null }); useAppMetaStore.setState({ meta: {}, isLoaded: false }) })

  it('setPanelOpen(true) writes the keys that count to appMeta.sentinelSeen, and saves them', () => {
    useSentinelStore.getState().setPanelOpen(true)
    expect(useAppMetaStore.getState().meta.sentinelSeen).toEqual(['f1'])
    expect(saved.calls.filter(([k, v]) => k === 'appMeta' && v.sentinelSeen?.includes('f1'))).toHaveLength(1)
    // The rest of the meta is kept.
    expect(useAppMetaStore.getState().meta.lastSeenVersion).toBe('2.1.3-beta.39')
  })

  it('marks only what an assistant in use shows: a finding of an assistant that is off stays news', () => {
    const other = f({ id: 'fc', severity: 'high', provider: O })
    useSentinelStore.setState({ snap: snapOf([breaking('f1'), other], { harnesses: { [H]: record(), [O]: record() } }), inUse: [H] })
    useSentinelStore.getState().setPanelOpen(true)
    expect(useAppMetaStore.getState().meta.sentinelSeen).toEqual(['f1'])
    expect(sentinelNewsKeys(useSentinelStore.getState().snap, [H, O], new Set(useAppMetaStore.getState().meta.sentinelSeen))).toEqual(['fc'])
    // Not said yet: every assistant, as before the title bar's feed has told it.
    useAppMetaStore.setState({ meta: { lastSeenVersion: '2.1.3-beta.39' }, isLoaded: true })
    useSentinelStore.setState({ inUse: null })
    useSentinelStore.getState().openAt(H)
    expect(useAppMetaStore.getState().meta.sentinelSeen).toEqual(['f1', 'fc'])
  })

  it('openAt, from an assistant\'s mark, writes them too', () => {
    useSentinelStore.getState().openAt(H)
    expect(useAppMetaStore.getState().meta.sentinelSeen).toEqual(['f1'])
  })

  it('closing writes nothing, and a push writes nothing: only opening marks it seen', () => {
    useSentinelStore.getState().applyUpdate(snapOf([breaking('f1'), breaking('f2')]))
    expect(useAppMetaStore.getState().meta.sentinelSeen).toBeUndefined()
    useSentinelStore.getState().setPanelOpen(false)
    expect(useAppMetaStore.getState().meta.sentinelSeen).toBeUndefined()
    expect(saved.calls).toEqual([])
  })

  it('opening it again with nothing new writes nothing again', () => {
    useSentinelStore.getState().setPanelOpen(true)
    saved.calls.length = 0
    useSentinelStore.getState().setPanelOpen(true)
    expect(saved.calls).toEqual([])
  })

  it('does not write before the app\'s meta is loaded: it would overwrite what is saved', () => {
    useAppMetaStore.setState({ meta: {}, isLoaded: false })
    useSentinelStore.getState().setPanelOpen(true)
    expect(saved.calls).toEqual([])
  })
})

describe('on the bar', () => {
  let container: HTMLDivElement
  let root: Root
  const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  const DIAG: DiagnosticsSnapshot = { capturedAt: NOW, services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }], log: [] }
  const HELPERS: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [] }
  const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus

  async function settle(): Promise<void> {
    for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  }
  const push = async (snap: SentinelStateSnapshot) => { await act(async () => { useSentinelStore.getState().applyUpdate(snap) }); await settle() }
  /** Sentinel is out on the bar: not shut in its place. */
  const out = () => !q('sentinel-cap')!.hasAttribute('data-gone')

  beforeEach(async () => {
    saved.calls.length = 0
    ;(globalThis as any).window.electronAPI = {
      window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
      serviceStatus: { get: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
      serviceHealth: { get: vi.fn().mockResolvedValue(DIAG), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}), helpers: vi.fn().mockResolvedValue(HELPERS) },
      machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [] }), check: vi.fn() } },
      pty: { onLinkRetry: vi.fn().mockReturnValue(() => {}) },
    }
    useAppMetaStore.setState({ meta: { lastSeenVersion: '2.1.3-beta.39' }, isLoaded: true })
    // Sentinel is opt-in: on, with nothing pinned (the bar folded).
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, sentinelEnabled: true, ...({ statusPins: { '*': false } } as object) }, isLoaded: true })
    useSentinelStore.setState({ snap: snapOf(), panelOpen: false, focus: null })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
    await settle()
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    useSentinelStore.setState({ snap: null, panelOpen: false, focus: null })
    useAppMetaStore.setState({ meta: {}, isLoaded: false })
    vi.clearAllMocks()
  })

  it('is folded with nothing to say', () => {
    expect(out()).toBe(false)
    expect(q('status-group-aicc')?.hasAttribute('data-gone')).toBe(true)
  })

  it('a new breaking finding slides Sentinel out, in the app\'s group, and the dot does not count it twice', async () => {
    await push(snapOf([breaking('f1')]))
    expect(out()).toBe(true)
    expect(q('status-group-aicc')?.hasAttribute('data-gone')).toBe(false)
    expect(q('status-button')?.getAttribute('title')).toBe('Statuses')
  })

  it('a warning does not slide it out: it is amber in the dot', async () => {
    await push(snapOf([f({ id: 'w' })]))
    expect(out()).toBe(false)
    expect(q('status-button')?.getAttribute('title')).toBe('Statuses: 1 warning')
  })

  it('a check that could not run slides it out', async () => {
    await push(snapOf([], { harnesses: { [H]: record({ failed: 'unreachable', checkedAt: 5 }) } }))
    expect(out()).toBe(true)
  })

  it('opening Sentinel marks it seen and the part goes back, the dot staying as red as the finding is', async () => {
    await push(snapOf([breaking('f1')]))
    expect(out()).toBe(true)
    await act(async () => { useSentinelStore.getState().setPanelOpen(true) })
    await settle()
    await act(async () => { useSentinelStore.getState().setPanelOpen(false) })
    await settle()
    expect(useAppMetaStore.getState().meta.sentinelSeen).toEqual(['f1'])
    expect(out()).toBe(false)
    expect(q('status-button')?.getAttribute('title')).toBe('Statuses: 1 breaking')
    expect(q('status-button')?.getAttribute('data-s')).toBe('down')
  })

  it('a finding that comes later slides it out again', async () => {
    await push(snapOf([breaking('f1')]))
    await act(async () => { useSentinelStore.getState().setPanelOpen(true) })
    await act(async () => { useSentinelStore.getState().setPanelOpen(false) })
    await settle()
    expect(out()).toBe(false)
    await push(snapOf([breaking('f1'), breaking('f2')]))
    expect(out()).toBe(true)
  })

  it('a push marks nothing seen: the part stays out through any number of them', async () => {
    await push(snapOf([breaking('f1')]))
    for (let i = 0; i < 4; i++) await push(snapOf([breaking('f1')], { lastAnalysisAt: NOW + i }))
    expect(out()).toBe(true)
    expect(useAppMetaStore.getState().meta.sentinelSeen).toBeUndefined()
  })

  it('switched off, it never slides out', async () => {
    await act(async () => { useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, sentinelEnabled: false } }) })
    await push(snapOf([breaking('f1')]))
    expect(out()).toBe(false)
    expect(q('status-group-aicc')?.hasAttribute('data-gone')).toBe(true)
  })
})
