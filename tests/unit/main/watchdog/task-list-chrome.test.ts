// tests/unit/main/watchdog/task-list-chrome.test.ts
//
// 2.1.3-beta.32 D52: Claude Code's background task list under the input box is
// furniture to the Watchdog's chrome walk, so a live limit banner above the box
// is still in the window with any number of task rows under it. The screens are
// the beta.32 capture run's own (fact F14, tests/fixtures/b32-capture/
// linux-x64/f13-claude-120.json, Claude Code 2.1.332 at 120x40). What a session
// runs is not read from these rows: its events say it (2.1.3-beta.44).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isRateLimited, contentTail } from '../../../../src/main/watchdog/patterns'

interface Recording { events: Array<{ t: number; ev: string; label?: string; screen?: string }> }
const rec: Recording = JSON.parse(
  readFileSync(resolve(__dirname, '../../../fixtures/b32-capture/linux-x64/f13-claude-120.json'), 'utf8'),
)
function screen(label: string): string {
  const e = rec.events.find((x) => x.label === label && typeof x.screen === 'string')
  if (!e?.screen) throw new Error(`no screen marked ${label} in the recording`)
  return e.screen
}

describe('what a task row is', () => {
  const table: Array<[string, boolean]> = [
    ['  ◯ b32-capture  ▱▱▱  0/1 · 0s · ↓ 11 tokens', true],
    ['  ◯ x2-copying  ▬▬▬▬▬▭▭▭  1/2 · 2h17m · ↓ 657.1k tokens', true],
    ['  ● task-3  ▰▰▰  1/1 · 2m10s · ↓ 11 tokens', true],
    ['  ◯ 5s task', true], // the time opens the row's text
    ['  ◯ 2m 30s', true],
    ['  ◯ task 5s', true],
    ['  ◯ task  0/1 · done 1:46 PM · ↓ 657.1k tokens', false], // no time
    ['  ◯ queued  ▱▱▱  0/1', false],
    ['● Agent "capture agent" finished · 2m 30s', false], // flush-left: content
    ['         ◯ task indented too far for the list  9s', false],
  ]
  it.each(table)('%s: furniture %s', (row, furniture) => {
    expect(contentTail([row], 1).length === 0).toBe(furniture)
  })
  it('the list\'s row for the main session is furniture, though it holds no time', () => {
    expect(contentTail(['  ● main'], 1)).toEqual([])
  })
})

describe('the task list under the box is chrome to the limit check', () => {
  const USAGE_TAIL_LINES = 12
  const banner = ["⚠ You've hit your session limit · resets 3pm (Europe/London)", "  /usage-credits to finish what you're working on."]
  /** The captured screen ("main-turn-ended"): a live banner above the box, and
   *  `n` task rows under it in place of the captured one. */
  function liveBanner(n: number, statusLine = true): string {
    const rows = screen('main-turn-ended').split('\n')
    rows.splice(28, 2, ...banner) // two blank rows above the box's top rule
    rows.pop() // the captured task row
    if (!statusLine) rows.splice(rows.findIndex((r) => r.includes('b32-status')), 1)
    for (let i = 0; i < n; i++) rows.push(`  ◯ task-${i}  ▬▬▬▬▬▭▭▭  1/2 · 2h1${i}m · ↓ 65${i}.1k tokens`)
    return rows.join('\n')
  }

  for (const statusLine of [true, false]) {
    for (const n of [0, 1, 3, 5, 16]) {
      it(`a live banner with ${n} task row(s)${statusLine ? '' : ', no status line'}: read`, () => {
        expect(isRateLimited(liveBanner(n, statusLine), [], USAGE_TAIL_LINES)).toBe(true)
      })
    }
  }

  it('the window ends above the task list, at the last row that is not furniture', () => {
    const lines = liveBanner(5).split('\n')
    expect(contentTail(lines, USAGE_TAIL_LINES).at(-1)).toBe('  b32-status')
  })

  it('a stale banner behind later work stays out, task list or not', () => {
    const rows = screen('main-turn-ended').split('\n')
    rows.splice(14, 2, ...banner)
    for (let r = 17; r < 31; r++) rows[r] = `● Fixed step ${r} of the refactor.`
    rows.pop()
    for (let i = 0; i < 5; i++) rows.push(`  ◯ task-${i}  ▬▬▬▬▬▭▭▭  1/2 · 2h1${i}m · ↓ 65${i}.1k tokens`)
    expect(isRateLimited(rows.join('\n'), [], USAGE_TAIL_LINES)).toBe(false)
  })

  it('a flush-left "●" row with a time is still content', () => {
    const lines = [...banner, '', '● Agent "capture agent" finished · 2m 30s']
    expect(contentTail(lines, 1)).toEqual(['● Agent "capture agent" finished · 2m 30s'])
  })
})
