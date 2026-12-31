/**
 * The judges of tests/e2e/way-back.spec.ts: the chain of installs, what each
 * version has to show at each step, and what has to be unchanged in the user's
 * files. Each takes readings and gives one named line per fault, none when the
 * reading is right. A reading that was not taken is a fault of its own, never
 * a pass. tests/unit/scripts/way-back.test.ts runs them.
 */
import crypto from 'node:crypto'

export type Os = 'win32' | 'linux' | 'darwin'
export type Which = 'old' | 'older' | 'new'

export interface Step {
  /** 0 is the version the chain starts from. */
  n: number
  id: string
  which: Which
}

/** 2.1.2, the new version over it, back to 2.1.2, the new one again, back to 2.1.0, the new one again. */
export const CHAIN: readonly Step[] = [
  { n: 0, id: '0-start', which: 'old' },
  { n: 1, id: '1-update', which: 'new' },
  { n: 2, id: '2-back', which: 'old' },
  { n: 3, id: '3-forward', which: 'new' },
  { n: 4, id: '4-back-older', which: 'older' },
  { n: 5, id: '5-forward', which: 'new' },
]

export const short = (version: string): boolean => /^\d+\.\d+\.\d+(-(beta|rc)\.\d+)?$/.test(version)

export const sha = (data: string | Buffer): string => crypto.createHash('sha256').update(data).digest('hex')

/* ---------- the version that runs and the place it runs from ---------- */

export interface Running { version: string; place: string }

export function versionFaults(expected: string, running: Running | null, expectedPlace: string): string[] {
  if (!running) return ['version: what runs was not read (not proven)']
  const out: string[] = []
  if (running.version !== expected) out.push(`version: ${running.version} runs, where ${expected} was installed`)
  if (!running.place) out.push('version: where it runs from was not read (not proven)')
  else if (running.place.toLowerCase() !== expectedPlace.toLowerCase()) out.push(`version: it runs from ${running.place}, not from the installed ${expectedPlace}`)
  return out
}

/* ---------- Windows: what is installed ---------- */

export interface InstallState {
  entries: Array<{ displayName: string; version: string; hive: string }>
  folders: Array<{ path: string; exes: string[] }>
  links: Array<{ place: string; name: string; target: string; targetThere: boolean }>
  /** The installer's and each uninstaller's, as Windows reads them. */
  signatures: Array<{ name: string; status: string }>
}

/** One program, never two: one entry in the Apps list, one program folder, and in each place at most one link, to a file that is there. */
export function installFaults(state: InstallState | null, version: string): string[] {
  if (!state) return ['install: what is installed was not read (not proven)']
  const out: string[] = []
  if (state.entries.length !== 1) out.push(`install: ${state.entries.length} entries in the Apps list (${state.entries.map((e) => `${e.displayName} ${e.version}`).join('; ') || 'none'}), where one is right`)
  else if (state.entries[0].version !== version) out.push(`install: the Apps list says ${state.entries[0].version}, where ${version} was installed`)
  const programs = state.folders.filter((f) => f.exes.some((x) => !/^unins|^uninstall/i.test(x)))
  if (programs.length !== 1) out.push(`install: ${programs.length} program folders (${programs.map((f) => f.path).join('; ') || 'none'}), where one is right`)
  const byPlace = new Map<string, string[]>()
  for (const l of state.links) {
    if (/uninstall/i.test(l.name)) continue
    byPlace.set(l.place, [...(byPlace.get(l.place) ?? []), l.name])
    if (!l.targetThere) out.push(`install: the link ${l.name} (${l.place}) points at a file that is not there`)
  }
  for (const [place, names] of byPlace) if (names.length > 1) out.push(`install: ${names.length} links in ${place} (${names.join(', ')}), where one is right`)
  if (state.links.length === 0) out.push('install: no link to the program was found in the Start menu or on the desktop')
  const signatures = state.signatures ?? []
  if (signatures.length < 2) out.push('install: the signatures of the installer and of the uninstaller were not both read (not proven)')
  for (const s of signatures) if (s.status !== 'Valid') out.push(`install: the signature of ${s.name} reads ${s.status || 'nothing'}, not Valid`)
  return out
}

/** Linux and macOS: the programs of the app that are where a user keeps them. */
export function programsFaults(found: readonly string[] | null, expected: string): string[] {
  if (!found) return ['install: the installed programs were not read (not proven)']
  if (found.length === 1 && found[0] === expected) return []
  return [`install: ${found.length} program(s) of the app (${found.join(', ') || 'none'}), where only ${expected} is right`]
}

/* ---------- the accounts ---------- */

export interface Profile { id: string; name: string; accountEmail: string; isPrimary?: boolean }
export interface AuthInfo { profileId: string; accountEmail?: string; oauthEmail?: string | null; credentialsMissing?: boolean; hasRefreshToken?: boolean; identityMismatch?: boolean; duplicateOfProfileIds?: string[] }
export interface ExpectedAccount { role: 'first' | 'second'; id: string; email: string }
/**
 * What the accounts page shows for one account: the version's own words for
 * whether it is signed in on this computer (2.1.x: the "Code session" line of
 * its authentication box; the new one: the Sign in figure of its card), and the
 * rest of its row without the claude.ai web session, which is a sign-in of its
 * own that this check never makes.
 */
export interface AccountRowRead { role: 'first' | 'second'; signIn: string; words: string }

/** Words that say an account is not signed in as itself. */
export const NOT_SIGNED_IN_WORDS = /setup incomplete|not signed in|not checked|signed out|incomplete|sign in again|wrong account|same as |not read yet|expired/i
/** Words that say it is: "signed in", or the end date of its sign-in. */
export const SIGNED_IN_WORDS = /signed in|\bends\b|\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i

export function accountFaults(expected: readonly ExpectedAccount[], profiles: readonly Profile[] | null, auth: readonly AuthInfo[] | null, rows: readonly AccountRowRead[] | null): string[] {
  const out: string[] = []
  if (!profiles) out.push('accounts: the app\'s list of accounts was not read (not proven)')
  if (!auth) out.push('accounts: the app\'s reading of the sign-ins was not read (not proven)')
  if (!rows) out.push('accounts: the accounts page was not read (not proven)')
  if (profiles && profiles.length !== expected.length) out.push(`accounts: ${profiles.length} accounts are listed, where ${expected.length} were made`)
  for (const want of expected) {
    const name = `the ${want.role} account`
    if (profiles && !profiles.some((p) => p.id === want.id)) out.push(`accounts: ${name} is not in the list`)
    if (auth) {
      const a = auth.find((x) => x.profileId === want.id)
      if (!a) out.push(`accounts: the app has no sign-in reading for ${name}`)
      else {
        if (a.credentialsMissing) out.push(`accounts: the app reads ${name} as having no sign-in`)
        if (a.hasRefreshToken === false) out.push(`accounts: the app reads ${name}'s sign-in as incomplete`)
        if (a.identityMismatch) out.push(`accounts: the app reads ${name} as signed in as another account`)
        if (a.duplicateOfProfileIds?.length) out.push(`accounts: the app reads ${name} as a copy of another account`)
        const address = a.oauthEmail || a.accountEmail || ''
        if (address.toLowerCase() !== want.email.toLowerCase()) out.push(`accounts: the app reads another address for ${name} than the one it was made with`)
      }
    }
    if (rows) {
      const row = rows.find((r) => r.role === want.role)
      if (!row || !row.words.trim()) out.push(`accounts: the accounts page shows no row for ${name}`)
      else {
        const bad = NOT_SIGNED_IN_WORDS.exec(`${row.signIn}\n${row.words}`)
        if (bad) out.push(`accounts: the accounts page says "${bad[0].trim()}" for ${name}`)
        else if (!SIGNED_IN_WORDS.test(row.signIn)) out.push(`accounts: the accounts page does not say that ${name} is signed in (it says "${row.signIn.slice(0, 80)}")`)
      }
    }
  }
  return out
}

/* ---------- the sessions ---------- */

/** One start the stand-in recorded: the folder it was started in, and the account folder it was given (never anything else of its environment). */
export interface Start { at: number; kind: string; cwd: string; account: string; fromHome: string; fromUserProfile: string; args: string[] }

export interface StartRead {
  role: 'first' | 'second'
  /** The account the dialog had chosen when it opened; '' where no dialog came. */
  chosen: string
  /** The session starts recorded in this config's folder since the step began. */
  starts: Start[]
  /** What the window says where nothing started. */
  said: string
}

/** The sentence a version shows where it will not start a session on another account than the computer's own, on a Mac. */
export const MAC_REFUSAL_WORDS = /only your normal Claude sign-in can be used/i

/**
 * On a Mac, the versions after 2.1.2 start a session on the first account only
 * and say so for any other (src/main/account-profiles.ts,
 * MAC_NON_PRIMARY_REFUSAL). 2.1.2 and 2.1.0 have no such rule for a session.
 */
export function refusesOnMac(os: Os, which: Which, role: 'first' | 'second'): boolean {
  return os === 'darwin' && which === 'new' && role === 'second'
}

export function startFaults(os: Os, which: Which, expected: readonly ExpectedAccount[], reads: readonly StartRead[]): string[] {
  const out: string[] = []
  for (const want of expected) {
    const name = `the config on the ${want.role} account`
    const read = reads.find((r) => r.role === want.role)
    if (!read) { out.push(`start: ${name} was not started (not proven)`); continue }
    if (read.chosen && read.chosen !== want.id) out.push(`start: the dialog for ${name} had ${read.chosen === '' ? 'no account' : 'another account'} chosen`)
    if (refusesOnMac(os, which, want.role)) {
      if (read.starts.length) out.push(`start: ${name} started ${read.starts.length} session(s), where this version starts none on a Mac`)
      if (!MAC_REFUSAL_WORDS.test(read.said)) out.push(`start: ${name} did not start, and the window does not say why`)
      continue
    }
    if (read.starts.length !== 1) { out.push(`start: ${name} recorded ${read.starts.length} starts, where one is right${read.said ? ` (the window says: ${read.said.slice(0, 200)})` : ''}`); continue }
    if (read.starts[0].account !== want.id) out.push(`start: ${name} was given ${expected.some((e) => e.id === read.starts[0].account) ? 'the other account\'s folder' : `no folder of its account (${read.starts[0].account})`}`)
  }
  return out
}

/* ---------- the user's files ---------- */

/** 'whole' is a file with no part the user names: every top-level name it holds is compared. */
export type FileKind = 'credentials' | 'transcript' | 'configs' | 'commands' | 'profiles' | 'claude-json' | 'whole'

export interface FileRead {
  /** A neutral name of the file, the same at every step. */
  name: string
  kind: FileKind
  /** Null where the file is not there. */
  sha256: string | null
  /** The parts the user made, by name; each value hashed. Null where the file did not parse. */
  parts: Record<string, string> | null
  /** Every other part, by name, each value hashed. */
  rest: Record<string, string> | null
}

const stable = (v: unknown): string => JSON.stringify(v, (_k, val: unknown) => (val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1))) : val)) ?? 'undefined'

/** The parts of each kind of file that the user made, by name. */
export const USER_FIELDS: Record<Exclude<FileKind, 'transcript' | 'whole'>, readonly string[]> = {
  configs: ['label', 'workingDirectory', 'color', 'sessionType', 'profileId', 'shellOnly', 'sshConfig.host', 'sshConfig.port', 'sshConfig.username', 'sshConfig.remotePath'],
  commands: ['label', 'prompt', 'scope', 'kind', 'configId'],
  profiles: ['name', 'accountEmail', 'isPrimary'],
  credentials: ['claudeAiOauth.accessToken', 'claudeAiOauth.refreshToken', 'claudeAiOauth.expiresAt'],
  'claude-json': ['oauthAccount.emailAddress', 'oauthAccount.accountUuid', 'oauthAccount.organizationUuid'],
}

const at = (o: unknown, dotted: string): unknown => dotted.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o)

/** One file read as hashes only: nothing of its contents is kept. */
export function readOf(name: string, kind: FileKind, bytes: Buffer | null): FileRead {
  if (bytes === null) return { name, kind, sha256: null, parts: null, rest: null }
  const base = { name, kind, sha256: sha(bytes) }
  if (kind === 'transcript') return { ...base, parts: {}, rest: {} }
  if (kind === 'whole') {
    let held: unknown
    try { held = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')) } catch { return { ...base, parts: {}, rest: { '(all of it)': base.sha256 } } }
    const rest = held && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(Object.entries(held as Record<string, unknown>).map(([k, v]) => [k, sha(stable(v))]))
      : { '(all of it)': sha(stable(held)) }
    return { ...base, parts: {}, rest }
  }
  let json: unknown
  try { json = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')) } catch { return { ...base, parts: null, rest: null } }
  const parts: Record<string, string> = {}
  const rest: Record<string, string> = {}
  const fields = USER_FIELDS[kind]
  const items: Array<[string, unknown]> = kind === 'configs' || kind === 'commands'
    ? (Array.isArray(json) ? json : []).map((x) => [`${(x as { id?: string }).id}`, x] as [string, unknown])
    : kind === 'profiles'
      ? ((json as { profiles?: unknown[] })?.profiles ?? []).map((x) => [`${(x as { id?: string }).id}`, x] as [string, unknown])
      : [['', json]]
  for (const [id, item] of items) {
    const prefix = id ? `${id}: ` : ''
    for (const f of fields) if (at(item, f) !== undefined) parts[`${prefix}${f}`] = sha(stable(at(item, f)))
    const own = new Set(fields.map((f) => f.split('.')[0]))
    for (const [k, v] of Object.entries((item ?? {}) as Record<string, unknown>)) {
      if (!own.has(k)) rest[`${prefix}${k}`] = sha(stable(v))
      else if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) if (!fields.includes(`${k}.${k2}`)) rest[`${prefix}${k}.${k2}`] = sha(stable(v2))
      }
    }
  }
  if (kind === 'profiles') for (const [k, v] of Object.entries((json ?? {}) as Record<string, unknown>)) if (k !== 'profiles') rest[k] = sha(stable(v))
  return { ...base, parts, rest }
}

/** The names that differ between two sets of parts: added, gone or changed. */
export function differing(a: Record<string, string>, b: Record<string, string>): { added: string[]; gone: string[]; changed: string[] } {
  return {
    added: Object.keys(b).filter((k) => !(k in a)),
    gone: Object.keys(a).filter((k) => !(k in b)),
    changed: Object.keys(a).filter((k) => k in b && a[k] !== b[k]),
  }
}

/**
 * A change that is right, named from the source: which code writes it and what.
 * `part` matches a part's name without its item's id.
 */
export interface Explained { kind: FileKind; how: 'added' | 'changed' | 'gone'; part: RegExp; why: string }

export interface FileVerdict { name: string; state: 'equal' | 'changed' | 'fault'; named: string[]; faults: string[] }

const bare = (part: string): string => part.replace(/^.*: /, '')

/** What the check itself knows: the ids of what it made after the start, and who takes a file away where the source says so. */
export interface Known { made?: readonly string[]; removedBy?: ReadonlyArray<{ name: RegExp; by: string }> }

export function judgeFile(before: FileRead, now: FileRead | undefined, explained: readonly Explained[], known: Known = {}): FileVerdict {
  const fault = (line: string): FileVerdict => ({ name: before.name, state: 'fault', named: [], faults: [`files: ${before.name} ${line}`] })
  if (before.sha256 === null) return fault('was not there before the first change (not proven)')
  if (!now) return fault('was not read (not proven)')
  // A file that is gone stays a fault where the source says who took it away; the line says so.
  if (now.sha256 === null) {
    const by = known.removedBy?.find((r) => r.name.test(before.name))?.by
    return fault(by ? `is gone (${by})` : 'is gone')
  }
  if (now.sha256 === before.sha256) return { name: before.name, state: 'equal', named: [], faults: [] }
  if (before.kind === 'transcript') return fault('has other bytes than before')
  if (!before.parts || !before.rest) return fault('could not be read as it was before the first change (not proven)')
  if (!now.parts || !now.rest) return fault('does not read as JSON any more')
  const named: string[] = []
  const faults: string[] = []
  const sets: Array<[Record<string, string>, Record<string, string>, boolean]> = [[before.parts, now.parts, true], [before.rest, now.rest, false]]
  for (const [a, b, users] of sets) {
    const d = differing(a, b)
    for (const how of ['added', 'changed', 'gone'] as const) {
      for (const part of d[how]) {
        // A config or a button the check made after the start is not there to compare with: madeFaults follows it.
        if (how === 'added' && (before.kind === 'configs' || before.kind === 'commands') && known.made?.some((id) => part.startsWith(`${id}: `))) {
          named.push(`${part} added: made in the new version by this check`)
          continue
        }
        const found = explained.find((e) => e.kind === before.kind && e.how === how && e.part.test(bare(part)))
        if (found) named.push(`${part} ${how}: ${found.why}`)
        else faults.push(`files: ${before.name}: ${users ? 'what the user made' : 'a part'} "${part}" ${how}${users ? '' : ', by nothing this check can name'}`)
      }
    }
  }
  // Other bytes with every part equal: the file was written again with the same values (spacing or key order).
  if (!named.length && !faults.length) named.push('written again with the same values')
  return { name: before.name, state: faults.length ? 'fault' : 'changed', named, faults }
}

export function judgeFiles(before: readonly FileRead[], now: readonly FileRead[] | null, explained: readonly Explained[], known: Known = {}): FileVerdict[] {
  if (!now) return before.map((b) => ({ name: b.name, state: 'fault' as const, named: [], faults: [`files: ${b.name} was not read (not proven)`] }))
  return before.map((b) => judgeFile(b, now.find((n) => n.name === b.name), explained, known))
}

/* ---------- the app's log ---------- */

/** An error line that is right to see, and where: on which system, on which of the chain's versions. */
export interface AllowedLine { line: RegExp; why: string; os?: Os; which?: Which }

export const unexpectedErrors = (errors: readonly string[], allowed: readonly AllowedLine[], os: Os, which: Which): string[] =>
  errors.filter((l) => !allowed.some((a) => (!a.os || a.os === os) && (!a.which || a.which === which) && a.line.test(l)))

/* ---------- what was made in the new version ---------- */

export interface Made { configId: string; configLabel: string; commandId: string; commandLabel: string; parts: Record<string, string> }

/** `shown` is what the window showed; 'not asked' at a step on an older version, which need not show them: only the files are judged there. */
export function madeFaults(made: Made | null, configs: FileRead | undefined, commands: FileRead | undefined, shown: { config: boolean; command: boolean } | 'not asked' | null): string[] {
  if (!made) return ['made: nothing was made in the new version, so nothing could be looked for (not proven)']
  const out: string[] = []
  const now = { ...(configs?.parts ?? {}), ...(commands?.parts ?? {}) }
  for (const [part, value] of Object.entries(made.parts)) {
    if (!(part in now)) out.push(`made: "${part}" of what was made in the new version is gone from the file`)
    else if (now[part] !== value) out.push(`made: "${part}" of what was made in the new version has another value`)
  }
  if (!shown) out.push('made: whether the app shows them was not read (not proven)')
  else if (shown !== 'not asked') {
    if (!shown.config) out.push(`made: the saved list does not show the config made in the new version (${made.configLabel})`)
    if (!shown.command) out.push(`made: the command bar does not show the button made in the new version (${made.commandLabel})`)
  }
  return out
}

/* ---------- no token leaves ---------- */

/** Which of the invented tokens a text holds. */
export const tokensIn = (text: string, tokens: readonly string[]): number => tokens.filter((t) => text.includes(t)).length

/* ---------- the run's table ---------- */

export interface Row { step: string; version: string; place: string; signedIn: string; started: string; equal: string; changed: string; faults: number }

export function summaryTable(rows: readonly Row[]): string {
  const cell = (s: string) => s.replace(/\|/g, '/').replace(/\n/g, ' ')
  return [
    '| Step | Version | Place | Accounts signed in | Accounts started | Files equal | Files changed by design | Faults |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${[r.step, r.version, r.place, r.signedIn, r.started, r.equal, r.changed, String(r.faults)].map(cell).join(' | ')} |`),
  ].join('\n')
}
