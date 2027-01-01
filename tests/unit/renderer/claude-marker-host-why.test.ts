// @vitest-environment jsdom
// 2.1.3-beta.31 (RC1; plan section 3.4, lane L7): the renderer
// half of a canvas marker and of a paste's placeholder read
// (answerClaudeMarkerAsk) names WHY the session's prompt does not read ready
// and empty, after its words for the user: the why word and the row counts
// (shared/claude-screen.ts claudeWhyTag), never screen text, so main's log
// says which rule held a marker or a paste back and the paste hint can say it
// in plain words (S28). The status strip's own refusal words
// (typeAtClaudePrompt) stay as they were.
// Lane L7 fix round (review NIT): one marker attempt reads the screen once (the
// refusal and its why from one reading, and the type mode writes on that
// reading), where it read it up to three times.
// Mutants this must catch: the read's answer without the why; a second read of
// the screen for the why, or for the type mode's write.
import { describe, it, expect, beforeEach } from 'vitest'
import * as S from '../shared/claude-screens'
import { claudeWhyOfTag } from '../../../src/shared/claude-screen'

const { answerClaudeMarkerAsk, typeAtClaudePrompt, CLAUDE_NOT_AT_PROMPT, CLAUDE_BUSY_NOW, CLAUDE_TEXT_IN_PROMPT, CLAUDE_SENT_JUST_NOW } = await import('../../../src/renderer/providers/claude/prompt')

const LINE = 'Review R1 · 1 note · canvas 0123456789abcdef01234567'
let screen: S.Row[] | null
let writes: Array<[string, string]>
let settling: Set<string>
let reads = 0
const deps = () => ({
  readScreen: () => { reads++; return screen },
  write: (sessionId: string, data: string) => { writes.push([sessionId, data]) },
  setTimeout: () => {},
  settling,
  typedMarkers: new Set<string>(),
})
const ask = (mode: string) => answerClaudeMarkerAsk({ requestId: 'r1', sessionId: 's1', markerId: 'm1', mode, line: LINE }, deps())

beforeEach(() => { screen = S.READY; writes = []; settling = new Set(); reads = 0 })

describe('a paste\'s read of a prompt not found', () => {
  const cases: Array<[string, S.Row[] | null, string]> = [
    ['no terminal', null, 'no-rows'],
    ['the folder-trust screen', S.TRUST, 'blocking-words'],
    ['the shell', S.SHELL, 'no-prompt-box'],
    ['a shell row under an earlier frame\'s box', S.OLD_FRAME_ABOVE_SHELL, 'not-footer-row'],
    ['more rows under the box than any footer', S.TALL_TAIL, 'footer-too-tall'],
    ['vim mode\'s normal mode', S.VIM_NORMAL, 'vim-mode'],
  ]
  for (const [what, rows, why] of cases) {
    it(`${what}: its words, then "${why}" and the counts`, () => {
      screen = rows
      const answer = ask('read')
      expect(answer).toMatchObject({ requestId: 'r1', ok: false })
      expect(answer!.reason!.startsWith(CLAUDE_NOT_AT_PROMPT)).toBe(true)
      expect(claudeWhyOfTag(answer!.reason)).toMatchObject({ why, rows: rows?.length ?? 0 })
    })
  }
})

describe('a marker\'s probe and type on a screen that does not read ready and empty', () => {
  it('a running turn: the busy words, then the why', () => {
    screen = S.BUSY
    for (const mode of ['probe', 'type']) {
      const answer = ask(mode)
      expect(answer!.reason!.startsWith(CLAUDE_BUSY_NOW)).toBe(true)
      expect(claudeWhyOfTag(answer!.reason)?.why).toBe('busy')
    }
    expect(writes).toEqual([])
  })

  it('text at the prompt: those words, then "text-at-prompt"', () => {
    screen = S.TYPED
    const answer = ask('type')
    expect(answer!.reason!.startsWith(CLAUDE_TEXT_IN_PROMPT)).toBe(true)
    expect(claudeWhyOfTag(answer!.reason)?.why).toBe('text-at-prompt')
    expect(writes).toEqual([])
  })

  it('a line just typed is not about the screen: no why', () => {
    settling.add('s1')
    const answer = ask('probe')
    expect(answer).toEqual({ requestId: 'r1', ok: false, reason: CLAUDE_SENT_JUST_NOW })
  })

  it('the ready, empty prompt still types the line and its Enter, once', () => {
    expect(ask('type')).toEqual({ requestId: 'r1', ok: true })
    expect(writes).toEqual([['s1', `${LINE}\r`]])
  })

  // #880: the status strip's picks go into a running turn, as a broadcast does: Claude Code takes them there.
  it('the status strip types its line while a turn runs, at the empty prompt; a marker still waits', () => {
    screen = S.BUSY
    expect(typeAtClaudePrompt('s1', '/model opus', deps())).toEqual({ typed: true })
    expect(writes).toEqual([['s1', '/model opus\r']])
  })

  it('the status strip\'s refusal keeps its own words, with no why', () => {
    screen = S.SHELL
    expect(typeAtClaudePrompt('s1', '/compact', deps())).toEqual({ typed: false, reason: CLAUDE_NOT_AT_PROMPT })
  })
})

describe('one read of the screen per marker attempt', () => {
  it('a refused probe and a refused type read it once each, the why included', () => {
    screen = S.BUSY
    expect(claudeWhyOfTag(ask('probe')!.reason)?.why).toBe('busy')
    expect(reads).toBe(1)
    reads = 0
    expect(claudeWhyOfTag(ask('type')!.reason)?.why).toBe('busy')
    expect(reads).toBe(1)
  })

  it('a typed marker reads it once, and writes on that reading', () => {
    expect(ask('type')).toEqual({ requestId: 'r1', ok: true })
    expect(reads).toBe(1)
    expect(writes).toEqual([['s1', `${LINE}\r`]])
  })
})
