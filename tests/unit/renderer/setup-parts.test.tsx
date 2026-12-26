// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, the one short setup shows the app's own parts large: SessionCardPart draws a session card, and
 * StatusLinePart the status strip, from plain values with no store read. The card part must say what the real card
 * says, in each state: the same mark, the same words and the same classes.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.electronAPI = new Proxy({}, { get: () => new Proxy(function () {}, { get: () => () => () => {}, apply: () => Promise.resolve(undefined) }) })

const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { default: SessionCardPart } = await import('../../../src/renderer/parts/SessionCardPart')
const { default: StatusLinePart } = await import('../../../src/renderer/parts/StatusLinePart')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')

type Card = { state: 'working' | 'waiting' | 'idle' | 'ended' | 'disconnected'; conn: 'local' | 'helper' }
const CASES: Card[] = [
  { state: 'waiting', conn: 'local' },
  { state: 'working', conn: 'local' },
  { state: 'idle', conn: 'local' },
  { state: 'ended', conn: 'local' },
  { state: 'disconnected', conn: 'helper' },
]

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useActiveStore.setState({ activeIds: new Set(), running: {} } as any)
})

const sessionFor = (c: Card) => ({
  id: 's1', label: 'Billing export', workingDirectory: '/x/s1', color: '#c071e0', status: c.state === 'disconnected' ? 'disconnected' : 'idle', createdAt: 0,
  sessionType: c.conn === 'local' ? 'local' : 'ssh', provider: 'claude', contextPercent: 38, ptyExited: c.state === 'ended',
  ...(c.conn === 'helper' ? { sshConfig: { host: 'build.example', port: 22, username: 'dev', remotePath: '~/x' }, remoteVia: 'helper' } : {}),
})

/** What a card says: its state, its classes and its state pill, mark and words. */
const said = (card: Element) => ({
  cls: card.classList.contains('session-card'),
  state: card.getAttribute('data-state'),
  attention: card.getAttribute('data-attention'),
  alert: card.getAttribute('data-alert'),
  glow: card.querySelector('.cd-need') !== null,
  pill: card.querySelector('.st-pill')!.outerHTML,
  name: card.querySelector('.cd-name')!.textContent,
  track: card.querySelector('.meter-fill')!.className + ' ' + (card.querySelector('.meter-fill') as HTMLElement).style.width,
})

describe('the session card part says what the real card says', () => {
  for (const c of CASES) {
    it(`${c.state} (${c.conn})`, async () => {
      const session = sessionFor(c)
      useSessionStore.setState({ sessions: [session], activeSessionId: null } as any)
      if (c.state === 'working') useActiveStore.setState({ activeIds: new Set(['s1']) } as any)
      await act(async () => {
        root.render(
          <SessionRow session={session as any} isActive={false} needsAttention={c.state === 'waiting'} isRenaming={false} renameValue="" renameRef={{ current: null }}
            onRenameChange={() => {}} onRenameFinish={() => {}} onRenameCancel={() => {}} onClick={() => {}} onContextMenu={() => {}} />,
        )
      })
      const real = said(container.querySelector('.session-card')!)
      await act(async () => {
        root.render(<SessionCardPart name="Billing export" state={c.state} conn={c.conn} machine={c.conn === 'local' ? 'Local' : 'build.example'} harness="claude" color="#c071e0" contextPercent={38} label="x" />)
      })
      expect(said(container.querySelector('.session-card')!)).toEqual(real)
    })
  }

  it('shows the account and the model only when it is given them', async () => {
    await act(async () => {
      root.render(<SessionCardPart name="Docs site" state="idle" conn="local" machine="Local" harness="claude" color="#c071e0" label="A session card: Docs site, idle" />)
    })
    expect(container.querySelector('.cd-acct')).toBeNull()
    expect(container.querySelector('[data-testid="harness-model"]')).toBeNull()
    expect(container.querySelector('.cd-pct')!.textContent).toBe('')
    await act(async () => {
      root.render(<SessionCardPart name="Docs site" state="idle" conn="local" machine="Local" harness="claude" color="#c071e0" label="l" account={{ name: 'jane@example.com', color: '#c071e0' }} model="Opus 5.6" effort="high" contextPercent={61} />)
    })
    expect(container.querySelector('.cd-acct-n')!.textContent).toBe('jane@example.com')
    expect(container.querySelector('[data-testid="harness-model"]')!.textContent).toContain('Opus 5.6')
    expect(container.querySelector('.cd-pct')!.textContent).toBe('61%')
  })
})

describe('the status line part', () => {
  it('draws the strip with the strip\'s own classes: account, context, the two limits, then model, effort, Compact and Restart', async () => {
    const { STRIP_CLASS, STRIP_CONTROL_PILL_CLASS } = await import('../../../src/renderer/components/session-strip-layout')
    await act(async () => {
      root.render(<StatusLinePart label="status" account={{ name: 'jane@example.com', color: '#c071e0' }} figure="380k / 1.0m" contextPercent={38} meters={[{ label: '5h', percent: 12 }, { label: 'Weekly', percent: 31 }]} controls={['Opus 5.6', 'High', 'Compact', 'Restart']} />)
    })
    const strip = container.querySelector('[data-strip]')!
    expect(strip.className.startsWith(STRIP_CLASS)).toBe(true)
    expect(strip.textContent).toContain('jane@example.com')
    expect(strip.textContent).toContain('380k / 1.0m')
    expect(strip.textContent).toContain('38%')
    for (const word of ['5h', '12%', 'Weekly', '31%']) expect(strip.textContent).toContain(word)
    const pills = Array.from(strip.querySelectorAll('[data-setup-pill]'))
    expect(pills.map((p) => p.textContent)).toEqual(['Opus 5.6', 'High', 'Compact', 'Restart'])
    for (const p of pills) expect(p.className).toContain(STRIP_CONTROL_PILL_CLASS)
  })
})
