// tests/unit/main/watchdog/watchdog-restart.test.ts
//
// Restart in Services keeps the picture of each session's screen and starts its
// watcher afresh (2.1.3-beta.45). Run with the real session watcher, the real
// patterns and the real headless pane: after a Restart the new watcher reads
// the screen the session shows, as the old one did, so its send gate answers as
// before and a notice already on screen gets a new wait.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

const H = vi.hoisted(() => ({
  hook: null as null | ((e: { sessionId: string; event: string; payload: Record<string, unknown> }) => void),
  logs: [] as string[],
}))
vi.mock('../../../../src/main/config-manager', () => ({ readConfig: () => ({ watchdog: { enabled: true } }) }))
vi.mock('../../../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { H.logs.push(m) },
  logWarn: (m: string) => { H.logs.push(m) },
  logError: (m: string) => { H.logs.push(m) },
}))
vi.mock('../../../../src/main/session-signals/hooks', () => ({
  onHookEvent: (cb: typeof H.hook) => { H.hook = cb; return () => { H.hook = null } },
}))

const { WatchdogManager } = await import('../../../../src/main/watchdog/watchdog-manager')
type Manager = InstanceType<typeof WatchdogManager>

const SENT = ['continue']
const DRAFT_HELD = /Retry deferred: the input box carries the user's unsubmitted draft/
const MENU_HELD = /Retry deferred: an interactive menu\/prompt is open/

const CLEAR = '\x1b[2J\x1b[H'
const paintRows = (rows: string[]): string => CLEAR + rows.join('\r\n')
const RULE = '\u2500'.repeat(60)
const CARET = '\u276f'
/** A Claude Code screen: what was said, then the input box and its footer. */
const claudeScreen = (above: string[], input: string): string =>
  paintRows([...above, '', RULE, `${CARET} ${input}`, RULE, '  ? for shortcuts'])
/** A question of Claude Code's that takes keys, in the input's place. */
const PERMISSION_MENU = paintRows([
  '\u25cf Bash(npm run build)',
  '',
  RULE,
  ' Bash command',
  '',
  '   npm run build',
  '',
  ' Do you want to proceed?',
  ` ${CARET} 1. Yes`,
  '   2. Yes, and do not ask again for npm commands',
  '   3. No, and tell Claude what to do differently (esc)',
])

let manager: Manager
let sent: string[]

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.parse('2026-12-27T10:00:00Z'))
  H.logs = []
  sent = []
  // The wait of an overload is spread by up to 15% either way: none here, so it
  // is 30 s, then 60 s, and every run sees the same retries.
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  manager = new WatchdogManager({
    getWindow: () => null,
    isSessionAlive: () => true,
    send: (_id, text) => { sent.push(text) },
    getStalls: () => 0,
  })
})
afterEach(() => {
  manager.disposeAll()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Output of the session, parsed by the pane and read by the watcher. */
async function draw(data: string): Promise<void> {
  manager.feedData('s1', data)
  await vi.advanceTimersByTimeAsync(300)
}
/** The hook event Claude Code sends when a turn fails on an overloaded API. */
const turnFailed = (): void => H.hook!({ sessionId: 's1', event: 'StopFailure', payload: { error: 'overloaded' } })
/** Past the first wait of an overload (30 s) and the shared tick, and short of
 *  a second retry (60 s more). */
const pastTheWait = () => vi.advanceTimersByTimeAsync(60_000)

describe.each([false, true])('a failed turn, with Restart before it: %s', (restart) => {
  const maybeRestart = (): void => {
    if (restart) expect(manager.manualRestart('watchdog')).toEqual({ ok: true })
  }

  it('an empty input box gets the retry after its wait', async () => {
    manager.startWatchdog('s1')
    await draw(claudeScreen(['\u25cf Done.'], ''))
    maybeRestart()
    turnFailed()
    await pastTheWait()
    expect(sent).toEqual(SENT)
  })

  it('text waiting in the input box holds the retry', async () => {
    manager.startWatchdog('s1')
    await draw(claudeScreen(['\u25cf Done.'], 'please also update the notes'))
    maybeRestart()
    turnFailed()
    await pastTheWait()
    expect(sent).toEqual([])
    expect(H.logs.some((m) => DRAFT_HELD.test(m))).toBe(true)
  })

  it('an open permission question holds the retry', async () => {
    manager.startWatchdog('s1')
    await draw(PERMISSION_MENU)
    maybeRestart()
    turnFailed()
    await pastTheWait()
    expect(sent).toEqual([])
    expect(H.logs.some((m) => MENU_HELD.test(m))).toBe(true)
  })

  it('the recorded run of Claude Code 2.1.332, with a prompt typed and not yet sent, holds the retry', async () => {
    interface Recording { cols: number; rows: number; chunks: Array<{ t: number; hex: string }> }
    const rec: Recording = JSON.parse(
      readFileSync(resolve(__dirname, '../../../fixtures/b32-capture/linux-x64/f13-claude-120.json'), 'utf8'),
    )
    // The second prompt is typed at 169903 ms and sent with Enter at 170603 ms.
    const decoder = new StringDecoder('utf8')
    manager.startWatchdog('s1', { cols: rec.cols, rows: rec.rows })
    for (const c of rec.chunks) {
      if (c.t >= 170_603) break
      manager.feedData('s1', decoder.write(Buffer.from(c.hex, 'hex')))
    }
    await vi.advanceTimersByTimeAsync(1_000)
    maybeRestart()
    turnFailed()
    await pastTheWait()
    expect(sent).toEqual([])
    expect(H.logs.some((m) => DRAFT_HELD.test(m))).toBe(true)
  })
})

describe('Restart with a notice already on screen', () => {
  it('reads it once more and sends the retry after its wait, with nothing more drawn', async () => {
    manager.startWatchdog('s1')
    await draw(claudeScreen(['\u25cf API Error: 529 overloaded_error'], ''))
    manager.manualRestart('watchdog')
    await pastTheWait()
    expect(sent).toEqual(SENT)
    expect(manager.getStates()[0].status).toBe('overload')
  })
})

describe('Restart of a Codex session', () => {
  const SPINNING = '\x1b]0;\u280b demo\x07'
  const AT_REST = '\x1b]0;demo\x07'
  const codexScreen = paintRows([
    '',
    '\u25a0 stream disconnected before completion: Connection reset',
    '',
    '\u203a \x1b[2mAsk Codex to do anything\x1b[22m',
    '',
    '  gpt-6-astra low \u00b7 ~/work',
  ])

  it('keeps the window title: a turn it shows as running holds the retry, until a title at rest', async () => {
    manager.startWatchdog('s1', { provider: 'codex', ssh: false, shellOnly: false, cols: 140, rows: 20 })
    await draw(codexScreen + SPINNING)
    manager.manualRestart('watchdog')
    await pastTheWait()
    expect(sent).toEqual([])
    expect(H.logs.some((m) => MENU_HELD.test(m))).toBe(true)
    // A title set after the Restart reaches the new watcher: the retry, held
    // until then, goes at its next check (30 s at most, and the shared tick).
    await draw(AT_REST)
    await vi.advanceTimersByTimeAsync(36_000)
    expect(sent).toEqual(SENT)
  })
})
