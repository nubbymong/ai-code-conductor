/**
 * 2.1.3-beta.30 (plan step L2.1; plan section 3.2): no rule in
 * src/main/remote-helper keeps the remote sessions preview to the app on
 * Windows. Until beta.29 two did: the route sent every tab of an app on
 * macOS or Linux the usual SSH path (route.ts), and a helper-only tab there
 * started nothing with the platform reason (index.ts). Both are gone.
 *
 * Every line of the folder's source that asks which system the app runs on
 * is listed here, each with why it stays. A new one turns this red until it
 * is listed (or removed); a listed one that is gone does too, so the list
 * never names a rule that is not there.
 *
 * Red before the change: it found route.ts's `if (i.platform !== 'win32')`
 * and index.ts's `process.platform === 'win32'`.
 *
 * For the lanes that add code to this folder (L5, L6 and later): the guard is
 * about the app's own system, but it reads a literal, so a line that is about
 * the HOST's system turns it red as well. Name a host's system by L1's flavour
 * (host-flavour.ts: 'posix' or 'windows', hostFlavour(machine)), never by
 * 'win32'. A line that truly asks which system the app runs on, and keeps no
 * feature to one system, is listed below with its reason.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const FOLDER = join(ROOT, 'src', 'main', 'remote-helper')

/** A line that asks which system the app runs on. */
const APP_SYSTEM_RULE = [
  /\bprocess\.platform\b/,
  /\bos\.(platform|type)\(\)/,
  /\bplatform\s*[!=]==?\s*['"](win32|darwin|linux)['"]/,
  /['"](win32|darwin|linux)['"]\s*[!=]==?\s*\S*platform\b/,
  /['"]win32['"]/,
]

/** The lines that stay, each with why: none keeps a feature to one system. */
const KEPT: Record<string, string> = {
  "ssh-user-file.ts: if (process.platform !== 'win32') return '/etc/ssh/ssh_config'": "the place of the system's ssh configuration differs by system, and no system loses a feature",
  // The askpass server's endpoint by system: a named pipe on Windows, a
  // socket in a private folder on macOS and Linux (plan section 3.2). Both
  // serve the same askpass; neither system goes without one.
  "askpass.ts: if (this.d.platform === 'win32') {": 'the askpass endpoint kind, one per system',
  // Probe P2 is a limit of the Windows ssh client alone: it cannot start the
  // askpass program from a folder whose name has a letter outside ASCII. The
  // rule is applied on Windows only (fix round 1: until then it was applied
  // on every system, and L2.2 made that reachable on macOS and Linux). It
  // narrows a limit to the system that has it; no system loses a feature.
  "askpass.ts: return this.d.needsAsciiProgram ?? this.d.platform === 'win32'": 'the plain-ASCII program rule is a limit of the Windows ssh client (probe P2)',
  // 2.1.3-beta.39 (LEG39 PR 5): an ssh older than 8.4 runs its askpass only with no
  // terminal attached and DISPLAY set, which the app gives it by starting it in a
  // session of its own (setsid, held on OpenSSH 8.2 by the askpass-older-ssh CI job).
  // A Windows ssh older than 8.4 was not probed (its nearest start is DETACHED_PROCESS, whose
  // hazard with piped output main-spawn-console-audit.test.ts names), so its tab says Update
  // ssh. The rule is off where it is not held; macOS and Linux gain a sign-in and no system
  // loses one.
  "askpass.ts: return this.d.olderRule ?? this.d.platform !== 'win32'": 'the older askpass rule is held on OpenSSH 8.2 on Linux and not probed on a Windows ssh (a start in a session of its own is a different thing there)',
}

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...sources(full))
    else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(name)) out.push(full)
  }
  return out
}

/** Each code line (comments left out) of the folder that asks for the app's system. */
function found(): string[] {
  const hits: string[] = []
  for (const file of sources(FOLDER)) {
    const rel = relative(FOLDER, file).replace(/\\/g, '/')
    for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = raw.trim()
      if (line === '' || line.startsWith('//') || line.startsWith('*') || line.startsWith('/*')) continue
      if (APP_SYSTEM_RULE.some((re) => re.test(line))) hits.push(`${rel}: ${line}`)
    }
  }
  return hits.sort()
}

describe('src/main/remote-helper keeps no rule to the app on Windows', () => {
  it('the folder has source files to read', () => {
    expect(sources(FOLDER).length).toBeGreaterThan(5)
  })

  it('every line that asks which system the app runs on is one listed here, with why it stays', () => {
    expect(
      found(),
      'A line in src/main/remote-helper asks which system the app runs on. If it keeps a feature to one system, remove it. If it is about the system of the host (the machine), use the flavour of L1 (host-flavour.ts), not a platform literal. Otherwise list it in KEPT with why it stays.',
    ).toEqual(Object.keys(KEPT).sort())
  })

  it('catches the rules this beta removed, written as they were (verify the verifier)', () => {
    const gone = [
      "if (i.platform !== 'win32') return today('platform')",
      "return process.platform === 'win32'",
    ]
    for (const line of gone) expect(APP_SYSTEM_RULE.some((re) => re.test(line)), line).toBe(true)
  })
})

// 2.1.3-beta.39 (lane LEG39, PR 5, fix round): what is and is not known of a Windows ssh older than 8.4 is said as it is. The older askpass rule
// is held on OpenSSH 8.2 on Linux (the askpass-older-ssh CI job); on Windows it was not probed, and probe P2 (ADR-030) did not measure it: P2 ran a
// 9.5 ssh with a hidden console, no DISPLAY and no SSH_ASKPASS_REQUIRE, which waited on that console. Round 2: the fallback (Update ssh, with Check)
// is accepted for beta.39 as an unprobed one, so no file may say the rule cannot run there, as if it had been tried and had failed.
describe('what is said of a Windows ssh older than 8.4', () => {
  /** A file's text on one line, its comment marks left out, so a sentence that wraps is still one. */
  const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\s+/g, ' ').replace(/ (\*|\/\/) /g, ' ')
  // Written in parts, so this file does not hold the sentences it looks for.
  const CREDITS = [
    new RegExp(['hidden console \\((probe )?', 'P2\\)'].join('')),
    new RegExp(['has no way ', 'into'].join('')),
    // Round 2: the same credit in other words, and the claim itself.
    new RegExp(['hidden console, (\\(?probe )?', 'P2'].join(''), 'i'),
    new RegExp(['waits? on its (hidden )?', 'console'].join(''), 'i'),
    new RegExp(['rule ', 'cannot run'].join(''), 'i'),
    // Round 3 (the recheck's NIT 1): two comments said it in other words.
    new RegExp(['too old for the ', 'older'].join(''), 'i'),
    new RegExp(['rule does ', 'not run'].join(''), 'i'),
  ]
  /** Every file that speaks of the older rule on Windows: the broker, the protocol, the tests of the route, the shape map and the update's table, and this lane's log. */
  const SAYS = [
    'src/main/remote-helper/askpass.ts',
    'src/main/remote-helper/ssh-exec.ts',
    'src/shared/remote-machines.ts',
    'docs/remote/helper-protocol.md',
    'tests/unit/remote-helper/askpass.test.ts',
    'tests/unit/remote-helper/route-password.test.ts',
    'tests/unit/remote-helper/saved-shape-map.test.ts',
    'tests/unit/upgrade/config-types.test.ts',
    'CONTEXT.d/2026-12-16-b39-leg39-pr5-password-askpass.md',
  ]

  it('no sentence credits probe P2 with the older rule\'s failure on Windows, says its client cannot take a session of its own, or says the rule cannot run there', () => {
    for (const rel of SAYS) {
      const text = read(rel)
      for (const re of CREDITS) expect(text, `${rel}: ${re}`).not.toMatch(re)
    }
  })

  it('the broker\'s header and the protocol say it was not probed, and what P2 did measure', () => {
    for (const rel of ['src/main/remote-helper/askpass.ts', 'docs/remote/helper-protocol.md']) {
      const text = read(rel)
      expect(text, rel).toContain('not probed')
      expect(text, rel).toMatch(/P2 (ran|measured) a 9\.5 ssh/)
    }
  })

  // Round 2: the fragment records that the fallback was accepted for beta.39, and that a probe of a Windows ssh older than 8.4 is on the beta.40 list.
  it('the lane\'s log records the acceptance for beta.39 and the Windows probe on the beta.40 list', () => {
    const text = read('CONTEXT.d/2026-12-16-b39-leg39-pr5-password-askpass.md')
    expect(text).toMatch(/accepted for beta\.39/i)
    expect(text).toMatch(/beta\.40 list/i)
    expect(text).toMatch(/Win32-OpenSSH 8\.1/)
  })
})
