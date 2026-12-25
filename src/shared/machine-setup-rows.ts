/**
 * 2.1.3-beta.42 (lane MACP41, stage 8, #814): what the Machines page draws of
 * what a machine needs, from the readings stage 7 keeps (shared/machine-setup.ts)
 * and the table of needs below.
 *
 * SETUP_TABLE is the 33 rows of the lane's setup table (setup-table.json), one
 * for each ability of each system, by the `page` field that says how the page
 * treats it:
 *   reading         a row when the Check read it as missing; a name in Works when it read it as met (a name that is
 *                   an ability, Image paste or Connect, only while the machine answers; No idle sleep either way)
 *   already         a name in Works, where the machine's own record says it works (no row, ever)
 *   failure-words   a name in Works while the machine answers; its failure's words are the built ones
 *   asks            a row on a Mac whose macOS asks first, until a picture reaches it, and one once it refused a picture
 *   wait, never, none   never drawn
 * A reading that was NOT READ draws nothing at all: no row, no name, no count.
 *
 * Nothing a machine printed gets here: the model is built from the readings'
 * three states, the one number the Check kept for a sleep, a few flags of the
 * machine's record, and the words table (shared/machine-reason-words.ts
 * MACHINE_SETUP_WORDS). PURE: no screen, no machine, no clock.
 */
import { machineKind, type MachineKind } from './machine-kinds'
import type { RemoteMachineView } from './remote-machines'
import { MACHINE_REFUSAL_PLACES, MACHINE_SETUP_WORDS, sleepTimeText, type SetupNeedId, type SetupPlaceWords, type SetupWords } from './machine-reason-words'
import type { PasteNotPastedReason } from './clipboard-paste'
import type { ReachState, SignInMissed } from './machine-reach'
import { SLEEP_SECONDS_MAX, macAsksFirst, readSetup, setupReadingsOf, setupStateOf, type MachineSetup, type SetupReading } from './machine-setup'

export type SetupSystem = 'mac' | 'windows' | 'linux'

/** What main sends of a machine's readings: its system, its own system's readings and the time beside a missing sleep.
 *  `asksFirst`: a Mac whose macOS asks, on its own screen, before the first paste. */
export type MachineSetupView = MachineSetup & { system: SetupSystem; asksFirst?: true }

const SYSTEMS: Readonly<Record<string, SetupSystem>> = Object.freeze({ Darwin: 'mac', Windows: 'windows', Linux: 'linux' })

/** The view of a record's field (main side): none where the record has none, or its system has no readings. */
export function setupViewOf(os: string | undefined, setup: unknown, version?: string): MachineSetupView | undefined {
  const system = typeof os === 'string' && Object.prototype.hasOwnProperty.call(SYSTEMS, os) ? SYSTEMS[os] : undefined
  if (!system) return undefined
  const read = readSetup(setup, os)
  return read ? { system, ...read, ...(system === 'mac' && macAsksFirst(version) ? { asksFirst: true as const } : {}) } : undefined
}

export type SetupPage = 'reading' | 'asks' | 'already' | 'failure-words' | 'wait' | 'never' | 'none'

/** When a need that works is named in Works (a need that is not read from a reading). It also holds back a reading row whose name
 *  is an ability (Image paste and Snap on a Mac, Connect on Windows), as the comment on the `works` field below says. */
export type SetupWorksRule =
  /** The machine answered its last Check. */
  | 'answers'
  /** It answered, and signs in by key. */
  | 'key'
  /** It answered, and the Check found the assistant there. */
  | 'assistant'
  /** Its own record says SSH Persistent tabs are kept (Windows), or has no line against it (Linux). */
  | 'kept'
  /** Its tools reading shows a container engine running. */
  | 'engine'

export interface SetupTableRow {
  readonly system: SetupSystem
  /** The table's own name of the ability. */
  readonly ability: string
  readonly page: SetupPage
  /** The words entry the row draws with; none for a row that is never drawn. */
  readonly need?: SetupNeedId
  /** The reading a `reading` row is read from. */
  readonly reading?: SetupReading
  /** Where the machine's own record says it works, for a need that is not read from a reading. On a reading row: what must also hold
   *  for its met reading to be named (the name is an ability, and the reading of the last Check outlives the machine's answer). */
  readonly works?: SetupWorksRule
  /** A state that stops the ability outright (the table's `without: breaks`): the warning tone. A state that only narrows it is plain. */
  readonly breaks?: true
}

const row = (system: SetupSystem, ability: string, page: SetupPage, more: Partial<SetupTableRow> = {}): SetupTableRow => Object.freeze({ system, ability, page, ...more })

export const SETUP_TABLE: readonly SetupTableRow[] = Object.freeze([
  // A Mac (12)
  row('mac', 'Connect', 'failure-words', { need: 'mac.connect', works: 'answers', breaks: true }),
  row('mac', 'Keep the session after a disconnect', 'none'),
  row('mac', 'Stay awake', 'reading', { need: 'mac.stay-awake', reading: 'sleep' }),
  row('mac', 'Read and write project folders', 'never'),
  row('mac', 'Image paste', 'reading', { need: 'mac.image-paste', reading: 'desktop', works: 'answers', breaks: true }),
  row('mac', 'Snap', 'reading', { need: 'mac.image-paste', reading: 'desktop', works: 'answers', breaks: true }),
  row('mac', 'Image paste: macOS asking first', 'asks', { need: 'mac.paste-asks' }),
  row('mac', 'Status line and hooks', 'already', { need: 'mac.hooks', works: 'assistant' }),
  row('mac', 'Sign in: Claude Code', 'none'),
  row('mac', 'Sign in: Codex', 'none'),
  row('mac', 'Browser tools', 'none'),
  row('mac', 'Containers', 'already', { need: 'mac.containers', works: 'engine', breaks: true }),
  // A Windows PC (11)
  row('windows', 'Connect', 'reading', { need: 'windows.connect', reading: 'sshStart', works: 'answers', breaks: true }),
  row('windows', 'Connect with a key', 'failure-words', { need: 'windows.connect-key', works: 'key', breaks: true }),
  row('windows', 'Keep the session after a disconnect', 'already', { need: 'windows.keep', works: 'kept' }),
  row('windows', 'Stay awake', 'reading', { need: 'windows.stay-awake', reading: 'sleep' }),
  row('windows', 'Read and write project folders', 'never'),
  row('windows', 'Image paste and Snap', 'none'),
  row('windows', 'Status line and hooks', 'already', { need: 'windows.hooks', works: 'assistant' }),
  row('windows', 'Sign in: Claude Code', 'none'),
  row('windows', 'Sign in: Codex', 'none'),
  row('windows', 'Browser tools', 'none'),
  row('windows', 'Containers', 'already', { need: 'windows.containers', works: 'engine', breaks: true }),
  // A Linux machine (10)
  row('linux', 'Connect', 'wait', { breaks: true }),
  row('linux', 'Keep the session after a disconnect', 'already', { need: 'linux.keep', works: 'kept' }),
  row('linux', 'Stay awake', 'reading', { need: 'linux.stay-awake', reading: 'sleep' }),
  row('linux', 'Read and write project folders', 'none'),
  row('linux', 'Image paste and Snap', 'none'),
  row('linux', 'Status line and hooks', 'none'),
  row('linux', 'Sign in: Claude Code', 'none'),
  row('linux', 'Sign in: Codex', 'none'),
  row('linux', 'Browser tools', 'none'),
  row('linux', 'Containers', 'already', { need: 'linux.containers', works: 'engine', breaks: true }),
])

/** What the model reads of a machine: its readings and the flags of its record that say what works. */
export type SetupInput = Pick<RemoteMachineView, 'checked' | 'reachable'> & Partial<Pick<RemoteMachineView, 'signIn' | 'persistentCode' | 'persistentNote' | 'noClaudeNote' | 'noCliNote' | 'tools' | 'lastPicture'>> & {
  readonly setup?: MachineSetupView
}

export interface SetupPlace {
  /** When the place applies ("After a restart"). */
  readonly lead?: string
  /** The steps of a place on screen, the last drawn strong. */
  readonly path?: readonly string[]
  /** A command to copy; drawn with Copy command in place of Check again. */
  readonly command?: string
  readonly hover?: string
}

export interface SetupRow {
  readonly id: SetupNeedId
  readonly name: string
  readonly hover?: string
  readonly state: string
  /** warn: it stops the ability outright. plain: it only narrows it. */
  readonly tone: 'warn' | 'plain'
  readonly places: readonly SetupPlace[]
  /** Drawn with no Check again: a Check does not read what it says. */
  readonly noCheck?: true
  /** Said beforehand, not found missing: it adds nothing to the count. */
  readonly uncounted?: true
}

export interface SetupWork {
  readonly name: string
  readonly hover?: string
}

export interface SetupModel {
  readonly rows: readonly SetupRow[]
  readonly works: readonly SetupWork[]
  /** The number of rows found missing: what the card says, "N to set up". */
  readonly count: number
}

const ENGINES: readonly string[] = ['docker', 'podman', 'docker-desktop']

const keptSeconds = (n: unknown): number | undefined => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= SLEEP_SECONDS_MAX ? n : undefined)

/** The state a row says (called for a reading that is missing): the time only where the Check kept one for it (readSetup keeps one beside a missing sleep alone). */
function stateOf(words: SetupWords, reading: SetupReading | undefined, setup: MachineSetupView): string {
  const seconds = reading === 'sleep' ? keptSeconds(setup.sleepSeconds) : undefined
  if (seconds !== undefined && words.stateTimed) return words.stateTimed.replace('{time}', sleepTimeText(seconds))
  return words.state ?? words.name
}

/** A need's name in Works: its works name, with the hover that says what was read where that is narrower than the name. */
function workOf(w: SetupWords): SetupWork {
  const hover = w.worksHover ?? w.hover
  return { name: w.worksName ?? w.name, ...(hover !== undefined ? { hover } : {}) }
}

function worksNow(rule: SetupWorksRule | undefined, m: SetupInput, system: SetupSystem): boolean {
  const answers = m.checked === true && m.reachable === true
  switch (rule) {
    case 'answers': return answers
    case 'key': return answers && m.signIn === 'key'
    case 'assistant': return answers && !m.noClaudeNote && !m.noCliNote
    case 'kept': return system === 'windows' ? answers && m.persistentCode === 'persistent-kept' : answers && !m.persistentCode && !m.persistentNote
    case 'engine': return answers && !!m.tools?.tools?.some((t) => ENGINES.includes(t.tool) && t.installed === true && t.running === true)
    default: return false
  }
}

function placesOf(words: SetupWords): SetupPlace[] {
  return (words.places ?? []).map((p: SetupPlaceWords) => ({
    ...(p.lead !== undefined ? { lead: p.lead } : {}),
    ...(p.path ? { path: p.path } : {}),
    ...(p.command !== undefined ? { command: p.command } : {}),
    ...(p.hover !== undefined ? { hover: p.hover } : {}),
  }))
}

/**
 * What a machine's bar and card draw of what it needs, or null when nothing is
 * missing (no section, no count, nothing extra). A row for each need whose
 * reading is missing (warning tone first, then plain, each in the table's
 * order; one row for a need two abilities share); Works names, in the table's
 * order, what works: a reading that was read as met, and the needs the
 * machine's own record says work; a machine that does not answer is named for
 * no ability. Works is drawn only inside Setup.
 */
export function setupModelOf(m: SetupInput, table: readonly SetupTableRow[] = SETUP_TABLE, words: Readonly<Record<SetupNeedId, SetupWords>> = MACHINE_SETUP_WORDS): SetupModel | null {
  const setup = m.setup
  const system = setup?.system
  if (!setup || (system !== 'mac' && system !== 'windows' && system !== 'linux')) return null
  const has = setupReadingsOf(system === 'mac' ? 'Darwin' : system === 'windows' ? 'Windows' : 'Linux')
  const seen = new Set<SetupNeedId>()
  const missing: SetupRow[] = []
  let met: SetupWork[] = []
  for (const r of table) {
    if (r.system !== system || !r.need || seen.has(r.need)) continue
    const w = words[r.need]
    if (!w) continue
    if (r.page === 'asks') {
      // A refusal that was read is always said. What may be asked is said until a first picture, and not while nobody is signed
      // in there, whose own row already says why no paste can work.
      const refused = m.lastPicture === 'refused'
      if (!refused && (!setup.asksFirst || m.lastPicture || setupStateOf(setup, 'desktop') === 'missing')) continue
      const id: SetupNeedId = refused ? 'mac.paste-refused' : r.need
      const said = words[id]
      missing.push({
        id, name: said.name, ...(said.hover !== undefined ? { hover: said.hover } : {}), state: said.state ?? said.name,
        tone: refused ? 'warn' : 'plain', places: placesOf(said), noCheck: true, ...(refused ? {} : { uncounted: true as const }),
      })
      // Image paste is not named as working beside a row that says it may not.
      met = met.filter((x) => x.name !== said.name)
    } else if (r.page === 'reading' && r.reading && has.includes(r.reading)) {
      const state = setupStateOf(setup, r.reading)
      if (state === 'not-read') continue
      seen.add(r.need)
      if (state === 'missing') {
        missing.push({ id: r.need, name: w.name, ...(w.hover !== undefined ? { hover: w.hover } : {}), state: stateOf(w, r.reading, setup), tone: r.breaks ? 'warn' : 'plain', places: placesOf(w) })
      } else if (r.works === undefined || worksNow(r.works, m, system)) {
        met.push(workOf(w))
      }
    } else if ((r.page === 'already' || r.page === 'failure-words') && worksNow(r.works, m, system)) {
      seen.add(r.need)
      met.push(workOf(w))
    }
  }
  if (missing.length === 0) return null
  const rows = [...missing.filter((x) => x.tone === 'warn'), ...missing.filter((x) => x.tone === 'plain')]
  return { rows, works: met, count: rows.filter((x) => !x.uncounted).length }
}

/**
 * 2.1.3-beta.42 (stage 9): the outcomes of a picture into a tab that a row on the machine's page can mend, and that row's need.
 * A tab notice with one of these offers Open Machines at that row; every other outcome is for the user to act on in the tab.
 * Nobody signed in is the only one: a Mac's clipboard is its signed-in user's.
 */
export const PICTURE_MENDED_BY: Readonly<Partial<Record<PasteNotPastedReason, SetupNeedId>>> = Object.freeze({
  'signed-out': 'mac.image-paste',
  'mac-refused': 'mac.paste-refused',
})

/** What a record says of a machine that bears on the words of a refused connection. */
export interface RefusedMachine {
  os?: string
  /** A card's own word for its system, where there is no record's. */
  kind?: MachineKind
  signIn?: 'key' | 'password'
}

/**
 * What a refused connection to `m` says beside the built words: the setting of a failure-words need and its place, as something
 * to check, or '' where nothing is known. A Mac's refusal, silence or refused sign-in names Remote Login (a silence its
 * firewall too); a Windows PC's refused sign-in, unless it signs in by password, the administrator's key file. A machine whose
 * system the record does not know, a Linux machine and every other way a try ends say the built words alone.
 */
export function refusalPlaceOf(m: RefusedMachine, how: ReachState | undefined, missed?: SignInMissed): string {
  // Nothing was given, so the machine refused nothing: no setting of its own is in question.
  if (how === 'sign-in' && missed === 'not-given') return ''
  const kind = m.kind ?? machineKind(m.os ?? '')
  const places = kind === 'macos'
    ? how === 'refused' || how === 'sign-in' ? MACHINE_REFUSAL_PLACES['mac.connect'].slice(0, 1) : how === 'silent' ? MACHINE_REFUSAL_PLACES['mac.connect'] : []
    : kind === 'windows' && how === 'sign-in' && m.signIn !== 'password' && missed === undefined ? MACHINE_REFUSAL_PLACES['windows.connect-key'] : []
  return places.map((p) => `${p.lead}: ${(p.path ?? []).join(', ')}`).join('. ')
}
