/**
 * The judges of tests/e2e/codex-rows.spec.ts (rows 9, 21, 25 and 33 of the
 * Codex qualification): each passes a reading that is as the row says, and fails each
 * way the row can be broken. The file they judge runs only on a runner; these
 * run everywhere.
 */
import { describe, it, expect } from 'vitest'
import {
  readConversation, repeatsIn, resumes, isCodexProgram, row9Faults, resumeList, listEntries, row33Faults, row25Faults, row25Counts,
  priceInForce, costOf, ROWS_MODEL, SAVED_PRICE_LIST, APP_PRICE_LIST, row21Faults, ROWS_ALLOWANCE, type AccountPill, type PillWanted,
  rowPrompt, rowReply, type Row9Reading, type Conversation, type IndexRow, type Row25Source, type IndexReading, type SessionDetail, type ModelRow, type PriceInForce,
} from '../e2e/helpers/codex-row-judges'
import appPrices from '../../resources/codex-pricing.json'
import { ROW_ALLOWANCE } from '../integration/codex-plain-stand-in.mjs'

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

  it('fails a label saved more than once, whatever the second copy says', () => {
    expect(after((r) => ({ saved: [...r.saved, { ...r.saved[0], providerAccountId: 'acct-b' }] }))).toContain('tab A was saved 2 times')
    expect(after((r) => ({ saved: [...r.saved, r.saved[1]] }))).toContain('tab B was saved 2 times')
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

/** The price of the run's model in these cases, and what each file's tokens cost at it, worked out by hand:
 *  A 2000 in, 303 cached, 23 out; B 3600, 703, 43; this computer's own 2600, 501, 31. */
const PRICE: PriceInForce = { model: ROWS_MODEL, list: APP_PRICE_LIST, inputPer1M: 5, cachedInputPer1M: 1.25, outputPer1M: 30 }
const COST_A = 0.01106875
const COST_B = 0.02016875
const COST_OWN = 0.01455625
/** A's first turn alone: 1000 in, 101 cached, 11 out. */
const COST_A_FIRST_TURN = 0.00545625

const listed = (c: Conversation, accountKey: string, costUsd: number, over: Partial<IndexRow> = {}): IndexRow => ({
  sessionId: c.id, accountKey, msgCount: c.turns.length,
  inTok: c.turns.reduce((n, t) => n + t.inTok, 0), cacheReadTok: c.turns.reduce((n, t) => n + t.cacheReadTok, 0), outTok: c.turns.reduce((n, t) => n + t.outTok, 0),
  costUsd, unpricedTokens: 0, ...over,
})

const modelRow = (r: IndexRow): ModelRow => ({ model: ROWS_MODEL, costUsd: r.costUsd, inTok: r.inTok, outTok: r.outTok, cacheReadTok: r.cacheReadTok, cacheCreateTok: 0, msgCount: r.msgCount })
const detailOf = (r: IndexRow): SessionDetail => ({ sessionId: r.sessionId, costUsd: r.costUsd, byModel: [modelRow(r)] })
const reading = (rows: IndexRow[], details: SessionDetail[] = rows.map(detailOf)): IndexReading => ({ rows, details })

const SOURCES: Row25Source[] = [
  { name: 'account A', key: 'codex:acct-a', prompts: 2, conversations: [convA()] },
  { name: 'account B', key: 'codex:acct-b', prompts: 2, conversations: [convB()] },
  { name: 'own', key: 'codex:external', prompts: 1, conversations: [convOwn()] },
]
const INDEX = [listed(convA(), 'codex:acct-a', COST_A), listed(convB(), 'codex:acct-b', COST_B), listed(convOwn(), 'codex:external', COST_OWN)]

/** The reading with account A's detail changed. */
const withDetailA = (change: (d: SessionDetail) => SessionDetail): IndexReading => reading(INDEX, [change(detailOf(INDEX[0])), detailOf(INDEX[1]), detailOf(INDEX[2])])
/** The reading with account A's one model row changed. */
const withModelA = (over: Partial<ModelRow>): IndexReading => withDetailA((d) => ({ ...d, byModel: [{ ...d.byModel[0], ...over }] }))
/** The reading with every cost in it, the list's and the detail's, turned by one function. */
const costing = (turn: (cost: number) => number): IndexReading => {
  const rows = INDEX.map((r) => ({ ...r, costUsd: turn(r.costUsd!) }))
  return reading(rows)
}

describe('the price in force, as the app decides it', () => {
  const saved = { models: { [ROWS_MODEL]: { inputPer1M: 4, cachedInputPer1M: 0.5, outputPer1M: 20 } } }

  it('is the entry of the list the run saved, when it has one', () => {
    expect(priceInForce(ROWS_MODEL, saved, appPrices)).toEqual({ model: ROWS_MODEL, list: SAVED_PRICE_LIST, inputPer1M: 4, cachedInputPer1M: 0.5, outputPer1M: 20 })
  })

  it('is the entry of the list that comes with the app with no saved list, one that does not name the model, or an entry that is not a price', () => {
    const builtIn = { model: ROWS_MODEL, list: APP_PRICE_LIST, inputPer1M: 5, cachedInputPer1M: 1.25, outputPer1M: 30 }
    for (const none of [null, {}, { models: {} }, { models: { 'another-model': saved.models[ROWS_MODEL] } },
      { models: { [ROWS_MODEL]: { inputPer1M: '4', cachedInputPer1M: null, outputPer1M: 20 } } },
      { models: { [ROWS_MODEL]: { inputPer1M: 4, outputPer1M: 20 } } },
      { models: { [ROWS_MODEL]: { inputPer1M: 0, cachedInputPer1M: null, outputPer1M: 0 } } }]) {
      expect(priceInForce(ROWS_MODEL, none, appPrices), JSON.stringify(none)).toEqual(builtIn)
    }
  })

  it('charges cached input at the input rate for a model with no cached rate, and names no price for a model neither list holds', () => {
    expect(priceInForce('m', { models: { m: { inputPer1M: 2, cachedInputPer1M: null, outputPer1M: 8 } } }, {})?.cachedInputPer1M).toBe(2)
    expect(priceInForce('not-listed', saved, appPrices)).toBeNull()
  })

  it('costs every usage event of a file: uncached input, cached input and output, each at its rate', () => {
    expect(costOf(convA().turns, PRICE)).toBeCloseTo(COST_A, 12)
    expect(costOf(convB().turns, PRICE)).toBeCloseTo(COST_B, 12)
    expect(costOf(convOwn().turns, PRICE)).toBeCloseTo(COST_OWN, 12)
    expect(costOf(convA().turns.slice(0, 1), PRICE)).toBeCloseTo(COST_A_FIRST_TURN, 12)
  })
})

describe('row 25: each session under its own source, each turn priced once', () => {
  const faultsOf = (read: IndexReading, sources: Row25Source[] = SOURCES, price: PriceInForce | null = PRICE) => row25Faults(sources, read, price).join('\n')
  const faults = (rows: IndexRow[], sources: Row25Source[] = SOURCES) => faultsOf(reading(rows), sources)

  it('passes the index that says what the files say, at the price in force', () => {
    expect(row25Faults(SOURCES, reading(INDEX), PRICE)).toEqual([])
  })

  it('fails every cost doubled', () => {
    const said = faultsOf(costing((c) => c * 2))
    expect(said).toContain('the list of sessions prices account A at 0.0221375')
    expect(said).toContain('the total of the detail prices account B at')
    expect(said).toContain(`the ${ROWS_MODEL} row of the detail prices own at`)
  })

  it('fails a cost a hundred times too high', () => {
    expect(faultsOf(costing((c) => c * 100))).toContain('the list of sessions prices account A at 1.10687')
  })

  it("fails one turn's cost missing, in the list and in the detail, the tokens being right", () => {
    const rows = [{ ...INDEX[0], costUsd: COST_A_FIRST_TURN }, INDEX[1], INDEX[2]]
    const said = faultsOf(reading(rows))
    expect(said).toContain('the list of sessions prices account A at 0.00545625')
    expect(said).toContain(`the ${ROWS_MODEL} row of the detail prices account A at 0.00545625`)
    expect(said).not.toContain('account B')
  })

  it('fails a wrong cost in the list alone, or in the detail alone, and a cost that is not there', () => {
    expect(faults([{ ...INDEX[0], costUsd: COST_B }, INDEX[1], INDEX[2]])).toContain('the list of sessions prices account A at')
    expect(faultsOf(withDetailA((d) => ({ ...d, costUsd: COST_A * 2 })))).toContain('the total of the detail prices account A at')
    expect(faultsOf(withModelA({ costUsd: COST_A * 2 }))).toContain(`the ${ROWS_MODEL} row of the detail prices account A at`)
    expect(faultsOf(withModelA({ costUsd: null }))).toContain(`the ${ROWS_MODEL} row of the detail prices account A at null`)
  })

  it('fails another model', () => {
    expect(faultsOf(withModelA({ model: 'gpt-5.5-pro' }))).toContain(`names the model gpt-5.5-pro; the run used ${ROWS_MODEL}`)
  })

  it('fails cache-write tokens, which no file of the run holds', () => {
    expect(faultsOf(withModelA({ cacheCreateTok: 500 }))).toContain('counts 500 cache-write tokens')
  })

  it('fails a detail row twice, no model row, and a detail that was not read', () => {
    expect(faultsOf(withDetailA((d) => ({ ...d, byModel: [d.byModel[0], d.byModel[0]] })))).toContain(`holds 2 model rows (${ROWS_MODEL}, ${ROWS_MODEL}), not one`)
    expect(faultsOf(withDetailA((d) => ({ ...d, byModel: [] })))).toContain('holds 0 model rows (none), not one')
    expect(faultsOf(reading(INDEX, INDEX.slice(1).map(detailOf)))).toContain('the detail of the conversation of account A was not read')
  })

  it("fails a detail whose counts are not the file's", () => {
    expect(faultsOf(withModelA({ msgCount: 4 }))).toContain('counts 4 turns for gpt-5.5; its file has 2 usage events')
    expect(faultsOf(withModelA({ inTok: 4000 }))).toContain('says inTok 4000 for gpt-5.5; its file adds up to 2000')
    expect(faultsOf(withModelA({ cacheReadTok: 0 }))).toContain('says cacheReadTok 0')
    expect(faultsOf(withModelA({ outTok: 46 }))).toContain('says outTok 46')
  })

  it('proves no cost with no price for the model', () => {
    expect(faultsOf(reading(INDEX), SOURCES, null)).toContain('no price list names gpt-5.5')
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
    expect(row25Faults([], reading(INDEX), PRICE)[0]).toContain('no source')
  })

  it('counts a repeated total as the index does (AM3), and shows it and the cost in the counts', () => {
    const c = readConversation(sessionFile(A, [turnA1, turnA2, { input: 1202, cached: 202, out: 12, repeat: true }]))
    const sources = [{ ...SOURCES[0], conversations: [c] }]
    const all = reading([listed(c, 'codex:acct-a', 0.01668125)])
    const once = reading([listed(convA(), 'codex:acct-a', COST_A)])
    expect(row25Faults(sources, all, PRICE)).toEqual([])
    expect(row25Faults(sources, once, PRICE).join('\n')).toContain('counts 2 turns for account A; its file has 3 usage events')
    expect(row25Counts(sources, [{ when: 'before', reading: once }, { when: 'after', reading: all }], PRICE)).toEqual([
      'account A, conversation aaaaaaaa..111111; file: 3 usage events, 1 repeating the total before, 2 turns, in 3000 cached 505 out 35; '
      + 'before: index 2 turns, in 2000 cached 303 out 23, key codex:acct-a, cost 0.01106875; detail gpt-5.5: 2 turns, in 2000 cached 303 out 23 cache-write 0, cost 0.01106875; detail total 0.01106875; '
      + 'after: index 3 turns, in 3000 cached 505 out 35, key codex:acct-a, cost 0.01668125; detail gpt-5.5: 3 turns, in 3000 cached 505 out 35 cache-write 0, cost 0.01668125; detail total 0.01668125; '
      + "expected cost 0.01668125 at 5 input, 1.25 cached, 30 output per million tokens of gpt-5.5 (the list that comes with the app, resources/codex-pricing.json)",
    ])
    const [line] = row25Counts(sources, [{ when: 'before', reading: reading([]) }, { when: 'after', reading: reading([listed(c, 'codex:acct-a', 1)], []) }], null)
    expect(line).toContain('before: not listed; after: index 3 turns')
    expect(line).toContain('cost 1.00000000; detail not read; no expected cost: no price list names gpt-5.5')
  })
})

describe('what a tab is asked', () => {
  it('a prompt and the answer to it that does not hold the prompt', () => {
    expect([rowPrompt('A1'), rowReply('A1')]).toEqual(['ROWS-A1', 'Done: ROWS A1'])
    expect(rowReply('A1')).not.toContain(rowPrompt('A1'))
  })
})

describe('row 21: two accounts live at once, a pill for each with its own figures', () => {
  const wanted: PillWanted[] = [{ name: 'One', figures: { '5h': 11, Weekly: 31 } }, { name: 'Two', figures: { '5h': 22, Weekly: 42 } }]
  const pill = (label: string, five: number, week: number): AccountPill => ({ label, groups: ['codex'], meters: [{ window: '5h', used: five }, { window: 'Weekly', used: week }] })
  const pills = [pill('One', 11, 31), pill('Two', 22, 42)]

  it('passes one pill for each account with that account\'s figures, in either order', () => {
    expect(row21Faults(wanted, pills)).toEqual([])
    expect(row21Faults(wanted, [...pills].reverse())).toEqual([])
  })

  it('fails a missing, a shared, a swapped or a third pill, and figures that prove nothing', () => {
    expect(row21Faults(wanted, []).join('\n')).toContain('holds 0 account pills for 2 accounts live')
    expect(row21Faults(wanted, [pills[0]]).join('\n')).toContain('holds 0 pills for Two')
    expect(row21Faults(wanted, [...pills, pill('Three', 1, 2)]).join('\n')).toContain('holds 3 account pills')
    expect(row21Faults(wanted, [pills[0], pill('One', 22, 42)]).join('\n')).toContain('holds 2 pills for One')
    expect(row21Faults(wanted, [pill('One', 22, 42), pill('Two', 11, 31)]).join('\n')).toContain('the pill of One reads {"5h":22,"Weekly":42}')
    expect(row21Faults(wanted, [pills[0], { label: 'Two', groups: ['codex'], meters: [] }]).join('\n')).toContain('the pill of Two reads {} on 0 meters')
    // The right figures, shown twice: the count says what is wrong.
    expect(row21Faults(wanted, [{ ...pills[0], meters: [...pills[0].meters, ...pills[0].meters] }, pills[1]]).join('\n')).toContain('on 4 meters, not {"5h":11,"Weekly":31} on 2')
    expect(row21Faults([wanted[0], { name: 'Two', figures: wanted[0].figures }], [pills[0], pill('Two', 11, 31)]).join('\n')).toContain('given the same figures')
    expect(row21Faults([wanted[0]], pills)[0]).toContain('fewer than two accounts')
  })

  it("fails a pill with no group, with another provider's group, or with two", () => {
    const grouped = (groups: string[]): AccountPill[] => [{ ...pills[0], groups }, pills[1]]
    expect(row21Faults(wanted, grouped([]))).toEqual(['row 21: the pill of One holds no group, not one Codex group'])
    expect(row21Faults(wanted, grouped(['claude']))).toEqual(['row 21: the pill of One holds the groups claude, not one Codex group'])
    expect(row21Faults(wanted, grouped(['codex', 'codex']))).toEqual(['row 21: the pill of One holds the groups codex, codex, not one Codex group'])
    expect(row21Faults(wanted, grouped(['claude', 'codex']))).toEqual(['row 21: the pill of One holds the groups claude, codex, not one Codex group'])
  })

  it('looks for the figures the stand-in model sends', () => {
    expect(ROWS_ALLOWANCE).toEqual(ROW_ALLOWANCE)
  })
})
