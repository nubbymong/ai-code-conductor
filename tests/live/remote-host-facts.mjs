#!/usr/bin/env node
/**
 * The first-hour facts of plan 2.1.3-beta.30 (section 6, step L7.1),
 * measured on GitHub-hosted runners.
 *
 * Run by the dispatch-only `remote-host-facts` jobs of ci.yml only, never on
 * a person's computer: on Windows it switches the machine's OpenSSH
 * DefaultShell between rounds and restarts its sshd. Everything it reaches is
 * the runner's own sshd on 127.0.0.1, which tests/live/windows-host-setup.ps1
 * set up (accounts, keys, the password-only second port, the policy).
 *
 *   node tests/live/remote-host-facts.mjs measure   the Windows facts over ssh
 *   node tests/live/remote-host-facts.mjs note      one fact a job step read (FACT_ID, FACT_ANSWER, FACT_DETAIL)
 *   node tests/live/remote-host-facts.mjs summary   the journal as a table in the job summary
 *   node tests/live/remote-host-facts.mjs f12-node  F12 under x64 Node: one unit file (F12_INSTALLED, F12_REPORT)
 *   node tests/live/remote-host-facts.mjs f21       F21 from the job's two Electron readings (F21_WITHOUT, F21_WITH)
 *   node tests/live/remote-host-facts.mjs reach <scenario>   F23.<scenario> (2.1.3-beta.42, REACH41 PR 1): what ssh says for one way a machine is out of reach
 *   node tests/live/remote-host-facts.mjs ping      F24 (REACH41 PR 1): the app's own ping on this system, through tests/live/remote-ping-facts.live.ts;
 *                                                   F25 and F26 (REACH41 PR 6) from the same file: the app's one answer (pingOnce) and this computer's address towards a host (addressToward)
 *
 * From the environment (no secret: passwords are read from the files the
 * set-up names, by the askpass stand-in only, and never printed):
 *   FACTS_OUT     the journal's folder (journal.jsonl, journal.md), uploaded
 *   FACTS_LEG     the leg: windows-x64, windows-arm64 or linux-x64
 *   FACTS_HOSTS   measure: the hosts file the set-up wrote
 *   FACTS_HELPER  measure: the session helper built on this runner (fact F6)
 *   FACTS_BIN     measure: a folder every account can read, for the stand-ins
 *   FACTS_EXPECT  summary: the fact ids this leg must answer, comma separated
 *   REACH_HOSTS   reach: the hosts file of a runner's own sshd (the Windows set-up's windows-hosts.json, or the POSIX step's: host, port,
 *                 ssh, sshdPid, accounts with a `standard` one holding user and key); only the scenarios that sign in need it
 *   FACTS_PING_FILE  ping: where tests/live/remote-ping-facts.live.ts writes its readings
 *   FACTS_SETUP_FILE setup: where tests/live/remote-setup-facts.live.ts writes its readings (fact F25, MACP41 stage 7)
 *
 * A fact is answered with what was seen, never with a pass: each journal line
 * says what came back and the detail it rests on, and one `FACT <id>` line per
 * answer goes to the log. The summary fails the job only when a fact the leg
 * must answer has no answer (not measured, or its measuring failed); a fact
 * whose answer is bad is recorded and the plan's fallback for it applies.
 *
 * The scripts sent are the plan's C1 wrapper around plain PowerShell texts:
 *   powershell.exe -NoProfile -NonInteractive -InputFormat None -EncodedCommand <base64 of UTF-16LE>
 * each starting with the same statement and ending through one closing step
 * that writes `AICC-EXIT <nonce> <status>` to standard error with a .NET call.
 * Values a host reports come back as the hex of their UTF-8 bytes.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { machine } from 'node:os'
import { join } from 'node:path'
import { askpassEnv, encode, exitLine, field, linesOf, psq, script, shown, unhex, wrapper, writeAskpass } from './windows-c1.mjs'

const env = process.env
const need = (name) => {
  const v = env[name]
  if (!v) throw new Error(`${name} is not set (see the header of tests/live/remote-host-facts.mjs)`)
  return v
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const oneLine = (d) => (typeof d === 'string' ? d : JSON.stringify(d)).replace(/\s+/g, ' ').slice(0, 2000)

// ---------------------------------------------------------------- the journal

function record(id, answer, detail) {
  const out = need('FACTS_OUT')
  mkdirSync(out, { recursive: true })
  const line = { fact: id, leg: need('FACTS_LEG'), answer, detail, at: new Date().toISOString() }
  appendFileSync(join(out, 'journal.jsonl'), `${JSON.stringify(line)}\n`)
  console.log(`FACT ${id} (${line.leg}): ${answer} | ${oneLine(detail)}`)
}

/** Set when a fact leaves the machine in a state no later fact can be read
 *  in (F8's lockdown variable still set): each fact after it is then
 *  recorded as not measured, with this reason, never with a wrong answer. */
let stopped = null

/** Measures one fact; a throw is recorded as not measured, never as an answer. */
async function fact(id, measure) {
  const t0 = Date.now()
  if (stopped) {
    record(id, 'not measured', { error: stopped })
    return
  }
  try {
    const { answer, detail } = await measure()
    record(id, answer, { ...detail, seconds: Math.round((Date.now() - t0) / 1000) })
  } catch (err) {
    record(id, 'not measured', { error: String(err?.stack ?? err).slice(0, 1500) })
  }
}

function readJournal() {
  const file = join(need('FACTS_OUT'), 'journal.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l))
}

// ---------------------------------------------------------------- the host side

const sha256 = (b) => createHash('sha256').update(b).digest('hex')

// ---------------------------------------------------------------- ssh

let hosts
let BIN
/** The image's own OpenSSH DefaultShell, as found before any round set one. */
let imageDefaultShell = null
let SSH = 'ssh'
const acct = (role) => {
  const a = hosts.accounts.find((x) => x.role === role)
  if (!a) throw new Error(`the hosts file has no ${role} account`)
  return a
}

function sshArgs(a, command, o) {
  const args = ['-o', 'ConnectTimeout=20', '-o', 'StrictHostKeyChecking=yes', '-o', 'ServerAliveInterval=15']
  if (o.password) args.push('-o', 'BatchMode=no', '-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no', '-o', 'NumberOfPasswordPrompts=1')
  else args.push('-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'PreferredAuthentications=publickey', '-i', a.key)
  args.push('-p', String(o.port ?? hosts.port), '-l', a.user, '--', hosts.host, command)
  return args
}

function sshEnvFor(a, o) {
  const e = { ...env }
  if (o.password) {
    if (!a.passwordFile) throw new Error(`${a.role} has no password`)
    Object.assign(e, askpassEnv(join(BIN, 'askpass.cmd'), a.passwordFile, join(BIN, 'prompts.jsonl')))
  }
  return e
}

/** Starts ssh; the caller writes standard input and reads both streams. */
function sshSpawn(a, command, o = {}) {
  return spawn(SSH, sshArgs(a, command, o), { env: sshEnvFor(a, o), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
}

/** Runs one command over ssh with `input` on standard input, to its end or
 *  `ms`. An ssh that cannot be started rejects: Node reports most such
 *  failures (ENOENT among them) as an 'error' event, not a throw, and the
 *  fact then reads not measured instead of the driver crashing. */
function ssh(a, command, o = {}) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now()
    const child = sshSpawn(a, command, o)
    const out = []
    const err = []
    let timedOut = false
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => err.push(d))
    child.stdin.on('error', () => {})
    const timer = setTimeout(() => { timedOut = true; child.kill() }, o.ms ?? 90_000)
    child.on('error', (e) => { clearTimeout(timer); reject(e) })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      resolve({ code, signal, timedOut, out: Buffer.concat(out), err: Buffer.concat(err), ms: Date.now() - t0 })
    })
    if (o.input) child.stdin.end(o.input)
    else child.stdin.end()
  })
}

/** Runs a script through the C1 wrapper. */
async function run(a, s, o = {}) {
  const r = await ssh(a, (o.prefix ?? '') + wrapper(encode(s.text)), o)
  return { ...r, exit: exitLine(r.err, s.nonce) }
}

const brief = (r) => ({ ssh: r.code, line: r.exit?.status ?? null, timedOut: r.timedOut || undefined, err: r.err.length ? shown(r.err, 300) : undefined })

// ---------------------------------------------------------------- the machine

function program(file, args, input) {
  const r = spawnSync(file, args, { input, windowsHide: true, timeout: 120_000 })
  return { code: r.status, out: Buffer.from(r.stdout ?? ''), err: Buffer.from(r.stderr ?? ''), error: r.error ? String(r.error) : undefined }
}
const WINDIR = () => env.WINDIR ?? 'C:\\Windows'
const PROGRAM_FILES = () => env.ProgramFiles ?? 'C:\\Program Files'
const SHELLS = () => [
  { name: 'cmd.exe', path: null },
  { name: 'Windows PowerShell', path: join(WINDIR(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') },
  { name: 'PowerShell 7', path: join(PROGRAM_FILES(), 'PowerShell', '7', 'pwsh.exe') },
  { name: 'Git Bash', path: join(PROGRAM_FILES(), 'Git', 'bin', 'bash.exe') },
]

/** Sets the OpenSSH DefaultShell (none: cmd.exe); each new connection reads it. */
function setShell(shell) {
  const reg = join(WINDIR(), 'System32', 'reg.exe')
  if (shell.path === null) {
    program(reg, ['delete', 'HKLM\\SOFTWARE\\OpenSSH', '/v', 'DefaultShell', '/f'])
    return true
  }
  if (!existsSync(shell.path)) return false
  const r = program(reg, ['add', 'HKLM\\SOFTWARE\\OpenSSH', '/v', 'DefaultShell', '/t', 'REG_SZ', '/d', shell.path, '/f'])
  if (r.code !== 0) throw new Error(`DefaultShell could not be set to ${shell.path}: ${r.err}`)
  return true
}

/** The name of the process that started the wrapper's powershell.exe: the outer shell that ran.
 *  Read as the administrator account: the parent comes from WMI, which a
 *  standard account's ssh logon is refused ("Access denied", run
 *  47488515976), and DefaultShell is the machine's, the same for each account. */
async function outerShell(a) {
  const s = script("$pp = ([wmi]('Win32_Process.Handle=''' + $PID + '''')).ParentProcessId; [Console]::Out.WriteLine('AICC-OUTER ' + [Diagnostics.Process]::GetProcessById($pp).ProcessName)")
  const r = await run(a, s)
  return field(r.out, 'AICC-OUTER')[0] ?? `none (${JSON.stringify(brief(r))})`
}

function alive(pid) {
  const r = program(join(WINDIR(), 'System32', 'tasklist.exe'), ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'])
  return r.out.toString('utf8').includes(`"${pid}"`)
}

function restartSshd() {
  const r = program(join(WINDIR(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', 'Restart-Service -Name sshd -Force; (Get-Service -Name sshd).Status'])
  return `${r.code} ${r.out.toString('utf8').trim()} ${r.err.toString('utf8').trim()}`.trim()
}

// ---------------------------------------------------------------- stand-ins

const STAND_IN = [
  "'use strict'",
  '// A program the facts start on the host: its mode, then the status it ends with.',
  'const mode = process.argv[2]',
  'const code = Number(process.argv[3] || 0)',
  "if (mode === 'stderr') process.stderr.write('AICC-STANDIN-ERR a line on standard error\\n')",
  "if (mode === 'utf8') process.stdout.write(Buffer.from('AICC-UTF8 \\u00e9\\u00f1\\u4e2d\\u2713\\n', 'utf8'))",
  "process.stdout.write('', () => process.stderr.write('', () => process.exit(code)))",
  '',
].join('\n')
const ECHO = [
  "'use strict'",
  '// Every byte of standard input back on standard output; at its end, the status asked for.',
  'const code = Number(process.argv[2] || 0)',
  "process.stdin.on('data', (d) => process.stdout.write(d))",
  "process.stdin.on('end', () => process.stdout.write('', () => process.exit(code)))",
  'process.stdin.resume()',
  '',
].join('\n')
const HASH = [
  "'use strict'",
  "// F4's native reader: standard input as base64 lines, each decoded and hashed; the same progress and hash lines as the scripts'.",
  "const h = require('crypto').createHash('sha256')",
  'let n = 0',
  'let next = 262144',
  "let rest = ''",
  "const take = (l) => { l = l.trim(); if (!l) return; const b = Buffer.from(l, 'base64'); h.update(b); n += b.length; if (n >= next) { process.stdout.write('AICC-GOT ' + n + '\\n'); next += 262144 } }",
  "process.stdin.setEncoding('latin1')",
  "process.stdin.on('data', (d) => { rest += d; const ls = rest.split('\\n'); rest = ls.pop(); for (const l of ls) take(l) })",
  "process.stdin.on('end', () => { take(rest); process.stdout.write('AICC-HASH ' + n + ' ' + h.digest('hex') + '\\n', () => process.exit(0)) })",
  '',
].join('\n')

function prepareBin() {
  mkdirSync(BIN, { recursive: true })
  program(join(WINDIR(), 'System32', 'icacls.exe'), [BIN, '/grant', '*S-1-5-32-545:(OI)(CI)RX'])
  copyFileSync(process.execPath, join(BIN, 'node.exe'))
  writeFileSync(join(BIN, 'standin.cjs'), STAND_IN)
  writeFileSync(join(BIN, 'echo.cjs'), ECHO)
  writeFileSync(join(BIN, 'hash.cjs'), HASH)
  writeAskpass(BIN, join(BIN, 'node.exe'))
  copyFileSync(need('FACTS_HELPER'), join(BIN, 'aicc-helper.exe'))
}
const VALUES = () => [
  `$aiccNode = ${psq(join(BIN, 'node.exe'))}`,
  `$aiccStandIn = ${psq(join(BIN, 'standin.cjs'))}`,
  `$aiccEcho = ${psq(join(BIN, 'echo.cjs'))}`,
  `$aiccHash = ${psq(join(BIN, 'hash.cjs'))}`,
  `$aiccHelper = ${psq(join(BIN, 'aicc-helper.exe'))}`,
]
/** The prompts the askpass stand-in was given, in order. */
function prompts() {
  const f = join(BIN, 'prompts.jsonl')
  if (!existsSync(f)) return []
  return readFileSync(f, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l))
}

// ---------------------------------------------------------------- the facts

const WHO = [
  "foreach ($n in 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP') { $v = [Environment]::GetEnvironmentVariable($n); $e = if ([string]::IsNullOrEmpty($v)) { 'unset' } elseif ([IO.Directory]::Exists($v)) { 'exists' } else { 'missing' }; [Console]::Out.WriteLine('AICC-VAR ' + $n + ' ' + (Hex $v) + ' ' + $e) }",
  "[Console]::Out.WriteLine('AICC-LOCALAPPDATA ' + (Hex ([Environment]::GetFolderPath('LocalApplicationData'))))",
  "[Console]::Out.WriteLine('AICC-WHO ' + (Hex ([Security.Principal.WindowsIdentity]::GetCurrent().Name)))",
]
const readWho = (r) => ({
  who: unhex(field(r.out, 'AICC-WHO')[0]),
  vars: Object.fromEntries(field(r.out, 'AICC-VAR').map((l) => { const [n, h, e] = l.split(' '); return [n, { value: unhex(h), state: e }] })),
  localAppData: unhex(field(r.out, 'AICC-LOCALAPPDATA')[0]),
})

const PROFILE_LIST = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList'
const profileKnown = (sid) => program(join(WINDIR(), 'System32', 'reg.exe'), ['query', `${PROFILE_LIST}\\${sid}`, '/v', 'ProfileImagePath']).code === 0

async function f3() {
  const std = acct('standard')
  const before = profileKnown(std.sid)
  const r = await run(std, script(WHO))
  const after = profileKnown(std.sid)
  const w = readWho(r)
  const made = !before && after
  const folders = ['USERPROFILE', 'LOCALAPPDATA', 'TEMP'].every((n) => w.vars[n]?.state === 'exists')
  return {
    answer: r.exit?.status === 0 ? `${made ? 'yes' : 'no'}: the first ssh key logon ${made ? 'made' : 'did not make'} the profile; the three folders ${folders ? 'all exist' : 'do not all exist'} in it` : 'no: the first key logon did not run the script',
    detail: { profileBefore: before, profileAfter: after, ...w, run: brief(r) },
  }
}

async function f1() {
  const std = acct('standard')
  const setup = JSON.parse(readFileSync(join(need('FACTS_OUT'), 'setup.json'), 'utf8'))
  const ok = (r) => r.code === 0 && r.exit?.status === 0
  const s = () => script("[Console]::Out.WriteLine('AICC-UP yes')")
  const keyOn22 = await run(std, s())
  const keyOn2223 = await run(std, s(), { port: hosts.passwordPort })
  const pwOn2223 = await run(std, s(), { port: hosts.passwordPort, password: true })
  const pwOn22 = await run(std, s(), { password: true })
  const second = ok(pwOn2223) && !ok(keyOn2223) && !ok(pwOn22) && ok(keyOn22)
  // The service as the image had it, read before the set-up added or started
  // anything ('no sshd service', or its status and start type), then after.
  const before = setup['F1-server']?.serviceBefore
  const asFound = typeof before === 'string' ? before : before ? `${before.status}, ${before.startType}` : 'not read'
  return {
    answer: `${setup['F1-server']?.installedBy ?? 'unknown'}; the service as found: ${asFound}; after the set-up: ${setup['F1-service']?.status}; ${setup['F1-server']?.sshdV || setup['F1-server']?.sshdFileVersion}; second password-only port: ${second ? 'yes' : 'no'}`,
    detail: { server: setup['F1-server'], service: setup['F1-service'], keyOn22: brief(keyOn22), keyOn2223: brief(keyOn2223), passwordOn2223: brief(pwOn2223), passwordOn22: brief(pwOn22), sshProgram: setup['ssh-program'] },
  }
}

const REQUIRED = ['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATHEXT', 'Path', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'ProgramData', 'ALLUSERSPROFILE', 'ProgramFiles', 'CommonProgramFiles', 'USERNAME', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'OS']

async function f17() {
  const std = acct('standard')
  const names = `foreach ($n in ${REQUIRED.map(psq).join(', ')}) { $v = [Environment]::GetEnvironmentVariable($n); [Console]::Out.WriteLine('AICC-NAME ' + $n + ' ' + $(if ([string]::IsNullOrEmpty($v)) { 'absent' } else { 'present' })) }`
  const first = await run(std, script([names, "[Environment]::SetEnvironmentVariable('AICC_FACT_VAR', 'from-the-account', 'User')", "[Console]::Out.WriteLine('AICC-SET ok')"]))
  const second = await run(std, script("[Console]::Out.WriteLine('AICC-GOT ' + (Hex ([Environment]::GetEnvironmentVariable('AICC_FACT_VAR'))))"))
  const present = Object.fromEntries(field(first.out, 'AICC-NAME').map((l) => l.split(' ')))
  const missing = REQUIRED.filter((n) => present[n] !== 'present')
  const got = unhex(field(second.out, 'AICC-GOT')[0])
  return {
    answer: `the logon has ${REQUIRED.length - missing.length} of the ${REQUIRED.length} required names${missing.length ? ` (missing: ${missing.join(', ')})` : ''}; a variable set for the account ${got === 'from-the-account' ? 'arrives' : 'does not arrive'} at the next logon`,
    detail: { missing, set: brief(first), got, read: brief(second) },
  }
}

const F9_BODY = [
  "$d = [IO.Path]::Combine([Environment]::GetFolderPath('LocalApplicationData'), 'aicc-f9-' + [Guid]::NewGuid().ToString('N'))",
  '$null = [IO.Directory]::CreateDirectory($d)',
  '$acl = [IO.Directory]::GetAccessControl($d)',
  "[Console]::Out.WriteLine('AICC-OWNER ' + (Hex ($acl.GetOwner([Security.Principal.NTAccount]).Value)))",
  "[Console]::Out.WriteLine('AICC-SDDL ' + $acl.GetSecurityDescriptorSddlForm('Owner, Access'))",
  "foreach ($rule in $acl.GetAccessRules($true, $true, [Security.Principal.NTAccount])) { [Console]::Out.WriteLine('AICC-RULE ' + (Hex ($rule.IdentityReference.Value + ' ' + $rule.AccessControlType + ' ' + $rule.FileSystemRights + ' inherited=' + $rule.IsInherited))) }",
  '[IO.Directory]::Delete($d)',
]
const readF9 = (r) => ({ owner: unhex(field(r.out, 'AICC-OWNER')[0]), sddl: field(r.out, 'AICC-SDDL')[0] ?? null, rules: field(r.out, 'AICC-RULE').map(unhex), run: brief(r) })

async function f9() {
  const std = readF9(await run(acct('standard'), script(F9_BODY)))
  const admin = readF9(await run(acct('administrator'), script(F9_BODY)))
  return { answer: `standard account: owner ${std.owner}; administrator: owner ${admin.owner}`, detail: { standard: std, administrator: admin } }
}

async function f18() {
  const admin = acct('administrator')
  const r = await run(admin, script([
    "[Console]::Out.WriteLine('AICC-ADMIN ' + ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))",
    '$g = & whoami.exe /groups /fo csv',
    "foreach ($l in $g) { if ($l -match 'S-1-16-') { [Console]::Out.WriteLine('AICC-LEVEL ' + (Hex $l)) } }",
    ...F9_BODY,
  ]))
  const elevated = field(r.out, 'AICC-ADMIN')[0]
  const level = field(r.out, 'AICC-LEVEL').map(unhex)
  const f = readF9(r)
  return {
    answer: r.exit?.status === 0 ? `signs in: yes; token elevated: ${elevated === 'True' ? 'yes' : 'no'} (${level.join('; ')}); what it makes is owned by ${f.owner}` : `signs in: no (${JSON.stringify(brief(r))})`,
    detail: { elevated, level, made: f, run: brief(r) },
  }
}

const DPAPI = [
  "[void][Reflection.Assembly]::Load('System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')",
  "try { $p = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes('aicc-f19'), $null, 'CurrentUser'); $u = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($p, $null, 'CurrentUser')); [Console]::Out.WriteLine('AICC-DPAPI ' + ($u -eq 'aicc-f19')) } catch { [Console]::Out.WriteLine('AICC-DPAPI error ' + (Hex $_.Exception.Message)) }",
]
const readDpapi = (r) => { const v = field(r.out, 'AICC-DPAPI')[0] ?? 'no answer'; return v.startsWith('error ') ? `error: ${unhex(v.slice(6))}` : v }

async function f19() {
  const std = acct('standard')
  const key = await run(std, script(DPAPI))
  const pw = await run(std, script(DPAPI), { port: hosts.passwordPort, password: true })
  const k = readDpapi(key)
  return { answer: `in a key logon: ${k === 'True' ? 'yes' : `no (${k})`}; in a password logon: ${readDpapi(pw) === 'True' ? 'yes' : `no (${readDpapi(pw)})`}`, detail: { key: k, keyRun: brief(key), password: readDpapi(pw), passwordRun: brief(pw) } }
}

const F15_COMMANDS = [
  'Get-ExecutionPolicy',
  'Get-Date',
  'Get-FileHash -LiteralPath ([Environment]::GetFolderPath(\'Windows\') + \'\\win.ini\')',
  'ConvertTo-Json -InputObject 1',
  'Get-Item -LiteralPath ([Environment]::GetFolderPath(\'Windows\'))',
  'Get-Process -Id $PID',
  'Start-Sleep -Milliseconds 1',
  'Get-LocalUser -Name $env:USERNAME',
  'Get-CimInstance -ClassName Win32_OperatingSystem',
  'Get-NetIPAddress -AddressFamily IPv4',
  'Add-Type -TypeDefinition \'public class AiccF15 {}\'',
  'Import-Module Microsoft.PowerShell.Archive',
  '[Security.Cryptography.SHA256]::Create().ComputeHash([byte[]](1, 2, 3))',
]

async function f15() {
  const std = acct('standard')
  const r = await run(std, script([
    "try { [Console]::Out.WriteLine('AICC-POLICY ' + (Get-ExecutionPolicy)) } catch { [Console]::Out.WriteLine('AICC-POLICY unread') }",
    `foreach ($c in ${F15_COMMANDS.map(psq).join(', ')}) { try { $null = & ([scriptblock]::Create($c)); [Console]::Out.WriteLine('AICC-CMD ok ' + (Hex $c)) } catch { [Console]::Out.WriteLine('AICC-CMD blocked ' + (Hex $c) + ' ' + (Hex $_.Exception.Message)) } }`,
  ]))
  const rows = field(r.out, 'AICC-CMD').map((l) => { const [state, c, m] = l.split(' '); return { command: unhex(c), state, why: m ? unhex(m).slice(0, 200) : undefined } })
  const blocked = rows.filter((x) => x.state !== 'ok')
  return {
    answer: `the encoded script ${r.exit?.status === 0 ? 'runs' : 'does not run'} under policy ${field(r.out, 'AICC-POLICY')[0] ?? '?'}; blocked: ${blocked.length ? blocked.map((x) => x.command.split(' ')[0]).join(', ') : 'none of those tried'}`,
    detail: { rows, run: brief(r) },
  }
}

async function f8() {
  const std = acct('standard')
  const probe = () => script([
    "'AICC-LANG ' + $ExecutionContext.SessionState.LanguageMode",
    "try { $null = [Convert]::ToBase64String([byte[]](1, 2)); 'AICC-CLM convert ok' } catch { 'AICC-CLM convert ' + $_.Exception.Message }",
    "try { $null = [Environment]::GetFolderPath('LocalApplicationData'); 'AICC-CLM environment ok' } catch { 'AICC-CLM environment ' + $_.Exception.Message }",
    "try { $null = [Security.Cryptography.SHA256]::Create(); 'AICC-CLM sha256 ok' } catch { 'AICC-CLM sha256 ' + $_.Exception.Message }",
    "try { $null = [Console]::OpenStandardInput(); 'AICC-CLM console ok' } catch { 'AICC-CLM console ' + $_.Exception.Message }",
    "try { $null = [IO.File]::Exists('C:\\'); 'AICC-CLM file ok' } catch { 'AICC-CLM file ' + $_.Exception.Message }",
  ])
  const lang = (r) => field(r.out, 'AICC-LANG')[0] ?? 'none'
  const control = await run(std, probe())
  // Two ways to put the logon's Windows PowerShell in Constrained Language
  // mode: the variable for the one process (cmd.exe is the outer shell here),
  // and the same variable set for the machine, taken off again at once.
  const inProcess = await run(std, probe(), { prefix: 'set __PSLockdownPolicy=4&& ' })
  const reg = join(WINDIR(), 'System32', 'reg.exe')
  const key = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'
  let machineWide
  let off
  let after
  const set = program(reg, ['add', key, '/v', '__PSLockdownPolicy', '/t', 'REG_SZ', '/d', '4', '/f'])
  try {
    machineWide = await run(std, probe())
  } finally {
    off = program(reg, ['delete', key, '/v', '__PSLockdownPolicy', '/f'])
    // Every fact after this one signs in to Windows PowerShell again: were
    // the machine variable still set, each would run in Constrained Language
    // mode and answer wrongly. So a new logon must read FullLanguage, or the
    // measuring stops here and every later fact reads not measured.
    after = await run(std, probe()).catch((e) => ({ out: Buffer.alloc(0), err: Buffer.from(String(e)), code: null }))
    if (lang(after) !== 'FullLanguage') stopped = `F8 could not take the machine's __PSLockdownPolicy off again (reg delete exited ${off.code}): a new logon reads ${lang(after)}, not FullLanguage, so no fact after F8 is measured`
  }
  const clm = [inProcess, machineWide].find((r) => lang(r) === 'ConstrainedLanguage')
  const rows = clm ? field(clm.out, 'AICC-CLM') : []
  return {
    answer: clm
      ? `the probe reads ConstrainedLanguage first (for the process: ${lang(inProcess)}; for the machine: ${lang(machineWide)}; control ${lang(control)}); .NET calls: ${rows.map((x) => x.split(' ')[0] + (x.includes(' ok') ? ' ok' : ' refused')).join(', ')}; the closing line ${clm.exit ? 'came back' : 'did not come back'}`
      : `the mode could not be set either way (for the process it read ${lang(inProcess)}, for the machine ${lang(machineWide)}; control ${lang(control)})`,
    detail: { control: lang(control), inProcess: lang(inProcess), machineWide: lang(machineWide), machineVariableSet: set.code, machineVariableOff: off.code, afterTakenOff: lang(after), stopped, rows, out: clm ? shown(clm.out, 1500) : null, run: clm ? brief(clm) : brief(inProcess) },
  }
}

async function f14() {
  const std = acct('standard')
  const forms = "[void][Reflection.Assembly]::Load('System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089')"
  const child = encode([
    forms,
    "try { $i = [Windows.Forms.Clipboard]::GetImage(); if ($null -eq $i) { 'AICC-GOT none' } else { $c = $i.GetPixel(3, 5); 'AICC-GOT ' + $i.Width + 'x' + $i.Height + ' ' + $c.R + ',' + $c.G + ',' + $c.B } } catch { 'AICC-GOT error ' + $_.Exception.Message }",
  ].join('\n'))
  const r = await run(std, script([
    forms,
    "[void][Reflection.Assembly]::Load('System.Drawing, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')",
    "[Console]::Out.WriteLine('AICC-APT ' + [Threading.Thread]::CurrentThread.GetApartmentState())",
    '$bmp = [Drawing.Bitmap]::new(64, 48)',
    '$bmp.SetPixel(3, 5, [Drawing.Color]::FromArgb(255, 10, 200, 30))',
    "try { [Windows.Forms.Clipboard]::SetImage($bmp); [Console]::Out.WriteLine('AICC-SET ok') } catch { [Console]::Out.WriteLine('AICC-SET error ' + $_.Exception.Message) }",
    `$o = & powershell.exe -NoProfile -NonInteractive -Sta -EncodedCommand ${child}`,
    "[Console]::Out.WriteLine('AICC-CHILD ' + ($o -join ' | '))",
  ]))
  const set = field(r.out, 'AICC-SET')[0] ?? 'no answer'
  const got = field(r.out, 'AICC-CHILD')[0] ?? 'no answer'
  return { answer: `the write: ${set}; the child reads: ${got}`, detail: { apartment: field(r.out, 'AICC-APT')[0], set, got, run: brief(r) } }
}

async function f6() {
  const std = acct('standard')
  const sid = 'aiccfactsf6'
  const store = "$store = [IO.Path]::Combine([Environment]::GetFolderPath('LocalApplicationData'), 'aicc-facts', 'store')"
  const hold = await run(std, script([store, "$ErrorActionPreference = 'Continue'", `& $aiccHelper hold --store $store --session ${sid} --detach --away 900`, 'Close-Aicc $LASTEXITCODE'], { values: VALUES() }))
  const recLine = linesOf(hold.out).find((l) => l.trim().startsWith('{'))
  const rec = recLine ? JSON.parse(recLine) : null
  const pid = rec?.pid
  const note = hold.err.toString('utf8').split(/\r?\n/).filter((l) => l.includes('aicc-helper')).join(' ')
  const list = async () => {
    const r = await run(std, script([store, "$ErrorActionPreference = 'Continue'", '& $aiccHelper list --store $store', 'Close-Aicc $LASTEXITCODE'], { values: VALUES() }))
    const l = linesOf(r.out).find((x) => x.trim().startsWith('{'))
    const sessions = l ? JSON.parse(l).sessions ?? [] : []
    return sessions.some((x) => x.session === sid)
  }
  if (!pid) return { answer: 'no: hold --detach gave no holder record', detail: { hold: brief(hold), out: shown(hold.out), note } }
  await sleep(5000)
  const afterExec = alive(pid)
  const listedAfterExec = await list()
  const restart = restartSshd()
  await sleep(5000)
  const afterRestart = alive(pid)
  const listedAfterRestart = await list()
  program(join(WINDIR(), 'System32', 'taskkill.exe'), ['/PID', String(pid), '/F'])
  return {
    answer: `the holder outlives the exec and the connection: ${afterExec ? 'yes' : 'no'}; an sshd restart: ${afterRestart ? 'yes' : 'no'}; the job reading: ${note.includes('does not let a process leave it') ? 'the job does not let it leave' : 'no note (it left the job)'}`,
    detail: { pid, afterExec, listedAfterExec, restart, afterRestart, listedAfterRestart, note, hold: brief(hold) },
  }
}

async function f16() {
  const out = {}
  const summary = []
  for (const role of ['non-ascii-name', 'space-name', 'non-ascii-profile']) {
    const a = acct(role)
    const key = await run(a, script(WHO))
    const mark = prompts().length
    const pw = await run(a, script(WHO), { port: hosts.passwordPort, password: true })
    const asked = prompts().slice(mark)
    const prompt = asked.length ? asked[asked.length - 1] : null
    const want = `${a.user}@${hosts.host}'s password: `
    const row = {
      user: a.user, keyPlace: a.keyPlace, profileMadeBy: a.profileMadeBy,
      key: { ...brief(key), ...readWho(key) },
      password: { ...brief(pw), ...readWho(pw) },
      prompt: prompt?.prompt ?? null, promptHex: prompt?.hex ?? null, prompts: asked.length,
      promptIsSshs: prompt?.prompt === want || prompt?.prompt === want.trimEnd(),
    }
    // A name a Match User rule did not match: its key in its profile, as the plan's second way (L7.2).
    if (key.exit?.status !== 0 && pw.exit?.status === 0 && row.password.vars.USERPROFILE?.value) {
      const ssh = join(row.password.vars.USERPROFILE.value, '.ssh')
      mkdirSync(ssh, { recursive: true })
      const file = join(ssh, 'authorized_keys')
      writeFileSync(file, readFileSync(`${a.key}.pub`))
      const icacls = join(WINDIR(), 'System32', 'icacls.exe')
      program(icacls, [file, '/setowner', '*S-1-5-32-544'])
      program(icacls, [file, '/inheritance:r', '/grant:r', `*${a.sid}:R`, '*S-1-5-18:F', '*S-1-5-32-544:F'])
      const again = await run(a, script(WHO))
      row.keyInProfile = brief(again)
    }
    out[role] = row
    summary.push(`${role}: key ${key.exit?.status === 0 ? 'yes' : 'no'}${row.keyInProfile ? ` (in its profile: ${row.keyInProfile.line === 0 ? 'yes' : 'no'})` : ''}, password ${pw.exit?.status === 0 ? 'yes' : 'no'}, profile ${row.key.vars.USERPROFILE?.value ?? row.password.vars.USERPROFILE?.value ?? '?'}, prompt ${row.promptIsSshs ? "ssh's own" : JSON.stringify(row.prompt)}`)
  }
  return { answer: summary.join('; '), detail: out }
}

async function f22() {
  const wsl = join(WINDIR(), 'System32', 'wsl.exe')
  const text = (b) => (b.includes(0) ? b.toString('utf16le') : b.toString('utf8')).replace(/\0/g, '').trim()
  if (!existsSync(wsl)) return { answer: 'no: no wsl.exe on this image', detail: {} }
  const status = program(wsl, ['--status'])
  const list = program(wsl, ['--list', '--quiet'])
  const distros = list.code === 0 ? text(list.out).split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : []
  return {
    answer: distros.length ? `yes: wsl.exe with ${distros.join(', ')}` : 'no: wsl.exe is there with no distribution installed, so DefaultShell set to it cannot be tried',
    detail: { status: { code: status.code, text: text(Buffer.concat([status.out, status.err])).slice(0, 600) }, list: { code: list.code, text: text(Buffer.concat([list.out, list.err])).slice(0, 600) }, bashExe: existsSync(join(WINDIR(), 'System32', 'bash.exe')) },
  }
}

// F2, F4, F5.1 and F7: one round per outer shell.

/** A script whose encoded text has `want`: '/' and '+' inside and '=' last,
 *  or ending with '/' or '+'. A comment after the closing step carries the
 *  filler, so the text's last characters are the filler's. */
function shaped(body, want) {
  const base = script(body)
  // A '?' (0x3f) or '>' (0x3e) whose byte is the third of a base64 group
  // reads as '/' or '+'; U+3F3F and U+3E3E end the text on one.
  const fillers = want === 'mid'
    ? [0, 1, 2].flatMap((j) => [0, 1, 2].map((t) => `${'o'.repeat(j)}?oo>${'x'.repeat(t)}`))
    : [0, 1, 2].map((j) => `${'o'.repeat(j)}${String.fromCodePoint(want === 'end-slash' ? 0x3f3f : 0x3e3e)}`)
  for (const f of fillers) {
    const b = encode(`${base.text}\n# ${f}`)
    const inner = b.replace(/=+$/, '').slice(16, -1)
    const ok = want === 'mid' ? inner.includes('/') && inner.includes('+') && b.endsWith('=')
      : want === 'end-slash' ? b.endsWith('/') : b.endsWith('+')
    if (ok && !b.startsWith('/')) return { ...base, b64: b }
  }
  throw new Error(`no filler gave an encoded text shaped ${want}`)
}

const STATUSES = [0, 1, 2, 3, 4, 97, 70000]
const CONSOLE = [
  "$enc = 'took'; try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) } catch { $enc = 'failed: ' + $_.Exception.Message }",
  "$con = 'yes'; try { $null = [Console]::Title } catch { $con = 'no' }",
  "$cp = 'unread'; try { $cp = [Console]::OutputEncoding.CodePage } catch { }",
  "[Console]::Out.WriteLine('AICC-CONSOLE console=' + $con + ' out-redirected=' + [Console]::IsOutputRedirected + ' err-redirected=' + [Console]::IsErrorRedirected + ' in-redirected=' + [Console]::IsInputRedirected + ' codepage=' + $cp + ' encoding=' + (Hex $enc))",
]
const callForm = (form, args, eapContinue = false) => form === 1
  ? [...(eapContinue ? ["$ErrorActionPreference = 'Continue'"] : []), `& $aiccNode ${args}`, 'Close-Aicc $LASTEXITCODE']
  : [`$psi = [Diagnostics.ProcessStartInfo]::new($aiccNode, ('"' + ${args.split(' ')[0]} + '" ' + ${psq(args.split(' ').slice(1).join(' '))}))`, '$psi.UseShellExecute = $false', '$p = [Diagnostics.Process]::Start($psi)', '$p.WaitForExit()', 'Close-Aicc $p.ExitCode']

async function f2Shell(std) {
  const r = {}
  const enc = {}
  for (const want of ['mid', 'end-slash', 'end-plus']) {
    // A tag with a word after it: `field` reads `<tag> <value>` lines only.
    const s = shaped("[Console]::Out.WriteLine('AICC-SHAPED came')", want)
    const x = await ssh(std, wrapper(s.b64))
    enc[want] = { ok: field(x.out, 'AICC-SHAPED')[0] === 'came' && exitLine(x.err, s.nonce)?.status === 0, ssh: x.code, tail: s.b64.slice(-6) }
  }
  r.encodings = enc
  const con = await run(std, script(CONSOLE))
  const c = field(con.out, 'AICC-CONSOLE')[0] ?? 'none'
  r.console = c.replace(/encoding=([0-9A-F]+)/, (_, h) => `encoding=${unhex(h)}`)
  r.statuses = {}
  for (const form of [1, 2]) {
    const rows = []
    for (const st of STATUSES) {
      const x = await run(std, script(callForm(form, `$aiccStandIn plain ${st}`), { values: VALUES() }))
      rows.push({ status: st, line: x.exit?.status ?? null, before: x.exit?.before || undefined, ssh: x.code })
    }
    r.statuses[`form${form}`] = rows
  }
  r.stderr = {}
  for (const eap of ['Stop', 'Continue']) {
    const x = await run(std, script(callForm(1, '$aiccStandIn stderr 0', eap === 'Continue'), { values: VALUES() }))
    const line = x.err.toString('utf8').split(/\r?\n/).find((l) => l.includes('AICC-STANDIN-ERR'))
    r.stderr[`eap${eap}`] = { arrives: Boolean(line), inFront: line ? line.slice(0, line.indexOf('AICC-STANDIN-ERR')) : null, line: x.exit?.status ?? null, trap: x.err.toString('utf8').includes('AICC-TRAP'), err: shown(x.err, 600) }
  }
  const u = await run(std, script(callForm(1, '$aiccStandIn utf8 0'), { values: VALUES() }))
  const sent = Buffer.from('AICC-UTF8 \u00e9\u00f1\u4e2d\u2713', 'utf8')
  const at = u.out.indexOf(Buffer.from('AICC-UTF8 '))
  const got = at >= 0 ? u.out.subarray(at, at + sent.length) : Buffer.alloc(0)
  r.utf8 = { unchanged: got.equals(sent), gotHex: u.out.subarray(Math.max(at, 0), Math.max(at, 0) + 40).toString('hex') }
  const all = (form) => r.statuses[form].every((x) => x.line === x.status)
  const sshAll = (form) => r.statuses[form].every((x) => x.ssh === (x.status > 254 ? 1 : x.status))
  r.verdict = `encodings ${Object.values(enc).every((x) => x.ok) ? 'all three come back' : `not all (${Object.entries(enc).filter(([, v]) => !v.ok).map(([k]) => k).join(', ')})`}; the status line carries every status: form 1 ${all('form1') ? 'yes' : 'no'}, form 2 ${all('form2') ? 'yes' : 'no'}; ssh's own status: form 1 ${sshAll('form1') ? 'yes' : 'no'}, form 2 ${sshAll('form2') ? 'yes' : 'no'}; a stand-in's standard error line ${r.stderr.eapStop.arrives ? `arrives (in front: ${JSON.stringify(r.stderr.eapStop.inFront)})` : 'does not arrive'}${r.stderr.eapStop.trap ? ', and under Stop it ends the script through the trap' : ''}; letters outside ASCII ${r.utf8.unchanged ? 'unchanged' : 'changed'}; ${r.console}`
  return r
}

/** Bytes every value 0..255 takes, 4 MiB, the same on each run. */
function pattern(size) {
  const b = Buffer.alloc(size)
  let seed = createHash('sha256').update('aicc-facts').digest()
  for (let i = 0; i < size; i += 32) {
    seed = createHash('sha256').update(seed).digest()
    seed.copy(b, i, 0, Math.min(32, size - i))
  }
  for (let i = 0; i < 256; i++) b[i] = i
  return b
}

/** F4's reading of the exec's standard input handle: its file type and its
 *  mode bits (FILE_SYNCHRONOUS_IO_ALERT 0x10, _NONALERT 0x20; neither: the
 *  handle is for overlapped reads, which .NET's console stream does not
 *  make: its read is a plain synchronous ReadFile). */
const STDIN_MODE = [
  "$src = 'using System; using System.Runtime.InteropServices; public static class AiccStdin { [DllImport(\"kernel32.dll\")] public static extern IntPtr GetStdHandle(int n); [DllImport(\"kernel32.dll\")] public static extern int GetFileType(IntPtr h); [StructLayout(LayoutKind.Sequential)] public struct Io { public IntPtr Status; public IntPtr Info; } [DllImport(\"ntdll.dll\")] public static extern int NtQueryInformationFile(IntPtr h, out Io io, out int mode, int len, int cls); public static string Read() { IntPtr h = GetStdHandle(-10); Io io; int mode; int st = NtQueryInformationFile(h, out io, out mode, 4, 16); return GetFileType(h) + \" \" + st.ToString(\"x\") + \" \" + mode.ToString(\"x\"); } }'",
  'Add-Type -TypeDefinition $src',
  "[Console]::Out.WriteLine('AICC-STDIN ' + [AiccStdin]::Read())",
]
const readStdinMode = (out) => {
  const [type, status, mode] = (field(out, 'AICC-STDIN')[0] ?? '').split(' ')
  if (mode === undefined) return null
  const m = parseInt(mode, 16)
  return { fileType: Number(type) === 3 ? 'pipe' : `type ${type}`, ntStatus: status, mode, reads: m & 0x30 ? 'synchronous' : 'overlapped' }
}

const HASH_LINE = "$null = $h.TransformFinalBlock([Array]::CreateInstance([byte], 0), 0, 0); [Console]::Out.WriteLine('AICC-HASH ' + $n + ' ' + [BitConverter]::ToString($h.Hash).Replace('-', '').ToLowerInvariant())"
const HASHER = '$h = [Security.Cryptography.SHA256]::Create(); $n = 0; $next = 262144'
const READ_LINES = "while ($true) { $l = $r.ReadLine(); if ($null -eq $l) { break }; $l = $l.Trim(); if ($l.Length -eq 0) { continue }; $b = [Convert]::FromBase64String($l); $null = $h.TransformBlock($b, 0, $b.Length, $null, 0); $n += $b.Length; if ($n -ge $next) { [Console]::Out.WriteLine('AICC-GOT ' + $n); $next += 262144 } }"
const READ_RAW = "while (($k = $in.Read($buf, 0, $buf.Length)) -gt 0) { $null = $h.TransformBlock($buf, 0, $k, $null, 0); $n += $k; if ($n -ge $next) { [Console]::Out.WriteLine('AICC-GOT ' + $n); $next += 262144 } }"
/** The exec's standard input as a FileStream opened for overlapped reads
 *  (isAsync): each read then carries its own OVERLAPPED and waits for it,
 *  which is how a handle opened for overlapped reads must be read. The
 *  handle comes from mscorlib's own GetStdHandle, reached by reflection:
 *  .NET calls only, no Add-Type, so the reader stays inside C3's rules. */
const OVERLAPPED_STDIN = [
  "$w32 = [Object].Assembly.GetType('Microsoft.Win32.Win32Native')",
  "$hIn = [IntPtr]$w32.GetMethod('GetStdHandle', [Reflection.BindingFlags]'NonPublic, Static').Invoke($null, [object[]]@([int]-10))",
  '$in = [IO.FileStream]::new([Microsoft.Win32.SafeHandles.SafeFileHandle]::new($hIn, $false), [IO.FileAccess]::Read, 65536, $true)',
]
/** The script says it is ready before it reads a byte, then how far it came
 *  after each 256 KiB. `lines` and `raw` read through .NET's console stream
 *  ([Console]::OpenStandardInput), the readers of the first answer;
 *  `overlapped-lines` and `overlapped-raw` through OVERLAPPED_STDIN; `native`
 *  leaves its standard input to a Node child (hash.cjs) that reads the lines. */
const UPLOAD_READERS = {
  lines: [
    "[Console]::Out.WriteLine('AICC-READY lines')",
    '$r = [IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::ASCII)',
    HASHER,
    READ_LINES,
    HASH_LINE,
  ],
  raw: [
    "[Console]::Out.WriteLine('AICC-READY raw')",
    '$in = [Console]::OpenStandardInput(); $buf = [Array]::CreateInstance([byte], 65536)',
    HASHER,
    READ_RAW,
    HASH_LINE,
  ],
  'overlapped-lines': [
    ...OVERLAPPED_STDIN,
    "[Console]::Out.WriteLine('AICC-READY overlapped-lines')",
    '$r = [IO.StreamReader]::new($in, [Text.Encoding]::ASCII)',
    HASHER,
    READ_LINES,
    HASH_LINE,
  ],
  'overlapped-raw': [
    ...OVERLAPPED_STDIN,
    "[Console]::Out.WriteLine('AICC-READY overlapped-raw')",
    '$buf = [Array]::CreateInstance([byte], 65536)',
    HASHER,
    READ_RAW,
    HASH_LINE,
  ],
  native: [
    "[Console]::Out.WriteLine('AICC-READY native')",
    '& $aiccNode $aiccHash',
    'Close-Aicc $LASTEXITCODE',
  ],
}
/** Readers whose input is the bytes themselves; the others read base64 lines. */
const RAW_READERS = ['raw', 'overlapped-raw']
const base64Lines = (data) => {
  const lines = []
  for (let i = 0; i < data.length; i += 3072) lines.push(data.subarray(i, i + 3072).toString('base64'))
  return Buffer.from(`${lines.join('\n')}\n`, 'ascii')
}

/** One upload round. Unless `early`, nothing is written before the script's
 *  ready line; then the input with back-pressure, then its end. The round
 *  ends at the hash line, or when no output came for 20 s, and says how far
 *  the script read (its last AICC-GOT) and whether the writes stalled. */
function uploadRound(std, reader, data, early) {
  const input = RAW_READERS.includes(reader) ? data : base64Lines(data)
  return new Promise((resolve, reject) => {
    const s = script(UPLOAD_READERS[reader], { values: VALUES() })
    const t0 = Date.now()
    const child = sshSpawn(std, wrapper(encode(s.text)))
    const out = []
    const err = []
    let text = ''
    let last = Date.now()
    let closed = false
    child.stdout.on('data', (d) => { out.push(d); text += d.toString('latin1'); last = Date.now() })
    child.stderr.on('data', (d) => err.push(d))
    child.stdin.on('error', () => {})
    const result = { reader, size: data.length, early }
    const kill = setTimeout(() => { result.timedOut = true; child.kill() }, 240_000)
    // An ssh that cannot be started: the shell's F4 reads as an error, as ssh() does.
    child.on('error', (e) => { closed = true; clearTimeout(kill); reject(e) })
    child.on('close', (code) => {
      closed = true
      clearTimeout(kill)
      const all = Buffer.concat(out)
      const got = field(all, 'AICC-GOT').map(Number)
      const [n, h] = (field(all, 'AICC-HASH')[0] ?? '').split(' ')
      resolve({ ...result, right: h === sha256(data), bytes: n === undefined ? null : Number(n), lastGot: got.length ? got[got.length - 1] : 0, ssh: code, line: exitLine(Buffer.concat(err), s.nonce)?.status ?? null, err: err.length ? shown(Buffer.concat(err), 300) : undefined, ms: Date.now() - t0 })
    })
    const until = async (ok, ms, idle) => {
      const t = Date.now()
      for (;;) {
        if (ok()) return true
        if (closed || Date.now() - t > ms || (idle && Date.now() - last > idle)) return false
        await sleep(50)
      }
    }
    ;(async () => {
      if (!early) {
        result.ready = await until(() => text.includes('AICC-READY'), 30_000)
        if (!result.ready) { child.kill(); return }
      }
      for (let i = 0; i < input.length && !closed; i += 65536) {
        if (!child.stdin.write(input.subarray(i, i + 65536))) {
          const drained = await Promise.race([new Promise((r) => child.stdin.once('drain', () => r(true))), sleep(20_000).then(() => false)])
          if (!drained) { result.stalledAt = i; break }
        }
      }
      child.stdin.end()
      if (!(await until(() => text.includes('AICC-HASH'), 120_000, 20_000)) && !closed) { result.idleEnd = true; child.kill() }
    })()
  })
}

async function f4Shell(std, data) {
  const mode = await run(std, script(STDIN_MODE))
  const small = data.subarray(0, 64 * 1024)
  const rounds = []
  for (const reader of ['lines', 'raw']) for (const d of [small, data]) rounds.push(await uploadRound(std, reader, d, false))
  // As the first measuring did it (run 47488515976): 64 KiB of lines written at once, before the script reads.
  rounds.push(await uploadRound(std, 'lines', small, true))
  // The readers the first answer did not try (its review, run 47493358065):
  // the console stream's plain read is one way to read an overlapped handle
  // wrongly, and F5.1's Node child read the same handle exactly. So: a .NET
  // reader made for overlapped reads, and a native child reading the lines.
  for (const d of [small, data]) rounds.push(await uploadRound(std, 'overlapped-lines', d, false))
  rounds.push(await uploadRound(std, 'overlapped-raw', data, false))
  rounds.push(await uploadRound(std, 'native', data, false))
  const at = (reader, d, early = false) => rounds.find((x) => x.reader === reader && x.size === d.length && x.early === early)
  return {
    stdin: readStdinMode(mode.out) ?? { none: brief(mode) },
    rounds,
    base64Lines: at('lines', data),
    rawBytes: at('raw', data),
    smallLines: at('lines', small),
    writtenFirst: at('lines', small, true),
    overlapped: { lines: at('overlapped-lines', data), raw: at('overlapped-raw', data), smallLines: at('overlapped-lines', small) },
    native: at('native', data),
  }
}

/** One bridge-shaped round: warm-up, one byte timed, 4 MiB both ways, then
 *  the end status. Each wait is bounded, and a round whose bytes stop coming
 *  back (no new byte for 15 s) ends there and says so. */
function echoRound(std, form, status, data) {
  return new Promise((resolve, reject) => {
    const s = script(callForm(form, `$aiccEcho ${status}`), { values: VALUES() })
    const child = sshSpawn(std, wrapper(encode(s.text)))
    const got = []
    const err = []
    let have = 0
    let lastByte = Date.now()
    let closed = false
    child.stdout.on('data', (d) => { got.push(d); have += d.length; lastByte = Date.now() })
    child.stderr.on('data', (d) => err.push(d))
    child.stdin.on('error', () => {})
    /** Until `n` bytes are back, ssh has ended, `ms` has passed, or (with `idle`) no byte came for that long. */
    const until = async (n, ms, idle) => {
      const t0 = Date.now()
      for (;;) {
        if (have >= n) return true
        if (closed || Date.now() - t0 > ms || (idle && Date.now() - lastByte > idle)) return false
        await sleep(20)
      }
    }
    const result = { form, status }
    const kill = setTimeout(() => { result.timedOut = true; child.kill() }, 120_000)
    // An ssh that cannot be started: the shell's F5.1 reads as an error, as ssh() does.
    child.on('error', (e) => { closed = true; clearTimeout(kill); reject(e) })
    child.on('close', (code) => {
      closed = true
      clearTimeout(kill)
      const all = Buffer.concat(got)
      const echoed = all.subarray(2)
      let first = -1
      for (let i = 0; i < Math.min(echoed.length, data.length); i++) if (echoed[i] !== data[i]) { first = i; break }
      const line = exitLine(Buffer.concat(err), s.nonce)
      resolve({ ...result, exact: echoed.length === data.length && first < 0 && all.subarray(0, 2).toString('latin1') === 'AB', received: all.length, firstMismatch: first, endLine: line?.status ?? null, ssh: code, err: err.length ? shown(Buffer.concat(err), 300) : undefined })
    })
    ;(async () => {
      child.stdin.write(Buffer.from('A'))
      result.warm = await until(1, 30_000)
      if (result.warm) {
        const t0 = process.hrtime.bigint()
        child.stdin.write(Buffer.from('B'))
        const back = await until(2, 5_000)
        result.promptMs = back ? Number((process.hrtime.bigint() - t0) / 1_000_000n) : null
        lastByte = Date.now()
        for (let i = 0; i < data.length && !closed; i += 65536) {
          if (!child.stdin.write(data.subarray(i, i + 65536))) {
            const drained = await Promise.race([new Promise((r) => child.stdin.once('drain', () => r(true))), sleep(20_000).then(() => false)])
            if (!drained) { result.stalledAt = i; break }
          }
        }
        result.allBack = await until(2 + data.length, 60_000, 15_000)
      }
      child.stdin.end()
    })()
  })
}

async function f7Shell(std) {
  // A command this Windows client cannot start ssh.exe with (CreateProcess
  // takes 32,767 characters; spawn throws ENAMETOOLONG) is refused here, not
  // by the host: the answer says which side refused (run 47492226127 threw).
  const probe = async (k) => {
    const s = script(["[Console]::Out.WriteLine('AICC-LEN-OK yes')", `# ${'x'.repeat(k)}`])
    const command = wrapper(encode(s.text))
    let x
    try {
      x = await ssh(std, command, { ms: 60_000 })
    } catch (err) {
      if (err?.code !== 'ENAMETOOLONG') throw err
      return { ok: false, length: command.length, by: 'this Windows client', says: 'spawn ENAMETOOLONG' }
    }
    return { ok: field(x.out, 'AICC-LEN-OK')[0] === 'yes', length: command.length, by: 'the host', says: shown(Buffer.concat([x.out, x.err]), 160) }
  }
  let lo = 0
  let hi = 16_000
  const low = await probe(lo)
  if (!low.ok) return { longest: null, says: low.says }
  const high = await probe(hi)
  if (high.ok) return { longest: high.length, scriptChars: hi, note: 'the largest tried was taken' }
  let bad = high
  while (hi - lo > 8) {
    const mid = Math.floor((lo + hi) / 2)
    const p = await probe(mid)
    if (p.ok) lo = mid
    else { hi = mid; bad = p }
  }
  const good = await probe(lo)
  return { longest: good.length, firstRefused: bad.length, refusedBy: bad.by, refusedSays: bad.says, scriptText: script(["[Console]::Out.WriteLine('AICC-LEN-OK yes')", `# ${'x'.repeat(lo)}`]).text.length }
}

async function perShell() {
  const std = acct('standard')
  const data = pattern(4 * 1024 * 1024)
  const f2 = {}
  const f4 = {}
  const f51 = {}
  const f7 = {}
  try {
    for (const shell of SHELLS()) {
      if (!setShell(shell)) {
        for (const o of [f2, f4, f51, f7]) o[shell.name] = { notOnImage: shell.path }
        continue
      }
      const outer = await outerShell(acct('administrator'))
      const guard = async (o, f) => { try { o[shell.name] = { outer, ...(await f()) } } catch (err) { o[shell.name] = { outer, error: String(err?.stack ?? err).slice(0, 600) } } }
      await guard(f2, () => f2Shell(std))
      await guard(f4, () => f4Shell(std, data))
      await guard(f51, async () => {
        const rounds = []
        for (const form of [1, 2]) for (const status of [0, 3]) rounds.push(await echoRound(std, form, status, data))
        return { rounds }
      })
      await guard(f7, () => f7Shell(std))
    }
  } finally {
    setShell(SHELLS()[0])
  }
  return { f2, f4, f51, f7 }
}

const shellAnswer = (o, say) => Object.entries(o).map(([k, v]) => `${k}: ${v.notOnImage ? 'not on this image' : v.error ? `error ${v.error.split('\n')[0]}` : say(v)}`).join('; ')

async function measure() {
  if (process.platform !== 'win32') throw new Error('measure runs on a Windows runner only')
  hosts = JSON.parse(readFileSync(need('FACTS_HOSTS'), 'utf8'))
  BIN = need('FACTS_BIN')
  SSH = hosts.ssh || 'ssh'
  prepareBin()
  const asFound = program(join(WINDIR(), 'System32', 'reg.exe'), ['query', 'HKLM\\SOFTWARE\\OpenSSH', '/v', 'DefaultShell'])
  imageDefaultShell = asFound.code === 0 ? asFound.out.toString('utf8').trim().split(/\r?\n/).pop().trim() : 'none (cmd.exe)'
  setShell(SHELLS()[0])
  // F3 first: nothing else may sign in as the standard account before it.
  await fact('F3', f3)
  await fact('F1', f1)
  await fact('F17', f17)
  await fact('F9', f9)
  await fact('F18', f18)
  await fact('F19', f19)
  await fact('F15', f15)
  await fact('F8', f8)
  await fact('F14', f14)
  await fact('F6', f6)
  await fact('F16', f16)
  await fact('F22', f22)
  let shells = null
  if (stopped) shells = { error: stopped }
  else try { shells = await perShell() } catch (err) { shells = { error: String(err?.stack ?? err) } }
  const each = (id, key, say) => fact(id, async () => {
    if (shells.error) throw new Error(shells.error)
    return { answer: shellAnswer(shells[key], say), detail: { imageDefaultShell, ...shells[key] } }
  })
  await each('F2', 'f2', (v) => `${v.outer}: ${v.verdict}`)
  const upload = (x) => (x.right ? `right in ${x.ms} ms` : `wrong (${x.ready === false ? `no ready line${x.err ? ` ${x.err}` : ''}; ` : ''}read ${x.lastGot} of ${x.size}${x.stalledAt === undefined ? '' : `, writes stalled at ${x.stalledAt}`}${x.idleEnd ? ', no output for 20 s' : ''})`)
  await each('F4', 'f4', (v) => `${v.outer}: standard input ${v.stdin.reads ? `${v.stdin.fileType}, ${v.stdin.reads}` : 'unread'}; the console stream: 4 MiB as base64 lines ${upload(v.base64Lines)}, raw bytes ${upload(v.rawBytes)} (a reading), 64 KiB as lines ${upload(v.smallLines)}, 64 KiB written before the script read ${upload(v.writtenFirst)}; a FileStream for overlapped reads: 4 MiB as base64 lines ${upload(v.overlapped.lines)}, raw bytes ${upload(v.overlapped.raw)}, 64 KiB as lines ${upload(v.overlapped.smallLines)}; a native child: 4 MiB as base64 lines ${upload(v.native)}`)
  await each('F5.1', 'f51', (v) => `${v.outer}: ${v.rounds.map((x) => `form ${x.form} status ${x.status}: ${x.exact ? 'exact' : `not exact (${x.received} bytes back, first mismatch ${x.firstMismatch})`}, one byte back ${x.promptMs === null ? 'never' : `in ${x.promptMs} ms`}, end line ${x.endLine}`).join(', ')}`)
  await each('F7', 'f7', (v) => `${v.outer}: the longest command ${v.longest ?? 'none'} characters${v.firstRefused ? ` (refused at ${v.firstRefused} by ${v.refusedBy})` : ''}, a script of ${v.scriptText ?? '?'} characters`)
}

// ---------------------------------------------------------------- F23 and F24: how far ssh got (2.1.3-beta.42, lane REACH41, PR 1)

/*
 * Each scenario makes ONE way a machine is out of reach on the runner itself, runs ssh as the app runs it (the
 * options of src/main/remote-helper/ssh-exec.ts FIXED, for the version this ssh is), and records ssh's exact
 * standard error, exit status and time as one journal line and one `AICC-REACH <json>` line. What the runner
 * cannot make is recorded as `not made` with its reason, and the app reads such a row as lost.
 *
 * Nothing here reaches a machine that is not the runner: every address is the runner's own (127.0.0.1, its sshd),
 * or one reserved for documentation (RFC 5737 TEST-NET-1, 192.0.2.0/24, which nobody owns). Every route, firewall
 * rule, network device and listener a scenario makes is the runner's own and is taken away at its end.
 */

const SYSTEM = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux'
const DOC = (n) => `192.0.2.${n}`

/** A command that changes the runner's own routes, firewall or network devices: sudo on POSIX, the runner's administrator on Windows. */
function made(cmd) {
  const r = SYSTEM === 'windows'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 60_000, windowsHide: true })
    : spawnSync('bash', ['-c', cmd], { encoding: 'utf8', timeout: 60_000 })
  return { ok: r.status === 0, text: `${r.stdout ?? ''} ${r.stderr ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 400) }
}

/** Makes something, runs `body`, takes it away; one that could not be made is `not made`, never an answer. */
async function withMade(make, undo, body) {
  const m = made(make)
  if (!m.ok) return { notMade: `${make.slice(0, 80)} failed: ${m.text}` }
  try { return await body() } finally { made(undo) }
}

const versionOf = (text) => { const m = /OpenSSH_(\d+)\.(\d+)/.exec(text); return m ? [Number(m[1]), Number(m[2])] : null }
const atLeastVersion = (v, major, minor) => v !== null && (v[0] > major || (v[0] === major && v[1] >= minor))

/** The options src/main/remote-helper/ssh-exec.ts FIXED gives one exec, for this ssh's version. */
function appOptions(v) {
  const o = ['BatchMode=yes', 'ForwardAgent=no', 'ForwardX11=no', 'ForwardX11Trusted=no', 'GSSAPIDelegateCredentials=no', 'ClearAllForwardings=yes', 'Tunnel=no', 'PermitLocalCommand=no', 'ControlMaster=no', 'ControlPath=none', 'RemoteCommand=none', 'UpdateHostKeys=no', 'ConnectTimeout=8', 'ServerAliveInterval=15', 'ServerAliveCountMax=3']
  if (atLeastVersion(v, 7, 8)) o.push('SetEnv=AICC_NONE=1')
  if (atLeastVersion(v, 8, 7)) o.push('StdinNull=no', 'SessionType=default', 'ForkAfterAuthentication=no')
  if (atLeastVersion(v, 9, 2)) o.push('EnableEscapeCommandline=no')
  return ['-a', '-x', '-T', '-e', 'none', ...o.flatMap((x) => ['-o', x])]
}

let sshText = null
/** The ssh on this runner: its `ssh -V` line, once. */
function sshVersionText() {
  if (sshText === null) {
    const r = spawnSync(SSH, ['-V'], { encoding: 'utf8', timeout: 20_000, windowsHide: true })
    sshText = `${r.stderr ?? ''}${r.stdout ?? ''}`.trim().slice(0, 200)
  }
  return sshText
}

/** The app's ssh on `args`, to its end or `ms`; `prefix` runs it inside another command (a network namespace). `during` runs once ssh has started. */
function appSsh(args, o = {}) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now()
    const argv = [...appOptions(versionOf(sshVersionText())), ...args]
    const [file, ...front] = o.prefix ? [...o.prefix, SSH] : [SSH]
    const child = spawn(file, [...front, ...argv], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const out = []
    const err = []
    let timedOut = false
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => err.push(d))
    const timer = setTimeout(() => { timedOut = true; child.kill() }, o.ms ?? 100_000)
    child.on('error', (e) => { clearTimeout(timer); reject(e) })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      resolve({ code, signal, timedOut, ms: Date.now() - t0, stderr: Buffer.concat(err).toString('utf8').slice(0, 2000), stdout: Buffer.concat(out).toString('utf8').slice(0, 400) })
    })
    if (o.during) void Promise.resolve(o.during(child)).catch(() => {})
  })
}

/** A port nothing listens on: bound and let go. */
const closedPort = () => new Promise((resolve, reject) => {
  const s = createServer()
  s.on('error', reject)
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)) })
})

/** A listener of the runner's own on 127.0.0.1: what it does with each connection is `behave`'s. */
async function withListener(behave, body) {
  const sockets = new Set()
  const server = createServer((s) => { sockets.add(s); s.on('error', () => {}); behave(s) })
  await new Promise((resolve, reject) => { server.on('error', reject); server.listen(0, '127.0.0.1', resolve) })
  try { return await body(server.address().port) } finally { for (const s of sockets) s.destroy(); server.close() }
}

let reachHosts = null
/** The runner's own sshd, from REACH_HOSTS (or FACTS_HOSTS); null where no file is given. */
function sshdOf() {
  if (reachHosts) return reachHosts
  const f = env.REACH_HOSTS ?? env.FACTS_HOSTS
  if (!f || !existsSync(f)) return null
  reachHosts = JSON.parse(readFileSync(f, 'utf8'))
  hosts = reachHosts
  if (reachHosts.ssh) SSH = reachHosts.ssh
  return reachHosts
}

const SAY = 'AICC-REACH-OK'
const toHost = (user, host, port, key) => ['-i', key, '-o', 'IdentitiesOnly=yes', '-p', String(port), '-l', user, '--', host, `echo ${SAY}`]

/** The scenarios. Each answers an ssh result, or `{ notMade }`. */
const REACH = {
  name: () => appSsh(['-l', 'facts', '--', 'nosuch.invalid', 'echo', SAY]),
  closed: async () => appSsh(['-p', String(await closedPort()), '-l', 'facts', '--', '127.0.0.1', 'echo', SAY]),
  silent: () => appSsh(['-l', 'facts', '--', DOC(1), 'echo', SAY]),
  'accept-close': () => withListener((s) => s.end(), (port) => appSsh(['-p', String(port), '-l', 'facts', '--', '127.0.0.1', 'echo', SAY])),
  'accept-reset': () => withListener((s) => s.resetAndDestroy(), (port) => appSsh(['-p', String(port), '-l', 'facts', '--', '127.0.0.1', 'echo', SAY])),
  'accept-silent': () => withListener(() => {}, (port) => appSsh(['-p', String(port), '-l', 'facts', '--', '127.0.0.1', 'echo', SAY])),
  'route-unreachable': () => SYSTEM !== 'linux' ? { notMade: 'a route marked unreachable is made with ip route (Linux)' }
    : withMade(`sudo -n ip route add unreachable ${DOC(40)}/32`, `sudo -n ip route del unreachable ${DOC(40)}/32`, () => appSsh(['-l', 'facts', '--', DOC(40), 'echo', SAY])),
  'route-prohibit': () => SYSTEM !== 'linux' ? { notMade: 'a route marked prohibit is made with ip route (Linux)' }
    : withMade(`sudo -n ip route add prohibit ${DOC(41)}/32`, `sudo -n ip route del prohibit ${DOC(41)}/32`, () => appSsh(['-l', 'facts', '--', DOC(41), 'echo', SAY])),
  'route-reject': () => SYSTEM !== 'macos' ? { notMade: 'a reject route is made with route -reject (macOS)' }
    : withMade(`sudo -n route -n add -host ${DOC(40)} 127.0.0.1 -reject`, `sudo -n route -n delete -host ${DOC(40)}`, () => appSsh(['-l', 'facts', '--', DOC(40), 'echo', SAY])),
  'route-blackhole': () => SYSTEM !== 'macos' ? { notMade: 'a blackhole route is made with route -blackhole (macOS)' }
    : withMade(`sudo -n route -n add -host ${DOC(41)} 127.0.0.1 -blackhole`, `sudo -n route -n delete -host ${DOC(41)}`, () => appSsh(['-l', 'facts', '--', DOC(41), 'echo', SAY])),
  'firewall-block': () => SYSTEM !== 'windows' ? { notMade: 'the outbound block is a Windows Firewall rule' }
    : withMade(`New-NetFirewallRule -DisplayName 'aicc-facts-block' -Direction Outbound -Action Block -Protocol TCP -RemoteAddress ${DOC(42)} -RemotePort 22 | Out-Null`, "Remove-NetFirewallRule -DisplayName 'aicc-facts-block'", () => appSsh(['-l', 'facts', '--', DOC(42), 'echo', SAY])),
  'firewall-drop': () => SYSTEM !== 'linux' ? { notMade: 'an iptables DROP rule is made on Linux' }
    : withMade(`sudo -n iptables -I OUTPUT 1 -d ${DOC(42)} -p tcp --dport 22 -j DROP`, `sudo -n iptables -D OUTPUT -d ${DOC(42)} -p tcp --dport 22 -j DROP`, () => appSsh(['-l', 'facts', '--', DOC(42), 'echo', SAY])),
  'firewall-reject': () => SYSTEM !== 'linux' ? { notMade: 'an iptables REJECT rule is made on Linux' }
    : withMade(`sudo -n iptables -I OUTPUT 1 -d ${DOC(43)} -p tcp --dport 22 -j REJECT --reject-with icmp-admin-prohibited`, `sudo -n iptables -D OUTPUT -d ${DOC(43)} -p tcp --dport 22 -j REJECT --reject-with icmp-admin-prohibited`, () => appSsh(['-l', 'facts', '--', DOC(43), 'echo', SAY])),
  'no-network': () => SYSTEM !== 'linux' ? { notMade: 'a network namespace with no network is made on Linux' }
    : withMade('sudo -n ip netns add aicc-facts-none', 'sudo -n ip netns del aicc-facts-none', () => appSsh(['-l', 'facts', '--', DOC(1), 'echo', SAY], { prefix: ['sudo', '-n', 'ip', 'netns', 'exec', 'aicc-facts-none'] })),
  'unused-address': async () => {
    const make = SYSTEM === 'linux'
      ? 'sudo -n ip link add aicc-f0 type veth peer name aicc-f1 && sudo -n ip addr add 192.0.2.1/24 dev aicc-f0 && sudo -n ip link set aicc-f0 up && sudo -n ip link set aicc-f1 up'
      : SYSTEM === 'macos' ? 'sudo -n ifconfig feth0 create && sudo -n ifconfig feth0 inet 192.0.2.1/24 up' : null
    if (!make) return { notMade: 'no network device of the runner\'s own can be made on Windows here' }
    const undo = SYSTEM === 'linux' ? 'sudo -n ip link del aicc-f0' : 'sudo -n ifconfig feth0 destroy'
    return withMade(make, undo, async () => { await sleep(3000); return appSsh(['-l', 'facts', '--', DOC(77), 'echo', SAY]) })
  },
  'wrong-key': async () => {
    const h = sshdOf()
    if (!h) return { notMade: 'no sshd of the runner\'s own was given (REACH_HOSTS)' }
    const a = acct('standard')
    const key = join(need('FACTS_OUT'), 'reach-wrong-key')
    const gen = spawnSync(join(dirnameOf(SSH), process.platform === 'win32' ? 'ssh-keygen.exe' : 'ssh-keygen'), ['-q', '-t', 'ed25519', '-N', '', '-f', key], { encoding: 'utf8', timeout: 30_000, windowsHide: true })
    if (gen.status !== 0) return { notMade: `ssh-keygen failed: ${String(gen.stderr ?? gen.error).slice(0, 200)}` }
    return appSsh(toHost(a.user, h.host, h.port, key))
  },
  'jump-closed': async () => {
    const h = sshdOf()
    if (!h) return { notMade: 'no sshd of the runner\'s own was given (REACH_HOSTS)' }
    const a = acct('standard')
    const port = await closedPort()
    const key = a.key.replace(/\\/g, '/')
    const cfg = join(need('FACTS_OUT'), 'reach-jump-config')
    const block = (name, host, p, more = []) => [`Host ${name}`, `  HostName ${host}`, `  Port ${p}`, `  User ${a.user}`, `  IdentityFile ${key}`, '  IdentitiesOnly yes', '  BatchMode yes', ...more].join('\n')
    writeFileSync(cfg, `${block('facts-jump', h.host, h.port)}\n${block('facts-behind', '127.0.0.1', port, ['  ProxyJump facts-jump'])}\n`)
    return appSsh(['-F', cfg, '--', 'facts-behind', `echo ${SAY}`])
  },
  // The link of a running ssh cut after its sign-in: the sshd's own end of it (POSIX: its connection process killed; Windows: the service restarted).
  'cut-close': async () => {
    const h = sshdOf()
    if (!h) return { notMade: 'no sshd of the runner\'s own was given (REACH_HOSTS)' }
    const a = acct('standard')
    // The processes sshd made for this sign-in (`sshd: user [priv]` and `sshd: user@notty`); the one listening is left up.
    const cut = () => (SYSTEM === 'windows'
      ? made('Stop-Process -Name sshd -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2; Start-Service -Name sshd')
      : made(`sudo -n pkill -9 -f '[s]shd(-session)?: ${a.user}'`))
    const command = SYSTEM === 'windows' ? 'ping -n 41 127.0.0.1 > nul' : 'sleep 40'
    let note = ''
    const r = await appSsh([...toHost(a.user, h.host, h.port, a.key).slice(0, -1), command], { ms: 100_000, during: async () => { await sleep(5000); const c = cut(); note = c.ok ? 'the sshd end of the link was cut 5 s after ssh started' : `the cut failed: ${c.text}` } })
    return { ...r, note }
  },
  // The same cut, in silence: the sshd's port dropped, so ssh finds out by its own keep-alive (ServerAliveInterval 15 x 3).
  'cut-silent': async () => {
    const h = sshdOf()
    if (!h) return { notMade: 'no sshd of the runner\'s own was given (REACH_HOSTS)' }
    if (SYSTEM !== 'linux') return { notMade: 'a dropped port is made with iptables (Linux)' }
    const a = acct('standard')
    const rule = `-p tcp --dport ${h.port} -j DROP`
    let note = ''
    try {
      const r = await appSsh([...toHost(a.user, h.host, h.port, a.key).slice(0, -1), 'sleep 120'], { ms: 110_000, during: async () => { await sleep(5000); const c = made(`sudo -n iptables -I INPUT 1 ${rule}`); note = c.ok ? 'the sshd port was dropped 5 s after ssh started' : `the drop failed: ${c.text}` } })
      return { ...r, note }
    } finally {
      made(`sudo -n iptables -D INPUT ${rule}`)
    }
  },
}
const dirnameOf = (p) => (p.includes('/') || p.includes('\\') ? p.replace(/[\\/][^\\/]*$/, '') : '')

async function reach(scenario) {
  const run = REACH[scenario]
  if (!run) throw new Error(`no scenario ${scenario} (${Object.keys(REACH).join(', ')})`)
  mkdirSync(need('FACTS_OUT'), { recursive: true })
  sshdOf()
  await fact(`F23.${scenario}`, async () => {
    const r = await run()
    const where = { system: SYSTEM, leg: need('FACTS_LEG'), ssh: sshVersionText() }
    if (r.notMade) {
      console.log(`AICC-REACH ${JSON.stringify({ scenario, ...where, notMade: r.notMade })}`)
      return { answer: `not made: ${r.notMade}`, detail: where }
    }
    const first = (r.stderr.split(/\r?\n/).find((l) => l.trim() !== '') ?? '').trim()
    const detail = { ...where, code: r.code, signal: r.signal ?? null, timedOut: r.timedOut, ms: r.ms, stderr: r.stderr, stdout: r.stdout, ...(r.note ? { note: r.note } : {}) }
    console.log(`AICC-REACH ${JSON.stringify({ scenario, ...detail })}`)
    return { answer: `exit ${r.code ?? r.signal} in ${r.ms} ms${r.timedOut ? ' (ended by the driver at its limit)' : ''}: ${first || r.stdout.trim() || 'no standard error'}`, detail }
  })
}

/** F24: the app's own ping, by tests/live/remote-ping-facts.live.ts under vitest; one journal line for each reading. */
function ping() {
  const out = need('FACTS_OUT')
  mkdirSync(out, { recursive: true })
  const file = join(out, 'ping-facts.json')
  const r = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.live.config.ts', 'tests/live/remote-ping-facts.live.ts', '--retry=0'], { env: { ...env, FACTS_PING_FILE: file }, encoding: 'utf8', timeout: 300_000, windowsHide: true })
  let list = []
  try { list = JSON.parse(readFileSync(file, 'utf8')) } catch { list = [] }
  if (list.length === 0) {
    record('F24', 'not measured', { status: r.status, tail: `${r.stdout ?? ''}${r.stderr ?? ''}`.slice(-1500) })
    return
  }
  for (const x of list) {
    const first = `${x.stdout}\n${x.stderr}`.split(/\n/).map((l) => l.trim()).find((l) => l !== '') ?? 'no output'
    const answer = x.exit === 'not made' ? `not made: ${x.stderr}` : `exit ${x.exit} in ${x.ms} ms: ${first}`
    console.log(`AICC-REACH ${JSON.stringify({ system: SYSTEM, ...x })}`)
    // F25 and F26 (PR 6) name their own scenarios; their readings are of the app's own functions, not of a ping's output.
    record(/^F2[56]\./.test(x.scenario) ? x.scenario : `F24.${x.scenario}`, answer, { system: SYSTEM, ...x })
  }
}

/**
 * F25 (2.1.3-beta.42, lane MACP41, stage 7): what the Check's setup script reads on this system, run as the app runs it: as a process of
 * the job and through the runner's own sshd, with the raw words of each tool beside the state the app reads from them, and the time of the
 * probe and of the setup exec through the sshd. The vitest file asserts that the script ended ok and that no state is fine without its
 * tool's words; this puts each reading in the journal, and fails the step when nothing was measured.
 */
function setup() {
  const out = need('FACTS_OUT')
  mkdirSync(out, { recursive: true })
  const file = join(out, 'setup-facts.json')
  const r = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.live.config.ts', 'tests/live/remote-setup-facts.live.ts', '--retry=0'], { env: { ...env, FACTS_SETUP_FILE: file }, encoding: 'utf8', timeout: 600_000, windowsHide: true })
  const tail = `${r.stdout ?? ''}${r.stderr ?? ''}`.slice(-2500)
  let got = null
  try { got = JSON.parse(readFileSync(file, 'utf8')) } catch { got = null }
  if (!got || !Array.isArray(got.readings) || got.readings.length === 0) {
    record('F25', 'not measured', { status: r.status, tail })
    console.log(tail)
    process.exitCode = 1
    return
  }
  for (const x of got.readings) {
    const answer = x.exit === 'not made' ? `not made: ${x.stderr}` : `${x.log || 'no states'} (end ${x.end}, exit ${x.exit}, ${x.ms} ms)`
    console.log(`AICC-SETUP ${JSON.stringify({ system: SYSTEM, ...x })}`)
    record(`F25.${x.scenario}`, answer, { system: SYSTEM, ...x })
  }
  for (const e of got.evidence ?? []) {
    const first = String(e.text).split(/\n/).map((l) => l.trim()).find((l) => l !== '') ?? 'no output'
    console.log(`AICC-SETUP-TOOL ${JSON.stringify({ system: SYSTEM, ...e })}`)
    record(`F25.tool.${String(e.what).slice(0, 40)}`, `exit ${e.exit}: ${first.slice(0, 200)}`, { system: SYSTEM, ...e })
  }
  const median = (name) => { const v = (got.times ?? []).filter((t) => t.exec === name).map((t) => t.ms).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null }
  record('F25.time', `probe median ${median('probe')} ms, setup median ${median('setup')} ms (three of each, through the sshd)`, { system: SYSTEM, times: got.times ?? [] })
  if (r.status !== 0) {
    record('F25.assertions', `the live file ended with status ${r.status}`, { tail })
    console.log(tail)
    process.exitCode = 1
  }
}

// ---------------------------------------------------------------- facts a job step reads

/** F12's fourth part: under x64 Node on Windows on Arm, after the packages were installed with it, one unit file of the app's remote-helper code. */
function f12Node() {
  const report = need('F12_REPORT')
  const where = { node: process.version, arch: process.arch, machine: machine(), processorArchitecture: env.PROCESSOR_ARCHITECTURE ?? null }
  const installed = Number(env.F12_INSTALLED ?? 1)
  if (installed !== 0) {
    record('F12.x64-node', `no: npm ci under x64 Node exited ${installed}`, where)
    return
  }
  const r = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', F12_FILE, '--retry=0', '--reporter=json', `--outputFile.json=${report}`], { encoding: 'utf8', timeout: 600_000, windowsHide: true })
  let rep = null
  try { rep = JSON.parse(readFileSync(report, 'utf8')) } catch { rep = null }
  const passed = rep?.numPassedTests ?? 0
  const total = rep?.numTotalTests ?? 0
  const yes = process.arch === 'x64' && r.status === 0 && rep?.success === true && total > 0 && passed === total
  const detail = { ...where, file: F12_FILE, status: r.status, passed, total, tail: `${r.stdout ?? ''}${r.stderr ?? ''}`.slice(-1500) }
  record('F12.x64-node', yes
    ? `yes: x64 Node ${process.version} (process.arch ${process.arch}, machine ${where.machine}) ran ${F12_FILE}: ${passed} of ${total} tests passed`
    : `no: under ${process.arch} Node the file ran with status ${r.status}, ${passed} of ${total} tests passed`, detail)
}
const F12_FILE = 'tests/unit/remote-helper/manifest.test.ts'

/** F21: the two readings the job's step took from Electron, as `AICC-F21 <json>` lines (F21_WITHOUT, F21_WITH). */
function f21() {
  const parse = (l) => {
    const m = /^AICC-F21 (\{.*\})\s*$/.exec(String(l ?? '').trim())
    if (!m) return null
    try { return JSON.parse(m[1]) } catch { return null }
  }
  const without = parse(env.F21_WITHOUT)
  const keyring = parse(env.F21_WITH)
  const say = (x) => (x === null ? 'Electron printed no reading' : `back end ${x.backend}, encryption ${x.available ? 'available' : 'not available'}${x.available ? `, the round trip ${x.roundTrip ? 'right' : 'wrong'}` : ''}`)
  if (keyring === null) {
    record('F21', 'not measured', { without, withKeyring: null, why: 'Electron printed no reading inside the D-Bus session; see f21-with.log in the artifact' })
    return
  }
  const yes = keyring.available === true && keyring.roundTrip === true && /libsecret/.test(String(keyring.backend))
  record('F21', `${yes ? 'yes' : 'no'}: with an unlocked GNOME keyring in a D-Bus session, ${say(keyring)}; with no secret service, ${say(without)}`, { without, withKeyring: keyring })
}

// ---------------------------------------------------------------- note and summary

function note() {
  const raw = env.FACT_DETAIL ?? ''
  let detail
  try { detail = raw ? JSON.parse(raw) : {} } catch { detail = { text: raw } }
  record(need('FACT_ID'), need('FACT_ANSWER'), typeof detail === 'object' && detail !== null ? detail : { value: detail })
}

function summary() {
  const lines = readJournal()
  const expect = (env.FACTS_EXPECT ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  const md = [`### Remote host facts (${need('FACTS_LEG')}): plan 2.1.3-beta.30 section 6`, '', '| Fact | Answer |', '|---|---|']
  for (const l of lines) md.push(`| ${l.fact} | ${String(l.answer).replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 900)} |`)
  const answered = new Set(lines.filter((l) => l.answer !== 'not measured').map((l) => l.fact))
  const missing = expect.filter((id) => !answered.has(id))
  md.push('', missing.length ? `Not answered: ${missing.join(', ')} (the job fails).` : `Every fact this leg must answer is answered (${expect.join(', ')}).`, '', 'The full readings are in the journal (journal.jsonl) of this leg\'s artifact.')
  const text = `${md.join('\n')}\n`
  writeFileSync(join(need('FACTS_OUT'), 'journal.md'), text)
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text)
  console.log(text)
  if (missing.length) process.exitCode = 1
}

const command = process.argv[2]
if (command === 'measure') await measure()
else if (command === 'note') note()
else if (command === 'summary') summary()
else if (command === 'f12-node') f12Node()
else if (command === 'f21') f21()
else if (command === 'reach') await reach(process.argv[3])
else if (command === 'ping') ping()
else if (command === 'setup') setup()
else {
  console.error('usage: node tests/live/remote-host-facts.mjs <measure | note | summary | f12-node | f21 | reach <scenario> | ping | setup>')
  process.exitCode = 2
}
