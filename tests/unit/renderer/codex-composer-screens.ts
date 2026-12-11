// Screens of the real Codex TUI (0.153.4 and 0.155.1), as the P3.8 VM probe
// recorded them (headless xterm over the raw PTY output; SP vm-p3.8/raw), with
// the paths anonymised. Each line is { text, typed }: `typed` is the text with
// the dim cells blanked, the way the app's screen reader reports it, because
// the composer's placeholder ("Ask Codex to do anything") is drawn dim and a
// user's typing is not. Non-ASCII glyphs are written as escapes.
import type { ScreenLine } from '../../../src/renderer/lib/codexComposer'

const PROMPT = '\u203a'      // the composer glyph
const PROMPT_ULTRA = '\u00bb' // the composer glyph at ultra effort
const DOT = '\u00b7'
const BULLET = '\u2022'
const WORKING = '\u25e6'
const H = '\u2500'
const DIR = 'C:\\Users\\alex\\projects\\demo'

/** A line with no dim cells. */
export const plain = (text: string): ScreenLine => ({ text, typed: text })
/** A line whose cells from `dimFrom` on are dim (a placeholder). */
export const dimFrom = (text: string, from: number): ScreenLine => ({ text, typed: text.slice(0, from) + ' '.repeat(Math.max(0, text.length - from)) })

const banner = (version: string, model = 'gpt-6-astra low'): ScreenLine[] => [
  plain('\u256d' + H.repeat(57) + '\u256e'),
  plain(`\u2502 >_ OpenAI Codex (v${version})                              \u2502`),
  plain('\u2502                                                         \u2502'),
  plain(`\u2502 model:     ${model}   /model to change           \u2502`),
  plain(`\u2502 directory: ${DIR}                   \u2502`),
  plain('\u2570' + H.repeat(57) + '\u256f'),
  plain(''),
  plain('  Tip: New Build faster with Codex.'),
  plain(''),
  plain(''),
]
const placeholder = (glyph = PROMPT): ScreenLine => dimFrom(`${glyph} Ask Codex to do anything`, 2)
const footer = (model = 'gpt-6-astra low', extra = ''): ScreenLine => plain(`  ${model} ${DOT} ${DIR}${extra}`)
const tail = (n: number): ScreenLine[] => Array.from({ length: n }, () => plain(''))

/** Before the model has loaded (drawn before the trust prompt): not ready. */
export const LOADING: ScreenLine[] = [
  plain('\u256d' + H.repeat(39) + '\u256e'),
  plain('\u2502 >_ OpenAI Codex (v0.153.4)            \u2502'),
  plain('\u2502                                       \u2502'),
  plain('\u2502 model:     loading   /model to change \u2502'),
  plain('\u2502 directory: loading                    \u2502'),
  plain('\u2570' + H.repeat(39) + '\u256f'),
  plain(''),
  placeholder(),
  plain(''),
  dimFrom('  ? for shortcuts', 0),
  ...tail(6),
]

/** The folder-trust prompt (an untrusted folder, 0.155.1): not ready. */
export const TRUST: ScreenLine[] = [
  plain(`> You are in ${DIR}`),
  plain(''),
  plain('  Do you trust the contents of this directory? Working with untrusted contents comes with higher risk of prompt injection. Trusting the'),
  plain('  directory allows project-local config, hooks, and exec policies to load.'),
  plain(''),
  plain(`${PROMPT} 1. Yes, continue`),
  plain('  2. No, quit'),
  plain(''),
  plain('  Press enter to continue'),
  ...tail(8),
]

/** The composer, ready and empty (0.155.1, trusted folder). */
export const READY: ScreenLine[] = [...banner('0.155.1'), placeholder(), plain(''), footer(), ...tail(4)]

/** Ready at ultra effort (0.153.4): the glyph differs. */
export const READY_ULTRA: ScreenLine[] = [...banner('0.153.4', 'gpt-6-astra ultra'), placeholder(PROMPT_ULTRA), plain(''), footer('gpt-6-astra ultra'), ...tail(4)]

/** Ready in Plan mode (after /plan): the footer carries the mode on its right. */
export const READY_PLAN: ScreenLine[] = [
  ...banner('0.155.1'),
  plain(`${BULLET} Model changed to gpt-6-astra medium for Plan mode.`),
  plain(' '),
  plain(''),
  placeholder(),
  plain(''),
  footer('gpt-6-astra medium', '                                         Plan mode (shift+tab to cycle)'),
  ...tail(2),
]

/** A resumed conversation: past user lines use the same glyph; the last is the composer. */
export const READY_RESUMED: ScreenLine[] = [
  ...banner('0.155.1'),
  plain(`${PROMPT} /model gpt-5.5`),
  plain(''),
  plain(''),
  plain('\u25a0 Conversation interrupted - tell the model what to do differently.'),
  plain(' '),
  plain(''),
  placeholder(),
  plain(''),
  footer(),
]

/** A turn running: the composer and footer are drawn, the turn is not over. */
export const WORKING_NOW: ScreenLine[] = [
  ...banner('0.155.1'),
  plain(`${PROMPT} hello`),
  plain(' '),
  plain(`${WORKING} Working (2s ${BULLET} esc to interrupt)`),
  plain(''),
  plain(''),
  placeholder(),
  plain(''),
  footer('gpt-6-astra medium', ` ${DOT} renaming...`),
]

/** The user has typed into the composer (not dim): ready, but not empty. */
export const USER_TYPING: ScreenLine[] = [...banner('0.155.1'), plain(`${PROMPT} half a question`), plain(''), footer(), ...tail(4)]

/** `/plan` typed, its popup under it (no footer while the popup shows). */
export const TYPED_PLAN: ScreenLine[] = [...banner('0.155.1'), plain(`${PROMPT} /plan`), plain(''), plain('  /plan  switch to Plan mode'), ...tail(4)]

/** `/compact` typed, its popup under it. */
export const TYPED_COMPACT: ScreenLine[] = [...banner('0.155.1'), plain(`${PROMPT} /compact`), plain(''), plain('  /compact  summarize conversation to prevent hitting the context limit'), ...tail(4)]

/** `/compact` typed after the user's own text: not ours alone. */
export const TYPED_AFTER_USER: ScreenLine[] = [...banner('0.155.1'), plain(`${PROMPT} half a question/compact`), plain(''), footer(), ...tail(4)]

/** Codex's own model picker (after `/model` + Enter): not ready. */
export const MODEL_PICKER: ScreenLine[] = [
  ...banner('0.155.1'),
  plain('  Select Model and Effort'),
  plain('  Access legacy models by running codex -m <model_name> or in your config.toml'),
  plain(''),
  plain(`${PROMPT} 1. gpt-6-astra (current)  Our most capable model for complex, demanding work.`),
  plain('  2. gpt-5.6-sol            Latest frontier agentic coding model.'),
  plain(''),
  plain('  Press enter to confirm or esc to go back'),
]

/** Its second step: not ready. */
export const REASONING_PICKER: ScreenLine[] = [
  ...banner('0.155.1'),
  plain('  Select Reasoning Level for gpt-6-astra'),
  plain(''),
  plain('  1. Low (default)     Fast responses with lighter reasoning'),
  plain(`${PROMPT} 2. Medium (current)  Balances speed and reasoning depth for everyday tasks`),
  plain(''),
  plain('  Press enter to confirm or esc to go back'),
]

/** 0.153.4 at start-up (P3.8 round 3, V1; the VM's round 2 captures): after drawing its prompt, Codex boots its MCP
 *  servers with a status row that reads like a turn ("esc to interrupt"). Still starting: not ready, not busy. */
export const BOOTING_153: ScreenLine[] = [
  ...banner('0.153.4', 'gpt-6-astra'),
  plain(`Booting MCP server: conductor (0s ${BULLET} esc to interrupt)`),
  plain(''),
  plain(''),
  placeholder(),
  plain(''),
  footer('gpt-6-astra default'),
  ...tail(2),
]

/** /plan typed just before the boot row came up (0.153.4, V1): the boot row above it, its popup under it. */
export const TYPED_PLAN_BOOTING_153: ScreenLine[] = [
  ...banner('0.153.4', 'gpt-6-astra'),
  plain(`Booting MCP server: conductor (0s ${BULLET} esc to interrupt)`),
  plain(''),
  plain(''),
  plain(`${PROMPT} /plan`),
  plain(''),
  plain('  /plan  switch to Plan mode'),
]

/** 0.153.4 ready, its MCP servers booted. */
export const READY_153: ScreenLine[] = [...banner('0.153.4', 'gpt-6-astra'), placeholder(), plain(''), footer('gpt-6-astra default'), ...tail(4)]

// CXSB (2.1.3-beta.35): Codex's three Windows sandbox screens, built from the
// words of codex-rs/tui/src/chatwidget/windows_sandbox_prompts.rs at
// rust-v0.153.4 (the same words at rust-v0.172.0 and rust-v0.177.1). Not
// recordings: no runner shows these screens, so their layout is built from
// that source; the conformance job pins each of the words in the real
// programs' own binaries (CODEX_SANDBOX_SCREEN_WORDS), not on a screen.

/** Its administrator setup under way: the status row, its detail, and the
 *  composer's placeholder in place of the usual one. */
export const SANDBOX_SETUP_RUNNING: ScreenLine[] = [
  ...banner('0.153.4', 'gpt-6-astra'),
  plain(`${WORKING} Setting up sandbox... (2m 14s)`),
  plain('  \u2514 Hang tight, this may take a few minutes'),
  plain(''),
  dimFrom(`${PROMPT} Input disabled until setup completes.`, 2),
  plain(''),
  footer('gpt-6-astra default'),
  ...tail(2),
]

/** The same in a pane narrow enough to wrap the detail and the placeholder. */
export const SANDBOX_SETUP_RUNNING_NARROW: ScreenLine[] = [
  plain(`${WORKING} Setting up sandbox... (0s)`),
  plain('  \u2514 Hang tight, this may take a few'),
  plain('    minutes'),
  plain(''),
  dimFrom(`${PROMPT} Input disabled until setup`, 2),
  dimFrom('  completes.', 0),
  plain(''),
]

/** Its failure: the fallback prompt. */
export const SANDBOX_SETUP_FAILED: ScreenLine[] = [
  ...banner('0.153.4', 'gpt-6-astra'),
  plain('  Couldn\'t set up your sandbox with Administrator permissions'),
  plain(''),
  plain('  You can still use Codex in a non-admin sandbox. It carries greater risk if prompt injected.'),
  plain(''),
  plain(`${PROMPT} 1. Try setting up admin sandbox again`),
  plain('  2. Use Codex with non-admin sandbox'),
  plain('  3. Quit'),
  plain(''),
  plain('  Press enter to confirm or esc to go back'),
]

/** Its menu, when no sandbox is chosen. */
export const SANDBOX_SETUP_MENU: ScreenLine[] = [
  ...banner('0.153.4', 'gpt-6-astra'),
  plain('  Set up the Codex agent sandbox to protect your files and control network access.'),
  plain(''),
  plain(`${PROMPT} 1. Set up default sandbox (requires Administrator permissions)`),
  plain('  2. Use non-admin sandbox (higher risk if prompt injected)'),
  plain('  3. Quit'),
  plain(''),
  plain('  Press enter to confirm or esc to go back'),
]

/** A reply that quotes one row of each, over a ready composer: none of them. */
export const SANDBOX_QUOTED_IN_REPLY: ScreenLine[] = [
  ...banner('0.155.1'),
  plain(`${BULLET} The tab showed "Setting up sandbox..." for a while.`),
  plain('  Then Codex said "Couldn\'t set up your sandbox with Administrator permissions".'),
  plain('  Its menu offers "Set up default sandbox (requires Administrator permissions)".'),
  plain(''),
  placeholder(),
  plain(''),
  footer(),
  ...tail(2),
]

// CXSB fix round (review MAJOR): a command Codex could not run in MXC. Built
// from codex-rs/sandboxing/src/manager.rs at rust-v0.162.0 to rust-v0.177.1
// ("failed to prepare MXC sandbox: {err}", its err "native MXC is unavailable
// on this executor", the words the MXC check read on every Windows runner);
// the command's cell as Codex draws a failed command, not a recording.
export const MXC_COMMAND_REFUSED: ScreenLine[] = [
  ...banner('0.177.1', 'gpt-6-astra'),
  plain(`${BULLET} Ran dir`),
  plain('  \u2514 failed to prepare MXC sandbox: native MXC is unavailable on this executor'),
  plain(''),
  placeholder(),
  plain(''),
  footer('gpt-6-astra default'),
  ...tail(2),
]

// Review round 2: the same refusal on the path a session's own command takes,
// as Codex's source at rust-v0.172.0 builds its row (not a recording):
// sandboxing/src/lib.rs turns the MXC error into
// UnsupportedOperation(<its err>), and core/src/tools/events.rs gives a
// failed command the output "execution error: {err:?}".
export const MXC_COMMAND_REFUSED_EXEC: ScreenLine[] = [
  ...banner('0.172.0', 'gpt-6-astra'),
  plain(`${BULLET} Ran dir`),
  plain('  \u2514 execution error: UnsupportedOperation("native MXC is unavailable on this executor")'),
  plain(''),
  placeholder(),
  plain(''),
  footer('gpt-6-astra default'),
  ...tail(2),
]

// Review round 3 (NIT): the same row in a narrower pane. Codex's command
// preview wraps each output row to the pane less the four cells of its
// prefix (two spaces, the corner glyph U+2514 and a space), at a space,
// each further row four spaces in, three rows at most (tui/src/
// tool_output.rs and exec_cell/render.rs at rust-v0.172.0); built for a
// pane of 60 columns, where the wrap falls inside the words.
export const MXC_COMMAND_REFUSED_WRAPPED: ScreenLine[] = [
  ...banner('0.172.0', 'gpt-6-astra'),
  plain(`${BULLET} Ran dir`),
  plain('  \u2514 execution error: UnsupportedOperation("native MXC is'),
  plain('    unavailable on this executor")'),
  plain(''),
  placeholder(),
  plain(''),
  footer('gpt-6-astra default'),
  ...tail(2),
]

/** Review round 2: Codex's words in this repo's own code, as a command's
 *  output shows them (a grep row, a diff row, a file's comment): none. */
export const MXC_WORDS_IN_OWN_CODE: ScreenLine[] = [
  ...banner('0.172.0', 'gpt-6-astra'),
  plain(`${BULLET} Ran git grep -n "MXC" src/shared`),
  plain('  \u2514 src/shared/codex-screen.ts:456:export const CODEX_MXC_FAILURE_WORDS = [\'failed to prepare MXC sandbox\', \'native MXC is unavailable\'] as const'),
  plain(`${BULLET} Ran git diff`),
  plain('  \u2514 +export const CODEX_MXC_FAILURE_WORDS = [\'failed to prepare MXC sandbox\', \'native MXC is unavailable\'] as const'),
  plain('    456 +const MXC_FAILURE_RE = [/failed to prepare MXC sandbox/i, /native MXC is unavailable/i]'),
  plain('     *  "failed to prepare MXC sandbox: {err}", whose err is "native MXC is'),
  plain(''),
  placeholder(),
  plain(''),
  footer('gpt-6-astra default'),
  ...tail(2),
]

/** A reply that names MXC, with no refusal of Codex's: none. */
export const MXC_NAMED_IN_REPLY: ScreenLine[] = [
  ...banner('0.177.1', 'gpt-6-astra'),
  plain(`${BULLET} This session runs in the MXC sandbox the app chose for it.`),
  plain(''),
  placeholder(),
  plain(''),
  footer('gpt-6-astra default'),
  ...tail(2),
]
