/**
 * Probe of lane MACP41 (issues #813 and #814), on a GitHub-hosted Mac only:
 * can a session holder that outlived its ssh connection put a picture on the
 * Mac's pasteboard, where Claude Code and Codex read it? It changes no product
 * code: the app's own remote helper adds the machine, holds the sessions over
 * real ssh (the system's Remote Login) and cuts and re-makes their links; the
 * writer (b41-mac-pasteboard.rs) runs INSIDE each holder's own terminal
 * through b41-mac-agent.sh, where a child the holder started would run.
 *
 * Set up and run by b41-mac-paste-ci.yml. From the environment:
 *   B41_DIR        the probe folder: pb, the pictures, the scripts, all readable by both accounts
 *   B41_USERS      the accounts, "<name>=desktop,<name>=none": which has a desktop login
 *   B41_CLAUDES    "<version>=<path>,...", the real Claude Codes
 *   B41_CODEX      the path of the real Codex 0.157.1
 *   REMOTE_HELPER_BIN, REMOTE_HELPER_MANIFEST, REMOTE_HELPER_OUT and the leg's
 *   variables, as tests/live/host-tools.ts takes them
 * The model is probe P11's stand-in on the loopback; the keys are made up.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import { createRequire } from 'module'
import { deflateSync } from 'zlib'
import * as fs from 'fs'
import * as path from 'path'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { nodeSshRunner, execArgv, sshEnv, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remotePlainLaunchSpec, remoteSessionId } from '../../src/main/remote-helper/session'
import { plainTerminalOf, remoteLaunchOf } from '../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../src/main/providers/codex/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../src/main/providers/claude/run-screen'
import { openCodexScreen, closeCodexScreen, submitCodexClipboard } from '../../src/main/providers/codex/session-screen'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { helperPasteRoute, type RoutePicture } from '../../src/main/paste/helper-route'
import { claudePromptImages, readClaudeScreen } from '../../src/shared/claude-screen'
import { readCodexScreen, codexFooterModels } from '../../src/shared/codex-screen'
import type { RunScreenTyping } from '../../src/main/providers/types'
import { legOf } from '../../tests/live/host-tools'
import { checkTarget } from '../../tests/live/never-hosts'
import { liveFirstScreen, selectedRow } from '../../tests/e2e/helpers/codex-first-screens'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set`)
  return v
}
const LEG = legOf()
const B = need('B41_DIR')
const OUT = need('REMOTE_HELPER_OUT')
const USERS = need('B41_USERS').split(',').map((u) => { const [name, desktop] = u.split('='); return { name, desktop: desktop === 'desktop' } })
const CLAUDES = need('B41_CLAUDES').split(',').map((c) => { const at = c.indexOf('='); return { version: c.slice(0, at), bin: c.slice(at + 1) } })
const CODEX = need('B41_CODEX')
const CODEX_MODEL = 'gpt-5.5'
const FAKE_KEY = 'sk-ant-e2e-fake-key-not-real-0000000000'
const CODEX_FAKE_KEY = 'sk-e2e-fake-key-not-real'
const ENV_FILE = '.aicc-e2e-paste-env'
const ESC = String.fromCharCode(27)
const CTRL_V = String.fromCharCode(0x16)
const WAITS = { readyWaitMs: 5_000, placeholderWaitMs: 10_000, enterDelayMs: 700 }

const req = createRequire(__filename)
const { pngPixelHashes } = req('./png-rgba.cjs') as { pngPixelHashes: (b: Buffer) => { rgbaSha256?: string; unread?: string } }
interface StandInEvent { ev: string; t?: number; path?: string; kind?: string; images?: Array<{ rgbaSha256?: string; kind?: string; width?: number | null; height?: number | null }> }
const { createModelStandIn } = req('./p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: StandInEvent) => void }) => { listen(): Promise<number>; close(): Promise<void> } }

const readings: Record<string, unknown> = {}
const logs: string[] = []
const events: StandInEvent[] = []
const runner = nodeSshRunner(() => 'ssh')
let helper: BundledHostHelper
let standIn: { listen(): Promise<number>; close(): Promise<void> } | undefined
let port = 0
let box = 0

const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
/** A reading, kept and printed as it is taken: a run that stops early still shows it. */
function note(k: string, v: unknown): void {
  readings[k] = v
  console.log(`== ${k}\n${typeof v === 'string' ? v : JSON.stringify(v, null, 1)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'b41-mac-paste.json'), `${JSON.stringify({ readings, logs, requests: events.filter((e) => e.ev === 'request') }, null, 2)}\n`)
}
async function until(what: string, ok: () => boolean | Promise<boolean>, ms: number): Promise<void> {
  const start = Date.now()
  while (!(await ok())) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await sleep(200)
  }
}

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}
/** A runner whose new links wait while it is held, so a cut lasts until it is let go. */
function gatedRunner(): { runner: SshRunner; hold(): void; release(): void } {
  let gate: Promise<void> = Promise.resolve()
  let open = () => {}
  return { runner: { ...runner, version: async () => { await gate; return runner.version() } }, hold: () => { gate = new Promise<void>((r) => { open = r }) }, release: () => open() }
}
/** The whole process list, a line each. */
const ps = (columns: string): string[] => spawnSync('/bin/ps', ['-axo', columns], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).stdout.split('\n').map((l) => l.trim()).filter((l) => l !== '')

/** One account on the Mac, as the app reaches it. */
class Account {
  readonly target: SshTarget
  readonly machines: RemoteMachines
  machine!: RemoteMachineRecord
  home = ''
  constructor(readonly name: string, readonly desktop: boolean) {
    this.target = { host: '127.0.0.1', user: name, port: 22 }
    this.machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => 1, log: (l) => { logs.push(`${name}: ${l}`) } })
  }
  ssh(command: string, input?: Buffer): { code: number | null; out: string; err: string } {
    const r = spawnSync('ssh', execArgv(this.target, { version: null }, `echo B41-OWN; ${command}`), { input: input ?? Buffer.alloc(0), env: sshEnv(process.env), timeout: 240_000, maxBuffer: 16 * 1024 * 1024 })
    const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
    const at = raw.indexOf('B41-OWN\n')
    return { code: r.status, out: at >= 0 ? raw.slice(at + 8) : '', err: String(r.stderr ?? '') }
  }
  async add(): Promise<void> {
    this.home = this.ssh('printf "%s\\n" "$HOME"').out.trim()
    const prepared = await this.machines.prepare([{ id: this.name, label: this.name, sessionType: 'ssh', sshConfig: { host: this.target.host, port: this.target.port, username: this.name } }], this.name)
    if (!prepared.ok) throw new Error(`prepare: ${JSON.stringify(prepared)}`)
    const added = await this.machines.add(prepared.token)
    if (!added.ok) throw new Error(`add: ${added.message}`)
    ;[this.machine] = this.machines.list()
  }
  /** The sshd processes of this account's connections now. */
  connections(): string {
    return ps('pid=,ppid=,user=,command=').filter((l) => /sshd/.test(l) && l.includes(`${this.name}@`)).join('\n')
  }
}

/** Runs commands inside a holder's terminal through b41-mac-agent.sh, with or without a link. */
class Agent {
  readonly dir: string
  private n = 0
  constructor(tag: string) {
    this.dir = path.join(B, `box-${++box}-${tag}`)
    fs.mkdirSync(this.dir)
    fs.chmodSync(this.dir, 0o777)
  }
  get start(): string { return `sh ${q(path.join(B, 'b41-mac-agent.sh'))} ${q(this.dir)} 1500` }
  async ready(): Promise<void> { await until('the agent in the holder', () => fs.existsSync(path.join(this.dir, 'agent.pid')), 60_000) }
  async run(command: string, ms = 240_000): Promise<string> {
    const n = ++this.n
    fs.writeFileSync(path.join(this.dir, `${n}.new`), `${command}\n`)
    fs.renameSync(path.join(this.dir, `${n}.new`), path.join(this.dir, `${n}.cmd`))
    await until(`command ${n} in the holder`, () => fs.existsSync(path.join(this.dir, `${n}.done`)), ms)
    return fs.readFileSync(path.join(this.dir, `${n}.out`), 'utf8')
  }
  stop(): void { try { fs.writeFileSync(path.join(this.dir, 'stop'), '') } catch { /* it ends by itself */ } }
}

/** The tab's ssh killed and no new one let in, until the account has no connection left. */
async function cut(a: Account, pty: RemoteHelperPty, gate: { hold(): void }): Promise<string> {
  const link = pty.linkPid
  gate.hold()
  if (link) process.kill(link)
  await until(`${a.name}'s connections to end`, () => a.connections() === '', 30_000)
  const holders = ps('pid=,ppid=,sess=,user=,command=').filter((l) => / hold /.test(l) && l.includes(a.name)).map((l) => l.slice(0, 160)).join('\n')
  return `the link (pid ${link}) killed; sshd processes of the account: ${a.connections() || 'none'}; its holders (pid ppid sess user command):\n${holders}`
}

// The pictures: opaque PNGs made here, named by their decoded pixels.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
  let c = 0xffffffff; for (const x of td) c = CRC_TABLE[(c ^ x) & 0xff] ^ (c >>> 8)
  const crc = Buffer.alloc(4); crc.writeUInt32BE((c ^ 0xffffffff) >>> 0)
  return Buffer.concat([len, td, crc])
}
function png(width: number, height: number, px: (x: number, y: number) => [number, number, number]): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set([...px(x, y), 255], y * (width * 4 + 1) + 1 + x * 4)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const PICTURES = {
  a: png(64, 48, (x, y) => [x * 4, y * 5, 200]),
  b: png(48, 40, (x, y) => [(x * y) & 0xff, 30, 255 - x * 5]),
  c: png(56, 44, (x, y) => [255 - y * 4, (x + y) * 2, x * 3]),
}
const asPicture = (bytes: Buffer): RoutePicture => ({ isEmpty: () => false, toPNG: () => bytes, toJPEG: () => Buffer.alloc(0) }) as unknown as RoutePicture
const rgba = (b: Buffer): string => { const h = pngPixelHashes(b); if (!h.rgbaSha256) throw new Error(`unread: ${h.unread}`); return h.rgbaSha256 }
const carrying = (from: number, ref: string, api: string) => events.slice(from).filter((e) => e.ev === 'request' && e.path === api && (e.images ?? []).some((i) => i.rgbaSha256 === ref))
const imagesSeen = (from: number) => events.slice(from).filter((e) => e.ev === 'request').map((e) => ({ path: e.path, images: e.images }))

/** What the writer puts: the PNG alone; the PNG and its TIFF; the PNG alone, for this computer only, its file removed at once; a JPEG the same way. */
type Put = 'png' | 'png-tiff' | 'png-here-only' | 'jpeg-here-only'

/** The writer, run by the agent in the holder: the picture as the holder would have stored it. */
async function putFromHolder(agent: Agent, bytes: Buffer, how: Put): Promise<string> {
  const file = path.join(agent.dir, `paste-${Date.now()}.png`)
  fs.writeFileSync(file, bytes); fs.chmodSync(file, 0o644)
  const pb = q(path.join(B, 'pb'))
  const made = (format: string) => `sips -s format ${format} ${q(file)} --out ${q(`${file}.${format}`)} >/dev/null 2>&1`
  const line = {
    png: `${pb} put public.png=${q(file)}`,
    'png-tiff': `${made('tiff')}; ${pb} put public.png=${q(file)} public.tiff=${q(`${file}.tiff`)}`,
    'png-here-only': `${pb} put public.png=${q(file)} --host-only; mv ${q(file)} ${q(`${file}.gone`)}`,
    'jpeg-here-only': `${made('jpeg')}; ${pb} put public.jpeg=${q(`${file}.jpeg`)} --host-only; mv ${q(`${file}.jpeg`)} ${q(`${file}.gone`)}`,
  }[how]
  return (await agent.run(line, 60_000)).trim()
}

/** Claude Code's or Codex's own folder for a run, with the made-up key, the trusted project and the stand-in named. */
function seed(a: Account, version: string): string {
  const made = a.ssh('umask 077; d=$(mktemp -d "$HOME/aicc-b41.XXXXXXXX") && mkdir "$d/config" "$d/project" "$d/codex" && echo "$d"').out.trim().split('\n').pop() ?? ''
  if (!/^\/[A-Za-z0-9._/-]+\/aicc-b41\.[A-Za-z0-9]+$/.test(made)) throw new Error(`no folder: ${made}`)
  const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  const env = { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: FAKE_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  const put = (file: string, text: string) => { const r = a.ssh(`umask 077; cat > ${q(file)} && echo PUT-OK`, Buffer.from(text)); if (!r.out.includes('PUT-OK')) throw new Error(`${file}: ${r.err}`) }
  put(`${made}/config/.claude.json`, JSON.stringify({ hasCompletedOnboarding: true, lastOnboardingVersion: version, theme: 'dark', numStartups: 1, autoUpdates: false, hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [FAKE_KEY.slice(-20)], rejected: [] }, projects: { [`${made}/project`]: project } }))
  put(`${made}/config/settings.json`, JSON.stringify({ env }))
  put(`${a.home}/${ENV_FILE}`, `${Object.entries(env).map(([k, v]) => `export ${k}=${q(v)}`).join('\n')}\n`)
  put(`${made}/codex/config.toml`, ['model_provider = "aiccpaste"', 'check_for_update_on_startup = false', '', '[model_providers.aiccpaste]', 'name = "loopback test harness"', `base_url = "http://127.0.0.1:${port}/v1"`, 'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '', `[projects.'${made}/project']`, 'trust_level = "trusted"', ''].join('\n'))
  return made
}
/** The CLI started by the holder, with the agent beside it: a wrapper that starts the agent, then becomes the CLI. */
function wrapper(agent: Agent, name: string, bin: string): string {
  const dir = path.join(agent.dir, 'bin')
  fs.mkdirSync(dir)
  const file = path.join(dir, name)
  fs.writeFileSync(file, `#!/bin/sh\ncase "\${1:-}" in --version|login) exec ${q(bin)} "$@";; esac\n${agent.start} </dev/null >/dev/null 2>&1 &\nexec ${q(bin)} "$@"\n`)
  fs.chmodSync(dir, 0o755); fs.chmodSync(file, 0o755)
  return file
}

/** A started CLI tab, as the two CLIs' cases use it. */
interface Tab { key: string; id: string; a: Account; agent: Agent; gate: ReturnType<typeof gatedRunner>; pty: RemoteHelperPty; api: string; typed: string[]; ready: () => Promise<boolean>; door: Parameters<typeof helperPasteRoute>[0]['door'] }

const screenOf = async (pty: RemoteHelperPty): Promise<string> => { try { return (await pty.screenRead!()).lines.map((l) => l.text).join('\n').trim() } catch (err) { return `(no screen: ${(err as Error).message})` } }

/** The most pictures one request of a tab carried so far, by the tab's key: a CLI sends the conversation's earlier ones again. */
const carried = new Map<string, number>()

/** The app's own paste route into the tab, its put done by the writer in the holder. */
async function press(tab: Tab, name: string, { how, bytes, large }: typeof ROUNDS[number]): Promise<boolean> {
  await until('the prompt again', tab.ready, 120_000)
  // A JPEG comes as the PNG macOS makes of it, and a CLI may make a large picture smaller: then one picture more in a request than this tab ever sent is the evidence.
  const changed = how === 'jpeg-here-only' || large
  const had = carried.get(tab.key) ?? 0
  const most = (since: number) => Math.max(0, ...imagesSeen(since).filter((r) => r.path === tab.api).map((r) => (r.images ?? []).length))
  const from = events.length
  let writer = ''
  tab.typed.length = 0
  const t = Date.now()
  const result = await helperPasteRoute({
    tab: () => ({ standIn: true, key: tab.pty.imagePasteKey, put: async () => { writer = await putFromHolder(tab.agent, bytes, how); return { name: 'paste-1.png', sha256: '' } } }),
    readPicture: async () => asPicture(bytes), readCopiedImage: async () => ({ error: 'no-image' }), write: async () => 'written',
    door: tab.door, log: (l) => { logs.push(l) },
  }).paste(tab.id, { press: { sessionId: tab.id, chord: 'image', focused: false } })
  const ms = Date.now() - t
  let got = false
  try { await until('the picture at the model', () => changed ? most(from) > had : carrying(from, rgba(bytes), tab.api).length > 0, 60_000); got = true } catch { /* noted */ }
  carried.set(tab.key, Math.max(had, most(from)))
  note(`${tab.key}-${name}`, { result, ms, typed: [...tab.typed], writer, [changed ? 'theModelGotANewPicture' : 'theModelGotThePicturePixelForPixel']: got, ...(got && !changed ? {} : { requests: imagesSeen(from), screen: await screenOf(tab.pty) }) })
  return got && result.outcome === 'sent'
}

/** The three pastes of a run: B41_ROUNDS, three ways by commas, each with a size ("png-here-only:3840x2160") or the small pictures. */
const ROUNDS = (process.env.B41_ROUNDS ?? 'png,png,png-tiff').split(',').map((r, n) => {
  const [how, size] = r.split(':') as [Put, string | undefined]
  const [w, h] = (size ?? '').split('x').map(Number)
  // A large one: flat areas, lines and noise, as a screenshot has; each its own.
  const bytes = size ? png(w, h, (x, y) => ((y >> 5) % 3 === n ? [(x * 7919 + y * 104729) & 0xff, (x ^ y) & 0xff, 90] : [30 + n * 40, 30, (y >> 4) & 0xff])) : [PICTURES.a, PICTURES.b, PICTURES.c][n]
  return { how, bytes, large: size !== undefined, name: size ? `${how} ${size} (${bytes.length} bytes)` : how }
})

/** Whether an attached tab whose terminal prints keeps the Mac awake, with a plain ssh terminal printing as the control; the sleep timer is put back. */
async function awake(a: Account, agent: Agent, ticks: () => number): Promise<unknown> {
  const held = () => (spawnSync('pmset', ['-g', 'assertions'], { encoding: 'utf8' }).stdout.split('\n').filter((l) => /ttyassertion/.test(l)).map((l) => l.trim()).join(' / '))
  const was = /^\s*sleep\s+(\d+)/m.exec(spawnSync('pmset', ['-g', 'custom'], { encoding: 'utf8' }).stdout)?.[1] ?? '0'
  spawnSync('sudo', ['pmset', '-a', 'sleep', '60'])
  const seen = async (over: () => boolean): Promise<string> => { let n = 0; while (!over()) { n++; const h = held(); if (h) return `held at reading ${n}: ${h}`; await sleep(500) } return `not held in ${n} readings` }
  try {
    const t0 = ticks()
    let done = false
    const printing = agent.run('i=0; while [ $i -lt 60 ]; do echo tick > /dev/tty; sleep 0.5; i=$((i+1)); done', 90_000).then(() => { done = true })
    const tab = await seen(() => done)
    await printing
    const control = spawn('ssh', ['-tt', '-o', 'BatchMode=yes', `${a.name}@127.0.0.1`, 'i=0; while [ $i -lt 60 ]; do echo tick; sleep 0.5; i=$((i+1)); done'], { stdio: 'ignore' })
    const ssh = await seen(() => control.exitCode !== null)
    control.kill()
    return { 'an attached tab, its terminal printing': tab, ticksThatReachedTheApp: ticks() - t0, 'the control, a plain ssh terminal printing': ssh }
  } finally {
    spawnSync('sudo', ['pmset', '-a', 'sleep', was])
  }
}

/** What every CLI case does once its tab is up. */
async function pasteRounds(tab: Tab): Promise<void> {
  await until('the CLI at its prompt', tab.ready, 120_000)
  await tab.agent.ready()
  note(`${tab.key}-key`, tab.pty.imagePasteKey)
  note(`${tab.key}-tree`, ps('pid=,ppid=,pgid=,sess=,user=,command=').filter((l) => /claude|codex|agent\.sh| hold /.test(l) && l.includes(tab.a.name)).map((l) => l.slice(0, 170)).join('\n'))
  if (!tab.a.desktop) {
    note(`${tab.key}-writer`, await putFromHolder(tab.agent, PICTURES.a, 'png-here-only'))
    const before = await screenOf(tab.pty)
    tab.pty.write(CTRL_V)
    // Whatever the CLI says of it, or nothing within the door's own wait.
    try { await until('the CLI to say something', async () => (await screenOf(tab.pty)) !== before, WAITS.placeholderWaitMs) } catch { /* it said nothing */ }
    note(`${tab.key}-screen-after-ctrl-v`, await screenOf(tab.pty))
    return
  }
  const first = await press(tab, `paste-1, ${ROUNDS[0].name}, its first link`, ROUNDS[0])
  note(`${tab.key}-cut`, await cut(tab.a, tab.pty, tab.gate))
  tab.gate.release()
  await until('the holder\'s screen on a new link', async () => { try { await tab.pty.screenRead!(); return true } catch { return false } }, 60_000)
  const second = await press(tab, `paste-2, ${ROUNDS[1].name}, after its first connection closed`, ROUNDS[1])
  const third = await press(tab, `paste-3, ${ROUNDS[2].name}, after its first connection closed`, ROUNDS[2])
  expect([first, second, third]).toEqual([true, true, true])
}
async function endTab(tab: Pick<Tab, 'agent' | 'gate' | 'pty'>): Promise<void> {
  tab.agent.stop(); tab.gate.release(); tab.pty.kill()
  await Promise.race([tab.pty.ended, sleep(20_000)])
}

const accounts: Account[] = USERS.map((u) => new Account(u.name, u.desktop))

beforeAll(async () => {
  checkTarget('127.0.0.1', { file: {}, env: undefined, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  if (process.platform !== 'darwin') throw new Error('a hosted Mac only')
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  standIn = createModelStandIn({ onEvent: (e) => { events.push(e) } })
  port = await standIn.listen()
  for (const a of accounts) await a.add()
}, 300_000)

afterAll(async () => {
  for (const a of accounts) { try { await a.machines.remove(a.machine.did) } catch { /* a throwaway runner */ } }
  await standIn?.close()
  note('logs', logs.slice(-200))
}, 120_000)

for (const a of accounts) {
  const tag = a.desktop ? 'desktop' : 'nodesktop'
  describe(a.desktop ? 'signed in at the desktop' : 'nobody signed in at the desktop', () => {
    it(`Q1 and Q3: the pasteboard from a live ssh session, a holder with its link, with none, and attached again (${tag})`, async () => {
      const ctx = (label: string) => `sh ${q(path.join(B, 'b41-mac-context.sh'))} ${label} ${q(B)} "$(mktemp -d /tmp/b41ctx.XXXXXX)"; sh ${q(path.join(B, 'b41-mac-folders.sh'))} ${label}`
      note(`${tag}-machine`, { os: a.machine.os, arch: a.machine.arch })
      note(`${tag}-1-live`, a.ssh(ctx(`${tag}-live`)).out)
      const agent = new Agent(tag)
      const gate = gatedRunner()
      const id = `b41-${tag}`
      const spec = remotePlainLaunchSpec(a.machine, plainTerminalOf(id, {}), {}, '~', 120, 40)
      const pty = new RemoteHelperPty({ appPtyId: id, machine: a.machine, installId: a.machines.installId(), runner: gate.runner, spec, kind: 'until-ended', log: (l) => { logs.push(l) } })
      let out = ''
      pty.onData((d) => { out += d })
      try {
        pty.write('echo "UP:$((40+2))"\r')
        await until('the shell', () => out.includes('UP:42'), 60_000)
        pty.write(`${agent.start}\r`)
        await agent.ready()
        note(`${tag}-2-holder-linked`, await agent.run(ctx(`${tag}-linked`)))
        note(`${tag}-cut`, await cut(a, pty, gate))
        note(`${tag}-3-holder-cut`, await agent.run(ctx(`${tag}-cut`)))
        if (a.desktop) {
          // What the holder wrote last (the PNG) is what the desktop itself sees.
          const file = path.join(agent.dir, 'desktop.png')
          const r = spawnSync(path.join(B, 'pb'), ['get', 'public.png', file], { encoding: 'utf8' })
          const same = fs.existsSync(file) && fs.readFileSync(file).equals(fs.readFileSync(path.join(B, 'pic.png')))
          note(`${tag}-the-job's-own-session-reads`, `${r.stdout.trim()} same=${same}`)
        } else {
          // The wait IS the reading: does a holder live on with no login of its account left?
          await sleep(60_000)
          note(`${tag}-after-60s-with-no-connection`, `${a.connections() || 'no connection'}; ${await agent.run('echo "the holder runs"; launchctl managername; ps -axo pid=,ppid=,command= | grep "[ ]hold " | cut -c1-120')}`)
        }
        gate.release()
        await until('a new link', () => a.connections() !== '', 60_000)
        note(`${tag}-4-holder-attached-again`, await agent.run(ctx(`${tag}-again`)))
        if (a.desktop) note(`${tag}-awake`, await awake(a, agent, () => out.split('tick').length - 1))
      } finally {
        note(`${tag}-tail`, out.slice(-1500))
        await endTab({ agent, gate, pty })
      }
    }, 900_000)

    for (const cli of CLAUDES) {
      it(`Q2: Claude Code ${cli.version} (${tag})`, async () => {
        const key = `${tag}-claude-${cli.version}`
        const dir = seed(a, cli.version)
        const agent = new Agent(key)
        const gate = gatedRunner()
        const id = key.replace(/[^a-z0-9-]/g, '-')
        const m: RemoteMachineRecord = { ...a.machine, claudePath: wrapper(agent, 'claude', cli.bin), check: { at: Date.now(), ok: true } }
        const plan0 = remoteLaunchOf(claudeRemoteLaunch, m, { ssh: { host: a.target.host, port: a.target.port, username: a.name, remotePath: `${dir}/project` } }, null, () => true, remoteSessionId(id), 120, 40, false, false, { configDir: `${dir}/config` })
        // The one thing the app does not ask for on a Mac yet: the holder's screen, for the placeholder.
        const plan = { ...plan0, first: { ...plan0.first, readsScreen: true } }
        const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: a.machines.installId(), runner: gate.runner, spec: plan.spec, plan, log: (l) => { logs.push(l) } })
        let out = ''
        let exited = false
        pty.onData((d) => { out += d })
        pty.onExit((e) => { exited = true; note(`${key}-exit`, e) })
        const typed: string[] = []
        const typing: RunScreenTyping = { leave: '', wholeWrites: true, live: () => !exited, write: (d) => { typed.push(d); pty.write(d) }, settled: (_d, ms) => sleep(ms), heldScreen: () => { const read = pty.screenRead; return read ? read() : Promise.reject(new Error('no screen read now')) } }
        const tab: Tab = {
          key, id, a, agent, gate, pty, typed, api: '/v1/messages',
          ready: async () => { try { const l = (await pty.screenRead!()).lines; return readClaudeScreen(l).screen === 'ready' && claudePromptImages(l) === 0 } catch { return false } },
          door: (sid, k, sentence) => CLAUDE_RUN_SCREEN.clipboard!(sid, k, sentence, WAITS, typing),
        }
        try {
          await pasteRounds(tab)
        } catch (err) {
          note(`${key}-failed`, { why: String(err), screen: await screenOf(pty), tail: out.slice(-2000) })
          throw err
        } finally {
          await endTab(tab)
        }
      }, 600_000)
    }

    it(`Q2: Codex 0.157.1 (${tag})`, async () => {
      const key = `${tag}-codex`
      const dir = seed(a, CLAUDES[0].version)
      const login = a.ssh(`CODEX_HOME=${q(`${dir}/codex`)} ${q(CODEX)} login --with-api-key >/dev/null 2>&1; echo "login=$?"`, Buffer.from(`${CODEX_FAKE_KEY}\n`))
      note(`${key}-login`, `${login.out.trim()} ${a.ssh(`${q(CODEX)} --version`).out.trim()}`)
      const agent = new Agent(key)
      const gate = gatedRunner()
      const id = `b41-${key}`
      const m: RemoteMachineRecord = { ...a.machine, codex: { path: wrapper(agent, 'codex', CODEX), version: '0.157.1' }, check: { at: Date.now(), ok: true } }
      const plan = remoteLaunchOf(codexRemoteLaunch, m, { provider: 'codex', codexOptions: { model: CODEX_MODEL, permissionsPreset: 'standard' }, ssh: { host: a.target.host, port: a.target.port, username: a.name, remotePath: `${dir}/project` } }, null, () => true, remoteSessionId(id), 120, 40, false, false, { configDir: `${dir}/codex` })
      const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: a.machines.installId(), runner: gate.runner, spec: plan.spec, plan, log: (l) => { logs.push(l) } })
      let out = ''
      let exited = false
      pty.onData((d) => { out += d })
      pty.onExit((e) => { exited = true; note(`${key}-exit`, e) })
      const typed: string[] = []
      const models = () => codexFooterModels([CODEX_MODEL], { unlisted: false })
      openCodexScreen(id, { cols: 120, rows: 40, write: (d) => { typed.push(d); pty.write(d) }, current: () => !exited, clamp: (d) => d, remote: { read: () => { const read = pty.screenRead; return read ? read() : Promise.reject(new Error('no screen read now')) }, models } })
      const answered = new Set<string>()
      const ready = async (): Promise<boolean> => {
        let r: Awaited<ReturnType<NonNullable<typeof pty.screenRead>>>
        try { r = await pty.screenRead!() } catch { return false }
        if (readCodexScreen(r.lines as never, models(), { title: r.title }).screen === 'ready') return true
        // Codex's first screens on a new account, answered once as a user does (tests/live/remote-paste.live.ts).
        const live = liveFirstScreen(r.lines.map((l) => l.text))
        const option = live?.kind === 'hooks' ? 'Trust all and continue' : live?.kind === 'model' ? 'Use existing model' : undefined
        if (!live || !option || answered.has(live.kind)) return false
        const marked = /(\d+)\./.exec(selectedRow(live.menu))?.[1]
        const wanted = live.menu.map((t) => new RegExp(`^\\s*(?:${String.fromCodePoint(0x203a)}\\s*)?(\\d+)\\.\\s*${option}\\b`).exec(t)?.[1]).find((n) => n !== undefined)
        if (marked === undefined || wanted === undefined) return false
        if (marked === wanted) answered.add(live.kind)
        pty.write(marked === wanted ? '\r' : Number(marked) < Number(wanted) ? `${ESC}[B` : `${ESC}[A`)
        await sleep(600)
        return false
      }
      const tab: Tab = {
        key, id, a, agent, gate, pty, typed, ready, api: '/v1/responses',
        door: (sid, k, sentence) => submitCodexClipboard(sid, k, sentence, { readyWaitMs: WAITS.readyWaitMs, placeholderWaitMs: WAITS.placeholderWaitMs }),
      }
      try {
        await pasteRounds(tab)
      } catch (err) {
        note(`${key}-failed`, { why: String(err), screen: await screenOf(pty), tail: out.slice(-2000) })
        throw err
      } finally {
        closeCodexScreen(id)
        await endTab(tab)
      }
    }, 600_000)
  })
}
