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

export type Role = 'first' | 'second'
/** A fault and the account it is about; null where it is about both. Lines quote what a window says, so whose a fault is is never read from its words. */
export interface Fault { role: Role | null; line: string }
const about = (faults: readonly Fault[], role: Role): boolean => faults.some((f) => f.role === null || f.role === role)
export const linesOf = (faults: readonly Fault[]): string[] => faults.map((f) => f.line)
export const isPrerelease = (version: string): boolean => /^\d+\.\d+\.\d+-(beta|rc)\.\d+$/.test(version)

/** The invented sign-in tokens, in no format any service issues. scripts/ci/way-back.cjs knows their shape. */
export const TOKENS = {
  first: { access: 'made-up-access-token-one-000000000000', refresh: 'made-up-refresh-token-one-000000000000' },
  second: { access: 'made-up-access-token-two-000000000000', refresh: 'made-up-refresh-token-two-000000000000' },
} as const

/** The names the check gives the files of a sign-in, the same in the readings and in what judges them. */
export const FILE_NAMES = {
  computerSignIn: 'the computer\'s Claude sign-in',
  signIn: (role: Role) => `the ${role} account's sign-in`,
  settingsCopy: (role: Role) => `the ${role} account's kept settings file`,
  keptSignIn: (role: Role) => `the ${role} account's kept sign-in`,
  firstRunSignIn: 'the first run\'s kept sign-in',
} as const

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
  /** The installer's and each uninstaller's, as Windows reads them; `signer` is the signing certificate's thumbprint. */
  signatures: Array<{ name: string; status: string; signer: string }>
  /** Whether the installer was run by an administrator of the computer. */
  administrator: boolean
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
  for (const s of signatures) {
    if (s.status !== 'Valid') out.push(`install: the signature of ${s.name} reads ${s.status || 'nothing'}, not Valid`)
    else if (!/^[0-9A-Fa-f]{40}$/.test(s.signer ?? '')) out.push(`install: who signed ${s.name} was not read (not proven)`)
  }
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
export interface ExpectedAccount { role: Role; id: string; email: string }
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

export function accountFaults(expected: readonly ExpectedAccount[], profiles: readonly Profile[] | null, auth: readonly AuthInfo[] | null, rows: readonly AccountRowRead[] | null): Fault[] {
  const both: string[] = []
  if (!profiles) both.push('accounts: the app\'s list of accounts was not read (not proven)')
  if (!auth) both.push('accounts: the app\'s reading of the sign-ins was not read (not proven)')
  if (!rows) both.push('accounts: the accounts page was not read (not proven)')
  if (profiles && profiles.length !== expected.length) both.push(`accounts: ${profiles.length} accounts are listed, where ${expected.length} were made`)
  const ofOne = (want: ExpectedAccount): string[] => {
    const out: string[] = []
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
    return out
  }
  return [...both.map((line) => ({ role: null, line })), ...expected.flatMap((want) => ofOne(want).map((line) => ({ role: want.role, line })))]
}

/** The table's words for the accounts read as signed in. On a Mac the second account is only a check that its files are read. */
export function signedInCell(os: Os, expected: readonly ExpectedAccount[], faults: readonly Fault[]): string {
  return expected.filter((e) => !about(faults, e.role))
    .map((e) => (os === 'darwin' && e.role === 'second' ? 'second (its files only)' : e.role)).join(', ') || 'none'
}

/* ---------- the sessions ---------- */

/** What the stand-in says of a home folder that is not an account's: the computer's own. */
export const OWN_HOME = 'the computer\'s own home'

/**
 * One start the stand-in recorded. Of its environment it keeps which folder HOME
 * and USERPROFILE name (an account's id, OWN_HOME, 'another folder' or 'none')
 * and whether CLAUDE_CONFIG_DIR or a sign-in variable was set, never a value.
 */
export interface Start { at: number; kind: string; cwd: string; fromHome: string; fromUserProfile: string; configDirSet: 'yes' | 'no'; signInVarSet: 'yes' | 'no'; args: string[] }

/** The variable a program finds its home folder through: USERPROFILE on Windows, HOME elsewhere. */
export const homeVariable = (os: Os): 'USERPROFILE' | 'HOME' => (os === 'win32' ? 'USERPROFILE' : 'HOME')
export const givenHome = (os: Os, start: Start): string => (os === 'win32' ? start.fromUserProfile : start.fromHome)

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

/**
 * Each config records one start, in a session whose home is the account's own
 * folder. On a Mac a program's home stays the computer's own for every version
 * (HOME is not changed there), so the computer's sign-in is the one in use; the
 * account's folder is then only what the app named for it (USERPROFILE).
 */
export function startFaults(os: Os, which: Which, expected: readonly ExpectedAccount[], reads: readonly StartRead[]): Fault[] {
  const ofOne = (want: ExpectedAccount): string[] => {
    const out: string[] = []
    const name = `the config on the ${want.role} account`
    const read = reads.find((r) => r.role === want.role)
    if (!read) { out.push(`start: ${name} was not started (not proven)`); return out }
    if (read.chosen && read.chosen !== want.id) out.push(`start: the dialog for ${name} had another account chosen`)
    if (refusesOnMac(os, which, want.role)) {
      if (read.starts.length) out.push(`start: ${name} started ${read.starts.length} session(s), where this version starts none on a Mac`)
      if (!MAC_REFUSAL_WORDS.test(read.said)) out.push(`start: ${name} did not start, and the window does not say why`)
      return out
    }
    if (read.starts.length !== 1) { out.push(`start: ${name} recorded ${read.starts.length} starts, where one is right${read.said ? ` (the window says: ${read.said.slice(0, 200)})` : ''}`); return out }
    const start = read.starts[0]
    const given = givenHome(os, start)
    const whose = (value: string) => (expected.some((e) => e.id === value) ? 'another account\'s folder' : value)
    if (os === 'darwin') {
      if (given !== OWN_HOME) out.push(`start: ${name} was given ${whose(given)} in HOME, where on a Mac it is ${OWN_HOME}`)
      if (start.fromUserProfile !== want.id) out.push(`start: ${name} was not given its account's folder in USERPROFILE (${whose(start.fromUserProfile)})`)
    } else if (given !== want.id) {
      out.push(`start: ${name} was not given its account's folder in ${homeVariable(os)} (${whose(given)})`)
    }
    if (start.configDirSet !== 'no') out.push(`start: ${name} ${start.configDirSet === 'yes' ? 'had CLAUDE_CONFIG_DIR set' : 'did not record whether CLAUDE_CONFIG_DIR was set (not proven)'}`)
    if (start.signInVarSet !== 'no') out.push(`start: ${name} ${start.signInVarSet === 'yes' ? 'had a sign-in variable set' : 'did not record whether a sign-in variable was set (not proven)'}`)
    return out
  }
  return expected.flatMap((want) => ofOne(want).map((line) => ({ role: want.role, line })))
}

/** The table's words for who each started session runs as. On a Mac that is the computer's sign-in, for either config. */
export function startedCell(os: Os, which: Which, expected: readonly ExpectedAccount[], reads: readonly StartRead[]): string {
  return expected.map((want) => {
    const read = reads.find((r) => r.role === want.role)
    if (!read) return `${want.role}: not read`
    if (!read.starts.length) return `${want.role}: none${refusesOnMac(os, which, want.role) ? ' (the Mac rule)' : ''}`
    const given = givenHome(os, read.starts[0])
    if (os === 'darwin' && given === OWN_HOME) return want.role === 'first' ? 'first (the computer\'s sign-in)' : 'second config: the computer\'s sign-in'
    return os !== 'darwin' && given === want.id ? want.role : `${want.role} (another folder)`
  }).join(', ') || 'none'
}

/* ---------- code reviews, on 2.1.2 ---------- */

export const NO_REVIEWER_WORDS = /No account can run code reviews/

export interface ReviewerVerdict { cell: string; faults: string[]; named: string | null }

/**
 * The line of the accounts page that says which account code reviews use, read
 * at every step on 2.1.2. Back on 2.1.2 after the new version no account can
 * run them there: that is a named result at step 2, and a fault anywhere else.
 */
export function reviewerVerdict(step: Step, line: string | null, firstEmail: string): ReviewerVerdict {
  const verdict = (cell: string, faults: string[] = [], named: string | null = null) => ({ cell, faults, named })
  if (step.which !== 'old') return verdict('-')
  if (!line) return verdict('not read', ['reviewer: the line that says which account code reviews use was not read (not proven)'])
  if (NO_REVIEWER_WORDS.test(line)) {
    if (step.n === 2) return verdict('none can run (a named result)', [], `back on 2.1.2 no account can run code reviews; its accounts page says "${line}"`)
    return verdict('none can run', [`reviewer: the accounts page says "${line}"`])
  }
  if (!line.startsWith('Code reviews use:') || !line.includes(firstEmail)) return verdict('another', [`reviewer: code reviews do not use the first account (the accounts page says "${line}")`])
  return verdict('first account')
}

/** On a Mac the older versions say they have one Claude account: what makes the second account there a check of its files only. */
export const MAC_ONE_ACCOUNT_WORDS = /Multiple accounts are not available on macOS/

export function macOneAccountFaults(os: Os, which: Which, said: string | null): string[] {
  if (os !== 'darwin' || which === 'new') return []
  return said && MAC_ONE_ACCOUNT_WORDS.test(said) ? [] : ['mac: this version does not say that multiple accounts are not available (not proven)']
}

/* ---------- the user's files ---------- */

/** 'whole' is a file with no part the user names: every top-level name it holds is compared. */
export type FileKind = 'credentials' | 'transcript' | 'configs' | 'commands' | 'profiles' | 'claude-json' | 'settings' | 'whole'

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
  settings: ['localMachineName', 'theme', 'updateChannel', 'updateChannelChosen', 'loggingConsentSeen', 'loggingConsentVersion', 'terminal.gpuRendering'],
}

const isGroup = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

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
  if (kind === 'settings') {
    // By top-level name, and one level into a group of settings, so that one setting of a group is not hidden by another.
    if (!isGroup(json)) return { ...base, parts: null, rest: null }
    for (const [k, v] of Object.entries(json)) {
      const leaves: Array<[string, unknown]> = isGroup(v) && Object.keys(v).length ? Object.entries(v).map(([k2, v2]) => [`${k}.${k2}`, v2]) : [[k, v]]
      for (const [name_, value] of leaves) (fields.includes(name_) ? parts : rest)[name_] = sha(stable(value))
    }
    return { ...base, parts, rest }
  }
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
 * `part` matches a part's name without its item's id. The rest narrow it: `to`
 * is the one value the part may then have, `prerelease` holds only where the new
 * version is a beta or rc build, `buttonsShown` only where the user's button and
 * the made one are both shown at the same step, `goingBack` only in the comparison
 * of a step back with the step before it.
 */
export interface Explained { kind: FileKind; how: 'added' | 'changed' | 'gone'; part: RegExp; why: string; to?: unknown; prerelease?: true; buttonsShown?: true; goingBack?: true }

/** `gone` marks a file that is no longer there, which only passRemovedCopies may pass. */
export interface FileVerdict { name: string; state: 'equal' | 'changed' | 'fault'; named: string[]; faults: string[]; gone?: true; removedByDesign?: true }

const bare = (part: string): string => part.replace(/^.*: /, '')

/** What the check itself knows of the run at this step. */
export interface Known {
  /** The ids of what it made after the start. */
  made?: readonly string[]
  newVersion?: string
  buttonsShown?: boolean
  /** This compares with the step before, not with the start: a file that returns is named. */
  previous?: boolean
  /** This step runs an older version than the step before. */
  goingBack?: boolean
  /** Which code writes a file again with the same values, by the file's name. */
  sameValues?: ReadonlyArray<{ name: RegExp; why: string }>
}

/** Why an entry that names this part does not hold here; null where it does. */
function notHeld(e: Explained, value: string | undefined, known: Known): string | null {
  if (e.prerelease && !isPrerelease(known.newVersion ?? '')) return 'right only where the new version is a beta or rc build'
  if (e.buttonsShown && !known.buttonsShown) return 'right only where the user\'s button and the made one are both shown at this step'
  if (e.goingBack && !(known.previous && known.goingBack)) return 'right only against the step before, where an older version runs again'
  if (e.to !== undefined && value !== sha(stable(e.to))) return `right only where it is ${JSON.stringify(e.to)}`
  return null
}

export function judgeFile(before: FileRead, now: FileRead | undefined, explained: readonly Explained[], known: Known = {}): FileVerdict {
  const verdict = (state: FileVerdict['state'], named: string[] = [], faults: string[] = []): FileVerdict => ({ name: before.name, state, named, faults })
  const fault = (line: string): FileVerdict => verdict('fault', [], [`files: ${before.name} ${line}`])
  if (!now) return fault('was not read (not proven)')
  if (before.sha256 === null) {
    if (!known.previous) return fault('was not there before the first change (not proven)')
    return now.sha256 === null ? verdict('equal') : verdict('changed', ['came back: gone at the step before, there again'])
  }
  if (now.sha256 === null) return { ...fault('is gone'), gone: true }
  if (now.sha256 === before.sha256) return verdict('equal')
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
        const entries = explained.filter((e) => e.kind === before.kind && e.how === how && e.part.test(bare(part)))
        const found = entries.find((e) => notHeld(e, b[part], known) === null)
        if (found) { named.push(`${part} ${how}: ${found.why}`); continue }
        const why = entries.length ? `, which is ${notHeld(entries[0], b[part], known)}` : users ? '' : ', by nothing this check can name'
        faults.push(`files: ${before.name}: ${users ? 'what the user made' : 'a part'} "${part}" ${how}${why}`)
      }
    }
  }
  // Other bytes with every part equal: written again with the same values (spacing or key order), by code that has to be named.
  if (!named.length && !faults.length) {
    const writer = known.sameValues?.find((w) => w.name.test(before.name))
    if (!writer) return fault('was written again with the same values, by nothing this check can name')
    named.push(`written again with the same values: ${writer.why}`)
  }
  return verdict(faults.length ? 'fault' : 'changed', named, faults)
}

export function judgeFiles(before: readonly FileRead[], now: readonly FileRead[] | null, explained: readonly Explained[], known: Known = {}): FileVerdict[] {
  if (!now) return before.map((b) => ({ name: b.name, state: 'fault' as const, named: [], faults: [`files: ${b.name} was not read (not proven)`] }))
  return before.map((b) => judgeFile(b, now.find((n) => n.name === b.name), explained, known))
}

/* ---------- the copies of a sign-in the new version takes away ---------- */

/** A copy an earlier version kept: whose it is, the live sign-in files of that account, and the code that takes it away. */
export interface KeptCopy { name: string; role: Role; live: readonly string[]; by: string }

/** What a step read of the accounts and of the sessions; null where that was not reached. */
export interface StepFacts { os: Os; accountFaults: readonly Fault[] | null; starts: readonly StartRead[] | null; startFaults: readonly Fault[] | null }

/** The new version's own line for what it took away: how many copies it says it removed. */
export function copiesTheAppTookAway(log: string): number {
  return [...log.matchAll(/\[profiles\] removed (\d+) stored sign-in cop/g)].reduce((n, m) => n + Number(m[1]), 0)
}

/**
 * Which copies the app has taken away by now. A copy that goes at a step is the
 * app's only where app.log of that step says the app removed copies; where more
 * go than it says, that is a fault of its own. A copy that is back is forgotten.
 */
export function takenByApp(copies: readonly KeptCopy[], taken: ReadonlySet<string>, previous: readonly FileRead[], now: readonly FileRead[], log: string): { taken: Set<string>; faults: string[] } {
  const there = (files: readonly FileRead[], name: string) => !!files.find((f) => f.name === name)?.sha256
  const went = copies.filter((c) => there(previous, c.name) && !there(now, c.name)).map((c) => c.name)
  const said = copiesTheAppTookAway(log)
  const next = new Set([...taken, ...(said > 0 ? went : [])].filter((name) => !there(now, name)))
  const faults = went.length > said ? [`files: ${went.length} kept cop${went.length === 1 ? 'y' : 'ies'} of a sign-in went at this step, and app.log says the app took away ${said}`] : []
  return { taken: next, faults }
}

/**
 * Why a kept copy that is gone does not pass as removed by design; none where it
 * does. The new version keeps no copy of its own of a sign-in (CHANGELOG
 * 2.1.3-beta.43, PRIVACY.md), so the copy may be gone only where the app says it
 * took it away and the account is right at this same step in all three things:
 * it reads as signed in, its session started from its own folder (on a Mac the
 * first account's runs on the computer's own sign-in, and none starts on a second
 * account's own folder) and its live sign-in file is there and equal.
 */
export function removedCopyReasons(copy: KeptCopy, facts: StepFacts, verdicts: readonly FileVerdict[], taken: boolean): string[] {
  const out: string[] = []
  if (!taken) out.push('no line of app.log says the app took it away')
  if (!facts.accountFaults) out.push('the accounts were not read')
  else if (about(facts.accountFaults, copy.role)) out.push('the account is not read as signed in')
  if (!(facts.os === 'darwin' && copy.role === 'second')) {
    if (!facts.startFaults || !facts.starts?.some((r) => r.role === copy.role)) out.push('no session start of the account was read')
    else if (about(facts.startFaults, copy.role)) out.push('its session did not start as it should')
  }
  for (const live of copy.live) {
    if (verdicts.find((v) => v.name === live)?.state !== 'equal') out.push(`${live} is not there and equal`)
  }
  return out
}

/** The verdicts with each kept copy that is gone judged by the rule above. No copy passes by its name. */
export function passRemovedCopies(verdicts: readonly FileVerdict[], copies: readonly KeptCopy[], facts: StepFacts, taken: ReadonlySet<string>): FileVerdict[] {
  return verdicts.map((v) => {
    const copy = v.gone ? copies.find((c) => c.name === v.name) : undefined
    if (!copy) return v
    const reasons = removedCopyReasons(copy, facts, verdicts, taken.has(v.name))
    if (reasons.length) return { ...v, faults: [`files: ${v.name} is gone, and it is not passed as removed by design: ${reasons.join('; ')}`] }
    const session = facts.os !== 'darwin' ? 'its session started from its own folder and ' : copy.role === 'first' ? 'its session started on the computer\'s own sign-in, which is this account\'s, and ' : ''
    const started = `${session}its live sign-in file is equal`
    return { name: v.name, state: 'changed' as const, removedByDesign: true as const, faults: [], named: [`removed, changed by design: the new version keeps no copy of a sign-in and takes away what an earlier version kept (${copy.by}); at this step the account is signed in, ${started}`] }
  })
}

/* ---------- the app's log ---------- */

/**
 * An error line that is right to see, and where: on which system, on which of
 * the chain's versions, at which step, and only where the same part of the log
 * also says `needs`.
 */
export interface AllowedLine { line: RegExp; why: string; os?: Os; which?: Which; step?: number; needs?: RegExp }

/** The error lines of one step that nothing allows. `said` is the part of app.log that step wrote. */
export const unexpectedErrors = (errors: readonly string[], allowed: readonly AllowedLine[], os: Os, step: Step, said: string): string[] =>
  errors.filter((l) => !allowed.some((a) => (!a.os || a.os === os) && (!a.which || a.which === step.which) && (a.step === undefined || a.step === step.n) && (!a.needs || a.needs.test(said)) && a.line.test(l)))

/* ---------- what was made in the new version ---------- */

export interface Made { configId: string; configLabel: string; commandId: string; commandLabel: string; parts: Record<string, string> }

/** What was made in the new version is still in its files, with the same values. */
export function madeFaults(made: Made | null, configs: FileRead | undefined, commands: FileRead | undefined): string[] {
  if (!made) return ['made: nothing was made in the new version, so nothing could be looked for (not proven)']
  const out: string[] = []
  const now = { ...(configs?.parts ?? {}), ...(commands?.parts ?? {}) }
  for (const [part, value] of Object.entries(made.parts)) {
    if (!(part in now)) out.push(`made: "${part}" of what was made in the new version is gone from the file`)
    else if (now[part] !== value) out.push(`made: "${part}" of what was made in the new version has another value`)
  }
  return out
}

/** What the window shows: the config and the button made in the new version, and the button the user had from the start. */
export interface Shown { config: boolean; command: boolean; seededCommand: boolean }

/** Judged at every step from the one that makes them, on the older versions too. */
export function shownFaults(shown: Shown | null, labels: { config: string; command: string; seeded: string }): string[] {
  if (!shown) return ['shown: whether the app shows the configs and buttons was not read (not proven)']
  const out: string[] = []
  if (!shown.config) out.push(`shown: the saved list does not show the config made in the new version (${labels.config})`)
  if (!shown.command) out.push(`shown: the command bar does not show the button made in the new version (${labels.command})`)
  if (!shown.seededCommand) out.push(`shown: the command bar does not show the user's own button (${labels.seeded})`)
  return out
}

/* ---------- no token leaves ---------- */

/** Which of the invented tokens a text holds. */
export const tokensIn = (text: string, tokens: readonly string[]): number => tokens.filter((t) => text.includes(t)).length

/* ---------- the run's table ---------- */

export interface Row { step: string; version: string; place: string; signedIn: string; started: string; reviews: string; equal: string; changed: string; faults: number }

export function summaryTable(rows: readonly Row[]): string {
  const cell = (s: string) => s.replace(/\|/g, '/').replace(/\n/g, ' ')
  return [
    '| Step | Version | Place | Accounts signed in | Accounts started | Code reviews (2.1.2) | Files equal | Files changed by design | Faults |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${[r.step, r.version, r.place, r.signedIn, r.started, r.reviews, r.equal, r.changed, String(r.faults)].map(cell).join(' | ')} |`),
  ].join('\n')
}
