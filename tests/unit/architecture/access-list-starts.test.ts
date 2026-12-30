// The places that can still start icacls on the main thread may fall and never rise.
//
// Why (FRZ40, 2.1.3-beta.40): hardenCredentialDir proves a folder owner-only
// by starting icacls and WAITING for it (execFileSync). On 15 Dec 2026 one such
// start, made from the identity poll's 5 s timer while the drive did not answer,
// held the main thread 22.9 s; a start is 12-25 ms on an ordinary day and as
// long as the stall when the drive does not answer. A timer's work, or a write
// made while the window is up, must not wait for it: the proof is asked off the
// thread first (hardenCredentialDirOffThread, proveAccountIdentityFolder) or
// beside the write (hardenCredentialDirForWrite). What is left on the main
// thread is work the user is waiting for anyway (an account added or captured,
// a manual backup, the help folder) or the app's own start, before any window.
//
// WHAT IS COUNTED, per file under src/main: the code that names the function
// hardenCredentialDir, as a call or as a value (comments, import lines and its
// own declaration are left out). The off-thread and write-side variants have
// names of their own and are not counted. hardenDirAclWindows, which
// hardenCredentialDir calls on Windows and which starts the same runs, is
// counted the same way, so a new caller of it cannot go round the list; so is
// hardenCredentialDirProven, which starts the same runs and may read once more.
//
// WHAT FAILS: a file that is not in the list, or whose count is over its number
// (a new place that can start icacls on the main thread: use one of the off-thread
// ways above, or, when the work really must wait, add the file here with the
// reason). A file whose count is UNDER its number fails too, asking for the number
// to be lowered, so the room a removed call leaves cannot let a new one in unseen.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')

/** The code that may still start icacls on the main thread, by file, with its count and why. */
const FROZEN: Readonly<Record<string, { count: number; reason: string }>> = {
  'src/main/account-profiles.ts': {
    count: 8,
    reason: 'An account the user adds or captures (writeCanonicalIdentity: captureGlobalLogin, captureDetectedAccount, and the exit backup of a session, which is a session\'s end), a sign-in salvaged at the app\'s start, a profile\'s folders before the start work is armed (hardenProfileFolder), the POSIX branches of hardenCredentialDirOffThread and hardenCredentialDirProven (a chmod, which starts nothing), and the last case of hardenCredentialDirForWrite: a folder never proven in this run, or another one at the path, hardened before the write as it always was (CONFIG\'s first write, at the start, before any window).',
  },
  'src/main/ask-conductor/ask-mod.ts': {
    count: 1,
    reason: 'Ask Conductor\'s mod folder, when the user opens Ask before the start work is armed; armed, it is made owner-only off the thread and the start goes without the mod.',
  },
  'src/main/claude-backup.ts': {
    count: 4,
    reason: 'The one-time snapshot of the user\'s own Claude folder, made at the first start before any window, and the manual backup the user presses.',
  },
  'src/main/config-manager.ts': {
    count: 2,
    reason: 'The daily snapshot of CONFIG (snapshotConfig), made once a day at the app\'s start, before any window and before anything writes to CONFIG. Every write after it goes through hardenCredentialDirForWrite.',
  },
  'src/main/help-workspace.ts': {
    count: 2,
    reason: 'The help folder, rebuilt at the start (before any window) and when the user opens Ask; a launch armed for off-thread work asks the memo and refuses the folder instead.',
  },
}

/** The one place that may name hardenDirAclWindows (the Windows half of hardenCredentialDir), and why. */
const FROZEN_DIRECT: Readonly<Record<string, { count: number; reason: string }>> = {
  'src/main/account-profiles.ts': {
    count: 1,
    reason: 'hardenCredentialDir\'s Windows branch, which is the only caller: every other place reaches the sequence through hardenCredentialDir (counted above) or through the off-thread and write-side variants.',
  },
}

/** The code that may name hardenCredentialDirProven (the form that answers by what a read shows), and why. */
const FROZEN_PROVEN: Readonly<Record<string, { count: number; reason: string }>> = {
  'src/main/canvas/canvas-plugin.ts': {
    count: 1,
    reason: 'The canvas plugin\'s rebuild before the start work is armed; armed, the rebuild runs off the thread (ensureCanvasPluginOffThread).',
  },
}

/** Every .ts file under src/main, as paths from the repository root with forward slashes. */
function mainFiles(): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile() && e.name.endsWith('.ts')) out.push(relative(ROOT, p).split(sep).join('/'))
    }
  }
  walk(join(ROOT, 'src', 'main'))
  return out.sort()
}

/** The lines of code in `text` that name `name` (not a longer name), counted by
 *  occurrence; comments, import lines and the function's own declaration are left out. */
function namesOf(text: string, name = 'hardenCredentialDir'): number {
  let n = 0
  const declaration = new RegExp(`^export function ${name}\\(`)
  const word = new RegExp(`\\b${name}\\b`, 'g')
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim()
    if (t === '' || t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')) continue
    if (/^(?:import|export)\s.*\bfrom\b/.test(t) || /^import\s/.test(t)) continue
    if (declaration.test(t)) continue
    const code = t.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, '')
    n += (code.match(word) ?? []).length
  }
  return n
}

function counts(name = 'hardenCredentialDir'): Map<string, number> {
  const found = new Map<string, number>()
  for (const rel of mainFiles()) {
    const n = namesOf(readFileSync(join(ROOT, rel), 'utf8'), name)
    if (n > 0) found.set(rel, n)
  }
  return found
}

describe('the places that can still start icacls on the main thread', () => {
  it('are the frozen list, each with its reason, and the list only shrinks', () => {
    const found = counts()
    const problems: string[] = []
    for (const [file, n] of found) {
      const frozen = FROZEN[file]
      if (!frozen) problems.push(`${file}: ${n} new place(s) name hardenCredentialDir, which starts icacls and waits for it on the main thread. Prove the folder off the thread (hardenCredentialDirOffThread, hardenCredentialDirForWrite for a write) instead, or add the file to the list with the reason.`)
      else if (n > frozen.count) problems.push(`${file}: ${n} places name hardenCredentialDir, the list holds ${frozen.count}. A new one starts icacls on the main thread; prove the folder off the thread instead.`)
      else if (n < frozen.count) problems.push(`${file}: ${n} places name hardenCredentialDir, the list holds ${frozen.count}: lower the number (the list only shrinks).`)
    }
    for (const file of Object.keys(FROZEN)) {
      if (!found.has(file)) problems.push(`${file}: it names hardenCredentialDir nowhere now; remove it from the list.`)
    }
    expect(problems).toEqual([])
  })

  it('hardenDirAclWindows, the Windows half it calls, is named by hardenCredentialDir alone', () => {
    const found = counts('hardenDirAclWindows')
    const problems: string[] = []
    for (const [file, n] of found) {
      const frozen = FROZEN_DIRECT[file]
      if (!frozen) problems.push(`${file}: ${n} place(s) name hardenDirAclWindows, which starts icacls and waits for it on the main thread. Go through hardenCredentialDirOffThread or hardenCredentialDirForWrite, or add the file with the reason.`)
      else if (n > frozen.count) problems.push(`${file}: ${n} places name hardenDirAclWindows, the list holds ${frozen.count}.`)
      else if (n < frozen.count) problems.push(`${file}: ${n} places name hardenDirAclWindows, the list holds ${frozen.count}: lower the number (the list only shrinks).`)
    }
    for (const file of Object.keys(FROZEN_DIRECT)) {
      if (!found.has(file)) problems.push(`${file}: it names hardenDirAclWindows nowhere now; remove it from the list.`)
    }
    expect(problems).toEqual([])
  })

  it('hardenCredentialDirProven, which starts the same runs, is named by the places listed alone', () => {
    const found = counts('hardenCredentialDirProven')
    const problems: string[] = []
    for (const [file, n] of found) {
      const frozen = FROZEN_PROVEN[file]
      if (!frozen) problems.push(`${file}: ${n} place(s) name hardenCredentialDirProven, which starts icacls and waits for it on the main thread. Go through hardenCredentialDirProvenOffThread, or add the file with the reason.`)
      else if (n > frozen.count) problems.push(`${file}: ${n} places name hardenCredentialDirProven, the list holds ${frozen.count}.`)
      else if (n < frozen.count) problems.push(`${file}: ${n} places name hardenCredentialDirProven, the list holds ${frozen.count}: lower the number (the list only shrinks).`)
    }
    for (const file of Object.keys(FROZEN_PROVEN)) {
      if (!found.has(file)) problems.push(`${file}: it names hardenCredentialDirProven nowhere now; remove it from the list.`)
    }
    expect(problems).toEqual([])
  })

  it('every entry says why, in a sentence', () => {
    for (const [file, { reason }] of [...Object.entries(FROZEN), ...Object.entries(FROZEN_DIRECT), ...Object.entries(FROZEN_PROVEN)]) {
      expect(reason.length, file).toBeGreaterThan(60)
    }
  })

  it('the identity poll and the config write do not start it: they ask for the proof off the thread, or beside the write', () => {
    const identity = readFileSync(join(ROOT, 'src/main/claude-account-identity.ts'), 'utf8')
    expect(namesOf(identity), 'the rotation follower proves the identity folder through proveAccountIdentityFolder').toBe(0)
    expect(identity).toContain('proveAccountIdentityFolder(')

    const config = readFileSync(join(ROOT, 'src/main/config-manager.ts'), 'utf8').replace(/\r\n/g, '\n')
    const from = config.indexOf('export function ensureConfigDir(')
    const to = config.indexOf('\n}\n', from)
    expect(from).toBeGreaterThan(0)
    const body = config.slice(from, to)
    expect(namesOf(body), 'ensureConfigDir runs before every config write').toBe(0)
    expect(body).toContain('hardenCredentialDirForWrite(dir)')
  })
})
