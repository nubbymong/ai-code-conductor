/**
 * Claude Code's "This session belongs to another account" prompt
 * (nubbymong/aicc_planning#533; plan section 3.3, step L5.3): what the app
 * reads of it from a tab's screen rows, so the tab can say what each answer
 * does. The app never types into the prompt and never edits Claude Code's own
 * record of the account a conversation started under.
 *
 * 2.1.3-beta.31, the beta's contract (lane L0): the shapes. Lane L5: the
 * reading (readClaudeAccountPrompt) and the words the tab shows
 * (claudeAccountPromptNote, claudeAccountPromptEndNote).
 *
 * What the reading knows of the prompt comes from the strings and the dialog
 * code of the Claude Code 2.1.337 build (VERSION "2.1.337"): a dialog titled
 * "This session belongs to another <kind>", a dim "Started as" row and a dim
 * "Logged in as" (or "Using") row, then a select with its indexes hidden whose
 * answers are, in this order, "Exit Claude Code", "Change login" (a claude.ai
 * sign-in only), "Copy to <account> and continue" (when a copy is allowed)
 * and "Continue, and don't ask again for <started as> -> <now>" (some cases
 * only), and under it the dialog's key hint ("Enter to confirm ..."). The row
 * shapes (the select's pointer, dim answers not selected, a blank row before
 * the hint, nothing below it) are those of the folder-trust dialog recorded on
 * a test VM (tests/unit/shared/claude-screens.ts TRUST), the same dialog kind.
 * No live screen of this prompt has been recorded yet.
 *
 * Anchored so text that QUOTES the prompt is not taken for it: the key hint
 * must be the last thing on the screen (a conversation, and a message being
 * typed, always have Claude Code's own prompt box and status rows below
 * them), the title, the two account rows and every answer must each be a
 * whole row, and the answers must start with "Exit Claude Code" and follow
 * each other with no other row between them.
 */
import { stripSpoofableText } from './safe-text'

/** The prompt's answers, by what each does (as Claude Code 2.1.337 draws them). */
export type ClaudeAccountPromptAnswer =
  /** "Exit Claude Code": selected when the prompt opens. */
  | 'exit'
  /** "Change login": shown only for a claude.ai sign-in. */
  | 'change-login'
  /** "Copy to <account> and continue": shares the conversation's history,
   *  and the files Claude read, with that account. */
  | 'copy'
  /** "Continue, and don't ask again": shown in some cases only. */
  | 'continue-dont-ask'

/** The prompt as one reading of a tab's screen found it. */
export interface ClaudeAccountPromptReading {
  /** The answers it shows, top to bottom. */
  answers: ClaudeAccountPromptAnswer[]
  /** The answer selected now, or null when none reads as selected. */
  selected: ClaudeAccountPromptAnswer | null
}

/** One screen row as the app's screen reader gives it: its text, and (when
 *  known) the same text with every dim cell blanked. A bare string is a row
 *  whose dimness is not known. */
export type AccountPromptRow = string | { readonly text: string; readonly typed?: string }

/** How far above the answers the title may be (the dialog's rows: the
 *  title, the two account rows, a wrapped explanation, blank rows). */
const TITLE_REACH = 24
/** Rows a wrapped answer or key hint may take beyond its first. */
const WRAP_ROWS = 3

/** Box sides, spaces and no-break spaces at either end of a row. */
const EDGES = /^[\s │┃]+|[\s │┃]+$/g
/** The select's pointer (its fallback is ">"), then a space or no-break space. */
const POINTER = /^[❯>][\s ]+/
/** An index, for a build that shows them ("1. "). */
const INDEX = /^\d{1,2}\.[\s ]+/

const TITLE = /^This session belongs to another [A-Za-z][A-Za-z ]{0,39}$/
const STARTED_AS = /^Started as[\s ]+\S/
const LOGGED_IN_AS = /^(?:Logged in as|Using)[\s ]+\S/
const HINT = /^Enter to(?:[\s ]+confirm\b.*)?$/
/** What a key hint wrapped in a narrow pane leaves on its next rows. */
const HINT_WRAP = /^(?:confirm\b|·|Esc\b|to\b|exit\b|cancel\b)/

/** A row of box drawing only (a rule, a box's top or bottom border). */
const BOX_ONLY = /^[─-╿\s ]*$/

/** A row's words: its box sides and the spaces round it taken off; a row of
 *  box drawing alone reads as blank. */
const norm = (row: AccountPromptRow | null | undefined): string => {
  const text = typeof row === 'string' ? row : typeof row?.text === 'string' ? row.text : ''
  return BOX_ONLY.test(text) ? '' : text.replace(EDGES, '')
}
const typedOf = (row: AccountPromptRow | null | undefined): string | undefined =>
  typeof row === 'object' && row !== null && typeof row.typed === 'string' ? row.typed.replace(EDGES, '') : undefined

/** The answer a row starts, by its words (the pointer and an index taken off). */
function answerStart(body: string): ClaudeAccountPromptAnswer | null {
  if (body === 'Exit Claude Code') return 'exit'
  if (body === 'Change login') return 'change-login'
  // These two name accounts, so a narrow pane may wrap them after their first words.
  if (/^Copy to(?:[\s ]|$)/.test(body)) return 'copy'
  if (/^Continue, and don['’]t(?:[\s ]|$)/.test(body)) return 'continue-dont-ask'
  return null
}

/**
 * Claude Code's "This session belongs to another account" prompt, read from
 * the rows of a tab's screen (top to bottom), or null when the screen does
 * not show it. Never throws.
 */
export function readClaudeAccountPrompt(rows: ReadonlyArray<AccountPromptRow> | null | undefined): ClaudeAccountPromptReading | null {
  try {
    if (!Array.isArray(rows) || rows.length === 0) return null
    const lines = rows.map(norm)
    // The key hint ends the screen: the last row with anything on it is the
    // hint, or what a narrow pane wrapped of it.
    let last = lines.length - 1
    while (last >= 0 && lines[last] === '') last--
    if (last < 0) return null
    let hint = -1
    for (let i = last; i >= 0 && i >= last - WRAP_ROWS; i--) {
      if (HINT.test(lines[i])) { hint = i; break }
      if (!HINT_WRAP.test(lines[i])) return null
    }
    if (hint < 0) return null
    // The answers: the rows above the hint up to the blank row above them.
    let end = hint - 1
    while (end >= 0 && lines[end] === '') end--
    if (end < 0) return null
    let start = end
    while (start > 0 && lines[start - 1] !== '') start--
    const answers: ClaudeAccountPromptAnswer[] = []
    const firstRows: number[] = []
    const pointed: boolean[] = []
    let wraps = 0
    for (let i = start; i <= end; i++) {
      const line = lines[i]
      const hasPointer = POINTER.test(line)
      const body = line.replace(POINTER, '').replace(INDEX, '')
      const answer = answerStart(body)
      if (answer) {
        if (answers.includes(answer)) return null
        answers.push(answer)
        firstRows.push(i)
        pointed.push(hasPointer)
        wraps = 0
        continue
      }
      // A wrapped answer: only an account's name or the pair of accounts
      // runs long enough to wrap, and never past a few rows.
      const prev = answers[answers.length - 1]
      if (hasPointer || (prev !== 'copy' && prev !== 'continue-dont-ask') || ++wraps > WRAP_ROWS) return null
    }
    if (answers[0] !== 'exit') return null
    // The title above them, with the two account rows between it and them.
    let title = -1
    for (let i = start - 1; i >= 0 && i >= start - TITLE_REACH; i--) {
      if (TITLE.test(lines[i])) { title = i; break }
    }
    if (title < 0) return null
    const between = lines.slice(title + 1, start)
    if (!between.some((l) => STARTED_AS.test(l)) || !between.some((l) => LOGGED_IN_AS.test(l))) return null
    return { answers, selected: selectedOf(rows, answers, firstRows, pointed) }
  } catch {
    return null
  }
}

/** The answer the pointer is on; without a pointer, the one answer drawn
 *  plain while the others are dim; else none. */
function selectedOf(rows: ReadonlyArray<AccountPromptRow>, answers: ClaudeAccountPromptAnswer[], firstRows: number[], pointed: boolean[]): ClaudeAccountPromptAnswer | null {
  const byPointer = pointed.flatMap((p, k) => (p ? [answers[k]] : []))
  if (byPointer.length === 1) return byPointer[0]
  if (byPointer.length > 1) return null
  const typed = firstRows.map((i) => typedOf(rows[i]))
  if (typed.some((t) => t === undefined)) return null
  const plain = typed.flatMap((t, k) => (t ? [answers[k]] : []))
  return plain.length === 1 ? plain[0] : null
}

/** What the tab says while the prompt is up. */
export interface ClaudeAccountPromptNote {
  title: string
  /** One line per answer the prompt shows, in its order, then a last line. */
  lines: string[]
}

/** What each answer does, for the answers this reading shows (L5.3). */
export function claudeAccountPromptNote(reading: ClaudeAccountPromptReading): ClaudeAccountPromptNote {
  const lines: string[] = []
  for (const answer of reading.answers) {
    if (answer === 'exit') lines.push('Exit Claude Code: the session ends and nothing is sent. The tab then says what you can do next.')
    else if (answer === 'copy') lines.push('Copy to the account and continue: the conversation goes on in this account. Copying shares its history, including the files Claude read, with that account.')
    else if (answer === 'change-login') lines.push("Change login: not advised in this tab. The app starts this tab on its account; to change a tab's account, use Switch Account.")
    else lines.push("Continue, and don't ask again: the conversation goes on in this account, and Claude Code stops asking for these two accounts. Continuing shares its history, including the files Claude read, with this account.")
  }
  lines.push('The app does not answer this for you.')
  return { title: 'Claude Code is asking which account this conversation belongs to', lines }
}

/** The end note when Claude Code ended at the prompt (L5.4): why, and what
 *  is next. `switchBackTo`: the account this tab was switched from, when the
 *  app switched it and knows it (its name), else null. */
export function claudeAccountPromptEndNote(switchBackTo: string | null): string {
  const why = 'Claude Code ended at its question about which account this conversation belongs to, so nothing was sent and the conversation stays with the account that started it.'
  const name = switchBackTo === null ? '' : stripSpoofableText(String(switchBackTo), 120).trim()
  return name
    ? `${why} Switch back to ${name} to carry on with it there, or start a new conversation on this tab's account.`
    : `${why} Start a new conversation on this tab's account, or switch the tab to the account that started the conversation.`
}
