/**
 * What tests/e2e/codex-rows.spec.ts judges (rows 9, 25 and 33 of
 * docs/wp1/evidence/release-qualification.md, section 4): readings in, fault
 * sentences out. No Playwright, no files and no processes, so
 * tests/unit/e2e-codex-row-judges.test.ts runs each judge on readings that pass
 * and on readings that must fail. A reading that was not taken is a fault,
 * never a pass.
 */

/** One `token_count` event of a session file that carries a total: the index prices one turn for each. */
export interface UsageTurn {
  /** The cumulative total the event carries, as text, to tell a repeat. */
  total: string
  inTok: number
  cacheReadTok: number
  outTok: number
}

/** One Codex session file, read. */
export interface Conversation { id: string; said: string[]; turns: UsageTurn[] }

const TOTAL_FIELDS = ['input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens', 'total_tokens'] as const

/**
 * A session file's text: its id (the first `session_meta`), the user's messages
 * in either history Codex writes, and every usage event, counted here as the
 * index's rule reads it (each `token_count` with a total; the turn is the last
 * usage, its input split into cached and not). Lines that do not parse are not
 * counted.
 */
export function readConversation(text: string): Conversation {
  let id = ''
  const said: string[] = []
  const turns: UsageTurn[] = []
  for (const line of text.split('\n')) {
    let row: { type?: string; payload?: Record<string, any> }
    try { row = JSON.parse(line) } catch { continue }
    const p = row?.payload ?? {}
    if (row?.type === 'session_meta' && !id && typeof p.id === 'string') id = p.id
    if (row?.type !== 'event_msg') continue
    if (p.type === 'user_message') said.push(String(p.message ?? ''))
    if (p.type === 'item_completed' && p.item?.type === 'UserMessage') said.push((p.item.content ?? []).map((c: { text?: string }) => c?.text ?? '').join(' '))
    const info = p.type === 'token_count' ? p.info : undefined
    if (!info?.total_token_usage) continue
    const total = info.total_token_usage
    const u = info.last_token_usage ?? total
    const cached = Number(u.cached_input_tokens ?? 0)
    turns.push({
      total: JSON.stringify(TOTAL_FIELDS.map((f) => total[f] ?? null)),
      inTok: Math.max(0, Number(u.input_tokens ?? 0) - cached),
      cacheReadTok: cached,
      outTok: Number(u.output_tokens ?? 0),
    })
  }
  return { id, said, turns }
}

/** The events that repeat the total of the event before them exactly. */
export function repeatsIn(turns: readonly UsageTurn[]): number {
  return turns.filter((t, i) => i > 0 && t.total === turns[i - 1].total).length
}

/** The one model every turn of the run is asked of: every config and Codex home of the run names it, and row 25 reads it back from the index. */
export const ROWS_MODEL = 'gpt-5.5'

/** What a row's tab is asked, and the stand-in model's answer to it (tests/integration/codex-plain-stand-in.mjs). */
export const rowPrompt = (tag: string): string => `ROWS-${tag}`
export const rowReply = (tag: string): string => `Done: ROWS ${tag}`

/** An id as a line shows it: its start is the time, so the end tells two made together apart. */
export const shortId = (id: string): string => (id.length > 8 ? `${id.slice(0, 8)}..${id.slice(-6)}` : id)
const holds = (said: readonly string[], text: string): boolean => said.some((s) => s.includes(text))

/* ---------- row 9 ---------- */

/** One tab before the relaunch: the account it was made with, that account's own folder, its conversation and what it was asked. */
export interface RowTab { label: string; accountId: string; home: string; conversationId: string; prompts: readonly string[] }

/** A running process whose command line names one of the conversations, with the CODEX_HOME it was given (null: none, or not read). */
export interface ProgramReading { pid: number; name: string; commandLine: string; codexHome: string | null; unreadable?: string }

export interface Row9Reading {
  tabs: readonly RowTab[]
  /** The sessions the app saved at the quit. */
  saved: ReadonlyArray<{ label: string; providerAccountId?: unknown; resumeUuid?: unknown }>
  /** The processes that name a conversation, after the relaunch. */
  running: readonly ProgramReading[]
  /** The tabs that drew the resume list after the relaunch. */
  listShown: readonly string[]
  /** Each account folder's conversations after the second prompts, by tab. */
  folders: ReadonlyArray<{ label: string; conversations: readonly Conversation[] }>
  sameFolder: (a: string, b: string) => boolean
}

/** Whether a command line resumes that conversation (`resume <id>`, quoted or not). */
export function resumes(commandLine: string, id: string): boolean {
  return new RegExp(`(^|[\\s"'\\\\/])resume["']?\\s+["']?${id}(?![0-9a-fA-F-])`).test(commandLine)
}

/** The Codex program itself, not the shell or the node that starts it. */
export const isCodexProgram = (name: string): boolean => /^codex(\.exe)?$/i.test(name)

/** Row 9: a tab restored after a relaunch keeps its account and resumes in that account's folder. */
export function row9Faults(r: Row9Reading): string[] {
  if (r.tabs.length < 2) return ['row 9: fewer than two tabs were read, so nothing is proven']
  const faults: string[] = []
  for (const t of r.tabs) {
    const savedAs = r.saved.filter((s) => s.label === t.label)
    if (savedAs.length > 1) faults.push(`row 9: ${t.label} was saved ${savedAs.length} times at the quit`)
    const saved = savedAs[0]
    if (!saved) faults.push(`row 9: ${t.label} was not saved at the quit`)
    else {
      if (saved.providerAccountId !== t.accountId) faults.push(`row 9: ${t.label} was saved with another account (${String(saved.providerAccountId)})`)
      if (saved.resumeUuid !== t.conversationId) faults.push(`row 9: ${t.label} was saved with conversation ${String(saved.resumeUuid)}, and had ${shortId(t.conversationId)}`)
    }
    if (r.listShown.includes(t.label)) faults.push(`row 9: ${t.label} drew the resume list after the relaunch instead of resuming`)

    const naming = r.running.filter((p) => resumes(p.commandLine, t.conversationId))
    if (!naming.some((p) => isCodexProgram(p.name) && p.codexHome !== null)) {
      faults.push(`row 9: no running Codex resuming the conversation of ${t.label} (${shortId(t.conversationId)}) was read with its account folder`)
    }
    for (const p of naming) {
      if (p.codexHome === null) {
        if (isCodexProgram(p.name)) faults.push(`row 9: the account folder of the Codex of ${t.label} (${p.pid}) was not read: ${p.unreadable ?? 'it was given none'}`)
      } else if (!r.sameFolder(p.codexHome, t.home)) {
        faults.push(`row 9: ${p.name} ${p.pid}, resuming the conversation of ${t.label}, was given another account folder (${p.codexHome})`)
      }
    }

    const folder = r.folders.find((f) => f.label === t.label)
    if (!folder) faults.push(`row 9: the account folder of ${t.label} was not read`)
    else if (folder.conversations.length !== 1 || folder.conversations[0].id !== t.conversationId) {
      faults.push(`row 9: the account folder of ${t.label} holds ${folder.conversations.map((c) => shortId(c.id)).join(', ') || 'no conversation'}, not only ${shortId(t.conversationId)}`)
    } else {
      const c = folder.conversations[0]
      for (const prompt of t.prompts) if (!holds(c.said, prompt)) faults.push(`row 9: the conversation of ${t.label} does not hold ${prompt}`)
      for (const other of r.tabs) {
        if (other === t) continue
        for (const prompt of other.prompts) if (holds(c.said, prompt)) faults.push(`row 9: the conversation of ${t.label} holds ${prompt}, which was typed into ${other.label}`)
      }
    }
  }
  return faults
}

/* ---------- row 33 ---------- */

const LIST_HEAD = /Resume Codex Conversation/
const LIST_FOOT = /\bn\s+New conversation\b/
/** One conversation's first row in the list: the box's side, the number, the title. */
const LIST_ENTRY = /^\s*\u2502 {2,4}\d+ {2}\S/

/** The rows of the resume list on screen (the last one drawn, between its title and New conversation), or null when there is none, or it is not whole. */
export function resumeList(rows: readonly string[]): string[] | null {
  let head = -1
  for (let i = 0; i < rows.length; i++) if (LIST_HEAD.test(rows[i])) head = i
  if (head < 0) return null
  const foot = rows.findIndex((l, i) => i > head && LIST_FOOT.test(l))
  return foot < 0 ? null : rows.slice(head + 1, foot)
}

/** The conversations the list offers. */
export const listEntries = (box: readonly string[]): number => box.filter((l) => LIST_ENTRY.test(l)).length

export interface Row33Reading {
  label: string
  /** The tab's terminal, row by row, with its list on screen. */
  rows: readonly string[]
  /** What this tab's conversation was first asked. */
  own: string
  /** Nothing of these may be in the list: the other account's prompts, tab name and conversation id, and this computer's own. */
  others: readonly string[]
}

/** Row 33: an account's resume list holds its own conversation and nothing of another's. */
export function row33Faults(r: Row33Reading): string[] {
  const box = resumeList(r.rows)
  if (!box) return [`row 33: the resume list of ${r.label} was not read`]
  const faults: string[] = []
  const entries = listEntries(box)
  if (entries !== 1) faults.push(`row 33: the resume list of ${r.label} offers ${entries} conversations, not its one`)
  const text = box.join('\n')
  if (!text.includes(r.own)) faults.push(`row 33: the resume list of ${r.label} does not show its own conversation (${r.own})`)
  if (!r.others.length) faults.push(`row 33: nothing of another's was looked for in the list of ${r.label}`)
  for (const other of r.others) if (text.includes(other)) faults.push(`row 33: the resume list of ${r.label} shows ${other}, which is not its own`)
  return faults
}

/* ---------- row 25 ---------- */

/** A session as the app's index lists it. */
export interface IndexRow {
  sessionId: string
  accountKey: string
  msgCount: number
  inTok: number
  outTok: number
  cacheReadTok: number
  costUsd: number | null
  unpricedTokens: number
}

/** One source of session files: a folder the run filled, the key the index gives it, and the prompts the run sent into it. */
export interface Row25Source { name: string; key: string; prompts: number; conversations: readonly Conversation[] }

/** One model's figures in the app's detail of a session (`byModel`). */
export interface ModelRow {
  model: string
  costUsd: number | null
  inTok: number
  outTok: number
  cacheReadTok: number
  cacheCreateTok: number
  msgCount: number
}

/** The app's detail of one session (`tokenomics.sessionDetail`), as far as row 25 reads it. */
export interface SessionDetail { sessionId: string; costUsd: number | null; byModel: readonly ModelRow[] }

/** One reading of the app's usage index: the Codex sessions it lists, and its detail of each. */
export interface IndexReading { rows: readonly IndexRow[]; details: readonly SessionDetail[] }

/** A model's price per million tokens, and the list it was read from. A model with no cached rate carries its input rate there. */
export interface PriceInForce { model: string; list: string; inputPer1M: number; cachedInputPer1M: number; outputPer1M: number }

export const SAVED_PRICE_LIST = 'the list the run saved, CONFIG/openai-model-pricing.json'
export const APP_PRICE_LIST = 'the list that comes with the app, resources/codex-pricing.json'

/** One price list's entry for a model, or null where it holds none that can be used. */
function listedPrice(list: unknown, model: string): Pick<PriceInForce, 'inputPer1M' | 'cachedInputPer1M' | 'outputPer1M'> | null {
  const p = (list as { models?: Record<string, Record<string, unknown> | undefined> } | null)?.models?.[model]
  const rate = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
  if (!p || !rate(p.inputPer1M) || !rate(p.outputPer1M) || (p.inputPer1M === 0 && p.outputPer1M === 0)) return null
  if (p.cachedInputPer1M !== null && !rate(p.cachedInputPer1M)) return null
  return { inputPer1M: p.inputPer1M, cachedInputPer1M: p.cachedInputPer1M ?? p.inputPer1M, outputPer1M: p.outputPer1M }
}

/**
 * The price in force for a model, as the app decides it: the entry of the list
 * the run saved when it has one, else the entry of the list that comes with the
 * app; null when neither names the model. The rule stands in src:
 *   - src/main/providers/codex/pricing.ts: priceForModel takes the live list's
 *     entry for the exact id, else resources/codex-pricing.json;
 *     parseCachedCodexPricing drops a saved entry that is not a price; and
 *     codexCachedInputPer1M makes a missing cached rate the input rate;
 *   - src/main/tokenomics/tk-pricing.ts: the live list is kept as
 *     CONFIG/openai-model-pricing.json (the name is `savedAs` of CODEX_PRICING,
 *     src/main/providers/codex/index.ts) and read back from there.
 * Worked out here on its own: none of those functions is used.
 */
export function priceInForce(model: string, saved: unknown, comesWithApp: unknown): PriceInForce | null {
  const fromSaved = listedPrice(saved, model)
  if (fromSaved) return { model, list: SAVED_PRICE_LIST, ...fromSaved }
  const fromApp = listedPrice(comesWithApp, model)
  return fromApp ? { model, list: APP_PRICE_LIST, ...fromApp } : null
}

const sum = (turns: readonly UsageTurn[], f: 'inTok' | 'outTok' | 'cacheReadTok'): number => turns.reduce((n, t) => n + t[f], 0)

/** What the usage events of a session file cost at a price, a repeated total included, as the index counts them (AM3). */
export function costOf(turns: readonly UsageTurn[], price: PriceInForce): number {
  return (sum(turns, 'inTok') * price.inputPer1M + sum(turns, 'cacheReadTok') * price.cachedInputPer1M + sum(turns, 'outTok') * price.outputPer1M) / 1e6
}

/** Two sums of money the same but for rounding: far below the price of one token. */
const sameCost = (a: unknown, b: number): boolean => typeof a === 'number' && Math.abs(a - b) < 1e-9

/** What one conversation's detail must say, against its file and the price. */
function detailFaults(name: string, c: Conversation, row: IndexRow, detail: SessionDetail, price: PriceInForce | null): string[] {
  const faults: string[] = []
  if (detail.byModel.length !== 1) {
    faults.push(`row 25: the detail of ${name} holds ${detail.byModel.length} model rows (${detail.byModel.map((m) => m.model).join(', ') || 'none'}), not one`)
  }
  for (const m of detail.byModel) {
    if (m.model !== ROWS_MODEL) faults.push(`row 25: the detail of ${name} names the model ${m.model}; the run used ${ROWS_MODEL}`)
    if (m.msgCount !== c.turns.length) faults.push(`row 25: the detail of ${name} counts ${m.msgCount} turns for ${m.model}; its file has ${c.turns.length} usage events`)
    for (const f of ['inTok', 'cacheReadTok', 'outTok'] as const) {
      if (m[f] !== sum(c.turns, f)) faults.push(`row 25: the detail of ${name} says ${f} ${m[f]} for ${m.model}; its file adds up to ${sum(c.turns, f)}`)
    }
    if (m.cacheCreateTok !== 0) faults.push(`row 25: the detail of ${name} counts ${m.cacheCreateTok} cache-write tokens; its file has none`)
  }
  if (!price) return faults
  const expected = costOf(c.turns, price)
  const costs: Array<[string, number | null]> = [
    ['the list of sessions', row.costUsd],
    ['the total of the detail', detail.costUsd],
    ...detail.byModel.map((m): [string, number | null] => [`the ${m.model} row of the detail`, m.costUsd]),
  ]
  for (const [where, cost] of costs) {
    if (!sameCost(cost, expected)) faults.push(`row 25: ${where} prices ${name} at ${String(cost)}; its file's tokens cost ${expected} at the price in force`)
  }
  return faults
}

/**
 * Row 25: each source's sessions are listed once, under that source's key, with
 * each turn of its file priced once: the list's tokens and turns are the file's,
 * the detail holds the one model of the run with those same figures and no
 * cache writes, and the cost, in both, is the file's tokens at the price in
 * force. The one limit the row allows
 * (docs/wp1/owner-decisions-2026-10-13.md, AM3): an event that repeats the total
 * before it exactly is priced again, so the index counts every event, and the
 * events that are not repeats must be one for each prompt.
 */
export function row25Faults(sources: readonly Row25Source[], reading: IndexReading, price: PriceInForce | null): string[] {
  if (!sources.length) return ['row 25: no source of session files was read']
  const { rows } = reading
  const faults: string[] = []
  if (!price) faults.push(`row 25: no price list names ${ROWS_MODEL}, the model of the run, so no cost is proven`)
  const known = new Set<string>()
  for (const s of sources) {
    if (s.conversations.length !== 1) faults.push(`row 25: ${s.name} holds ${s.conversations.length} session files, not one`)
    for (const c of s.conversations) {
      known.add(c.id)
      const once = c.turns.length - repeatsIn(c.turns)
      if (once !== s.prompts) faults.push(`row 25: the session file of ${s.name} holds ${once} turns for ${s.prompts} prompts`)
      const listed = rows.filter((r) => r.sessionId === c.id)
      if (listed.length !== 1) {
        faults.push(`row 25: the index lists the conversation of ${s.name} (${shortId(c.id)}) ${listed.length} times`)
        continue
      }
      const row = listed[0]
      if (row.accountKey !== s.key) faults.push(`row 25: the index gives the conversation of ${s.name} to ${row.accountKey || 'nobody'}, not ${s.key}`)
      if (row.msgCount !== c.turns.length) faults.push(`row 25: the index counts ${row.msgCount} turns for ${s.name}; its file has ${c.turns.length} usage events`)
      for (const f of ['inTok', 'cacheReadTok', 'outTok'] as const) {
        if (row[f] !== sum(c.turns, f)) faults.push(`row 25: the index says ${f} ${row[f]} for ${s.name}; its file adds up to ${sum(c.turns, f)}`)
      }
      if (row.unpricedTokens !== 0 || !(typeof row.costUsd === 'number' && row.costUsd > 0)) {
        faults.push(`row 25: the turns of ${s.name} are not priced (cost ${String(row.costUsd)}, ${row.unpricedTokens} tokens with no price)`)
      }
      const detail = reading.details.find((d) => d.sessionId === c.id)
      if (!detail) faults.push(`row 25: the detail of the conversation of ${s.name} was not read`)
      else faults.push(...detailFaults(s.name, c, row, detail, price))
    }
  }
  const extra = rows.filter((r) => !known.has(r.sessionId))
  if (extra.length) faults.push(`row 25: the index lists ${extra.length} Codex sessions no file of the run holds (${extra.map((r) => shortId(r.sessionId)).join(', ')})`)
  return faults
}

/** A sum of money, and a rate, as the record shows them. */
const usd = (v: number | null): string => (typeof v === 'number' ? v.toFixed(8) : 'none')
const rate = (v: number): number => Number(v.toFixed(6))

/** One reading's figures for a conversation: the list's line, and the detail's model rows and total. */
function readingOf(reading: IndexReading, id: string): string {
  const row = reading.rows.find((r) => r.sessionId === id)
  if (!row) return 'not listed'
  const detail = reading.details.find((d) => d.sessionId === id)
  const models = detail?.byModel.map((m) => `${m.model}: ${m.msgCount} turns, in ${m.inTok} cached ${m.cacheReadTok} out ${m.outTok} cache-write ${m.cacheCreateTok}, cost ${usd(m.costUsd)}`).join(' and ')
  return `index ${row.msgCount} turns, in ${row.inTok} cached ${row.cacheReadTok} out ${row.outTok}, key ${row.accountKey}, cost ${usd(row.costUsd)}; `
    + (detail ? `detail ${models || 'with no model row'}; detail total ${usd(detail.costUsd)}` : 'detail not read')
}

/** What row 25 read, one line for each source, for the record: the counts of the file beside each reading of the index, and the cost beside the cost expected. */
export function row25Counts(sources: readonly Row25Source[], readings: ReadonlyArray<{ when: string; reading: IndexReading }>, price: PriceInForce | null): string[] {
  return sources.flatMap((s) => s.conversations.map((c) => {
    const repeats = repeatsIn(c.turns)
    const file = `file: ${c.turns.length} usage events, ${repeats} repeating the total before, ${c.turns.length - repeats} turns, in ${sum(c.turns, 'inTok')} cached ${sum(c.turns, 'cacheReadTok')} out ${sum(c.turns, 'outTok')}`
    const read = readings.map(({ when, reading }) => `${when}: ${readingOf(reading, c.id)}`).join('; ')
    const expected = price
      ? `expected cost ${usd(costOf(c.turns, price))} at ${rate(price.inputPer1M)} input, ${rate(price.cachedInputPer1M)} cached, ${rate(price.outputPer1M)} output per million tokens of ${price.model} (${price.list})`
      : `no expected cost: no price list names ${ROWS_MODEL}`
    return `${s.name}, conversation ${shortId(c.id)}; ${file}; ${read}; ${expected}`
  }))
}

/* ---------- row 21 ---------- */

/**
 * The allowance the stand-in model reports with each account's answers, as
 * [percent used of the 5-hour window, percent used of the weekly one]: the
 * stand-in's ROW_ALLOWANCE (tests/unit/e2e-codex-row-judges.test.ts holds them
 * the same).
 */
export const ROWS_ALLOWANCE = { A: [11, 31], B: [22, 42] } as const

/** One pill of the footer's account line: its label, the providers of the groups it holds, and the figure each of its meters reads. */
export interface AccountPill { label: string; groups: readonly string[]; meters: ReadonlyArray<{ window: string; used: number }> }

/** An account live at the time, and the figures the stand-in model gave with its answers. */
export interface PillWanted { name: string; figures: Readonly<Record<string, number>> }

/** Row 21: two accounts live at once have one pill each, each pill holds one Codex group, and reads its own account's figures. */
export function row21Faults(wanted: readonly PillWanted[], pills: readonly AccountPill[]): string[] {
  if (wanted.length < 2) return ['row 21: fewer than two accounts were looked for, so nothing is proven']
  const faults: string[] = []
  if (new Set(wanted.map((w) => JSON.stringify(w.figures))).size !== wanted.length) faults.push('row 21: two accounts were given the same figures, so neither pill is proven its own')
  if (pills.length !== wanted.length) faults.push(`row 21: the footer holds ${pills.length} account pills for ${wanted.length} accounts live`)
  for (const w of wanted) {
    const own = pills.filter((p) => p.label === w.name)
    if (own.length !== 1) {
      faults.push(`row 21: the footer holds ${own.length} pills for ${w.name}`)
      continue
    }
    const { groups } = own[0]
    if (groups.length !== 1 || groups[0] !== 'codex') faults.push(`row 21: the pill of ${w.name} holds ${groups.length ? `the groups ${groups.join(', ')}` : 'no group'}, not one Codex group`)
    const read = Object.fromEntries(own[0].meters.map((m) => [m.window, m.used]))
    const figures = Object.entries(w.figures)
    if (own[0].meters.length !== figures.length || figures.some(([window, used]) => read[window] !== used)) {
      faults.push(`row 21: the pill of ${w.name} reads ${JSON.stringify(read)} on ${own[0].meters.length} meters, not ${JSON.stringify(w.figures)} on ${figures.length}`)
    }
  }
  return faults
}
