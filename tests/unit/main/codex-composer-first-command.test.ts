// [host] 2.1.3-beta.42 (#853): the promises the window's own typing into Codex
// held, kept by the one rule main types by since that typing was removed
// (src/main/providers/codex/composer-submit.ts): a launch's command for the
// first prompt (a Plan mode launch's /plan) is typed again when Codex's
// start-up row came up under it, a command that was not sent is erased, and
// keys the user pressed that are drawn late are never erased with it. A
// simulated Codex: a command's popup stands in the footer's place, and a
// status row may stand directly above the prompt box.
import { describe, it, expect } from 'vitest'
import { submitToCodexComposer, TAKE_BACK_KEY, SUBMIT_EXACT_CONFIRM_MS, type ComposerSubmitDeps } from '../../../src/main/providers/codex/composer-submit'
import { typeLaunchFirstCommand } from '../../../src/main/session-input/first-command'
import type { PlanModeWhy } from '../../../src/shared/types'
import type { ScreenLine } from '../../../src/shared/codex-screen'

const P = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const BULLET = String.fromCharCode(0x2022)
const ENTER = '\r'
const plain = (text: string): ScreenLine => ({ text, typed: text })
const BOOTING = `${BULLET} Booting MCP server: conductor (0s ${BULLET} esc to interrupt)`
const WORKING = `${BULLET} Working (2s ${BULLET} esc to interrupt)`

interface Options {
  /** A status row shows for `ms` from each of the first `times` writes of the text. */
  row?: { text: string; ms: number; times: number }
  /** The window title spins until then (Codex spins it as it starts). */
  spinUntil?: number
  /** The user's own keys are drawn this long after the text was written. */
  lateKeys?: { after: number; text: string }
  /** The user presses Enter just as the app's first take-back key goes. */
  entersBeforeTakeBack?: boolean
  /** The take-back's key clears nothing. */
  ignoresTakeBack?: boolean
  /** A command question of Codex's is up once the wait for the text to be confirmed is over, before the take-back looks. */
  asksOnceConfirmWaitIsOver?: boolean
}

function codex(o: Options = {}) {
  let t = 0
  let composer = ''
  let rowUntil = 0
  let typedAt = Number.POSITIVE_INFINITY
  let texts = 0
  let late = false
  /** The user's own key writes, as main counts them. */
  let userKeys = 0
  let pending: Array<{ at: number; run: () => void }> = []
  const writes: string[] = []
  const sent: string[] = []
  let asked = false
  const settle = (): void => {
    const due = pending.filter((p) => p.at <= t)
    pending = pending.filter((p) => p.at > t)
    for (const p of due) p.run()
    if (o.lateKeys && !late && t >= typedAt + o.lateKeys.after) { late = true; composer += o.lateKeys.text }
  }
  const readScreen = (): ScreenLine[] => {
    settle()
    if (asked) return [plain('  Would you like to run the following command?'), plain(`${P} 1. Yes, proceed`), plain('  2. No')]
    // This read is the confirm wait's last; the question is on the next one.
    if (o.asksOnceConfirmWaitIsOver && t >= typedAt + SUBMIT_EXACT_CONFIRM_MS) asked = true
    const status = o.row && t < rowUntil ? [plain(o.row.text)] : []
    const box = composer === '' ? { text: `${P} Ask Codex to do anything`, typed: P } : plain(`${P} ${composer}`)
    const under = composer.startsWith('/') ? [plain('  /plan  switch to Plan mode')] : [plain(`  gpt-5.5 medium ${DOT} /tmp/work`)]
    return [plain('  p11 reply'), ...status, box, ...under]
  }
  const deps: ComposerSubmitDeps = {
    readScreen,
    readTitle: () => (o.spinUntil !== undefined && t < o.spinUntil ? `${String.fromCharCode(0x2839)} work` : 'work'),
    size: () => ({ cols: 120, rows: 36 }),
    write: (data) => {
      settle()
      writes.push(data)
      if (o.entersBeforeTakeBack && data === TAKE_BACK_KEY && userKeys === 0) { userKeys++; if (composer !== '') { sent.push(composer); composer = '' } }
      if (data !== ENTER && data !== TAKE_BACK_KEY) {
        typedAt = t
        if (o.row && texts++ < o.row.times) rowUntil = t + o.row.ms
      }
      pending.push({
        at: t + 50,
        run: () => {
          if (data === TAKE_BACK_KEY) { if (!o.ignoresTakeBack) composer = '' }
          else if (data === ENTER) { sent.push(composer); composer = '' } else composer += data
        },
      })
    },
    live: () => true,
    userKeys: () => userKeys,
    now: () => t,
    sleep: async (ms) => { t += Math.max(0, ms) },
  }
  return { deps, writes, sent, get composer() { settle(); return composer } }
}

const first = (s: ReturnType<typeof codex>) => submitToCodexComposer('/plan', s.deps, { readyWaitMs: 120_000, command: true, explain: true, firstReady: { interrupted: () => {} } })

describe("a launch's command for the first prompt, with Codex's start-up row coming up under it", () => {
  it('is erased and typed again at the next ready prompt, then sent once', async () => {
    const s = codex({ row: { text: BOOTING, ms: 9_000, times: 1 } })
    expect(await first(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/plan', TAKE_BACK_KEY, '/plan', ENTER])
    expect(s.sent).toEqual(['/plan'])
  })

  it('at every try: given up after four, nothing left typed, and said to be starting', async () => {
    const s = codex({ row: { text: BOOTING, ms: 9_000, times: 99 } })
    expect(await first(s)).toEqual({ delivered: false, reason: 'not-drawn', why: 'starting' })
    expect(s.writes).toEqual(Array(4).fill(['/plan', TAKE_BACK_KEY]).flat())
    expect(s.composer).toBe('')
    expect(s.sent).toEqual([])
  })

  it('the user presses Enter as it is erased: sent once, never typed again', async () => {
    const s = codex({ row: { text: BOOTING, ms: 9_000, times: 1 }, entersBeforeTakeBack: true })
    expect((await first(s)).delivered).toBe(false)
    expect(s.writes).toEqual(['/plan', TAKE_BACK_KEY])
    expect(s.sent).toEqual(['/plan'])
  })

  it('a title that spins as Codex starts is waited out: /plan goes once it stops', async () => {
    const s = codex({ spinUntil: 4_000 })
    expect(await first(s)).toEqual({ delivered: true })
    expect(s.writes).toEqual(['/plan', ENTER])
    expect(s.deps.now()).toBeGreaterThanOrEqual(4_000)
  })

  it('a command from the status strip is not typed again by itself', async () => {
    const s = codex({ row: { text: BOOTING, ms: 9_000, times: 1 } })
    expect((await submitToCodexComposer('/plan', s.deps, { readyWaitMs: 2_000, command: true })).delivered).toBe(false)
    expect(s.writes).toEqual(['/plan', TAKE_BACK_KEY])
  })
})

describe('a command that was not sent', () => {
  it('a turn that starts as it is typed: its Enter is withheld and it is erased', async () => {
    const s = codex({ row: { text: WORKING, ms: 60_000, times: 1 } })
    expect((await submitToCodexComposer('/compact', s.deps, { readyWaitMs: 2_000, command: true })).delivered).toBe(false)
    expect(s.writes).toEqual(['/compact', TAKE_BACK_KEY])
    expect(s.composer).toBe('')
    expect(s.sent).toEqual([])
  })

  it('keys the user pressed, drawn after the take-back\'s first look, are not erased with it', async () => {
    const s = codex({ row: { text: WORKING, ms: 60_000, times: 1 }, lateKeys: { after: SUBMIT_EXACT_CONFIRM_MS + 50, text: ' now' } })
    expect((await submitToCodexComposer('carry on', s.deps, { readyWaitMs: 2_000 })).delivered).toBe(false)
    expect(s.writes).toEqual(['carry on'])
    expect(s.composer).toBe('carry on now')
  })
})

/** What the tab's Plan mode note is told when the launch's /plan goes to this screen. */
async function noteFor(s: ReturnType<typeof codex>): Promise<PlanModeWhy[]> {
  const told: PlanModeWhy[] = []
  await new Promise<void>((over) => {
    typeLaunchFirstCommand({
      sessionId: 's', command: '/plan', current: () => true, log: () => over(),
      window: { isDestroyed: () => false, webContents: { send: (_channel, why) => { told.push(why) } } },
      type: (_id, command, opts) => submitToCodexComposer(command, s.deps, { readyWaitMs: opts.readyWaitMs, stillWanted: opts.stillWanted, command: true, explain: true, firstReady: { interrupted: opts.interrupted } }),
    })
  })
  return told
}

describe("why the tab says Plan mode is not on", () => {
  it('the user typed beside /plan: it was the user\'s typing', async () => {
    const s = codex({ lateKeys: { after: 80, text: 'x' } })
    expect(await noteFor(s)).toEqual(['interrupted'])
    expect(s.composer).toBe('/planx')
  })

  it('a turn started under /plan: it was the turn', async () => {
    const s = codex({ row: { text: WORKING, ms: 60_000, times: 1 } })
    expect(await noteFor(s)).toEqual(['interrupted'])
    expect(s.writes).toEqual(['/plan', TAKE_BACK_KEY])
  })

  it('the start-up row, then the user\'s typing: it was the user\'s typing, and /plan is not typed again', async () => {
    const s = codex({ row: { text: BOOTING, ms: 9_000, times: 1 }, lateKeys: { after: 80, text: ' hi' } })
    expect(await noteFor(s)).toEqual(['interrupted'])
    expect(s.writes).toEqual(['/plan'])
  })

  it('the user pressed Enter as it was erased: it was the user', async () => {
    const s = codex({ row: { text: BOOTING, ms: 9_000, times: 1 }, entersBeforeTakeBack: true })
    expect(await noteFor(s)).toEqual(['interrupted'])
  })

  it('a turn started under /plan, then a question of Codex\'s before it is erased: it was the question', async () => {
    const s = codex({ row: { text: WORKING, ms: 60_000, times: 1 }, asksOnceConfirmWaitIsOver: true })
    expect(await noteFor(s)).toEqual(['blocked'])
    expect(s.writes).toEqual(['/plan'])
  })

  it('still starting at every try: said so', async () => {
    const s = codex({ row: { text: BOOTING, ms: 9_000, times: 99 } })
    expect(await noteFor(s)).toEqual(['starting'])
  })

  it('under the start-up row but never seen cleared: not said to be starting', async () => {
    const s = codex({ row: { text: BOOTING, ms: 9_000, times: 99 }, ignoresTakeBack: true })
    expect(await noteFor(s)).toEqual(['unreadable'])
    expect(s.writes).toEqual(['/plan', TAKE_BACK_KEY])
  })
})
