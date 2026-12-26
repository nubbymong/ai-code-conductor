// @vitest-environment jsdom
//
// The Feature Guide's button goes to the thing itself (2.1.3-beta.45, GUIDE45).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openReal, selectorOf, stopRing, RING_MS } from '../../../src/renderer/guide/opens'
import { GUIDE_NAMES, GUIDE_WALKS } from '../../../src/shared/guide'
import { useSentinelStore } from '../../../src/renderer/stores/sentinelStore'
import { useSessionStore, type Session } from '../../../src/renderer/stores/sessionStore'
import { GO_TO_SESSION_EVENT } from '../../../src/renderer/lib/goToSession'

const pressed: string[] = []
const sent: { type: string; detail: unknown }[] = []
const focus = vi.fn()
const note = (e: Event) => sent.push({ type: e.type, detail: (e as CustomEvent).detail })

const add = (html: string) => {
  const box = document.createElement('div')
  box.innerHTML = html
  document.body.appendChild(box)
  box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => pressed.push(b.getAttribute('data-testid') ?? b.getAttribute('data-tour') ?? b.title)))
}
const sessions = (list: Partial<Session>[], activeSessionId: string | null) => useSessionStore.setState({ sessions: list as Session[], activeSessionId })
const found = () => document.querySelector<HTMLElement>('[data-testid="guide-found"]')

beforeEach(() => {
  vi.useFakeTimers()
  pressed.length = 0
  sent.length = 0
  focus.mockClear()
  // jsdom lays nothing out: a part is shown unless it stands under [hidden].
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.closest('[hidden]') ? [] : [{}]) as unknown as DOMRectList
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const at = Number(this.getAttribute('data-at') ?? 100)
    return { left: at, top: 40, width: 60, height: 20, right: at + 60, bottom: 60, x: at, y: 40, toJSON: () => ({}) } as DOMRect
  })
  window.addEventListener('app:openSettings', note)
  window.addEventListener(GO_TO_SESSION_EVENT, note)
  sessions([], null)
  useSentinelStore.setState({ panelOpen: false })
})

afterEach(() => {
  stopRing()
  window.removeEventListener('app:openSettings', note)
  window.removeEventListener(GO_TO_SESSION_EVENT, note)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('a page, a Settings tab and a small window', () => {
  it('a page opens by its rail button', () => {
    add('<button data-tour="nav-memory">Memory</button>')
    openReal({ page: 'memory' }, focus)
    expect(pressed).toEqual(['nav-memory'])
    expect(sent).toEqual([])
  })

  it('Transcripts with logging off opens the switch for it', () => {
    add('<button data-tour="nav-logs" aria-disabled="true">Transcripts</button>')
    openReal({ page: 'logs' }, focus)
    expect(pressed).toEqual([])
    expect(sent).toEqual([{ type: 'app:openSettings', detail: { tab: 'general', section: 'logs' } }])
  })

  it('a Settings tab is asked for by name', () => {
    openReal({ settings: 'accounts' }, focus)
    expect(sent).toEqual([{ type: 'app:openSettings', detail: { tab: 'accounts' } }])
  })

  it('Sentinel opens, and Services is pressed only while shut', () => {
    openReal({ popover: 'sentinel' }, focus)
    expect(useSentinelStore.getState().panelOpen).toBe(true)
    add('<button data-testid="status-bar-services" aria-expanded="false">Services</button>')
    openReal({ popover: 'services' }, focus)
    expect(pressed).toEqual(['status-bar-services'])
    document.querySelector('[data-testid="status-bar-services"]')!.setAttribute('aria-expanded', 'true')
    openReal({ popover: 'services' }, focus)
    expect(pressed).toEqual(['status-bar-services'])
  })

  it('the question goes to the guide own field', () => {
    openReal({ ask: true }, focus)
    expect(focus).toHaveBeenCalledTimes(1)
  })
})

describe('a part of the left panel', () => {
  it('shows a hidden panel, brings the list forward and rings the part for three seconds', () => {
    add('<button title="Show sidebar"></button>')
    document.querySelector('[title="Show sidebar"]')!.addEventListener('click', () => add('<button role="tab" data-testid="panel-tab-saved" data-at="12">Saved</button>'))
    openReal({ sidebar: { testid: 'panel-tab-saved' } }, focus)
    expect(pressed).toEqual(['Show sidebar'])
    expect(found()).toBeNull()
    vi.advanceTimersByTime(100)
    expect(pressed).toEqual(['Show sidebar', 'panel-tab-saved'])
    expect(found()!.style.left).toBe('8px')
    expect(found()!.style.width).toBe('68px')
    expect(found()!.getAttribute('aria-hidden')).toBe('true')
    vi.advanceTimersByTime(RING_MS - 100)
    expect(found()).not.toBeNull()
    vi.advanceTimersByTime(200)
    expect(found()).toBeNull()
  })

  it('a part that is not a tab is ringed and not pressed', () => {
    add('<button data-testid="new-button">New</button>')
    openReal({ sidebar: { testid: 'new-button' } }, focus)
    vi.advanceTimersByTime(100)
    expect(pressed).toEqual([])
    expect(found()).not.toBeNull()
  })

  it('one ring at a time', () => {
    add('<button data-testid="new-button">New</button><button data-ux-id="sidebar-tip-pill" data-at="300">Tip</button>')
    openReal({ sidebar: { testid: 'new-button' } }, focus)
    vi.advanceTimersByTime(100)
    openReal({ sidebar: { uxid: 'sidebar-tip-pill' } }, focus)
    vi.advanceTimersByTime(100)
    expect(document.querySelectorAll('[data-testid="guide-found"]')).toHaveLength(1)
    expect(found()!.style.left).toBe('296px')
  })

  it('a part that never shows leaves no ring', () => {
    openReal({ sidebar: { uxid: 'sidebar-tip-pill' } }, focus)
    vi.advanceTimersByTime(10_000)
    expect(found()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a part of a session', () => {
  it('brings the session in front forward and rings the part of the one shown', () => {
    sessions([{ id: 'a' }, { id: 'b' }], 'b')
    add('<div hidden><button data-testid="canvas-button" data-at="1"></button></div><button data-testid="canvas-button" data-at="200"></button>')
    openReal({ session: { testid: 'canvas-button' } }, focus)
    expect(sent).toEqual([{ type: GO_TO_SESSION_EVENT, detail: { sessionId: 'b', partner: false } }])
    vi.advanceTimersByTime(100)
    expect(found()!.style.left).toBe('196px')
    expect(pressed).toEqual([])
  })

  it('a wrapper with no box of its own rings what it holds', () => {
    sessions([{ id: 'a' }], 'a')
    add('<span data-testid="core-tool-snap" data-wrapper><button data-at="80">Snap</button></span>')
    const rects = vi.mocked(Element.prototype.getClientRects).getMockImplementation()!
    vi.mocked(Element.prototype.getClientRects).mockImplementation(function (this: Element) {
      return (this.hasAttribute('data-wrapper') ? [] : rects.call(this)) as unknown as DOMRectList
    })
    openReal({ session: { testid: 'core-tool-snap' } }, focus)
    vi.advanceTimersByTime(100)
    expect(found()!.style.left).toBe('76px')
  })

  it('a plain terminal in front gives way to a session with an assistant', () => {
    sessions([{ id: 'a' }, { id: 'shell', shellOnly: true }], 'shell')
    openReal({ session: { testid: 'strip-restart' } }, focus)
    expect(sent.map((e) => (e.detail as { sessionId: string }).sessionId)).toEqual(['a'])
  })

  it('a part that arrives late is ringed when it arrives', () => {
    sessions([{ id: 'a' }], 'a')
    openReal({ session: { testid: 'session-group-github' } }, focus)
    vi.advanceTimersByTime(400)
    expect(found()).toBeNull()
    add('<div data-testid="session-group-github"></div>')
    vi.advanceTimersByTime(100)
    expect(found()).not.toBeNull()
  })

  it('the terminal itself', () => {
    sessions([{ id: 'a' }], null)
    add('<div class="xterm" data-at="50"></div>')
    openReal({ session: 'terminal' }, focus)
    vi.advanceTimersByTime(100)
    expect(found()!.style.left).toBe('46px')
  })

  it('with no session the button goes to New', () => {
    add('<button data-testid="new-button" data-at="30">New</button>')
    openReal({ session: { testid: 'canvas-button' } }, focus)
    vi.advanceTimersByTime(100)
    expect(sent).toEqual([])
    expect(found()!.style.left).toBe('26px')
    expect(pressed).toEqual([])
  })
})

describe('the 32 buttons', () => {
  const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')

  it.each([...GUIDE_NAMES])('%s goes somewhere the app has', (name) => {
    const { label, opens } = GUIDE_WALKS[name].button
    expect(label.length).toBeGreaterThan(0)
    if ('page' in opens) expect(read('src/renderer/components/sidebar/SidebarNav.tsx')).toContain(`view: '${opens.page}'`)
    else if ('settings' in opens) expect(read('src/renderer/components/SettingsPage.tsx')).toContain(`{ id: '${opens.settings}', label:`)
    else if ('popover' in opens) expect(['sentinel', 'services']).toContain(opens.popover)
    else if ('ask' in opens) expect(name).toBe('ask')
    else {
      const part = 'sidebar' in opens ? opens.sidebar : opens.session
      if (part === 'terminal') return
      const id = part.testid ?? part.uxid ?? part.tour
      expect(selectorOf(part), `${name}: no way to find its part`).toContain(id)
      // The command bar's own tools are named by the tool.
      const made = id!.startsWith('core-tool-') ? 'core-tool-${tool}' : id
      expect(read(part.file!), `${name}: ${part.file} draws no ${id}`).toContain(made)
    }
  })
})
