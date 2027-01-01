/**
 * What tests/e2e/codex-setup-rows.spec.ts judges: a setup with Codex and no
 * Claude Code; rows 1 and 23 (its second half) of
 * docs/wp1/evidence/release-qualification.md, section 4; and the listing of the
 * app's own tools that row 48 asks for. Readings in, fault sentences out. No
 * Playwright, no files and no processes, so
 * tests/unit/e2e-codex-setup-judges.test.ts runs each judge on readings that
 * pass and on readings that must fail. A reading that was not taken is a fault,
 * never a pass.
 */
import { isCodexProgram } from './codex-row-judges'
import type { SetupWords } from './codex-setup-words'

/** A running process: its program's name and its command line. */
export interface ProcessRow { pid: number; name: string; args: string }

/** Every process read at one moment of a case; `at` (milliseconds after the app's start) for a reading of a watch that ran from the launch on. */
export interface Moment { when: string; at?: number; processes: readonly ProcessRow[] }

/** The moments each case reads its processes at: a judge refuses a case that lacks one. */
export const UNASKED_MOMENTS = ['after the start had looked for its assistants', 'with the Accounts page open', 'at the end'] as const
export const CODEX_ONLY_MOMENTS = ['after the start', 'while the session is open', 'with the restored tab asking', 'at the end'] as const
export const OFF_MOMENTS = ['after the switch', 'with the restored tab open', 'after the saved config was pressed'] as const

/** The starts of row 23, in order: a judge refuses a case that lacks one. */
export const OWN_STARTS = {
  pressed: 'the saved config, pressed',
  afterCancel: 'the saved config, pressed after a cancelled start',
  afterStart: 'the saved config, pressed after a confirmed start',
  restart: 'Restart on the cancelled tab',
  restored: 'the tab restored after a quit and a start',
} as const

/** The tool of the app's own tools server that has no switch of its own (row 48, beside the canvas tools). */
export const BROWSER_TOOLS = ['open_in_app_browser'] as const

/** How long an app never asked about Codex is watched from its start (past the release read it makes after 30 s), and the longest it may go unread in that time. */
export const LONG_WATCH_MS = 45_000
export const WATCH_GAP_MS = 5_000

/** A running Codex and the CODEX_HOME it was given (null: none, or not read); its command line, for the sentence that names it. */
export interface Given { pid: number; name: string; codexHome: string | null; unreadable?: string; args?: string }

/**
 * A Codex the app runs for a check of its own and not for a tab: the version, the sign-in state, the allowance and the
 * model lists (ARGS in src/main/providers/codex/cli-runner.ts). Each is the whole of what the program was given.
 */
export const isAppCheck = (p: Given): boolean =>
  /codex(\.exe)?"?\s+(--version|login\s+status|app-server|debug\s+models(\s+--bundled)?)\s*$/i.test(p.args ?? '')

type SameFolder = (a: string, b: string) => boolean

/** A screen or a sentence with no white space: a terminal wraps a long line where it likes. */
export const unwrapped = (text: string): string => text.replace(/\s+/g, '')

/** Claude Code running: its program, its package run by Node, or a program named claude that a shell was told to run. */
export function isClaudeRun(p: ProcessRow): boolean {
  if (/^claude(\.exe)?$/i.test(p.name)) return true
  if (/@anthropic-ai[\\/]claude-code/i.test(p.args)) return true
  return /[\\/]claude(\.exe|\.cmd|\.bat|\.ps1)?(?=$|[\s"'])/i.test(p.args)
    || /(^|\s)(-l?c|\/c)\s+["']*claude(\.exe|\.cmd)?(?=$|[\s"'])/i.test(p.args)
}

/** Any part of a Codex run: the program, its package run by Node, or one of the run's installs. */
export function isCodexRun(p: ProcessRow, installs: readonly string[]): boolean {
  return isCodexProgram(p.name) || /@openai[\\/]codex/i.test(p.args) || installs.some((bin) => p.args.includes(bin))
}

/** One sentence for each such process, at the first moment it was read, and one for each reading that read nothing. */
function seen(moments: readonly Moment[], row: string, what: string, match: (p: ProcessRow) => boolean): string[] {
  if (!moments.length) return [`${row}: the processes were never read, so no ${what} is proven absent`]
  const faults: string[] = []
  const found = new Set<string>()
  for (const m of moments) {
    if (!m.processes.length) faults.push(`${row}: no process at all was read ${m.when}, so the reading says nothing`)
    for (const p of m.processes.filter(match)) {
      const one = `${p.pid} ${p.name}`
      if (!found.has(one)) faults.push(`${row}: ${what} is running ${m.when}: ${p.name} ${p.pid} (${p.args.slice(0, 200)})`)
      found.add(one)
    }
  }
  return faults
}

const notRead = (row: string, moments: readonly Moment[], wanted: readonly string[]): string[] =>
  wanted.filter((w) => !moments.some((m) => m.when === w)).map((w) => `${row}: the processes were not read ${w}`)

const secs = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

/** The longest time of a watch with no reading of the processes: before its first, between two, or after its last. */
export function longestUnread(moments: readonly Moment[], watchedMs: number): number {
  const at = moments.flatMap((m) => (m.at === undefined ? [] : [m.at])).sort((a, b) => a - b)
  if (!at.length) return watchedMs
  return Math.max(...at.map((t, i) => t - (i ? at[i - 1] : 0)), watchedMs - at[at.length - 1])
}

/* ---------- row 1: a Codex that was never asked about ---------- */

export interface UnansweredReading {
  installs: readonly string[]
  /** The start's look for each assistant's CLI as the app reports it, and what it reads Codex's switch as. */
  claudeLook: string | null
  codexLook: string | null
  codexPreference: string | null
  /** What the Accounts page's Codex switch reads. */
  codexSwitch: string | null
  moments: readonly Moment[]
  /** What the Codex account folder held before the start and holds now, a line for each file. */
  account: { before: readonly string[]; after: readonly string[] }
  /** The default Codex folder of the run, before the start and now: null when it is not there. */
  own: { before: readonly string[] | null; after: readonly string[] | null }
  /** Whether the app kept an answer of `codex --version` (it keeps each one it reads). */
  keptVersion: boolean
  /** How long the app was watched from its start: at least LONG_WATCH_MS. */
  watchedMs: number
  /**
   * The recording wrapper in front of Codex on the app's PATH: its own path, what a look for `codex` on that PATH
   * finds, whether a call of it before the start was recorded and ran Codex, and the calls it has recorded since
   * (null: the record was not read).
   */
  wrapper: { path: string; found: string; proven: boolean; calls: readonly string[] | null }
  sameFolder: SameFolder
}

export function unansweredFaults(r: UnansweredReading, words: SetupWords): string[] {
  const faults: string[] = []
  if (!r.claudeLook || r.claudeLook === 'unchecked') faults.push('row 1: the start never looked for any assistant, so it is not proven that it passes Codex by')
  if (r.codexPreference !== 'undecided') faults.push(`row 1: the app reads Codex as ${String(r.codexPreference)}, not as never asked about`)
  if (r.codexLook !== 'unchecked') faults.push(`row 1: the app looked for a Codex it was never asked about (${String(r.codexLook)})`)
  if (r.codexSwitch !== words.notSetUp) faults.push(`row 1: the Codex switch reads ${JSON.stringify(r.codexSwitch)}, not ${JSON.stringify(words.notSetUp)}`)
  faults.push(...seen(r.moments, 'row 1', 'a Codex never asked about', (p) => isCodexRun(p, r.installs)))
  faults.push(...notRead('row 1', r.moments, UNASKED_MOMENTS))
  if (r.watchedMs < LONG_WATCH_MS) faults.push(`row 1: the app was watched ${secs(r.watchedMs)} from its start, not ${secs(LONG_WATCH_MS)}`)
  const unread = longestUnread(r.moments, r.watchedMs)
  if (unread > WATCH_GAP_MS) faults.push(`row 1: ${secs(unread)} of the watch passed with no reading of the processes`)
  const w = r.wrapper
  if (!w.found || !r.sameFolder(w.found, w.path)) faults.push(`row 1: a look for codex on the app's PATH finds ${w.found || 'nothing'}, not the recording wrapper in front of it, so no call of Codex is proven absent`)
  if (!w.proven) faults.push('row 1: the recording wrapper was not seen to record a call and run Codex before the start')
  if (!w.calls) faults.push("row 1: the recording wrapper's record was not read")
  else if (w.calls.length) faults.push(`row 1: Codex was called through the recording wrapper (${w.calls.length}): ${w.calls.slice(0, 5).join(' | ')}`)
  if (!r.account.before.length) faults.push('row 1: the account folder held nothing before the start, so nothing is compared')
  const added = r.account.after.filter((l) => !r.account.before.includes(l))
  const gone = r.account.before.filter((l) => !r.account.after.includes(l))
  if (added.length || gone.length) faults.push(`row 1: the account folder was written to: new or changed ${added.join(', ') || 'nothing'}; gone or changed ${gone.join(', ') || 'nothing'}`)
  const { before, after } = r.own
  if (!before && after) faults.push(`row 1: the default Codex folder of the run was made, holding ${after.join(', ') || 'nothing'}`)
  else if (before && JSON.stringify(before) !== JSON.stringify(after)) faults.push(`row 1: the default Codex folder of the run was written to: it held ${before.join(', ') || 'nothing'} and holds ${after?.join(', ') ?? 'no folder'}`)
  if (r.keptVersion) faults.push('row 1: the app kept a version answer of Codex, so it ran the program')
  return faults
}

/* ---------- row 1: the last assistant that is on ---------- */

/** The switch of the only assistant that is on, pressed off. */
export interface LastPress {
  name: string
  /** What the row of the switch then says, and what the switch reads. */
  error: string | null
  switchText: string | null
  /** Whether the saved settings still hold it on, as the refusal shows and once more at the end of the case (null: not read). */
  savedOn: boolean
  savedOnAtEnd: boolean | null
}

export function lastAssistantFaults(r: LastPress, words: SetupWords): string[] {
  const faults: string[] = []
  if (r.error !== words.lastAssistant) faults.push(`row 1: pressing ${r.name} off, the last assistant on, says ${JSON.stringify(r.error)}, not ${JSON.stringify(words.lastAssistant)}`)
  if (r.switchText !== 'On') faults.push(`row 1: the ${r.name} switch reads ${String(r.switchText)} after it was pressed off`)
  if (!r.savedOn) faults.push(`row 1: ${r.name}, the last assistant on, was saved off`)
  if (r.savedOnAtEnd === null) faults.push(`row 1: the saved switch of ${r.name} was not read at the end of the case`)
  else if (!r.savedOnAtEnd) faults.push(`row 1: ${r.name}, the last assistant on, was saved off by the end of the case`)
  return faults
}

/* ---------- a setup with Codex only ---------- */

export interface CodexOnlyReading {
  /** How many folders the app's PATH has, those of them that hold a claude program, and what the login shell finds by that name. */
  pathFolders: number
  claudeOnPath: readonly string[]
  claudeInShell: string
  claudeSwitch: string | null
  claudeSavedOff: boolean
  expectedVersion: string
  version: string | null
  accountHome: string
  ownHome: string
  /** The Codex programs running while the session is open. */
  running: readonly Given[]
  answered: boolean
  /** What was said in each conversation of the account folder. */
  conversations: ReadonlyArray<{ said: readonly string[] }>
  prompt: string
  moments: readonly Moment[]
  /** The run's `.claude` folder and `.claude.json`, and the Claude accounts the app holds. */
  claudeFolder: { exists: boolean; holds: readonly string[] }
  claudeJson: boolean
  claudeAccounts: number
  claudeProfiles: number
  sameFolder: SameFolder
}

export function codexOnlyFaults(r: CodexOnlyReading): string[] {
  const row = 'Codex only'
  const faults: string[] = []
  if (!r.pathFolders) faults.push(`${row}: the app's PATH was not read, so none of its folders is proven without a claude program`)
  if (r.claudeOnPath.length) faults.push(`${row}: a claude program is on the app's PATH (${r.claudeOnPath.join(', ')})`)
  if (r.claudeInShell) faults.push(`${row}: the login shell finds a claude program (${r.claudeInShell})`)
  if (r.claudeSwitch !== 'Off' || !r.claudeSavedOff) faults.push(`${row}: Claude Code is not switched off (the switch reads ${String(r.claudeSwitch)}, saved ${r.claudeSavedOff ? 'off' : 'on'})`)
  if (r.version !== r.expectedVersion) faults.push(`${row}: the app found Codex ${String(r.version)}, not ${r.expectedVersion}`)
  const programs = r.running.filter((p) => isCodexProgram(p.name))
  if (!programs.some((p) => p.codexHome !== null && r.sameFolder(p.codexHome, r.accountHome))) faults.push(`${row}: no running Codex was read with the account's own folder as CODEX_HOME`)
  for (const p of programs) {
    if (p.codexHome === null) faults.push(`${row}: the folder of the Codex ${p.pid} was not read: ${p.unreadable ?? 'it was given none'}`)
    else if (r.sameFolder(p.codexHome, r.ownHome)) faults.push(`${row}: the Codex ${p.pid} was given this computer's own folder`)
    else if (!r.sameFolder(p.codexHome, r.accountHome)) faults.push(`${row}: the Codex ${p.pid} was given the folder ${p.codexHome}, not the account's own`)
  }
  if (!r.answered) faults.push(`${row}: the prompt was not answered`)
  if (r.conversations.length !== 1) faults.push(`${row}: the account folder holds ${r.conversations.length} conversations, not the one of the session`)
  else if (!r.conversations[0].said.some((s) => s.includes(r.prompt))) faults.push(`${row}: the conversation of the account folder does not hold ${r.prompt}`)
  faults.push(...seen(r.moments, row, 'Claude Code', isClaudeRun))
  faults.push(...notRead(row, r.moments, CODEX_ONLY_MOMENTS))
  if (r.claudeFolder.holds.length) faults.push(`${row}: the run's .claude folder holds ${r.claudeFolder.holds.join(', ')}`)
  if (r.claudeJson) faults.push(`${row}: a .claude.json was written in the run's home`)
  if (r.claudeAccounts) faults.push(`${row}: the account list holds ${r.claudeAccounts} Claude accounts`)
  if (r.claudeProfiles) faults.push(`${row}: the Claude account folder list holds ${r.claudeProfiles} accounts`)
  return faults
}

/* ---------- row 23: this computer's own sign-in ---------- */

/** One start of the config after the one it was created with: how it was asked for, what was asked, what was answered, and what then ran. */
export interface StartRead {
  how: string
  asked: boolean
  title: string | null
  account: string | null
  state: string | null
  answer: 'Start' | 'Cancel'
  /** Whether the confirm was gone after the answer. */
  closed: boolean
  /** The pids of the Codex programs running before the start was asked for (null: not read). */
  before: readonly number[] | null
  /** The Codex programs running while the question was up, before it was answered (null: not read). */
  whileAsked: readonly Given[] | null
  /** The Codex programs read after the answer. For a Cancel: every one of several readings, the first at once; `reads` is how many. */
  running: readonly Given[]
  reads: number
  screen: string
  /** For a Start: whether the prompt typed then was answered. */
  answered: boolean
}

export interface OwnSignInReading {
  label: string
  /** The Account menu's row of this sign-in. */
  menuRow: string
  /** Before the confirmation was ticked: Create held, and the word the editor shows for it. After: Create open. */
  held: boolean
  heldState: string | null
  openAfterTick: boolean
  created: { running: readonly Given[]; answered: boolean }
  starts: readonly StartRead[]
  /** Whether the quit before the restored tab saved the tab. */
  savedAtQuit: boolean
  /** The Codex programs read while the Resume window of the next start was up, before its press, and those of them still running at the last reading (null: not read). */
  beforeResume: { seen: readonly Given[]; left: readonly Given[]; reads: number } | null
  ownHome: string
  /** What was said in the conversations of this computer's own folder, and the prompts typed into this config's tab. */
  said: readonly string[]
  prompts: readonly string[]
  sameFolder: SameFolder
}

export function ownSignInFaults(r: OwnSignInReading, words: SetupWords): string[] {
  const faults: string[] = []
  const inOwn = (running: readonly Given[]) => running.filter((p) => isCodexProgram(p.name) && p.codexHome !== null && r.sameFolder(p.codexHome, r.ownHome))
  const unread = (how: string, running: readonly Given[]) => running.filter((p) => isCodexProgram(p.name) && p.codexHome === null)
    .map((p) => `row 23: ${how}: the folder of the Codex ${p.pid} was not read: ${p.unreadable ?? 'it was given none'}`)
  /** The Codex programs that were not running before the start, whatever folder they were given. */
  const since = (before: readonly number[], running: readonly Given[]) => running.filter((p) => isCodexProgram(p.name) && !before.includes(p.pid))
  const given = (p: Given) => (p.codexHome === null ? 'a folder not read' : r.sameFolder(p.codexHome, r.ownHome) ? "this computer's own folder" : `the folder ${p.codexHome}`)
    + (p.args ? ` (${p.args.slice(0, 160)})` : '')
  if (!r.menuRow.includes(words.ownName)) faults.push(`row 23: the Account menu's row does not name ${words.ownName} (${r.menuRow})`)
  if (!r.menuRow.includes(words.confirmAtStart)) faults.push(`row 23: the Account menu does not say "${words.confirmAtStart}" (${r.menuRow})`)
  if (!r.held || r.heldState !== words.confirmState) faults.push(`row 23: Create was not held for the confirmation (held ${r.held}, the editor says ${String(r.heldState)})`)
  if (!r.openAfterTick) faults.push('row 23: Create stayed held after the confirmation was given')
  if (!inOwn(r.created.running).length) faults.push("row 23: the start that created the config did not run Codex in this computer's own folder")
  faults.push(...unread('the create', r.created.running))
  if (!r.created.answered) faults.push('row 23: the session of the create did not answer its prompt')

  for (const how of Object.values(OWN_STARTS)) if (!r.starts.some((s) => s.how === how)) faults.push(`row 23: ${how}: this start was not read`)
  if (!r.savedAtQuit) faults.push('row 23: the quit did not save the tab, so no restored tab is proven')
  if (!r.beforeResume?.reads) faults.push('row 23: the Codex programs were not read before the Resume, so one started without it is not ruled out')
  else {
    for (const p of r.beforeResume.seen.filter((x) => !isAppCheck(x))) faults.push(`row 23: before the Resume a Codex ran that is no check of the app's own: ${p.name} ${p.pid} given ${given(p)}`)
    for (const p of r.beforeResume.left) faults.push(`row 23: a Codex was still running as the Resume was pressed: ${p.name} ${p.pid} given ${given(p)}`)
  }
  const goneOn = r.starts.findIndex((s) => s.answer === 'Start')
  if (!r.starts.some((s) => s.answer === 'Cancel')) faults.push('row 23: no start was cancelled, so nothing is proven of Cancel')
  if (goneOn < 0) faults.push('row 23: no start was gone on with')
  else if (goneOn === r.starts.length - 1) faults.push('row 23: no start was read after a confirmed one, so asking again is not proven')

  for (const s of r.starts) {
    const at = `row 23: ${s.how}`
    if (!s.asked) faults.push(`${at}: no confirmation was asked`)
    if (s.title !== `${words.askStart} ${r.label}?`) faults.push(`${at}: the confirmation is titled ${JSON.stringify(s.title)}`)
    if (!s.account?.includes(words.ownName)) faults.push(`${at}: the confirmation does not name ${words.ownName} (${JSON.stringify(s.account)})`)
    if (s.state !== words.askState) faults.push(`${at}: the confirmation says ${JSON.stringify(s.state)} of the sign-in, not ${JSON.stringify(words.askState)}`)
    if (!s.closed) faults.push(`${at}: the confirmation stayed after ${s.answer}`)
    if (!s.before || !s.whileAsked) faults.push(`${at}: the Codex programs were not read before the answer`)
    else {
      for (const p of since(s.before, s.whileAsked)) faults.push(`${at}: a Codex was started before the answer: ${p.name} ${p.pid} given ${given(p)}`)
    }
    faults.push(...unread(s.how, s.running))
    if (s.answer === 'Cancel') {
      if (!s.reads) faults.push(`${at}: the Codex programs were not read after Cancel`)
      for (const p of since(s.before ?? [], s.running)) faults.push(`${at}: cancelled, yet a new Codex runs: ${p.name} ${p.pid} given ${given(p)}`)
      for (const p of inOwn(s.running)) faults.push(`${at}: cancelled, yet Codex ${p.pid} runs in this computer's own folder`)
      if (!unwrapped(s.screen).includes(unwrapped(words.notConfirmed))) faults.push(`${at}: the cancelled tab does not say "${words.notConfirmed}"`)
    } else {
      if (!inOwn(s.running).length) faults.push(`${at}: gone on, yet no Codex runs in this computer's own folder`)
      if (!s.answered) faults.push(`${at}: the session did not answer its prompt`)
    }
  }
  if (!r.prompts.length) faults.push('row 23: no prompt was typed, so the folder of the conversation is not proven')
  for (const prompt of r.prompts) if (!r.said.some((s) => s.includes(prompt))) faults.push(`row 23: this computer's own folder holds no conversation with ${prompt}`)
  return faults
}

/* ---------- row 1: Codex switched off ---------- */

export interface OffReading {
  installs: readonly string[]
  switchText: string | null
  savedOff: boolean
  /** The saved config's tag and hover right after the switch. */
  atSwitch: { tag: string | null; title: string | null }
  /** Whether the quit saved the tab. */
  savedAtQuit: boolean
  /** The Resume sessions window's word on the tab. */
  chipState: string | null
  restored: { screen: string; resumeList: boolean }
  /** The saved config after the relaunch, pressed. */
  config: { tag: string | null; title: string | null; idle: boolean; tabsBefore: number; tabsAfter: number }
  /** The processes after the switch: before the quit, with the restored tab, and after the press. */
  moments: readonly Moment[]
}

export function offFaults(r: OffReading, words: SetupWords): string[] {
  const faults: string[] = []
  if (r.switchText !== 'Off' || !r.savedOff) faults.push(`row 1: Codex is not off after its switch (it reads ${String(r.switchText)}, saved ${r.savedOff ? 'off' : 'on'})`)
  for (const [when, shown] of [['after the switch', r.atSwitch], ['after the relaunch', r.config]] as const) {
    if (shown.tag !== words.offTag) faults.push(`row 1: the saved config is tagged ${JSON.stringify(shown.tag)} ${when}, not ${JSON.stringify(words.offTag)}`)
    if (shown.title !== words.offTitle) faults.push(`row 1: the saved config's hover says ${JSON.stringify(shown.title)} ${when}, not ${JSON.stringify(words.offTitle)}`)
  }
  if (!r.savedAtQuit) faults.push('row 1: the quit did not save the Codex tab, so no restored tab is proven')
  if (r.chipState !== words.offTag) faults.push(`row 1: the Resume sessions window says ${JSON.stringify(r.chipState)} of the tab, not ${JSON.stringify(words.offTag)}`)
  if (!unwrapped(r.restored.screen).includes(unwrapped(words.offTab))) faults.push(`row 1: the restored tab does not say "${words.offTab}"`)
  if (r.restored.resumeList) faults.push('row 1: the restored tab drew the resume list, so something of it started')
  if (!r.config.idle) faults.push('row 1: the saved config was not read as one that cannot start')
  // The restored tab is open: one tab before the press, and the same one after.
  if (r.config.tabsBefore !== 1) faults.push(`row 1: the Running list held ${r.config.tabsBefore} tabs before the saved config was pressed, not the one restored tab`)
  if (r.config.tabsAfter !== 1) faults.push(`row 1: the Running list holds ${r.config.tabsAfter} tabs after the saved config was pressed (${r.config.tabsBefore} before), not the one restored tab`)
  faults.push(...seen(r.moments, 'row 1', 'Codex, switched off,', (p) => isCodexRun(p, r.installs)))
  faults.push(...notRead('row 1', r.moments, OFF_MOMENTS))
  return faults
}

/* ---------- row 48: the tools Codex's tool search lists ---------- */

/** One listing of the stand-in model's answer (`listed-<query>:<namespace>/<tool>;...;end`), read off the screen; null when there is none. */
export function toolList(screen: string, query: string): string[] | null {
  const all = [...unwrapped(screen).matchAll(new RegExp(`listed-${query}:([^]*?);end`, 'g'))]
  return all.length ? all[all.length - 1][1].split(';').filter(Boolean) : null
}

/** Every one of these tools of the app's own tools server must be in the listing of that search, under that server's name. */
export function toolListFaults(listed: readonly string[] | null, wanted: readonly string[], query: string): string[] {
  if (!wanted.length) return ['row 48: no tool was looked for']
  if (!listed) return [`row 48: no listing of Codex's tool search for ${query} was read`]
  const names = new Set(listed.filter((l) => /^mcp__conductor(__)?\//.test(l)).map((l) => l.slice(l.indexOf('/') + 1)))
  const missing = wanted.filter((w) => !names.has(w))
  return missing.length ? [`row 48: the listing of the search for ${query} lacks ${missing.join(', ')} of the app's tools server (it lists ${listed.join(', ') || 'nothing'})`] : []
}
