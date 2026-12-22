// [host] 2.1.3-beta.42 (#853, #851): the run's reading of its screen while a
// turn runs (src/main/providers/codex/session-screen.ts). A text that waits
// for the turn to end gives the run's keys to the ones behind it, and keeps
// its place among those that wait; a second model or permission line takes
// the place of one still waiting; and what may be typed into a turn follows
// the system the run's Codex is on. A real @xterm/headless pane; a fake Codex
// that draws a turn and echoes what it is sent.
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: vi.fn(() => ({})) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))

const screen = await import('../../../src/main/providers/codex/session-screen')
const { Terminal } = await import('@xterm/headless')
const { readXtermScreen } = await import('../../../src/shared/codex-screen')
const { PASTE_START, PASTE_END } = await import('../../../src/main/providers/codex/composer-submit')
const { clampAnsiChunk } = await import('../../../src/main/watchdog/watchdog-manager')

const P = '\u203a'
const DOT = '\u00b7'
const BULLET = '\u2022'
const CLEAR = '\x1b[2J\x1b[H'
const DIM = (s: string): string => `\x1b[2m${s}\x1b[22m`
const FOOTER = `  gpt-5.5 medium ${DOT} C:\\dev\\demo`
const DELETE = '\x1b[3~'
const SID = 'turn2222turn2222turn2222'

/** A fake Codex in a turn until `end()`: it draws what it holds, takes each
 *  write as keys, and submits on Enter. On another machine (`remote`) its
 *  screen is read there, as the session helper's holder gives it. */
function fakeCodex(opts: { running?: boolean; remote?: 'windows' | 'posix' } = {}) {
  const sent: string[] = []
  const submitted: Array<{ text: string; inTurn: boolean }> = []
  let running = opts.running ?? true
  let composer = ''
  const rows = (): string[] => {
    const status = running ? [`${BULLET} Working (2s ${BULLET} esc to interrupt)`] : []
    const row = composer === '' ? `${P} ${DIM('Ask Codex to do anything')}` : `${P} ${composer}`
    if (/^\/[a-z]*$/.test(composer)) return ['  p11', ...status, row, '  /model  choose the model', '  /permissions  choose']
    return ['  p11', ...status, row, FOOTER, ...(running && composer ? ['  tab to queue message'] : [])]
  }
  const title = (): string => (running ? '\u2839 work' : 'work')
  // The holder's own terminal on the other machine.
  const there = new Terminal({ cols: 100, rows: 30, allowProposedApi: true })
  const redraw = (): void => {
    const frame = `${CLEAR}${rows().join('\r\n')}`
    if (opts.remote) there.write(frame)
    else screen.feedCodexScreen(SID, `\x1b]0;${title()}\x07${frame}`)
  }
  const take = (data: string): void => {
    let i = 0
    while (i < data.length) {
      if (data.startsWith(PASTE_START, i)) {
        const end = data.indexOf(PASTE_END, i)
        composer += data.slice(i + PASTE_START.length, end)
        i = end + PASTE_END.length
      } else if (data.startsWith(DELETE, i)) i += DELETE.length
      else if (data[i] === '\r') { if (composer) submitted.push({ text: composer, inTurn: running }); composer = ''; i++ }
      else if (data[i] === '\x7f') { composer = composer.slice(0, -1); i++ }
      else if (data[i] === '\x15') { composer = ''; i++ }
      else composer += data[i++]
    }
  }
  screen.openCodexScreen(SID, {
    cols: 100,
    rows: 30,
    current: () => true,
    clamp: clampAnsiChunk,
    write: (data) => { sent.push(data); take(data); setTimeout(redraw, 10) },
    ...(opts.remote
      ? {
          remote: {
            system: opts.remote,
            models: () => null,
            read: async () => {
              await new Promise<void>((r) => there.write('', r))
              return { cols: 100, rows: 30, cut: false, title: title(), lines: readXtermScreen(there) }
            },
          },
        }
      : {}),
  } as Parameters<typeof screen.openCodexScreen>[1])
  redraw()
  return { sent, submitted, endTurn: () => { running = false; redraw() } }
}

afterEach(() => {
  screen._resetCodexScreensForTest()
})

const drawn = (): Promise<void> => new Promise((r) => setTimeout(r, 40))
const submit = (text: string, opts: Record<string, unknown> = {}) => screen.submitCodexText(SID, text, { readyWaitMs: 4_000, whileWorking: 'take', ...opts })

describe('a text that waits for the turn', () => {
  it('lets one that may go into the turn pass it, and goes once the turn ends', async () => {
    const codex = fakeCodex()
    await drawn()
    let told = 0
    const waiting = submit('after the turn', { whileWorking: 'after', onWaiting: () => { told++ } })
    const into = submit('into the turn')
    expect(await into).toEqual({ delivered: true })
    expect(codex.submitted).toEqual([{ text: 'into the turn', inTurn: true }])
    expect(told).toBe(1)
    codex.endTurn()
    expect(await waiting).toEqual({ delivered: true })
    expect(codex.submitted.at(-1)).toEqual({ text: 'after the turn', inTurn: false })
  }, 20_000)

  it('two that wait go in the order they were sent', async () => {
    const codex = fakeCodex()
    await drawn()
    const first = submit('the first one', { whileWorking: 'after' })
    const second = submit('the second one', { whileWorking: 'after' })
    await new Promise((r) => setTimeout(r, 600))
    codex.endTurn()
    expect([await first, await second]).toEqual([{ delivered: true }, { delivered: true }])
    expect(codex.submitted.map((s) => s.text)).toEqual(['the first one', 'the second one'])
  }, 20_000)

  it('a second model line takes the place of one still waiting; another kind of line does not', async () => {
    const codex = fakeCodex()
    await drawn()
    const opts = { whileWorking: 'after', command: true }
    const first = submit('/model --reasoning=low', opts)
    const other = submit('/permissions :workspace', opts)
    const second = submit('/model --reasoning=high', opts)
    await new Promise((r) => setTimeout(r, 600))
    codex.endTurn()
    expect(await first).toEqual({ delivered: false, reason: 'session-gone' })
    expect([await other, await second]).toEqual([{ delivered: true }, { delivered: true }])
    expect(codex.submitted.map((s) => s.text)).toEqual(['/permissions :workspace', '/model --reasoning=high'])
  }, 20_000)
})

describe('what goes into a turn follows the system the run\'s Codex is on', () => {
  it('on a Windows machine a text with a digit waits for the turn; on another system it goes in', async () => {
    const win = fakeCodex({ remote: 'windows' })
    const waiting = submit('take 2 of them')
    await new Promise((r) => setTimeout(r, 600))
    expect(win.sent).toEqual([])
    win.endTurn()
    expect(await waiting).toEqual({ delivered: true })
    expect(win.submitted).toEqual([{ text: 'take 2 of them', inTurn: false }])
    screen._resetCodexScreensForTest()

    const posix = fakeCodex({ remote: 'posix' })
    expect(await submit('take 2 of them')).toEqual({ delivered: true })
    expect(posix.submitted).toEqual([{ text: 'take 2 of them', inTurn: true }])
  }, 20_000)

  it('on a machine that may draw no busy sign, a prompt that reads ready is typed with the turn\'s care', async () => {
    const posix = fakeCodex({ running: false, remote: 'posix' })
    expect(await submit('carry on')).toEqual({ delivered: true })
    expect(posix.sent[0]).toBe('/')
    screen._resetCodexScreensForTest()
    const win = fakeCodex({ running: false, remote: 'windows' })
    expect(await submit('carry on')).toEqual({ delivered: true })
    expect(win.sent).toEqual(['carry on', '\r'])
  }, 20_000)
})
