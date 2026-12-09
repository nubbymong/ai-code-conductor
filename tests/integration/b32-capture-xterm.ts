/**
 * Fact F11's terminal half (plan 2.1.3-beta.32, section 3.8): the app's own
 * xterm (@xterm/xterm, as TerminalView makes it: no linkHandler option) fed a
 * recorded sign-in tab, in jsdom, with the app's own link finder loaded the
 * way TerminalView loads it (WebLinksAddon, its links passed through
 * decorateTerminalLinks, the open recorded instead of sent to main). It
 * reads which links each of xterm's two link providers gives on the rows
 * asked for (the one for links the CLI marks itself, OSC 8, registered by
 * xterm first; the app's finder second), then clicks cells with the mouse,
 * as a user does (mousemove, mousedown and mouseup on the terminal's screen),
 * and records what the click did: xterm's confirm question, the app's open,
 * or nothing. Only under vitest's jsdom environment; the cell is measured as
 * 9 by 17 as tests/unit/renderer/terminal-live-button-xterm.test.ts does.
 */
import { Terminal, type ILink, type ILinkProvider } from '@xterm/xterm'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { decorateTerminalLinks } from '../../src/renderer/components/terminal/terminalLinks'

export interface LinkSeen { by: 'marked' | 'app'; row: number; startCol: number; endRow: number; endCol: number; text: string }
export interface ClickSeen { row: number; col: number; outcome: 'confirm' | 'app-open' | 'nothing'; uri?: string; question?: string; via: 'mouse' | 'activate' }

type Restore = () => void
function stub(proto: object, key: string, value: PropertyDescriptor, undo: Restore[]): void {
  const was = Object.getOwnPropertyDescriptor(proto, key)
  Object.defineProperty(proto, key, { configurable: true, ...value })
  undo.push(() => { if (was) Object.defineProperty(proto, key, was); else delete (proto as Record<string, unknown>)[key] })
}

/** xterm in jsdom: a 9x17 cell, no canvas, a matchMedia. */
function domStubs(): Restore {
  const undo: Restore[] = []
  stub(HTMLElement.prototype, 'offsetWidth', { get: () => 9 * 32 }, undo)
  stub(HTMLElement.prototype, 'offsetHeight', { get: () => 17 }, undo)
  stub(HTMLCanvasElement.prototype, 'getContext', { value: () => null, writable: true }, undo)
  if (!window.matchMedia) stub(window, 'matchMedia', { value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }), writable: true }, undo)
  return () => { for (const u of undo.reverse()) u() }
}

const write = (term: Terminal, s: string) => new Promise<void>((done) => term.write(s, done))
const frame = () => new Promise<void>((done) => setTimeout(done, 40))

/**
 * The links on `scanRows` (buffer lines, from 0) and what a click on each of
 * `targets` (a buffer line and a column, from 0) does.
 */
export async function linkProbe(chunks: { text: string }[], cols: number, rows: number, scanRows: number[], targets: { row: number; col: number }[]): Promise<{ links: LinkSeen[]; clicks: ClickSeen[]; providers: number }> {
  const restore = domStubs()
  const host = document.createElement('div')
  document.body.appendChild(host)
  const term = new Terminal({ cols, rows, scrollback: 1000, allowProposedApi: true })
  const opened: string[] = []
  const asked: string[] = []
  const g = globalThis as unknown as { confirm?: (m?: string) => boolean }
  const confirmWas = g.confirm
  const winConfirmWas = window.confirm
  const confirm = (m?: string) => { asked.push(String(m)); return false }
  try {
    term.open(host)
    for (const c of chunks) await write(term, c.text)
    // The app's finder, as TerminalView loads it.
    const originalRegister = term.registerLinkProvider.bind(term)
    ;(term as unknown as { registerLinkProvider: (p: ILinkProvider) => { dispose(): void } }).registerLinkProvider = (provider: ILinkProvider) => originalRegister({
      provideLinks: (y, cb) => provider.provideLinks(y, (links) => cb(decorateTerminalLinks(links, { open: (uri) => { opened.push(uri) }, onHover: () => {}, onLeave: () => {} }))),
    })
    term.loadAddon(new WebLinksAddon())
    ;(term as unknown as { registerLinkProvider: typeof originalRegister }).registerLinkProvider = originalRegister
    await frame()
    const providers = (term as unknown as { _core: { _linkProviderService: { linkProviders: ILinkProvider[] } } })._core._linkProviderService.linkProviders
    const found = new Map<string, { link: ILink; by: 'marked' | 'app'; index: number }>()
    const links: LinkSeen[] = []
    for (const y of scanRows) {
      providers.forEach((p, index) => {
        p.provideLinks(y + 1, (got) => {
          for (const l of got ?? []) {
            const key = `${index}:${l.range.start.y}:${l.range.start.x}:${l.range.end.y}:${l.range.end.x}`
            if (found.has(key)) continue
            const by = index === 0 ? 'marked' : 'app'
            found.set(key, { link: l, by, index })
            links.push({ by, row: l.range.start.y - 1, startCol: l.range.start.x - 1, endRow: l.range.end.y - 1, endCol: l.range.end.x - 1, text: l.text })
          }
        })
      })
    }
    g.confirm = confirm
    window.confirm = confirm
    const screen = host.querySelector('.xterm-screen') as HTMLElement
    screen.style.padding = '0px'
    const dims = (term as unknown as { _core: { _renderService: { dimensions: { css: { cell: { width: number; height: number } } } } } })._core._renderService.dimensions.css.cell
    const clicks: ClickSeen[] = []
    for (const target of targets) {
      term.scrollToLine(Math.max(0, Math.min(target.row, term.buffer.active.baseY)))
      await frame()
      const r = target.row - term.buffer.active.viewportY
      const at = { clientX: target.col * dims.width + dims.width / 2, clientY: r * dims.height + dims.height / 2, button: 0, bubbles: true }
      const before = { o: opened.length, a: asked.length }
      for (const type of ['mousemove', 'mousedown', 'mouseup']) screen.dispatchEvent(new MouseEvent(type, at))
      await frame()
      let via: 'mouse' | 'activate' = 'mouse'
      if (opened.length === before.o && asked.length === before.a) {
        // The mouse did not reach a link: the link xterm would take there (the first provider's that has one), activated as its click would.
        const hit = [...found.values()].filter(({ link }) => {
          const { start, end } = link.range
          const y = target.row + 1
          const x = target.col + 1
          if (y < start.y || y > end.y) return false
          if (y === start.y && x < start.x) return false
          if (y === end.y && x > end.x) return false
          return true
        }).sort((a, b) => a.index - b.index)[0]
        if (hit) { via = 'activate'; hit.link.activate(new MouseEvent('mouseup', { button: 0 }), hit.link.text); await frame() }
      }
      if (asked.length > before.a) clicks.push({ ...target, outcome: 'confirm', question: asked[asked.length - 1], via })
      else if (opened.length > before.o) clicks.push({ ...target, outcome: 'app-open', uri: opened[opened.length - 1], via })
      else clicks.push({ ...target, outcome: 'nothing', via })
    }
    return { links, clicks, providers: providers.length }
  } finally {
    g.confirm = confirmWas
    window.confirm = winConfirmWas
    term.dispose()
    host.remove()
    restore()
  }
}
