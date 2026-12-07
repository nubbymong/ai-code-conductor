#!/usr/bin/env node
/**
 * The Windows host legs' accounts, proved over the runner's own sshd (plan
 * 2.1.3-beta.30, step L7.2; aicc_planning#492, #519, #530).
 *
 * Run by the dispatch-only `remote-helper-e2e-windows` job of ci.yml only,
 * after tests/live/windows-host-setup.ps1, never on a person's computer: it
 * sets variables of the throwaway accounts that set-up made. It reaches only
 * the runner's own sshd on 127.0.0.1, and connects no helper.
 *
 *   node tests/live/windows-host-accounts.mjs
 *
 * For each account of the hosts file, by key on the key port, a trivial
 * script in the plan's C1 wrapper (who signed in, the profile folder). Then,
 * for each account (the runner's own administrator account too, since lane
 * L7 part 2b's fix round, review MINOR 7: its Check finds the fake CLI as
 * the throwaway accounts' Checks do), the folder ACCOUNT_BIN put first on its own
 * Path and each of ACCOUNT_VARIABLES set as its own variable, both read back
 * in a second sign-in, with each command of ACCOUNT_COMMANDS found on that
 * Path and run there. For the standard account: the password port refuses a
 * key and takes its password, the key port refuses a password, and the real
 * Claude Code (ACCOUNT_REAL_CLAUDE) answers its version.
 *
 * From the environment (no secret: the password is read by the askpass
 * stand-in from the file the set-up names, and never printed):
 *   REMOTE_HELPER_OUT     the readings folder: windows-hosts.json is read
 *                         from it, accounts.json is written to it
 *   ACCOUNT_BIN           the folder each throwaway account finds its CLIs in
 *   ACCOUNT_VARIABLES     a JSON object of the variables set for each one
 *   ACCOUNT_COMMANDS      a JSON array of { command, args, expect }: each run
 *                         by its name, its answer must hold `expect`
 *   ACCOUNT_REAL_CLAUDE   the real Claude Code's path, and ACCOUNT_REAL_VERSION
 *                         the version it must answer
 *
 * The step fails when the standard account, the administrator account or the
 * password port do not do what they must. An account of fact F16 (a name
 * outside ASCII, a name with a space, a profile folder outside ASCII) is
 * recorded, with a warning when it does not sign in: the plan records a name
 * the image's own OpenSSH server will not sign in as that server's limit.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { askpassEnv, exitLine, field, psq, script, shown, unhex, wrapper, encode, writeAskpass } from './windows-c1.mjs'

const env = process.env
const need = (name) => {
  const v = env[name]
  if (!v) throw new Error(`${name} is not set (see the header of tests/live/windows-host-accounts.mjs)`)
  return v
}

const OUT = need('REMOTE_HELPER_OUT')
const hosts = JSON.parse(readFileSync(join(OUT, 'windows-hosts.json'), 'utf8'))
const BIN = need('ACCOUNT_BIN')
const VARIABLES = JSON.parse(need('ACCOUNT_VARIABLES'))
const COMMANDS = JSON.parse(need('ACCOUNT_COMMANDS'))
const ASK_DIR = join(need('RUNNER_TEMP'), 'aicc-askpass')
mkdirSync(ASK_DIR, { recursive: true })
const ASKPASS = writeAskpass(ASK_DIR, process.execPath)

/** One script over ssh, by key or by password, to its end or 90 s. */
function run(a, s, o = {}) {
  const args = ['-o', 'ConnectTimeout=20', '-o', 'StrictHostKeyChecking=yes']
  if (o.password) args.push('-o', 'BatchMode=no', '-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no', '-o', 'NumberOfPasswordPrompts=1')
  else args.push('-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'PreferredAuthentications=publickey', '-i', a.key)
  args.push('-p', String(o.port ?? hosts.port), '-l', a.user, '--', hosts.host, wrapper(encode(s.text)))
  const childEnv = o.password ? { ...env, ...askpassEnv(ASKPASS, a.passwordFile, join(ASK_DIR, 'prompts.jsonl')) } : env
  return new Promise((resolve) => {
    const child = spawn(hosts.ssh || 'ssh', args, { env: childEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const out = []
    const err = []
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => err.push(d))
    child.stdin.on('error', () => {})
    child.stdin.end()
    const timer = setTimeout(() => child.kill(), 90_000)
    // An ssh that cannot be started (ENOENT and the like) is an 'error'
    // event, not a throw: the account is recorded with it, as one that did
    // not sign in, instead of the step crashing before any reading is kept.
    child.on('error', (e) => {
      clearTimeout(timer)
      resolve({ code: null, out: Buffer.alloc(0), err: Buffer.from(`ssh did not start: ${e.message}`), exit: null })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const o2 = Buffer.concat(out)
      const e2 = Buffer.concat(err)
      resolve({ code, out: o2, err: e2, exit: exitLine(e2, s.nonce) })
    })
  })
}
const signedIn = (r) => r.code === 0 && r.exit?.status === 0
const brief = (r) => ({ ssh: r.code, line: r.exit?.status ?? null, err: r.err.length ? shown(r.err, 300) : undefined })

const WHO = [
  "[Console]::Out.WriteLine('AICC-WHO ' + (Hex ([Security.Principal.WindowsIdentity]::GetCurrent().Name)))",
  "[Console]::Out.WriteLine('AICC-PROFILE ' + (Hex ([Environment]::GetEnvironmentVariable('USERPROFILE'))))",
]
const who = (r) => ({ who: unhex(field(r.out, 'AICC-WHO')[0]), profile: unhex(field(r.out, 'AICC-PROFILE')[0]) })

/** The account's own Path with ACCOUNT_BIN first, and each variable, set for the account (not for the machine). */
function setVariables() {
  return script([
    "$p = [Environment]::GetEnvironmentVariable('Path', 'User')",
    `$bin = ${psq(BIN)}`,
    "if ([string]::IsNullOrEmpty($p)) { $p = $bin } elseif (-not (($p -split ';') -contains $bin)) { $p = $bin + ';' + $p }",
    "[Environment]::SetEnvironmentVariable('Path', $p, 'User')",
    ...Object.entries(VARIABLES).map(([k, v]) => `[Environment]::SetEnvironmentVariable(${psq(k)}, ${psq(v)}, 'User')`),
    "[Console]::Out.WriteLine('AICC-SET ok')",
  ])
}

/** In a new sign-in: the variables, the Path's first folder, and each command found on the Path and run. */
function readBack() {
  return script([
    "$ErrorActionPreference = 'Continue'",
    ...Object.keys(VARIABLES).map((k) => `[Console]::Out.WriteLine('AICC-VAR ' + ${psq(k)} + ' ' + (Hex ([Environment]::GetEnvironmentVariable(${psq(k)}))))`),
    "[Console]::Out.WriteLine('AICC-PATH ' + (Hex ([Environment]::GetEnvironmentVariable('Path'))))",
    ...COMMANDS.map((c, i) => [
      `$c = Get-Command -Name ${psq(c.command)} -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1`,
      `if ($null -eq $c) { [Console]::Out.WriteLine('AICC-CMD ${i} - -') } else { $o = (& $c.Source ${(c.args ?? []).map(psq).join(' ')} 2>&1 | Out-String); [Console]::Out.WriteLine('AICC-CMD ${i} ' + (Hex $c.Source) + ' ' + (Hex $o.Trim())) }`,
    ].join('\n')),
  ])
}

const results = {}
const problems = []
const warnings = []

for (const a of hosts.accounts) {
  const row = { user: a.user, keyPlace: a.keyPlace, profileMadeBy: a.profileMadeBy }
  results[a.role] = row
  const must = a.role === 'standard' || a.role === 'administrator'
  const first = await run(a, script(WHO))
  row.key = { ...brief(first), ...who(first) }
  if (!signedIn(first)) {
    ;(must ? problems : warnings).push(`${a.role} (${a.user}) did not sign in by key: ${JSON.stringify(brief(first))}`)
    continue
  }
  const set = await run(a, setVariables())
  row.set = brief(set)
  const back = await run(a, readBack())
  const vars = Object.fromEntries(field(back.out, 'AICC-VAR').map((l) => { const [k, h] = l.split(' '); return [k, unhex(h)] }))
  // A logon's Path is the machine's, then the account's own: ACCOUNT_BIN is on it, after the machine's folders.
  const path = (unhex(field(back.out, 'AICC-PATH')[0]) ?? '').split(';')
  const folder = (d) => d.replace(/\\+$/, '').toLowerCase()
  const pathAt = path.findIndex((d) => folder(d) === folder(BIN))
  const commands = COMMANDS.map((c, i) => {
    const l = field(back.out, `AICC-CMD ${i}`)[0] ?? '- -'
    const [where, answer] = l.split(' ')
    const found = unhex(where)
    const fromBin = found !== null && folder(found.slice(0, Math.max(found.lastIndexOf('\\'), 0))) === folder(BIN)
    return { command: c.command, found, fromBin, answer: unhex(answer), holds: (unhex(answer) ?? '').includes(c.expect) }
  })
  row.readBack = { ...brief(back), vars, pathAt, pathEntries: path.length, commands }
  const bad = []
  if (!signedIn(set)) bad.push('its variables were not set')
  for (const [k, v] of Object.entries(VARIABLES)) if (vars[k] !== v) bad.push(`${k} reads ${JSON.stringify(vars[k])} in the next sign-in`)
  if (pathAt < 0) bad.push(`its Path in the next sign-in does not hold ${BIN}`)
  for (const c of commands) if (!c.holds || !c.fromBin) bad.push(`${c.command} on its Path answered ${JSON.stringify(c.answer)} (found at ${JSON.stringify(c.found)}, not in ${BIN})`)
  for (const b of bad) (must ? problems : warnings).push(`${a.role} (${a.user}): ${b}`)
}

// The standard account on the two ports, and the real Claude Code by its path.
const std = hosts.accounts.find((a) => a.role === 'standard')
const up = () => script("[Console]::Out.WriteLine('AICC-UP yes')")
const ports = {
  keyOnPasswordPort: brief(await run(std, up(), { port: hosts.passwordPort })),
  passwordOnPasswordPort: await run(std, script(WHO), { port: hosts.passwordPort, password: true }),
  passwordOnKeyPort: brief(await run(std, up(), { password: true })),
}
results.ports = { ...ports, passwordOnPasswordPort: { ...brief(ports.passwordOnPasswordPort), ...who(ports.passwordOnPasswordPort) } }
if (!signedIn(ports.passwordOnPasswordPort)) problems.push(`the password port did not take the standard account's password: ${JSON.stringify(results.ports.passwordOnPasswordPort)}`)
if (ports.keyOnPasswordPort.line === 0) problems.push('the password port took a key')
if (ports.passwordOnKeyPort.line === 0) problems.push('the key port took a password')

const realClaude = need('ACCOUNT_REAL_CLAUDE')
const realVersion = need('ACCOUNT_REAL_VERSION')
const real = await run(std, script(["$ErrorActionPreference = 'Continue'", `$o = (& ${psq(realClaude)} --version 2>&1 | Out-String)`, "[Console]::Out.WriteLine('AICC-REAL ' + (Hex $o.Trim()))"]))
results.realClaude = { path: realClaude, ...brief(real), answer: unhex(field(real.out, 'AICC-REAL')[0]) }
if (!String(results.realClaude.answer ?? '').includes(realVersion)) problems.push(`the real Claude Code answered ${JSON.stringify(results.realClaude.answer)}, not ${realVersion}`)

writeFileSync(join(OUT, 'accounts.json'), `${JSON.stringify({ results, problems, warnings }, null, 2)}\n`)
for (const [role, r] of Object.entries(results)) console.log(`ACCOUNT ${role}: ${JSON.stringify(r)}`)
for (const w of warnings) console.log(`::warning::${w}`)
for (const p of problems) console.log(`::error::${p}`)
if (problems.length) process.exitCode = 1
