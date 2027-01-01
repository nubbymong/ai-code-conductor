// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 2: the fold; the approved "Title bar statuses" v1): the review round of the fold, on the
 * real title bar, the real Services and Sentinel overlays and the real fly-out.
 *
 *  - Sentinel's count on an assistant's logo is in that assistant's row of the fly-out while the group is not on the bar
 *    (the approved screen draws it there: a second assistant's row shows the red 1), shut while the group is on the bar, and a press
 *    on it opens Sentinel at that row.
 *  - Escape in an overlay gives focus back to something that is still on the page: the Statuses button when the part it
 *    was opened from folds away as the overlay closes (a part that slid out for news and was pressed, a part pressed in
 *    the fly-out, an assistant's count in the fly-out), the part itself when it stays (pinned).
 *  - The live region says each incident again when it has cleared and comes back, empties when nothing it said is still
 *    news, and names the part ('Claude Code Partial', never three times 'Claude Partial').
 *  - The button is grey until Services has been read; a check that could not run slides out, and counts, as red.
 *  - A fly-out row says what the bar's group says on hover, and names its parts as the approved screen does.
 *  - A pin keeps one name ('Pin Claude') and says its state with aria-pressed.
 *  - A provider's row and pin are there while the provider is on, read or not.
 *  - From the keyboard: Escape on the button closes the fly-out, and so does focus going from the button to elsewhere.
 *  - Opening Sentinel marks seen only the findings of the assistants in use.
 *
 * Mutants this must catch: no count in the row; the count in the row of a pinned group; Sentinel returning focus to the
 * part that folds; Services returning focus to a held part; an announcement that is not said the second time; the region
 * never emptied; three parts said as one line three times; the dot green before the first reading; a failed check drawn
 * as a ring; no hover on a row; a pin that renames itself; a row that waits for the first read; Escape unheard on the
 * button; a seen mark for an assistant that is off.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import { emptyHarnessRecord, SENTINEL_LEGACY_PROVIDER, SENTINEL_PROVIDERS, type SentinelHarnessRecord, type SentinelStateSnapshot } from '../../../src/shared/sentinel-types'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const saved = vi.hoisted(() => ({ calls: [] as Array<[string, any]> }))
vi.mock('../../../src/renderer/utils/config-saver', () => ({
  saveConfigNow: vi.fn((key: string, value: unknown) => { saved.calls.push([key, value]); return Promise.resolve() }),
}))
vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div', { 'data-testid': 'titlebar-theme' }) }))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
const { _resetLinkRetryForTest } = await import('../../../src/renderer/lib/linkRetry')

const H = SENTINEL_LEGACY_PROVIDER
/** The other assistant, named from the providers the app knows (this file names none itself). */
const O = SENTINEL_PROVIDERS.find((p) => p !== H)!
const NOW = 1_765_200_000_000
const listening = (): DiagnosticsSnapshot => ({
  capturedAt: NOW,
  services: [
    { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' },
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' },
  ],
  log: [],
})
const crashed = (): DiagnosticsSnapshot => ({
  ...listening(),
  services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'crashed' }, ...listening().services.slice(1)],
})
/** The app a moment after a freeze of 20 s: its part says Slow. */
const slowNow = (): DiagnosticsSnapshot => ({ ...listening(), freezes: [{ at: Date.now() - 21_000, ms: 20_000, kind: 'main', report: 'report' }] })
const HELPERS: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [] }
const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
const BUILD_BOX = { did: 'did-build', name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView
const well = (id: string) => ({ id, label: id, status: 'operational' })
const READ_AT = new Date(NOW).toISOString()
const providerStatus = (over: object = {}) => ({
  fetchedAt: READ_AT, claudeCode: well('code'), claudeAi: well('ai'), api: well('api'), claudeReadAt: READ_AT,
  [`${O}Cli`]: well('cli'), [`${O}Api`]: well('capi'), [`${O}ReadAt`]: READ_AT, worst: 'operational', ...over,
})
const record = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => ({ ...emptyHarnessRecord(), installed: '2.1.300', tested: '2.1.300', versionState: 'in range', checkedAt: NOW, ...over })
const snapOf = (findings: unknown[] = [], harness: Partial<SentinelHarnessRecord> = {}): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: NOW, lastAnalysisError: null, findings: findings as never,
  harnesses: { [H]: record(harness) },
})
const breaking = (id: string, over: object = {}) => ({ id, kind: 'compat', severity: 'high', title: 't', evidence: 'e', status: 'open', createdAt: 1, ...over })

let container: HTMLDivElement
let root: Root
const handlers: { diagnostics?: (s: DiagnosticsSnapshot) => void } = {}
const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
// A closed overlay stays mounted for its 200 ms fade and then goes: data-open false and no panel both mean closed (a loaded
// runner can stall a test past the fade), so a read of data-open that finds no panel is read as false.
const ux = (id: string) => container.querySelector(`[data-ux-id="${id}"]`) as HTMLElement | null
const button = () => q('status-button') as HTMLButtonElement
const flyout = () => q('status-flyout')
const dotTone = () => q('status-button-dot')?.closest('[data-s]')?.getAttribute('data-s')

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  await act(async () => { if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0); else await new Promise((r) => setTimeout(r, 0)) })
  for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve() })
}
/** Past the overlays' closing fade (200 ms), which keeps them mounted. */
const fade = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 260)) }); await settle() }

interface Opts {
  pins?: Record<string, boolean>
  settings?: Record<string, unknown>
  /** What the diagnostics read; null: nothing read yet. */
  diag?: DiagnosticsSnapshot | null
  /** What the provider status pages read; null: nothing read yet. */
  providers?: object | null
  /** The Sentinel snapshot: the findings and the Claude record's own fields; undefined: no snapshot. */
  sentinel?: { findings?: unknown[]; harness?: Partial<SentinelHarnessRecord> } | null
  sessions?: unknown[]
}

function install(o: Opts): void {
  ;(globalThis as any).window.electronAPI = {
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: { get: vi.fn().mockResolvedValue(o.providers === undefined ? providerStatus() : o.providers), onUpdate: vi.fn().mockReturnValue(() => {}) },
    serviceHealth: {
      get: vi.fn().mockResolvedValue(o.diag === undefined ? listening() : o.diag), restart: vi.fn(), helpers: vi.fn().mockResolvedValue(HELPERS),
      onUpdate: vi.fn((cb: (s: DiagnosticsSnapshot) => void) => { handlers.diagnostics = cb; return () => {} }),
    },
    machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [BUILD_BOX] }), check: vi.fn() } },
    pty: { onLinkRetry: vi.fn().mockReturnValue(() => {}) },
    sentinel: { getState: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}), setStatus: vi.fn(), rerun: vi.fn() },
    config: { save: vi.fn().mockResolvedValue(true) },
  }
}

async function mount(o: Opts = {}): Promise<void> {
  install(o)
  useAppMetaStore.setState({ meta: { lastSeenVersion: '2.1.3-beta.39' }, isLoaded: true })
  useSettingsStore.setState({
    settings: { ...DEFAULT_SETTINGS, sentinelEnabled: true, ...({ statusPins: o.pins ?? { '*': false } } as object), ...(o.settings ?? {}) },
    isLoaded: true,
  })
  useSessionStore.setState({ sessions: (o.sessions ?? []) as never, activeSessionId: null })
  useHostAccountsStore.setState({ machines: [BUILD_BOX] } as never)
  useSentinelStore.setState({ snap: o.sentinel ? snapOf(o.sentinel.findings ?? [], o.sentinel.harness ?? {}) : null, panelOpen: false, focus: null, inUse: null } as never)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
  await settle()
}

beforeEach(() => { saved.calls.length = 0; _resetLinkRetryForTest() })
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  _resetLinkRetryForTest()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useSentinelStore.setState({ snap: null, panelOpen: false, focus: null })
  useAppMetaStore.setState({ meta: {}, isLoaded: false })
  vi.useRealTimers()
  vi.clearAllMocks()
})

const press = async (el: HTMLElement) => { await act(async () => { el.click() }); await settle() }
const key = async (target: EventTarget, k: string) => { await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) }); await settle() }

describe('Sentinel\'s count on an assistant, in the fly-out', () => {
  it('a breaking finding of an assistant shows its count in that assistant\'s row while the group is not on the bar', async () => {
    await mount({ sentinel: { findings: [breaking('f1')] } })
    await press(button())
    const row = q('status-row-claude')!
    const mark = q('status-claude-sentinel')
    expect(mark).not.toBeNull()
    expect(row.contains(mark)).toBe(true)
    expect(mark!.textContent).toBe('1')
    expect(mark!.hasAttribute('data-off')).toBe(false)
    expect(mark!.getAttribute('data-ux-id')).toBe('status-claude-sentinel')
    expect(mark!.getAttribute('aria-label')).toContain('1 breaking')
    // The bar's own copy is on the group that is folded, shut with it.
    expect(q('status-group-claude')!.hasAttribute('data-gone')).toBe(true)
  })

  it('a press on it opens Sentinel at that assistant\'s row and closes the fly-out', async () => {
    await mount({ sentinel: { findings: [breaking('f1')] } })
    await press(button())
    await press(q('status-claude-sentinel')!)
    expect(q('sentinel-panel')).not.toBeNull()
    expect(useSentinelStore.getState().focus?.harness).toBe(H)
    expect(flyout()?.getAttribute('data-open') ?? 'false').toBe('false')
  })

  it('while the group is pinned the count is on the bar only: it is shut in the row', async () => {
    await mount({ pins: { '*': false, claude: true }, sentinel: { findings: [breaking('f1')] } })
    await press(button())
    const mark = q('status-claude-sentinel')!
    expect(mark.hasAttribute('data-off')).toBe(true)
    expect(mark.getAttribute('aria-hidden')).toBe('true')
    expect(mark.getAttribute('tabindex')).toBe('-1')
    const onBar = q('sentinel-mark-claude')!
    expect(onBar.hasAttribute('data-off')).toBe(false)
    expect(onBar.textContent).toBe('1')
  })

  it('with nothing to say it is shut, as the bar\'s is', async () => {
    await mount({ sentinel: { findings: [] } })
    await press(button())
    expect(q('status-claude-sentinel')!.hasAttribute('data-off')).toBe(true)
  })
})

describe('Escape in an overlay gives focus back to something that is still on the page', () => {
  it('Sentinel pressed in the fly-out: the Statuses button', async () => {
    await mount({ sentinel: { findings: [] } })
    await press(button())
    await press(q('status-sentinel')!)
    expect(q('sentinel-panel')).not.toBeNull()
    await key(q('sentinel-panel')!, 'Escape')
    expect(q('sentinel-panel')?.getAttribute('data-open') ?? 'false').toBe('false')
    expect(document.activeElement).toBe(button())
  })

  it('Sentinel opened from an assistant\'s count in the fly-out: the Statuses button', async () => {
    await mount({ sentinel: { findings: [breaking('f1')] } })
    await press(button())
    await press(q('status-claude-sentinel')!)
    await key(q('sentinel-panel')!, 'Escape')
    expect(document.activeElement).toBe(button())
  })

  it('a Sentinel part that slid out for news and was pressed folds away as its overlay closes: the Statuses button', async () => {
    await mount({ sentinel: { findings: [breaking('f1')] } })
    expect(q('sentinel-cap')!.hasAttribute('data-gone')).toBe(false)
    q('sentinel-cap')!.focus()
    await press(q('sentinel-cap')!)
    expect(q('sentinel-panel')).not.toBeNull()
    await key(q('sentinel-panel')!, 'Escape')
    expect(document.activeElement).toBe(button())
    await fade()
    expect(q('status-group-aicc')!.hasAttribute('data-gone')).toBe(true)
  })

  it('Services opened from a part that slid out as Slow folds away as its overlay closes: the Statuses button', async () => {
    await mount({ diag: slowNow() })
    // The title bar's own reading of the diagnostics (the overlay subscribes after it).
    const toBar = handlers.diagnostics!
    const part = q('status-bar-services')!
    expect(part.hasAttribute('data-gone')).toBe(false)
    part.focus()
    await press(part)
    expect(q('services-panel')).not.toBeNull()
    // The app stops being slow while Services is open.
    await act(async () => { toBar(listening()) })
    await settle()
    await key(q('services-panel')!, 'Escape')
    expect(document.activeElement).toBe(button())
  })

  it('control: a Sentinel part that is pinned on the bar stays there, and gets focus back', async () => {
    await mount({ pins: { '*': false, aicc: true }, sentinel: { findings: [] } })
    q('sentinel-cap')!.focus()
    await press(q('sentinel-cap')!)
    await key(q('sentinel-panel')!, 'Escape')
    expect(document.activeElement).toBe(q('sentinel-cap'))
  })

  it('control: a Services part that is pinned on the bar stays there, and gets focus back', async () => {
    await mount({ pins: { '*': false, aicc: true } })
    q('status-bar-services')!.focus()
    await press(q('status-bar-services')!)
    await key(q('services-panel')!, 'Escape')
    expect(document.activeElement).toBe(q('status-bar-services'))
  })
})

describe('the live region', () => {
  const region = () => q('status-live') as HTMLElement
  const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  const wrongFor12s = async () => {
    await act(async () => { handlers.diagnostics!(crashed()) })
    await act(async () => { await vi.advanceTimersByTimeAsync(12_000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  }

  it('says an incident again when it has cleared and comes back: the second time reaches the page', async () => {
    fakeTimers()
    await mount()
    let changes = 0
    const watcher = new MutationObserver((m) => { changes += m.length })
    watcher.observe(region(), { childList: true, characterData: true, subtree: true })
    await wrongFor12s()
    expect(region().textContent).toBe('Services Down')
    // It comes back by itself, then goes wrong again.
    await act(async () => { handlers.diagnostics!(listening()) })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    watcher.takeRecords()
    changes = 0
    await wrongFor12s()
    expect(region().textContent).toBe('Services Down')
    watcher.takeRecords()
    expect(changes).toBeGreaterThan(0)
    watcher.disconnect()
  })

  it('empties when nothing it said is still news, so a screen reader never finds a stale line', async () => {
    fakeTimers()
    await mount()
    await wrongFor12s()
    expect(region().textContent).toBe('Services Down')
    await act(async () => { handlers.diagnostics!(listening()) })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(region().textContent).toBe('')
  })

  it('names the part, and says an assistant with three parts out as three different lines', async () => {
    await mount({
      providers: providerStatus({
        claudeCode: { id: 'code', label: 'code', status: 'partial_outage' },
        claudeAi: { id: 'ai', label: 'ai', status: 'partial_outage' },
        api: { id: 'api', label: 'api', status: 'major_outage' },
      }),
    })
    const lines = region().textContent!.split('. ')
    expect(lines).toEqual(['Claude Code Partial', 'Claude.ai Partial', 'Claude API Outage'])
    expect(new Set(lines).size).toBe(lines.length)
  })
})

describe('what the button and the part say', () => {
  it('is grey while Services has not been read, and green only once it has been read and is well', async () => {
    await mount({ diag: null })
    expect(dotTone()).toBe('wait')
    expect(button().getAttribute('title')).toBe('Statuses')
    await act(async () => { handlers.diagnostics!(listening()) })
    await settle()
    expect(dotTone()).toBe('ok')
  })

  it('a check that could not run slides the part out red, not as the grey ring of a part that is off', async () => {
    await mount({ sentinel: { findings: [], harness: { failed: 'unreachable' } } })
    const part = q('sentinel-cap')!
    expect(part.hasAttribute('data-gone')).toBe(false)
    expect(part.getAttribute('data-s')).toBe('down')
  })

  it('once opened it goes back, and the button says the same tone', async () => {
    await mount({ sentinel: { findings: [], harness: { failed: 'unreachable' } } })
    await press(q('sentinel-cap')!)
    await press(q('sentinel-cap')!)
    await fade()
    expect(q('status-group-aicc')!.hasAttribute('data-gone')).toBe(true)
    expect(dotTone()).toBe('down')
  })
})

describe('a row, and its pin', () => {
  it('says on hover what the bar\'s group says: each part, and when it was read', async () => {
    await mount()
    await press(button())
    const title = q('status-row-claude')!.querySelector('.cap')!.getAttribute('title')!
    expect(title).toContain('Claude Code: Operational')
    expect(title).toContain('Claude.ai: Operational')
    expect(title).toContain('Last checked')
    expect(q('status-group-claude')!.getAttribute('title')).toBe(title)
  })

  it('names its parts as the approved screen does, in the fly-out and on the bar', async () => {
    await mount({ settings: { [`${O}Enabled`]: true } })
    await press(button())
    for (const id of ['claude-code', 'claude-ai', 'claude-api', `${O}-cli`, `${O}-api`]) {
      expect(q(`status-${id}`), `status-${id}`).not.toBeNull()
      expect(q(`status-${id}`)!.getAttribute('data-ux-id')).toBe(`status-${id}`)
      expect(ux(`status-bar-${id}`), `status-bar-${id}`).not.toBeNull()
    }
    expect(ux('status-bar-claude-logo')).not.toBeNull()
    expect(ux('status-claude-logo')).not.toBeNull()
  })

  it('a pin keeps one name, and says its state with aria-pressed', async () => {
    await mount()
    await press(button())
    const pin = q('status-pin-claude') as HTMLButtonElement
    expect(pin.getAttribute('aria-label')).toBe('Pin Claude')
    expect(pin.getAttribute('aria-pressed')).toBe('false')
    expect(pin.getAttribute('title')).toBe('Pin')
    await press(pin)
    expect(pin.getAttribute('aria-label')).toBe('Pin Claude')
    expect(pin.getAttribute('aria-pressed')).toBe('true')
    expect(pin.getAttribute('title')).toBe('Unpin')
  })

  it('a provider that is on has its row and its pin before its status page has been read; the bar waits for the read', async () => {
    await mount({ providers: null })
    expect(q('status-group-claude')).toBeNull()
    await press(button())
    expect(q('status-row-claude')).not.toBeNull()
    expect(q('status-pin-claude')).not.toBeNull()
    expect(q('status-claude-code')?.getAttribute('title')).toBe('Code: status unknown')
    expect(button().getAttribute('title')).toBe('Statuses')
  })

  it('a provider that is off has neither', async () => {
    await mount({ settings: { claudeEnabled: false } })
    await press(button())
    expect(q('status-row-claude')).toBeNull()
    expect(q('status-pin-claude')).toBeNull()
  })
})

describe('the fly-out from the keyboard', () => {
  it('Escape on the button, with the fly-out open, closes it and leaves focus on the button', async () => {
    await mount()
    await press(button())
    button().focus()
    expect(button().getAttribute('aria-expanded')).toBe('true')
    await key(button(), 'Escape')
    expect(button().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button())
  })

  it('focus going from the button to elsewhere closes it, as it does from the fly-out', async () => {
    await mount()
    await press(button())
    button().focus()
    const other = document.createElement('button')
    document.body.appendChild(other)
    await act(async () => { other.focus() })
    await settle()
    expect(button().getAttribute('aria-expanded')).toBe('false')
    other.remove()
  })

  it('control: focus going from the button into the fly-out does not close it', async () => {
    await mount()
    await press(button())
    button().focus()
    const pin = q('status-pin-claude') as HTMLButtonElement
    await act(async () => { pin.focus() })
    await settle()
    expect(button().getAttribute('aria-expanded')).toBe('true')
  })
})

describe('opening Sentinel marks seen only what is shown', () => {
  const otherFinding = breaking('f-other', { provider: O })

  it('a finding of an assistant that is off is not marked, so it is still news when that assistant is turned on', async () => {
    await mount({
      pins: { '*': false, aicc: true },
      sentinel: { findings: [breaking('f1'), otherFinding] },
    })
    useSentinelStore.setState({
      snap: { ...snapOf([breaking('f1'), otherFinding]), harnesses: { [H]: record(), [O]: record() } },
    })
    await settle()
    await press(q('sentinel-cap')!)
    expect(useAppMetaStore.getState().meta.sentinelSeen).toEqual(['f1'])
    await press(q('sentinel-cap')!)
    await fade()
    // The other assistant is turned on: its finding was never shown, so it slides the part out.
    await act(async () => { useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, [`${O}Enabled`]: true, statusPins: { '*': false } } }) })
    await settle()
    expect(q('sentinel-cap')!.hasAttribute('data-gone')).toBe(false)
  })
})

// Third review round (the recheck and the escalated review): the tone of a check that has not run, one tone for the part
// and the button, a pinned bar that stays as it was, and focus that is never given to a count that is shut.
describe('a check that has not run, and one that failed: one tone, on the part and on the button', () => {
  it('a check that has not been made yet is the grey waiting dot, never red, and slides nothing out', async () => {
    await mount({ sentinel: { findings: [], harness: { checkedAt: null } } })
    expect(dotTone()).toBe('wait')
    expect(q('status-group-aicc')!.hasAttribute('data-gone')).toBe(true)
  })

  it('an assistant with no record yet is the same: grey, not red', async () => {
    await mount({ settings: { [`${O}Enabled`]: true }, sentinel: { findings: [], harness: {} } })
    expect(dotTone()).toBe('wait')
  })

  it('a check that could not run, once Sentinel has been opened on it, is red in the fly-out as it is on the button', async () => {
    await mount({ sentinel: { findings: [], harness: { failed: 'unreachable' } } })
    await press(q('sentinel-cap')!)
    await press(q('sentinel-cap')!)
    await fade()
    expect(dotTone()).toBe('down')
    await press(button())
    expect(q('status-sentinel')!.getAttribute('data-s')).toBe('down')
  })

  it('control: a check that has not been made yet is the same ring in the fly-out, not red', async () => {
    await mount({ sentinel: { findings: [], harness: { checkedAt: null } } })
    await press(button())
    expect(q('status-sentinel')!.getAttribute('data-s')).toBe('void')
  })
})

describe('a pinned bar behaves as it did before the fold', () => {
  it('a check that could not run is the ring on a pinned bar, before and after Sentinel is opened: red is for the part that slid out', async () => {
    await mount({ pins: { '*': true }, sentinel: { findings: [], harness: { failed: 'unreachable' } } })
    expect(q('sentinel-cap')!.getAttribute('data-s')).toBe('void')
    await press(q('sentinel-cap')!)
    await press(q('sentinel-cap')!)
    await fade()
    expect(q('sentinel-cap')!.getAttribute('data-s')).toBe('void')
  })

  it('control: the same check on a folded bar slides the part out red', async () => {
    await mount({ sentinel: { findings: [], harness: { failed: 'unreachable' } } })
    expect(q('sentinel-cap')!.getAttribute('data-s')).toBe('down')
  })

  it('control: a breaking finding is red on a pinned bar, as it always was', async () => {
    await mount({ pins: { '*': true }, sentinel: { findings: [breaking('f1')] } })
    expect(q('sentinel-cap')!.getAttribute('data-s')).toBe('down')
  })
})

describe('Escape gives focus to nothing that is shut', () => {
  it('a count pressed on a pinned bar, its finding then dismissed: focus goes to the Sentinel part, not to the count that is shut', async () => {
    await mount({ pins: { '*': true }, sentinel: { findings: [breaking('f1')] } })
    const count = q('sentinel-mark-claude')!
    count.focus()
    await press(count)
    expect(q('sentinel-panel')).not.toBeNull()
    // The finding is dismissed in the overlay: the count has nothing to say, and is shut in its place.
    await act(async () => { useSentinelStore.setState({ snap: snapOf([]) }) })
    await settle()
    expect(count.hasAttribute('data-off')).toBe(true)
    await key(q('sentinel-panel')!, 'Escape')
    expect(document.activeElement).not.toBe(count)
    expect(document.activeElement).toBe(q('sentinel-cap'))
  })

  it('control: a count that still has something to say gets focus back', async () => {
    await mount({ pins: { '*': true }, sentinel: { findings: [breaking('f1')] } })
    const count = q('sentinel-mark-claude')!
    count.focus()
    await press(count)
    await key(q('sentinel-panel')!, 'Escape')
    expect(document.activeElement).toBe(count)
  })
})
