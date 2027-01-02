/**
 * logs-export.ts: what Export and "Start from this" write (LOGS40, the actions on a conversation).
 *
 * Pure text in, pure text out: no Node module, no Electron, no DOM. A long conversation is read
 * and written in parts (EXPORT_STEP_ROWS rows a part, a pause between), so every builder here
 * takes a part and the parts add up: the text of two parts is the text of both together. Markdown
 * and JSON are written from the same rows the page reads; Copy text is plainText (logs-plain.ts),
 * so what is copied is what Plain shows.
 */
import { dayKey, plainLineText, type LogRow, type PlainLine } from './logs-plain'

/** The rows an export asks of the log worker at a time: the worker serves one question at a time, so a page read waits behind at most this many. */
export const EXPORT_STEP_ROWS = 500

/** An export file's name (the day and the title) is cut to this many characters, before the extension. */
export const EXPORT_NAME_MAX = 80

/** A new tab's opening text ("Start from this") is at most this many characters, and holds this many of the last messages. */
export const START_FROM_MAX = 8000
export const START_FROM_LAST = 20
/** The first prompt, of the opening text, is cut at this many characters, so the last messages keep their room. */
const START_FROM_FIRST_MAX = 1500

/** Text cut to `max` characters, never between the two halves of a pair. */
function cutText(text: string, max: number): string {
  if (text.length <= max) return text
  let cut = max
  const last = text.charCodeAt(cut - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut--
  return text.slice(0, cut)
}

/**
 * The name an export file is given, without its extension: the day the conversation began and its
 * title, with every character that is not a letter, a digit, a space or one of . _ ( ) - made a
 * space. No separator, drive mark or control character can be in it, so it names a file in the
 * folder it is written to and nowhere else (the day comes first: a title that is a device name
 * is no device name).
 */
export function exportFileName(firstTs: number, title: string): string {
  const clean = title.replace(/[^\p{L}\p{N} ._()-]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')
  const name = `${dayKey(firstTs)} ${clean === '' ? 'Conversation' : clean}`
  return cutText(name, EXPORT_NAME_MAX).replace(/[. ]+$/, '')
}

/** The head of a Markdown export. */
export function markdownHead(title: string): string {
  return `# ${title}\n\n`
}

/** One line of Plain as a block of Markdown (the words of a message are written as they were typed). */
function markdownBlock(line: PlainLine): string {
  switch (line.type) {
    case 'boundary':
      return line.boundary === 'day' ? `## ${line.text}` : `*${line.text}*`
    case 'prompt':
    case 'reply':
      return `**${line.who}** ${line.time}\n\n${line.text}`
    case 'tool':
      return `- ${line.time} \`${line.label ?? ''}\`${line.text === '' ? '' : ` ${line.text}`}`
    default:
      return `- ${line.time} \`${line.label ?? ''}\``
  }
}

/** A part of a Markdown export: a block for each line, each followed by a blank line. */
export function markdownBody(lines: readonly PlainLine[]): string {
  return lines.map((l) => `${markdownBlock(l)}\n\n`).join('')
}

/** The head of a JSON export: one document, the rows in `messages`. */
export function jsonHead(title: string, provider: string | undefined): string {
  return `{"title":${JSON.stringify(title)},${provider ? `"provider":${JSON.stringify(provider)},` : ''}"messages":[\n`
}

/** A part of the rows of a JSON export, as stored (a mark the page makes up, with an idx below 0, is not a stored row); `first`: nothing was written of the list before it. */
export function jsonRows(all: readonly LogRow[], first: boolean): string {
  const rows = all.filter((r) => r.idx >= 0)
  if (rows.length === 0) return ''
  const items = rows.map((r) => JSON.stringify({ ts: r.ts, role: r.role, kind: r.kind, content: r.content, toolName: r.toolName, toolMeta: r.toolMeta, provider: r.provider }))
  return `${first ? '' : ',\n'}${items.join(',\n')}`
}

/** The end of a JSON export. */
export const JSON_TAIL = '\n]}\n'

/** What stands between two of the last messages in the opening text: the text is one line, so a mark says where one ends. */
const SEP = ' | '
const INTRO = 'Continuing an earlier conversation.'
/** A control character (C0, DEL, C1) or a line or paragraph separator: none rides the question's route, on either harness. */
const CONTROLS_RE = /[\p{Cc}\p{Zl}\p{Zp}]/gu
/** Half of a surrogate pair: not Unicode, and the harness refuses it as an argument. */
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/** The words on one line: every break, control character and run of spaces is one space, a lone half of a pair is dropped. */
function oneLine(text: string): string {
  return text.replace(LONE_SURROGATE_RE, '').replace(CONTROLS_RE, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * What a new tab opens with when the harness's own file for a conversation is gone: the summary the
 * harness kept, else the first prompt and the last 20 prompts and replies as Plain lines (the newest
 * stay when there is not room). At most START_FROM_MAX characters. Nothing when there is nothing to say.
 *
 * ONE line: the text rides the question's route (askPrompt), and that route takes no control character on
 * either harness (the typed one refuses the first line break and types nothing). Each message is one
 * stretch of words, the messages are apart by a mark (SEP), and the harness's own words keep their text.
 */
export function startFromText(src: { summary: string | null; firstPrompt: string | null; lines: readonly PlainLine[] }): string {
  const summary = oneLine(src.summary ?? '')
  if (summary !== '') return cutText(`${INTRO} Its summary: ${summary}`, START_FROM_MAX).trimEnd()
  const first = oneLine(src.firstPrompt ?? '')
  const talk = src.lines
    .filter((l) => l.type === 'prompt' || l.type === 'reply')
    .slice(-START_FROM_LAST)
    .map((l) => oneLine(plainLineText(l)))
    .filter((t) => t !== '')
  if (first === '' && talk.length === 0) return ''
  const head = first === ''
    ? `${INTRO} Its last messages: `
    : `${cutText(`${INTRO} Its first prompt: ${first}`, START_FROM_FIRST_MAX).trimEnd()}${SEP}Its last messages: `
  const kept: string[] = []
  let used = head.length
  for (let i = talk.length - 1; i >= 0; i--) {
    const text = talk[i]
    const room = START_FROM_MAX - used - (kept.length > 0 ? SEP.length : 0)
    if (text.length > room) {
      if (kept.length === 0 && room > 0) kept.unshift(cutText(text, room))
      break
    }
    kept.unshift(text)
    used += text.length + (kept.length > 1 ? SEP.length : 0)
  }
  return cutText(head + kept.join(SEP), START_FROM_MAX).trimEnd()
}
