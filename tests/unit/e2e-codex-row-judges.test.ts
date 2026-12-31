/**
 * The judges of tests/e2e/codex-rows.spec.ts (rows 9, 25 and 33 of the Codex
 * qualification): each passes a reading that is as the row says, and fails each
 * way the row can be broken. The file they judge runs only on a runner; these
 * run everywhere.
 */
import { describe, it, expect } from 'vitest'
import {
  readConversation, repeatsIn, resumes, isCodexProgram, row9Faults, resumeList, listEntries, row33Faults, row25Faults, row25Counts,
  rowPrompt, rowReply, type Row9Reading, type Conversation, type IndexRow, type Row25Source,
} from '../e2e/helpers/codex-row-judges'

const A = 'aaaaaaaa-1111-4111-8111-111111111111'
const B = 'bbbbbbbb-2222-4222-8222-222222222222'
const OWN = 'cccccccc-3333-4333-8333-333333333333'

/** A session file as Codex writes one: its meta, then for each turn the user's words and a usage event with the running total. */
function sessionFile(id: string, turns: Array<{ said?: string; input: number; cached: number; out: number; repeat?: boolean }>): string {
  const lines: unknown[] = [{ type: 'session_meta', payload: { id, cwd: '/work', cli_version: '0.155.1' } }, { type: 'event_msg', payload: { type: 'token_count', info: null } }]
  let input = 0
  let cached = 0
  let out = 0
  for (const t of turns) {
    if (t.said) lines.push({ type: 'event_msg', payload: { type: 'user_message', message: t.said } })
    if (!t.repeat) {
      input += t.input
      cached += t.cached
      out += t.out
    }
    lines.push({ type: 'event_msg', payload: { type: 'token_count', info: {
      total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: out, reasoning_output_tokens: 0, total_tokens: input + out },
      last_token_usage: { input_tokens: t.input, cached_input_tokens: t.cached, output_tokens: t.out },
    } } })
  }
  return `${lines.map((l) => JSON.stringify(l)).join('\n')}\nnot a line of JSON\n`
}

const turnA1 = { said: 'ROWS-A1', input: 1101, cached: 101, out: 11 }
const turnA2 = { said: 'ROWS-A2', input: 1202, cached: 202, out: 12 }
const convA = () => readConversation(sessionFile(A, [turnA1, turnA2]))
const convB = () => readConversation(sessionFile(B, [{ said: 'ROWS-B1', input: 2101, cached: 301, out: 21 }, { said: 'ROWS-B2', input: 2202, cached: 402, out: 22 }]))
const convOwn = () => readConversation(sessionFile(OWN, [{ said: 'ROWS-OWN', input: 3101, cached: 501, out: 31 }]))

describe('a session file, read', () => {
  it('its id, what the user asked, and one turn for each usage event with the input split into cached and not', () => {
    const c = convA()
    expect(c.id).toBe(A)
    expect(c.said).toEqual(['ROWS-A1', 'ROWS-A2'])
    expect(c.turns.map(({ inTok, cacheReadTok, outTok }) => [inTok, cacheReadTok, outTok])).toEqual([[1000, 101, 11], [1000, 202, 12]])
    expect(repeatsIn(c.turns)).toBe(0)
  })

  it('reads the other history of a user message, keeps the first meta, and counts a repeat of the total before', () => {
    const text = `${sessionFile(A, [turnA1, { input: 1101, cached: 101, out: 11, repeat: true }])}${JSON.stringify({ type: 'session_meta', payload: { id: B } })}\n${JSON.stringify({ type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ text: 'again' }] } } })}\n`
    const c = readConversation(text)
    expect(c.id).toBe(A)
    expect(c.said).toEqual(['ROWS-A1', 'again'])
    expect(c.turns.length).toBe(2)
    expect(repeatsIn(c.turns)).toBe(1)
  })
})

const HOME_A = '/data/codex-realms/realm-a'
const HOME_B = '/data/codex-realms/realm-b'
const program = (pid: number, id: string, home: string | null, name = 'codex') => ({ pid, name, commandLine: `/prefix/bin/${name} resume ${id} -c x=1`, codexHome: home })

/** Row 9 as it should read. */
const nine = (): Row9Reading => ({
  tabs: [
    { label: 'tab A', accountId: 'acct-a', home: HOME_A, conversationId: A, prompts: ['ROWS-A1', 'ROWS-A2'] },
    { label: 'tab B', accountId: 'acct-b', home: HOME_B, conversationId: B, prompts: ['ROWS-B1', 'ROWS-B2'] },
  ],
  saved: [{ label: 'tab A', providerAccountId: 'acct-a', resumeUuid: A }, { label: 'tab B', providerAccountId: 'acct-b', resumeUuid: B }],
  running: [program(1, A, HOME_A), program(2, B, HOME_B), { pid: 3, name: 'node', commandLine: `node codex.js resume ${A}`, codexHome: HOME_A }],
  listShown: [],
  folders: [{ label: 'tab A', conversations: [convA()] }, { label: 'tab B', conversations: [convB()] }],
  sameFolder: (a, b) => a === b,
})

describe('row 9: a restored tab resumes in its own account folder', () => {
  const after = (change: (r: Row9Reading) => Partial<Row9Reading>): string => {
    const r = nine()
    return row9Faults({ ...r, ...change(r) }).join('\n')
  }

  it('passes the reading that is as the row says, with a node in front whose folder was not read', () => {
    expect(row9Faults(nine())).toEqual([])
    expect(after((r) => ({ running: [...r.running, { pid: 4, name: 'cmd.exe', commandLine: `cmd /c codex.cmd resume ${B}`, codexHome: null, unreadable: 'no' }] }))).toBe('')
  })

  it('fails a tab not saved, saved with another account, or saved with another conversation', () => {
    expect(after((r) => ({ saved: r.saved.slice(1) }))).toContain('tab A was not saved')
    expect(after((r) => ({ saved: [{ ...r.saved[0], providerAccountId: 'acct-b' }, r.saved[1]] }))).toContain('tab A was saved with another account')
    expect(after((r) => ({ saved: [{ ...r.saved[0], resumeUuid: undefined }, r.saved[1]] }))).toContain('tab A was saved with conversation undefined')
  })

  it('fails a resume list, no program resuming, a shim alone, and a program given another folder or none', () => {
    expect(after(() => ({ listShown: ['tab B'] }))).toContain('tab B drew the resume list')
    expect(after((r) => ({ running: r.running.filter((p) => p.pid !== 2) }))).toContain('no running Codex resuming the conversation of tab B')
    expect(after((r) => ({ running: r.running.filter((p) => p.pid !== 1) }))).toContain('no running Codex resuming the conversation of tab A')
    expect(after((r) => ({ running: [r.running[0], program(2, B, HOME_A)] }))).toContain('codex 2, resuming the conversation of tab B, was given another account folder')
    expect(after((r) => ({ running: [...r.running, { ...r.running[2], codexHome: HOME_B }] }))).toContain('node 3, resuming the conversation of tab A, was given another account folder')
    expect(after((r) => ({ running: [r.running[0], program(2, B, HOME_B), program(5, B, null)] }))).toContain('the Codex of tab B (5) was not read: it was given none')
    expect(after((r) => ({ running: [r.running[0], { ...program(2, B, null), unreadable: 'denied' }] }))).toContain('was not read: denied')
  })

  it("fails a second conversation, a lost prompt, and the other tab's prompt in a conversation", () => {
    expect(after((r) => ({ folders: [{ label: 'tab A', conversations: [convA(), convOwn()] }, r.folders[1]] }))).toContain('the account folder of tab A holds aaaaaaaa..111111, cccccccc..333333, not only aaaaaaaa..111111')
    expect(after((r) => ({ folders: [r.folders[0], { label: 'tab B', conversations: [] }] }))).toContain('holds no conversation')
    expect(after((r) => ({ folders: [r.folders[0]] }))).toContain('the account folder of tab B was not read')
    expect(after((r) => ({ folders: [{ label: 'tab A', conversations: [{ ...convA(), said: ['ROWS-A1'] }] }, r.folders[1]] }))).toContain('does not hold ROWS-A2')
    expect(after((r) => ({ folders: [{ label: 'tab A', conversations: [{ ...convA(), said: ['ROWS-A1', 'ROWS-A2', 'ROWS-B2'] }] }, r.folders[1]] }))).toContain('holds ROWS-B2, which was typed into tab B')
  })

  it('proves nothing from one tab, and reads a resume by its whole id', () => {
    expect(row9Faults({ ...nine(), tabs: nine().tabs.slice(0, 1) })[0]).toContain('nothing is proven')
    expect(resumes(`codex.exe resume ${A} -c x`, A)).toBe(true)
    expect(resumes(`"C:\\x\\codex.cmd" resume "${A}"`, A)).toBe(true)
    expect(resumes(`codex ${A}`, A)).toBe(false)
    expect(resumes(`codex resume ${B}`, A)).toBe(false)
    expect(resumes(`codex resume ${A}0`, A)).toBe(false)
    expect([isCodexProgram('codex'), isCodexProgram('codex.exe'), isCodexProgram('node'), isCodexProgram('codex.cmd')]).toEqual([true, true, false, false])
  })
})

/** The resume list as the app draws it, below what was on screen before. */
const list = (entries: Array<[string, string, string?]>): string[] => [
  '  an older line',
  '  \u256d\u2500 Resume Codex Conversation \u2500 /work/rows-project \u2500\u2500\u256e',
  '  \u2502',
  ...entries.flatMap(([title, meta, sub], i) => [
    `  \u2502   ${i + 1}  ${title}`,
    `  \u2502      ${meta}`,
    ...(sub ? [`  \u2502      ${sub}`] : []),
  ]),
  '  \u2502',
  '  \u2502   n  New conversation',
  '  \u2502',
  '  \u2570\u2500\u2500\u256f',
  '  >',
]

describe("row 33: a resume list holds its own account's conversation alone", () => {
  const own = { label: 'tab A', own: 'ROWS-A1', others: ['ROWS-B1', 'ROWS-B2', 'tab B', 'bbbbbbbb', 'ROWS-OWN'] }
  const faults = (rows: string[]) => row33Faults({ ...own, rows }).join('\n')

  it('passes one entry that shows its own first prompt, as a title or under the tab name', () => {
    expect(faults(list([['ROWS-A1', 'gpt-5.5 \u00b7 1m ago']]))).toBe('')
    expect(faults(list([['tab A', 'gpt-5.5 \u00b7 1m ago', 'ROWS-A1']]))).toBe('')
    expect(listEntries(resumeList(list([['one', '2 minutes ago'], ['two', 'x']]))!)).toBe(2)
  })

  it("fails a second entry, another's prompt, name or id, and a list without its own", () => {
    expect(faults(list([['ROWS-A1', 'm'], ['ROWS-B1', 'm']]))).toContain('offers 2 conversations')
    expect(faults(list([['ROWS-B1', 'm']]))).toContain('shows ROWS-B1, which is not its own')
    expect(faults(list([['ROWS-B1', 'm']]))).toContain('does not show its own conversation')
    expect(faults(list([['tab B', 'm', 'ROWS-A1']]))).toContain('shows tab B')
    expect(faults(list([['ROWS-A1', 'bbbbbbbb']]))).toContain('shows bbbbbbbb')
    expect(faults(list([['ROWS-A1', 'm', 'ROWS-OWN']]))).toContain('shows ROWS-OWN')
    expect(faults(list([]))).toContain('offers 0 conversations')
    expect(row33Faults({ ...own, others: [], rows: list([['ROWS-A1', 'm']]) }).join('\n')).toContain("nothing of another's was looked for")
  })

  it('reads the last list drawn, and none that is not whole', () => {
    expect(faults([...list([['ROWS-B1', 'm']]), ...list([['ROWS-A1', 'm']])])).toBe('')
    expect(faults(['  nothing here'])).toContain('was not read')
    expect(resumeList(list([['ROWS-A1', 'm']]).slice(0, 4))).toBeNull()
  })
})

const listed = (c: Conversation, accountKey: string, over: Partial<IndexRow> = {}): IndexRow => ({
  sessionId: c.id, accountKey, msgCount: c.turns.length,
  inTok: c.turns.reduce((n, t) => n + t.inTok, 0), cacheReadTok: c.turns.reduce((n, t) => n + t.cacheReadTok, 0), outTok: c.turns.reduce((n, t) => n + t.outTok, 0),
  costUsd: 0.01, unpricedTokens: 0, ...over,
})

const SOURCES: Row25Source[] = [
  { name: 'account A', key: 'codex:acct-a', prompts: 2, conversations: [convA()] },
  { name: 'account B', key: 'codex:acct-b', prompts: 2, conversations: [convB()] },
  { name: 'own', key: 'codex:external', prompts: 1, conversations: [convOwn()] },
]
const INDEX = [listed(convA(), 'codex:acct-a'), listed(convB(), 'codex:acct-b'), listed(convOwn(), 'codex:external')]

describe('row 25: each session under its own source, each turn priced once', () => {
  const faults = (index: IndexRow[], sources: Row25Source[] = SOURCES) => row25Faults(sources, index).join('\n')

  it('passes the index that says what the files say', () => {
    expect(row25Faults(SOURCES, INDEX)).toEqual([])
  })

  it('fails a session under another source, missing, listed twice, or one no file holds', () => {
    expect(faults([{ ...INDEX[0], accountKey: 'codex:external' }, INDEX[1], INDEX[2]])).toContain('gives the conversation of account A to codex:external')
    expect(faults(INDEX.slice(0, 2))).toContain('lists the conversation of own (cccccccc..333333) 0 times')
    expect(faults([...INDEX, INDEX[0]])).toContain('account A (aaaaaaaa..111111) 2 times')
    expect(faults([...INDEX, { ...INDEX[0], sessionId: 'dddddddd-4444' }])).toContain('1 Codex sessions no file of the run holds (dddddddd..d-4444)')
  })

  it('fails a count or a sum that is not the file\'s, and a turn with no price', () => {
    expect(faults([{ ...INDEX[0], msgCount: 3 }, INDEX[1], INDEX[2]])).toContain('counts 3 turns for account A; its file has 2 usage events')
    expect(faults([INDEX[0], { ...INDEX[1], inTok: INDEX[1].inTok + 1 }, INDEX[2]])).toContain('the index says inTok')
    expect(faults([INDEX[0], { ...INDEX[1], cacheReadTok: 0 }, INDEX[2]])).toContain('the index says cacheReadTok 0')
    expect(faults([INDEX[0], INDEX[1], { ...INDEX[2], outTok: 62 }])).toContain('the index says outTok 62 for own; its file adds up to 31')
    expect(faults([INDEX[0], INDEX[1], { ...INDEX[2], costUsd: null }])).toContain('not priced')
    expect(faults([INDEX[0], INDEX[1], { ...INDEX[2], unpricedTokens: 5 }])).toContain('not priced')
  })

  it('fails a file that does not hold one turn for each prompt, a source with no file, and no source', () => {
    expect(faults(INDEX, [{ ...SOURCES[0], prompts: 3 }, SOURCES[1], SOURCES[2]])).toContain('holds 2 turns for 3 prompts')
    expect(faults(INDEX.slice(1), [{ ...SOURCES[0], conversations: [] }, SOURCES[1], SOURCES[2]])).toContain('account A holds 0 session files')
    expect(row25Faults([], INDEX)[0]).toContain('no source')
  })

  it('counts a repeated total as the index does (AM3), and shows it in the counts', () => {
    const c = readConversation(sessionFile(A, [turnA1, turnA2, { input: 1202, cached: 202, out: 12, repeat: true }]))
    const sources = [{ ...SOURCES[0], conversations: [c] }]
    expect(row25Faults(sources, [listed(c, 'codex:acct-a')])).toEqual([])
    expect(row25Faults(sources, [listed(convA(), 'codex:acct-a')]).join('\n')).toContain('counts 2 turns for account A; its file has 3 usage events')
    expect(row25Counts(sources, [listed(c, 'codex:acct-a')])).toEqual([
      'account A, conversation aaaaaaaa..111111; file: 3 usage events, 1 repeating the total before, 2 turns, in 3000 cached 505 out 35; index: 3 turns, in 3000 cached 505 out 35, key codex:acct-a',
    ])
    expect(row25Counts(sources, [])[0]).toContain('index: not listed')
  })
})

describe('what a tab is asked', () => {
  it('a prompt and the answer to it that does not hold the prompt', () => {
    expect([rowPrompt('A1'), rowReply('A1')]).toEqual(['ROWS-A1', 'Done: ROWS A1'])
    expect(rowReply('A1')).not.toContain(rowPrompt('A1'))
  })
})
