// 2.1.3-beta.25 plan phase 3 (aicc_planning#481): the Session Watchdog of a
// Codex session through the session helper on another machine. The remote
// helper module arms it at the tab's first attach (remote-helper/index.ts),
// through watchdog/remote-helper-tab.ts, as an SSH tab through the helper;
// it is then watched with Codex's own detectors, and its send gate is the
// one for a pane a remote machine drew: Codex's own chrome (its ready
// composer and footer) must be on screen before anything is typed, and the
// dim companion, which the host controls, is not read.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const H = vi.hoisted(() => ({ settings: { watchdog: { enabled: true } } as Record<string, unknown> }))
vi.mock('../../../../src/main/config-manager', () => ({ readConfig: () => H.settings }))
vi.mock('../../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import { WatchdogManager, setWatchdogManagerForTest } from '../../../../src/main/watchdog/watchdog-manager'
import { remoteHelperWatchdog } from '../../../../src/main/watchdog/remote-helper-tab'
import { SessionWatchdog, type WatchdogAdapter } from '../../../../src/main/watchdog/session-watchdog'
import { CODEX_DETECTORS } from '../../../../src/main/watchdog/detectors'
import type { ScreenLine } from '../../../../src/shared/codex-screen'

const SQ = '■'
const P = '›'
const DOT = '·'
const FOOTER = `  gpt-5.5 high ${DOT} ~/work`
const LIMIT = [
  `${SQ} You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to`,
  '  purchase more credits or try again at 3:05 PM.',
]

function screen(rows: string[], placeholderAt: number[] = []): ScreenLine[] {
  return rows.map((text, i) => ({ text, typed: placeholderAt.includes(i) ? text.slice(0, 1) : text }))
}

/** A Codex pane: its history, its empty composer and its footer. */
function codexPane(body: string[]): { text: string; lines: ScreenLine[] } {
  const rows = [...body, '', `${P} Ask Codex to do anything`, '', FOOTER]
  return { text: rows.join('\n'), lines: screen(rows, [rows.length - 3]) }
}

/** The same limit on a pane that is not Codex's: a shell the host drew after
 *  Codex ended, its prompt row empty. */
function shellPane(): { text: string; lines: ScreenLine[] } {
  const rows = [...LIMIT, '', 'dev@rocky:~/work$ ']
  return { text: rows.join('\n'), lines: screen(rows) }
}

function host() {
  const win = { isDestroyed: () => false, webContents: { send: vi.fn() } }
  return { getWindow: () => win as never, isSessionAlive: () => true, send: vi.fn(() => undefined) }
}

describe('a Codex tab through the session helper on another machine', () => {
  beforeEach(() => { H.settings = { watchdog: { enabled: true } } })

  it('is armed at its first attach, with Codex\'s own detectors and the remote send gate', () => {
    const mgr = new WatchdogManager(host() as never)
    setWatchdogManagerForTest(mgr)
    remoteHelperWatchdog.arm('remote-codex-1', { provider: 'codex', shellOnly: false, ask: false, cols: 120, rows: 30 })
    expect(mgr.isActive('remote-codex-1')).toBe(true)
    const entry = (mgr as unknown as { entries: Map<string, { wd: { adapter: WatchdogAdapter } }> }).entries.get('remote-codex-1')
    expect(entry?.wd.adapter.detectors).toBe(CODEX_DETECTORS)
    expect(entry?.wd.adapter.requireCliChrome).toBe(true)
    mgr.stopWatchdog('remote-codex-1')
    setWatchdogManagerForTest(null)
  })

  it('a Codex session over SSH not through the helper is still never armed; a shell-only or Ask one never', () => {
    const mgr = new WatchdogManager(host() as never)
    mgr.startWatchdog('codexssh', { provider: 'codex', ssh: true, shellOnly: false })
    mgr.startWatchdog('shell', { provider: 'codex', ssh: true, helper: true, shellOnly: true })
    mgr.startWatchdog('ask', { provider: 'codex', ssh: true, helper: true, shellOnly: false, ask: true })
    expect([mgr.isActive('codexssh'), mgr.isActive('shell'), mgr.isActive('ask')]).toEqual([false, false, false])
    mgr.startWatchdog('remote', { provider: 'codex', ssh: true, helper: true, shellOnly: false })
    expect(mgr.isActive('remote')).toBe(true)
  })

  // 2.1.3-beta.32 D52 (aicc_planning #562): the background task rows under a
  // prompt are Claude Code's; the Watchdog's sub-flow flag reads them for a
  // Claude Code tab only, as the monitors footer is read.
  it('carries no sub-flow flag whatever rows its pane draws, where the same pane on a Claude Code tab is flagged', () => {
    vi.useFakeTimers()
    try {
      const mgr = new WatchdogManager(host() as never)
      const RULE = '─'.repeat(100)
      const pane = ['', RULE, '❯  ', RULE, '  status', '  ⏸ manual mode on', '', '  ◯ x2-copying  ▬▬▬▬▬▭▭▭  1/2 · 2h17m · ↓ 657.1k tokens']
      const tabs = { 'remote-codex': 'codex', 'remote-claude': 'claude' } as const
      for (const [id, provider] of Object.entries(tabs)) {
        mgr.startWatchdog(id, { provider, ssh: true, helper: true, shellOnly: false, cols: 120, rows: 30 })
        mgr.feedData(id, '\x1b[H\x1b[2J' + pane.join('\r\n'))
      }
      vi.advanceTimersByTime(40_000)
      const flag = (id: string) => mgr.getMonitorSnapshot().sessions.find((s) => s.sessionId === id)?.hasSubflows
      expect(flag('remote-claude')).toBe(true) // the same pane, so the check below is not vacuous
      expect(flag('remote-codex')).toBe(false)
      for (const id of Object.keys(tabs)) mgr.stopWatchdog(id)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('its send gate: Codex\'s own chrome on a pane a remote machine drew', () => {
  function watch(pane: { text: string; lines: ScreenLine[] }) {
    const clock = { now: new Date(2026, 8, 29, 14, 0, 0).getTime() }
    const sent: string[] = []
    const logs: string[] = []
    let current = pane
    const adapter: WatchdogAdapter = {
      getTail: () => current.text,
      // The host controls what is dim: a remote pane's companion says nothing.
      getTailNonDim: () => '',
      getScreen: () => current.lines,
      isSessionAlive: () => true,
      send: (t) => { sent.push(t) },
      now: () => clock.now,
      log: (_l, m) => { logs.push(m) },
      onStateChange: () => {},
      detectors: CODEX_DETECTORS,
      requireCliChrome: true,
    }
    const wd = new SessionWatchdog('remote-codex', adapter, { rateLimitEnabled: true, retryMessage: 'continue', marginSeconds: 60 })
    return { wd, clock, sent, logs, set: (p: { text: string; lines: ScreenLine[] }) => { current = p } }
  }

  it('types the retry into Codex\'s ready, empty composer once the limit resets', () => {
    const w = watch(codexPane([...LIMIT]))
    w.wd.feed()
    const at = w.wd.getState().waitUntil!
    w.clock.now = at + 1
    w.wd.tick()
    expect(w.sent).toEqual(['continue'])
  })

  it('types nothing into a pane that is not Codex\'s, whatever it shows', () => {
    const w = watch(codexPane([...LIMIT]))
    w.wd.feed()
    const at = w.wd.getState().waitUntil!
    // Codex ended and the host's shell drew over it, the limit's words still on screen.
    w.set(shellPane())
    w.clock.now = at + 1
    w.wd.tick()
    expect(w.sent).toEqual([])
    expect(w.logs.some((m) => /not showing/.test(m))).toBe(true)
  })
})
