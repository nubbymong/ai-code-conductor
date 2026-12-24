/**
 * A picture into a Claude Code tab and a Codex tab through the session helper,
 * on a Linux, a Mac or a Windows machine (lane MACP41, stage 3 of the first
 * lane of 2.1.3-beta.42, issue 813; ADR-032; docs/remote/helper-protocol.md
 * section 15): the app's own paste route, its file.put and the paste key
 * bound to the connection that took the picture, under Node, against the REAL
 * Claude Code 2.1.332 and the REAL Codex 0.157.1 on a real machine over real
 * ssh with key sign-in only, both pointed at probe P11's model stand-in.
 *
 * WHAT EACH TEST CLAIMS is what the assistant itself showed: its placeholder
 * ("[Image #N]") in its own prompt AFTER the key, in the tab that pasted, and
 * the picture THAT tab's model request carried, compared by its decoded pixels
 * (helper/probes/png-rgba.cjs: the assistants re-encode what they read), and
 * not the other tab's. A picture on the clipboard is not proof that the
 * assistant took it. Nothing here reads the machine's own files, processes or
 * clipboard: the same code runs on every system, and only the machine's
 * actions (tests/live/host-tools.ts) are the machine's own.
 *
 * Where it runs: the dispatch-only jobs of ci.yml, against the runner's own
 * sshd (the model stand-in listens on this computer's loopback, which a
 * machine reaches only when it is this computer):
 *   remote-helper-e2e          a Linux machine, both legs
 *   remote-helper-e2e-macos    a Mac, the macos-arm64 leg (the Intel leg has no
 *                              real assistants: its helper tests only), with a
 *                              second account nobody signs in to at the desktop
 *   remote-helper-e2e-windows  a Windows machine, both legs
 *   remote-helper-e2e-wsl      a Linux machine in the Windows Subsystem for
 *                              Linux, the app on Windows (a probe of its own)
 * Never the owner's production server: the run refuses the hosts it is given
 * to refuse, and refuses to start without them (./never-hosts.ts).
 * Run as
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-paste.live.ts --retry=0
 * It fails, never skips, when what it needs is not given.
 *
 * What it takes, from the environment (no secret anywhere):
 *   REMOTE_HELPER_HOSTS, REMOTE_HELPER_BIN, REMOTE_HELPER_MANIFEST
 *                        as the device check takes them (a Windows leg's hosts
 *                        file names its accounts: tests/live/windows-host-setup.ps1)
 *   REMOTE_PASTE_CLAUDE  the absolute path of the real Claude Code on the machine
 *   REMOTE_PASTE_CODEX   the absolute path of the real Codex 0.157.1 on the machine
 *   REMOTE_PASTE_NO_DESKTOP  on a Mac leg: the name of a second account on the
 *                        machine that nobody signs in to at the desktop
 *   REMOTE_HELPER_NEVER  hosts to refuse, beside the hosts file's "never"
 *   REMOTE_HELPER_OUT    a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                        the leg: its row of the helper table and the machine's
 *                        expected answers (tests/live/host-tools.ts)
 *
 * In order:
 *   1. Add the machine (its Check installs the helper).
 *   2. A Claude Code tab on it, launched as the app launches it, its prompt
 *      read on the holder's screen.
 *   3. Alt+V from outside the terminal: the placeholder showed after the key,
 *      the sentence and Enter followed, the model got the picture.
 *   4. Snap: the same with Snap's sentence.
 *   5. A link cut between two pastes: the second paste on the new link shows
 *      its placeholder and reaches the model once.
 *   6. A second Claude Code tab on the same account, and both tabs paste at
 *      once: each shows its own placeholder and its own model request carries
 *      its own picture and not the other's.
 *   7. A Codex tab: Alt+V, then Snap, each shown in its composer and carried
 *      to the model.
 *   8. A Claude Code tab and a Codex tab paste at once.
 *   9. (a Mac) The second account with no desktop: "nobody signed in there",
 *      nothing typed.
 *  10. (the app on Windows, the machine a Linux one) A held session's own
 *      conversation files, listed and read (./conversation-files.ts): that
 *      job runs this file alone, the other legs run it in the device check.
 * Then: the tabs end, the run's folder on the machine goes, the env file the
 * rc step reads goes.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import { createRequire } from 'module'
import { deflateSync } from 'zlib'
import * as fs from 'fs'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { nodeSshRunner, execArgv, sshEnv, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remotePlainLaunchSpec, remoteSessionId } from '../../src/main/remote-helper/session'
import { plainTerminalOf, remoteLaunchOf } from '../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../src/main/providers/claude/run-screen'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { hostActions, legOf, windowsCommand, windowsTools } from './host-tools'
import { helperPasteRoute, type HelperTabPaste, type RoutePicture } from '../../src/main/paste/helper-route'
import { claudePromptImages, readClaudeScreen } from '../../src/shared/claude-screen'
import { PASTE_SENTENCE, SNAP_RECTANGLE_SENTENCE, notPasted } from '../../src/shared/clipboard-paste'
import { codexRemoteLaunch } from '../../src/main/providers/codex/remote-launch'
import { openCodexScreen, feedCodexScreen, closeCodexScreen, submitCodexClipboard, readCodexScreenOnce } from '../../src/main/providers/codex/session-screen'
import { PASTE_END, PASTE_START, TAKE_BACK_JOIN_KEY, TURN_ENTER } from '../../src/main/providers/codex/composer-submit'
import { CODEX_HOOK_EVENTS } from '../../src/main/providers/codex/hooks'
import { readCodexScreen, codexFooterModels, codexTitleBusy, createCodexTitleWatch } from '../../src/shared/codex-screen'
import { codexImagePlaceholderShown } from '../../src/shared/codex-image-screen'
import type { RunScreenTyping } from '../../src/main/providers/types'
import { liveFirstScreen, selectedRow, type FirstScreen } from '../e2e/helpers/codex-first-screens'
import { checkTarget } from './never-hosts'
import { checkConversationFiles } from './conversation-files'
import { makeWindowsBundle } from './windows-bundle'
import { psq } from './windows-c1.mjs'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on: its row of the helper table and the machine's expected answers (tests/live/host-tools.ts). */
const LEG = legOf()
/** What the check does on the machine, as commands for the machine's system. */
const ACTIONS = hostActions(LEG)
/** The machine is a Windows one: the runner's own, over its own OpenSSH server. */
const WINDOWS = LEG.os === 'Windows'
/** The machine is a Mac. */
const MAC = LEG.os === 'Darwin'
/** The key each assistant's own image paste has on this machine: Alt+V on Windows, Ctrl+V elsewhere. */
const KEY = WINDOWS ? '\u001bv' : '\u0016'
/** The second account of a Mac leg, with no desktop login, when given. */
const NO_DESKTOP = MAC ? (process.env.REMOTE_PASTE_NO_DESKTOP || '') : ''
/** The model stand-in's address as the job's accounts step sets it for each Windows account (ACCOUNT_VARIABLES in ci.yml). */
const ACCOUNT_BASE_URL = 'http://127.0.0.1:47821'

const req = createRequire(__filename)
const { pngPixelHashes } = req('../../helper/probes/png-rgba.cjs') as { pngPixelHashes: (b: Buffer) => { rgbaSha256?: string; unread?: string } }
interface StandInEvent { ev: string; t?: number; path?: string; kind?: string; run?: string | null; images?: Array<{ rgbaSha256?: string; sha256?: string; kind?: string; width?: number | null; height?: number | null }> }
const { createModelStandIn } = req('../../helper/probes/p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: StandInEvent) => void }) => { listen(): Promise<number>; close(): Promise<void> } }

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
/** A reading, kept as it is taken: a run that stops early still has it. */
function note(k: string, v: unknown): void {
  readings[k] = v
  if (!OUT) return
  try {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'remote-paste.json'), `${JSON.stringify({ at: new Date().toISOString(), host: os.hostname(), leg: LEG.row.id, readings }, null, 2)}\n`)
  } catch { /* the readings are best effort */ }
}
const logs: string[] = []
const events: StandInEvent[] = []

/** The Claude Code this check runs, and the made-up key its config approves (no secret: the stand-in takes any). */
const CLAUDE_VERSION = '2.1.332'
const FAKE_KEY = 'sk-ant-e2e-fake-key-not-real-0000000000'
/** The env file the job's rc step reads in an interactive login shell, for the CLI the tab starts. */
const ENV_FILE = '.aicc-e2e-paste-env'
/** The door's own waits (session-input: CLIPBOARD_READY_WAIT_MS, CLIPBOARD_PLACEHOLDER_WAIT_MS, CLIPBOARD_ENTER_DELAY_MS). */
const WAITS = { readyWaitMs: 5_000, placeholderWaitMs: 10_000, enterDelayMs: 700 }
/** The Codex this check runs, the model its tab names, and the made-up key it signs in with (no secret: the stand-in takes any). */
const CODEX_VERSION = '0.157.1'
const CODEX_MODEL = 'gpt-5.5'
const CODEX_FAKE_KEY = 'sk-e2e-fake-key-not-real'
/**
 * The screens Codex 0.157.1 shows before its composer in an account's first
 * session on a machine, and the option a user picks on each, once. Each is
 * found as tests/e2e/helpers/codex-first-screens.ts finds one: the screen
 * whose title is LOWEST on screen is the live one, its menu the rows from that
 * title down, and the marked option the LAST marked row of that menu. It is
 * answered by its marked option: Down or Up to the option, then Enter.
 *  - its review of the app's hooks, new to the account: Trust all and continue;
 *  - its offer of a newer model than the tab's: Use existing model;
 *  - on Windows, its sandbox set-up: Use non-admin sandbox (the administrator
 *    set-up is the owner's to choose).
 */
const CODEX_FIRST_SCREENS = [
  { label: 'hooks review', kind: 'hooks', option: 'Trust all and continue' },
  { label: 'new model offer', kind: 'model', option: 'Use existing model' },
  ...(WINDOWS ? [{ label: 'sandbox set-up', kind: 'sandbox', option: 'Use non-admin sandbox' }] : []),
] as ReadonlyArray<{ label: string; kind: FirstScreen; option: string }>
/** The mark Codex draws on a menu's chosen option (U+203A), as the first-screens helper reads it. */
const MENU_MARK = String.fromCodePoint(0x203a)
const ESC = String.fromCharCode(27)

let target: SshTarget
let helper: BundledHostHelper
let claude = ''
let codex = ''
let machines: RemoteMachines
let machine: RemoteMachineRecord | undefined
let standIn: { listen(): Promise<number>; close(): Promise<void> } | undefined
/** Claude Code's config files as the first account has them (settings and env), kept so a second account's tab gets the same. */
let claudeEnv: Record<string, string> = {}
const claudeConfigText = (trusted: string[]): string => `${JSON.stringify({
  hasCompletedOnboarding: true, lastOnboardingVersion: CLAUDE_VERSION, theme: 'dark', numStartups: 1, autoUpdates: false,
  hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [FAKE_KEY.slice(-20)], rejected: [] },
  projects: Object.fromEntries(trusted.map((p) => [p, { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }])),
}, null, 2)}\n`
let port = 0
/** The run's own folder on the machine, inside the home folder. */
let hostDir = ''
let ssh = 'ssh'
const HOST_DIR_RE = WINDOWS ? /^[A-Za-z]:\\[^"%&^<>|*?\r\n]+\\aicc-paste\.[A-Za-z0-9]+$/ : /^\/[A-Za-z0-9._/-]+\/aicc-paste\.[A-Za-z0-9]+$/
/** A path in the run's folder there, in the machine's spelling. */
const inDir = (...names: string[]): string => [hostDir, ...names].join(WINDOWS ? '\\' : '/')
/** On a Windows machine: ACCOUNT_BASE_URL's port on this computer's loopback, each connection piped to the stand-in's own port. */
let forward: { close(): Promise<void>; connections(): number } | undefined
let dropBundle: (() => void) | undefined
const SSH_CONFIG = path.join(os.homedir(), '.ssh', 'config')
let configAsFound: Buffer | null | undefined
let runner = nodeSshRunner(() => 'ssh')

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

const OWN = 'AICC-E2E-OWN'
/** One plain exec on the machine for the test's own steps (not the app's). */
function sshRun(command: string, input?: Buffer, as: SshTarget = target): { code: number | null; out: string; err: string } {
  const args = execArgv(as, { version: null }, ACTIONS.framed(OWN, command))
  const r = spawnSync(ssh, args, { input: input ?? Buffer.alloc(0), env: sshEnv(process.env), timeout: 120_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
  return { code: r.status, out: ACTIONS.output(OWN, String(r.stdout ?? '')), err: String(r.stderr ?? '') }
}
const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })

async function until(what: string, ok: () => boolean | Promise<boolean>, ms: number, every = 250): Promise<void> {
  const start = Date.now()
  while (!(await ok())) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await sleep(every)
  }
}

/** A file of the run's own, written on the machine, private to the account. */
function put(file: string, text: string, as: SshTarget = target): void {
  const p = ACTIONS.putFile(file, '600', text)
  const r = sshRun(p.command, p.input, as)
  if (!ACTIONS.wroteFile(r.out)) throw new Error(`a file of the run was not written on the machine: ${r.err.slice(0, 300)}`)
}
/** A folder made on the machine. */
function mkdir(dir: string): void {
  const r = sshRun(WINDOWS ? `[void][IO.Directory]::CreateDirectory(${psq(dir)}); [Console]::Out.WriteLine('MKDIR-OK')` : `mkdir -p ${ACTIONS.quoted(dir)} && echo MKDIR-OK`)
  if (!r.out.includes('MKDIR-OK')) throw new Error(`a folder of the run was not made on the machine: ${r.err.slice(0, 300)}`)
}

/** On a Windows machine: ACCOUNT_BASE_URL's port on this computer's loopback, each connection piped to the stand-in's own port. */
function forwardTo(to: number): Promise<{ close(): Promise<void>; connections(): number }> {
  let n = 0
  const open = new Set<net.Socket>()
  const server = net.createServer((a) => {
    n++
    const b = net.connect(to, '127.0.0.1')
    open.add(a)
    open.add(b)
    const end = () => { a.destroy(); b.destroy(); open.delete(a); open.delete(b) }
    a.on('error', end)
    b.on('error', end)
    a.on('close', end)
    b.on('close', end)
    a.pipe(b)
    b.pipe(a)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(Number(new URL(ACCOUNT_BASE_URL).port), '127.0.0.1', () => resolve({
      connections: () => n,
      close: () => new Promise<void>((done) => { for (const s of open) s.destroy(); server.close(() => done()) }),
    }))
  })
}

// ── the pictures: opaque PNGs made here, named by their decoded pixels ──

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
function crc32(b: Buffer): number { let c = 0xffffffff; for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
/** An 8-bit RGBA PNG, every pixel opaque, its colours from `px`. */
function png(width: number, height: number, px: (x: number, y: number) => [number, number, number]): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const [r, g, b] = px(x, y)
      raw.set([r, g, b, 255], y * (width * 4 + 1) + 1 + x * 4)
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
/** Ten pictures that differ in every pixel, so a model request names the one it carried. */
const PICTURES = Array.from({ length: 10 }, (_, n) => png(48 + n * 4, 40 + n * 2, (x, y) => [(x * (n + 3) + y * n) & 0xff, (y * (11 - n) + x) & 0xff, (200 + n * 17 - x * 2) & 0xff]))
const [PIC_A, PIC_B, PIC_C, PIC_D, PIC_E, PIC_F, PIC_G, PIC_H, PIC_I, PIC_J] = PICTURES
/** What the route takes from this computer's clipboard: the few calls of a NativeImage it makes. */
const asPicture = (bytes: Buffer): RoutePicture => ({ isEmpty: () => false, toPNG: () => bytes, toJPEG: () => Buffer.alloc(0) }) as unknown as RoutePicture
const rgba = (b: Buffer): string => { const h = pngPixelHashes(b); if (!h.rgbaSha256) throw new Error(`the test's own picture does not read: ${h.unread}`); return h.rgbaSha256 }

/** The model requests on `api` since `from` that carried any picture. */
const requests = (from: number, api: string): StandInEvent[] => events.slice(from).filter((e) => e.ev === 'request' && e.path === api && (e.images ?? []).length > 0)
/** The picture a request carried last: the newest of the conversation (the assistants send the earlier ones again). */
const lastImage = (e: StandInEvent): string | undefined => (e.images ?? []).at(-1)?.rgbaSha256
const pixels = (e: StandInEvent): string[] => (e.images ?? []).map((i) => i.rgbaSha256 ?? '?')

// ── the tabs ──

/** The app's route for one tab's pictures, as helperPasteRoute makes it. */
type RemotePasteRoute = ReturnType<typeof helperPasteRoute>

/** One tab on the machine, as the app holds it. */
interface Tab {
  readonly name: string
  readonly id: string
  readonly assistant: 'claude' | 'codex'
  /** The model API its requests come to. */
  readonly api: '/v1/messages' | '/v1/responses'
  readonly pty: RemoteHelperPty
  exited: boolean
  out: string
  /** What the route's door typed into the tab, the paste key included. */
  readonly typed: string[]
  /** What this computer's clipboard holds, for a press. */
  clipboard: Buffer
  /** The claim: what the assistant showed after the key of the paste in flight. */
  shown: { keyWritten: boolean; placeholder: boolean }
  readonly route: RemotePasteRoute
  ready(): Promise<boolean>
  screen(): Promise<string>
  /** What the tab's reader saw when it was not ready (the Codex tab's: its screen's kind, its window title, and the titles its stream set). */
  reading?(): Promise<unknown>
  /** Each wait of the tab for its prompt (the Codex tab's), kept on every run: how long it took, and whether a spinner window title was set aside as stale during it. */
  waits?: Array<{ what: string; secs: number; setAside: boolean }>
  /** Whether a spinner title was set aside since the last call (the flag is cleared). */
  titleSetAside?(): boolean
  close(): void
}
const tabs: Tab[] = []

/** A window title with every character past ASCII, and every control, as its code point, so a reading shows a spinner glyph. */
const visibleTitle = (title: string | null | undefined): string => [...(title ?? '')].slice(0, 60).map((c) => { const n = c.codePointAt(0) as number; return n < 0x20 || n > 0x7e ? `<U+${n.toString(16).toUpperCase()}>` : c }).join('')

/** The window titles a stream set (OSC 0 or 2), the last `keep` of them with where each stood in the stream. */
function streamTitles(out: string, keep = 30): { total: number; last: Array<{ at: number; title: string }> } {
  const found: Array<{ at: number; title: string }> = []
  for (const m of out.matchAll(/\x1b\](?:0|2);([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) found.push({ at: m.index ?? 0, title: visibleTitle(m[1]) })
  return { total: found.length, last: found.slice(-keep) }
}

/** The tab as the remote helper's remoteTabPaste gives it to the route, built from the tab's own RemoteHelperPty. */
const pasteOf = (pty: RemoteHelperPty): HelperTabPaste => ({
  standIn: pty.pasteStandIn,
  key: pty.imagePasteKey,
  put: (bytes, kind) => pty.putPicture(bytes, kind),
  ...(pty.pasteByPngOnly ? { pngOnly: true } : {}),
  ...(pty.pasteNotAvailable !== undefined ? { notAvailable: pty.pasteNotAvailable } : {}),
})

/** The machine's record with the assistant's path, as the app has it after the Check. */
const recordOf = (extra: Partial<RemoteMachineRecord>): RemoteMachineRecord => ({ ...machine!, ...extra, check: { at: Date.now(), ok: true } })

/** A Claude Code tab on the machine, launched as the app launches it, its holder's screen read. */
async function startClaude(name: string): Promise<Tab> {
  const id = `paste-claude-${name}`
  const m = recordOf({ claudePath: claude })
  const plan = remoteLaunchOf(claudeRemoteLaunch, m, { ssh: { host: target.host, port: target.port, username: target.user, remotePath: inDir('project') } }, null, () => true, remoteSessionId(id), 120, 40, false, false, { configDir: inDir('config') })
  // The launch states how this assistant reads a picture; the machine's system is never asked.
  expect(plan.first.pictures).toBe('programs')
  note(`${id}-reads`, plan.reads)
  const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, log: (l) => { logs.push(l) } })
  const tab: Tab = {
    name, id, assistant: 'claude', api: '/v1/messages', pty, exited: false, out: '', typed: [], clipboard: PIC_A,
    shown: { keyWritten: false, placeholder: false },
    ready: async () => { try { const lines = (await pty.screenRead!()).lines; return readClaudeScreen(lines).screen === 'ready' && claudePromptImages(lines) === 0 } catch { return false } },
    screen: async () => { try { return (await pty.screenRead!()).lines.map((l) => l.text).join('\n') } catch (err) { return `(no screen read: ${(err as Error).message})` } },
    close: () => { /* ends with the tab */ },
    route: undefined as unknown as RemotePasteRoute,
  }
  pty.onData((d) => { tab.out += d })
  pty.onExit((e) => { tab.exited = true; note(`${id}-exit`, e) })
  const typing: RunScreenTyping = {
    leave: '',
    wholeWrites: true,
    live: () => !tab.exited,
    write: (data) => { tab.typed.push(data); pty.write(data) },
    settled: (_data, delayMs) => sleep(delayMs),
    // The claim's reading: each look at the holder's screen after the key counts the placeholders in the prompt.
    heldScreen: async () => {
      const read = pty.screenRead
      if (!read) throw new Error('the tab reads no screen now')
      const rows = await read()
      if (tab.shown.keyWritten && (claudePromptImages(rows.lines) ?? 0) >= 1) tab.shown.placeholder = true
      return rows
    },
  }
  const route = helperPasteRoute({
    tab: () => (tab.exited ? null : pasteOf(pty)),
    readPicture: async () => asPicture(tab.clipboard),
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    // The key goes through the press the picture's own connection bound (the app's door does the same).
    door: (sessionId, key, sentence, press) => CLAUDE_RUN_SCREEN.clipboard!(sessionId, key, sentence, WAITS, press ? { ...typing, pressKey: async (k) => { const o = await press.press(k); if (o === 'sent') { tab.typed.push(k); tab.shown.keyWritten = true } return o } } : typing),
    log: (l) => { logs.push(l) },
  })
  ;(tab as { route: RemotePasteRoute }).route = route
  tabs.push(tab)
  try {
    await until(`${id} to read its holder's screen`, () => !!pty.screenRead, 60_000)
    await until(`Claude Code's prompt in ${id}`, async () => { try { return readClaudeScreen((await pty.screenRead!()).lines).screen === 'ready' } catch { return false } }, 180_000)
  } catch (err) {
    note(`${id}-start-screen`, await tab.screen())
    note(`${id}-start-output-tail`, tab.out.slice(-4000))
    throw err
  }
  note(`${id}-key`, pty.imagePasteKey)
  return tab
}

/** A Codex tab on the machine, launched as the app launches it, its composer read on the holder's screen. */
async function startCodex(): Promise<Tab> {
  const id = 'paste-codex-tab'
  const m = recordOf({ codex: { path: codex, version: CODEX_VERSION } })
  const plan = remoteLaunchOf(codexRemoteLaunch, m, { provider: 'codex', codexOptions: { model: CODEX_MODEL, permissionsPreset: 'standard' }, ssh: { host: target.host, port: target.port, username: target.user, remotePath: inDir('project') } }, null, () => true, remoteSessionId(id), 120, 40, false, false, { configDir: inDir('codex') })
  expect(plan.first.pictures).toBe('clipboard')
  expect(plan.first.imagePasteKey).toEqual({ bytes: KEY, chord: WINDOWS ? 'alt+v' : 'ctrl+v', from: 'default' })
  const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, log: (l) => { logs.push(l) } })
  const models = () => codexFooterModels([CODEX_MODEL], { unlisted: false })
  const polls: Array<{ secs: number; kind: string; title: string }> = []
  const began = Date.now()
  // The run's own clock (openCodexScreen's) is the one the door reads, and every look below goes through it (readCodexScreenOnce).
  // This second one is fed the same output and never read (a read of ours must not reach it), only asked for the standing title and how long since one was set, for the claim's reading and the notes.
  const titleSetAt = createCodexTitleWatch()
  let setAside = false
  /** The title the holder's screen carried at the last look through the run, as it carried it. */
  let rawTitle: string | null = null
  const waits: Array<{ what: string; secs: number; setAside: boolean }> = []
  const tab: Tab = {
    name: 'codex', id, assistant: 'codex', api: '/v1/responses', pty, exited: false, out: '', typed: [], clipboard: PIC_A,
    shown: { keyWritten: false, placeholder: false },
    ready: async () => {
      try {
        // The run's own reading, as the door takes it: its holder read (remote.read below) and its clock, so this passes only where the door would (a spinner frame left standing after the turn is no busy sign once nothing has set a title for 15 s, or for 2 s where it is one frame after a title at rest).
        const shot = await readCodexScreenOnce(id)
        if (!shot) return false
        const kind = readCodexScreen(shot.lines, models(), { title: shot.title }).screen
        // Each change of what the reader says, with the title it was given: when the tab sits at its prompt and still is not ready, this is the whole story.
        const title = visibleTitle(shot.title)
        const last = polls[polls.length - 1]
        if (!last || last.kind !== kind || last.title !== title) { polls.push({ secs: Math.round((Date.now() - began) / 1000), kind, title }); if (polls.length > 60) polls.shift() }
        return kind === 'ready' && codexImagePlaceholderShown(shot.lines, models(), shot.title) === null
      } catch { return false }
    },
    reading: async () => {
      const shot = await readCodexScreenOnce(id)
      return { kind: shot ? readCodexScreen(shot.lines, models(), { title: shot.title }).screen : '(the run gave no reading)', title: visibleTitle(rawTitle), standing: visibleTitle(shot?.title), sinceTitleSetMs: titleSetAt.sinceSetMs(), alone: titleSetAt.alone(), polls, stream: streamTitles(tab.out) }
    },
    waits,
    titleSetAside: () => { const was = setAside; setAside = false; return was },
    screen: async () => { try { return (await pty.screenRead!()).lines.map((l) => l.text).join('\n') } catch (err) { return `(no screen read: ${(err as Error).message})` } },
    close: () => closeCodexScreen(id),
    route: undefined as unknown as RemotePasteRoute,
  }
  // Each chunk goes to the clock and to the run's screen, as the app's output path feeds the run (session-output.ts), so both know when a title was last set.
  pty.onData((d) => { tab.out += d; titleSetAt.feed(d); feedCodexScreen(id, d) })
  pty.onExit((e) => { tab.exited = true; note(`${id}-exit`, e) })
  // Codex's run screen, opened as the remote helper opens it: the holder's screen, the tab's model. The claim's
  // reading: each look after the key sees whether Codex's composer holds its image placeholder.
  openCodexScreen(id, {
    cols: 120,
    rows: 40,
    write: (data) => { tab.typed.push(data); pty.write(data) },
    current: () => !tab.exited,
    clamp: (data) => data,
    remote: {
      read: async () => {
        const read = pty.screenRead
        if (!read) throw new Error('the tab reads no screen now')
        const rows = await read()
        // Every look of the run passes here: the title as the run's clock counts it (a spinner left standing counts for none), noted when it was set aside.
        rawTitle = rows.title ?? null
        const given = titleSetAt.standing(rows.title)
        if (codexTitleBusy(rows.title) && given === null) setAside = true
        if (tab.shown.keyWritten && codexImagePlaceholderShown(rows.lines as never, models(), given) !== null) tab.shown.placeholder = true
        return rows
      },
      models,
    },
  })
  ;(tab as { route: RemotePasteRoute }).route = helperPasteRoute({
    tab: () => (tab.exited ? null : pasteOf(pty)),
    readPicture: async () => asPicture(tab.clipboard),
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    door: (sessionId, key, sentence, press) => submitCodexClipboard(sessionId, key, sentence, { readyWaitMs: WAITS.readyWaitMs, placeholderWaitMs: WAITS.placeholderWaitMs, ...(press ? { pressKey: async (k: string) => { const o = await press.press(k); if (o === 'sent') { tab.typed.push(k); tab.shown.keyWritten = true } return o } } : {}) }),
    log: (l) => { logs.push(l) },
  })
  tabs.push(tab)
  // The run's CODEX_HOME is a new account to Codex, so this is that account's first session there, and Codex shows what it
  // shows a user then (CODEX_FIRST_SCREENS). The app types nothing into any (each reads as blocked). The check answers each once,
  // as the user does, then waits for Codex's composer.
  const firstScreens: Array<{ kind: string; screen: string; read: string; keys: string[] }> = []
  const startedAt = Date.now()
  try {
    await until('the Codex tab to read its holder\'s screen', () => !!pty.screenRead, 60_000)
    await until('Codex\'s ready composer on the holder\'s screen', async () => {
      // The run's own reading, as the door takes it.
      const shot = await readCodexScreenOnce(id)
      if (!shot) return false
      const seen = readCodexScreen(shot.lines, models(), { title: shot.title }).screen
      if (seen === 'ready') return true
      const text = shot.lines.map((l) => l.text)
      const answered = (label: string) => firstScreens.some((f) => f.kind === label && f.keys.includes('\r'))
      const live = liveFirstScreen(text)
      const first = live ? CODEX_FIRST_SCREENS.find((s) => s.kind === live.kind) : undefined
      if (!live || !first) return false
      // An answered one that is still the lowest on screen is waiting for its redraw.
      if (answered(first.label)) return false
      const marked = /(\d+)\./.exec(selectedRow(live.menu))?.[1]
      const wantedRe = new RegExp(`^\\s*(?:${MENU_MARK}\\s*)?(\\d+)\\.\\s*${first.option}\\b`)
      const wanted = live.menu.map((t) => wantedRe.exec(t)?.[1]).find((n) => n !== undefined)
      if (marked === undefined || wanted === undefined) return false
      let met = firstScreens.find((f) => f.kind === first.label)
      if (!met) { met = { kind: first.label, screen: '', read: seen, keys: [] }; firstScreens.push(met) }
      met.screen = text.join('\n')
      met.read = seen
      if (met.keys.length >= 6) throw new Error(`Codex's ${first.label} did not take its answer (keys ${JSON.stringify(met.keys)})`)
      const key = marked === wanted ? '\r' : Number(marked) < Number(wanted) ? `${ESC}[B` : `${ESC}[A`
      met.keys.push(key)
      pty.write(key)
      await sleep(600)
      return false
    }, 180_000)
  } catch (err) {
    note(`${id}-first-screens`, firstScreens)
    note(`${id}-start-screen`, await tab.screen())
    note(`${id}-start-output-tail`, tab.out.slice(-4000))
    throw err
  } finally {
    // The start-up wait too is noted on every run: how long it took, and whether a stale spinner title was set aside.
    waits.push({ what: 'start-up', secs: Math.round((Date.now() - startedAt) / 100) / 10, setAside })
    setAside = false
    note(`${id}-waits`, waits)
  }
  note(`${id}-first-screens`, firstScreens)
  // The account's first session showed the review of the app's hooks, read as blocked, so the app typed nothing into it; each
  // first screen met read as blocked and was answered by one Enter on the user's option.
  const hooks = firstScreens.find((f) => f.kind === 'hooks review')
  expect(hooks, 'Codex did not ask to review the app\'s hooks on a new account').toBeDefined()
  expect(hooks!.read).toBe('blocked')
  expect(hooks!.screen).toContain(`${CODEX_HOOK_EVENTS.length} hooks are new or changed`)
  for (const f of firstScreens) {
    // Windows's sandbox set-up is its own screen kind to Codex's reader.
    if (f.kind === 'sandbox set-up') expect(['blocked', 'sandbox-setup'], f.kind).toContain(f.read)
    else expect(f.read, f.kind).toBe('blocked')
    expect(f.keys.filter((k) => k === '\r'), f.kind).toHaveLength(1)
    expect(f.keys.at(-1), f.kind).toBe('\r')
  }
  note(`${id}-key`, pty.imagePasteKey)
  return tab
}

/** What one paste did, for the readings and the claims. */
interface Paste { result: unknown; ms: number; typed: string[]; placeholder: boolean; keyWritten: boolean; setAside: boolean }

/** The tab at its prompt again, with no picture in it. */
async function atPrompt(tab: Tab): Promise<void> {
  const began = Date.now()
  tab.titleSetAside?.()
  try {
    await until(`${tab.id} at its prompt, no picture in it`, tab.ready, 180_000)
  } catch (err) {
    note(`${tab.id}-wait-screen`, await tab.screen())
    if (tab.reading) { try { note(`${tab.id}-wait-reading`, await tab.reading()) } catch (e) { note(`${tab.id}-wait-reading`, `(not read: ${(e as Error).message})`) } }
    throw err
  } finally {
    // On every run, not only a red one: how long the wait took and whether a stale spinner title was set aside during it (the Codex tab's).
    if (tab.waits && tab.titleSetAside) {
      tab.waits.push({ what: `at its prompt, no picture in it (${tab.waits.length})`, secs: Math.round((Date.now() - began) / 100) / 10, setAside: tab.titleSetAside() })
      note(`${tab.id}-waits`, tab.waits)
    }
  }
}

/** One paste through the app's route into `tab`: Alt+V from outside the terminal (`press`) or Snap with `sentence`. */
async function fire(tab: Tab, how: 'press' | 'snap', picture: Buffer, sentence: string): Promise<Paste> {
  tab.typed.length = 0
  tab.shown = { keyWritten: false, placeholder: false }
  tab.clipboard = picture
  tab.titleSetAside?.()
  const t0 = Date.now()
  const result = await tab.route.paste(tab.id, how === 'press' ? { press: { sessionId: tab.id, chord: 'image', focused: false } } : { snap: { picture: asPicture(picture) as never, sentence } })
  return { result, ms: Date.now() - t0, typed: [...tab.typed], placeholder: tab.shown.placeholder, keyWritten: tab.shown.keyWritten, setAside: tab.titleSetAside?.() ?? false }
}

/** What the assistant itself showed, and what the model got: the paste was sent, the key went once, the placeholder
 *  showed in the tab's prompt after it, the sentence and Enter followed, and the model's request carried the tab's
 *  picture last. `others`: pictures of another tab, which this tab's request must not carry. */
async function expectTook(tab: Tab, label: string, p: Paste, picture: Buffer, sentence: string, from: number, others: Buffer[] = [], run?: string): Promise<void> {
  note(`${tab.id}-${label}`, { result: p.result, ms: p.ms, typed: p.typed, placeholder: p.placeholder, setAside: p.setAside })
  if ((p.result as { outcome?: string }).outcome !== 'sent') {
    note(`${tab.id}-${label}-screen`, await tab.screen())
    // With the window title and how long it has stood, which the screen's text does not carry.
    if (tab.reading) { try { note(`${tab.id}-${label}-reading`, await tab.reading()) } catch (e) { note(`${tab.id}-${label}-reading`, `(not read: ${(e as Error).message})`) } }
  }
  expect(p.result, `${tab.id} ${label}`).toEqual({ outcome: 'sent' })
  // #880: a Codex tab's text goes by the turn rule: "/", then a Backspace and the text as one paste, then Delete and Enter.
  const keys = tab.assistant === 'codex'
    ? [KEY, '/', `${TAKE_BACK_JOIN_KEY}${PASTE_START} ${sentence}${PASTE_END}`, TURN_ENTER]
    : [KEY, ` ${sentence}`, '\r']
  expect(p.typed, `${tab.id} ${label}: the key once, then the sentence and Enter`).toEqual(keys)
  expect(p.keyWritten, `${tab.id} ${label}: the key was written`).toBe(true)
  expect(p.placeholder, `${tab.id} ${label}: the assistant showed its placeholder in the prompt after the key`).toBe(true)
  const ref = rgba(picture)
  try {
    await until(`the model to get ${tab.id}'s ${label} picture`, () => requests(from, tab.api).some((e) => lastImage(e) === ref && (run === undefined || e.run === run)), 120_000)
  } catch (err) {
    note(`${tab.id}-${label}-screen`, await tab.screen())
    note(`${tab.id}-${label}-requests`, events.slice(from).filter((e) => e.ev === 'request').map((e) => ({ path: e.path, run: e.run, kind: e.kind, images: pixels(e) })))
    throw err
  }
  const got = requests(from, tab.api).filter((e) => lastImage(e) === ref && (run === undefined || e.run === run))
  note(`${tab.id}-${label}-model`, got.map((e) => ({ path: e.path, run: e.run, images: pixels(e) })))
  for (const other of others) for (const e of got) expect(pixels(e), `${tab.id} ${label}: the request carried another tab's picture`).not.toContain(rgba(other))
}

// ── the run ──

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; never?: unknown; ssh?: unknown; accounts?: Array<{ role?: unknown; user?: unknown; key?: unknown }> }
  // A Windows leg's hosts file names its accounts (tests/live/windows-host-setup.ps1): the standard one is the machine's, its key named for the app's ssh.
  const std = WINDOWS ? (hosts.accounts ?? []).find((x) => x.role === 'standard') : undefined
  if (WINDOWS && (!std || typeof std.user !== 'string' || typeof std.key !== 'string')) throw new Error('the Windows hosts file names no standard account')
  target = { host: String(hosts.host), user: std ? String(std.user) : String(hosts.user), port: Number(hosts.port ?? 22) }
  if (std) {
    if (typeof hosts.ssh === 'string' && hosts.ssh) ssh = hosts.ssh
    runner = nodeSshRunner(() => ssh, () => process.env)
    const key = String(std.key).split('\\').join('/')
    if (/["\r\n]/.test(key)) throw new Error('the key file\'s path cannot go in an ssh config')
    configAsFound = fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null
    fs.mkdirSync(path.dirname(SSH_CONFIG), { recursive: true })
    fs.writeFileSync(SSH_CONFIG, `# tests/live/remote-paste.live.ts: the standard account's key, for the app's own ssh\nHost ${target.host}\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n`)
  }
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  if (target.host !== '127.0.0.1' && target.host !== 'localhost') throw new Error('this check runs against this computer\'s own sshd only: the model stand-in listens on its loopback')
  claude = need('REMOTE_PASTE_CLAUDE')
  codex = need('REMOTE_PASTE_CODEX')
  const abs = (WINDOWS ? path.win32 : path.posix).isAbsolute
  if (!abs(claude)) throw new Error('REMOTE_PASTE_CLAUDE is the absolute path of Claude Code on the machine')
  if (!abs(codex)) throw new Error('REMOTE_PASTE_CODEX is the absolute path of Codex on the machine')
  // The leg's row (plan section 5.8): RemoteMachines matches a bundled helper by its row's id. On a Windows leg the row's bundle is made here from the job's helper build.
  if (WINDOWS) {
    const bundle = await makeWindowsBundle(LEG.row.id, LEG.row, need('REMOTE_HELPER_BIN'))
    dropBundle = bundle.drop
    helper = bundle.helper
  } else {
    const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
    if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
    helper = bundled.helper
  }
  note('target', `${target.user}@${target.host}:${target.port}`)
  note('app-system', process.platform)
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => tabs.filter((t) => !t.exited).length, log: (l) => { logs.push(l) } })
  standIn = createModelStandIn({ onEvent: (e) => { events.push(e) } })
  port = await standIn.listen()
  if (WINDOWS) forward = await forwardTo(port)
  const up = sshRun(ACTIONS.makeRunFolder('aicc-paste'))
  const made = ACTIONS.readRunFolder(up.out)
  if (!made || !HOST_DIR_RE.test(made.dir)) throw new Error(`the run's folder was not made on the machine (exit ${up.code}): ${up.err.slice(0, 300)}`)
  hostDir = made.dir
  mkdir(inDir('codex'))
  // Claude Code's config folder for the tabs: onboarding done, the made-up key approved, the project trusted (every spelling of it).
  const spellings = [...new Set([inDir('project'), made.real].flatMap((p) => WINDOWS ? [p, p.split('\\').join('/')].flatMap((q) => [q, q.charAt(0).toLowerCase() + q.slice(1), q.charAt(0).toUpperCase() + q.slice(1)]) : [p]))]
  put(inDir('config', '.claude.json'), claudeConfigText(spellings))
  // On a Windows leg the stand-in's address is the account's own variable (plan C11, forwarded here), so the settings do not name it.
  const env: Record<string, string> = { ...(WINDOWS ? {} : { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` }), ANTHROPIC_API_KEY: FAKE_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  claudeEnv = env
  // The model stand-in named in the folder's settings (Claude Code's own `env`), and on a POSIX machine in the env file the rc step reads.
  put(inDir('config', 'settings.json'), `${JSON.stringify({ env }, null, 2)}\n`)
  if (!WINDOWS) {
    const home = sshRun(ACTIONS.homeFolder).out.trim()
    if (!path.posix.isAbsolute(home)) throw new Error('the machine\'s home folder did not read')
    put(`${home}/${ENV_FILE}`, `${Object.entries(env).map(([k, v]) => `export ${k}=${ACTIONS.quoted(v)}`).join('\n')}\n`)
  }
  const version = sshRun(ACTIONS.programVersion(claude))
  note('claude-version', version.out.trim())
  if (!version.out.includes(CLAUDE_VERSION)) throw new Error(`REMOTE_PASTE_CLAUDE is not Claude Code ${CLAUDE_VERSION}: ${version.out.slice(0, 200)} ${version.err.slice(0, 200)}`)
  // The Codex tab's own CODEX_HOME: the model stand-in as its provider, no retries, the project trusted (every spelling of it), signed in with a made-up key.
  put(inDir('codex', 'config.toml'), [
    '# remote paste check: TEST HARNESS ONLY, a throwaway Codex home. The model is the loopback stand-in; no network.',
    'model_provider = "aiccpaste"',
    'check_for_update_on_startup = false',
    '',
    '[model_providers.aiccpaste]',
    'name = "remote paste check model stand-in (loopback test harness)"',
    `base_url = "http://127.0.0.1:${port}/v1"`,
    'wire_api = "responses"',
    'request_max_retries = 0',
    'stream_max_retries = 0',
    '',
    ...spellings.flatMap((p) => [`[projects.'${p}']`, 'trust_level = "trusted"', '']),
  ].join('\n'))
  // Codex's npm launcher runs under `node`, which a machine's login shell finds through its rc file and an exec on a Mac does not
  // (the exec's PATH is the system's): where there is a shell to ask (not on Windows), the version is read as the tab starts it, by the account's own interactive login shell.
  const codexVersion = sshRun(WINDOWS ? ACTIONS.programVersion(codex) : `"\${SHELL:-/bin/sh}" -ilc ${ACTIONS.quoted(`${ACTIONS.quoted(codex)} --version`)} </dev/null 2>&1`)
  note('codex-version', codexVersion.out.trim())
  if (!codexVersion.out.includes(CODEX_VERSION)) throw new Error(`REMOTE_PASTE_CODEX is not Codex ${CODEX_VERSION}: ${codexVersion.out.slice(0, 200)} ${codexVersion.err.slice(0, 200)}`)
  if (WINDOWS) {
    const tools = windowsTools()
    const c = windowsCommand([`$env:CODEX_HOME = ${psq(inDir('codex'))}`, ...tools.runWith(codex, ['login', '--with-api-key'], `${CODEX_FAKE_KEY}\n`, 60_000)])
    const r = spawnSync(ssh, execArgv(target, { version: null }, c.command), { input: Buffer.alloc(0), env: sshEnv(process.env), timeout: 120_000, windowsHide: true })
    const said = tools.readRunWith(Buffer.from(r.stdout ?? ''))
    note('codex-login', { code: said.code })
    if (said.code !== 0) throw new Error(`the made-up key's Codex sign-in failed on the machine (code ${said.code})`)
  } else {
    // As the version above: by the account's own interactive login shell, where Codex's launcher finds `node`.
    const inner = `CODEX_HOME=${ACTIONS.quoted(inDir('codex'))} ${ACTIONS.quoted(codex)} login --with-api-key >/dev/null 2>&1; echo "login=$?"`
    const login = sshRun(`"\${SHELL:-/bin/sh}" -ilc ${ACTIONS.quoted(inner)} 2>/dev/null`, Buffer.from(`${CODEX_FAKE_KEY}\n`))
    if (!login.out.split('\n').some((l) => l.trim() === 'login=0')) throw new Error(`the made-up key's Codex sign-in failed on the machine: ${login.out.slice(0, 200)}`)
  }
}, 240_000)

afterAll(async () => {
  for (const t of tabs) {
    t.close()
    if (!t.exited) {
      try { t.pty.kill(); await Promise.race([t.pty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
    }
  }
  for (const t of tabs) note(`${t.id}-last-screen`, await t.screen())
  if (machine) {
    try { await machines.remove(machine.did) } catch { /* the readings say what is left */ }
  }
  if (target && HOST_DIR_RE.test(hostDir)) sshRun(ACTIONS.removeRunFolder(hostDir))
  if (target && !WINDOWS) sshRun(ACTIONS.removeFromHome(ENV_FILE))
  dropBundle?.()
  if (forward) note('account-address-connections', forward.connections())
  await forward?.close()
  await standIn?.close()
  if (configAsFound !== undefined) {
    if (configAsFound) fs.writeFileSync(SSH_CONFIG, configAsFound)
    else fs.rmSync(SSH_CONFIG, { force: true })
  }
  note('logs', logs.slice(-300))
  note('typed', Object.fromEntries(tabs.map((t) => [t.id, t.typed])))
  note('model-requests', events.filter((e) => e.ev === 'request').map(({ t, path: p, kind, run, images }) => ({ t, path: p, kind, run, images: (images ?? []).map((i) => i.rgbaSha256) })))
})

describe('a picture into a Claude Code tab, a Codex tab and two tabs at once, through the session helper, by the assistants\' own clipboard paste', () => {
  let one: Tab
  let two: Tab
  let codexTab: Tab

  it('1. Add: the machine is checked and its helper installed', async () => {
    const prepared = await machines.prepare([{ id: 'paste', label: 'paste host', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user, ...(WINDOWS ? { remoteOs: 'windows' } : {}) } }], 'paste')
    expect(prepared.ok, JSON.stringify(prepared)).toBe(true)
    if (!prepared.ok) return
    const added = await machines.add(prepared.token)
    expect(added.ok, added.message).toBe(true)
    ;[machine] = machines.list()
    expect(machine.os).toBe(LEG.os)
    note('record', { os: machine.os, arch: machine.arch, shell: machine.shell, shellIsSh: machine.shellIsSh })
  }, 240_000)

  it('2. a Claude Code 2.1.332 tab there: its launch states how it reads a picture, its prompt is read on the holder\'s screen, and the machine\'s holder takes pictures', async () => {
    expect(machine).toBeDefined()
    one = await startClaude('one')
    expect(one.pty.pasteStandIn, logs.filter((l) => /picture|paste/i.test(l)).join('\n')).toBe(true)
    expect(one.pty.pasteNotAvailable).toBeUndefined()
    expect(one.pty.imagePasteKey).toEqual({ bytes: KEY, chord: WINDOWS ? 'alt+v' : 'ctrl+v', from: 'default' })
  }, 300_000)

  it('3. Alt+V from outside the terminal: the placeholder showed in the tab\'s prompt after the key, the sentence and Enter followed, and the model got the picture pixel for pixel', async () => {
    await atPrompt(one)
    const from = events.length
    const p = await fire(one, 'press', PIC_A, PASTE_SENTENCE)
    await expectTook(one, 'press', p, PIC_A, PASTE_SENTENCE, from)
  }, 300_000)

  it('4. Snap: picture B the same way, with Snap\'s sentence', async () => {
    await atPrompt(one)
    const from = events.length
    const p = await fire(one, 'snap', PIC_B, SNAP_RECTANGLE_SENTENCE)
    await expectTook(one, 'snap', p, PIC_B, SNAP_RECTANGLE_SENTENCE, from)
  }, 300_000)

  it('5. a link cut between two pastes: the next paste on the new link shows its placeholder, the key goes once, and the model gets that picture', async () => {
    await atPrompt(one)
    const link = one.pty.linkPid
    expect(link).toBeGreaterThan(0)
    process.kill(link!)
    await until('a new link', () => one.pty.linkPid !== undefined && one.pty.linkPid !== link, 90_000)
    await until('the holder\'s screen on the new link', async () => { try { await one.pty.screenRead!(); return true } catch { return false } }, 90_000)
    await atPrompt(one)
    const from = events.length
    const p = await fire(one, 'press', PIC_C, PASTE_SENTENCE)
    await expectTook(one, 'after-the-cut', p, PIC_C, PASTE_SENTENCE, from)
    // What this shows: a paste on the new link works, and the picture reached the model once in each request. No key is waiting
    // when the link is cut (the paste before it was finished and the tab was back at its prompt), so that a key is not carried
    // across a cut is not shown here: tests/unit/main/session-helper-picture-key.test.ts proves it.
    const sent = requests(from, one.api).filter((e) => lastImage(e) === rgba(PIC_C))
    expect(sent.every((e) => pixels(e).filter((x) => x === rgba(PIC_C)).length === 1), 'picture C reached the model once in each request').toBe(true)
  }, 300_000)

  it('6. a second Claude Code tab on the same account, and both tabs paste at once: each shows its own placeholder, and each model request carries its own picture and not the other\'s', async () => {
    two = await startClaude('two')
    await Promise.all([atPrompt(one), atPrompt(two)])
    // Each tab's sentence names its run, so a model request is the tab's by what the tab typed.
    const sentenceOne = `p11 probe paste-one-1 ${SNAP_RECTANGLE_SENTENCE}`
    const sentenceTwo = `p11 probe paste-two-1 ${SNAP_RECTANGLE_SENTENCE}`
    const from = events.length
    const [a, b] = await Promise.all([fire(one, 'snap', PIC_D, sentenceOne), fire(two, 'snap', PIC_E, sentenceTwo)])
    await expectTook(one, 'together', a, PIC_D, sentenceOne, from, [PIC_E], 'paste-one-1')
    await expectTook(two, 'together', b, PIC_E, sentenceTwo, from, [PIC_D], 'paste-two-1')
    // The other way round on the next pair, so neither tab is only ever first. Both tabs say the same sentence now, so a
    // request is the tab's by the run its conversation named in the pair before (the stand-in reads the newest run named).
    await Promise.all([atPrompt(one), atPrompt(two)])
    const next = events.length
    const [c, d] = await Promise.all([fire(two, 'press', PIC_F, PASTE_SENTENCE), fire(one, 'press', PIC_G, PASTE_SENTENCE)])
    await expectTook(two, 'together-again', c, PIC_F, PASTE_SENTENCE, next, [PIC_G], 'paste-two-1')
    await expectTook(one, 'together-again', d, PIC_G, PASTE_SENTENCE, next, [PIC_F], 'paste-one-1')
  }, 600_000)

  it('7. a Codex 0.157.1 tab there: Alt+V, then Snap, each shown in its composer and carried to the model, pixel for pixel on /v1/responses', async () => {
    // The Claude Code tabs are done with.
    for (const t of [one, two]) { if (t && !t.exited) { t.pty.kill(); await Promise.race([t.pty.ended, sleep(15_000)]) } }
    codexTab = await startCodex()
    expect(codexTab.pty.pasteStandIn, logs.filter((l) => /picture|paste/i.test(l)).join('\n')).toBe(true)
    expect(codexTab.pty.pasteNotAvailable).toBeUndefined()
    await atPrompt(codexTab)
    const from = events.length
    const p = await fire(codexTab, 'press', PIC_H, PASTE_SENTENCE)
    await expectTook(codexTab, 'press', p, PIC_H, PASTE_SENTENCE, from)
    await atPrompt(codexTab)
    const next = events.length
    const s = await fire(codexTab, 'snap', PIC_I, SNAP_RECTANGLE_SENTENCE)
    await expectTook(codexTab, 'snap', s, PIC_I, SNAP_RECTANGLE_SENTENCE, next)
  }, 600_000)

  it('8. a Claude Code tab and the Codex tab paste at once: each shows its own placeholder, and each model API carries its own picture', async () => {
    // A third Claude Code tab: the first two ended, and the Codex tab stays.
    const three = await startClaude('three')
    await Promise.all([atPrompt(three), atPrompt(codexTab)])
    const from = events.length
    const [a, b] = await Promise.all([fire(three, 'press', PIC_J, PASTE_SENTENCE), fire(codexTab, 'press', PIC_A, PASTE_SENTENCE)])
    await expectTook(three, 'with-codex', a, PIC_J, PASTE_SENTENCE, from, [PIC_A])
    await expectTook(codexTab, 'with-claude', b, PIC_A, PASTE_SENTENCE, from, [PIC_J])
  }, 600_000)

  if (NO_DESKTOP) {
    it(`9. a Mac account nobody signs in to at the desktop: "Nobody signed in there" and nothing typed`, async () => {
      const second: SshTarget = { host: target.host, user: NO_DESKTOP, port: target.port }
      // The account's own run folder and Claude Code's config there (the same made-up key and stand-in): the tab is a Claude Code tab, so its launch asks the holder for pictures, which a plain terminal's does not.
      const made2 = ACTIONS.readRunFolder(sshRun(ACTIONS.makeRunFolder('aicc-paste'), undefined, second).out)
      if (!made2 || !HOST_DIR_RE.test(made2.dir)) throw new Error('the second account\'s run folder was not made')
      const dir2 = (...names: string[]): string => [made2.dir, ...names].join('/')
      try {
        const made = sshRun(`mkdir -p ${ACTIONS.quoted(dir2('config'))} ${ACTIONS.quoted(dir2('project'))} && echo MKDIR-OK`, undefined, second)
        if (!made.out.includes('MKDIR-OK')) throw new Error(`the second account's folders were not made: ${made.err.slice(0, 200)}`)
        put(dir2('config', '.claude.json'), claudeConfigText([dir2('project'), made2.real]), second)
        put(dir2('config', 'settings.json'), `${JSON.stringify({ env: claudeEnv }, null, 2)}\n`, second)
        const home2 = sshRun(ACTIONS.homeFolder, undefined, second).out.trim()
        if (!path.posix.isAbsolute(home2)) throw new Error('the second account\'s home folder did not read')
        put(`${home2}/${ENV_FILE}`, `${Object.entries(claudeEnv).map(([k, v]) => `export ${k}=${ACTIONS.quoted(v)}`).join('\n')}\n`, second)
        const others = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => 1, log: (l) => { logs.push(`no-desktop: ${l}`) } })
        const prepared = await others.prepare([{ id: 'nodesk', label: 'no desktop', sessionType: 'ssh', sshConfig: { host: second.host, port: second.port, username: second.user } }], 'nodesk')
        expect(prepared.ok, JSON.stringify(prepared)).toBe(true)
        if (!prepared.ok) return
        const added = await others.add(prepared.token)
        expect(added.ok, added.message).toBe(true)
        const [listed] = others.list()
        const m2: RemoteMachineRecord = { ...listed, claudePath: claude, check: { at: Date.now(), ok: true } }
        const id = 'paste-nodesk-tab'
        const plan = remoteLaunchOf(claudeRemoteLaunch, m2, { ssh: { host: second.host, port: second.port, username: second.user, remotePath: dir2('project') } }, null, () => true, remoteSessionId(id), 120, 40, false, false, { configDir: dir2('config') })
        expect(plan.first.pictures).toBe('programs')
        const pty = new RemoteHelperPty({ appPtyId: id, machine: m2, installId: others.installId(), runner, spec: plan.spec, plan, log: (l) => { logs.push(`no-desktop: ${l}`) } })
        const typed: string[] = []
        try {
          await until('the holder to take pictures', () => pty.pasteStandIn, 90_000)
          // The holder says it takes pictures at the connection's open, before its term.attach is answered: the paste waits for the
          // tab to be attached, as a paste into a session on screen is (before that the tab is not connected, and says so).
          await until('the tab to be attached', () => pty.linkUp, 90_000)
          const route = helperPasteRoute({
            tab: () => ({ standIn: pty.pasteStandIn, key: { bytes: KEY, chord: 'ctrl+v', from: 'default' }, put: (bytes, kind) => pty.putPicture(bytes, kind) }),
            readPicture: async () => asPicture(PIC_A),
            readCopiedImage: async () => ({ error: 'no-image' }),
            write: async () => 'written',
            door: async (_s, key) => { typed.push(key); return { outcome: 'placeholder' } as never },
            log: (l) => { logs.push(l) },
          })
          const result = await route.paste(id, { press: { sessionId: id, chord: 'image', focused: false } })
          note('no-desktop-result', result)
          expect(result).toEqual(notPasted('signed-out', undefined, true))
          expect(typed, 'nothing was typed for a picture that was not taken').toEqual([])
        } finally {
          pty.kill()
          await Promise.race([pty.ended, sleep(15_000)])
          try { await others.remove(m2.did) } catch { /* a throwaway runner */ }
        }
      } finally {
        sshRun(ACTIONS.removeRunFolder(made2.dir), undefined, second)
        sshRun(ACTIONS.removeFromHome(ENV_FILE), undefined, second)
      }
    }, 300_000)
  }

  if (process.platform === 'win32' && !WINDOWS) {
    it('10. a held session\'s own conversation files there: listed and read, a file that grows, is cut, is replaced, is a link or is another user\'s', async () => {
      expect(machine).toBeDefined()
      const sudo = sshRun('sudo -n true >/dev/null 2>&1 && echo yes || echo no').out.trim() === 'yes'
      note('conversation-files', await checkConversationFiles({ runner, target, rec: machines.get(machine!.did)!, installId: machines.installId(), sh: (command, input) => sshRun(command, input), dir: hostDir, sudo }))
    }, 240_000)
  }
})
