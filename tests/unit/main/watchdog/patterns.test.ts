import { describe, it, expect } from 'vitest'
import {
  stripAnsi,
  canSendNow,
  isRateLimited,
  findRateLimitMessage,
  isRateLimitOptionsPrompt,
  menuStepsToWaitOption,
  detectOverload,
  overloadMatch,
  detectSafeguard,
  safeguardMatch,
  isWorking,
  isInternalRetry,
  resumedAfterLimit,
  hasActiveMonitors,
  hasClaudeInputChrome,
  contentTailRange,
} from '../../../../src/main/watchdog/patterns'
import * as S from '../../shared/claude-screens'

// Mirrors upstream claude-auto-retry's DEFAULT_OVERLOAD.patterns / DEFAULT_SAFEGUARD.patterns
// (config.js) — colon-form only, so the transient parens-retry form never matches.
const OVERLOAD_PATTERNS = ['API Error:\\s*(429|500|502|503|504|529)\\b', 'overloaded_error', 'temporarily limiting requests']
const SAFEGUARD_PATTERNS = ["safeguards flagged this message", "can't respond to this request with", 'legal/aup']

const TAIL = 12 // matches upstream's RATE_LIMIT_TAIL_LINES usage in the tool-echo suite

describe('stripAnsi', () => {
  it('removes bold/color/cursor CSI codes', () => {
    expect(stripAnsi('\x1b[1mlimit\x1b[0m')).toBe('limit')
    expect(stripAnsi('\x1b[31mred\x1b[0m')).toBe('red')
    expect(stripAnsi('\x1b[2Jhello\x1b[H')).toBe('hello')
  })
  it('leaves plain text unchanged', () => {
    expect(stripAnsi('plain text')).toBe('plain text')
  })
  it('strips private-mode sequences (cursor hide, bracketed paste)', () => {
    expect(stripAnsi('\x1b[?25lhello\x1b[?25h')).toBe('hello')
    expect(stripAnsi('\x1b[?2004htext\x1b[?2004l')).toBe('text')
  })
  it('strips OSC hyperlinks and window titles', () => {
    expect(stripAnsi('\x1b]8;;https://example.com\x1b\\click here\x1b]8;;\x1b\\')).toBe('click here')
    expect(stripAnsi('\x1b]0;My Terminal\x07hello')).toBe('hello')
  })
  it('strips OSC + CSI mixed sequences, preserving rate-limit detection', () => {
    const input = '\x1b]8;;link\x1b\\5-hour limit reached\x1b]8;;\x1b\\ - resets 3pm'
    expect(isRateLimited(input)).toBe(true)
  })
})

describe('isRateLimited — basic banner + reset proximity', () => {
  it('detects "5-hour limit reached" with a reset nearby', () => {
    expect(isRateLimited('5-hour limit reached - resets 3pm')).toBe(true)
  })
  it('detects "You\'ve hit your session limit" (current wording)', () => {
    expect(isRateLimited("You've hit your session limit · resets 4:50pm (Asia/Shanghai)")).toBe(true)
  })
  it('returns false for normal output', () => {
    expect(isRateLimited('I can help you with that code')).toBe(false)
  })
  it('returns false for empty string', () => {
    expect(isRateLimited('')).toBe(false)
  })
  it('does NOT fire on limit text with no reset line nearby (>6 lines apart)', () => {
    expect(isRateLimited('hit your limit\n1\n2\n3\n4\n5\n6\n7\nresets 3pm')).toBe(false)
  })
  it('does NOT fire on limit text with no reset line at all', () => {
    expect(isRateLimited('rate limit information: see docs for details')).toBe(false)
  })
  it('matches custom patterns', () => {
    expect(isRateLimited('custom error xyz', [/custom error/i])).toBe(true)
  })
  it('full scan (tailLines=0, print mode) still detects a single-line banner', () => {
    expect(isRateLimited("You've hit your session limit · resets 3pm (UTC)", [], 0)).toBe(true)
  })
})

describe('isRateLimited — tool-echo masking (#63)', () => {
  const CHROME = [
    '╭──────────────────────────╮',
    '│ >                        │',
    '╰──────────────────────────╯',
    '  ⏵⏵ auto mode on',
    '~/project | opus 4.8 | 47k/200k | v2.1.214',
  ]

  it('does NOT trigger on banner text quoted inside a ● Bash(...) render', () => {
    const pane = [
      '● Bash(grep -c "5-hour limit reached - resets 3pm (UTC)" ~/logs/2026-07-18.log)',
      '  ⎿  3',
      ...CHROME,
    ].join('\n')
    expect(isRateLimited(pane, [], TAIL)).toBe(false)
    expect(findRateLimitMessage(pane)).toBeNull()
  })

  it('control: the same text unquoted at the prompt IS detected', () => {
    const pane = ['5-hour limit reached - resets 3pm (UTC)', ...CHROME].join('\n')
    expect(isRateLimited(pane, [], TAIL)).toBe(true)
    expect(findRateLimitMessage(pane)).toMatch(/resets 3pm/)
  })

  it('a real banner above a small tool render is still detected', () => {
    const pane = [
      "You've hit your session limit · resets 2:10am (Australia/Melbourne)",
      '● Bash(date)',
      '  ⎿  Fri Jul 18',
      ...CHROME,
    ].join('\n')
    expect(isRateLimited(pane, [], TAIL)).toBe(true)
  })

  it('does NOT match quoted overload text in a Bash() line', () => {
    const pane = ['● Bash(grep "API Error: 529 overloaded_error" ~/logs/x.log)', '  ⎿  2', ...CHROME].join('\n')
    expect(detectOverload(pane, OVERLOAD_PATTERNS)).toBe(false)
  })

  it('keeps a tool block masked across a blank line inside it (fix #2)', () => {
    // A spacer row inside the result block must NOT un-mask the quoted error text
    // that follows it — that reset inBlock and read the quote as a live banner.
    const pane = [
      '● Bash(cat ~/logs/x.log)',
      '  ⎿  matched:',
      '',
      '     API Error: 529 overloaded_error',
      ...CHROME,
    ].join('\n')
    expect(detectOverload(pane, OVERLOAD_PATTERNS)).toBe(false)
  })

  it('still detects the same text as a real live banner (not over-masked, fix #2 guard)', () => {
    const pane = ['thinking…', 'API Error: 529 overloaded_error', ...CHROME].join('\n')
    expect(detectOverload(pane, OVERLOAD_PATTERNS)).toBe(true)
  })

  it('does NOT match quoted safeguard text in a Bash() line', () => {
    const pane = [
      '● Bash(grep "safeguards flagged this message" session.log)',
      '  ⎿  API Error: safeguards flagged this message (legal/aup)',
      ...CHROME,
    ].join('\n')
    expect(safeguardMatch(pane, ['safeguards flagged this message'])).toBeNull()
  })

  it('does NOT fire on a tool result taller than the tail window (header outside it)', () => {
    const logLine = (t: string) =>
      `     [2026-07-18 ${t}] Rate limit detected: "5-hour limit reached - resets 3pm (UTC)". Waiting 12600s...`
    const tallToolResult = [
      '● Bash(grep "limit" ~/logs/2026-07-18.log)',
      '  ⎿  [2026-07-18 09:58:01] Monitor started',
      logLine('10:29:37'),
      logLine('11:31:12'),
      logLine('12:33:40'),
      logLine('13:35:02'),
      logLine('14:41:55'),
      logLine('15:44:10'),
      logLine('16:29:37'),
      logLine('16:31:12'),
    ]
    const pane = [...tallToolResult, '', '❯ '].join('\n')
    expect(isRateLimited(pane, [], TAIL)).toBe(false)
  })
})

describe('isRateLimited — chrome-aware tail vs live footer', () => {
  const widget = [
    '  8 tasks (4 done, 1 in progress, 3 open)',
    '  □ a',
    '  □ b',
    '  □ c',
    '  □ d',
    '  □ e',
    '  □ f',
    '  □ g',
    '   … +3 completed',
    '  new task? /clear to save 300k tokens',
  ]
  const banner = "You've hit your session limit · resets 3pm (UTC)"

  it('finds a banner buried behind a task widget + bare input box (tail=12)', () => {
    const bare = ['───────', '❯ ', '───────', '  ⏵⏵ auto mode on']
    expect(isRateLimited([banner, ...widget, ...bare].join('\n'), [], 12)).toBe(true)
  })

  it('finds a banner behind a widget above a BOXED input "│ > │" (tail=12)', () => {
    const boxed = ['╭────────────────────────╮', '│ >                      │', '╰────────────────────────╯', '  ? for shortcuts']
    expect(isRateLimited([banner, ...widget, ...boxed].join('\n'), [], 12)).toBe(true)
  })

  it('does NOT strip a psql unicode-border table, so a stale banner above it stays out', () => {
    const table = [
      '  ⎿  ┌────────┬───────────┐',
      '     │ id     │ name      │',
      '     ├────────┼───────────┤',
      ...Array(10).fill('     │ 0      │ user0     │'),
      '     └────────┴───────────┘',
    ]
    const pane = [banner, '● Bash(psql -c "select * from users limit 8")', ...table, '❯ '].join('\n')
    expect(isRateLimited(pane, [], 12)).toBe(false)
  })

  it('a genuine footer/mode line is chrome — banner behind it is still reachable', () => {
    const pane = [
      "You've hit your session limit · resets 2am (Europe/Zurich)",
      '───────────────────────────────',
      '❯ ',
      '───────────────────────────────',
      '  Opus 4.8 1M | repo@dev | 5h 100% @02:00 | v2.1.201',
      '  ⏵⏵ auto mode on (shift+tab to cycle) · ← for agents',
    ].join('\n')
    expect(isRateLimited(pane, [], 12)).toBe(true)
  })

  it('a LIVE footer ("esc to interrupt") is content, not chrome, and does NOT get stripped away', () => {
    // isWorking must see it even behind a tall chrome stack (proves the footer itself
    // is excluded from CHROME_LINE).
    const pane = [
      '✻ Cogitating… (12s · esc to interrupt)',
      '  10 tasks (2 done, 1 in progress, 7 open)',
      '  □ a',
      '  □ b',
      '  □ c',
      '  □ d',
      '  □ e',
      '  □ f',
      '  □ g',
      '   … +2 completed',
      '  new task? /clear to save 300k tokens',
      '',
      '───────────────',
      '❯ ',
      '───────────────',
      '  Opus 4.8 | repo@dev | v2.1.201',
      '  ⏵⏵ auto mode on (shift+tab to cycle)',
    ].join('\n')
    expect(isWorking(pane)).toBe(true)
  })

  it('a live "Retrying in" footer is content, not chrome — isRateLimited scan still reaches it', () => {
    // Not chrome means it counts against tail budget like any content line; the point is
    // WORKING_PATTERNS exemption keeps it out of CHROME_LINE so isWorking/isRateLimited
    // share the same bottom.
    const pane = 'API Error: 529 Overloaded · Retrying in 5s · attempt 3/10'
    expect(isWorking(pane)).toBe(true)
    expect(isInternalRetry(pane)).toBe(true)
  })
})

describe('findRateLimitMessage', () => {
  it('returns the matching line from multiline input', () => {
    const text = 'Some output\n5-hour limit reached - resets 3pm (Europe/Dublin)\nMore output'
    expect(findRateLimitMessage(text)).toBe('5-hour limit reached - resets 3pm (Europe/Dublin)')
  })
  it('returns null when no match', () => {
    expect(findRateLimitMessage('normal output\nmore output')).toBeNull()
  })
  it('returns the most recent resets line when scrollback has a stale one (bottom-up scan)', () => {
    const text = "You've hit your limit · resets 11:30am (UTC)\nlots of output\nYou've hit your limit · resets 4:30pm (UTC)"
    expect(findRateLimitMessage(text)).toMatch(/4:30pm/)
  })
  it('a fresh quoted line does not steal the message from a real banner (skips masked lines)', () => {
    const CHROME = ['╭──╮', '│ > │', '╰──╯']
    const pane = [
      "You've hit your session limit · resets 2:10am (Australia/Melbourne)",
      '● Bash(grep "old limit - resets 9am (UTC)" log.txt)',
      '  ⎿  1',
      ...CHROME,
    ].join('\n')
    expect(findRateLimitMessage(pane)).toMatch(/resets 2:10am/)
  })
})

describe('overload detection — colon-form vs parens-form anchor', () => {
  it('matches colon-form "API Error: 529"', () => {
    expect(detectOverload('API Error: 529 Overloaded', OVERLOAD_PATTERNS)).toBe(true)
  })
  it('does NOT match the transient parens-retry form', () => {
    expect(detectOverload('API Error (529 {"type":"error"}) · Retrying in 5s · attempt 3/10', OVERLOAD_PATTERNS)).toBe(false)
  })
  it('does NOT match a bare status number with no API Error frame', () => {
    expect(detectOverload('got a 529 back', OVERLOAD_PATTERNS)).toBe(false)
    expect(detectOverload('500 Internal server error · try again', OVERLOAD_PATTERNS)).toBe(false)
  })
  it('does NOT match phrase patterns merely quoted in prose (no API Error nearby)', () => {
    expect(detectOverload('the "temporarily limiting requests" pattern is a built-in signal', OVERLOAD_PATTERNS)).toBe(false)
  })
  it('reports the matched pattern and offending line via overloadMatch', () => {
    const m = overloadMatch('thinking…\nAPI Error: 529 Overloaded', OVERLOAD_PATTERNS)
    expect(m).not.toBeNull()
    expect(m!.line).toBe('API Error: 529 Overloaded')
  })
})

describe('overload detection — raw-line cap prevents reaching a stale error behind tall chrome', () => {
  it('does NOT match an API error buried >20 raw lines up behind a tall chrome widget', () => {
    const pane = [
      'API Error: 529 Overloaded',
      '  20 tasks (0 done, 20 open)',
      ...Array(22).fill('  □ pending task'),
      '───────────────',
      '❯ ',
    ].join('\n')
    expect(detectOverload(pane, OVERLOAD_PATTERNS)).toBe(false)
  })
  it('still matches a terminal API error just above the input box', () => {
    const pane = ['API Error: 529 Overloaded', '───────────────', '❯ ', '───────────────', '  ⏵⏵ auto mode on'].join('\n')
    expect(detectOverload(pane, OVERLOAD_PATTERNS)).toBe(true)
  })
})

// P3.16 (M2): the other assistant's current-turn rule, for Claude Code: only the
// rows below the newest user message in the tail are the current turn.
describe('overload and safeguard detection read only the current turn (P3.16, M2)', () => {
  const PROMPT = String.fromCharCode(0x276f)
  const LINE = String.fromCharCode(0x2500).repeat(41)
  const ERR = `  ${String.fromCharCode(0x23bf)}  API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`
  const box = (draft = ''): string[] => [LINE, `${PROMPT} ${draft}`, LINE, '  accept edits on (shift+tab to cycle)']
  const OK = `${String.fromCharCode(0x25cf)} Done.`

  it('an error above a newer user message is an earlier turn\'s, for either prompt glyph', () => {
    for (const glyph of ['>', PROMPT]) {
      const pane = [`${glyph} task`, ERR, `${glyph} continue`, OK, ...box()].join('\n')
      expect(detectOverload(pane, OVERLOAD_PATTERNS), glyph).toBe(false)
    }
  })
  it('an error below the newest user message is live', () => {
    const pane = ['> task', ERR, '> continue', OK, '> next step', ERR, ...box()].join('\n')
    expect(detectOverload(pane, OVERLOAD_PATTERNS)).toBe(true)
  })
  it('a draft typed in the input box is not a user message: the error above it stays live', () => {
    expect(detectOverload(['> task', ERR, ...box('half a sentence')].join('\n'), OVERLOAD_PATTERNS)).toBe(true)
    expect(detectOverload([`${PROMPT} task`, ERR, ...box('a draft')].join('\n'), OVERLOAD_PATTERNS)).toBe(true)
  })
  it('an indented prompt glyph (a quote, a tool row) is not a user message', () => {
    expect(detectOverload(['> task', ERR, '  > quoted in the answer', ...box()].join('\n'), OVERLOAD_PATTERNS)).toBe(true)
  })
  it('the safeguard flag follows the same rule', () => {
    // Claude Code draws a notice with a result marker (2.1.3-beta.43: a bare indented row right under a message is that
    // message's own text, and masked).
    const FLAG = "  \u23bf  API Error: Fable 5's safeguards flagged this message (https://www.anthropic.com/legal/aup)."
    expect(detectSafeguard([`${PROMPT} task`, FLAG, ...box()].join('\n'), SAFEGUARD_PATTERNS)).toBe(true)
    expect(detectSafeguard([`${PROMPT} task`, FLAG, `${PROMPT} continue`, OK, ...box()].join('\n'), SAFEGUARD_PATTERNS)).toBe(false)
  })
})

describe('safeguard detection — requires a nearby API Error anchor', () => {
  const FLAG = [
    '❯ continue',
    '',
    "● API Error: Fable 5's safeguards flagged this message (https://www.anthropic.com/legal/aup). They may flag safe, normal content as well. Claude Code can't respond to this request with Fable 5.",
    '  Double press esc to edit your last message, or try a different model with /model.',
    '❯ ',
  ].join('\n')

  it('matches the safeguards-flagged render', () => {
    expect(detectSafeguard(FLAG, SAFEGUARD_PATTERNS)).toBe(true)
  })
  it('does NOT fire on the phrases without an API Error render nearby', () => {
    expect(detectSafeguard('see https://www.anthropic.com/legal/aup for the policy', SAFEGUARD_PATTERNS)).toBe(false)
    expect(detectSafeguard("Claude Code can't respond to this request with Opus 4.8.", SAFEGUARD_PATTERNS)).toBe(false)
  })
  it('does NOT fire on the phrase quoted far up in scrollback (tail-anchored)', () => {
    const pane = ['discussing safeguards flagged this message', ...Array(15).fill('● unrelated work'), '❯ '].join('\n')
    expect(detectSafeguard(pane, SAFEGUARD_PATTERNS)).toBe(false)
  })
  it('reports the matched pattern + line via safeguardMatch', () => {
    const m = safeguardMatch(FLAG, SAFEGUARD_PATTERNS)
    expect(m).not.toBeNull()
    expect(m!.pattern).toMatch(/safeguards flagged/)
    expect(m!.line.length).toBeLessThanOrEqual(200)
  })
})

describe('isWorking / isInternalRetry', () => {
  it('detects the working footer', () => {
    expect(isWorking('Cogitating… (esc to interrupt)')).toBe(true)
  })
  it('returns false at an idle prompt', () => {
    expect(isWorking('│ > ')).toBe(false)
  })
  it('treats "Retrying in"/"attempt n/m" as still-working AND as an internal retry', () => {
    expect(isWorking('API Error: 529 Overloaded · Retrying in 5s · attempt 3/10')).toBe(true)
    expect(isInternalRetry('API Error: 529 Overloaded · Retrying in 5s · attempt 3/10')).toBe(true)
  })
  it('does not treat the idle "✻ Brewed for …" spinner as working or internal-retry', () => {
    expect(isWorking('✻ Brewed for 54m 35s\n❯ ')).toBe(false)
    expect(isInternalRetry('✻ Brewed for 54m 35s\n❯ ')).toBe(false)
  })
  it('does not treat a lingering "Backgrounded agent" transcript notice as working', () => {
    const pane = [
      '● Task(build the parser)',
      '  ⎿  Backgrounded agent (↓ to manage · ctrl+o to expand)',
      '● Done. The parser passes all 14 tests.',
      "You've hit your session limit · resets 3pm (Europe/Zurich)",
      '❯ ',
    ].join('\n')
    expect(isWorking(pane)).toBe(false)
  })
})

describe('resumedAfterLimit — order-sensitive', () => {
  it('working text ABOVE the banner is history, not a resume', () => {
    const pane = ['✻ Cogitating… (esc to interrupt)', "You've hit your session limit · resets 3pm (UTC)", '❯ '].join('\n')
    expect(resumedAfterLimit(pane)).toBe(false)
  })
  it('working/content text BELOW the banner counts as resumed', () => {
    const pane = ["You've hit your session limit · resets 3pm (UTC)", '● wrote some code', '✻ Cogitating… (esc to interrupt)'].join(
      '\n',
    )
    expect(resumedAfterLimit(pane)).toBe(true)
  })
  it('falls back to plain isWorking when no banner is in the window', () => {
    expect(resumedAfterLimit('✻ Cogitating… (esc to interrupt)')).toBe(true)
    expect(resumedAfterLimit('❯ ')).toBe(false)
  })
})

describe('interactive rate-limit-options menu', () => {
  const MENU_UPGRADE_FIRST = [
    "You've hit your session limit · resets 6:50pm (Europe/London)",
    '/rate-limit-options',
    'What do you want to do?',
    '❯ 1. Upgrade your plan',
    '  2. Stop and wait for limit to reset',
    'Enter to confirm · Esc to cancel',
  ].join('\n')
  const MENU_WAIT_FIRST = [
    "You've hit your session limit · resets 12:10am (Europe/Dublin)",
    'What do you want to do?',
    '❯ 1. Stop and wait for limit to reset',
    '  2. Upgrade your plan',
    'Enter to confirm · Esc to cancel',
  ].join('\n')

  it('detects the menu regardless of which option is highlighted', () => {
    expect(isRateLimitOptionsPrompt(MENU_UPGRADE_FIRST)).toBe(true)
    expect(isRateLimitOptionsPrompt(MENU_WAIT_FIRST)).toBe(true)
  })
  it('returns false for a plain rate-limit banner with no menu', () => {
    expect(isRateLimitOptionsPrompt("You've hit your limit · resets 3pm (UTC)")).toBe(false)
  })
  it('returns false for normal output containing the question in prose', () => {
    expect(isRateLimitOptionsPrompt('What do you want to do? Build a feature?')).toBe(false)
  })

  it('counts +1 down when "Stop and wait" is one below the cursor', () => {
    expect(menuStepsToWaitOption(MENU_UPGRADE_FIRST)).toBe(1)
  })
  it('counts 0 when "Stop and wait" is already highlighted', () => {
    expect(menuStepsToWaitOption(MENU_WAIT_FIRST)).toBe(0)
  })
  it('counts -1 when "Stop and wait" is above the cursor', () => {
    const text = ['What do you want to do?', '  1. Stop and wait for limit to reset', '❯ 2. Upgrade your plan'].join('\n')
    expect(menuStepsToWaitOption(text)).toBe(-1)
  })
  it('returns null when unreadable: no cursor to anchor on', () => {
    const text = ['What do you want to do?', '  1. Upgrade your plan', '  2. Stop and wait for limit to reset'].join('\n')
    expect(menuStepsToWaitOption(text)).toBeNull()
  })
  it('returns null when unreadable: no menu options present at all', () => {
    expect(menuStepsToWaitOption('just some text')).toBeNull()
  })

  it('a live menu pushed up by a widget below it is still detected (chrome-aware, tail-scoped)', () => {
    const MENU_BEHIND_WIDGET = [
      'What do you want to do?',
      '❯ 1. Upgrade your plan',
      '  2. Stop and wait for limit to reset',
      'Enter to confirm · Esc to cancel',
      '',
      '  8 tasks (2 done, 6 open)',
      '  □ a',
      '  □ b',
      '  □ c',
      '  □ d',
      '───────────────',
      '❯ ',
      '───────────────',
      '  ⏵⏵ auto mode on',
    ].join('\n')
    expect(isRateLimitOptionsPrompt(MENU_BEHIND_WIDGET, 6)).toBe(true)
    expect(menuStepsToWaitOption(MENU_BEHIND_WIDGET, 6)).toBe(1)
  })
  it('ignores a menu only quoted above live work (tail-scoped)', () => {
    const pane = [...MENU_UPGRADE_FIRST.split('\n'), ...Array(10).fill('● unrelated work'), '❯ '].join('\n')
    expect(isRateLimitOptionsPrompt(pane, 6)).toBe(false)
  })
})

describe('hasClaudeInputChrome (SSH send precondition) — bottom-anchored Claude footer', () => {
  const RULE = '─────────────────────────────────────────'
  const FOOTER = '  ⏵⏵ accept edits on (shift+tab to cycle) · ? for shortcuts'

  it('true: a genuine Claude pane — the footer is the last non-blank line', () => {
    expect(hasClaudeInputChrome(['Some output', RULE, '❯ ', RULE, FOOTER].join('\n'))).toBe(true)
  })
  it('true: the footer is the last line even with trailing blank lines', () => {
    expect(hasClaudeInputChrome([RULE, '❯ ', RULE, FOOTER, '', ''].join('\n'))).toBe(true)
  })
  it('true: the working footer ("esc to interrupt") as the last line', () => {
    expect(hasClaudeInputChrome('working…\n✻ Cogitating… (esc to interrupt)')).toBe(true)
  })

  // The whole point over SSH: any remote-drawn NON-Claude pane must read false,
  // because ITS content — not Claude's footer — is the bottom line.
  it.each([
    ['bash prompt', 'developer@rocky:~$ '],
    ['bash prompt with the user half-typed command', 'developer@rocky:~$ sudo rm -rf /tmp/build'],
    ['ssh password prompt', "developer@rocky's password: "],
    ['sudo password prompt', '[sudo] password for developer: '],
    ['ssh key passphrase', 'Enter passphrase for key /home/n/.ssh/id_ed25519: '],
    ['a [y/N] confirm', 'Force-push to origin/main? [Y/n] '],
    ['the less/man pager', '(END)'],
    ['a psql REPL', 'production=# SELECT 1;'],
    ['a starship/zsh shell using ❯ as its own prompt', 'developer@rocky ~/src \n❯ '],
    // Round-2 repros: residual Claude chrome must NOT vouch once the pane moved on.
    ['claude exited to a shell (footer still in scrollback, sudo prompt at bottom)',
      [RULE, '❯ ', RULE, FOOTER, '', 'developer@rocky:~/src$ sudo dnf upgrade', '[sudo] password for developer: '].join('\n')],
    ['a stale footer with one shell line below it (the 1-line-gap attack)',
      [FOOTER, 'developer@rocky:~$ '].join('\n')],
    ['a rounded-border TUI (lazygit/gum) — rule + bar but no footer',
      ['╭────────────────────────╮', '│ Drop the production DB? │', '╰────────────────────────╯'].join('\n')],
    ['a tail -f log whose last line merely mentions the words', 'ERROR upstream API Error: 529 overloaded_error'],
    // The footer phrase appears mid-line (a `git show`/`rg` of Claude source),
    // not line-anchored — the anchored regex must NOT match it.
    ['a source/grep line mentioning the footer text mid-line', "  const HINT = /\\?\\s+for shortcuts/  // the '? for shortcuts' footer"],
  ])('false: %s', (_label, tail) => {
    expect(hasClaudeInputChrome(tail)).toBe(false)
  })
})

describe('canSendNow (#266 BLOCKER-2 / MAJOR-3) — the send gate, against REAL render shapes', () => {
  // Claude Code's real input is a top rule, `❯ …`, a bottom rule, then a footer
  // — NO `│` gutters (#266 review, F1: the earlier fixtures used the repo's own
  // mock shape and the gate was inert against real output). The EMPTY prompt is
  // `❯ ` with nothing after the caret; a DRAFT is `❯ <text>`. A footer sits
  // below the bottom rule, so the caret row is NEVER the last line.
  const RULE = '─────────────────────────────────────────'
  const FOOTER = '  ⏵⏵ accept edits on (shift+tab to cycle) · ? for shortcuts'
  const BANNER = 'Claude usage limit reached. Your limit resets at 4:30pm.'

  it('the normal retry posture — empty prompt under a live banner — is sendable', () => {
    const tail = [BANNER, RULE, '❯ ', RULE, FOOTER].join('\n')
    expect(canSendNow(tail)).toEqual({ ok: true })
  })

  it('F1: refuses a REAL filled input (caret above the bottom rule + footer, not the last line)', () => {
    const tail = [BANNER, RULE, '❯ fix the failing auth test first', RULE, FOOTER].join('\n')
    expect(canSendNow(tail)).toEqual({ ok: false, reason: 'draft' })
  })

  it('F1: refuses a draft even with a task widget between the caret and the bottom of the pane', () => {
    const tail = [
      BANNER,
      RULE,
      '❯ keep going with the migration',
      RULE,
      '  8 tasks (2 done, 6 open)',
      '  □ a', '  □ b', '  □ c',
      FOOTER,
    ].join('\n')
    expect(canSendNow(tail)).toEqual({ ok: false, reason: 'draft' })
  })

  it('F2: refuses an UNNUMBERED caret picker (Enter would confirm its focused row)', () => {
    // A single focused caret row is ambiguous between a filled input and a
    // one-option picker focus; the SECURITY property is that it gates, not the
    // cosmetic reason. Two caret rows resolve to 'menu' explicitly.
    const oneRow = ['Review the proposed auto-mode setup?', '❯ Looks good — save it', RULE].join('\n')
    expect(canSendNow(oneRow).ok).toBe(false)

    const twoRows = [
      'Review the proposed auto-mode setup?',
      '❯ Looks good — save it',
      '❯ Let me adjust the arguments first',
      RULE,
    ].join('\n')
    expect(canSendNow(twoRows)).toEqual({ ok: false, reason: 'menu' })
  })

  it('refuses a numbered permission menu (a "1. Yes" would be auto-approved)', () => {
    const tail = [
      'Do you want to run this command?',
      '  npm run deploy',
      '',
      '❯ 1. Yes',
      "  2. Yes, and don't ask again",
      '  3. No (esc)',
    ].join('\n')
    expect(canSendNow(tail)).toEqual({ ok: false, reason: 'menu' })
  })

  it('refuses the /rate-limit-options menu shape', () => {
    const tail = [
      "You've hit your session limit · resets 4:30pm (Europe/London)",
      '/rate-limit-options',
      'What do you want to do?',
      '❯ 1. Upgrade your plan',
      '  2. Stop and wait for limit to reset',
      'Enter to confirm · Esc to cancel',
    ].join('\n')
    expect(canSendNow(tail)).toEqual({ ok: false, reason: 'menu' })
  })

  it('belt-and-braces: refuses a boxed input row carrying a draft (mock/gutter render)', () => {
    const tail = [
      BANNER,
      '╭──────────────────────────────╮',
      '│ > fix the failing test first │',
      '╰──────────────────────────────╯',
      FOOTER,
    ].join('\n')
    expect(canSendNow(tail)).toEqual({ ok: false, reason: 'draft' })
  })

  it('does not read a markdown blockquote (ASCII >) as a draft — the fancy caret is the input, not >', () => {
    const tail = [
      'The reviewer wrote:',
      '> the fix looks right to me',
      BANNER,
      RULE, '❯ ', RULE, FOOTER,
    ].join('\n')
    expect(canSendNow(tail)).toEqual({ ok: true })
  })

  it('does not read one numbered list item in prose as a menu', () => {
    const tail = [
      'Plan:',
      '1. Refactor the parser first',
      'then everything else as discussed.',
      BANNER, RULE, '❯ ', RULE,
    ].join('\n')
    expect(canSendNow(tail)).toEqual({ ok: true })
  })

  it('a menu quoted in old scrollback does not gate — only the live window counts', () => {
    const menuFarUp = [
      '❯ 1. Yes',
      '  2. No',
      ...Array.from({ length: 30 }, (_, i) => `output line ${i}`),
      BANNER, RULE, '❯ ', RULE,
    ].join('\n')
    expect(canSendNow(menuFarUp)).toEqual({ ok: true })
  })

  it('a bare ASCII prompt draft as the last line refuses; the same text higher up does not', () => {
    expect(canSendNow('banner\n> half-typed thought')).toEqual({ ok: false, reason: 'draft' })
    expect(canSendNow(`> quoted earlier\n${BANNER}`)).toEqual({ ok: true })
  })

  // --- #418: the styled read. Claude Code renders placeholder text in an
  // EMPTY input dim; the second argument is the same pane with every dim cell
  // blanked. A caret row is a draft only if NON-DIM ink follows the caret.
  describe('#418 dim placeholders', () => {
    it('every real placeholder shape is the sendable empty prompt — and still defers without the styled read', () => {
      const placeholders = [
        'Press up to edit queued messages',
        'Message @reviewer…',
        'Comment on 4 selected lines…',
        'Try "fix lint errors"', // the model-generated prompt suggestion
      ]
      for (const ph of placeholders) {
        const raw = [BANNER, RULE, `❯ ${ph}`, RULE, FOOTER].join('\n')
        const nonDim = [BANNER, RULE, '❯ ', RULE, FOOTER].join('\n')
        expect(canSendNow(raw, nonDim), ph).toEqual({ ok: true })
        // Text-only reading keeps the old fail-closed posture.
        expect(canSendNow(raw).ok, `${ph} (no styled read)`).toBe(false)
      }
    })

    it('a real draft carries non-dim ink and still gates', () => {
      const raw = [BANNER, RULE, '❯ fix the failing auth test first', RULE, FOOTER].join('\n')
      expect(canSendNow(raw, raw)).toEqual({ ok: false, reason: 'draft' })
    })

    it('part-typed text with a trailing dim hint gates — any non-dim ink is a draft', () => {
      const raw = [BANNER, RULE, '❯ fix the (tab to accept)', RULE, FOOTER].join('\n')
      const nonDim = [BANNER, RULE, '❯ fix the', RULE, FOOTER].join('\n')
      expect(canSendNow(raw, nonDim)).toEqual({ ok: false, reason: 'draft' })
    })

    it('a styled read that does not align line-for-line is IGNORED (fail closed)', () => {
      const raw = [BANNER, RULE, '❯ Press up to edit queued messages', RULE, FOOTER].join('\n')
      const misaligned = [BANNER, RULE, '❯ '].join('\n')
      expect(canSendNow(raw, misaligned)).toEqual({ ok: false, reason: 'draft' })
    })

    it('menu detection stays on the RAW text — dim unfocused rows still count', () => {
      const raw = [
        'Do you want to run this command?',
        '❯ 1. Yes',
        "  2. Yes, and don't ask again",
        '  3. No (esc)',
      ].join('\n')
      // A selector may render its unfocused rows dim; blanking them must not
      // let the menu collapse to a sendable pane.
      const nonDim = ['Do you want to run this command?', '❯ 1. Yes', '', ''].join('\n')
      expect(canSendNow(raw, nonDim)).toEqual({ ok: false, reason: 'menu' })
    })

    it('an unnumbered picker (focused row is not dim) still gates with the styled read', () => {
      const raw = ['Review the proposed auto-mode setup?', '❯ Looks good — save it', RULE].join('\n')
      expect(canSendNow(raw, raw).ok).toBe(false)
    })

    it('a DIM PROMPT GLYPH over a live type-ahead draft still gates (the glyph dims while loading)', () => {
      // claude.exe dims the pointer whenever isLoading — the ink check must be
      // by column after the glyph found in the RAW row, never a masked
      // re-match of the whole shape (which the blanked glyph would fail,
      // flipping refuse to SEND).
      const raw = [BANNER, RULE, '❯ fix the failing auth test', RULE, FOOTER].join('\n')
      const nonDim = [BANNER, RULE, '  fix the failing auth test', RULE, FOOTER].join('\n')
      expect(canSendNow(raw, nonDim)).toEqual({ ok: false, reason: 'draft' })
    })

    it('DIM box borders around a non-dim draft still gate', () => {
      const raw = [BANNER, '╭────────────────────────╮', '│ > fix the failing test │', '╰────────────────────────╯', FOOTER].join('\n')
      const nonDim = [BANNER, '', '    fix the failing test', '', FOOTER].join('\n')
      expect(canSendNow(raw, nonDim)).toEqual({ ok: false, reason: 'draft' })
    })

    it('a DIM bare ASCII glyph over a draft as the last line still gates', () => {
      expect(canSendNow('banner\n> half-typed thought', 'banner\n  half-typed thought')).toEqual({
        ok: false,
        reason: 'draft',
      })
    })

    it('a dim placeholder behind the BARE prompt is sendable', () => {
      const ph = 'Press up to edit queued messages'
      expect(canSendNow(`banner\n> ${ph}`, `banner\n> ${' '.repeat(ph.length)}`)).toEqual({ ok: true })
    })

    it('pins the glyph locator column: a one-character draft right after the caret still gates', () => {
      // The locator is /^\s*❯/ — start = the column AFTER the glyph. If it
      // drifted to include the first non-space (the full shape regex), the
      // ink check would start past 'x' and send over a real draft.
      const raw = [BANNER, RULE, '❯ x', RULE, FOOTER].join('\n')
      expect(canSendNow(raw, raw)).toEqual({ ok: false, reason: 'draft' })
      // Same pin for the bare ASCII locator (/^\s*>/).
      expect(canSendNow('banner\n> x', 'banner\n> x')).toEqual({ ok: false, reason: 'draft' })
    })

    it('an ALL-DIM unnumbered picker still reads as a menu — raw caret rows count', () => {
      const raw = [
        'Review the proposed auto-mode setup?',
        '❯ Looks good — save it',
        '❯ Let me adjust the arguments first',
        RULE,
      ].join('\n')
      const nonDim = ['Review the proposed auto-mode setup?', '', '', RULE].join('\n')
      expect(canSendNow(raw, nonDim)).toEqual({ ok: false, reason: 'menu' })
    })

    it('a dim placeholder in the BOXED render is sendable too; a boxed draft is not', () => {
      const ph = 'Press up to edit queued messages'
      const box = (inner: string) => [BANNER, '╭──────────────────────────────╮', `│ > ${inner} │`, '╰──────────────────────────────╯', FOOTER]
      const raw = box(ph).join('\n')
      // Column-faithful mask: the dim placeholder blanks to spaces IN PLACE,
      // so the closing gutter stays at the same column as the raw row.
      const nonDim = box(' '.repeat(ph.length)).join('\n')
      expect(canSendNow(raw, nonDim)).toEqual({ ok: true })
      const draft = box('fix the failing test').join('\n')
      expect(canSendNow(draft, draft)).toEqual({ ok: false, reason: 'draft' })
    })
  })
})

describe('hasActiveMonitors (RC8 — monitor sessions never sleep)', () => {
  it('detects the mode footer carrying a monitor count', () => {
    expect(hasActiveMonitors('some output\n⏵⏵ auto mode on · 2 monitors · ← for agents')).toBe(true)
    expect(hasActiveMonitors('x\n  ⏵⏵ accept edits on · 1 monitor')).toBe(true)
  })

  it('detects the interpunct-delimited segment on other footer furniture', () => {
    expect(hasActiveMonitors('x\nclaude-fable · 3 monitors · 47%')).toBe(true)
  })

  it('a plain mode footer without monitors does not match', () => {
    expect(hasActiveMonitors('x\n⏵⏵ auto mode on (shift+tab to cycle)')).toBe(false)
  })

  it('prose about monitors does not match (needs the footer/segment anchors)', () => {
    expect(hasActiveMonitors('I set up 2 monitors for the deploy.\n❯ ')).toBe(false)
    expect(hasActiveMonitors('the monitors are running\n❯ ')).toBe(false)
  })

  it('a footer quoted deep in scrollback is outside the tail window', () => {
    const quoted = '⏵⏵ auto mode on · 2 monitors · ← for agents'
    const pane = [quoted, ...Array.from({ length: 20 }, (_, i) => `line ${i}`)].join('\n')
    expect(hasActiveMonitors(pane)).toBe(false)
  })

  it('reads through ANSI styling', () => {
    expect(hasActiveMonitors('x\n\x1b[2m⏵⏵ auto mode on · 2 monitors · ← for agents\x1b[0m')).toBe(true)
  })
})

// 2.1.3-beta.19 release smoke, W74 (Claude Code 2.1.332 in a tab through the
// session helper on Rocky Linux 10.2 (x86-64)): after a flagged answer the
// Watchdog logged "the input box carries the user's unsubmitted draft" every
// 10 s over an empty prompt, and in manual mode "the remote pane is not
// showing Claude", and never typed its retry. Claude Code 2.1 prints each
// message you sent at column 0 behind the same caret its input uses, so the
// message the retry answers is in the send gate's window, above the box; and
// its footer outside auto mode is "⏸ manual mode on", which no footer signal
// knew. These are the shapes, read from the raw text as an SSH tab's gate
// reads them (no styled read).
describe('the send gate on Claude Code 2.1\'s own screen (W74)', () => {
  const RULE = '─'.repeat(41)
  const SENT = '❯ say hello'
  const FLAG = '  ⎿  API Error: safeguards flagged this message (s32 flag w1)'
  const AUTO = '  ⏵⏵ auto mode on'
  const MANUAL = '  ⏸ manual mode on'
  const box = (row = '❯ ', footer = AUTO) => [RULE, row, RULE, footer]

  it('the message you sent above an empty prompt is not a draft: the retry may be typed', () => {
    expect(canSendNow([SENT, FLAG, '', ...box()].join('\n'))).toEqual({ ok: true })
  })

  it('two messages you sent (the first retry, then a second flag) are not a picker either', () => {
    const pane = [SENT, FLAG, '', '❯ continue', FLAG, '', ...box()].join('\n')
    expect(canSendNow(pane)).toEqual({ ok: true })
  })

  it('a draft in the prompt still refuses, with your message above it', () => {
    expect(canSendNow([SENT, FLAG, '', ...box('❯ half a thought')].join('\n'))).toEqual({ ok: false, reason: 'draft' })
  })

  it('text in the prompt with no styled read still refuses (a placeholder cannot be told from a draft): fail closed', () => {
    expect(canSendNow([SENT, FLAG, '', ...box('❯ Try "fix lint errors"')].join('\n')).ok).toBe(false)
  })

  it('with the styled read, your message above and a dim placeholder in the prompt: sendable', () => {
    const raw = [SENT, FLAG, '', ...box('❯ Try "fix lint errors"')].join('\n')
    const nonDim = [SENT, FLAG, '', ...box('❯ ')].join('\n')
    expect(canSendNow(raw, nonDim)).toEqual({ ok: true })
  })

  it('a picker or a draft BELOW the empty prompt\'s top rule still refuses', () => {
    const picker = [SENT, FLAG, RULE, '❯ ', RULE, 'Review the proposed auto-mode setup?', '❯ Looks good — save it', RULE].join('\n')
    expect(canSendNow(picker).ok).toBe(false)
  })

  it('with no live prompt on screen (a picker in its place), a caret row with text still refuses', () => {
    const oneRow = [SENT, FLAG, 'Review the proposed auto-mode setup?', '❯ Looks good — save it', RULE].join('\n')
    expect(canSendNow(oneRow).ok).toBe(false)
  })

  it('a caret row right under a rule is read as a prompt, not as a message you sent: it still refuses', () => {
    const pane = [RULE, '❯ an old prompt row', RULE, FLAG, '', ...box()].join('\n')
    expect(canSendNow(pane)).toEqual({ ok: false, reason: 'draft' })
  })

  it('an indented caret row above the prompt (not at column 0) is not a message you sent: it still refuses', () => {
    const pane = ['  ❯ Looks good — save it', FLAG, '', ...box()].join('\n')
    expect(canSendNow(pane)).toEqual({ ok: false, reason: 'draft' })
  })

  it('a numbered menu above the prompt still counts as a menu', () => {
    const pane = ['Do you want to run this command?', '❯ 1. Yes', '  2. No', ...box()].join('\n')
    expect(canSendNow(pane)).toEqual({ ok: false, reason: 'menu' })
  })

  it('the footer outside auto mode is Claude Code\'s own: manual mode, and plan mode', () => {
    expect(hasClaudeInputChrome([SENT, FLAG, '', ...box('❯ ', MANUAL)].join('\n'))).toBe(true)
    expect(hasClaudeInputChrome([SENT, FLAG, '', ...box('❯ ', '  ⏸ plan mode on (shift+tab to cycle)')].join('\n'))).toBe(true)
    // In manual mode the message you sent above is not a draft either.
    expect(canSendNow([SENT, FLAG, '', ...box('❯ ', MANUAL)].join('\n'))).toEqual({ ok: true })
  })

  it('the words alone do not vouch: mid-line, or without the glyph', () => {
    expect(hasClaudeInputChrome(['$ grep -n "⏸ manual mode on" src/footer.ts', 'src/footer.ts:3: label: "⏸ manual mode on"'].join('\n'))).toBe(false)
    expect(hasClaudeInputChrome('Claude Code is now in manual mode on this host')).toBe(false)
    expect(hasClaudeInputChrome('manual mode on')).toBe(false)
  })

  it('the manual mode footer is chrome: the flag above the prompt is still found in the current turn', () => {
    expect(detectSafeguard([SENT, FLAG, '', ...box('❯ ', MANUAL)].join('\n'), SAFEGUARD_PATTERNS)).toBe(true)
  })
})

// PR 763 fix round 9 (the 2.1.3-beta.19 release smoke re-read, its item 10):
// on a local Windows tab (Claude Code 2.1.330) the Watchdog typed its retry
// onto a draft the user had typed and not sent, and the two went as one
// message ("zz draft c7 not sents32 hello w1"). Claude Code on Windows draws
// its input caret, and each message you sent, as ASCII '>', not U+276F. The
// gate read the fancy caret anywhere, but the bare '>' only as the last
// non-blank line, so it could tell a markdown blockquote from the prompt;
// the footer is always the last line, so a Windows draft was never read.
// Now a '>' row that opens the live input box (the bottom-most box: a top
// rule, the prompt's row and any rows a long draft wraps onto, a bottom
// rule) is the prompt, and ink on it, or on a row it wraps onto, is a draft.
// The cases that say "red on 38e0edcb" were answered otherwise there; the rest pin what
// must not change (the W74 shapes above stay as they are).
describe('the send gate on a Windows local tab: the ASCII prompt in its box (PR 763 fix round 9)', () => {
  const RULE = '─'.repeat(41)
  const AUTO = '  ⏵⏵ auto mode on'
  const SENT = '> s32 hello w1'
  const FLAG = '  ⎿  API Error: safeguards flagged this message (s32 flag c7)'

  it('the Windows render of a draft refuses as a draft (red on 38e0edcb)', () => {
    expect(canSendNow([RULE, '> zz draft', RULE, AUTO].join('\n'))).toEqual({ ok: false, reason: 'draft' })
  })

  it('the release smoke\'s shape: your message and the flag above, your draft in the box (red on 38e0edcb)', () => {
    const pane = [SENT, FLAG, '', RULE, '> zz draft c7 not sent', RULE, AUTO].join('\n')
    expect(canSendNow(pane)).toEqual({ ok: false, reason: 'draft' })
    // The styled read of a local tab: the draft is not dim, so it still refuses.
    expect(canSendNow(pane, pane)).toEqual({ ok: false, reason: 'draft' })
  })

  it('a draft that wraps onto a second row refuses, the ASCII prompt and the fancy one alike (red on 38e0edcb)', () => {
    expect(canSendNow([SENT, FLAG, '', RULE, '> zz a draft long enough to wrap onto', '  a second row', RULE, AUTO].join('\n'))).toEqual({ ok: false, reason: 'draft' })
    // Its first row empty (a line break typed first), its text on the next.
    expect(canSendNow([SENT, FLAG, '', RULE, '> ', '  zz the draft', RULE, AUTO].join('\n'))).toEqual({ ok: false, reason: 'draft' })
    expect(canSendNow([RULE, '❯ ', '  zz the draft', RULE, AUTO].join('\n'))).toEqual({ ok: false, reason: 'draft' })
  })

  it('a dim glyph over a non-dim draft still refuses (the glyph is found in the raw row) (red on 38e0edcb)', () => {
    const raw = [SENT, FLAG, '', RULE, '> zz draft', RULE, AUTO].join('\n')
    const nonDim = [SENT, FLAG, '', RULE, '  zz draft', RULE, AUTO].join('\n')
    expect(canSendNow(raw, nonDim)).toEqual({ ok: false, reason: 'draft' })
  })

  it('the empty Windows prompt under your message and the flag is sendable', () => {
    expect(canSendNow([SENT, FLAG, '', RULE, '> ', RULE, AUTO].join('\n'))).toEqual({ ok: true })
    expect(canSendNow([SENT, FLAG, '', RULE, '>', RULE, AUTO].join('\n'))).toEqual({ ok: true })
  })

  it('a dim placeholder in the Windows prompt: sendable with the styled read, refused without it, fail closed (red on 38e0edcb)', () => {
    const raw = [SENT, FLAG, '', RULE, '> Try "fix lint errors"', RULE, AUTO].join('\n')
    const nonDim = [SENT, FLAG, '', RULE, '> ', RULE, AUTO].join('\n')
    expect(canSendNow(raw, nonDim)).toEqual({ ok: true })
    expect(canSendNow(raw)).toEqual({ ok: false, reason: 'draft' })
  })

  it('a blockquote between two markdown rules in the answer above the prompt is not the prompt', () => {
    const pane = [RULE, '> the fix looks right to me', RULE, FLAG, '', RULE, '> ', RULE, AUTO].join('\n')
    expect(canSendNow(pane)).toEqual({ ok: true })
  })

  it('the message you sent at column 0 above the box is not a draft, with either glyph in the box (red on 38e0edcb: a box with the ASCII prompt was not found)', () => {
    expect(canSendNow(['❯ say hello', FLAG, '', RULE, '> ', RULE, AUTO].join('\n'))).toEqual({ ok: true })
    expect(canSendNow([SENT, FLAG, '', RULE, '❯ ', RULE, AUTO].join('\n'))).toEqual({ ok: true })
  })

  it('a numbered Windows menu still reads as a menu', () => {
    const pane = ['Do you want to run this command?', '> 1. Yes', '  2. No', RULE, AUTO].join('\n')
    expect(canSendNow(pane)).toEqual({ ok: false, reason: 'menu' })
  })
})

// 2.1.3-beta.31 lane L16g: a tab started with
// --agent. Claude Code 2.1.332 then draws the agent's name at the right end of
// its input box's TOP border ("──── aicc-e2e-agent ─"); the bottom border stays
// plain. The rows are lane L16's fixtures, one source with the screen reading's
// own tests (tests/unit/shared/claude-screens.ts): the real screen of the remote
// helper e2e job's linux-x64 leg, run 47954513018. The Watchdog took only a plain
// rule as the box's top, so the draft under the named border read as a message
// you sent, and the live box was not found.
describe('a tab started with --agent: the input box\'s named top border (lane L16g)', () => {
  const texts = (rows: readonly { text: string }[]): string[] => rows.map((r) => r.text)
  const READY = texts(S.READY_AGENT_NAME_IN_TOP_BORDER)
  const AT = READY.findIndex((r) => r.startsWith('❯'))
  const NAMED_TOP = READY[AT - 1]
  const BOTTOM = READY[AT + 1]
  const AUTO = READY[AT + 2]
  const box = (row = '❯ '): string[] => [NAMED_TOP, row, BOTTOM, AUTO]
  const SENT = '❯ say hello'
  const FLAG = '  ⎿  API Error: safeguards flagged this message (s32 flag w1)'
  const ERR = `  ${String.fromCharCode(0x23bf)}  API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`
  const OK = `${String.fromCharCode(0x25cf)} Done.`

  // The fixtures end in 30 blank rows, and the send gate reads only the last 14 rows
  // of a pane (SEND_GATE_TAIL_LINES) while the pane the Watchdog hands it never ends in
  // blank rows (readPanePair trims them). So the gate is given the screen without
  // them, the way the Watchdog reads it: the named top border, the prompt row, the
  // bottom border and the footer. Whole, the gate would read blank rows only.
  const shown = (rows: readonly { text: string }[]): string[] => texts(rows).slice(0, AT + 3)

  it('the fixture: the named top border, a plain bottom border, the footer; its idle screen is sendable', () => {
    expect(NAMED_TOP).toMatch(/^─{103} aicc-e2e-agent ─$/)
    expect(BOTTOM).toBe('─'.repeat(120))
    expect(AUTO).toMatch(/^ {2}⏵⏵ auto mode on/)
    // What the gate is given holds the whole box, and what was cut is blank rows only.
    const idle = shown(S.READY_AGENT_NAME_IN_TOP_BORDER)
    expect(idle.slice(-14)).toEqual(expect.arrayContaining([NAMED_TOP, BOTTOM, AUTO]))
    expect(READY.slice(AT + 3).every((r) => r.trim() === '')).toBe(true)
    expect(canSendNow(idle.join('\n'))).toEqual({ ok: true })
  })

  it('the fixture\'s typed screen, the text at the prompt, refuses: a draft', () => {
    const typed = shown(S.TYPED_AGENT_NAME_IN_TOP_BORDER)
    expect(typed[AT - 1]).toBe(NAMED_TOP)
    expect(typed[AT]).toMatch(/^❯\s+summarise the diff$/)
    expect(canSendNow(typed.join('\n'))).toEqual({ ok: false, reason: 'draft' })
  })

  // The current turn (overload and safeguard): the row above a caret row.
  it('a draft under the named top border is not a message you sent: the error above it stays live', () => {
    expect(detectOverload([`❯ task`, ERR, ...box('❯ a draft')].join('\n'), OVERLOAD_PATTERNS)).toBe(true)
    expect(detectOverload(['> task', ERR, ...box('> half a sentence')].join('\n'), OVERLOAD_PATTERNS)).toBe(true)
    // With the result marker Claude Code draws (FLT43 PR 6): bare and indented it would be the message's own text.
    const SAFE = "  \u23bf  API Error: Fable 5's safeguards flagged this message (https://www.anthropic.com/legal/aup)."
    expect(detectSafeguard([`❯ task`, SAFE, ...box('❯ a draft')].join('\n'), SAFEGUARD_PATTERNS)).toBe(true)
  })

  it('an error above a newer message you sent is still an earlier turn\'s', () => {
    expect(detectOverload([`❯ task`, ERR, '❯ continue', OK, ...box()].join('\n'), OVERLOAD_PATTERNS)).toBe(false)
  })

  // The send gate: the live input box, found by its top border.
  it('the message you sent above the empty prompt is not a draft: the retry may be typed', () => {
    expect(canSendNow([SENT, FLAG, '', ...box()].join('\n'))).toEqual({ ok: true })
    expect(canSendNow([SENT, FLAG, '', '❯ continue', FLAG, '', ...box()].join('\n'))).toEqual({ ok: true })
  })

  it('the Windows ASCII prompt with a draft in the box refuses', () => {
    expect(canSendNow(['> s32 hello w1', FLAG, '', ...box('> zz draft c7 not sent')].join('\n'))).toEqual({ ok: false, reason: 'draft' })
  })

  it('a draft wrapped onto a second row of the box refuses', () => {
    expect(canSendNow([NAMED_TOP, '❯ ', '  zz the draft', BOTTOM, AUTO].join('\n'))).toEqual({ ok: false, reason: 'draft' })
    expect(canSendNow([SENT, FLAG, '', NAMED_TOP, '> ', '  zz the draft', BOTTOM, AUTO].join('\n'))).toEqual({ ok: false, reason: 'draft' })
  })

  it('a caret row right under a named top border, above the live box, is a prompt row, not a message you sent: it refuses', () => {
    expect(canSendNow([NAMED_TOP, '❯ an old prompt row', BOTTOM, FLAG, '', ...box()].join('\n'))).toEqual({ ok: false, reason: 'draft' })
  })

  // The negative cases: the name is read only in the TOP border.
  it('a name in the BOTTOM border is no bottom of the box: with no box read, the caret row above still refuses', () => {
    const rows = texts(S.AGENT_NAME_IN_BOTTOM_BORDER)
    const at = rows.findIndex((r) => r.startsWith('❯'))
    expect(rows[at + 1]).toBe(NAMED_TOP)
    const pane = [SENT, FLAG, '', rows[at - 1], rows[at], rows[at + 1], rows[at + 2]].join('\n')
    expect(canSendNow(pane)).toEqual({ ok: false, reason: 'draft' })
  })

  it('a title set in the middle of a rule is no top border: the caret row under it is a message you sent', () => {
    const titled = texts(S.TITLED_RULE_ABOVE_PICKER).find((r) => / Select model /.test(r))
    expect(titled).toMatch(/^─+ Select model ─+$/)
    expect(detectOverload([`❯ task`, ERR, titled as string, '❯ continue', OK, ...box()].join('\n'), OVERLOAD_PATTERNS)).toBe(false)
  })
})

// Lane L16g, found on the way: the chrome walk. The Watchdog measures its windows
// in content rows, stripping the furniture under the last of them (contentTailRange),
// and trusts the /usage-credits companion only with nothing but furniture under it.
// A plain top rule is furniture; the named one was not, so on a tab started with
// --agent the window ended at the input box's top border, and a task list under a
// live banner pushed the banner (or the working footer) out of the window.
describe('a tab started with --agent: the named top border is furniture, as a plain one is (lane L16g)', () => {
  const texts = (rows: readonly { text: string }[]): string[] => rows.map((r) => r.text)
  const READY = texts(S.READY_AGENT_NAME_IN_TOP_BORDER)
  const AT = READY.findIndex((r) => r.startsWith('❯'))
  const NAMED_TOP = READY[AT - 1]
  const BOTTOM = READY[AT + 1]
  const AUTO = READY[AT + 2]
  const box = (top = NAMED_TOP): string[] => [top, '❯ ', BOTTOM, AUTO]
  const BANNER = "You've hit your session limit · resets 3pm (UTC)"
  const TASKS = [
    '  12 tasks (2 done, 1 in progress, 9 open)',
    ...Array.from({ length: 9 }, (_, i) => `  □ task ${i + 1}`),
    '   … +2 completed',
    '  new task? /clear to save 300k tokens',
  ]

  it('the window over the fixture ends where it ends with a plain top border', () => {
    const plain = [...READY.slice(0, AT - 1), BOTTOM, ...READY.slice(AT)]
    expect(contentTailRange(plain, 12).end).toBe(AT - 3)
    expect(contentTailRange(READY, 12).end).toBe(AT - 3)
  })

  it('a live limit banner behind a task list taller than the window is still found', () => {
    expect(isRateLimited([BANNER, ...TASKS, ...box(BOTTOM)].join('\n'), [], TAIL)).toBe(true)
    expect(isRateLimited([BANNER, ...TASKS, ...box()].join('\n'), [], TAIL)).toBe(true)
  })

  it('the working footer behind the same task list is still read', () => {
    expect(isWorking(['✻ Cogitating… (12s · esc to interrupt)', ...TASKS, '', ...box()].join('\n'))).toBe(true)
  })

  it('the /usage-credits companion with only the box and its footer under it is trusted', () => {
    // A notice in words the limit patterns do not know: only the backstop reads it.
    const pane = ['Session paused · resets 3pm (UTC)', "  /usage-credits to finish what you're working on.", '', ...box()].join('\n')
    expect(isRateLimited(pane, [], TAIL)).toBe(true)
  })

  // The negative cases: only the TOP border, right above the prompt row, is furniture.
  it('a name in the BOTTOM border is not furniture: the window ends at it, as before', () => {
    const rows = texts(S.AGENT_NAME_IN_BOTTOM_BORDER)
    const at = rows.findIndex((r) => r.startsWith('❯'))
    expect(rows[at + 1]).toBe(NAMED_TOP)
    expect(contentTailRange(rows, 12).end).toBe(at + 2)
  })

  // The companion's liveness gate, on both kinds of top border: a stale notice with real
  // work rendered under it (a resumed session's scrollback) is not live. Pinned here
  // because nothing else tested that half of the backstop.
  it('the same notice with real work under it is stale: the backstop does not trust it', () => {
    const notice = ['Session paused · resets 3pm (UTC)', "  /usage-credits to finish what you're working on."]
    expect(isRateLimited([...notice, '● unrelated work', ...box(BOTTOM)].join('\n'), [], TAIL)).toBe(false)
    expect(isRateLimited([...notice, '● unrelated work', ...box()].join('\n'), [], TAIL)).toBe(false)
    // furniture between the notice and the work, and under the work, does not hide the work
    expect(isRateLimited([...notice, '', '● unrelated work', '  □ task 1', ...box()].join('\n'), [], TAIL)).toBe(false)
  })

  it('a row of that shape with no prompt row under it is output: a stale banner above the work stays out', () => {
    const work = Array<string>(11).fill('● unrelated work')
    const pane = [BANNER, ...work, NAMED_TOP, '', ...box(BOTTOM)].join('\n')
    expect(isRateLimited(pane, [], TAIL)).toBe(false)
  })
})

// 2.1.3-beta.43 (FLT43 PR 6): the Watchdog and your own words. A limit notice
// or an error you paste into a prompt is your text, not the session's state.
// The rows are those probe P19 recorded from Claude Code 2.1.328 (CI run
// 51459768761, the claude-sent launches, on Linux and macOS): a sent message is
// the prompt glyph and its text at column 0, the rest of it and any further
// paragraph indented two columns; a draft in the input box is drawn the same way
// with a no-break space after the glyph; an API error right under a message is a
// flush-left row under a blank one.
describe('a message you sent or are typing is never read as a notice (FLT43 PR 6)', () => {
  const NB = String.fromCharCode(0xa0)
  const RULE = String.fromCharCode(0x2500).repeat(120)
  const LIMIT = "You've hit your limit \u00b7 resets 3pm"
  const REPLY = '\u25cf p19 short line 01 of 30: the quick brown fox jumps over the lazy dog'
  const BOX = [RULE, `\u276f${NB}`, RULE, '  \u23f5\u23f5 auto mode on (shift+tab to cycle)']
  const rateLimited = (rows: string[]) => isRateLimited([...rows, ...BOX].join('\n'), [], TAIL)
  const overloaded = (rows: string[]) => detectOverload([...rows, ...BOX].join('\n'), OVERLOAD_PATTERNS)

  const ONE_ROW = [`\u276f the log said ${LIMIT}`, '', REPLY]
  const WRAPPED = [
    "\u276f p19 short: I saw this line in the log, on the day the run stopped by itself with",
    `  nothing else on the screen: ${LIMIT}; tell me if it matters.`,
    '',
    REPLY,
  ]
  const TWO_PARAGRAPHS = ["\u276f p19 short: pasted, the run stopped", '', `  and pasted too, ${LIMIT}`, '']

  it.each([['one row', ONE_ROW], ['wrapped', WRAPPED], ['two paragraphs', TWO_PARAGRAPHS]])('a limit quoted in a sent message of %s is not a limit', (_what, rows) => {
    expect(rateLimited(rows)).toBe(false)
    expect(findRateLimitMessage([...rows, ...BOX].join('\n'))).toBeNull()
    expect(resumedAfterLimit([...rows, ...BOX].join('\n'), TAIL)).toBe(isWorking([...rows, ...BOX].join('\n')))
  })

  it('the same with the ASCII glyph, as Claude Code draws it on Windows', () => {
    expect(rateLimited(['> the log said', `  ${LIMIT}`, ''])).toBe(false)
  })

  it.each([
    ['wrapped', ['\u276f it said this and stopped:', '  API Error: 529 Overloaded and then nothing', '', REPLY]],
    ['of two paragraphs', ['\u276f p19 short: pasted, the run stopped', '', '  and pasted too, API Error: 529 Overloaded', '', REPLY]],
  ])('an overload quoted in a sent message %s is not an overload', (_what, rows) => {
    expect(overloaded(rows)).toBe(false)
  })

  it('a draft of several rows in the input box is your text too', () => {
    const draft = [RULE, `\u276f${NB}p19 short: pasted, the run stopped`, '', `  and pasted too, ${LIMIT}`, RULE, '  auto mode on (shift+tab to cycle)']
    expect(isRateLimited(draft.join('\n'), [], TAIL)).toBe(false)
    const empty = [RULE, '\u276f', `  ${LIMIT}`, RULE, '  auto mode on (shift+tab to cycle)']
    expect(isRateLimited(empty.join('\n'), [], TAIL)).toBe(false)
  })

  // The two-row warning-sign notice Claude Code keeps under the input box is not part of your draft: your text ends at the
  // box's bottom rule.
  it('the limit notice under the input box is read below a box that holds a draft', () => {
    const notice = ['  \u26a0 Usage limit reached \u00b7 limit resets 2:53am', '    Continuing automatically at 2:53am \u00b7 Esc to cancel', BOX[3]]
    const draft = [RULE, `\u276f${NB}p19 short: half a sentence`, '  and its second row', RULE]
    expect(isRateLimited([...draft, ...notice].join('\n'), [], TAIL)).toBe(true)
    expect(isRateLimited(draft.join('\n'), [], TAIL)).toBe(false)
  })

  it('a real notice right under a sent message is still seen', () => {
    // Under an elbow, on the next row and after a blank one.
    expect(rateLimited(['> please go on', `  \u23bf  ${LIMIT}`])).toBe(true)
    expect(rateLimited(['\u276f please go on', '', `  \u23bf  ${LIMIT}`])).toBe(true)
    // Flush left, after a blank row, as the recording draws an API error.
    const recorded = [
      '\u276f p19 error 529 say anything',
      '',
      '\u25cf API Error: 529 Overloaded (p19). This is a server-side issue, usually temporary. If it',
      '  persists, check your inference gateway (127.0.0.1:39981).',
    ]
    expect(overloaded(recorded)).toBe(true)
    expect(rateLimited(['\u276f please go on', LIMIT])).toBe(true)
    // After your message's own rows, a limit drawn with a marker is read.
    expect(rateLimited([...TWO_PARAGRAPHS, `  \u23bf  ${LIMIT}`])).toBe(true)
  })

  // A limit notice as recorded right under a sent message (CI run 51484706369, claude-sent-pty-limit-1 and
  // claude-sent-sub-pty-limit-1): with an API key a flush-left row under a blank one, on a subscription a row with the
  // result marker directly under the message. No indented form without a marker was seen directly under a sent message.
  const SENT_429 = [
    '\u276f p19 error 429 say anything: this message is long enough to wrap over two rows of a screen of 120 columns, so the',
    '  recording shows what stands right under a wrapped message.',
  ]
  it.each([
    ['with an API key', ['', "\u25cf API Error: Request rejected (429) \u00b7 You've hit your limit \u00b7 resets 3pm (p19)"]],
    ['on a subscription', ["  \u23bf  You've hit your 5-hour limit \u00b7 resets 2:53am (UTC)"]],
  ])('the limit Claude Code draws right under a sent message is read, %s', (_what, notice) => {
    expect(rateLimited([...SENT_429, ...notice])).toBe(true)
  })

  it('a sent message ends a tool call above it: a notice under your message is not that call\'s output', () => {
    const rows = ['\u25cf Bash(echo hi)', '  \u23bf  hi', '\u276f please go on', `  \u23bf  ${LIMIT}`]
    expect(rateLimited(rows)).toBe(true)
  })

  it('a row with the pointer and a numbered answer is a menu, not a sent message', () => {
    expect(rateLimited(['> 1. Stop and wait for limit to reset', `  ${LIMIT}`])).toBe(true)
  })

  it('a pattern of your own still reads the raw rows', () => {
    expect(isRateLimited([`\u276f note: quota-marker`, ...BOX].join('\n'), ['quota-marker'], TAIL)).toBe(true)
  })
})

// 2.1.3-beta.43 (FLT43 PR 6): the screen Claude Code draws for a screen reader
// (recorded by the same P19 run: CLAUDE_AX_SCREEN_READER=1): flat text, no input
// box. The input row is "$" and a no-break space with the draft after it, wrapped
// rows at column 0 under it; a question is answered by letter.
describe('the send gate on a screen reader\'s screen (FLT43 PR 6)', () => {
  const NB = String.fromCharCode(0xa0)
  const HEAD = ['auto mode on (shift+tab to cycle)', 'effort: medium \u00b7 /effort']
  const DRAFT = [
    ...HEAD,
    `$${NB} p19 short: I saw this line in the log, on the day the run stopped by itself with`,
    'nothing else on the screen; tell me if it matters, this first paragraph is long enough to wrap.',
  ]

  it('a draft after the "$" and its no-break space is a draft', () => {
    expect(canSendNow(DRAFT.join('\n'))).toEqual({ ok: false, reason: 'draft' })
    expect(canSendNow(DRAFT.slice(0, 3).join('\n'))).toEqual({ ok: false, reason: 'draft' })
    // A line break typed first: the text is on the rows under the prompt's row.
    expect(canSendNow([...HEAD, '$', 'the draft on the next row'].join('\n'))).toEqual({ ok: false, reason: 'draft' })
  })

  it('the placeholder in an empty prompt, drawn dim, is not a draft', () => {
    const shown = [...HEAD, `$${NB}Try "fix lint errors"`].join('\n')
    const notDim = [...HEAD, `$${NB}`].join('\n')
    expect(canSendNow(shown, notDim)).toEqual({ ok: true })
    expect(canSendNow(shown, shown)).toEqual({ ok: false, reason: 'draft' })
  })

  it('the yes or no question alone, with no lettered answers on screen, is a menu', () => {
    expect(canSendNow(['Proceed?', 'Enter y/n: '].join('\n'))).toEqual({ ok: false, reason: 'menu' })
  })

  it('a question answered by letter is a menu', () => {
    expect(canSendNow(['Claude wants to create notes.txt', 'y. Yes', 'n. No', 'Enter y/n: '].join('\n'))).toEqual({ ok: false, reason: 'menu' })
    // Claude Code's development channels warning, under an earlier frame's box.
    const rule = String.fromCharCode(0x2500).repeat(41)
    const warning = [rule, '\u276f', rule, 'WARNING: Loading development channels', 'y. I am using this for local development', 'n. Exit', 'Enter y/n: ']
    expect(canSendNow(warning.join('\n'))).toEqual({ ok: false, reason: 'menu' })
    expect(canSendNow(['Pick one', 'a. The first', 'b. The second'].join('\n'))).toEqual({ ok: false, reason: 'menu' })
  })

  it('an empty prompt is sendable, also under an error and your message', () => {
    const recorded = [
      'you: p19 error 429 say anything',
      'error: API Error: 529 Overloaded (p19). This is a server-side issue, usually temporary. If it',
      'persists, check your inference gateway (127.0.0.1:39981).',
      'auto mode on (shift+tab to cycle)',
      'Resend your message to try again',
      '$',
    ]
    expect(canSendNow(recorded.join('\n'))).toEqual({ ok: true })
    expect(canSendNow([...HEAD, `$${NB}`].join('\n'))).toEqual({ ok: true })
  })

  it('a lettered list in a reply above the prompt, or a "$" line above the input box, is not held', () => {
    expect(canSendNow(['claude: two ways', 'a. The first', 'b. The second', ...HEAD, '$'].join('\n'))).toEqual({ ok: true })
    const rule = String.fromCharCode(0x2500).repeat(41)
    expect(canSendNow(['  run this:', '$', '  and then that', rule, '\u276f ', rule, '  auto mode on'].join('\n'))).toEqual({ ok: true })
  })
})

// 2.1.3-beta.44: your own words are left out in a screen reader's screen too, by the same rule as the box screen.
// There your sent message is "you: " and its text, wrapped rows and further paragraphs at column 0, and your draft is
// the input row "$" and the rows under it (recorded by probe P19). A notice Claude Code itself draws has a speaker or
// a mark in front of it, and is still read.
describe('your own words on a screen reader\'s screen are no notice', () => {
  const NB = String.fromCharCode(0xa0)
  const HEAD = ['auto mode on (shift+tab to cycle)', 'effort: medium \u00b7 /effort']
  const NOTICE = "API Error: 529 Overloaded \u00b7 You've hit your limit \u00b7 resets 3pm"
  const read = (rows: string[]) => ({
    limit: isRateLimited(rows.join('\n'), [], TAIL),
    overload: detectOverload(rows.join('\n'), OVERLOAD_PATTERNS),
    message: findRateLimitMessage(rows.join('\n')),
  })
  const NONE = { limit: false, overload: false, message: null }

  it('a notice quoted in a sent message, on a wrapped row or a further paragraph', () => {
    const rows = [
      ...HEAD,
      'you: I saw this line in the log on the day the run stopped by itself, tell me what it means, it says',
      NOTICE,
      '',
      NOTICE,
      'claude: That is an error from the server.',
      `$${NB}`,
    ]
    expect(read(rows)).toEqual(NONE)
    expect(read(['you: ' + NOTICE, 'auto mode on (shift+tab to cycle)', '$'])).toEqual(NONE)
  })

  it('a notice quoted in the draft, on the prompt\'s row or under it', () => {
    expect(read([...HEAD, `$${NB}` + NOTICE])).toEqual(NONE)
    expect(read([...HEAD, `$${NB}look at this line, then say what it means:`, NOTICE])).toEqual(NONE)
    expect(read([...HEAD, '$', NOTICE])).toEqual(NONE)
  })

  it('Claude Code\'s own notice under your message is read, with a speaker or a mark in front', () => {
    const error = read(['you: p19 error 429 say anything', "error: API Error: Request rejected (429) \u00b7 You've hit your limit \u00b7 resets 3pm (p19)", ...HEAD, `$${NB}`])
    expect(error.limit).toBe(true)
    expect(error.message).not.toBeNull()
    expect(read(['you: go on', 'error: API Error: 529 Overloaded (p19). This is a server-side issue', ...HEAD, '$']).overload).toBe(true)
    expect(read(['you: go on', "\u26a0 You've hit your session limit \u00b7 resets 3pm (Europe/London)", ...HEAD, '$']).limit).toBe(true)
  })

  it('a "$" line above the input box is no draft: what follows it is read', () => {
    const rule = String.fromCharCode(0x2500).repeat(41)
    expect(read(['$', "You've hit your session limit \u00b7 resets 3pm", rule, '\u276f ', rule]).limit).toBe(true)
  })
})
