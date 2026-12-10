// AI Code Conductor's Ask Conductor mod: what it draws, as plain data.
// (2.1.3-beta.34, the approved "Ask Conductor with mods" v2, canvas 5811407c.)
//
// Pure: the app state the Conductor MCP server's app_state tool answers,
// and the terminal's width in columns, in; rows of spans out. register.mjs
// turns the spans into the engine's Text elements. A span is
// { t: text, c?: colour, dim?: true, bold?: true }.
//
// The widths are the mockup's own steps (its cell grid: 7.8 by 17 px):
//  - the band above the prompt is two rows (Machines and Helpers, then
//    Accounts); one row from 67 columns (84 while a helper needs a check);
//    with its words (online, healthy, weekly, live) from 96 (113); under 57
//    the helper's "needs check" words go, its count stays; under 45 the live
//    mark goes; under 40 the band is not drawn;
//  - /machines drops its Claude Code column at 90 columns and under, and its
//    Helper column at 77 and under (the State column then says the helper's
//    "needs check"); its name column gives up cells last;
//  - /accounts drops its Session column at 71 and under.
// Nothing is drawn under the prompt and the hint line is left alone, so the
// app's reading of Claude Code's screen (the prompt box, its footer, the
// busy hint) sees what it saw before.
//
// This file is the app's: it is written into the mod's folder before every
// Ask Conductor launch (ask-mod.ts) and nothing a session writes there
// outlives the session.

export const BRAND = '#2f9bff'
export const GREEN = 'success'
export const AMBER = 'warning'
export const RED = 'error'

/** The AICC mark as a Raster's cells: 13 columns by 6 rows of quadrant
 *  blocks, each `[codePoint, foreground, background]` as little-endian u32,
 *  base64; the background is the terminal's own (0x01000000). Built from the
 *  title bar's mark (the mockup's raster.cjs, crisp, 13 by 6). */
export const MARK_COLUMNS = 13
export const MARK_ROWS = 6
export const MARK_CELLS = 'IAAAAAAAAAEAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABlyUAAOTCpQAAAAABhCUAAOTFqwAAAAABgCUAAOPMugDjybMAgCUAAOLQwgDizbsAgCUAAOHUyQDi0MIAgCUAAOHX0ADh08kAgCUAAODa1gDh1s8AhCUAAODZ1QAAAAABliUAAODb2AAAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABnyUAAOe4jgAAAAABmyUAAOW8mAAAAAABmCUAAOXBoQAAAAABlyUAAP+bLwAAAAABhCUAAP+bLwAAAAABIAAAAAAAAAEAAAABhCUAAODb2QAAAAABliUAAODb2QAAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABnyUAAO6vcQAAAAABgCUAAOqzgADtsHUAIAAAAAAAAAEAAAABhCUAAP+bLwAAAAABiCUAAP+bLwAAAAABiCUAAP+bLwAAAAABIAAAAAAAAAEAAAABiCUAAODb2QAAAAABiCUAAODb2QAAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABnSUAAPGrZAAAAAABmiUAAPekTAAAAAABnyUAAP+bLwAAAAABgCUAAP+bLwAAAAABkCUAAP+bLwAAAAABiCUAAP+bLwAAAAABIAAAAAAAAAEAAAABiCUAAODb2QAAAAABiCUAAODb2QAAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABIAAAAAAAAAEAAAABnyUAAP+bLwAAAAABmyUAAP+bLwAAAAABmiUAAPqgQQAAAAABhCUAAPSoWQAAAAABnSUAAP+bLwAAAAABgCUAAP+bLwAAAAABIAAAAAAAAAEAAAABgCUAAODb2QAAAAABmCUAAODb2QAAAAABlyUAAOe3jAAAAAABIAAAAAAAAAEAAAABlyUAAP+bLwAAAAABiCUAAP+bLwAAAAABgCUAAP+bLwAAAAABIAAAAAAAAAEAAAABnSUAAPijSwAAAAABgCUAAPelTwAAAAABgCUAAPSnWAD3pU8AgCUAAPOpXwD1p1YAgCUAAPGsZgDzqV8AgCUAAO6ubwDwrGcAgCUAAOyxeQDur3AAgCUAAOm0ggAAAAABmCUAAOi2iQAAAAAB'

/** The spinner's word and the empty prompt's placeholder. */
export const SPINNER_WORD = 'Conducting'
export const PLACEHOLDER = 'Ask Conductor'

/** How often the mod reads the app state, and how long a read stays live. */
export const REFRESH_MS = 5000
export const LIVE_MS = 15000

/** The band's and the panes' steps, in terminal columns (see the top). */
export const BAND_ONE_ROW = 67
export const BAND_ONE_ROW_NEED = 84
export const BAND_WORDS = 96
export const BAND_WORDS_NEED = 113
export const BAND_NEED_WORDS_FROM = 57
export const BAND_LIVE_FROM = 45
export const BAND_FROM = 40
export const MACHINES_CLAUDE_CODE_FROM = 91
export const MACHINES_HELPER_FROM = 78
export const ACCOUNTS_SESSION_FROM = 72
/** The cells at the right of the band's first row that are the engine's ([-]). */
export const ENGINE_CELLS = 5

const width = (spans) => spans.reduce((n, s) => n + [...s.t].length, 0)

/** Text cut to `n` cells, with an ellipsis where it was cut. */
export function cut(text, n) {
  const chars = [...String(text)]
  if (n <= 0) return ''
  if (chars.length <= n) return chars.join('')
  return n === 1 ? '…' : chars.slice(0, n - 1).join('') + '…'
}

/** Text in a column of `n` cells, padded on the right (or the left). */
export function col(text, n, right = false) {
  const t = cut(text, n)
  const pad = ' '.repeat(Math.max(0, n - [...t].length))
  return right ? pad + t : t + pad
}

/** A share's band: the app's one rule (red from 90, amber from 50). */
export function bandOf(weekly) {
  if (typeof weekly !== 'number') return 'none'
  return weekly >= 90 ? 'red' : weekly >= 50 ? 'amber' : 'green'
}

export function bandColour(band) {
  return band === 'red' ? RED : band === 'amber' ? AMBER : band === 'green' ? GREEN : undefined
}

/** A share as a pie of quarters (the Accounts page's pie, in one cell). */
export function pieOf(weekly) {
  if (typeof weekly !== 'number') return '·'
  return ['○', '◔', '◑', '◕', '●'][Math.max(0, Math.min(4, Math.round(weekly / 25)))]
}

/** The band's glyph for a group of accounts: empty, half, full. */
const BAND_PIE = { green: '○', amber: '◑', red: '●' }

/** The value the tool answered, read leniently: what is missing is empty. */
export function stateOf(value) {
  const v = value && typeof value === 'object' ? value : {}
  return {
    app: typeof v.app === 'string' ? v.app : '',
    live: v.live === true,
    machines: Array.isArray(v.machines) ? v.machines.filter((m) => m && typeof m.name === 'string') : [],
    accounts: Array.isArray(v.accounts) ? v.accounts.filter((a) => a && typeof a.name === 'string') : [],
  }
}

/** The band in figures. */
export function summaryOf(state) {
  const s = { online: 0, machines: state.machines.length, healthy: 0, needsCheck: 0, green: 0, amber: 0, red: 0 }
  for (const m of state.machines) {
    if (m.state === 'ready' || m.state === 'reachable') s.online++
    if (m.helper === 'healthy') s.healthy++
    else if (m.helper === 'needs-check') s.needsCheck++
  }
  for (const a of state.accounts) {
    const b = a.band === 'green' || a.band === 'amber' || a.band === 'red' ? a.band : bandOf(a.weekly)
    if (b === 'green' || b === 'amber' || b === 'red') s[b]++
  }
  return s
}

/**
 * The band above the prompt: its rows of spans for a terminal `columns`
 * wide, or null where it is not drawn (no state yet, under 40 columns).
 * `live`: the last read answered and is fresh.
 */
export function bandRows(state, columns, live) {
  if (!state || columns < BAND_FROM) return null
  const s = summaryOf(state)
  const need = s.needsCheck > 0
  const words = columns >= (need ? BAND_WORDS_NEED : BAND_WORDS)
  const oneRow = columns >= (need ? BAND_ONE_ROW_NEED : BAND_ONE_ROW)
  const needWords = columns >= BAND_NEED_WORDS_FROM
  const showLive = columns >= BAND_LIVE_FROM
  const gap = { t: words ? '   ' : '  ' }
  const k = (t) => ({ t, dim: true })
  const n = (t) => ({ t: String(t), bold: true })
  const dot = (c) => ({ t: '●', c })
  const machines = [k('Machines'), { t: ' ' }, dot(s.online === s.machines ? GREEN : AMBER), { t: ' ' }, n(`${s.online}/${s.machines}`), ...(words ? [{ t: ' online' }] : [])]
  const helpers = [k('Helpers'), { t: ' ' }, dot(GREEN), { t: ' ' }, n(s.healthy), ...(words ? [{ t: ' healthy' }] : [])]
  if (need) helpers.push({ t: '  ' }, dot(AMBER), { t: ' ' }, { t: String(s.needsCheck), c: AMBER, bold: true }, ...(needWords ? [{ t: ' needs check', c: AMBER }] : []))
  const pie = (band, count) => [{ t: BAND_PIE[band], c: bandColour(band) }, { t: ' ' }, n(count)]
  const accounts = [k('Accounts'), ...(words ? [k(' weekly')] : []), { t: ' ' }, ...pie('green', s.green), { t: '  ' }, ...pie('amber', s.amber), { t: '  ' }, ...pie('red', s.red)]
  const liveMark = showLive ? [{ t: '●', c: live ? GREEN : undefined, dim: true }, ...(words ? [{ t: live ? ' live' : ' stale', dim: true }] : [])] : []
  const lead = [{ t: '▎', c: BRAND }, { t: ' ' }]
  const body = columns - ENGINE_CELLS
  // The first row: its groups, then the live mark at its right end.
  const first = (groups) => {
    const row = [...lead]
    groups.forEach((g, i) => { if (i) row.push(gap); row.push(...g) })
    if (liveMark.length) {
      const pad = body - width(row) - width(liveMark)
      row.push({ t: ' '.repeat(Math.max(2, pad)) }, ...liveMark)
    }
    return row
  }
  if (oneRow) {
    const row = first([machines, helpers, accounts])
    if (width(row) <= body) return [row]
  }
  return [first([machines, helpers]), [{ t: '▎', c: BRAND }, { t: ' ' }, ...accounts]]
}

const MACHINE_STATE_WORDS = { ready: 'Ready', reachable: 'Reachable', 'needs-check': 'Needs Check', 'not-reachable': 'Not reachable' }
const MACHINE_STATE_COLOURS = { ready: GREEN, reachable: GREEN, 'needs-check': AMBER, 'not-reachable': RED }
const SESSION_WORDS = { working: 'working', 'needs-you': 'needs you', idle: 'idle' }

/** The /machines pane's rows for a terminal `columns` wide. */
export function machinesRows(state, columns) {
  if (!state) return [[{ t: 'Reading the app…', dim: true }]]
  if (state.machines.length === 0) return [[{ t: 'No machines yet.', dim: true }]]
  const showCc = columns >= MACHINES_CLAUDE_CODE_FROM
  const showHelper = columns >= MACHINES_HELPER_FROM
  const nameW = Math.max(8, Math.min(30, columns - 28))
  const stW = showHelper ? 14 : 16
  const rows = []
  rows.push([
    { t: col('Machine', nameW), dim: true }, { t: col('State', stW), dim: true },
    ...(showHelper ? [{ t: col('Helper', 22), dim: true }] : []),
    ...(showCc ? [{ t: col('Claude Code', 13), dim: true }] : []),
    { t: 'Sessions', dim: true },
  ])
  for (const m of state.machines) {
    const sessions = Array.isArray(m.sessions) ? m.sessions : []
    const st = m.state in MACHINE_STATE_WORDS ? m.state : 'needs-check'
    const helperNeeds = m.helper === 'needs-check'
    const stateCell = !showHelper && helperNeeds
      ? [{ t: '●', c: AMBER }, { t: col(' needs check', stW - 1), c: AMBER }]
      : [{ t: col(MACHINE_STATE_WORDS[st], stW) }]
    const ver = typeof m.helperVersion === 'string' ? m.helperVersion : ''
    const helperCell = m.helper === 'healthy'
      ? [{ t: '●', c: GREEN }, { t: ' healthy ' }, { t: col(ver, 12), dim: true }]
      : helperNeeds
        ? [{ t: '●', c: AMBER }, { t: ' needs check ', c: AMBER }, { t: col(ver, 8), dim: true }]
        : [{ t: col('none', 22), dim: true }]
    rows.push([
      { t: '●', c: MACHINE_STATE_COLOURS[st] }, { t: ' ' }, { t: col(m.name, nameW - 2), bold: true },
      ...stateCell,
      ...(showHelper ? helperCell : []),
      ...(showCc ? [{ t: col(typeof m.claudeCode === 'string' ? m.claudeCode : '', 13) }] : []),
      { t: String(sessions.length), bold: sessions.length > 0, dim: sessions.length === 0 },
    ])
    for (const s of sessions) {
      const needsYou = s.state === 'needs-you'
      rows.push([
        { t: col(`    ${s.name}`, nameW), dim: true },
        ...(needsYou ? [{ t: '●', c: AMBER }, { t: ' needs you', c: AMBER }] : [{ t: SESSION_WORDS[s.state] ?? 'idle', dim: true }]),
      ])
    }
  }
  return rows
}

/** Least used first, an account with no share after; then the sooner reset. */
function accountOrder(a, b) {
  const na = typeof a.weekly === 'number' ? 0 : 1
  const nb = typeof b.weekly === 'number' ? 0 : 1
  if (na !== nb) return na - nb
  if (na === 0 && a.weekly !== b.weekly) return a.weekly - b.weekly
  const ha = typeof a.resetsInHours === 'number' ? a.resetsInHours : Infinity
  const hb = typeof b.resetsInHours === 'number' ? b.resetsInHours : Infinity
  return ha === hb ? 0 : ha < hb ? -1 : 1
}

/** The /accounts pane's rows for a terminal `columns` wide: Not in use
 *  first, then In use, each the least used first (the Switch Account list). */
export function accountsRows(state, columns) {
  if (!state) return [[{ t: 'Reading the app…', dim: true }]]
  if (state.accounts.length === 0) return [[{ t: 'No accounts yet.', dim: true }]]
  const showSession = columns >= ACCOUNTS_SESSION_FROM
  const nameW = Math.max(8, Math.min(22, columns - 21))
  const rows = []
  rows.push([
    { t: col('Account', nameW), dim: true }, { t: col('Weekly', 8, true), dim: true }, { t: col('Resets', 9, true), dim: true },
    ...(showSession ? [{ t: '   ' }, { t: 'Session', dim: true }] : []),
  ])
  const groups = [['Not in use', state.accounts.filter((a) => a.inUse !== true)], ['In use', state.accounts.filter((a) => a.inUse === true)]]
  for (const [title, list] of groups) {
    if (list.length === 0) continue
    rows.push([{ t: title }, { t: ' ' }, { t: String(list.length), dim: true }])
    for (const a of [...list].sort(accountOrder)) {
      const band = a.band === 'green' || a.band === 'amber' || a.band === 'red' ? a.band : bandOf(a.weekly)
      const share = typeof a.weekly === 'number' ? `${a.weekly}%` : '–'
      const hrs = typeof a.resetsInHours === 'number' ? String(a.resetsInHours) : ''
      rows.push([
        { t: pieOf(a.weekly), c: bandColour(band) }, { t: ' ' }, { t: col(a.name, nameW - 2), bold: true },
        { t: col(share, 8, true), c: bandColour(band) },
        { t: col(hrs, 8, true), bold: true }, { t: hrs ? 'h' : ' ', dim: true },
        ...(showSession ? [{ t: '   ' }, { t: typeof a.session === 'string' ? cut(a.session, 26) : '', dim: true }] : []),
      ])
    }
  }
  return rows
}

/** The app_state answer a transcript row carries, read leniently: the text
 *  of its first text block (the row's output as a string, as a list of
 *  content blocks, or as a result holding one), parsed; or the value itself.
 *  Null for anything that is not an answer the tool gave as ok. */
export function answerOf(output) {
  let v = output
  if (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.content)) v = v.content
  if (Array.isArray(v)) {
    const block = v.find((b) => b && b.type === 'text' && typeof b.text === 'string')
    v = block ? block.text : null
  }
  if (typeof v === 'string') {
    try { v = JSON.parse(v) } catch { return null }
  }
  return v && typeof v === 'object' && !Array.isArray(v) && v.ok === true ? v : null
}

const counted = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The transcript's row under the model's app_state call, as the mockup
 *  draws it ("3 machines · 3 helpers · 10 accounts", muted): the machines,
 *  the helpers on them (healthy or needing a check) and the accounts. Null
 *  where the output is not such an answer (the engine's own row then). */
export function toolResultRow(output) {
  const answer = answerOf(output)
  if (!answer) return null
  const s = stateOf(answer)
  const helpers = s.machines.filter((m) => m.helper === 'healthy' || m.helper === 'needs-check').length
  return [{ t: [counted(s.machines.length, 'machine'), counted(helpers, 'helper'), counted(s.accounts.length, 'account')].join(' · '), dim: true }]
}

/** The welcome's lines beside the mark: the Welcome site's own text (the
 *  model, the plan, Claude Code's version) and the app's version. */
export function welcomeLines(props, app) {
  const p = props && typeof props === 'object' ? props : {}
  const model = typeof p.model === 'string' ? p.model : ''
  const plan = typeof p.plan === 'string' ? p.plan : ''
  const version = typeof p.version === 'string' ? p.version : ''
  return [
    [{ t: 'Ask Conductor', bold: true }],
    [{ t: 'AI Code Conductor' }, ...(app ? [{ t: ` v${app}`, dim: true }] : [])],
    [{ t: [model, plan].filter(Boolean).join(' · ') }],
    [{ t: version ? `Claude Code v${version}` : 'Claude Code', dim: true }],
  ]
}

/** One row of spans as plain text (the tests read rows so). */
export function rowText(row) {
  return row.map((s) => s.t).join('')
}
