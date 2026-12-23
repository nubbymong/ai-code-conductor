// #882: Claude Code's "Run anyway?" box, as rows of a screen. BOX and BOX_FRAMED hold the rows of the real box, read from a
// picture of the one a 2.1.35x build of Claude Code drew on Windows inside the app (23 Dec 2026), the command and the names made
// up: the question and the reason on one row, the mark of each row in the first column (a plus and a bar where the terminal gets
// plain characters; a frame's corner and side elsewhere), a "Claude says:" row, the command, and the row of keys ending in a
// link; then a blank row, the prompt box, and a workflow's agents running under it. Every other layout here is made up, to test
// one thing the real one does not.
//
// The question and the reason have two wordings. "Run anyway?" with "Auto mode blocked it:" is the one in that picture.
// "Allow Claude to run this command?" and "Blocked by auto mode:" have not been seen drawn: the builds hold them as words
// (2.1.353, 2.1.355, 2.1.357), and the public documentation calls the prompt the one that says "Blocked by auto mode".
import { plain, type Row } from './claude-screens'

const rule = plain('\u2500'.repeat(100))
/** The top border as that screen drew it: it ends in the session's name and one more dash. */
const namedRule = plain('\u2500'.repeat(80) + ' demo-session \u2500')
const POINTER = '\u276f'
const BULLET = '\u25cf'
const ELBOW = '\u23bf'
const DOT = '\u00b7'

/** The empty prompt box, its footer, and the workflow's agents running under it. */
export const PROMPT: Row[] = [
  namedRule, plain('>'), rule,
  plain(`  \u23f5\u23f5 auto mode on (shift+tab to cycle)              \u2714 Update installed ${DOT} Restart to update`),
  plain(''),
  plain(`  \u25cb first-check   \u25a1\u25a1\u25a1\u25a1 0/1 ${DOT} 5m55s ${DOT} \u2193 214.3k tokens`),
  plain(`  \u25cb second-build  \u25a1\u25a1\u25a1\u25a1 0/1 ${DOT} 4m12s ${DOT} \u2193 180.1k tokens`),
]
/** What the turn left above the box: the blocked call and the reply. */
export const TURN: Row[] = [
  plain(`${POINTER} read the queue on the test machine`), plain(''),
  plain(`${BULLET} Bash(ssh tester@box.example "cat logs/queue.log")`), plain(`  ${ELBOW}  Denied by auto mode`), plain(''),
  plain(`${BULLET} I could not read the queue, so I stopped here.`), plain(''),
]

const LINK = 'https://code.claude.com/docs/en/permission-modes'
const KEYS = `ctrl+x y this session ${DOT} ctrl+x o once ${DOT} ctrl+x d deny ${DOT} ${LINK}`
const COMMAND = 'ssh -o BatchMode=yes tester@box.example "date -u; cat logs/queue.log | wc -l"'

/** A frame's mark on the box's first row, on the rows between, and on its last. */
type Marks = [string, string, string]
const PLAIN: Marks = ['+', '|', '+']
const ROUNDED: Marks = ['\u256d', '\u2502', '\u2570']

/** The box's own rows. */
const card = ([first, side, last]: Marks = PLAIN, question = 'Run anyway?', reason = 'Auto mode blocked it:'): Row[] => [
  plain(`${first} ${question} ${reason} Undermining Oversight`),
  plain(`${side} Claude says: Read the queue on the test machine`),
  plain(`${side} ${COMMAND}`),
  plain(`${last} ${KEYS}`),
]
const [TITLE, SAYS, RUNS, KEY_ROW] = card()

const above = (rows: Row[], between: Row[] = [plain('')]): Row[] => [...TURN, ...rows, ...between, ...PROMPT]
/** Rows as a reply, a tool's result or a message carries them: set in from the first column. */
const inset = (rows: Row[], by = 2): Row[] => rows.map((r) => plain(' '.repeat(by) + r.text))

export const BOX: Row[] = above(card())
export const BOX_FRAMED: Row[] = above(card(ROUNDED))
export const BOX_SQUARE: Row[] = above(card(['\u250c', '\u2502', '\u2514']))
export const BOX_BRACKET: Row[] = above(card(['\u23a1', '\u23a2', '\u23a3']))
/** The second wording in the real box's layout, and each question with the other's reason. */
export const BOX_SECOND: Row[] = above(card(PLAIN, 'Allow Claude to run this command?', 'Blocked by auto mode:'))
export const BOX_SECOND_REASON: Row[] = above(card(PLAIN, 'Run anyway?', 'Blocked by auto mode:'))
export const BOX_SECOND_QUESTION: Row[] = above(card(PLAIN, 'Allow Claude to run this command?'))
/** Made up: a narrow pane, the longer question wrapped. */
export const BOX_SECOND_WRAPPED: Row[] = above([plain('+ Allow Claude to run this'), plain('| command? Blocked by auto'), plain('| mode: Undermining Oversight'), RUNS, KEY_ROW])
/** Made up: no blank row between the box and the prompt box. */
export const BOX_NO_GAP: Row[] = above(card(), [])
/** Made up: a narrow pane, the question's row and the row of keys wrapped. */
export const BOX_WRAPPED_KEYS: Row[] = above([
  plain('+ Run anyway? Auto mode'), plain('| blocked it: Undermining'), plain('| Oversight'), plain('| rm -rf build'),
  plain(`| ctrl+x y this session ${DOT} ctrl+x o once ${DOT}`), plain(`| ctrl+x d deny ${DOT}`), plain(`+ ${LINK}`),
])
/** Made up: a later release's row of keys, with a key this one does not have. */
export const BOX_NEW_KEY: Row[] = above([TITLE, SAYS, RUNS, plain(`+ ctrl+x o once ${DOT} ctrl+x e explain ${DOT} ctrl+x d deny ${DOT} ${LINK}`)])
/** Made up: a command with an empty line, so a row holds the frame's side alone. */
export const BOX_SIDE_ALONE: Row[] = above([TITLE, SAYS, RUNS, plain('|'), plain('| echo done'), KEY_ROW])
export const BOX_SIDE_ALONE_FRAMED: Row[] = above([...card(ROUNDED).slice(0, 3), plain('\u2502'), plain('\u2502 echo done'), card(ROUNDED)[3]])
/** Made up: a frame with edges of its own, and its side alone over the question and under the keys. */
const frameEdge = (corner: string): Row => plain(corner + '\u2500'.repeat(60))
export const BOX_PADDED: Row[] = above([frameEdge('\u256d'), plain('\u2502'), ...card(['\u2502', '\u2502', '\u2502']), plain('\u2502'), plain('\u2502'), plain('\u2502'), frameEdge('\u2570')])
/** The same box under the band the Ask Conductor mod draws above the prompt. */
export const BOX_UNDER_BAND: Row[] = above(card(), [plain(''), plain('  \u258e Ask Conductor')])
/** No box: the prompt after the same turn. */
export const NO_BOX: Row[] = [...TURN, ...PROMPT]

/** The box with no row of keys, and the row of keys alone. */
export const WORDS_ONLY: Row[] = above([TITLE, SAYS, RUNS])
export const KEYS_ONLY: Row[] = above([KEY_ROW])
/** A short pane: the box, or a lone row of keys, with nothing of the conversation above it. */
export const BOX_AT_TOP: Row[] = [...card(), plain(''), ...PROMPT]
export const KEYS_AT_TOP: Row[] = [plain(''), KEY_ROW, plain(''), ...PROMPT]
/** The box further up in the conversation: a later reply stands between it and the prompt. */
export const FURTHER_UP: Row[] = above([...card(), plain(''), plain(`${BULLET} That was the box. Anything else?`)])
/** A reply that quotes the box right above the prompt, with no blank row under its mark. */
export const QUOTED_IN_REPLY: Row[] = above([plain(`${BULLET} The box says:`), ...inset(card())])
/** A tool's output that holds the box: a file read, a pasted log. */
export const IN_TOOL_OUTPUT: Row[] = above([plain(`${BULLET} Read(notes.md)`), plain(`  ${ELBOW}  ${TITLE.text}`), ...inset([SAYS, RUNS, KEY_ROW], 5)])
export const UNDER_TOOL_MARK: Row[] = above([plain(`  ${ELBOW}  The log shows:`), ...inset(card(), 5)])
/** A quote block of a reply, drawn with its bar. */
export const QUOTE_BLOCK: Row[] = above([plain(`${BULLET} It looks like this.`), plain(''), ...card().map((r) => plain(`  \u258e ${r.text}`))])
/** The user's own message that quotes it. */
export const IN_USER_MESSAGE: Row[] = above([plain(`${POINTER} what is this box:`), ...inset(card())])
/** A paragraph of a reply set in under its first one, so no row of the conversation's own mark stands over the prompt. */
const paragraph = (...rows: string[]): Row[] => above([plain(`${BULLET} Blocked.`), plain(''), ...rows.map((text) => plain(`  ${text}`))])
/** A reply's one paragraph that opens with the question and says it all on a row, in each wording, or on two rows with the key in
 *  the middle of the second; a table's row that holds all three; and the turn's status under a quoted copy. */
export const ONE_ROW_PARAGRAPH: Row[] = paragraph('Run anyway? Auto mode blocked it: x, and ctrl+x o allows it once.')
export const ONE_ROW_SECOND: Row[] = paragraph('Allow Claude to run this command? Blocked by auto mode: x. Press ctrl+x o to retry.')
export const KEY_MID_SECOND_ROW: Row[] = paragraph('Run anyway? Auto mode blocked it: the delete of the build', 'folder. Press ctrl+x o there to allow it once.')
export const TABLE_ROW: Row[] = above([plain(`${BULLET} The box:`), plain(''), plain(`  \u250c${'\u2500'.repeat(40)}\u2510`), plain('  \u2502 Run anyway? \u2502 Auto mode blocked it: x \u2502 ctrl+x o \u2502'), plain(`  \u2514${'\u2500'.repeat(40)}\u2518`)])
export const STATUS_UNDER_QUOTE: Row[] = above([...card(), plain(''), plain('\u273b Worked for 12s')])
/** The words in the draft at the prompt, and under the prompt box. */
export const IN_DRAFT: Row[] = [...TURN, namedRule, plain('>\u00a0Run anyway? Auto mode blocked it: x'), plain('  ctrl+x o once'), rule, ...PROMPT.slice(3)]
export const UNDER_PROMPT: Row[] = [...TURN, ...PROMPT, ...inset(card())]
/** The box with no prompt box under it (a picker, a history view). */
export const NO_PROMPT: Row[] = [...TURN, ...card()]

/** A reply's own rows: its mark and first words, a blank row, then the rest set in under it. */
const reply = (first: string, ...rest: string[]): Row[] => above([plain(`${BULLET} ${first}`), plain(''), ...rest.map((text) => plain(text && `  ${text}`))])

/** Replies that speak of the box, with no box on the screen. */
export const REPLY_WRAPPED: Row[] = reply('I stopped there.', 'Claude Code asks Run anyway? above the prompt. Press', 'ctrl+x o there to allow it once.')
export const REPLY_TWO_PARAGRAPHS: Row[] = reply('Auto mode blocked the delete.', 'If you want it, answer the "Run anyway?" box above your prompt.', '', 'ctrl+x o allows it once, ctrl+x d denies it.')
export const REPLY_LIST: Row[] = reply('What to check in the app:', '1. The card reads Needs you while Run anyway? is up', '2. ctrl+x d takes it down')
export const REPLY_CHANGELOG: Row[] = reply('From the changelog:', '- Run anyway? box shows Needs you', '- Added `ctrl+x d` to deny a blocked site or command')
export const REPLY_FAR_APART: Row[] = reply('Summary', 'The Run anyway? box is read now.', ...Array.from({ length: 12 }, (_, i) => (i % 2 ? 'some text' : '')), 'I tested ctrl+x o.')
export const REPLY_ABOUT_IT: Row[] = reply('Auto mode blocked the delete.', 'To run it, use the "Run anyway?" box above your prompt:', 'ctrl+x o runs it once.')
/** The same with the reason's words in them: the question with them in one paragraph and the keys in the next, or in a list. */
export const REPLY_REASON_PARAGRAPHS: Row[] = reply('Blocked.', 'Run anyway? Auto mode blocked it: x', '', 'ctrl+x o allows it once.')
export const REPLY_REASON_LIST: Row[] = reply('Blocked.', '- Run anyway? Auto mode blocked it: x', '- ctrl+x o allows it once')
/** Not the box's shape: no reason, no question, the question not first on its row, another row over it, a blank row in it. */
export const NO_REASON: Row[] = above([plain('+ Run anyway?'), RUNS, KEY_ROW])
export const NO_QUESTION: Row[] = above([plain('+ Auto mode blocked it: Undermining Oversight'), RUNS, KEY_ROW])
/** The question and a row of keys, with the reason's words and no colon after them. */
export const NO_COLON: Row[] = above([plain('+ Run anyway? Blocked by auto mode Undermining Oversight'), RUNS, KEY_ROW])
export const QUESTION_NOT_FIRST: Row[] = above([plain('+ Claude asks: Run anyway? Auto mode blocked it: x'), RUNS, KEY_ROW])
export const ROW_OVER_QUESTION: Row[] = above([plain('| an earlier row'), ...card()])
export const BLANK_IN_BOX: Row[] = above([TITLE, plain(''), SAYS, RUNS, KEY_ROW])
/** The keys with more rows of the run after them than a wrapped row of keys takes. */
export const KEYS_NOT_LAST: Row[] = above([TITLE, SAYS, RUNS, KEY_ROW, plain('| one'), plain('| two'), plain('| three')])
/** The box far up the screen, nothing but blank rows from it down to the prompt box. */
export const FAR_ABOVE: Row[] = above(card(), Array.from({ length: 24 }, () => plain('')))
