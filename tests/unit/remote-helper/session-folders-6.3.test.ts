/**
 * 6.3 (plan 2.1.3-beta.19 section 6.3, built in section 1.2's lane;
 * aicc_planning#437), changed by aicc_planning#475 (2.1.3-beta.25): the host
 * folder a quit leaves goes at the next Check, named, never at a start.
 *
 * A quit does not wait for a plain SSH tab's unsession exec, so its session's
 * folder can stay. From 2.1.3-beta.19 to 2.1.3-beta.24 the list of kept
 * sessions the app takes at start-up and when the Machines page opens (one
 * exec per machine, then a script of its own, scripts.ts `sessions`) also
 * removed every session folder whose holder was gone, with a count in the log
 * only, on a connection the user did not start. The owner's rule (#442): a
 * removal on a machine happens only inside a Check (or Add, or Remove) the
 * user started, and is named before stable. So that list is now `list`, list
 * mode and nothing else (the recheck of #475: one script for one job), and
 * the Check's sweep removes those folders and names each one
 * (machines.test.ts). The quit still gets no exec of its own.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { HELPER_FOLDER_ERE, SCRIPT_NAMES, SWEEP_SESSIONS_MAX, scriptText } from '../../../src/main/remote-helper/scripts'
import { HELPER_FOLDER_RE, SID_RE } from '../../../src/main/session-helper/protocol'
import { listKept } from '../../../src/main/remote-helper/kept'
import { forgetRemoteHelperTab, listRemoteSessions, remoteHelperPty, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { SessionProvider } from '../../../src/main/providers/types'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

/** The characters the scripts' patterns write out one by one (scripts.ts
 *  DIGITS, UPPER and LOWER; scripts-locale-ranges.test.ts). */
const DIGITS = '0123456789'
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'ubuntu.lan', port: 22, user: 'dev', label: 'Ubuntu', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const INSTALL = 'f'.repeat(32)
const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let store = ''
let logs: string[] = []
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32', settings: () => ({ remoteSessionsThroughHelper: true }),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh, bundledSha256: () => SHA, systemPrefersDark: () => true, onOutput: () => {}, log: (m) => logs.push(m),
  })
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-63-'))
  logs = []
  registerProvider(provider)
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('6.3 with #475: the list at start-up removes no folder; the Check\'s sweep removes the folders whose holder is gone, and names each', () => {
  // The helper's list mode drops its store's records of holders that have
  // ended (helper/src/store.rs list); the script around it deletes nothing.
  // The recheck of #475: the start-up list had become `list` plus an end line
  // no code read, so it is `list` itself now, one script for one job.
  it('#475: the start-up list is the one list exec (`list`), list mode and nothing else: its script deletes nothing, and no second list script is left', () => {
    expect(SCRIPT_NAMES).not.toContain('sessions')
    const t = scriptText('list')
    expect(t.endsWith('; exec "$P" list --store "$A/store"')).toBe(true)
    expect(t.split('; ').filter((p) => /\brm(dir)?\b/.test(p))).toEqual([])
    expect(t).not.toContain('S=$A/sessions')
  })

  // Every delete under a device folder's sessions/ is one of two: a session's
  // own end (`unsession`, over that tab's own connection), and the Check's
  // sweep. Remove takes the whole device folder by its own line.
  it('#475: no script but a session\'s own end and the Check\'s sweep deletes a session folder', () => {
    const rms = (t: string) => t.split('; ').filter((p) => /\brm(dir)?\b/.test(p))
    for (const name of SCRIPT_NAMES.filter((n) => n !== 'sweep' && n !== 'unsession')) {
      expect(rms(scriptText(name)).filter((p) => p.includes('sessions')), name).toEqual([])
    }
    expect(rms(scriptText('unsession'))).toEqual(['rm -rf -- "${A:?}/sessions/${X:?}" || no cannot-remove'])
    expect(rms(scriptText('sweep')).filter((p) => p.includes('sessions'))).toHaveLength(1)
  })

  // The recheck of #475: the name's characters are written out (a range
  // follows the host's locale in bash before 5.0), and the size comes from
  // each file's metadata (`ls -lnq`), not by reading its bytes. The size's
  // case sits inside `$( )`, so its pattern opens with `(`: bash 3.2 (macOS
  // /bin/sh) ends a `$( )` at a bare pattern's `)` (case-in-substitution.test.ts).
  it('#475: the Check\'s sweep ends with the named guarded delete, word for word: a session id\'s name with its characters written out, a private real folder, its holder\'s record keeps it, its size read from its files\' metadata before it goes, it is named only once gone, and the loop stops after as many as the app names', () => {
    const tail = [
      'S=$A/sessions; e=; w=; c=0',
      '[ -d "$S" ] && [ ! -L "$S" ] || { r sessions-removed; r sessions-kept; r end ok; exit 0; }',
      'pv "$S" || no sessions-folder-not-private',
      `for X in $(ls -A "$S"); do [ $c -lt 1024 ] || break; case "$X" in [!${DIGITS}${UPPER}${LOWER}]*|*[!${DIGITS}${UPPER}${LOWER}_-]*|"") continue;; esac; [ \${#X} -ge 8 ] && [ \${#X} -le 32 ] || continue; pv "$S/$X" || continue; if [ -e "$A/store/$X.json" ]; then w="$w $X"; continue; fi; z=$(LS_BLOCK_SIZE=1 BLOCK_SIZE=1 find "$S/$X" -type f -exec ls -lnq -- {} + 2>/dev/null | { t=0; while read -r m k o g s n; do case "$s" in (*[!${DIGITS}]*|""|0?*) continue;; esac; t=$((t+s)); done; echo $t; }); z=$((z+0)); rm -rf -- "\${A:?}/sessions/\${X:?}"; [ -e "$S/$X" ] && continue; e="$e $X:$z"; c=$((c+1)); done`,
      'r sessions-removed $e',
      'r sessions-kept $w',
      'r end ok',
    ].join('; ')
    expect(scriptText('sweep').endsWith(`; ${tail}`)).toBe(true)
    // After list mode, which drops the records of holders that are gone.
    expect(scriptText('sweep').slice(0, -tail.length)).toContain('"$P" list --store "$A/store" </dev/null >/dev/null 2>&1; ')
    // The name check is the protocol's session id pattern (SID_RE): a letter or digit, then 7 to 31 more.
    expect(SID_RE.source).toBe('^[A-Za-z0-9][A-Za-z0-9_-]{7,31}$')
    // The review of #475: the loop's stop is the one number the app names from one answer (machines.ts readSwept).
    expect(SWEEP_SESSIONS_MAX).toBe(1024)
    expect(scriptText('sweep')).toContain(`; do [ $c -lt ${SWEEP_SESSIONS_MAX} ] || break; `)
  })

  // A kept session's CLI runs the helper by the path its launch wrote: its
  // settings.json (status line and hook commands) and mcp.json name
  // ~/.aicc/<did>/helper/<folder of the build that launched it>/aicc-helper
  // (remote-launch.ts, from session.ts remoteHelperCommands' helperPath), and
  // so does its clipboard stand-in (scripts.ts CLIP_STAND_IN); an attach
  // writes no file (session.ts prepare). So a Check that installs another
  // helper must leave the earlier folder while a session may use it: the
  // commit replaces only its own folder, and the Check's sweep removes an
  // earlier build's folder only when no held session's files name it
  // (2.1.3-beta.19; per folder from 2.1.3-beta.24, aicc_planning#442, this
  // pin updated on purpose). The start-up list never removes one.
  it('the commit of another helper replaces only its own folder, and no script but the Check\'s sweep and Remove deletes a helper folder: a kept session runs the helper its launch named', () => {
    const rms = (t: string) => t.split('; ').filter((p) => /\brm(dir)?\b/.test(p))
    expect(rms(scriptText('commit'))).toEqual(['rm -f -- "$Q/aicc-helper"', 'rmdir -- "$Q" || no cannot-replace'])
    // The start-up list (`list`), and every other script but the sweep, name no helper folder to delete.
    expect(SCRIPT_NAMES).toContain('list')
    for (const name of SCRIPT_NAMES.filter((n) => n !== 'sweep')) {
      expect(rms(scriptText(name)).filter((p) => p.includes('/helper/')), name).toEqual([])
    }
    expect(rms(scriptText('sweep')).filter((p) => p.includes('/helper/'))).toHaveLength(2)
  })

  // Run on a real sh in sweep-earlier-helpers-sh.test.ts (CI) and
  // tests/live/remote-helper-device.live.ts (the update case);
  // machines.test.ts drives a Check through it on DeviceTree.
  it('an earlier build\'s helper folder that a held session\'s own files name stays; one none names goes, by its name and size, and each kept one is named; never this build\'s, a staging folder, a link, a folder holding more, another name, or anything under a helper folder that is not a private real folder (the Check\'s sweep only)', () => {
    const t = scriptText('sweep')
    const step = [
      'k=0; l=; q=; g=; j=',
      'if [ -e "$A/store" ] || [ -L "$A/store" ]; then { [ -d "$A/store" ] && [ ! -L "$A/store" ] && l=$(ls -A "$A/store"); } || k=1; fi',
      `for R in $l; do case "$R" in *.json.*) k=1;; *.json) s=\${R%.json}; case "$s" in *[!${DIGITS}${UPPER}${LOWER}_-]*|"") k=1;; *) q="$q $s";; esac;; esac; done`,
      // helper/ itself must be a private real folder of the user's, as the install requires.
      `if pv "$A/helper"; then for V in $(ls -A "$A/helper" 2>/dev/null); do [ "$V" = "$F" ] && continue; case "$V" in [${DIGITS}]*) ;; *) continue;; esac; case "$V" in *[!${DIGITS}${UPPER}${LOWER}.-]*) continue;; esac; echo "$V"` + ' | LC_ALL=C grep -q -x -E "[0-9]+[.][0-9]+[.][0-9]+(-[0-9A-Za-z.]+)?-[0-9a-f]{12}" || continue; [ -d "$A/helper/$V" ] && [ ! -L "$A/helper/$V" ] || continue; [ "$(ls -A "$A/helper/$V")" = aicc-helper ] && [ -f "$A/helper/$V/aicc-helper" ] && [ ! -L "$A/helper/$V/aicc-helper" ] || continue; y=$k; for s in $q; do [ "$y" = 1 ] && break; grep -r -q -F -e "/helper/$V/" -- "$A/sessions/$s" </dev/null >/dev/null 2>&1; [ $? = 1 ] || y=1; done; if [ "$y" = 1 ]; then j="$j $V"; continue; fi; z=$(wc -c < "$A/helper/$V/aicc-helper"); z=$((z+0)); rm -f -- "${A:?}/helper/${V:?}/aicc-helper"; [ -e "$A/helper/$V/aicc-helper" ] && continue; rmdir -- "${A:?}/helper/${V:?}" 2>/dev/null; g="$g $V:$z"; done; fi',
      'r helpers-removed $g',
      'r helpers-kept $j',
    ].join('; ')
    // After list mode (it drops the records of holders that are gone), before the session folders.
    const at = t.indexOf(step)
    expect(at).toBeGreaterThan(t.indexOf('"$P" list --store "$A/store" </dev/null >/dev/null 2>&1'))
    expect(at).toBeLessThan(t.indexOf('S=$A/sessions; e=; w='))
    // The scripts run with globbing off, so the store is read by ls, not by a glob.
    expect(t.indexOf('; set -f; ')).toBeGreaterThan(0)
    expect(t.indexOf('; set -f; ')).toBeLessThan(at)
    expect(t).not.toContain('/*.json')
    // The sweep's deletes: those two of an earlier helper folder, and the session folders'.
    expect(t.split('; ').filter((p) => /\brm(dir)?\b/.test(p))).toEqual([
      'rm -f -- "${A:?}/helper/${V:?}/aicc-helper"',
      'rmdir -- "${A:?}/helper/${V:?}" 2>/dev/null',
      'rm -rf -- "${A:?}/sessions/${X:?}"',
    ])
    expect(scriptText('list')).not.toContain('helpers-removed')
    // The name check is the protocol's own pattern (HELPER_FOLDER_RE), word for word in ERE.
    const ere = new RegExp(`^(?:${HELPER_FOLDER_ERE})$`)
    for (const name of ['0.1.0-075e41041038', '0.1.0-639963c5dbb5', '2.10.3-rc.1-abcdef012345', '0.1.0-0123456789ab', '1-aaaaaaaaaaaa', '0.1-aaaaaaaaaaaa', '0.1.0-ABCDEF012345', '0.1.0-0123456789a', '.0.1.0-0123456789ab', '0.1.0-x_y-0123456789ab', '0.1.0-0123456789abc', '../0.1.0-0123456789ab']) {
      expect(ere.test(name), name).toBe(HELPER_FOLDER_RE.test(name))
    }
    expect(t).toContain(`grep -q -x -E "${HELPER_FOLDER_ERE}"`)
  })

  it('#475: the list the app takes is that exec, and it claims no removal, even from an answer that says one', async () => {
    plugIn()
    // As the start-up list of 2.1.3-beta.24 answered: a count of folders it removed.
    ssh.host = { answer: (c) => (c.script === 'list' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n{"v":1,"sessions":[],"removed":1,"skipped":0}\n${result(c.values[0], { swept: '2' })}` } : { code: 1 }) }
    const l = await listKept({ runner: ssh, installId: INSTALL, log: (m) => logs.push(m) }, MACHINE)
    expect(l).toEqual({ ok: true, sessions: [] })
    expect(ssh.calls.map((c) => c.script)).toEqual(['list'])
    expect(ssh.calls[0].values.slice(1)).toEqual([MACHINE.did, INSTALL, MACHINE.helper.folder, SHA])
    expect(logs).toEqual([])
  })

  it('6.3: the start-up list (listRemoteSessions) goes through it on each machine', async () => {
    plugIn()
    ssh.host = { answer: (c) => (c.script === 'list' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` } : { code: 1 }) }
    expect(await listRemoteSessions()).toEqual([{ did: MACHINE.did, ok: true, sessions: [] }])
    expect(ssh.calls.map((c) => c.script)).toEqual(['list'])
    expect(logs).toEqual([])
  })

  it('6.3: a quit adds no exec: a plain tab\'s end sends its term.end and its unsession, as before, and no list', async () => {
    const id = 'q63-plain'
    forgetRemoteHelperTab(id)
    plugIn()
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        return { stdout: result(n, {}) }
      },
      bridge: () => holder.connect(),
    }
    const pty = remoteHelperPty(win, id, { ssh: { host: 'ubuntu.lan', port: 22, username: 'dev', remotePath: '~', detachable: false } }, 100, 30)!
    await until('attached', () => holder.attached !== null)
    const before = ssh.calls.length
    pty.kill()
    await until('its folder\'s removal', () => ssh.calls.slice(before).some((c) => c.script === 'unsession'))
    expect(holder.endsAsked).toBe(1)
    expect(ssh.calls.slice(before).map((c) => c.script).filter((s) => s !== 'bridge')).toEqual(['unsession'])
    forgetRemoteHelperTab(id)
  })

  // The review of #475: the start-up list removes no folder now, so a tab's
  // end that could not remove its own says the next Check will.
  it('#475: a tab\'s end whose unsession fails logs that the next Check on the Machines page removes its folder, not the next start', async () => {
    const id = 'q63-unsession-fails'
    forgetRemoteHelperTab(id)
    plugIn()
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'unsession') return { code: 255, stderr: 'Connection reset' }
        return { stdout: result(n, {}) }
      },
      bridge: () => holder.connect(),
    }
    const pty = remoteHelperPty(win, id, { ssh: { host: 'ubuntu.lan', port: 22, username: 'dev', remotePath: '~', detachable: false } }, 100, 30)!
    await until('attached', () => holder.attached !== null)
    pty.kill()
    await until('the folder\'s log line', () => logs.some((l) => l.includes('was not removed')))
    expect(logs.filter((l) => l.includes('was not removed'))).toEqual([`[remote-helper] ${remoteSessionId(id)}: the session's folder on ubuntu.lan was not removed (ssh could not connect to it); the next Check on the Machines page removes it`])
    forgetRemoteHelperTab(id)
  })

  // 2.1.3-beta.25 (end-folder-held.test.ts): only End, whose holder answered
  // term.end or was gone, asks again after `held`. A tab's own end does not
  // know its holder ended (a quit does not wait for it), so it is as before.
  it('a tab\'s end whose unsession answers held: one removal, no list, and the line (End alone asks again)', async () => {
    const id = 'q63-unsession-held'
    forgetRemoteHelperTab(id)
    plugIn()
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'unsession') return { stdout: result(n, {}, 'refused held') }
        return { stdout: result(n, {}) }
      },
      bridge: () => holder.connect(),
    }
    const pty = remoteHelperPty(win, id, { ssh: { host: 'ubuntu.lan', port: 22, username: 'dev', remotePath: '~', detachable: false } }, 100, 30)!
    await until('attached', () => holder.attached !== null)
    const before = ssh.calls.length
    pty.kill()
    await until('the folder\'s log line', () => logs.some((l) => l.includes('was not removed')))
    expect(ssh.calls.slice(before).map((c) => c.script).filter((s) => s !== 'bridge')).toEqual(['unsession'])
    expect(logs.filter((l) => l.includes('was not removed'))).toEqual([`[remote-helper] ${remoteSessionId(id)}: the session's folder on ubuntu.lan was not removed (its holder still runs); the next Check on the Machines page removes it`])
    forgetRemoteHelperTab(id)
  })
})
