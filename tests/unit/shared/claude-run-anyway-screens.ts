// #882: Claude Code's "Run anyway?" box, as rows of a screen. NOT recorded from a live Claude Code: auto mode needs a signed-in
// account, which no test here has. Written from Claude Code's changelog (2.1.347 the box, 2.1.349 sub-agents, 2.1.353 the deny
// key), its auto mode documentation, the words the build holds ("Run anyway?", "Auto mode blocked it: "), and the report's own
// description of the box: the reason, the command and a row of keys, directly above the prompt, which stays free.
import { plain, READY, type Row } from './claude-screens'

const rule = plain('\u2500'.repeat(100))
const POINTER = '\u276f'
const BULLET = '\u25cf'
const ELBOW = '\u23bf'
const DOT = '\u00b7'
const STATUS = plain('  Opus 4.8 | demo@main | 5h 12% | v2.1.353')
const MODE_ROW = plain('  auto mode on (shift+tab to cycle)')

/** The empty prompt box and its footer. */
export const PROMPT: Row[] = [rule, plain(POINTER), rule, STATUS, MODE_ROW]
/** What the turn left above the box: the blocked call and the reply. */
export const TURN: Row[] = [
  plain(`${POINTER} clean the build folder`), plain(''),
  plain(`${BULLET} Bash(rm -rf build)`), plain(`  ${ELBOW}  Denied by auto mode`), plain(''),
  plain(`${BULLET} I could not remove the folder, so I stopped here.`), plain(''),
]

const KEYS = `ctrl+x y allow for this session ${DOT} ctrl+x o allow once ${DOT} ctrl+x d deny`

/** The box, unframed, with a blank row between its parts. */
export const CARD: Row[] = [
  plain('  Run anyway?'),
  plain('  Auto mode blocked it: it deletes files that were there before this session'),
  plain(''),
  plain('    rm -rf build'),
  plain(''),
  plain(`  ${KEYS}`),
]
/** The box in a rounded frame. */
export const CARD_FRAMED: Row[] = [
  plain('\u256d' + '\u2500'.repeat(90) + '\u256e'),
  plain('\u2502 Run anyway?                                                                              \u2502'),
  plain('\u2502 Auto mode blocked it: it deletes files that were there before this session              \u2502'),
  plain('\u2502                                                                                          \u2502'),
  plain('\u2502   rm -rf build                                                                           \u2502'),
  plain(`\u2502 ${KEYS}                        \u2502`),
  plain('\u2570' + '\u2500'.repeat(90) + '\u256f'),
]
/** A narrow pane: the row of keys wrapped onto two rows. */
export const CARD_WRAPPED_KEYS: Row[] = [
  plain('  Run anyway?'), plain('  Auto mode blocked it: it deletes'), plain('  files'), plain('    rm -rf build'),
  plain('  ctrl+x y allow for this session'), plain(`  ${DOT} ctrl+x o allow once ${DOT} ctrl+x d deny`),
]
/** A later release's row of keys, with a key this one does not have. */
export const CARD_NEW_KEY: Row[] = [...CARD.slice(0, 5), plain(`  ctrl+x o once ${DOT} ctrl+x e explain ${DOT} ctrl+x d deny`)]

const above = (rows: Row[], between: Row[] = [plain('')]): Row[] => [...TURN, ...rows, ...between, ...PROMPT]

export const BOX: Row[] = above(CARD)
export const BOX_NO_GAP: Row[] = above(CARD, [])
export const BOX_FRAMED: Row[] = above(CARD_FRAMED)
export const BOX_WRAPPED_KEYS: Row[] = above(CARD_WRAPPED_KEYS)
export const BOX_NEW_KEY: Row[] = above(CARD_NEW_KEY)
/** The same box under the band the Ask Conductor mod draws above the prompt. */
export const BOX_UNDER_BAND: Row[] = above(CARD, [plain(''), plain('  \u258e Ask Conductor')])
/** No box: the prompt after the same turn. */
export const NO_BOX: Row[] = [...TURN, ...PROMPT]

/** The box's words with no row of keys, and the row of keys with no words. */
export const WORDS_ONLY: Row[] = above(CARD.slice(0, 4))
export const KEYS_ONLY: Row[] = above(CARD.slice(3))
/** A short pane: the box, or a lone row of keys, with nothing of the conversation above it. */
export const BOX_AT_TOP: Row[] = [...CARD, plain(''), ...PROMPT]
export const KEYS_AT_TOP: Row[] = [plain(''), plain(`  ${KEYS}`), plain(''), ...PROMPT]
/** The words further up in the conversation: a later reply stands between them and the prompt. */
export const FURTHER_UP: Row[] = above([...CARD, plain(''), plain(`${BULLET} That was the box. Anything else?`)])
/** A reply that quotes the box right above the prompt, with no blank row under its mark. */
export const QUOTED_IN_REPLY: Row[] = above([plain(`${BULLET} The box says:`), plain('  Run anyway?'), plain('    rm -rf build'), plain(`  ${KEYS}`)])
/** A tool's output that holds the box: a file read, a pasted log. */
export const IN_TOOL_OUTPUT: Row[] = above([plain(`${BULLET} Read(notes.md)`), plain(`  ${ELBOW}  Run anyway?`), plain('     Auto mode blocked it: x'), plain(`     ${KEYS}`)])
export const UNDER_TOOL_MARK: Row[] = above([plain(`  ${ELBOW}  The log shows:`), plain('     Run anyway?'), plain('     rm -rf build'), plain(`     ${KEYS}`)])
/** A quote block of a reply, drawn with its bar. */
export const QUOTE_BLOCK: Row[] = above([plain(`${BULLET} It looks like this.`), plain(''), plain('  \u258e Run anyway?'), plain('  \u258e rm -rf build'), plain(`  \u258e ${KEYS}`)])
/** The user's own message that quotes it. */
export const IN_USER_MESSAGE: Row[] = above([plain(`${POINTER} what is this box:`), plain('  Run anyway?'), plain(`  ${KEYS}`)])
/** A reply's one paragraph that says both on a row, and the turn's status under a quoted copy. */
export const ONE_ROW_PARAGRAPH: Row[] = above([plain(`${BULLET} Blocked.`), plain(''), plain('  It asks Run anyway? and ctrl+x o allows it once.')])
export const STATUS_UNDER_QUOTE: Row[] = above([...CARD, plain(''), plain('\u273b Worked for 12s')])
/** The words in the draft at the prompt, and under the prompt box. */
export const IN_DRAFT: Row[] = [...TURN, rule, plain(`${POINTER}\u00a0Run anyway?`), plain('  ctrl+x o once'), rule, STATUS, MODE_ROW]
export const UNDER_PROMPT: Row[] = [...TURN, ...PROMPT, plain('  Run anyway?'), plain(`  ${KEYS}`)]
/** The box with no prompt box under it (a picker, a history view). */
export const NO_PROMPT: Row[] = [...TURN, ...CARD]

export { READY }
