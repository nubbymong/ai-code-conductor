/**
 * beta.33 lane V5: a Switch Account that carries the
 * conversation of a tab on another machine (a helper tab, or an SSH
 * Persistent tab, both through the session helper) keeps its workflows
 * resumable: the old id's `subagents/` is copied under the id Claude Code goes
 * on under there, by the fixed `journals` script, once a hook event names the
 * new id with its transcript.
 *
 * - The scripts: both tables have `journals`; its values are refused unless a
 *   plain home folder, a plain project folder and two conversation ids; its
 *   text waits for the new transcript before it writes anything, writes a
 *   file only when nothing holds its name there (noclobber on sh, File.Copy
 *   with no overwrite on Windows), skips every link and never enters one,
 *   reads no `..`, and writes nowhere but under `<project>/<new id>/`.
 * - The exec (carryOnMachine): its values, its answer read, a Windows
 *   machine's loaded text, and values refused before ssh starts.
 * - The tracker (RemoteJournalCarries): armed only by a start on another
 *   account that resumes a conversation by id; the first other id with its
 *   transcript runs one exec; waiting and an unreached machine keep it armed,
 *   bounded; anything else disarms; a close forgets.
 * - Through the helper (remote-helper/index.ts), with the fake host: a helper
 *   tab and an SSH Persistent tab, switched while carrying the conversation,
 *   run one `journals` exec for the new id; a Restart on the same account,
 *   a switch that starts a new conversation, a switch that does not carry
 *   it, and a closed tab opened again on another account run none.
 *
 * The scripts' run on a real sh and a real powershell.exe:
 * journals-real-shell.test.ts (CI only).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { RemoteAccounts, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabConversation, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { _resetHostAccountsForTest, type HostProfile } from '../../../src/main/remote-helper/host-accounts'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { SCRIPT_NAMES, scriptCommand, scriptText } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_SCRIPT_NAMES, windowsLoadedText, windowsScriptLoaded, windowsScriptSpec, windowsScriptText } from '../../../src/main/remote-helper/scripts-windows'
import { REMOTE_CARRY_TRIES, RemoteJournalCarries, carryOnMachine, type RemoteCarryLaunch, type RemoteCarryOutcome } from '../../../src/main/remote-helper/journals'
import { CARRY_MAX_BYTES, CARRY_MAX_ENTRIES } from '../../../src/main/sessions/carried-journals'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'

const OLD = '7399b534-0d3c-4b55-9f2a-0123456789ab'
const NEW = '8043ebbf-1e2d-4c3b-8a79-ba9876543210'
const OTHER = '0f8fad5b-d9cb-469f-a165-70867728950e'
const FOLDER = '-home-dev-work'
const SHA = 'a'.repeat(64)
const INSTALL = 'f'.repeat(32)
const N = '0'.repeat(32)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const WINDOWS: RemoteMachineRecord = {
  ...MACHINE, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe',
  path: '', lang: null, helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'powershell', systemRoot: 'C:\\Windows', jobReading: 'left',
}
const VALUES = [N, MACHINE.did, INSTALL, '.claude', FOLDER, OLD, NEW]
/** Digits and letters written out, as the scripts' patterns write them. */
const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

// ── the scripts ──────────────────────────────────────────────────────────────

describe('the journals script, in both tables', () => {
  it('both tables have it; the Windows one is loaded (its text is over the command budget)', () => {
    expect(SCRIPT_NAMES).toContain('journals')
    expect(WINDOWS_SCRIPT_NAMES).toContain('journals')
    expect(windowsScriptLoaded('journals')).toBe(true)
  })

  it('takes a plain home folder, a plain project folder and two conversation ids; anything else is refused before ssh starts', () => {
    expect(scriptCommand('journals', VALUES)).toContain(`aicc ${VALUES.join(' ')}`)
    const bad: Array<[number, string]> = [
      [3, '..'], [3, '.'], [3, 'a/b'], [3, ''],
      [4, '..'], [4, '.hidden'], [4, 'a/b'], [4, 'a\\b'], [4, 'a b'], [4, ''],
      [5, `${OLD}/x`], [5, '..'], [5, 'not-a-session-id'], [5, `${OLD.slice(1)}`], [5, `../${OLD}`],
      [6, `${NEW}\\x`], [6, '..'], [6, 'latest'],
    ]
    for (const [at, v] of bad) {
      const values = [...VALUES]
      values[at] = v
      expect(() => scriptCommand('journals', values), `${at} ${v}`).toThrow(/not one the session helper takes/)
      expect(() => windowsScriptText('journals', values), `${at} ${v}`).toThrow(/not one the session helper takes/)
    }
  })

  describe('the sh table\'s text', () => {
    const t = (): string => scriptText('journals')
    const parts = (): string[] => t().split('; ')

    it('checks every value again: a home folder that is a path or a dot, a folder starting with a dot or holding another character, an id of another shape or length, the same id twice', () => {
      expect(t()).toContain('case "$R" in */*|.|..|"") no bad-home-folder;; esac')
      expect(t()).toContain(`case "$F" in .*|*[\${nt}${ALNUM}._-]*|"") no bad-folder;; esac`)
      expect(t()).toContain('for x in "$O" "$T"; do case "$x" in *[${nt}0123456789abcdefABCDEF-]*|"") no bad-id;; esac; [ ${#x} -eq 36 ] || no bad-id; done')
      expect(t()).toContain('|| no same-id')
    })

    it('writes nothing until the new conversation\'s transcript is a file there, and nothing when the companion folder or its subagents/ is not a real folder', () => {
      const waiting = t().indexOf('{ r carried waiting; r end ok; exit 0; }')
      expect(waiting).toBeGreaterThan(0)
      expect(t()).toContain('[ -f "$W/$T.jsonl" ] && [ ! -L "$W/$T.jsonl" ] ||')
      for (const step of ['mkdir', 'cat --']) expect(t().indexOf(step), step).toBeGreaterThan(waiting)
      expect(t()).toContain('[ -d "$W/$O" ] && [ ! -L "$W/$O" ] || k no-companion-folder')
      expect(t()).toContain('[ -d "$S" ] && [ ! -L "$S" ] || k no-subagents')
      expect(t().indexOf('k no-subagents')).toBeLessThan(t().indexOf('mkdir'))
    })

    it('writes a file only when nothing holds its name there: its bytes to a new temporary name under noclobber, then the name by a hard link, which replaces nothing', () => {
      expect(t()).toContain('elif [ -f "$x" ]; then if [ -e "$q" ] || [ -L "$q" ]; then ck=$((ck+1)); else ')
      // The one write of a file's bytes: to the temporary name beside it, this exec's own (the nonce), never to the name itself.
      expect(t().match(/[^2]> "/g)).toEqual([' > "'])
      expect(t()).toContain('u=$q.aicc-$N; if [ -e "$u" ] || [ -L "$u" ]; then cx=$((cx+1)); elif ( set -C; cat -- "$x" > "$u" ) 2>/dev/null && ln -- "$u" "$q" 2>/dev/null; then cf=$((cf+1)); cb=$((cb+z)); rm -f -- "$u"; ')
      // A name taken meanwhile is kept; the temporary file goes whatever happened, and only it.
      expect(t()).toContain('else if [ -e "$q" ] || [ -L "$q" ]; then ck=$((ck+1)); else cx=$((cx+1)); fi; rm -f -- "$u"; fi')
      const acts = (t().match(/\b(rm|rmdir|mv|cp|ln|tee|dd|touch|chmod|truncate)\b[^;]*/g) ?? [])
      expect(acts).toEqual(['ln -- "$u" "$q" 2>/dev/null', 'rm -f -- "$u"', 'rm -f -- "$u"'])
    })

    it('an exec cut off mid-copy leaves no short file under the name: a later exec copies it whole, and a temporary file of an earlier exec is neither kept nor removed', () => {
      // The name is taken only by a link to a temporary file already written whole (cat ended).
      expect(t()).toMatch(/\( set -C; cat -- "\$x" > "\$u" \) 2>\/dev\/null && ln -- "\$u" "\$q"/)
      // Another exec's temporary file has another name (its own nonce, checked as 32 hex digits): never counted as kept.
      expect(t()).toContain('u=$q.aicc-$N;')
      expect(t().indexOf('u=$q.aicc-$N;')).toBeGreaterThan(t().indexOf('if [ -e "$q" ] || [ -L "$q" ]; then ck=$((ck+1)); else '))
    })

    it('follows no link: find is given none of its follow switches, a source link is skipped before it is read, and a destination is written only where its folder is reached through no link', () => {
      expect(t()).toContain('cd -- "$S" || k unreadable; set -f; L=$(find . ! -name . 2>/dev/null | head -n ')
      expect(t()).not.toMatch(/find (-L|-H)|-follow/)
      expect(t()).toContain('if [ -L "$x" ]; then cs=$((cs+1)); elif [ -d "$x" ]')
      expect(t()).toContain('q=$Z/$y; e=${q%/*}; [ "$(cd -- "$e" 2>/dev/null && pwd -P)" = "$e" ] || { cs=$((cs+1)); continue; }')
      expect(t()).toContain('then [ -d "$q" ] && [ ! -L "$q" ] || cs=$((cs+1)); else mkdir -- "$q"')
      // The destination's two folders: made, or a real folder there; a link or a file holding either name is refused.
      // A folder that could not be made (no write access, a full disk) is refused under its own word.
      expect(t()).toContain('for x in "$W/$T" "$Z"; do if [ -e "$x" ] || [ -L "$x" ]; then [ -d "$x" ] && [ ! -L "$x" ] || no target-not-a-folder; else mkdir -- "$x" || no target-unwritable; fi; done')
      expect(t()).toContain('[ "$(cd -- "$S" && pwd -P)" = "$S" ] && [ "$(cd -- "$Z" && pwd -P)" = "$Z" ] || no outside-projects')
    })

    it('reads no `..` and only paths of plain names; writes only under <project>/<new id>/ in the projects folder of the CLI\'s own folder in the home folder', () => {
      expect(t()).toContain('case "$x" in ./*) ;; *) cs=$((cs+1)); continue;; esac; y=${x#./}; case "/$y/" in */./*|*/../*|*//*) cs=$((cs+1)); continue;; esac')
      expect(t()).toContain(`case "$y" in *[\${nt}${ALNUM}._/-]*|"") cs=$((cs+1)); continue;; esac`)
      expect(t()).toContain('J=$h/$R/projects')
      expect(t()).toContain('P=$(cd -- "$J" 2>/dev/null && pwd -P) || k no-projects-folder; W=$P/$F')
      expect(t()).toContain('Z=$W/$T/subagents')
      // Every folder it makes is one of the destination's two, or under the destination.
      expect(t().match(/mkdir -- "\$\w+"/g)).toEqual(['mkdir -- "$x"', 'mkdir -- "$q"'])
    })

    it('stops at the copy\'s bounds, keeping what it copied, and says so', () => {
      expect(t()).toContain(`[ $ce -le ${CARRY_MAX_ENTRIES} ] || { st=entries; break; }`)
      expect(t()).toContain(`[ $((cb+z)) -le ${CARRY_MAX_BYTES} ] || { st=bytes; break; }`)
      expect(t()).toContain('head -n 20001')
      expect(t().endsWith('r carried copied; r files $cf; r kept $ck; r skipped $cs; r failed $cx; r stopped $st; r end ok')).toBe(true)
    })
  })

  describe('the Windows table\'s text', () => {
    const t = (): string => windowsLoadedText('journals', windowsScriptSpec('journals'), VALUES)

    it('writes nothing until the new transcript is a plain file there; the project folder is a real folder reached through no link or junction', () => {
      const waiting = t().indexOf('AiccOut carried waiting')
      expect(waiting).toBeGreaterThan(0)
      expect(t()).toContain("$t=[int]([IO.FileInfo]($WP+'\\'+$CN+'.jsonl')).Attributes;if($t -eq -1 -or ($t -band 1040)){AiccOut carried waiting")
      expect(t().indexOf('CreateDirectory')).toBeGreaterThan(waiting)
      expect(t().indexOf('[IO.File]::Copy')).toBeGreaterThan(waiting)
      expect(t()).toContain("if(!(AiccDr $WP)){AiccNt 'no-project-folder'};if(AiccLk $WP){AiccNo 'outside-projects'}")
      expect(t()).toContain('function AiccDr($p){$t=[int]([IO.FileInfo]$p).Attributes;$t -ne -1 -and ($t -band 1040) -eq 16}')
    })

    it('copies a file only when nothing holds its name there: with no overwrite to a temporary name, then moved to its name, which replaces nothing; it deletes only its own temporary file', () => {
      expect(t()).toContain('elseif(AiccEx $dt){$ck++}')
      expect(t()).toContain("else{$tu=$dt+'.aicc-'+$N;if(AiccEx $tu){$cx++}else{try{[IO.File]::Copy($e.FullName,$tu,$false);[IO.File]::Move($tu,$dt);$cf++;$cb+=$e.Length}catch{if(AiccEx $dt){$ck++}else{$cx++}};if(AiccEx $tu){try{[IO.File]::Delete($tu)}catch{}}}}")
      // The one other file call reads the device folder's owner file (W_EXISTING).
      expect(t().match(/\[IO\.File\]::\w+\([^)]*\)/g)).toEqual([expect.stringMatching(/^\[IO\.File\]::ReadAllText\(/), '[IO.File]::Copy($e.FullName,$tu,$false)', '[IO.File]::Move($tu,$dt)', '[IO.File]::Delete($tu)'])
      expect(t()).not.toMatch(/Replace\(|WriteAll|Create\(|Open|::Move\((?!\$tu,\$dt\))|::Delete\((?!\$tu\))/)
      expect(t().match(/CreateDirectory\(\$\w+\)/g)).toEqual(['CreateDirectory($v)', 'CreateDirectory($dt)'])
    })

    it('skips every reparse point and never enters one; a folder there is entered only when it is a real folder; names are plain', () => {
      expect(t()).toContain("if($e.Name -cnotmatch '^[A-Za-z0-9._-]{1,255}$' -or $e.Name -eq '.' -or $e.Name -eq '..' -or ($ea -band 1024)){$cs++}")
      expect(t()).toContain('elseif($ea -band 16){if(AiccEx $dt){if(AiccDr $dt){[void]$q.Add($y)}else{$cs++}}')
      expect(t()).toContain("foreach($v in ($WP+'\\'+$CN),$ZT){if(AiccEx $v){if(!(AiccDr $v)){AiccNo 'target-not-a-folder'}}else{try{[void][IO.Directory]::CreateDirectory($v)}catch{AiccNo 'target-unwritable'}}}")
    })

    it('stops at the copy\'s bounds and answers as the sh table does', () => {
      expect(t()).toContain(`if($ce -gt ${CARRY_MAX_ENTRIES}){$st='entries';continue}`)
      expect(t()).toContain(`elseif($cb+$e.Length -gt ${CARRY_MAX_BYTES}){$st='bytes'}`)
      expect(t().endsWith('AiccOut carried copied;AiccOut files $cf;AiccOut kept $ck;AiccOut skipped $cs;AiccOut failed $cx;AiccOut stopped $st\nAiccOut end ok')).toBe(true)
    })
  })
})

// ── the exec ─────────────────────────────────────────────────────────────────

describe('carryOnMachine: one journals exec on the machine', () => {
  const ctxOf = (ssh: FakeSsh) => ({ runner: ssh, installId: INSTALL })
  const answering = (a: (n: string, c: ExecCall) => FakeAnswer): FakeSsh => new FakeSsh({ answer: (c) => a(c.values[0], c) })

  it('runs journals with the machine\'s device id, this install, the CLI\'s folder, the project folder and both ids, and reads what it copied', async () => {
    const ssh = answering((n) => ({ stdout: result(n, { carried: 'copied', files: '3', kept: '1', skipped: '2', failed: '0', stopped: '' }) }))
    const got = await carryOnMachine(ctxOf(ssh), MACHINE, '.claude', FOLDER, OLD, NEW)
    expect(got).toEqual({ done: 'copied', files: 3, kept: 1, skipped: 2, failed: 0 })
    expect(ssh.scripts()).toEqual(['journals'])
    expect(ssh.calls[0].values.slice(1)).toEqual([MACHINE.did, INSTALL, '.claude', FOLDER, OLD, NEW])
  })

  it('reads waiting, nothing with its reason, a bound reached, a refusal, an unreached machine and no answer', async () => {
    const cases: Array<[(n: string) => FakeAnswer, RemoteCarryOutcome]> = [
      [(n) => ({ stdout: result(n, { carried: 'waiting' }) }), { done: 'waiting' }],
      [(n) => ({ stdout: result(n, { carried: 'nothing', why: 'no-subagents' }) }), { done: 'nothing', why: 'no-subagents' }],
      [(n) => ({ stdout: result(n, { carried: 'copied', files: '7', kept: '0', skipped: '0', failed: '0', stopped: 'bytes' }) }), { done: 'copied', files: 7, kept: 0, skipped: 0, failed: 0, stopped: 'bytes' }],
      [(n) => ({ stdout: result(n, {}, 'refused target-not-a-folder') }), { done: 'refused', why: 'target-not-a-folder' }],
      [() => ({ code: 255, stderr: 'ssh: connect to host rocky.lan port 22: Connection refused' }), { done: 'unreached', why: expect.any(String) as unknown as string }],
      [() => ({ stdout: 'nothing of ours\n' }), { done: 'unreached', why: 'no answer' }],
      [(n) => ({ stdout: result(n, { carried: 'sideways' }) }), { done: 'unreached', why: 'no answer' }],
    ]
    for (const [a, want] of cases) {
      const ssh = answering(a)
      expect(await carryOnMachine(ctxOf(ssh), MACHINE, '.claude', FOLDER, OLD, NEW)).toEqual(want)
    }
  })

  it('values that are not the script\'s own shape are refused here: no ssh starts', async () => {
    const ssh = answering((n) => ({ stdout: result(n, { carried: 'copied' }) }))
    const runs: Array<[string, string, string, string, string]> = [
      ['..', FOLDER, OLD, NEW, 'bad-home-folder'],
      ['.claude', '..', OLD, NEW, 'bad-folder'],
      ['.claude', 'a/b', OLD, NEW, 'bad-folder'],
      ['.claude', FOLDER, `../${OLD}`, NEW, 'bad-id'],
      ['.claude', FOLDER, OLD, 'x\\y', 'bad-id'],
      ['.claude', FOLDER, OLD, OLD.toUpperCase(), 'same-id'],
    ]
    for (const [home, folder, from, to, why] of runs) expect(await carryOnMachine(ctxOf(ssh), MACHINE, home, folder, from, to)).toEqual({ done: 'refused', why })
    expect(ssh.calls).toEqual([])
  })

  it('a Windows machine runs the Windows table\'s journals, its text loaded on standard input, with the same values', async () => {
    const ssh = new FakeWindowsSsh({ answer: (c) => ({ stdout: result(c.values[0], { carried: 'copied', files: '1', kept: '0', skipped: '0', failed: '0', stopped: '' }) }) })
    const got = await carryOnMachine({ runner: ssh, installId: INSTALL }, WINDOWS, '.claude', 'C--Users-ops-work', OLD, NEW)
    expect(got).toEqual({ done: 'copied', files: 1, kept: 0, skipped: 0, failed: 0 })
    expect(ssh.windows).toEqual([true])
    expect(ssh.calls[0].script).toBe('journals')
    expect(ssh.calls[0].values.slice(1)).toEqual([WINDOWS.did, INSTALL, '.claude', 'C--Users-ops-work', OLD, NEW])
  })
})

// ── the tracker ──────────────────────────────────────────────────────────────

describe('RemoteJournalCarries: which start arms the carry, and which report runs it', () => {
  const tp = (id: string, folder = FOLDER): string => `/home/dev/.aicc/accounts/p2/projects/${folder}/${id}.jsonl`
  const make = (answers: RemoteCarryOutcome[]) => {
    const calls: Array<[string, string, string]> = []
    const carry = async (from: string, folder: string, to: string): Promise<RemoteCarryOutcome> => { calls.push([from, folder, to]); return answers.shift() ?? { done: 'nothing', why: 'no-subagents' } }
    return { calls, carry }
  }

  it('a start on another account that resumes a conversation by id arms it; the first other id with its transcript runs one exec, then it is done', async () => {
    const c = new RemoteJournalCarries()
    const { calls, carry } = make([{ done: 'copied', files: 2, kept: 0, skipped: 0, failed: 0 }])
    c.launched('t', { account: 'p1', resumes: undefined, carry })
    expect(c.isArmed('t')).toBe(false)
    c.launched('t', { account: 'p2', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(true)
    // The old id, an event whose transcript names another id, and a path of no conversation run nothing.
    expect(c.reported('t', OLD, tp(OLD))).toBeNull()
    expect(c.reported('t', NEW, tp(OTHER))).toBeNull()
    expect(c.reported('t', NEW, '/home/dev/notes.txt')).toBeNull()
    expect(c.reported('t', NEW, undefined)).toBeNull()
    expect(await c.reported('t', NEW, tp(NEW))).toEqual({ done: 'copied', files: 2, kept: 0, skipped: 0, failed: 0 })
    expect(calls).toEqual([[OLD, FOLDER, NEW]])
    expect(c.isArmed('t')).toBe(false)
    expect(c.reported('t', NEW, tp(NEW))).toBeNull()
  })

  // #862: a tab on an account on a Linux machine names its transcript under the folder's second name, and a session
  // kept from before under the folder's own: both carry to the same project folder and id.
  it('a transcript named under either name of the account folder carries the same', async () => {
    const carried: Array<Array<[string, string, string]>> = []
    for (const folder of ['/home/dev/.aicc/accounts/p2', '/home/dev/.aicc/accounts/p2/.claude']) {
      const c = new RemoteJournalCarries()
      const { calls, carry } = make([{ done: 'copied', files: 1, kept: 0, skipped: 0, failed: 0 }])
      c.launched('t', { account: 'p1', resumes: undefined, carry })
      c.launched('t', { account: 'p2', resumes: OLD, carry })
      await c.reported('t', NEW, `${folder}/projects/${FOLDER}/${NEW}.jsonl`)
      carried.push(calls)
    }
    expect(carried).toEqual([[[OLD, FOLDER, NEW]], [[OLD, FOLDER, NEW]]])
  })

  it('arms nothing: a first start, a start on the same account, a start that resumes no id, a start that carries nothing', () => {
    const c = new RemoteJournalCarries()
    const { carry } = make([])
    c.launched('t', { account: 'p1', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(false)
    c.launched('t', { account: 'p1', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(false)
    for (const resumes of [undefined, null, '', '--continue', `${OLD} x`]) {
      c.launched('t', { account: 'p1', resumes: undefined, carry })
      c.launched('t', { account: 'p2', resumes, carry })
      expect(c.isArmed('t'), String(resumes)).toBe(false)
    }
    c.launched('t', { account: 'p1', resumes: undefined, carry })
    c.launched('t', null)
    c.launched('t', { account: 'p2', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(false)
  })

  it('the machine\'s own sign-in counts as an account: a switch to or from it arms', () => {
    const c = new RemoteJournalCarries()
    const { carry } = make([])
    c.launched('t', { account: '', resumes: undefined, carry })
    c.launched('t', { account: 'p1', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(true)
    c.launched('t', { account: '', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(true)
  })

  it('waiting and an unreached machine keep it armed, at most REMOTE_CARRY_TRIES execs; nothing, a refusal and a copy end it', async () => {
    const c = new RemoteJournalCarries()
    const answers: RemoteCarryOutcome[] = Array.from({ length: REMOTE_CARRY_TRIES + 2 }, (_, i) => (i % 2 ? { done: 'unreached', why: 'x' } : { done: 'waiting' }))
    const { calls, carry } = make(answers)
    c.launched('t', { account: 'p1', resumes: undefined, carry })
    c.launched('t', { account: 'p2', resumes: OLD, carry })
    for (let i = 0; i < REMOTE_CARRY_TRIES; i++) await c.reported('t', NEW, tp(NEW))
    expect(calls).toHaveLength(REMOTE_CARRY_TRIES)
    expect(c.isArmed('t')).toBe(false)
    expect(c.reported('t', NEW, tp(NEW))).toBeNull()
    for (const end of [{ done: 'nothing', why: 'no-subagents' }, { done: 'refused', why: 'not-this-install' }] as RemoteCarryOutcome[]) {
      const d = new RemoteJournalCarries()
      const m = make([end])
      d.launched('t', { account: 'p1', resumes: undefined, carry: m.carry })
      d.launched('t', { account: 'p2', resumes: OLD, carry: m.carry })
      await d.reported('t', NEW, tp(NEW))
      expect(d.isArmed('t'), end.done).toBe(false)
    }
  })

  it('one exec at a time: a report while one runs runs none; a carry that throws reads as unreached', async () => {
    const c = new RemoteJournalCarries()
    let release: (o: RemoteCarryOutcome) => void = () => {}
    let n = 0
    const carry = (): Promise<RemoteCarryOutcome> => { n++; return n === 1 ? new Promise((r) => { release = r }) : Promise.reject(new Error('gone')) }
    c.launched('t', { account: 'p1', resumes: undefined, carry })
    c.launched('t', { account: 'p2', resumes: OLD, carry })
    const first = c.reported('t', NEW, tp(NEW))
    expect(first).not.toBeNull()
    expect(c.reported('t', NEW, tp(NEW))).toBeNull()
    release({ done: 'waiting' })
    expect(await first).toEqual({ done: 'waiting' })
    expect(await c.reported('t', NEW, tp(NEW))).toEqual({ done: 'unreached', why: 'gone' })
    expect(n).toBe(2)
  })

  it('a close forgets the tab: its account and its carry', () => {
    const c = new RemoteJournalCarries()
    const { carry } = make([])
    c.launched('t', { account: 'p1', resumes: undefined, carry })
    c.launched('t', { account: 'p2', resumes: OLD, carry })
    c.forget('t')
    expect(c.isArmed('t')).toBe(false)
    c.launched('t', { account: 'p3', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(false)
  })

  /** The tab on account p1 with conversation OLD, named by an event, then switched to p2 carrying it. */
  function switchedTab(c: RemoteJournalCarries, carry: RemoteCarryLaunch['carry']): void {
    c.launched('t', { account: 'p1', resumes: undefined, carry })
    expect(c.reported('t', OLD, tp(OLD))).toBeNull()
    c.launched('t', { account: 'p2', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(true)
  }

  it('Switch back after Claude Code\'s question was answered with Exit arms nothing: a /clear after it runs no exec', () => {
    const c = new RemoteJournalCarries()
    const { calls, carry } = make([])
    switchedTab(c, carry)
    // Its start on p2 may name the carried id before the question; Exit: no new id.
    expect(c.reported('t', OLD, tp(OLD))).toBeNull()
    c.launched('t', { account: 'p1', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(false)
    expect(c.reported('t', OLD, tp(OLD))).toBeNull()
    expect(c.reported('t', OTHER, tp(OTHER))).toBeNull()
    expect(calls).toEqual([])
  })

  it('a prompt naming the carried id shows the CLI stayed on it: disarmed, a /clear after it runs no exec, and it runs on the new account now', () => {
    const logs: string[] = []
    const c = new RemoteJournalCarries((m) => logs.push(m))
    const { calls, carry } = make([])
    switchedTab(c, carry)
    // A prompt naming another id (the new one, not yet copied) disarms nothing.
    c.prompted('t', NEW)
    expect(c.isArmed('t')).toBe(true)
    c.prompted('t', OLD.toUpperCase())
    expect(c.isArmed('t')).toBe(false)
    expect(logs.some((l) => l.includes(`[journals] t: stayed on conversation ${OLD} on its machine after the switch; nothing to carry`))).toBe(true)
    expect(c.reported('t', OTHER, tp(OTHER))).toBeNull()
    expect(calls).toEqual([])
    c.launched('t', { account: 'p2', resumes: OTHER, carry })
    expect(c.isArmed('t')).toBe(false)
  })

  it('a Restart on the new account before its new id arrives keeps the carry', async () => {
    const c = new RemoteJournalCarries()
    const { calls, carry } = make([{ done: 'copied', files: 1, kept: 0, skipped: 0, failed: 0 }])
    switchedTab(c, carry)
    c.launched('t', { account: 'p2', resumes: OLD, carry })
    expect(c.isArmed('t')).toBe(true)
    expect((await c.reported('t', NEW, tp(NEW)))?.done).toBe('copied')
    expect(calls).toEqual([[OLD, FOLDER, NEW]])
  })
})

// ── through the helper ───────────────────────────────────────────────────────

const PROFILES: HostProfile[] = [
  { id: 'profile-a', accountEmail: 'a@example.com', name: 'A' },
  { id: 'profile-b', accountEmail: 'b@example.com', name: 'B' },
]
const VIA: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => PROFILES }
const K = CLAUDE_REMOTE_ACCOUNTS.keys
const provider = {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  remoteLaunch: { ...claudeRemoteLaunch, accounts: () => VIA },
} as unknown as SessionProvider

/** An SSH tab (the away clock), and an SSH Persistent one (kept until it is ended). */
const HELPER_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const PERSISTENT_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: true }

let store = ''
let ssh: FakeSsh
let holder: FakeHolder
let journals: (n: string, c: ExecCall) => FakeAnswer
/** The next hold refused (a holder that never comes up). */
let holdFails = false
const logs: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
const signals: RemoteSignalDeps = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }

/** Both accounts signed in there, each in its own folder. */
function accountsOut(n: string): string {
  const lines = [`AICC-HASH ${n} ok ${SHA}`]
  const field = (slot: string, part: string, obj: Record<string, unknown>) => { lines.push(`AICC-FIELD ${n} ${slot} ${part}`, JSON.stringify(obj)) }
  field('own', 'id', { [K.identity]: 'own@example.com' })
  field('own', 'cr', { [K.plan]: 'max', [K.expiresAt]: 1_764_000_000_000 })
  for (const p of PROFILES) {
    field(p.id, 'id', { [K.identity]: p.accountEmail })
    field(p.id, 'cr', { [K.plan]: 'max', [K.expiresAt]: 1_764_000_000_000 })
  }
  return `${lines.join('\n')}\nAICC-RESULT ${n} end ok\n`
}

function answer(c: ExecCall): FakeAnswer {
  const n = c.values[0]
  switch (c.script) {
    case 'accounts': return { stdout: accountsOut(n) }
    case 'account': case 'files': case 'unsession': return { stdout: result(n, {}) }
    case 'reads': return { stdout: result(n, {}) }
    case 'field': return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
    case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: [], removed: 0, skipped: 0 })}\n` }
    // The holder of the kind the tab asked for (its last value): an SSH Persistent tab's is kept until it is ended.
    case 'hold': return holdFails ? { stdout: `AICC-HASH ${n} ok ${SHA}\n`, stderr: 'no holder', code: 1 } : { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...(c.values[7] === 'until-ended' ? { away: null, lifetime: 'until-ended' } : {}) })}\n` }
    case 'journals': return journals(n, c)
    default: return { code: 1 }
  }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const argv = (h: FakeHolder): string[] => (h.launch as { argv: string[] }).argv
const journalCalls = (): ExecCall[] => ssh.calls.filter((c) => c.script === 'journals')
type Tab = { holder: FakeHolder; pty: NonNullable<ReturnType<typeof remoteHelperPty>> }

async function started(id: string, ssh0: SSHOptions, extra: Record<string, unknown>): Promise<Tab> {
  holder = new FakeHolder(remoteSessionId(id), id, store)
  const h = holder
  const pty = remoteHelperPty(win, id, { ssh: ssh0, ...extra }, 100, 30)
  expect(pty, 'a tab through the helper').not.toBeNull()
  await until('the launch', () => h.launch !== null && h.attached !== null).catch((e: Error) => { throw new Error(`${e.message}: ${ssh.scripts().join(',')} | ${logs.join(' | ')}`) })
  return { holder: h, pty: pty! }
}
/** The Restart a switch runs: the kill door's forget (a Restart), then a new start. */
async function restarted(id: string, t: Tab, ssh0: SSHOptions, extra: Record<string, unknown>): Promise<Tab> {
  t.pty.kill()
  forgetRemoteHelperTab(id, true)
  await until('the tab ended', () => t.holder.ended || ssh0.detachable === true)
  return started(id, ssh0, extra)
}
async function closed(id: string, t: Tab): Promise<void> {
  t.pty.kill()
  forgetRemoteHelperTab(id)
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-journals-'))
  logs.length = 0
  journals = (n) => ({ stdout: result(n, { carried: 'copied', files: '2', kept: '0', skipped: '0', failed: '0', stopped: '' }) })
  holdFails = false
  registerProvider(provider)
  _resetHostAccountsForTest()
  ssh = new FakeSsh({ answer, bridge: () => holder.connect() })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    profileSignIn: (id) => ({ email: PROFILES.find((p) => p.id === id)?.accountEmail }),
    signals,
  })
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

const transcript = (profile: string, id: string): string => `/home/dev/.aicc/accounts/${profile}/projects/${FOLDER}/${id}.jsonl`

for (const [kind, tab, extra] of [
  ['a helper tab (an SSH tab with the away clock)', HELPER_TAB, {}],
  ['an SSH Persistent tab (kept until it is ended, the saved mark)', PERSISTENT_TAB, { remoteVia: 'helper' }],
] as const) {
  describe(`a Switch Account that carries the conversation of ${kind}`, () => {
    it('its start on the new account resumes the old id; the first event naming the new id with its transcript runs one journals exec there; later events none', async () => {
      const id = `jr-${tab.detachable ? 'kept' : 'clock'}`
      forgetRemoteHelperTab(id)
      const first = await started(id, tab, { ...extra, profileId: 'profile-a' })
      first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: OLD, transcript_path: transcript('profile-a', OLD) })
      await until('its conversation', () => remoteTabConversation(id) === OLD)
      expect(journalCalls()).toEqual([])
      // The switch: the new account pinned, its start a reconnect that carries the conversation (helperSwitch.ts).
      const second = await restarted(id, first, { ...tab, reconnect: true }, { ...extra, profileId: 'profile-b' })
      const a = argv(second.holder)
      expect(a.slice(a.indexOf('--resume'), a.indexOf('--resume') + 2)).toEqual(['--resume', OLD])
      // Claude Code goes on under a new id: its resumed SessionStart names it, with its transcript.
      second.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: NEW, source: 'resume', transcript_path: transcript('profile-b', NEW) })
      await until('the journals exec', () => journalCalls().length === 1)
      expect(journalCalls()[0].values.slice(1)).toEqual([MACHINE.did, INSTALL, '.claude', FOLDER, OLD, NEW])
      await until('its log line', () => logs.some((l) => l.includes(`[journals] ${id}: ${OLD} -> ${NEW} on its machine: copied 2 file(s)`)))
      second.holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: NEW, transcript_path: transcript('profile-b', NEW) })
      await until('the new id kept', () => remoteTabConversation(id) === NEW)
      await new Promise((r) => setTimeout(r, 50))
      expect(journalCalls()).toHaveLength(1)
      await closed(id, second)
    })

    it('the new transcript not there yet: the exec answers waiting, and the next event of the new id runs it again', async () => {
      const id = `jr-wait-${tab.detachable ? 'kept' : 'clock'}`
      forgetRemoteHelperTab(id)
      let k = 0
      journals = (n) => (++k === 1 ? { stdout: result(n, { carried: 'waiting' }) } : { stdout: result(n, { carried: 'copied', files: '1', kept: '0', skipped: '0', failed: '0', stopped: '' }) })
      const first = await started(id, tab, { ...extra, profileId: 'profile-a' })
      first.holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: OLD, transcript_path: transcript('profile-a', OLD) })
      await until('its conversation', () => remoteTabConversation(id) === OLD)
      const second = await restarted(id, first, { ...tab, reconnect: true }, { ...extra, profileId: 'profile-b' })
      second.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: NEW, source: 'resume', transcript_path: transcript('profile-b', NEW) })
      await until('the first exec', () => journalCalls().length === 1)
      await until('its answer read', () => logs.some((l) => l.includes('waiting (no transcript yet)')))
      second.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: NEW, transcript_path: transcript('profile-b', NEW) })
      await until('the second exec', () => journalCalls().length === 2)
      await closed(id, second)
    })

    it('Switch back after the CLI\'s question was answered with Exit, then a /clear: no journals exec', async () => {
      const id = `jr-back-${tab.detachable ? 'kept' : 'clock'}`
      forgetRemoteHelperTab(id)
      const first = await started(id, tab, { ...extra, profileId: 'profile-a' })
      first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: OLD, transcript_path: transcript('profile-a', OLD) })
      await until('its conversation', () => remoteTabConversation(id) === OLD)
      // The switch to B carrying it; the CLI's question is answered with Exit, so no event names a new id.
      const second = await restarted(id, first, { ...tab, reconnect: true }, { ...extra, profileId: 'profile-b' })
      // Switch back to A, resuming it there.
      const back = await restarted(id, second, { ...tab, reconnect: true }, { ...extra, profileId: 'profile-a' })
      const a = argv(back.holder)
      expect(a.slice(a.indexOf('--resume'), a.indexOf('--resume') + 2)).toEqual(['--resume', OLD])
      back.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: OLD, source: 'resume', transcript_path: transcript('profile-a', OLD) })
      // A /clear, then a prompt: a new id, with its transcript (a SessionStart that is not a resume names no conversation).
      back.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: OTHER, source: 'clear', transcript_path: transcript('profile-a', OTHER) })
      back.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: OTHER, transcript_path: transcript('profile-a', OTHER) })
      await until('the cleared conversation kept', () => remoteTabConversation(id) === OTHER)
      await new Promise((r) => setTimeout(r, 50))
      expect(journalCalls()).toEqual([])
      await closed(id, back)
    })

    it('the CLI stayed on the carried id on the new account (a prompt naming it), then a /clear: no journals exec', async () => {
      const id = `jr-stay-${tab.detachable ? 'kept' : 'clock'}`
      forgetRemoteHelperTab(id)
      const first = await started(id, tab, { ...extra, profileId: 'profile-a' })
      first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: OLD, transcript_path: transcript('profile-a', OLD) })
      await until('its conversation', () => remoteTabConversation(id) === OLD)
      const second = await restarted(id, first, { ...tab, reconnect: true }, { ...extra, profileId: 'profile-b' })
      second.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: OLD, source: 'resume', transcript_path: transcript('profile-b', OLD) })
      second.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: OLD, transcript_path: transcript('profile-b', OLD) })
      await until('its log line', () => logs.some((l) => l.includes(`[journals] ${id}: stayed on conversation ${OLD} on its machine after the switch; nothing to carry`)))
      second.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: OTHER, source: 'clear', transcript_path: transcript('profile-b', OTHER) })
      second.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: OTHER, transcript_path: transcript('profile-b', OTHER) })
      await until('the cleared conversation kept', () => remoteTabConversation(id) === OTHER)
      await new Promise((r) => setTimeout(r, 50))
      expect(journalCalls()).toEqual([])
      await closed(id, second)
    })

    it('a Restart on the same account, and a switch that starts a new conversation, run no journals exec', async () => {
      const id = `jr-none-${tab.detachable ? 'kept' : 'clock'}`
      forgetRemoteHelperTab(id)
      const first = await started(id, tab, { ...extra, profileId: 'profile-a' })
      first.holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: OLD, transcript_path: transcript('profile-a', OLD) })
      await until('its conversation', () => remoteTabConversation(id) === OLD)
      const same = await restarted(id, first, { ...tab, reconnect: true }, { ...extra, profileId: 'profile-a' })
      same.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: NEW, source: 'resume', transcript_path: transcript('profile-a', NEW) })
      await until('the new id kept', () => remoteTabConversation(id) === NEW)
      // Start a new conversation on the other account: no resume, so nothing is carried.
      const fresh = await restarted(id, same, { ...tab, reconnect: false }, { ...extra, profileId: 'profile-b', freshConversation: true })
      expect(argv(fresh.holder)).not.toContain('--resume')
      fresh.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: OTHER, transcript_path: transcript('profile-b', OTHER) })
      await until('the new conversation kept', () => remoteTabConversation(id) === OTHER)
      await new Promise((r) => setTimeout(r, 50))
      expect(journalCalls()).toEqual([])
      await closed(id, fresh)
    })
  })
}

describe('a start that carries nothing', () => {
  it('a closed tab forgets its account: opened again on another account, resuming the conversation by id, it carries nothing', async () => {
    const id = 'jr-closed'
    forgetRemoteHelperTab(id)
    const first = await started(id, PERSISTENT_TAB, { remoteVia: 'helper', profileId: 'profile-a' })
    first.holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: OLD, transcript_path: transcript('profile-a', OLD) })
    await until('its conversation', () => remoteTabConversation(id) === OLD)
    await closed(id, first)
    // The tab opened again, its saved conversation resumed by id (an SSH Persistent tab's reconnect).
    const again = await started(id, { ...PERSISTENT_TAB, reconnect: true }, { remoteVia: 'helper', profileId: 'profile-b', resume: { uuid: OLD, cwd: '/home/dev/work' } })
    const a = argv(again.holder)
    expect(a.slice(a.indexOf('--resume'), a.indexOf('--resume') + 2)).toEqual(['--resume', OLD])
    again.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: NEW, source: 'resume', transcript_path: transcript('profile-b', NEW) })
    await until('the new id kept', () => remoteTabConversation(id) === NEW)
    await new Promise((r) => setTimeout(r, 50))
    expect(journalCalls()).toEqual([])
    await closed(id, again)
  })

  it('a switch that does not carry the conversation, on a kept tab whose start before never came up, resumes nothing and carries nothing, though the tab has a conversation', async () => {
    const id = 'jr-uncarried'
    forgetRemoteHelperTab(id)
    // The tab restored on its saved conversation, on an account whose holder never came up.
    holdFails = true
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT_TAB, remoteVia: 'helper', profileId: 'profile-a', resume: { uuid: OLD, cwd: '/home/dev/work' } }, 100, 30)
    expect(first).not.toBeNull()
    await until('its hold refused', () => logs.some((l) => l.includes(`${remoteSessionId(id)}: nothing is started`)))
    expect(remoteTabConversation(id)).toBe(OLD)
    first!.kill()
    forgetRemoteHelperTab(id, true)
    holdFails = false
    // Switch Account with Carry conversation off: a Restart on the new account, no reconnect.
    const second = await started(id, PERSISTENT_TAB, { remoteVia: 'helper', profileId: 'profile-b' })
    expect(argv(second.holder).join(' ')).not.toMatch(/--resume|--continue/)
    second.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: NEW, transcript_path: transcript('profile-b', NEW) })
    await until('the new id kept', () => remoteTabConversation(id) === NEW)
    await new Promise((r) => setTimeout(r, 50))
    expect(journalCalls()).toEqual([])
    await closed(id, second)
  })
})

describe('the wiring through the helper', () => {
  it('a hook event\'s report and prompt reach the carry inside a try of their own, before the tab\'s signal goes on', () => {
    const code = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'main', 'remote-helper', 'index.ts'), 'utf8')
    expect(code).toMatch(/try \{\s*void journalCarries\.reported\(appPtyId, id, e\.payload\.transcript_path\)\s*if \(e\.kind === 'UserPromptSubmit'\) journalCarries\.prompted\(appPtyId, id\)\s*\} catch \{[^}]*\}\s*\}\s*signals\.event\(appPtyId, e\)/)
  })
})
