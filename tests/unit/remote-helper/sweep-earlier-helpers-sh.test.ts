// HOST QUARANTINE: starts real processes (/bin/sh and bash running the sweep and list scripts and a stand-in helper) and sets file modes in a temporary home. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.24: a Check's `sweep` script on a real
 * /bin/sh, as the host runs it, after an update left earlier helper folders
 * beside this build's:
 *
 * - an earlier folder that a held session's own files name (its settings.json
 *   and mcp.json, as the Claude package's launch writes them) stays, and is
 *   named as kept;
 * - an earlier folder that only a session with no holder names, or that no
 *   session names, goes, and is named with its helper file's size;
 * - never this build's folder, a staging folder, a link, a folder holding
 *   more than its helper file, or a name that is not a helper folder's;
 * - once the holder is gone, the next sweep removes the folder it named;
 * - what the sweep cannot read keeps every earlier folder: a record still
 *   being written, a held session whose own folder is missing (grep's "could
 *   not read" is not "not there"), and a store that is a file;
 * - a file in the session's bin/ (the clipboard stand-in) naming a folder
 *   keeps it: grep reads the session's folder all the way down;
 * - a helper folder that is a link, not a private real folder, has nothing
 *   under it read or removed.
 *
 * 2.1.3-beta.25: the same sweep names the session folders
 * it removes, each with the bytes of its files (read from their metadata), and
 * those it keeps; a link, a name no session id has and a folder that is not
 * private are left and not named; the loop stops after as many removals as
 * the app names from one answer (run here with that limit set to 2). The
 * start-up list (`list`) removes no folder at all. Its recheck: the name check
 * writes its characters out, so a bash that reads ranges by the locale (before
 * 5.0, as RHEL and Rocky 8 run /bin/sh) leaves a name with an accented letter;
 * run here by a bash with globasciiranges off, where this machine has a locale
 * that shows the difference.
 *
 * Each run has only HOME and PATH. The scripts refuse a home under a folder
 * its group or others may write (scripts.ts CHECKS), so the test homes are
 * new folders in the CI runner's own temp folder (RUNNER_TEMP), as in
 * clip-stand-in-sh.test.ts. On CI without it the file fails, never skips;
 * elsewhere without it, and where there is no /bin/sh (Windows), it is
 * skipped.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { remoteHelperCommands } from '../../../src/main/remote-helper/session'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
/** Where the test homes go: the CI runner's own temp folder. */
const BASE = process.env.RUNNER_TEMP || ''
if (POSIX && process.env.CI && !BASE) throw new Error('RUNNER_TEMP is needed on CI: the sweep script\'s tests make their homes there and would otherwise be skipped')

const D = '0123456789abcdef0123456789abcdef'
const I = 'fedcba9876543210fedcba9876543210'
const N = '00112233445566778899aabbccddeeff'
/** This build's helper folder, and the earlier builds'. */
const F = '0.2.0-cccccccccccc'
const KEPT = '0.1.0-aaaaaaaaaaaa'
const UNHELD = '0.0.9-bbbbbbbbbbbb'
const UNNAMED = '0.0.8-rc.1-dddddddddddd'
const MORE = '0.0.7-eeeeeeeeeeee'
const LINKED = '0.0.6-ffffffffffff'
const ODD = '1-aaaaaaaaaaaa'
/** A held session, and one whose holder is gone. */
const SID = 'rm0123456789abcdef0123456789abcd'
const GONE = 'rm1123456789abcdef0123456789abcd'
/** The stand-in helper: list mode answers nothing and exits 0. */
const STAND_IN = '#!/bin/sh\nexit 0\n'
const H = createHash('sha256').update(STAND_IN).digest('hex')

/** The bytes of the regular files in `dir`, all the way down (links not followed). */
function bytesOf(dir: string): number {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? bytesOf(path.join(dir, e.name)) : e.isFile() ? fs.statSync(path.join(dir, e.name)).size : 0), 0)
}

/** Runs `/bin/sh <args>` with exactly `env`, given up after 20 s. */
function sh(args: string[], env: Record<string, string>): { code: number | null; out: string; err: string } {
  const r = spawnSync('/bin/sh', args, { env, input: '', encoding: 'utf8', timeout: 20_000 })
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}

/** bash as a bash before 5.0 runs /bin/sh (RHEL and Rocky 8 ship bash 4.4):
 *  POSIX mode, and globasciiranges off, so a range in a pattern goes by the
 *  locale's order. */
const BASH_AS_OLD_SH = ['--posix', '+O', 'globasciiranges']

/** A locale under which that bash's `[a-z]` takes an e with an acute accent,
 *  as en_US.UTF-8's does; empty when this machine has no such locale, or no
 *  bash that can turn the option off (bash 3.2 has no such option). */
const RANGE_LOCALE = POSIX && BASE
  ? (['en_US.UTF-8', 'en_US.utf8'].find((loc) => spawnSync('bash', [...BASH_AS_OLD_SH, '-c', 'case "$1" in [a-z]) echo takes;; esac', 'aicc', '\u00e9'], { env: { LC_ALL: loc, PATH: '/usr/bin:/bin' }, input: '', encoding: 'utf8', timeout: 10_000 }).stdout === 'takes\n') ?? '')
  : ''

/** Runs that bash with `args` under RANGE_LOCALE and otherwise exactly `env`, given up after 20 s. */
function oldSh(args: string[], env: Record<string, string>): { code: number | null; out: string; err: string } {
  const r = spawnSync('bash', [...BASH_AS_OLD_SH, ...args], { env: { ...env, LC_ALL: RANGE_LOCALE }, input: '', encoding: 'utf8', timeout: 20_000 })
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}

/** The machine record a launch on that home names its helper by. */
function record(home: string, folder: string): RemoteMachineRecord {
  return {
    did: D, host: 'ubuntu.lan', port: 22, user: 'dev', label: 'Ubuntu', addedAt: 1, os: 'Linux', arch: 'x86_64', home, shell: '/bin/bash', shellIsSh: true,
    claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: folder.split('-')[0], sha256: H, folder }, check: { at: 1, ok: true },
  }
}

describe.skipIf(!POSIX || !BASE)('the sweep script removes the earlier helper folders no kept session uses, and the ended sessions\' folders, naming each, on a real sh', () => {
  let root = ''
  beforeAll(() => { root = fs.mkdtempSync(path.join(BASE, 'aicc-sweep-sh-')) })
  afterAll(() => { if (BASE && root.startsWith(path.join(BASE, 'aicc-sweep-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  /** A home as an update's Check finds it: this build's helper (the stand-in),
   *  the earlier folders, a held session whose files the first build's launch
   *  wrote, and a session whose holder is gone, naming another earlier folder. */
  function home(name: string) {
    const h = path.join(root, name)
    const device = path.join(h, '.aicc', D)
    const helper = path.join(device, 'helper')
    const dirs = [h, path.join(h, '.aicc'), device, helper, path.join(device, 'store'), path.join(device, 'sessions'), path.join(device, 'sessions', SID), path.join(device, 'sessions', GONE)]
    for (const f of [F, KEPT, UNHELD, UNNAMED, MORE, ODD, `.new-${N}`, 'elsewhere']) dirs.push(path.join(helper, f))
    for (const d of dirs) { fs.mkdirSync(d, { recursive: true }); fs.chmodSync(d, 0o700) }
    fs.writeFileSync(path.join(device, 'owner'), `aicc-owner 1 ${D} ${I}\n`)
    fs.writeFileSync(path.join(helper, F, 'aicc-helper'), STAND_IN, { mode: 0o700 })
    for (const [f, size] of [[KEPT, 1300], [UNHELD, 2600], [UNNAMED, 3900], [MORE, 10], [ODD, 10], [`.new-${N}`, 10], ['elsewhere', 10]] as const) fs.writeFileSync(path.join(helper, f, 'aicc-helper'), 'x'.repeat(size), { mode: 0o700 })
    fs.writeFileSync(path.join(helper, MORE, 'notes'), 'the user\'s own\n')
    // A link of a helper folder's name, to a folder of its own.
    fs.symlinkSync(path.join(helper, 'elsewhere'), path.join(helper, LINKED))
    // The held session: its record, and its files as the first build's launch wrote them.
    fs.writeFileSync(path.join(device, 'store', `${SID}.json`), '{}\n')
    fs.writeFileSync(path.join(device, 'store', '.lock'), '')
    /** Writes a session's files as a launch with helper folder `folder` writes them. */
    const writeSession = (sid: string, folder: string) => {
      const launch = claudeRemoteLaunch.launch({ reconnect: false, cwd: h, settings: null, tools: true }, record(h, folder), remoteHelperCommands(record(h, folder), sid), [])
      for (const f of launch.files) fs.writeFileSync(path.join(device, 'sessions', sid, f.name), f.content, { mode: 0o600 })
    }
    writeSession(SID, KEPT)
    // The gone holder's session folder (no record) names another earlier folder.
    writeSession(GONE, UNHELD)
    return {
      home: h, device, helper, writeSession,
      run: () => sh(['-c', scriptText('sweep'), 'aicc', N, D, I, F, H], { HOME: h, PATH: '/usr/bin:/bin' }),
      runOld: () => oldSh(['-c', scriptText('sweep'), 'aicc', N, D, I, F, H], { HOME: h, PATH: '/usr/bin:/bin' }),
      list: () => sh(['-c', scriptText('list'), 'aicc', N, D, I, F, H], { HOME: h, PATH: '/usr/bin:/bin' }),
      helpers: () => fs.readdirSync(helper).sort(),
    }
  }

  /** The words after a result line's key (`helpers-removed` or `helpers-kept`), sorted: ls -A lists in its own order. */
  function words(out: string, key: string): string[] | undefined {
    return out.split('\n').find((l) => l === `AICC-RESULT ${N} ${key}` || l.startsWith(`AICC-RESULT ${N} ${key} `))?.split(' ').slice(3).sort()
  }

  it('an update\'s Check: the folder the held session\'s files name stays, named as kept; the others go, each named with its size; the rest is left as it is', () => {
    const h = home('update')
    const gone = bytesOf(path.join(h.device, 'sessions', GONE))
    const r = h.run()
    expect(r.code, r.err).toBe(0)
    expect(r.out, r.err).toContain(`AICC-HASH ${N} ok ${H}\n`)
    const lines = r.out.split('\n').filter((l) => l.startsWith(`AICC-RESULT ${N} `))
    // ls -A lists in its own order; the app reads the words, whatever their order, so both sides are sorted.
    expect(words(r.out, 'helpers-removed')).toEqual([`${UNHELD}:2600`, `${UNNAMED}:3900`].sort())
    expect(lines).toContain(`AICC-RESULT ${N} helpers-kept ${KEPT}`)
    // The gone holder's session folder, named with its size; the held one's, named as kept.
    expect(lines.slice(-3)).toEqual([`AICC-RESULT ${N} sessions-removed ${GONE}:${gone}`, `AICC-RESULT ${N} sessions-kept ${SID}`, `AICC-RESULT ${N} end ok`])
    expect(h.helpers()).toEqual([`.new-${N}`, LINKED, MORE, F, KEPT, ODD, 'elsewhere'].sort())
    // The folder holding the user's own file keeps both files; the link's target is untouched.
    expect(fs.readdirSync(path.join(h.helper, MORE)).sort()).toEqual(['aicc-helper', 'notes'])
    expect(fs.readdirSync(path.join(h.helper, 'elsewhere'))).toEqual(['aicc-helper'])
    // The held session's folder stays; the gone holder's goes.
    expect(fs.readdirSync(path.join(h.device, 'sessions'))).toEqual([SID])
  })

  it('once the held session\'s holder is gone, the next sweep removes the folder it named, named with its size', () => {
    const h = home('after-end')
    expect(h.run().code).toBe(0)
    fs.rmSync(path.join(h.device, 'store', `${SID}.json`))
    const r = h.run()
    expect(r.out, r.err).toContain(`AICC-RESULT ${N} helpers-removed ${KEPT}:1300\n`)
    // None kept: the line has no word after its key.
    expect(r.out).toContain(`AICC-RESULT ${N} helpers-kept\n`)
    expect(h.helpers()).not.toContain(KEPT)
    expect(h.helpers()).toContain(F)
  })

  it('a holder\'s record still being written keeps every earlier folder, each named as kept', () => {
    const h = home('writing')
    fs.writeFileSync(path.join(h.device, 'store', `${GONE}.json.4242.tmp`), '')
    const r = h.run()
    expect(r.out, r.err).toContain(`AICC-RESULT ${N} helpers-removed\n`)
    expect(words(r.out, 'helpers-kept')).toEqual([KEPT, UNHELD, UNNAMED].sort())
    expect(h.helpers()).toEqual(expect.arrayContaining([KEPT, UNHELD, UNNAMED, F]))
  })

  it('a held session whose own folder is missing keeps every earlier folder, each named as kept: grep could not read it, which is not "not there"', () => {
    const h = home('missing')
    fs.rmSync(path.join(h.device, 'sessions', SID), { recursive: true, force: true })
    expect(fs.existsSync(path.join(h.device, 'store', `${SID}.json`))).toBe(true)
    const r = h.run()
    expect(r.code, r.err).toBe(0)
    expect(r.out, r.err).toContain(`AICC-RESULT ${N} end ok\n`)
    expect(words(r.out, 'helpers-removed')).toEqual([])
    expect(words(r.out, 'helpers-kept')).toEqual([KEPT, UNHELD, UNNAMED].sort())
    expect(h.helpers()).toEqual(expect.arrayContaining([KEPT, UNHELD, UNNAMED, F]))
  })

  it('a held session whose only file naming an earlier folder is its clipboard stand-in in bin/ keeps that folder: grep reads the session\'s folder all the way down', () => {
    const h = home('stand-in')
    // Its settings.json and mcp.json now name this build's helper; only bin/xclip names the earlier one.
    h.writeSession(SID, F)
    const bin = path.join(h.device, 'sessions', SID, 'bin')
    fs.mkdirSync(bin, { mode: 0o700 })
    const c = remoteHelperCommands(record(h.home, KEPT), SID)
    const standIn = `#!/bin/sh\nexec '${c.helperPath}' clip --store '${c.store}' --session '${SID}' --as xclip -- "$@"\n`
    expect(standIn).toContain(`/helper/${KEPT}/`)
    fs.writeFileSync(path.join(bin, 'xclip'), standIn, { mode: 0o700 })
    for (const f of fs.readdirSync(path.join(h.device, 'sessions', SID))) {
      if (f !== 'bin') expect(fs.readFileSync(path.join(h.device, 'sessions', SID, f), 'utf8'), f).not.toContain(`/helper/${KEPT}/`)
    }
    const r = h.run()
    expect(r.code, r.err).toBe(0)
    expect(words(r.out, 'helpers-kept')).toEqual([KEPT])
    expect(words(r.out, 'helpers-removed')).toEqual([`${UNHELD}:2600`, `${UNNAMED}:3900`].sort())
    expect(h.helpers()).toContain(KEPT)
    expect(h.helpers()).not.toContain(UNHELD)
  })

  it('a store that is a file keeps every earlier folder, each named as kept', () => {
    const h = home('store-file')
    fs.rmSync(path.join(h.device, 'store'), { recursive: true, force: true })
    fs.writeFileSync(path.join(h.device, 'store'), '')
    const r = h.run()
    expect(r.code, r.err).toBe(0)
    expect(r.out, r.err).toContain(`AICC-RESULT ${N} end ok\n`)
    expect(words(r.out, 'helpers-removed')).toEqual([])
    expect(words(r.out, 'helpers-kept')).toEqual([KEPT, UNHELD, UNNAMED].sort())
    expect(h.helpers()).toEqual(expect.arrayContaining([KEPT, UNHELD, UNNAMED, F]))
  })

  it('#475: each session folder whose holder is gone goes, named with the bytes of its files (its bin/ included); a held one\'s stays, named as kept; a link, a name no session id has and a folder that is not private are left and not named', () => {
    const h = home('sessions')
    const S = path.join(h.device, 'sessions')
    // The clipboard stand-in's bin/ in the gone session's folder.
    fs.mkdirSync(path.join(S, GONE, 'bin'))
    fs.chmodSync(path.join(S, GONE, 'bin'), 0o700)
    fs.writeFileSync(path.join(S, GONE, 'bin', 'xclip'), '#!/bin/sh\nexit 0\n', { mode: 0o700 })
    // The recheck of #475: the size comes from each file's metadata (ls -lnq).
    // A pasted picture's size, a name with spaces and a line end (ls prints it
    // over two lines), and a link to a file outside, which is not followed.
    fs.writeFileSync(path.join(S, GONE, 'paste.png'), Buffer.alloc(3 * 1024 * 1024, 1), { mode: 0o600 })
    fs.writeFileSync(path.join(S, GONE, 'a name\nwith a line end'), 'odd\n', { mode: 0o600 })
    fs.writeFileSync(path.join(h.home, 'outside'), 'x'.repeat(7000))
    fs.symlinkSync(path.join(h.home, 'outside'), path.join(S, GONE, 'to-outside'))
    // A link of a session id's name, to a private folder of its own.
    const LINK = 'rm2123456789abcdef0123456789abcd'
    const target = path.join(h.home, 'elsewhere')
    fs.mkdirSync(target)
    fs.chmodSync(target, 0o700)
    fs.writeFileSync(path.join(target, 'keep'), 'the user\'s own\n')
    fs.symlinkSync(target, path.join(S, LINK))
    // A name too short, one that starts with no letter or digit, and a folder its group may read.
    const OPEN = 'rm3123456789abcdef0123456789abcd'
    for (const name of ['short', '_rm0123456789abcdef', OPEN]) {
      fs.mkdirSync(path.join(S, name))
      fs.chmodSync(path.join(S, name), name === OPEN ? 0o750 : 0o700)
      fs.writeFileSync(path.join(S, name, 'notes'), 'the user\'s own\n')
    }
    const gone = bytesOf(path.join(S, GONE))
    expect(gone).toBeGreaterThan(3 * 1024 * 1024)
    const r = h.run()
    expect(r.code, r.err).toBe(0)
    expect(r.out, r.err).toContain(`AICC-RESULT ${N} end ok\n`)
    expect(words(r.out, 'sessions-removed')).toEqual([`${GONE}:${gone}`])
    expect(words(r.out, 'sessions-kept')).toEqual([SID])
    expect(fs.readdirSync(S).sort()).toEqual([LINK, OPEN, SID, '_rm0123456789abcdef', 'short'].sort())
    expect(fs.readdirSync(target)).toEqual(['keep'])
    for (const name of ['short', '_rm0123456789abcdef', OPEN]) expect(fs.readdirSync(path.join(S, name)), name).toEqual(['notes'])
  })

  // The review of #475: the loop stops after as many removals as the app
  // names from one answer (1024). The stop is run here at 2, by that one
  // number in the script's text, so a few folders show it on a real sh.
  it('#475: the session folders\' loop stops once its limit of removals is reached: exactly that many go, each named; the rest stay for the next Check', () => {
    const h = home('limit')
    const S = path.join(h.device, 'sessions')
    const more = ['rm5123456789abcdef0123456789abcd', 'rm6123456789abcdef0123456789abcd']
    for (const sid of more) {
      fs.mkdirSync(path.join(S, sid))
      fs.chmodSync(path.join(S, sid), 0o700)
      fs.writeFileSync(path.join(S, sid, 'settings.json'), '{}\n', { mode: 0o600 })
    }
    const ended = [GONE, ...more]
    const text = scriptText('sweep')
    expect(text.split('[ $c -lt 1024 ] || break')).toHaveLength(2)
    const r = sh(['-c', text.replace('[ $c -lt 1024 ] || break', '[ $c -lt 2 ] || break'), 'aicc', N, D, I, F, H], { HOME: h.home, PATH: '/usr/bin:/bin' })
    expect(r.code, r.err).toBe(0)
    expect(r.out, r.err).toContain(`AICC-RESULT ${N} end ok\n`)
    const removed = (words(r.out, 'sessions-removed') ?? []).map((w) => w.split(':')[0])
    expect(removed).toHaveLength(2)
    const left = fs.readdirSync(S)
    // Each one named is gone, and the one ended session not named is still there.
    for (const sid of removed) expect(left, sid).not.toContain(sid)
    expect(left.filter((x) => ended.includes(x))).toEqual(ended.filter((x) => !removed.includes(x)))
    expect(left).toContain(SID)
  })

  it('#475: the start-up list (`list`) removes no folder: a gone holder\'s session folder and the earlier helper folders all stay', () => {
    const h = home('start-up')
    const sessions = fs.readdirSync(path.join(h.device, 'sessions')).sort()
    expect(sessions).toEqual([SID, GONE].sort())
    const helpers = h.helpers()
    const r = h.list()
    expect(r.code, r.err).toBe(0)
    expect(r.out, r.err).toContain(`AICC-HASH ${N} ok ${H}\n`)
    expect(r.out).not.toMatch(/removed|swept/)
    expect(fs.readdirSync(path.join(h.device, 'sessions')).sort()).toEqual(sessions)
    expect(h.helpers()).toEqual(helpers)
  })

  // The recheck of #475: the name check's ranges followed the host's locale
  // where bash before 5.0 is /bin/sh, so a folder whose name held an accented
  // letter went and was only counted. Its characters are written out now.
  // Skipped only where this machine has no locale and bash that show it.
  it.skipIf(!RANGE_LOCALE)('#475: under a locale whose ranges take an accented letter, read by a bash with globasciiranges off (as RHEL and Rocky 8 run /bin/sh), a session folder whose name holds one is left and not named', () => {
    const h = home('locale')
    const S = path.join(h.device, 'sessions')
    const ACCENTED = `rm\u00e9${'a'.repeat(12)}`
    fs.mkdirSync(path.join(S, ACCENTED))
    fs.chmodSync(path.join(S, ACCENTED), 0o700)
    fs.writeFileSync(path.join(S, ACCENTED, 'notes'), 'the user\'s own\n')
    const gone = bytesOf(path.join(S, GONE))
    const r = h.runOld()
    expect(r.code, r.err).toBe(0)
    expect(r.out, r.err).toContain(`AICC-RESULT ${N} end ok\n`)
    expect(words(r.out, 'sessions-removed')).toEqual([`${GONE}:${gone}`])
    expect(words(r.out, 'sessions-kept')).toEqual([SID])
    expect(fs.readdirSync(S).sort()).toEqual([ACCENTED, SID].sort())
    expect(fs.readdirSync(path.join(S, ACCENTED))).toEqual(['notes'])
  })

  it('a helper folder that is a link, not a private real folder, has nothing under it removed or named', () => {
    const h = home('helper-link')
    const real = path.join(h.home, 'helper-elsewhere')
    fs.renameSync(h.helper, real)
    fs.symlinkSync(real, h.helper)
    const r = h.run()
    // The launch still reaches this build's helper through the link; the sweep step reads nothing under it.
    expect(r.code, r.err).toBe(0)
    expect(r.out, r.err).toContain(`AICC-HASH ${N} ok ${H}\n`)
    expect(r.out).toContain(`AICC-RESULT ${N} end ok\n`)
    expect(words(r.out, 'helpers-removed')).toEqual([])
    expect(words(r.out, 'helpers-kept')).toEqual([])
    expect(fs.readdirSync(real)).toEqual(expect.arrayContaining([KEPT, UNHELD, UNNAMED, F]))
  })
})
