/**
 * #399 (2.1.3-beta.16, plan section B4): the rules a broadcast press keeps,
 * in src/renderer/lib/commandBroadcast.ts, on their own (no React, no store).
 *
 * The owner's answers (chat, 2026-11-23): every open agent tab, SSH and
 * background tabs included, never a terminal-only tab, Ask Conductor or an
 * ended session (Q2); each session's own prompt path decides and the pressed
 * tab shows one count (Q3); only a simple prompt can go to every session:
 * Global, no arguments, no remembered Ctrl+click arguments, no secret (Q4).
 * 2.1.3-beta.17, plan section C2: every broadcast press
 * asks, All or the sessions picked; the chooser's list (broadcastChoices) and
 * the sessions its answer reaches at the press (liveBroadcastPick).
 * The CommandBar's own wiring is in commandbar-broadcast.test.tsx.
 * 2.1.3-beta.31, plan D24, fix round 1: a session sent
 * the text without characters its prompt could not take (main's `leftOut`
 * on a sent answer) is counted, and the note names it; red on 2da16e413,
 * whose tally had no such count. Plan section 7, A11: an announcement's
 * text carries no control character but the line feed and the tab (a CRLF
 * or a lone CR becomes a line feed); red on 2da16e413, which sent them.
 * 2.1.3-beta.32, lane L19, from lane L18's hand-over: the
 * tally counts each session that got nothing by its cause, a Claude Code
 * screen by its why word apart from busy and ended ("1 question on screen",
 * "1 prompt not found"), and keeps the sessions that missed it for Send
 * again; the note is the tab's toast in its words ("Sent to 8 sessions",
 * "Not delivered to 1 session"). Fix round 1 (review): a miss is a count,
 * never a number after the button's label ("Review 3 not delivered" read as
 * review number 3); a text too tall and a prompt not read back are named as
 * they are, not as "text refused"; Send again reaches only the sessions it
 * can help (resendIdsOf), and a note whose misses it cannot help is an
 * error; plan D24's "sent without" is said beside a miss too; the tally has
 * no "busy or ended" count left (it named a cause that was not read).
 */
import { describe, it, expect, vi } from 'vitest'
import {
  broadcastTargets, isBroadcastTarget, broadcastBlocker, isBroadcastButton,
  tallyBroadcast, broadcastNote, loneMissName, broadcastPrompt, broadcastChoices, liveBroadcastPick, chooserStartPick, leftOutOf, announcementText,
  missCauseOf, missedCount, resendIdsOf, waitingName,
  sessionSide, broadcastTargetsOn, broadcastCounts, savedBroadcastSide, choicesOnSide, BROADCAST_SIDES,
  type BroadcastSession, type BroadcastChoiceSession, type BroadcastTally,
} from '../../../src/renderer/lib/commandBroadcast'
import type { PromptButtonResult } from '../../../src/shared/types'
import '../../helpers/window-providers'

const agent = (id: string, over: Partial<BroadcastSession> = {}): BroadcastSession => ({ id, sessionType: 'local', ...over } as BroadcastSession)

describe('who a broadcast reaches (#399 Q2)', () => {
  const SESSIONS: BroadcastSession[] = [
    agent('local'),
    agent('ssh', { sessionType: 'ssh', sshConfig: { host: 'build-box', port: 22, username: 'u', remotePath: '/' } }),
    agent('background'),
    agent('shell', { shellOnly: true }),
    agent('ask', { kind: 'ask' }),
    agent('ended', { ptyExited: true }),
    agent('never', { neverStarted: true }),
  ]

  it('every open agent tab, local, SSH and in the background, in tab order', () => {
    expect(broadcastTargets(SESSIONS)).toEqual(['local', 'ssh', 'background'])
  })

  it.each([
    ['a terminal-only tab', 'shell'],
    ['Ask Conductor', 'ask'],
    ['a tab whose process ended', 'ended'],
    ['a tab whose last launch started nothing', 'never'],
  ])('never %s', (_name, id) => {
    expect(isBroadcastTarget(SESSIONS.find((s) => s.id === id)!)).toBe(false)
  })

  it('each session once, even when the list holds it twice', () => {
    expect(broadcastTargets([agent('a'), agent('b'), agent('a')])).toEqual(['a', 'b'])
  })
})

describe('which buttons can go to every session (#399 Q4: simple prompts only)', () => {
  const SIMPLE = { scope: 'global' as const, kind: 'prompt' as const, target: 'claude' as const }

  it('a Global prompt with no arguments can', () => {
    expect(broadcastBlocker(SIMPLE)).toBeNull()
  })

  it('an old Global record with no stored kind reads as a prompt, as the bar reads it', () => {
    expect(broadcastBlocker({ scope: 'global' })).toBeNull()
  })

  it.each([
    ['a shell line', { ...SIMPLE, kind: 'shell' as const, target: 'partner' as const }, 'Only a prompt can go to every open session.'],
    ['a page', { ...SIMPLE, kind: 'page' as const }, 'Only a prompt can go to every open session.'],
    ['an old record aimed at the partner shell', { scope: 'global' as const, target: 'partner' as const }, 'Only a prompt can go to every open session.'],
    ['an old record with a secret (a shell line)', { scope: 'global' as const, hasSecretArg: true }, 'Only a prompt can go to every open session.'],
    ['a This config only button', { ...SIMPLE, scope: 'config' as const }, 'Only a button that shows in All configs can go to every open session.'],
    ['a prompt with arguments', { ...SIMPLE, defaultArgs: ['--verbose'] }, 'Only a prompt with no arguments can go to every open session.'],
    ['a prompt with remembered Ctrl+click arguments', { ...SIMPLE, lastCustomArgs: ['--fast'] }, 'Only a prompt with no arguments can go to every open session.'],
    ['a prompt marked as carrying a secret', { ...SIMPLE, hasSecretArg: true }, 'Only a prompt with no arguments can go to every open session.'],
  ])('%s cannot, and the reason says why in one line', (_name, cmd, reason) => {
    expect(broadcastBlocker(cmd)).toBe(reason)
  })

  it('a plain press broadcasts only with the option on AND a simple prompt', () => {
    expect(isBroadcastButton({ ...SIMPLE, broadcast: true })).toBe(true)
    expect(isBroadcastButton(SIMPLE)).toBe(false)
    expect(isBroadcastButton({ ...SIMPLE, broadcast: true, defaultArgs: ['x'] })).toBe(false)
    expect(isBroadcastButton({ ...SIMPLE, broadcast: true, scope: 'config' })).toBe(false)
  })
})

describe('each session\'s own path decides, and one note counts it (#399 Q3)', () => {
  it('sends the same text to each session once, through main\'s prompt path, dropping its tmux belief first', async () => {
    const order: string[] = []
    const submit = vi.fn(async ({ sessionId }: { sessionId: string; text: string }) => { order.push(`send ${sessionId}`); return { outcome: 'sent' } as PromptButtonResult })
    const before = vi.fn((id: string) => { order.push(`before ${id}`) })
    const t = await broadcastPrompt('review the diff', ['a', 'b', 'a'], submit, before)
    expect(submit.mock.calls.map((c) => c[0])).toEqual([
      { sessionId: 'a', text: 'review the diff' },
      { sessionId: 'b', text: 'review the diff' },
    ])
    expect(order).toEqual(['before a', 'send a', 'before b', 'send b'])
    expect(t).toEqual({ total: 2, sent: 2, typed: 0, repeats: 0, leftOut: 0, leftOutChars: 0, missed: { busy: 0, working: 0, ended: 0, question: 0, list: 0, 'not-found': 0, starting: 0, 'vim-mode': 0, 'scrolled-back': 0, 'text-at-prompt': 0, 'too-tall': 0, 'not-drawn': 0, refused: 0 }, misses: [], waits: [] })
  })

  it('a bridge that rejects or throws for one session counts that session as gone and still reaches the rest', async () => {
    const submit = vi.fn(({ sessionId }: { sessionId: string; text: string }) => {
      if (sessionId === 'throws') throw new Error('no handler')
      if (sessionId === 'rejects') return Promise.reject(new Error('gone'))
      return Promise.resolve({ outcome: 'sent' } as PromptButtonResult)
    })
    const t = await broadcastPrompt('x', ['ok', 'throws', 'rejects'], submit)
    expect(submit).toHaveBeenCalledTimes(3)
    expect(t).toMatchObject({ total: 3, sent: 1, misses: [{ id: 'throws', cause: 'ended' }, { id: 'rejects', cause: 'ended' }] })
    expect(t.missed.ended).toBe(2)
  })

  it('counts every kind of answer', () => {
    const t = tallyBroadcast([
      { outcome: 'sent' },
      { outcome: 'typed' },
      { outcome: 'typed', reason: 'refused-text' },
      { outcome: 'dropped' },
      { outcome: 'not-sent', reason: 'busy-timeout' },
      { outcome: 'not-sent', reason: 'prompt-on-screen' },
      { outcome: 'not-sent', reason: 'session-gone' },
      { outcome: 'not-sent', reason: 'too-tall' },
      { outcome: 'not-sent', reason: 'refused-text' },
      undefined as unknown as PromptButtonResult,
    ])
    expect(t).toEqual({
      total: 10, sent: 1, typed: 2, repeats: 1, leftOut: 0, leftOutChars: 0,
      missed: { busy: 1, working: 0, ended: 2, question: 1, list: 0, 'not-found': 0, starting: 0, 'vim-mode': 0, 'scrolled-back': 0, 'text-at-prompt': 0, 'too-tall': 1, 'not-drawn': 0, refused: 1 },
      misses: [], waits: [],
    })
  })

  // Lane L18's hand-over: an answer whose screen was not the prompt carries
  // its why word (claudeNotReadyWhyOf), and the tally counts it by that,
  // apart from busy and ended. Red on b8abe4691, whose tally put every one
  // of them in "busy or ended".
  it.each([
    ['blocking-words', 'question'],
    ['blocking-row', 'question'],
    ['no-rows', 'not-found'],
    ['no-prompt-box', 'not-found'],
    ['footer-too-tall', 'not-found'],
    ['not-footer-row', 'not-found'],
    ['vim-mode', 'vim-mode'],
    ['scrolled-back', 'scrolled-back'],
    ['busy', 'busy'],
    ['text-at-prompt', 'text-at-prompt'],
  ])('a screen read as %s is counted as %s', (why, cause) => {
    const answer = { outcome: 'not-sent', reason: 'prompt-on-screen', why } as unknown as PromptButtonResult
    expect(missCauseOf(answer)).toBe(cause)
    const t = tallyBroadcast([{ outcome: 'sent' }, answer], ['a', 'b'])
    expect(t.missed[cause as keyof BroadcastTally['missed']]).toBe(1)
    expect(missedCount(t)).toBe(1)
    expect(t.misses).toEqual([{ id: 'b', cause }])
  })

  it.each([
    ['a question with no why word (another harness)', { outcome: 'not-sent', reason: 'prompt-on-screen' }, 'question'],
    ['a value that is not a why word', { outcome: 'not-sent', reason: 'prompt-on-screen', why: 'honestly' }, 'question'],
    ['busy past its bound', { outcome: 'not-sent', reason: 'busy-timeout' }, 'busy'],
    ['not running', { outcome: 'not-sent', reason: 'session-gone' }, 'ended'],
    ['an answer the bar cannot read', undefined, 'ended'],
    // Fix round 1 (review MINOR): named as they are, not as a text refused.
    ['too tall', { outcome: 'not-sent', reason: 'too-tall' }, 'too-tall'],
    ['never drawn', { outcome: 'not-sent', reason: 'not-drawn' }, 'not-drawn'],
    ['a text main refused', { outcome: 'not-sent', reason: 'refused-text' }, 'refused'],
    ['sent', { outcome: 'sent' }, null],
    ['typed', { outcome: 'typed' }, null],
    ['a repeat', { outcome: 'dropped' }, null],
  ])('%s: its cause', (_name, answer, cause) => {
    expect(missCauseOf(answer as unknown as PromptButtonResult)).toBe(cause)
  })

  it('the hint names each cause apart, in a few words', () => {
    const t = tallyBroadcast([
      { outcome: 'sent' },
      { outcome: 'not-sent', reason: 'prompt-on-screen', why: 'blocking-words' } as unknown as PromptButtonResult,
      { outcome: 'not-sent', reason: 'prompt-on-screen', why: 'no-prompt-box' } as unknown as PromptButtonResult,
      { outcome: 'not-sent', reason: 'busy-timeout' },
    ], ['a', 'b', 'c', 'd'])
    expect(broadcastNote(t)).toEqual({ text: 'Not delivered to 3 sessions', hint: '1 busy, 1 question on screen, 1 prompt not found', tone: 'needs' })
    expect(t.misses.map((m) => m.id)).toEqual(['b', 'c', 'd'])
  })

  it('Send again reaches only the sessions whose cause an answer on their screen can change, each once, in the order sent', () => {
    const t = tallyBroadcast([
      { outcome: 'not-sent', reason: 'session-gone' },
      { outcome: 'not-sent', reason: 'busy-timeout' },
      { outcome: 'not-sent', reason: 'too-tall' },
      { outcome: 'not-sent', reason: 'not-drawn' },
      { outcome: 'not-sent', reason: 'refused-text' },
      { outcome: 'not-sent', reason: 'prompt-on-screen', why: 'text-at-prompt' } as unknown as PromptButtonResult,
      { outcome: 'not-sent', reason: 'prompt-on-screen' },
      { outcome: 'sent' },
    ], ['gone', 'busy', 'tall', 'drawn', 'refused', 'text', 'question', 'ok'])
    expect(resendIdsOf(t)).toEqual(['busy', 'text', 'question'])
    expect(resendIdsOf(tallyBroadcast([{ outcome: 'not-sent', reason: 'session-gone' }], ['gone']))).toEqual([])
  })

  it('plan D24: a session sent the text without characters its prompt could not take is counted among the sent, with the most it left out', () => {
    const t = tallyBroadcast([
      { outcome: 'sent' },
      { outcome: 'sent', leftOut: 2 } as PromptButtonResult,
      { outcome: 'sent', leftOut: 1 } as PromptButtonResult,
      { outcome: 'not-sent', reason: 'busy-timeout' },
    ])
    expect(t).toEqual({ total: 4, sent: 3, typed: 0, repeats: 0, leftOut: 2, leftOutChars: 2, missed: { ...{ busy: 0, working: 0, ended: 0, question: 0, list: 0, 'not-found': 0, starting: 0, 'vim-mode': 0, 'scrolled-back': 0, 'text-at-prompt': 0, 'too-tall': 0, 'not-drawn': 0, refused: 0 }, busy: 1 }, misses: [], waits: [] })
  })

  it('plan D24: leftOutOf reads only a whole positive count on a sent answer', () => {
    expect(leftOutOf({ outcome: 'sent', leftOut: 3 } as PromptButtonResult)).toBe(3)
    expect(leftOutOf({ outcome: 'sent' })).toBe(0)
    for (const bad of [0, -1, 1.5, '2', null, Number.NaN]) expect(leftOutOf({ outcome: 'sent', leftOut: bad } as unknown as PromptButtonResult)).toBe(0)
    expect(leftOutOf({ outcome: 'typed', leftOut: 2 } as unknown as PromptButtonResult)).toBe(0)
    expect(leftOutOf(undefined as unknown as PromptButtonResult)).toBe(0)
  })

  const tally = (over: Partial<BroadcastTally> & { miss?: Partial<BroadcastTally['missed']> }): BroadcastTally => {
    const { miss, ...rest } = over
    return { total: 0, sent: 0, typed: 0, repeats: 0, leftOut: 0, leftOutChars: 0, missed: { ...{ busy: 0, working: 0, ended: 0, question: 0, list: 0, 'not-found': 0, starting: 0, 'vim-mode': 0, 'scrolled-back': 0, 'text-at-prompt': 0, 'too-tall': 0, 'not-drawn': 0, refused: 0 }, ...miss }, misses: [], waits: [], ...rest }
  }
  // The words the approved mockup's NOTES table draws.
  it.each([
    ['the mockup\'s: all sent', tally({ total: 8, sent: 8 }), { text: 'Sent to 8 sessions', tone: 'ok' }],
    ['one not delivered, busy', tally({ total: 3, sent: 2, miss: { busy: 1 } }), { text: 'Not delivered to 1 session', hint: '1 busy', tone: 'needs' }],
    ['one session', tally({ total: 1, sent: 1 }), { text: 'Sent to 1 session', tone: 'ok' }],
    ['Type it only', tally({ total: 2, typed: 2 }), { text: 'Typed into 2 sessions', tone: 'ok' }],
    ['sent and typed', tally({ total: 3, sent: 2, typed: 1 }), { text: 'Sent to 2, typed into 1', tone: 'ok' }],
    // Fix round 1: Send again cannot help any of them: an error.
    ['a refusal among them', tally({ total: 4, sent: 2, typed: 1, miss: { refused: 1 } }), { text: 'Not delivered to 1 session', hint: '1 text refused', tone: 'error' }],
    ['one too tall', tally({ total: 2, sent: 1, miss: { 'too-tall': 1 } }), { text: 'Not delivered to 1 session', hint: '1 too tall', tone: 'error' }],
    ['one not read back', tally({ total: 2, sent: 1, miss: { 'not-drawn': 1 } }), { text: 'Not delivered to 1 session', hint: '1 check prompt', tone: 'error' }],
    ['one busy and one ended: Send again helps one', tally({ total: 3, sent: 1, miss: { busy: 1, ended: 1 } }), { text: 'Not delivered to 2 sessions', hint: '1 busy, 1 ended', tone: 'needs' }],
    ['a repeat among others', tally({ total: 3, sent: 2, repeats: 1 }), { text: 'Sent to 2 sessions', hint: '1 already sent', tone: 'ok' }],
    ['no session open', tally({}), { text: 'No open agent session', tone: 'info' }],
    ['plan D24: one sent without an emoji', tally({ total: 2, sent: 2, leftOut: 1, leftOutChars: 1 }), { text: 'Sent to 2 sessions', hint: '1 sent without 1 character', tone: 'ok' }],
    // Fix round 1 (review MINOR): plan D24 is said beside a miss too.
    ['plan D24: two sent without two, one busy', tally({ total: 3, sent: 2, leftOut: 2, leftOutChars: 2, miss: { busy: 1 } }), { text: 'Not delivered to 1 session', hint: '1 busy, 2 sent without 2 characters', tone: 'needs' }],
    ['two ended', tally({ total: 3, sent: 1, miss: { ended: 2 } }), { text: 'Not delivered to 2 sessions', hint: '2 ended', tone: 'error' }],
  ])('the note: %s', (_name, t, words) => {
    expect(broadcastNote(t)).toEqual(words)
  })

  it('the note is a state: no line ends in a full stop, nothing is over 60 characters, and a miss is a count, never a number after a label', () => {
    const many = tally({ total: 99, sent: 1, leftOut: 1, leftOutChars: 12, miss: { busy: 10, ended: 10, question: 10, list: 0, 'not-found': 10, 'vim-mode': 10, 'scrolled-back': 10, 'text-at-prompt': 10, 'too-tall': 10, 'not-drawn': 10, refused: 7 } })
    for (const t of [tally({ total: 8, sent: 8 }), tally({}), tally({ total: 2, sent: 1, miss: { ended: 1 } }), many]) {
      const n = broadcastNote(t)!
      expect(n.text.endsWith('.')).toBe(false)
      expect(n.text.length).toBeLessThanOrEqual(60)
      expect(n.text).not.toMatch(/\S+ \d+ not delivered/)
    }
    expect(broadcastNote(many)!.text).toBe('Not delivered to 97 sessions')
  })

  // #888: one miss is named, by the name its tab shows, so nobody takes it for the tab they are reading.
  it('exactly one session missed is named by its caller; two or more keep the count', () => {
    const busy: PromptButtonResult = { outcome: 'not-sent', reason: 'busy-timeout' }
    const one = tallyBroadcast([{ outcome: 'sent' }, busy], ['a', 'b'])
    expect(broadcastNote(one, 'agents', 'api work')).toEqual({ text: 'Not delivered to api work', hint: '1 busy', tone: 'needs' })
    expect(broadcastNote(one)).toEqual({ text: 'Not delivered to 1 session', hint: '1 busy', tone: 'needs' })
    const two = tallyBroadcast([busy, busy], ['a', 'b'])
    expect(broadcastNote(two, 'agents', 'api work')!.text).toBe('Not delivered to 2 sessions')
  })

  it('the lone miss is the name on its tab: the given name, else the label; none for two, or a session gone from the list', () => {
    const sessions = [{ id: 'a', label: 'api', customName: '  api work ' }, { id: 'b', label: 'web', customName: '  ' }] as never
    const miss = (ids: string[]) => ({ misses: ids.map((id) => ({ id, cause: 'busy' as const })) })
    expect(loneMissName(sessions, miss(['a']))).toBe('api work')
    expect(loneMissName(sessions, miss(['b']))).toBe('web')
    expect(loneMissName(sessions, miss(['a', 'b']))).toBeUndefined()
    expect(loneMissName(sessions, miss(['c']))).toBeUndefined()
    // One that may already have it is not one it was not delivered to.
    expect(loneMissName(sessions, { misses: [{ id: 'a', cause: 'maybe-sent' }, { id: 'b', cause: 'question' }] })).toBe('web')
  })

  it('a press every session dropped as a repeat says nothing, as a single press does', () => {
    expect(broadcastNote(tally({ total: 2, repeats: 2 }))).toBeNull()
  })
})

describe('plan section 7 A11: what an announcement sends', () => {
  const ESC = String.fromCharCode(27)
  it('line breaks as line feeds; every other control character dropped, the escape character with them; the tab kept', () => {
    const draft = `one\r\ntwo\rthree ${ESC}[201~${String.fromCharCode(7)} four${String.fromCharCode(127)}${String.fromCharCode(0x9b)}\tfive${String.fromCharCode(0)}`
    expect(announcementText(draft)).toBe('one\ntwo\nthree [201~ four\tfive')
  })
  it('trailing blank lines and spaces are not sent; nothing but white space and controls is nothing to send', () => {
    expect(announcementText('Stand-up at ten.\n\n  ')).toBe('Stand-up at ten.')
    expect(announcementText(`${ESC}\r\n \t`)).toBeNull()
  })
  it('fix round 2: leading blank lines are not sent either (a composer cannot take them back whole), and the first line keeps its own indent', () => {
    expect(announcementText('\n\nStand-up at ten.')).toBe('Stand-up at ten.')
    expect(announcementText('\r\n \t\r\nStand-up at ten.\nThen lunch.')).toBe('Stand-up at ten.\nThen lunch.')
    expect(announcementText('\n  indented first\nsecond')).toBe('  indented first\nsecond')
    expect(announcementText('one\n\ntwo')).toBe('one\n\ntwo')
  })
  it('an emoji is kept whole', () => {
    const party = String.fromCodePoint(0x1f389)
    expect(announcementText(`Ship it ${party}`)).toBe(`Ship it ${party}`)
  })
})

describe('the chooser\'s list and the sessions its answer reaches (#413)', () => {
  const SSH = { host: 'build-box', port: 22, username: 'u', remotePath: '/' }
  const SESSIONS: BroadcastChoiceSession[] = [
    { ...agent('a'), label: 'alpha' },
    { ...agent('b', { sessionType: 'ssh', sshConfig: SSH }), label: 'beta' },
    { ...agent('c', { provider: 'codex' }), label: 'gamma-config', customName: '  gamma work  ' },
    { ...agent('shell', { shellOnly: true }), label: 'shell' },
    { ...agent('ask', { kind: 'ask' }), label: 'Ask' },
    { ...agent('ended', { ptyExited: true }), label: 'ended' },
  ]
  const ALL = ['a', 'b', 'c', 'shell', 'ask', 'ended']

  it('lists each listed agent tab in tab order: its name as the tab strip shows it, its agent, the host of an SSH tab', () => {
    expect(broadcastChoices(SESSIONS, ['c', 'b', 'a'])).toEqual([
      { id: 'a', name: 'alpha', agent: 'Claude Code', machine: null, side: 'local' },
      { id: 'b', name: 'beta', agent: 'Claude Code', machine: 'build-box', side: 'remote' },
      { id: 'c', name: 'gamma work', agent: 'Codex', machine: null, side: 'local' },
    ])
  })

  it('never lists a terminal-only tab, Ask Conductor or an ended tab, even when asked to', () => {
    expect(broadcastChoices(SESSIONS, ALL).map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })

  it('drops a listed tab that has ended since, and adds no tab that was not listed', () => {
    const later = [...SESSIONS.map((s) => (s.id === 'b' ? { ...s, ptyExited: true } : s)), { ...agent('d'), label: 'delta' }]
    expect(broadcastChoices(later, ['a', 'b', 'c']).map((c) => c.id)).toEqual(['a', 'c'])
  })

  it('the answer reaches the picked tabs a broadcast still reaches at the press, in tab order, each once', () => {
    expect(liveBroadcastPick(SESSIONS, ['c', 'a', 'c'])).toEqual(['a', 'c'])
    expect(liveBroadcastPick(SESSIONS, ['shell', 'ask', 'ended', 'nobody'])).toEqual([])
    const later = SESSIONS.map((s) => (s.id === 'c' ? { ...s, ptyExited: true } : s))
    expect(liveBroadcastPick(later, ['a', 'c'])).toEqual(['a'])
  })
})

describe('where the chooser\'s ticks start (#413, design point 1, its default)', () => {
  it('every listed session ticked, in the listed order, as a copy the chooser may change', () => {
    const listed = ['a', 'b', 'c']
    const start = chooserStartPick(listed)
    expect(start).toEqual(['a', 'b', 'c'])
    start.pop()
    expect(listed).toEqual(['a', 'b', 'c'])
  })
})

// 2.1.3-beta.42 (lane ASKS41, #819): a broadcast goes to all, local or remote
// sessions. A session is REMOTE when its agent runs on another machine
// (sessionCapabilities mainRunsOn, the reading the chooser's machine badge
// already uses), LOCAL otherwise; sessionSide is the one place that says it.
describe('which side a session is on (#819)', () => {
  const SSH = { host: 'build-box', port: 22, username: 'u', remotePath: '/' }
  /** Each kind of tab, with the side its agent runs on, or null for one a broadcast never reaches. */
  const KINDS: Array<[string, BroadcastSession, 'local' | 'remote' | null]> = [
    ['local Claude Code', agent('lc'), 'local'],
    ['local Codex', agent('lx', { provider: 'codex' }), 'local'],
    ['remote Claude Code', agent('rc', { sessionType: 'ssh', sshConfig: SSH }), 'remote'],
    ['remote Codex', agent('rx', { sessionType: 'ssh', provider: 'codex', sshConfig: SSH }), 'remote'],
    // A container is always reached through a machine in this build: its agent runs there.
    ['a container on another machine', agent('rk', { sessionType: 'ssh', sshConfig: { ...SSH, runtime: { type: 'container', container: 'dev' } } }), 'remote'],
    // A saved container block on a tab that runs here (an old or hand-edited record) runs here.
    ['a tab here whose record still names a container', agent('lk', { sshConfig: { ...SSH, containerRef: 'dev' } }), 'local'],
    // Reached over SSH, so another machine's, even when that machine is this computer: the badge says its host.
    ['a container reached over SSH to this computer', agent('lh', { sessionType: 'ssh', sshConfig: { ...SSH, host: 'localhost', runtime: { type: 'container', container: 'dev' } } }), 'remote'],
    ['a plain terminal', agent('sh', { shellOnly: true }), null],
    ['a plain terminal on another machine', agent('rsh', { shellOnly: true, sessionType: 'ssh', sshConfig: SSH }), null],
    ['Ask Conductor', agent('ask', { kind: 'ask' }), null],
    ['an ended tab', agent('ended', { ptyExited: true }), null],
    ['a remote tab that ended', agent('rend', { sessionType: 'ssh', sshConfig: SSH, ptyExited: true }), null],
    ['a tab not started', agent('never', { neverStarted: true }), null],
    ['a remote tab not started', agent('rnever', { sessionType: 'ssh', sshConfig: SSH, neverStarted: true }), null],
  ]
  const SESSIONS = KINDS.map(([, s]) => s)

  it.each(KINDS.filter(([, , side]) => side !== null))('%s is %s', (_name, s, side) => {
    expect(sessionSide(s)).toBe(side)
  })

  it('a session with no type at all is local, as the bar reads it', () => {
    expect(sessionSide({ id: 'x' } as BroadcastSession)).toBe('local')
  })

  it('All is every open agent tab, Local the ones that run here, Remote the ones that run elsewhere, each in tab order', () => {
    expect(broadcastTargetsOn(SESSIONS, 'all')).toEqual(['lc', 'lx', 'rc', 'rx', 'rk', 'lk', 'lh'])
    expect(broadcastTargetsOn(SESSIONS, 'local')).toEqual(['lc', 'lx', 'lk'])
    expect(broadcastTargetsOn(SESSIONS, 'remote')).toEqual(['rc', 'rx', 'rk', 'lh'])
    expect(broadcastTargetsOn(SESSIONS, 'all')).toEqual(broadcastTargets(SESSIONS))
  })

  it('never a tab a broadcast does not reach, on any side', () => {
    const never = KINDS.filter(([, , side]) => side === null).map(([, s]) => s.id)
    for (const side of BROADCAST_SIDES) for (const id of never) expect(broadcastTargetsOn(SESSIONS, side)).not.toContain(id)
  })

  it('the two halves are the whole, and no session is on both', () => {
    const local = broadcastTargetsOn(SESSIONS, 'local')
    const remote = broadcastTargetsOn(SESSIONS, 'remote')
    expect(local.filter((id) => remote.includes(id))).toEqual([])
    expect([...local, ...remote].sort()).toEqual([...broadcastTargetsOn(SESSIONS, 'all')].sort())
  })

  it('counts each side now: All is the sum of Local and Remote', () => {
    expect(broadcastCounts(SESSIONS)).toEqual({ all: 7, local: 3, remote: 4 })
    expect(broadcastCounts([])).toEqual({ all: 0, local: 0, remote: 0 })
    expect(broadcastCounts([agent('a'), agent('b')])).toEqual({ all: 2, local: 2, remote: 0 })
  })

  it('counts only the sessions listed when a list is given, so a tab opened since is not counted', () => {
    expect(broadcastCounts(SESSIONS, ['lc', 'rc', 'sh', 'nobody'])).toEqual({ all: 2, local: 1, remote: 1 })
  })

  it('the sides are All, Local, Remote, in that order', () => {
    expect([...BROADCAST_SIDES]).toEqual(['all', 'local', 'remote'])
  })
})

describe('a button\'s saved side (#819)', () => {
  const SIMPLE = { scope: 'global' as const, kind: 'prompt' as const, target: 'claude' as const, broadcast: true as const }

  it('is all when the button names none: an older record, every button saved before', () => {
    expect(savedBroadcastSide(SIMPLE)).toBe('all')
  })

  it('is the side a broadcast button names', () => {
    expect(savedBroadcastSide({ ...SIMPLE, broadcastTo: 'local' })).toBe('local')
    expect(savedBroadcastSide({ ...SIMPLE, broadcastTo: 'remote' })).toBe('remote')
  })

  it.each([
    ['all, written out', 'all'], ['a word of another build', 'both'], ['upper case', 'Remote'], ['an empty string', ''],
    ['a number', 7], ['a list', ['remote']], ['an object', { side: 'remote' }], ['null', null], ['true', true],
  ])('a record with %s reads as absent: all', (_name, value) => {
    expect(savedBroadcastSide({ ...SIMPLE, broadcastTo: value as never })).toBe('all')
  })

  it('is read only on a button that broadcasts: with the option off, or a button that no longer is a simple prompt, it is all', () => {
    expect(savedBroadcastSide({ ...SIMPLE, broadcast: undefined, broadcastTo: 'remote' })).toBe('all')
    expect(savedBroadcastSide({ ...SIMPLE, broadcast: false as never, broadcastTo: 'remote' })).toBe('all')
    expect(savedBroadcastSide({ ...SIMPLE, scope: 'config', broadcastTo: 'remote' })).toBe('all')
    expect(savedBroadcastSide({ ...SIMPLE, defaultArgs: ['--x'], broadcastTo: 'remote' })).toBe('all')
    expect(savedBroadcastSide({ ...SIMPLE, kind: 'shell', target: 'partner', broadcastTo: 'remote' })).toBe('all')
  })
})

describe('the sessions a chosen side reaches at the press (#819: never wider than asked)', () => {
  const SSH = { host: 'build-box', port: 22, username: 'u', remotePath: '/' }
  const SESSIONS: BroadcastChoiceSession[] = [
    { ...agent('l1'), label: 'one' },
    { ...agent('r1', { sessionType: 'ssh', sshConfig: SSH }), label: 'two' },
    { ...agent('l2'), label: 'three' },
    { ...agent('r2', { sessionType: 'ssh', sshConfig: SSH }), label: 'four' },
  ]

  it('a pick on a side reaches only that side\'s sessions among those picked', () => {
    expect(liveBroadcastPick(SESSIONS, ['l1', 'r1', 'l2', 'r2'], 'remote')).toEqual(['r1', 'r2'])
    expect(liveBroadcastPick(SESSIONS, ['l1', 'r1', 'l2', 'r2'], 'local')).toEqual(['l1', 'l2'])
    expect(liveBroadcastPick(SESSIONS, ['l1', 'r1', 'l2', 'r2'], 'all')).toEqual(['l1', 'r1', 'l2', 'r2'])
    expect(liveBroadcastPick(SESSIONS, ['l1', 'r1'])).toEqual(['l1', 'r1'])
  })

  it('a session that changed side between the choice and the press gets nothing on the side it left', () => {
    const moved = SESSIONS.map((s) => (s.id === 'r1' ? { ...s, sessionType: 'local' as const, sshConfig: undefined } : s))
    expect(liveBroadcastPick(moved, ['r1', 'r2'], 'remote')).toEqual(['r2'])
    expect(liveBroadcastPick(moved, ['r1', 'r2'], 'local')).toEqual(['r1'])
    const other = SESSIONS.map((s) => (s.id === 'l1' ? { ...s, sessionType: 'ssh' as const, sshConfig: SSH } : s))
    expect(liveBroadcastPick(other, ['l1', 'l2'], 'local')).toEqual(['l2'])
  })

  it('a session that ended in between gets nothing, on any side', () => {
    const later = SESSIONS.map((s) => (s.id === 'r2' ? { ...s, ptyExited: true } : s))
    expect(liveBroadcastPick(later, ['r1', 'r2'], 'remote')).toEqual(['r1'])
    expect(liveBroadcastPick(later, ['r1', 'r2'], 'all')).toEqual(['r1'])
  })

  it('a side with no session reaches nobody: never a fall back to all', () => {
    const onlyLocal = SESSIONS.filter((s) => s.id.startsWith('l'))
    expect(liveBroadcastPick(onlyLocal, ['l1', 'l2'], 'remote')).toEqual([])
    expect(broadcastTargetsOn(onlyLocal, 'remote')).toEqual([])
  })

  it('the chooser\'s rows of a side are that side\'s, in tab order', () => {
    const choices = broadcastChoices(SESSIONS, ['l1', 'r1', 'l2', 'r2'])
    expect(choices.map((c) => c.side)).toEqual(['local', 'remote', 'local', 'remote'])
    expect(choicesOnSide(choices, 'remote').map((c) => c.id)).toEqual(['r1', 'r2'])
    expect(choicesOnSide(choices, 'local').map((c) => c.id)).toEqual(['l1', 'l2'])
    expect(choicesOnSide(choices, 'all').map((c) => c.id)).toEqual(['l1', 'r1', 'l2', 'r2'])
  })

  it('a remote row names its machine by the name the user gave it, as the Memory page and the Transcripts button do; an address only when the machine is not added', () => {
    const machines = [{ did: 'd1', name: 'Build box (u@build-box:22)', target: 'u@build-box:22', label: 'Build box' }]
    expect(broadcastChoices(SESSIONS, ['r1'], machines)[0].machine).toBe('Build box')
    expect(broadcastChoices(SESSIONS, ['r1'], [])[0].machine).toBe('build-box')
    expect(broadcastChoices(SESSIONS, ['r1'])[0].machine).toBe('build-box')
    // A session kept on its machine by id is that machine, even if its address changed.
    const kept = [{ ...SESSIONS[1], remoteDid: 'd9', sshConfig: { ...SSH, host: '10.9.9.9' } }] as unknown as BroadcastChoiceSession[]
    expect(broadcastChoices(kept, ['r1'], [{ did: 'd9', name: 'Nine', target: 'u@elsewhere:22', label: 'Nine' }])[0].machine).toBe('Nine')
    // Nothing of a local row.
    expect(broadcastChoices(SESSIONS, ['l1'], machines)[0].machine).toBeNull()
  })

  it('a machine named with control characters is shown plain', () => {
    const machines = [{ did: 'd1', name: 'x', target: 'u@build-box:22', label: 'Box\u202eevil\u0007' }]
    const row = broadcastChoices(SESSIONS, ['r1'], machines)[0]
    expect(row.machine).not.toMatch(/[\u202e\u0007]/)
  })
})

// 2.1.3-beta.42 (#853): a session whose turn keeps a text for later.
describe('a text that waits for a turn to end', () => {
  it.each([
    ['working', 'working'],
    ['text-at-prompt', 'text-at-prompt'],
    ['starting', 'starting'],
    ['no-prompt', 'not-found'],
    ['list', 'list'],
    ['a word this window does not know', 'busy'],
    [undefined, 'busy'],
  ])('a busy answer that says %s is counted as %s', (why, cause) => {
    expect(missCauseOf({ outcome: 'not-sent', reason: 'busy-timeout', why } as unknown as PromptButtonResult)).toBe(cause)
  })

  it('is counted as waiting at once, and the whole count follows when it has answered', async () => {
    let go: (r: PromptButtonResult) => void = () => {}
    const later: BroadcastTally[] = []
    const first = await broadcastPrompt('x', ['a', 'b'], (args, onWaiting) => {
      if (args.sessionId === 'a') return Promise.resolve({ outcome: 'sent' })
      onWaiting?.()
      return new Promise((resolve) => { go = resolve })
    }, undefined, (t) => { later.push(t) })
    expect(first).toMatchObject({ total: 2, sent: 1, waits: ['b'], misses: [] })
    expect(broadcastNote(first, 'Codex')).toEqual({ text: 'Waiting for Codex', hint: '1 sent', tone: 'info' })
    expect(later).toEqual([])
    go({ outcome: 'sent' })
    await new Promise((r) => setTimeout(r, 0))
    expect(later).toEqual([expect.objectContaining({ total: 2, sent: 2, waits: [] })])
  })

  it('beside a miss, the note says how many wait; two waiting say so', () => {
    const t = tallyBroadcast([{ outcome: 'not-sent', reason: 'prompt-on-screen' }, 'waiting', 'waiting'], ['q', 'b', 'c'])
    expect(broadcastNote(t, 'Codex')).toEqual({ text: 'Not delivered to 1 session', hint: '1 question on screen, 2 waiting', tone: 'needs' })
    expect(broadcastNote(tallyBroadcast(['waiting', 'waiting'], ['b', 'c']), 'Codex')).toEqual({ text: '2 waiting for Codex', tone: 'info' })
  })

  it('names the waiting sessions\' assistant, or agents where they differ', () => {
    const sessions = [agent('a', { provider: 'codex' }), agent('b', { provider: 'codex' }), agent('c')]
    expect(waitingName(sessions, ['a', 'b'])).toBe('Codex')
    expect(waitingName(sessions, ['a', 'c'])).toBe('agents')
  })
})

describe('a session whose text may already be there is not offered it again (2.1.3-beta.42, #853)', () => {
  it('counts it apart, says so, and leaves it out of Send again', () => {
    const results = [
      { outcome: 'not-sent', reason: 'prompt-on-screen', typed: true },
      { outcome: 'not-sent', reason: 'prompt-on-screen' },
      { outcome: 'not-sent', reason: 'session-gone', typed: true },
    ] as const
    const t = tallyBroadcast(results, ['a', 'b', 'c'])
    expect(resendIdsOf(t)).toEqual(['b'])
    expect(broadcastNote(t)).toEqual({ text: 'Not delivered to 1 session', hint: '1 question on screen, 2 may be sent', tone: 'needs' })
    // Where that is all there is to say, the note says so itself.
    const only = tallyBroadcast([results[0], results[2]], ['a', 'c'])
    expect(broadcastNote(only)).toEqual({ text: 'May already be sent', hint: '2 sessions', tone: 'error' })
  })
})
