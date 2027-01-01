// @vitest-environment jsdom
/**
 * The approved session card (2.1.3-beta.32 lane L16), state
 * by state, as mockup v7 draws it: v6 approved with note a7 (canvas
 * 6c79d992240ffd63898464e0, R6), with the Services R1 harness pill. The
 * owner's note a7, point by point: one pill with no separators that shrinks
 * losing the effort and then the model and stays a pill; the effort coloured
 * by level; no machine branding icon; needs you pulsing in from the card's
 * right side and not beyond its centre; cards that are not selected dimmer,
 * with a dimmer left accent, except needs you and any alert.
 *
 * The markup is held here; the stylesheet's part (styles.css, the card
 * block) is read as text, and its colours are measured in
 * sidebar-card-contrast.test.ts.
 */
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const STATE = { settings: { theme: 'dark' as const, accountAliases: {}, accountColourOverrides: {} } }
  const useSettingsStore: any = (sel: (s: typeof STATE) => unknown) => sel(STATE)
  useSettingsStore.getState = () => STATE
  return { useSettingsStore }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const STATE = { profiles: [] }
  const useAccountProfilesStore: any = (sel: (s: typeof STATE) => unknown) => sel(STATE)
  useAccountProfilesStore.getState = () => STATE
  return { useAccountProfilesStore }
})

const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { cardStateOf, cardConnOf, groupFlagsOf } = await import('../../../src/renderer/components/sidebar/cardState')
const { harnessFit, splitModel, CARD_ALERTS, GroupFlagMarks } = await import('../../../src/renderer/components/sidebar/Badges')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(sel: string): string {
  const at = CSS.indexOf(`\n${sel} {`)
  if (at < 0) throw new Error(`no rule "${sel}"`)
  return CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at))
}
const num = (body: string, prop: string): number => {
  const m = new RegExp(`${prop}:\\s*([\\d.]+)`).exec(body)
  if (!m) throw new Error(`no ${prop} in: ${body}`)
  return Number(m[1])
}

const base = {
  id: 's1', label: 'App Dev', model: 'opus', modelName: 'Opus 5.5', identityColorKey: 'mauve' as const,
  color: '', status: 'idle' as const, createdAt: 0, provider: 'claude' as const,
  sessionType: 'local' as const, contextPercent: 42, accountEmail: 'dev@example.com',
}
const props = {
  isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
  renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
  onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
  useActiveStore.setState({ activeIds: new Set<string>() })
  useHostAccountsStore.setState({ machines: [], loaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})
function render(session: Record<string, unknown> = {}, over: Record<string, unknown> = {}) {
  act(() => root.render(React.createElement(SessionRow, { ...(props as any), ...over, session: { ...base, ...session } })))
}
const card = () => container.querySelector('.session-card') as HTMLElement
const pill = () => container.querySelector('[data-testid="card-state-pill"]') as HTMLElement

describe('one state at a time, the worst first (mockup v7 R.RANK)', () => {
  const s = (over: Record<string, unknown> = {}) => ({ status: 'idle' as const, ...over }) as any
  const f = (over: Partial<{ needsAttention: boolean; working: boolean; asleep: boolean }> = {}) => ({ needsAttention: false, working: false, asleep: false, ...over })

  it('an error, the Watchdog giving up, a lost connection and an ended process outrank needs you', () => {
    expect(cardStateOf(s({ status: 'error' }), f({ needsAttention: true }))).toBe('error')
    expect(cardStateOf(s({ watchdog: { status: 'waiting', waitUntil: null, gaveUp: true } }), f({ needsAttention: true }))).toBe('gaveup')
    expect(cardStateOf(s({ status: 'disconnected' }), f({ needsAttention: true }))).toBe('disconnected')
    expect(cardStateOf(s({ ptyExited: true }), f({ needsAttention: true }))).toBe('ended')
  })

  it('needs you outranks a Watchdog retry, working and asleep; then working, asleep, idle', () => {
    expect(cardStateOf(s({ watchdog: { status: 'rate-limit', waitUntil: 1, gaveUp: false } }), f({ needsAttention: true, working: true }))).toBe('waiting')
    expect(cardStateOf(s({ watchdog: { status: 'rate-limit', waitUntil: 1, gaveUp: false } }), f({ working: true }))).toBe('retry')
    expect(cardStateOf(s({ watchdog: { status: 'monitoring', waitUntil: null, gaveUp: false } }), f({ working: true }))).toBe('working')
    expect(cardStateOf(s(), f({ working: true, asleep: true }))).toBe('working')
    expect(cardStateOf(s(), f({ asleep: true }))).toBe('sleeping')
    expect(cardStateOf(s({ status: 'working' }), f())).toBe('idle')
  })

  it('the alerts are the error, a lost connection and the Watchdog\'s retry and give-up; needs you is its own', () => {
    expect([...CARD_ALERTS].sort()).toEqual(['disconnected', 'error', 'gaveup', 'retry'])
  })

  it('where it runs: this computer, SSH, SSH kept by tmux or by the session helper, a container (which outranks both)', () => {
    expect(cardConnOf({ sessionType: 'local' } as any)).toBe('local')
    expect(cardConnOf({ sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } } as any)).toBe('ssh')
    expect(cardConnOf({ sessionType: 'ssh', sshTmuxPersistent: true } as any)).toBe('tmux')
    expect(cardConnOf({ sessionType: 'ssh', remoteVia: 'helper' } as any)).toBe('helper')
    expect(cardConnOf({ sessionType: 'ssh', remoteVia: 'helper', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~', dockerContainer: 'box' } } as any)).toBe('box')
  })

  it('SSH Persistent meant and not kept on its machine is its own mark (mockup v7 "unkept"; review finding 6)', () => {
    const ssh = { host: 'h', port: 22, username: 'u', remotePath: '~' }
    // Its machine does not keep it (the helper's hold), or the remote ran it outside tmux.
    expect(cardConnOf({ sessionType: 'ssh', sshConfig: ssh, remoteNotKept: true } as any)).toBe('unkept')
    expect(cardConnOf({ sessionType: 'ssh', sshConfig: ssh, sshTmuxPersistent: false } as any)).toBe('unkept')
    // Not reported yet: plain SSH, so a tab that is starting never reads unkept.
    expect(cardConnOf({ sessionType: 'ssh', sshConfig: ssh } as any)).toBe('ssh')
    // Not meant to be kept (detachable off): plain SSH.
    expect(cardConnOf({ sessionType: 'ssh', sshConfig: { ...ssh, detachable: false }, sshTmuxPersistent: false } as any)).toBe('ssh')
    // Kept after all, or a container: those win.
    expect(cardConnOf({ sessionType: 'ssh', sshConfig: ssh, remoteVia: 'helper', sshTmuxPersistent: false } as any)).toBe('helper')
    expect(cardConnOf({ sessionType: 'ssh', sshConfig: { ...ssh, dockerContainer: 'box' }, remoteNotKept: true } as any)).toBe('box')
    // Drawn: its own mark (a link cut through), the SSH word, and said in full.
    render({ sessionType: 'ssh', sshConfig: ssh, remoteNotKept: true })
    const pill = container.querySelector('[data-testid="card-state-pill"]') as HTMLElement
    expect(pill.getAttribute('data-conn')).toBe('unkept')
    // One picture, read by its label (review NIT 11).
    expect(pill.getAttribute('role')).toBe('img')
    expect(pill.getAttribute('aria-label')).toBe('SSH Persistent, not kept on its machine, idle')
    expect(pill.querySelector('.st-word')!.textContent).toBe('SSH')
    expect(pill.querySelector('.st-conn path:last-child')!.getAttribute('d')).toBe('M4 3l16 18')
  })

  it('a closed heading counts what its cards say: how many need you, how many carry an alert, the worst alert (review finding 6)', () => {
    expect(groupFlagsOf(['idle', 'working'])).toEqual({ need: 0, alert: 0, worst: undefined })
    expect(groupFlagsOf(['waiting', 'retry', 'waiting', 'disconnected', 'sleeping'])).toEqual({ need: 2, alert: 2, worst: 'disconnected' })
    expect(groupFlagsOf(['retry', 'error', 'gaveup'])).toEqual({ need: 0, alert: 3, worst: 'error' })
    expect(groupFlagsOf(['retry'])).toEqual({ need: 0, alert: 1, worst: 'retry' })
    // Drawn: the amber count beats as the card's own mark does; the alert
    // wears the worst one's mark and colour; nothing when none says anything.
    act(() => root.render(<GroupFlagMarks need={2} alert={1} worst="retry" />))
    const need = container.querySelector('[data-testid="group-flag-need"]') as HTMLElement
    expect(need.className).toBe('flag flag--need tab-toast-beat')
    expect(need.getAttribute('role')).toBe('img')
    expect(need.getAttribute('aria-label')).toBe('2 need you')
    expect(need.textContent).toBe('2')
    const alert = container.querySelector('[data-testid="group-flag-alert"]') as HTMLElement
    expect(alert.getAttribute('data-alert')).toBe('retry')
    expect(alert.getAttribute('aria-label')).toBe('1 alert, Watchdog retry')
    act(() => root.render(<GroupFlagMarks need={0} alert={0} />))
    expect(container.querySelector('[data-testid="group-flags"]')).toBeNull()
    expect(rule('.flag--need')).toContain('background-color: var(--need-fill)')
    expect(rule('.flag--alert[data-alert="retry"]')).toContain('color: var(--state-retry)')
  })
})

describe('each card state, as drawn', () => {
  it('selected: the card is current and lit; its name is set heavier and nothing on it calls', () => {
    render({}, { isActive: true })
    expect(card().getAttribute('aria-current')).toBe('true')
    expect(card().hasAttribute('data-attention')).toBe(false)
    const lit = rule('.session-card[aria-current="true"]')
    expect(num(lit, '--lamp')).toBe(1)
    expect(num(lit, '--quiet')).toBe(0)
    expect(rule('.session-card[aria-current="true"] .cd-name')).toContain('font-weight: 700')
  })

  it('not selected: dimmer by colour (a lower surface, dim ink, weaker pills) and a dimmer left accent, never by opacity', () => {
    render()
    expect(card().hasAttribute('aria-current')).toBe(false)
    const off = rule('.session-card')
    expect(num(off, '--quiet')).toBe(1)
    expect(off).toMatch(/background-color: var\(--off-surface\);/)
    expect(off).toMatch(/--name: var\(--off-name\);/)
    // The left accent: its strength is --l, which off is --l-off and on is 1.
    const lOff = num(off, '--l-off')
    expect(lOff).toBeGreaterThan(0)
    expect(lOff).toBeLessThan(0.5)
    expect(rule('.session-card::before')).toContain('rgb(var(--sc) / var(--l))')
    expect(off).not.toMatch(/(^|[;\s])opacity\s*:/)
    expect(card().style.opacity).toBe('')
  })

  it('needs you and an alert are exempt: the line stays up, the name stays up, the pills step back less', () => {
    const exempt = rule('.session-card:is([data-attention="true"], [data-alert="true"])')
    expect(num(exempt, '--l-off')).toBeGreaterThan(num(rule('.session-card'), '--l-off'))
    expect(exempt).toMatch(/--name: var\(--alert-name\);/)
    expect(num(exempt, '--quiet')).toBeLessThan(1)

    render({}, { needsAttention: true })
    expect(card().getAttribute('data-attention')).toBe('true')
    expect(pill().getAttribute('data-state')).toBe('waiting')
    for (const status of ['error', 'disconnected'] as const) {
      render({ status })
      expect(card().getAttribute('data-alert'), status).toBe('true')
      expect(pill().getAttribute('data-state')).toBe(status)
    }
    render({ watchdog: { status: 'rate-limit', waitUntil: Date.now() + 42_000, gaveUp: false } })
    expect(card().getAttribute('data-alert')).toBe('true')
    expect(pill().getAttribute('data-state')).toBe('retry')
    expect(pill().textContent).toMatch(/^\d+s$/)
  })

  it('needs you: amber pulls in from the card\'s right edge and is gone before its centre; its mark beats three times', () => {
    render({}, { needsAttention: true })
    const lobe = container.querySelector('[data-testid="card-need-glow"]') as HTMLElement
    expect(lobe.className.split(' ')).toEqual(['cd-need', 'attention-pulse-bg'])
    const g = /radial-gradient\(ellipse ([\d.]+)% ([\d.]+)% at 100% 50%/.exec(rule('.cd-need'))
    expect(g, 'a radial lobe centred on the right edge').not.toBeNull()
    // Centred on the right edge, it reaches no further left than 100% - rx.
    expect(100 - Number(g![1])).toBeGreaterThan(50)
    expect(rule('.cd-need')).toContain('rgb(var(--amber-rgb))')
    // The solid mark in the pill, the one that beats (an asking signal).
    const mark = pill().querySelector('.st-mark') as HTMLElement
    expect(mark.className.split(' ')).toContain('tab-toast-beat')
    // A card that does not need you has neither.
    render()
    expect(container.querySelector('[data-testid="card-need-glow"]')).toBeNull()
    expect(pill().querySelector('.tab-toast-beat')).toBeNull()
  })

  it('working: the play mark, still (no animated class), in its presence slot', () => {
    useActiveStore.setState({ activeIds: new Set(['s1']) })
    render()
    expect(pill().getAttribute('data-state')).toBe('working')
    const mark = container.querySelector('[data-testid="working-badge"]') as HTMLElement
    expect(mark.closest('[data-testid="fade-slot"]')).not.toBeNull()
    expect(mark.getAttribute('title')).toBe('Claude is working')
    expect(mark.className).not.toMatch(/animate-|pulse|beat/)
  })

  it('asleep: the moon with how long, and the card marked asleep', () => {
    useSleepStore.setState({ silentSince: { s1: Date.now() - 8 * 60_000 } })
    render()
    expect(pill().getAttribute('data-state')).toBe('sleeping')
    expect(container.querySelector('[data-testid="moon-badge"]')?.textContent).toBe('8m')
    expect(card().getAttribute('data-asleep')).toBe('true')
  })

  it('ended: its process has ended, a square mark, and the card is not an alert', () => {
    render({ ptyExited: true })
    expect(pill().getAttribute('data-state')).toBe('ended')
    expect(card().hasAttribute('data-alert')).toBe(false)
    expect(pill().querySelector('.st-ico rect')).not.toBeNull()
  })
})

describe('the machine row', () => {
  it('this computer is "Local", with no machine icon', () => {
    render()
    const mach = container.querySelector('[data-testid="card-machine"]') as HTMLElement
    expect(mach.textContent).toBe('Local')
    expect(mach.querySelector('svg, img')).toBeNull()
  })

  it('a remote session is named by its machine\'s own name, else by its host', () => {
    const ssh = { host: 'build-box', port: 22, username: 'u', remotePath: '~' }
    useHostAccountsStore.setState({ machines: [{ did: 'd1', label: 'Build Server', target: 'u@build-box:22' } as any] })
    render({ sessionType: 'ssh', sshConfig: ssh })
    expect(container.querySelector('[data-testid="card-machine"]')?.textContent).toBe('Build Server')
    useHostAccountsStore.setState({ machines: [] })
    render({ sessionType: 'ssh', sshConfig: ssh })
    expect(container.querySelector('[data-testid="card-machine"]')?.textContent).toBe('build-box')
  })
})

describe('the harness pill (Services R1): one flat pill that shrinks to its logo', () => {
  it('is one capsule: the logo, the model, the effort, with no parts or hairlines between them', () => {
    render({ effortLevel: 'high', effortLive: true })
    const hp = container.querySelector('[data-testid="harness-pill"]') as HTMLElement
    expect([...hp.children].map((c) => c.className)).toEqual(['hp-logo', 'hp-model', 'hp-effort'])
    // The flat dark fill is the shared pill's (.hpill, every page); the card's
    // pill adds only its room, padding and type.
    expect(hp.className.split(' ')).toEqual(['hpill', 'hp'])
    expect(rule('.hpill')).toMatch(/background: var\(--pill-dark\);/)
    expect(rule('.hpill')).not.toMatch(/gradient/)
    expect(rule('.hp')).not.toMatch(/background|gradient|box-shadow/)
    expect(hp.textContent).toBe('Opus 5.5high')
  })

  it('the logo wears the harness colour; the model is neutral; the effort is coloured by its level', () => {
    expect(CSS).toMatch(/\[data-harness="claude"\] \{ --h: var\(--color-peach\); \}/)
    expect(CSS).toMatch(/\[data-harness="shell"\] \{ --h: var\(--color-sky\); \}/)
    expect(rule('.hp-logo')).toContain('var(--h)')
    expect(rule('.hp')).not.toContain('var(--h)')
    for (const level of ['none', 'minimal', 'medium', 'high', 'xhigh', 'max', 'ultracode', 'ultra']) {
      expect(rule(`.hp-effort[data-level="${level}"]`)).toContain(`--e: var(--effort-${level});`)
    }
    expect(rule('.hp-effort')).toContain('--e: var(--effort-low);')
    // Each level is its own colour up to xhigh; above it the levels differ by form.
    const dark = (level: string) => new RegExp(`--effort-${level}:\\s*(#[0-9a-f]{6})`).exec(CSS)![1]
    expect(new Set(['low', 'medium', 'high', 'xhigh', 'max'].map(dark)).size).toBe(5)
    render({ effortLevel: 'ultracode', effortLive: true })
    expect(container.querySelector('[data-testid="effort-pill"] .hp-spark')).not.toBeNull()
    expect(rule('.hp-effort[data-level="max"] .hp-ew')).toContain('text-transform: uppercase')
  })

  it('a model\'s name gives way at its words: its first word stays longest', () => {
    expect(splitModel('Opus 5.5')).toEqual({ short: 'Opus', tail: ' 5.5' })
    expect(splitModel('Opus 5 (1M context)')).toEqual({ short: 'Opus', tail: ' 5 (1M context)' })
    expect(splitModel('gpt-5.5')).toEqual({ short: 'gpt-5.5', tail: '' })
  })

  it('narrowing, it lets go of the effort, then the rest of the model, then the model, and is never more than its logo short of a pill', () => {
    // Opus 5.5 with xhigh beside an account of 80px, the mockup's sample
    // words at 10px: the account keeps up to 40% of the row and gives the
    // rest way first (review finding 8), the pill has the rest.
    const words = { side: 80 + 11, short: 25, tail: 17, effort: 26, fast: false }
    const at = (row: number) => harnessFit({ row, ...words }).fit
    const seen: string[] = []
    for (let row = 240; row >= 60; row--) if (seen.at(-1) !== at(row)) seen.push(at(row))
    expect(seen).toEqual(['full', 'e0', 'm1', 'logo'])
    // Where each gives way (the card is its row plus 22px of padding and border).
    expect([at(185), at(184)]).toEqual(['full', 'e0'])
    expect([at(134), at(133)]).toEqual(['e0', 'm1'])
    // The model's first word is cut with an ellipsis while there are 64px or
    // its first word fits.
    expect([at(105), at(104)]).toEqual(['m1', 'logo'])
    // Fast mode's bolt takes its 13px from the same room.
    expect(harnessFit({ row: 185, ...words, fast: true }).fit).toBe('e0')
    // No model yet (a session starting): nothing to give up.
    expect(harnessFit({ row: 60, ...words, short: 0, tail: 0, effort: 0 }).fit).toBe('full')
  })

  it('at the default width (256: a row of 210) the shown card keeps its effort beside a short account (review finding 8)', () => {
    // The CI reading of the build (run 48177968175): Opus 5.5 with xhigh
    // beside dev@example.com read e0 there, under v7's 62%. The account now
    // gives way first: its name is cut, the pill is whole.
    const shown = { row: 210, side: 90 + 11, short: 25, tail: 17, effort: 26, fast: false }
    expect(harnessFit(shown)).toEqual({ fit: 'full', room: 120 })
    // Beside an account longer than its 40%, the pill still has 120px.
    expect(harnessFit({ ...shown, side: 240 + 11 }).room).toBe(120)
    // And beside a short one the account keeps all of itself.
    expect(harnessFit({ ...shown, side: 40 + 11 }).room).toBe(153)
  })

  it('in forced colours only the card the ring is on keeps its outline (mockup v7; review finding 7)', () => {
    const at = CSS.indexOf('\n@media (forced-colors: active) {\n  .session-card { outline-style: none; }')
    expect(at).toBeGreaterThan(-1)
    expect(CSS.slice(at, CSS.indexOf('\n}', at))).toContain('.session-card.card-focus { outline-style: solid; }')
  })

  it('the pill is measured before the card is painted, so its first frame is drawn as it fits (review NIT 13)', () => {
    // A layout effect: a passive one would paint the whole pill first and
    // then snap it to what fits.
    const src = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/components/sidebar/Badges.tsx'), 'utf8')
    const hook = src.slice(src.indexOf('export function useHarnessFit'), src.indexOf('export function useSinceLabel'))
    expect(hook).toContain('useLayoutEffect(() => {')
    expect(hook).not.toMatch(/\buseEffect\(/)
  })

  it('each step is drawn by the stylesheet: the effort closes, then the tail, then the model, and the logo is left alone', () => {
    expect(CSS).toMatch(/\.hp:is\(\[data-fit="e0"\], \[data-fit="m1"\], \[data-fit="logo"\], \[data-bare\]\) \.hp-eg \{ grid-template-columns: 0fr; opacity: 0; \}/)
    expect(CSS).toMatch(/\.hp:is\(\[data-fit="m1"\], \[data-fit="logo"\], \[data-bare\]\) \.hp-tail \{ grid-template-columns: 0fr; opacity: 0; \}/)
    expect(CSS).toMatch(/\.hp:is\(\[data-fit="logo"\], \[data-bare\]\) \.hp-model \{ grid-template-columns: 0fr; margin-left: 0; opacity: 0; \}/)
    // A session with no model yet is its logo alone.
    render({ model: undefined, modelName: undefined })
    const hp = container.querySelector('[data-testid="harness-pill"]') as HTMLElement
    expect(hp.hasAttribute('data-bare')).toBe(true)
    expect(hp.textContent).toBe('')
  })
})
