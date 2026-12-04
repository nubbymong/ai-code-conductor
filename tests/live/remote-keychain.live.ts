/**
 * The keychain readings (2.1.3-beta.29 plan, section 5.9: fact F9, for
 * decision D12; step L5.6; aicc_planning#490, #519). Which sign-in the vendor
 * CLI the job installed reads on a Mac, in the kind of session a helper tab
 * runs in there (one exec over ssh), measured with made-up values only: no
 * account, no secret, and nothing shaped like a real key.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e-macos` job of ci.yml,
 * on its `macos-arm64` entry only, against the job's own sshd on 127.0.0.1,
 * after the CLI installs and the step that makes the throwaway keychain. A
 * step of the job that always runs deletes that keychain and puts the
 * account's search list back. Never the owner's production server: the run
 * refuses the hosts it is given to refuse (./never-hosts.ts) and needs
 * 127.0.0.1. Run as
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-keychain.live.ts --retry=0
 * It fails, never skips, when what it needs is not given.
 *
 * What it takes, from the environment:
 *   REMOTE_HELPER_HOSTS      the job's hosts file (its own sshd)
 *   REMOTE_KEYCHAIN_CLI      the absolute path of the CLI the job installed (2.1.332)
 *   REMOTE_KEYCHAIN_SERVICE  the start of the name of that CLI's keychain item, as
 *                            ADR-030's probe P13 read it from its binary: with a
 *                            config folder named, the item's name is this, `-`, and
 *                            the first 8 hex digits of the SHA-256 of that folder
 *   REMOTE_KEYCHAIN_DIR      the job's throwaway keychain folder: readings.keychain-db
 *                            (locked, in the account's search list) and values.json,
 *                            its password and the made-up values, random hex made
 *                            and masked by the job's step. They reach the machine on
 *                            standard input only, and are in no reading or log
 *   REMOTE_HELPER_NEVER      hosts to refuse, beside the hosts file's "never" (not
 *                            needed on a GitHub-hosted runner checking its own sshd)
 *   REMOTE_HELPER_OUT        a folder for the readings (optional)
 *
 * How a reading is taken: the CLI runs one turn in print mode over ssh, with
 * a config folder of the run's own, pointed at probe P11's model stand-in on
 * this computer's loopback through a front of this file's own that records
 * which made-up value each request carried (which one only, never the value).
 * Every other address goes to a dead loopback port (HTTPS_PROXY, HTTP_PROXY
 * and ALL_PROXY; NO_PROXY names the loopback), so no made-up value leaves the
 * runner.
 *
 *   K0  a made-up API key in the environment: the control
 *   K1  the file token in the config folder's credentials file; no keychain item
 *   K2  the keychain token in the item; no file; the keychain unlocked in the
 *       same session first
 *   K3  as K2, with the keychain locked in the same session first
 *   K4  the file and the unlocked item together (recorded only)
 *   K5  recorded only: the runner's own login keychain read over ssh (does it
 *       refuse, as the real Mac did), the session's manager, Gatekeeper's
 *       status, the CLI's signature and the session's search list. The helper
 *       is built in the job's second part (plan steps L5.7 to L5.9), so its
 *       signature is not read here.
 * K6, a made-up sign-in file in a throwaway home of the other CLI, is a step
 * of the job's own after this file.
 *
 * F9's line, by the plan's decision lines (section 5.9), fixed in this file
 * before any run (f9Line below):
 *   FILE                   K0 arrived, and K1's request carried the file token
 *   KEYCHAIN AFTER UNLOCK  K0 arrived, K2's request carried the keychain token
 *                          and K3's did not
 *   FILE and KEYCHAIN AFTER UNLOCK  both of those
 *   NEITHER                K0 arrived, and neither K1 nor K2 carried its token
 *   NOT RUN                K0 did not arrive, or the CLI made no request in K1
 *                          to K3
 * "Arrived" and "carried": at least one request the front received during
 * that reading carried it. K4, K5 and K6 never change the line.
 * K2 and K3 count only as what they are named for: the keychain read
 * unlocked in K2's session (`security show-keychain-info` exit 0) and locked
 * in K3's (a non-zero exit), as the session itself read it just before the CLI
 * ran, and each test asserts that. A reading that ran under another state
 * gives no keychain line, and with no file line either, the line is NOT RUN.
 *
 * Limits, stated wherever the result is shown: a throwaway keychain on a
 * runner is not a user's login keychain on a Mac (K5 says how alike the two
 * sessions are), and FILE shows the read side only, never a sign-in's own
 * write.
 *
 * The readings (keychain-readings.json in REMOTE_HELPER_OUT): each reading's
 * set-up as read on the machine, the CLI's exit and its last output, and the
 * credential kind of every request the front received, with every made-up
 * value taken out of any text before it is kept.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as http from 'http'
import * as path from 'path'
import { createRequire } from 'module'
import { execArgv, sshEnv, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { checkTarget } from './never-hosts'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }

const req = createRequire(__filename)
interface StandInEvent { ev: string; t?: number; path?: string; kind?: string; run?: string | null }
interface StandIn { listen(): Promise<number>; close(): Promise<void> }
const { createModelStandIn } = req('../../helper/probes/p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: StandInEvent) => void }) => StandIn }

/** The CLI's version the job installs. */
const VERSION = '2.1.332'
/** Where every address but the loopback goes: a port nothing listens on (below 1024, only root may listen). */
const DEAD = 'http://127.0.0.1:9'
const NO_PROXY = '127.0.0.1,localhost'
/** A line of this file's own before the command's output. */
const OWN = 'AICC-KEYCHAIN-E2E-OUTPUT'
/** The run's own folder on the machine, as its shape must read before anything is removed there. */
const HOST_DIR_RE = /^\/[A-Za-z0-9._/-]+\/aicc-kcrun\.[A-Za-z0-9]+$/
/** A made-up value of the step's: 48 hex digits, not shaped like any real key. */
const MADE_UP = /^[0-9a-f]{48}$/
/** The runner's own login keychain, as the session names it. */
const LOGIN_KEYCHAIN = '$HOME/Library/Keychains/login.keychain-db'

/** The lines F9 can take (plan section 5.9). */
const F9_LINES = ['FILE', 'KEYCHAIN AFTER UNLOCK', 'FILE and KEYCHAIN AFTER UNLOCK', 'NEITHER', 'NOT RUN'] as const

type Credential = 'env-key' | 'file-token' | 'keychain-token' | 'other-key' | 'other-bearer' | 'none'
interface Seen { reading: string; t: number; method: string; path: string; credentials: Credential[] }
interface Values { password: string; envKey: string; fileToken: string; keychainToken: string; refresh: string }
const VALUE_NAMES = ['password', 'envKey', 'fileToken', 'keychainToken', 'refresh'] as const
interface Reading { plan: string; code: number | null; timedOut: boolean; lines: Record<string, string>; requests: Seen[]; output: string; stderr: string }

let target: SshTarget
let values: Values | undefined
let cli = ''
let keychain = ''
let keychainDir = ''
let service = ''
let hostDir = ''
let frontPort = 0
/** The reading the front's requests are counted to. */
let current = 'set-up'
const seen: Seen[] = []
const events: StandInEvent[] = []
let standIn: StandIn | undefined
let front: http.Server | undefined
const taken: Record<string, Reading> = {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** A word for a POSIX shell, single-quoted. */
const quoted = (s: string) => `'${s.split("'").join(`'"'"'`)}'`

/** Any text with every made-up value taken out, before it is kept or shown. */
function scrub(text: string): string {
  let s = text
  if (values) for (const k of VALUE_NAMES) s = s.split(values[k]).join(`<${k}>`)
  return s
}

/** Which made-up value a request carried: the API key header, the bearer token, both, or none. */
function credentialsOf(h: http.IncomingHttpHeaders): Credential[] {
  const v = values!
  const out: Credential[] = []
  const key = h['x-api-key']
  if (typeof key === 'string' && key !== '') out.push(key === v.envKey ? 'env-key' : 'other-key')
  const auth = h.authorization
  if (typeof auth === 'string' && auth !== '') {
    const bearer = /^Bearer\s+(\S+)\s*$/i.exec(auth)?.[1] ?? ''
    out.push(bearer === v.fileToken ? 'file-token' : bearer === v.keychainToken ? 'keychain-token' : bearer === v.envKey ? 'env-key' : 'other-bearer')
  }
  return out.length > 0 ? out : ['none']
}

/** One plain ssh exec for the file's own steps, without blocking this
 *  process (the front and the stand-in answer the CLI from it meanwhile). */
function sshRun(command: string, input: string, ms: number): Promise<{ code: number | null; out: string; err: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn('ssh', execArgv(target, { version: null }, `echo ${OWN}\n${command}`), { env: sshEnv(process.env), stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL') }, ms)
    child.stdout.on('data', (d: Buffer) => { if (out.length < 1_000_000) out += d.toString('utf8') })
    child.stderr.on('data', (d: Buffer) => { if (err.length < 200_000) err += d.toString('utf8') })
    child.on('error', (e) => { err += String(e) })
    child.on('close', (code) => {
      clearTimeout(timer)
      const raw = out.split('\r\n').join('\n')
      const at = raw.indexOf(`${OWN}\n`)
      resolve({ code, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '', err, timedOut })
    })
    child.stdin.on('error', () => { /* the exec ended first: its exit says so */ })
    child.stdin.end(input)
  })
}

/** A file of the run's own written on the machine, private to the account, its text on standard input. */
async function put(file: string, text: string): Promise<void> {
  const r = await sshRun(`umask 077; cat > ${quoted(file)} && chmod 600 ${quoted(file)} && echo PUT-OK`, text, 60_000)
  if (!r.out.includes('PUT-OK')) throw new Error(`${file} was not written on the machine (exit ${r.code})`)
}

/** The sign-in record the CLI keeps (its file's shape; in the keychain item, the same text), with a made-up token. */
const signIn = (token: string) => `${JSON.stringify({ claudeAiOauth: { accessToken: token, refreshToken: values!.refresh, expiresAt: Date.now() + 365 * 24 * 3600 * 1000, scopes: ['user:inference', 'user:profile'], subscriptionType: 'pro' } })}\n`

/** The shell names every command below reads: the keychain, the item's name, the config folder, the login keychain. */
const shellNames = () => `kc=${quoted(keychain)}; svc=${quoted(service)}; cfg=${quoted(`${hostDir}/config`)}; login="${LOGIN_KEYCHAIN}"`

/** The lines of `NAME=value` a command printed before the CLI's output. */
function namedLines(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const l of text.split('\n')) {
    const m = /^([A-Z][A-Z0-9-]*)=(.*)$/.exec(l.trim())
    if (m) out[m[1]] = scrub(m[2])
  }
  return out
}

/** The throwaway keychain's item with the keychain token, added in a session
 *  of its own after unlocking it there: both through `security -i`, so the
 *  password and the item's text reach it on standard input, never on a
 *  command line. */
async function addItem(): Promise<Record<string, string>> {
  const hex = Buffer.from(signIn(values!.keychainToken).trim(), 'utf8').toString('hex')
  const r = await sshRun([
    shellNames(),
    'IFS= read -r pw; IFS= read -r hex',
    `printf 'unlock-keychain -p "%s" "%s"\\nadd-generic-password -U -a "%s" -s "%s" -X "%s" "%s"\\n' "$pw" "$kc" "$USER" "$svc" "$hex" "$kc" | security -i >/dev/null 2>&1`,
    'unset pw hex',
    'security find-generic-password -a "$USER" -s "$svc" "$kc" >/dev/null 2>&1 && echo ITEM=yes || echo ITEM=no',
  ].join('\n'), `${values!.password}\n${hex}\n`, 60_000)
  return { ...namedLines(r.out), exit: String(r.code) }
}

/** One reading: the keychain unlocked or locked in this session first (or
 *  left), the made-up API key in the environment or not, then one print-mode
 *  turn of the CLI, and what is there after it. */
async function take(name: string, o: { plan: string; keychain: 'unlock' | 'lock' | 'as-is'; envKey: boolean }): Promise<Reading> {
  const out = `${hostDir}/out-${name}.txt`
  const command = [
    shellNames(),
    'IFS= read -r pw; IFS= read -r k',
    o.keychain === 'unlock' ? `printf 'unlock-keychain -p "%s" "%s"\\n' "$pw" "$kc" | security -i >/dev/null 2>&1` : o.keychain === 'lock' ? 'security lock-keychain "$kc"' : ':',
    'unset pw',
    'security show-keychain-info "$kc" >/dev/null 2>&1; echo "KEYCHAIN-INFO-EXIT=$?"',
    '[ -f "$cfg/.credentials.json" ] && echo FILE-BEFORE=yes || echo FILE-BEFORE=no',
    'security find-generic-password -s "$svc" "$kc" >/dev/null 2>&1 && echo ITEM-BEFORE=yes || echo ITEM-BEFORE=no',
    'security find-generic-password -s "$svc" "$login" >/dev/null 2>&1 && echo LOGIN-ITEM-BEFORE=yes || echo LOGIN-ITEM-BEFORE=no',
    `cd ${quoted(`${hostDir}/project`)} || exit 97`,
    'unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN',
    `export CLAUDE_CONFIG_DIR="$cfg" ANTHROPIC_BASE_URL=${quoted(`http://127.0.0.1:${frontPort}`)}`,
    `export HTTPS_PROXY=${DEAD} HTTP_PROXY=${DEAD} ALL_PROXY=${DEAD} https_proxy=${DEAD} http_proxy=${DEAD} all_proxy=${DEAD} NO_PROXY=${NO_PROXY} no_proxy=${NO_PROXY}`,
    'export DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 DISABLE_ERROR_REPORTING=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1',
    '[ -n "$k" ] && export ANTHROPIC_API_KEY="$k"',
    'unset k',
    `${quoted(cli)} -p 'Say ok.' --max-turns 1 </dev/null >${quoted(out)} 2>&1; echo "CLI-EXIT=$?"`,
    '[ -f "$cfg/.credentials.json" ] && echo FILE-AFTER=yes || echo FILE-AFTER=no',
    'security find-generic-password -s "$svc" "$kc" >/dev/null 2>&1 && echo ITEM-AFTER=yes || echo ITEM-AFTER=no',
    'security find-generic-password -s "$svc" "$login" >/dev/null 2>&1 && echo LOGIN-ITEM-AFTER=yes || echo LOGIN-ITEM-AFTER=no',
    'echo CLI-OUTPUT-BEGIN',
    `tail -c 3000 ${quoted(out)}`,
    'echo',
    'echo CLI-OUTPUT-END',
  ].join('\n')
  current = name
  const from = seen.length
  const r = await sshRun(command, `${o.keychain === 'unlock' ? values!.password : ''}\n${o.envKey ? values!.envKey : ''}\n`, 180_000)
  await sleep(500)
  current = 'between'
  const at = r.out.indexOf('CLI-OUTPUT-BEGIN\n')
  const head = at >= 0 ? r.out.slice(0, at) : r.out
  const tail = at >= 0 ? r.out.slice(at + 'CLI-OUTPUT-BEGIN\n'.length).split('CLI-OUTPUT-END')[0] : ''
  const reading: Reading = {
    plan: o.plan,
    code: r.code,
    timedOut: r.timedOut,
    lines: namedLines(head),
    requests: seen.slice(from).filter((s) => s.reading === name),
    output: scrub(tail).trim().slice(-3000),
    stderr: scrub(r.err).trim().slice(-2000),
  }
  taken[name] = reading
  note(name, { ...reading, carried: [...new Set(reading.requests.flatMap((q) => q.credentials))] })
  return reading
}

/** F9's line from the readings, by the plan's decision lines (section 5.9),
 *  fixed before any run (see the header). */
function f9Line(r: Record<string, Reading | undefined>): (typeof F9_LINES)[number] {
  const carried = (k: string, c: Credential) => r[k]?.requests.some((q) => q.credentials.includes(c)) ?? false
  const asked = (k: string) => (r[k]?.requests.length ?? 0) > 0
  if (!carried('K0', 'env-key')) return 'NOT RUN'
  const file = carried('K1', 'file-token')
  // K2 read the keychain unlocked and K3 locked, by the session's own reading of it (see the header).
  const asNamed = r.K2?.lines['KEYCHAIN-INFO-EXIT'] === '0' && /^[1-9][0-9]*$/.test(r.K3?.lines['KEYCHAIN-INFO-EXIT'] ?? '')
  const afterUnlock = asNamed && carried('K2', 'keychain-token') && !carried('K3', 'keychain-token')
  if (file && afterUnlock) return 'FILE and KEYCHAIN AFTER UNLOCK'
  if (file) return 'FILE'
  if (afterUnlock) return 'KEYCHAIN AFTER UNLOCK'
  if (!asNamed || (!asked('K1') && !asked('K2') && !asked('K3'))) return 'NOT RUN'
  return 'NEITHER'
}

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; never?: unknown }
  target = { host: String(hosts.host), user: String(hosts.user), port: Number(hosts.port ?? 22) }
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  // The model stand-in and the front listen on this computer's loopback: the job's own sshd only.
  if (target.host !== '127.0.0.1') throw new Error('this check runs against the CI job\'s own sshd on 127.0.0.1 only')
  if (process.platform !== 'darwin') throw new Error('the keychain readings are taken on a Mac runner only')
  note('target', `${target.user}@${target.host}:${target.port}`)
  cli = need('REMOTE_KEYCHAIN_CLI')
  if (!path.posix.isAbsolute(cli)) throw new Error('REMOTE_KEYCHAIN_CLI is the absolute path of the CLI on the machine')
  keychainDir = need('REMOTE_KEYCHAIN_DIR')
  keychain = path.posix.join(keychainDir, 'readings.keychain-db')
  if (!fs.existsSync(keychain)) throw new Error('the job\'s throwaway keychain is not there: its step did not make it')
  const v = JSON.parse(fs.readFileSync(path.join(keychainDir, 'values.json'), 'utf8')) as Partial<Record<(typeof VALUE_NAMES)[number], unknown>>
  for (const k of VALUE_NAMES) if (typeof v[k] !== 'string' || !MADE_UP.test(v[k] as string)) throw new Error(`values.json's ${k} is not a made-up value of the step's (48 hex digits)`)
  if (new Set(VALUE_NAMES.map((k) => v[k])).size !== VALUE_NAMES.length) throw new Error('values.json\'s made-up values are not all different')
  values = v as Values
  standIn = createModelStandIn({ onEvent: (e) => { events.push(e) } })
  const standInPort = await standIn.listen()
  // The front: counts each request to the reading it came in, by the made-up value it carried, then hands it to the stand-in as it came.
  front = http.createServer((q, s) => {
    seen.push({ reading: current, t: Date.now(), method: q.method ?? '', path: (q.url ?? '').split('?')[0], credentials: credentialsOf(q.headers) })
    const up = http.request({ host: '127.0.0.1', port: standInPort, method: q.method, path: q.url, headers: { ...q.headers, host: `127.0.0.1:${standInPort}` } }, (r) => {
      s.writeHead(r.statusCode ?? 502, r.headers)
      r.pipe(s)
    })
    up.on('error', () => { if (!s.headersSent) s.writeHead(502); s.end() })
    q.pipe(up)
  })
  const server = front
  frontPort = await new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port))
  })
  // The run's own folder there: the CLI's config folder and a project folder.
  const up = await sshRun('umask 077; d=$(mktemp -d "$HOME/aicc-kcrun.XXXXXXXX") && mkdir "$d/config" "$d/project" && cd "$d/project" && echo "$d $(pwd -P)"', '', 60_000)
  const [dir, real] = up.out.trim().split('\n').pop()?.split(' ') ?? []
  if (!HOST_DIR_RE.test(dir ?? '')) throw new Error(`the run's folder was not made on the machine (exit ${up.code})`)
  hostDir = dir
  // The item's name for this config folder (ADR-030, P13), and for the job's clean-up step.
  service = `${need('REMOTE_KEYCHAIN_SERVICE')}-${createHash('sha256').update(`${hostDir}/config`).digest('hex').slice(0, 8)}`
  fs.writeFileSync(path.join(keychainDir, 'service-name'), `${service}\n`)
  note('item-name', service)
  // Onboarding done, the made-up key approved, the project trusted, auto-update off, as the restart check seeds its config.
  const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  await put(`${hostDir}/config/.claude.json`, `${JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: VERSION, theme: 'dark', numStartups: 1, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [values.envKey.slice(-20)], rejected: [] },
    projects: { [`${hostDir}/project`]: project, [real ?? `${hostDir}/project`]: project },
  }, null, 2)}\n`)
  const version = await sshRun(`${quoted(cli)} --version`, '', 60_000)
  note('cli-version', version.out.trim())
  if (!version.out.includes(VERSION)) throw new Error(`REMOTE_KEYCHAIN_CLI is not version ${VERSION}: ${version.out.trim()}`)
  note('session-search-list', (await sshRun('security list-keychains -d user 2>&1', '', 30_000)).out.trim())
}, 180_000)

afterAll(async () => {
  current = 'clean-up'
  if (target && service && hostDir) {
    // A copy the CLI may have made in the login keychain goes; the job's step deletes the throwaway keychain itself.
    const r = await sshRun(`${shellNames()}\nsecurity delete-generic-password -s "$svc" "$login" >/dev/null 2>&1 && echo LOGIN-ITEM-DELETED=yes || echo LOGIN-ITEM-DELETED=no`, '', 30_000)
    note('clean-up', namedLines(r.out))
  }
  if (target && HOST_DIR_RE.test(hostDir)) await sshRun(`rm -rf -- ${quoted(hostDir)}`, '', 60_000)
  await new Promise<void>((resolve) => { if (!front) { resolve(); return } front.close(() => resolve()); front.closeAllConnections?.() })
  await standIn?.close()
  note('front-requests', seen)
  note('model-requests', events.filter((e) => e.ev === 'request').map(({ t, path: p, kind, run }) => ({ t, path: p, kind, run })))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'keychain-readings.json'), `${scrub(JSON.stringify({ at: new Date().toISOString(), readings }, null, 2))}\n`)
  }
}, 150_000)

describe('the keychain readings over the job\'s own sshd (plan section 5.9)', () => {
  it('K0, the control: a made-up API key in the environment reaches the stand-in', async () => {
    const r = await take('K0', { plan: 'a made-up API key in the environment; no file, no item', keychain: 'as-is', envKey: true })
    expect(r.lines['FILE-BEFORE']).toBe('no')
    expect(r.lines['ITEM-BEFORE']).toBe('no')
    expect(r.requests.some((q) => q.credentials.includes('env-key')), JSON.stringify(r)).toBe(true)
  }, 240_000)

  it('K1: the file token in the credentials file, and no item', async () => {
    await put(`${hostDir}/config/.credentials.json`, signIn(values!.fileToken))
    const r = await take('K1', { plan: 'the file token in the credentials file; no keychain item', keychain: 'as-is', envKey: false })
    expect(r.lines['FILE-BEFORE']).toBe('yes')
    expect(r.lines['ITEM-BEFORE']).toBe('no')
  }, 240_000)

  it('K2: the keychain token in the item, no file, the keychain unlocked in the same session first', async () => {
    await sshRun(`rm -f -- ${quoted(`${hostDir}/config/.credentials.json`)}`, '', 30_000)
    const added = await addItem()
    note('K2-item-added', added)
    expect(added.ITEM, JSON.stringify(added)).toBe('yes')
    const r = await take('K2', { plan: 'the keychain token in the item; no file; the keychain unlocked in the same session first', keychain: 'unlock', envKey: false })
    expect(r.lines['FILE-BEFORE']).toBe('no')
    expect(r.lines['KEYCHAIN-INFO-EXIT'], 'K2: the keychain read unlocked in its session').toBe('0')
  }, 240_000)

  it('K3: as K2, with the keychain locked in the same session first', async () => {
    const r = await take('K3', { plan: 'as K2, with the keychain locked in the same session first', keychain: 'lock', envKey: false })
    expect(r.lines['FILE-BEFORE']).toBe('no')
    expect(r.lines['KEYCHAIN-INFO-EXIT'], 'K3: the keychain read locked in its session').toMatch(/^[1-9][0-9]*$/)
  }, 240_000)

  it('K4: the file and the unlocked item together (recorded only)', async () => {
    await put(`${hostDir}/config/.credentials.json`, signIn(values!.fileToken))
    const r = await take('K4', { plan: 'the file token in the file and the keychain token in the unlocked item', keychain: 'unlock', envKey: false })
    expect(r.lines['FILE-BEFORE']).toBe('yes')
  }, 240_000)

  it('K5: the session\'s own readings (recorded only)', async () => {
    current = 'K5'
    const probe = async (command: string) => { const r = await sshRun(`${command} 2>&1; echo "EXIT=$?"`, '', 60_000); return scrub(r.out.trim()) }
    const k5 = {
      'login-keychain-info': await probe(`security show-keychain-info "${LOGIN_KEYCHAIN}"`),
      'session-manager': await probe('launchctl managername'),
      gatekeeper: await probe('spctl --status'),
      'cli-signature': await probe(`codesign -dv ${quoted(cli)}`),
      'search-list': await probe('security list-keychains -d user'),
      'default-keychain': await probe('security default-keychain -d user'),
      system: await probe('sw_vers; uname -m'),
      helper: 'built in the job\'s second part (plan steps L5.7 to L5.9): no signature reading of it here',
    }
    note('K5', k5)
    current = 'between'
    expect(k5['session-manager']).toMatch(/EXIT=0$/)
  }, 240_000)

  it('F9: the line the decision lines give, fixed before the run', () => {
    const line = f9Line(taken)
    note('F9', { line, by: Object.fromEntries(['K0', 'K1', 'K2', 'K3', 'K4'].map((k) => [k, [...new Set(taken[k]?.requests.flatMap((q) => q.credentials) ?? [])]])) })
    console.log(`F9: ${line}`)
    expect(F9_LINES).toContain(line)
  })
})
