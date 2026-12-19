/**
 * A picture into a Claude Code tab through the session helper on a Linux host
 * (plan 2.1.3-beta.21, block 5.3's CI line; ADR-032): the
 * app's own paste route, its file.put, the clipboard stand-in and the Claude
 * package's key and placeholder read, under Node, against REAL Claude Code
 * 2.1.332 on a real host over real ssh with key sign-in only, pointed at
 * probe P11's model stand-in. The picture the model gets is compared by its
 * decoded pixels (helper/probes/png-rgba.cjs), as the Snap e2e compares
 * (plan 2.1.7): the CLI re-encodes what it reads.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e` job of ci.yml, after
 * the device check and the review check, against the runner's localhost
 * sshd, with Claude Code 2.1.332 installed by the job into a prefix of its
 * own from its platform package with scripts off. Only there for now: the
 * model stand-in listens on this computer's loopback, which a host reaches
 * only when it is this computer. The host lines (Rocky, the Pi: probe PR1
 * first) run later in plan block 5.3, not in this file. Never the owner's
 * production server: the run refuses the hosts it is given to refuse, and
 * refuses to start without them (./never-hosts.ts).
 * Run as
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-paste.live.ts --retry=0
 * It fails, never skips, when what it needs is not given.
 *
 * What it takes, from the environment (no secret anywhere):
 *   REMOTE_HELPER_HOSTS, REMOTE_HELPER_BIN, REMOTE_HELPER_MANIFEST
 *                        as the device check takes them
 *   REMOTE_PASTE_CLAUDE  the absolute path of the real Claude Code on the host
 *   REMOTE_PASTE_CODEX   the absolute path of the real Codex 0.157.1 on the host
 *                        (2.1.3-beta.25 plan phase 5)
 *   REMOTE_HELPER_NEVER  hosts to refuse, beside the hosts file's "never"
 *                        (./never-hosts.ts; not needed on a GitHub-hosted runner
 *                        checking its own sshd)
 *   REMOTE_HELPER_OUT    a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE
 *                           the leg (2.1.3-beta.29): its row of the helper table and
 *                           the host's expected answers (tests/live/host-tools.ts);
 *                           in CI each is given, on a host line none is needed for
 *                           Linux x86-64
 *
 * In order:
 *   1. Add the machine (its Check installs the helper).
 *   2. A Claude Code tab on the machine, on a config folder of the run's own
 *      (its CLAUDE_CONFIG_DIR, as a tab on an account's own folder there
 *      gets: onboarding done, the made-up key approved, the project trusted,
 *      the model stand-in named), launched as the app launches it: its `files`
 *      exec wrote the stand-in (clip ok), the CLI's PATH has the session's
 *      bin/ first, the key is Ctrl+V (no keybindings file there), and Claude
 *      Code's prompt reads on the holder's screen.
 *   3. Alt+V from outside the terminal: the app's route sends picture A by
 *      file.put and types only the key, the sentence and Enter; the stand-in
 *      lists the picture's type to the session's own xclip; the model gets
 *      picture A, pixel for pixel.
 *   4. Snap: picture B the same way, with Snap's sentence; the model gets B.
 *   5. (2.1.3-beta.25 plan phase 5; ADR-032 R4) a Codex
 *      0.157.1 tab on the machine, on a CODEX_HOME of the run's own (the model
 *      stand-in named as its provider, the project trusted, signed in with a
 *      made-up key as the paste e2e signs in), launched as the app launches
 *      it: it asked for the session's data-control socket and the holder made
 *      it (`wl`, a socket private to the account, in the session's folder),
 *      Codex runs with WAYLAND_DISPLAY set and the bus address at /dev/null,
 *      Ctrl+V is its key, and its composer reads on the holder's screen by
 *      Codex's own run screen (the stricter check: the footer names the tab's
 *      model once Codex has reported it after a turn, and before that any
 *      model with one of Codex's levels). The run's CODEX_HOME is new to
 *      Codex, so, as on a user's first Codex session on a machine, Codex
 *      first asks to review the app's six hooks ("Hooks need review"), then
 *      offers a newer model than the tab's; the app reads each of those
 *      screens as blocked and types nothing into it, and the check answers
 *      each once as the user does (Trust all and continue; Use existing
 *      model, so the tab keeps its model), then waits for the composer.
 *   6. Alt+V from outside the terminal: picture C by file.put, only Ctrl+V,
 *      the sentence and Enter typed (the sentence once [Image #1] showed on
 *      the holder's screen); Codex read the picture through the socket, and
 *      the model gets C, pixel for pixel, on /v1/responses.
 * Then: the tabs end, the run's folder on the host and the machine's device
 * folder go, the env file the rc step reads goes.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import { createRequire } from 'module'
import { deflateSync } from 'zlib'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { nodeSshRunner, execArgv, sshEnv, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { RemoteHelperPty, remoteSessionId } from '../../src/main/remote-helper/session'
import { remoteLaunchOf } from '../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../src/main/providers/claude/run-screen'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { legOf } from './host-tools'
import { helperPasteRoute, type RoutePicture } from '../../src/main/paste/helper-route'
import { claudePromptImages, readClaudeScreen } from '../../src/shared/claude-screen'
import { PASTE_SENTENCE, SNAP_RECTANGLE_SENTENCE } from '../../src/shared/clipboard-paste'
import { codexRemoteLaunch } from '../../src/main/providers/codex/remote-launch'
import { openCodexScreen, closeCodexScreen, submitCodexClipboard } from '../../src/main/providers/codex/session-screen'
import { CODEX_HOOK_EVENTS } from '../../src/main/providers/codex/hooks'
import { readCodexScreen, codexFooterModels } from '../../src/shared/codex-screen'
import type { RunScreenTyping } from '../../src/main/providers/types'
import { liveFirstScreen, selectedRow, type FirstScreen } from '../e2e/helpers/codex-first-screens'
import { checkTarget } from './never-hosts'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}
/** The leg this run is on: its row of the helper table and the host's
 *  expected answers (tests/live/host-tools.ts). */
const LEG = legOf()

const req = createRequire(__filename)
const { pngPixelHashes } = req('../../helper/probes/png-rgba.cjs') as { pngPixelHashes: (b: Buffer) => { rgbaSha256?: string; unread?: string } }
interface StandInEvent { ev: string; t?: number; path?: string; kind?: string; images?: Array<{ rgbaSha256?: string; sha256?: string; kind?: string; width?: number | null; height?: number | null; way?: string }> }
const { createModelStandIn } = req('../../helper/probes/p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: StandInEvent) => void }) => { listen(): Promise<number>; close(): Promise<void> } }

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }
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
 * session on a machine, and the option a user picks on each, once (the CI
 * runs of this check; probes P11, P20 and b25-PR2 answer them the same way).
 * Each is found as tests/e2e/helpers/codex-first-screens.ts finds one (its
 * rules `hooks` and `model`): the screen whose title is LOWEST on screen is
 * the live one, its menu the rows from that title down, and the marked option
 * the LAST marked row of that menu, because Codex draws in an inline viewport
 * and an answered menu's last frame can stay above the live one. It is
 * answered by its marked option: Down or Up to the option, then Enter.
 *  - its review of the app's hooks, new to the account: Trust all and
 *    continue, as Hello Codex tells the user;
 *  - its offer of a newer model than the tab's: Use existing model, so the
 *    tab keeps the model it was started with (the stricter ready check reads
 *    that model in the footer).
 */
const CODEX_FIRST_SCREENS = [
  { label: 'hooks review', kind: 'hooks', option: 'Trust all and continue' },
  { label: 'new model offer', kind: 'model', option: 'Use existing model' },
] as const satisfies ReadonlyArray<{ label: string; kind: FirstScreen; option: string }>
/** The mark Codex draws on a menu's chosen option (U+203A), as the first-screens helper reads it. */
const MENU_MARK = String.fromCodePoint(0x203a)
const ESC = String.fromCharCode(27)

let target: SshTarget
let helper: BundledHostHelper
let claude = ''
let machines: RemoteMachines
let machine: RemoteMachineRecord | undefined
let standIn: { listen(): Promise<number>; close(): Promise<void> } | undefined
let port = 0
/** The run's own folder on the host, inside the home folder. */
let hostDir = ''
let pty: RemoteHelperPty | undefined
let exited = false
let folder = ''
/** Every write the route's door typed into the tab. */
const typed: string[] = []
/** 2.1.3-beta.25 plan phase 5: the Codex tab, and what its door typed. */
let codex = ''
let codexPty: RemoteHelperPty | undefined
let codexExited = false
let codexFolder = ''
const codexTyped: string[] = []
const CODEX_TAB = 'paste-codex-tab'
const runner = nodeSshRunner(() => 'ssh')

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

const OWN = 'AICC-E2E-OWN'
/** One plain ssh exec for the test's own steps (not the app's). */
function sshRun(command: string, input?: Buffer): { code: number | null; out: string; err: string } {
  const args = execArgv(target, { version: null }, `echo ${OWN}; ${command}`)
  const r = spawnSync('ssh', args, { input: input ?? Buffer.alloc(0), env: sshEnv(process.env), timeout: 120_000, maxBuffer: 16 * 1024 * 1024 })
  const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
  const at = raw.indexOf(`${OWN}\n`)
  return { code: r.status, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '', err: String(r.stderr ?? '') }
}
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })

async function until(what: string, ok: () => boolean | Promise<boolean>, ms: number): Promise<void> {
  const start = Date.now()
  while (!(await ok())) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await sleep(250)
  }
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
const PICTURE_A = png(64, 48, (x, y) => [x * 4, y * 5, 200])
const PICTURE_B = png(48, 40, (x, y) => [(x * y) & 0xff, 30, 255 - x * 5])
const PICTURE_C = png(56, 44, (x, y) => [255 - y * 4, (x + y) * 2, x * 3])
/** What the route takes from this computer's clipboard: the few calls of a NativeImage it makes. */
const asPicture = (bytes: Buffer): RoutePicture => ({ isEmpty: () => false, toPNG: () => bytes, toJPEG: () => Buffer.alloc(0) }) as unknown as RoutePicture
const rgba = (b: Buffer): string => { const h = pngPixelHashes(b); if (!h.rgbaSha256) throw new Error(`the test's own picture does not read: ${h.unread}`); return h.rgbaSha256 }

/** The model requests on `api` (Claude Code's, or Codex's /v1/responses) that carried picture `ref` (by its pixels) since `from`. */
const carrying = (from: number, ref: string, api = '/v1/messages') => events.slice(from).filter((e) => e.ev === 'request' && e.path === api && (e.images ?? []).some((i) => i.rgbaSha256 === ref))

/** The holder's screen now, as rows of text (for a cause). */
async function screenText(): Promise<string> {
  try { return (await pty!.screenRead!()).lines.map((l) => l.text).join('\n') } catch (err) { return `(no screen read: ${(err as Error).message})` }
}

/**
 * The app's paste route (src/main/paste/helper-route.ts) for this tab, with
 * this check's own stand-ins for what the IPC layer gives it
 * (src/main/ipc/paste-handlers.ts helperRouteDeps): the Windows app's
 * platform; the tab as the remote helper's remoteTabPaste gives it, built
 * here from the tab's own RemoteHelperPty (its pasteStandIn, imagePasteKey
 * and putPicture), since that record is filled only by the app's PTY door;
 * and, for the session input module's door (whose pasteFromClipboard needs
 * the PTY manager's ports), the Claude package's own clipboard member called
 * directly, with the door's waits and a typing whose heldScreen is the tab's
 * screenRead, as remoteTabScreen hands it. The chain through session-input,
 * remoteTabPaste and remoteTabScreen is covered by the unit tests
 * (tests/unit/main/session-input-clipboard-helper-tab.test.ts,
 * tests/unit/remote-helper/remote-paste-tab.test.ts).
 */
function route(onClipboard: Buffer) {
  const typing: RunScreenTyping = {
    leave: '',
    wholeWrites: true,
    live: () => !exited,
    write: (data) => { typed.push(data); pty!.write(data) },
    settled: (_data, delayMs) => sleep(delayMs),
    heldScreen: () => { const read = pty!.screenRead; return read ? read() : Promise.reject(new Error('the tab reads no screen now')) },
  }
  return helperPasteRoute({
    // The route serves the Windows app in this beta (plan s4); this check stands in for it.
    platform: 'win32',
    tab: () => ({ standIn: pty!.pasteStandIn, key: pty!.imagePasteKey, put: (bytes, kind) => pty!.putPicture(bytes, kind) }),
    readPicture: async () => asPicture(onClipboard),
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    // The key goes through the press the picture's own connection bound (the app's door does the same); it is recorded
    // with the other typed writes once it was written to that connection.
    door: (sessionId, key, sentence, press) => CLAUDE_RUN_SCREEN.clipboard!(sessionId, key, sentence, WAITS, press ? { ...typing, pressKey: async (k) => { const o = await press.press(k); if (o === 'sent') typed.push(k); return o } } : typing),
    log: (l) => { logs.push(l) },
  })
}

/** The Codex tab's holder screen now, as rows of text (for a cause). */
async function codexScreenText(): Promise<string> {
  try { return (await codexPty!.screenRead!()).lines.map((l) => l.text).join('\n') } catch (err) { return `(no screen read: ${(err as Error).message})` }
}

/**
 * 2.1.3-beta.25 plan phase 5: the app's paste route for the Codex tab, as
 * route() for the Claude Code one, with the tab as remoteTabPaste builds it
 * from the tab's RemoteHelperPty (its data-control socket and the reason
 * paste is not available, beside the stand-in and the key), and Codex's own
 * clipboard member as the door (submitCodexClipboard, on the Codex run
 * screen this check opened as the remote helper opens it: the holder's
 * screen, the tab's model for the stricter check).
 */
function codexRoute(onClipboard: Buffer) {
  return helperPasteRoute({
    platform: 'win32',
    tab: () => ({
      standIn: codexPty!.pasteStandIn,
      key: codexPty!.imagePasteKey,
      put: (bytes, kind) => codexPty!.putPicture(bytes, kind),
      ...(codexPty!.pasteByDataControl ? { dataControl: true } : {}),
      ...(codexPty!.pasteNotAvailable !== undefined ? { notAvailable: codexPty!.pasteNotAvailable } : {}),
    }),
    readPicture: async () => asPicture(onClipboard),
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    door: (sessionId, key, sentence, press) => submitCodexClipboard(sessionId, key, sentence, { readyWaitMs: WAITS.readyWaitMs, placeholderWaitMs: WAITS.placeholderWaitMs, ...(press ? { pressKey: async (k: string) => { const o = await press.press(k); if (o === 'sent') codexTyped.push(k); return o } } : {}) }),
    log: (l) => { logs.push(l) },
  })
}

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown; never?: unknown }
  target = { host: String(hosts.host), user: String(hosts.user), port: Number(hosts.port ?? 22) }
  const never = checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })
  note('never-hosts', never.why === 'list' ? `${never.list.length} refused` : 'none needed: a GitHub-hosted runner checking its own sshd')
  if (target.host !== '127.0.0.1' && target.host !== 'localhost') throw new Error('this check runs against this computer\'s own sshd only: the model stand-in listens on its loopback (the host lines are plan block 5.3\'s, after probe PR1)')
  claude = need('REMOTE_PASTE_CLAUDE')
  if (!path.posix.isAbsolute(claude)) throw new Error('REMOTE_PASTE_CLAUDE is the absolute path of Claude Code on the host')
  codex = need('REMOTE_PASTE_CODEX')
  if (!path.posix.isAbsolute(codex)) throw new Error('REMOTE_PASTE_CODEX is the absolute path of Codex on the host')
  // The leg's row (plan section 5.8): RemoteMachines matches a bundled helper by its row's id.
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  note('target', `${target.user}@${target.host}:${target.port}`)
  machines = new RemoteMachines({ runner, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => (pty && !exited ? 1 : 0), log: (l) => { logs.push(l) } })
  standIn = createModelStandIn({ onEvent: (e) => { events.push(e) } })
  port = await standIn.listen()
  const up = sshRun('umask 077; d=$(mktemp -d "$HOME/aicc-paste.XXXXXXXX") && mkdir "$d/config" "$d/project" "$d/codex" && cd "$d/project" && echo "$d $(pwd -P)"')
  const [dir, real] = up.out.trim().split('\n').pop()?.split(' ') ?? []
  if (!/^\/[A-Za-z0-9._/-]+\/aicc-paste\.[A-Za-z0-9]+$/.test(dir ?? '')) throw new Error(`the host folder was not made: ${up.err}`)
  hostDir = dir
  // Claude Code's config folder for the tab: onboarding done, the made-up key
  // approved, the project trusted (every spelling of it), as probe P11 seeds it.
  const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  const config = {
    hasCompletedOnboarding: true, lastOnboardingVersion: CLAUDE_VERSION, theme: 'dark', numStartups: 1, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [FAKE_KEY.slice(-20)], rejected: [] },
    projects: { [`${hostDir}/project`]: project, [real ?? `${hostDir}/project`]: project },
  }
  const env = { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: FAKE_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  const put = (file: string, text: string) => {
    const r = sshRun(`umask 077; cat > ${q(file)} && echo PUT-OK`, Buffer.from(text))
    if (!r.out.includes('PUT-OK')) throw new Error(`${file} was not written on the host: ${r.err}`)
  }
  put(`${hostDir}/config/.claude.json`, `${JSON.stringify(config, null, 2)}\n`)
  // The model stand-in named twice: in the folder's settings (Claude Code's own `env`) and in the env file the rc step reads.
  put(`${hostDir}/config/settings.json`, `${JSON.stringify({ env }, null, 2)}\n`)
  const home = sshRun('printf %s "$HOME"').out.trim()
  if (!path.posix.isAbsolute(home)) throw new Error('the host\'s home folder did not read')
  put(`${home}/${ENV_FILE}`, `${Object.entries(env).map(([k, v]) => `export ${k}=${q(v)}`).join('\n')}\n`)
  const version = sshRun(`${q(claude)} --version`)
  note('claude-version', version.out.trim())
  if (!version.out.includes(CLAUDE_VERSION)) throw new Error(`REMOTE_PASTE_CLAUDE is not Claude Code ${CLAUDE_VERSION}: ${version.out} ${version.err}`)
  // 2.1.3-beta.25 plan phase 5: the Codex tab's own CODEX_HOME: the model
  // stand-in as its provider, no retries, the project trusted (every
  // spelling of it), signed in with a made-up key, as the paste e2e seeds it.
  const projects = [...new Set([`${hostDir}/project`, real ?? `${hostDir}/project`])]
  put(`${hostDir}/codex/config.toml`, [
    '# remote paste check (2.1.3-beta.25 plan phase 5): TEST HARNESS ONLY, a throwaway Codex home. The model is the loopback stand-in; no network.',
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
    ...projects.flatMap((p) => [`[projects.'${p}']`, 'trust_level = "trusted"', '']),
  ].join('\n'))
  const codexVersion = sshRun(`${q(codex)} --version`)
  note('codex-version', codexVersion.out.trim())
  if (!codexVersion.out.includes(CODEX_VERSION)) throw new Error(`REMOTE_PASTE_CODEX is not Codex ${CODEX_VERSION}: ${codexVersion.out} ${codexVersion.err}`)
  const login = sshRun(`CODEX_HOME=${q(`${hostDir}/codex`)} ${q(codex)} login --with-api-key >/dev/null 2>&1; echo "login=$?"`, Buffer.from(`${CODEX_FAKE_KEY}\n`))
  if (login.out.trim() !== 'login=0') throw new Error(`the made-up key's Codex sign-in failed on the host: ${login.out} ${login.err}`)
}, 180_000)

afterAll(async () => {
  if (pty && !exited) {
    try { pty.kill(); await Promise.race([pty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
  }
  closeCodexScreen(CODEX_TAB)
  if (codexPty && !codexExited) {
    try { codexPty.kill(); await Promise.race([codexPty.ended, sleep(15_000)]) } catch { /* the readings say what is left */ }
  }
  if (machine) {
    try { await machines.remove(machine.did) } catch { /* the readings say what is left */ }
  }
  if (/^\/[A-Za-z0-9._/-]+\/aicc-paste\.[A-Za-z0-9]+$/.test(hostDir)) sshRun(`rm -rf -- ${q(hostDir)}`)
  if (target) sshRun(`rm -f -- "$HOME/${ENV_FILE}"`)
  await standIn?.close()
  note('logs', logs)
  note('typed', typed)
  note('codex-typed', codexTyped)
  note('model-requests', events.filter((e) => e.ev === 'request').map(({ t, path: p, kind, images }) => ({ t, path: p, kind, images })))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'remote-paste.json'), `${JSON.stringify({ at: new Date().toISOString(), host: os.hostname(), readings }, null, 2)}\n`)
  }
})

describe('a picture into a Claude Code tab through the session helper, by the CLI\'s own clipboard paste', () => {
  it('1. Add: the machine is checked and its helper installed', async () => {
    const prepared = await machines.prepare([{ id: 'paste', label: 'paste host', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user } }], 'paste')
    expect(prepared.ok, JSON.stringify(prepared)).toBe(true)
    if (!prepared.ok) return
    const added = await machines.add(prepared.token)
    expect(added.ok, added.message).toBe(true)
    ;[machine] = machines.list()
    expect(machine.os).toBe(LEG.os)
    note('record', { os: machine.os, arch: machine.arch, shell: machine.shell, shellIsSh: machine.shellIsSh, claudePath: machine.claudePath })
  }, 180_000)

  it('2. a Claude Code 2.1.332 tab there: the stand-in written, bin/ first on its PATH, Ctrl+V its key, and its prompt read on the holder\'s screen', async () => {
    expect(machine).toBeDefined()
    const id = 'paste-tab'
    const m: RemoteMachineRecord = { ...machine!, claudePath: claude, check: { at: Date.now(), ok: true } }
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { ssh: { host: target.host, port: target.port, username: target.user, remotePath: `${hostDir}/project` } }, null, () => true, remoteSessionId(id), 120, 40, false, false, { configDir: `${hostDir}/config` })
    folder = plan.helper.folder
    expect(plan.first.clipStandIn).toBe(true)
    // The keybindings read of the tab's own config folder (none there: Ctrl+V), when the run's folder is under the home its Check read.
    note('reads', plan.reads)
    pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, log: (l) => { logs.push(l) } })
    let out = ''
    pty.onData((d) => { out += d })
    pty.onExit((e) => { exited = true; note('exit', e) })
    try {
      await until('the tab to read its holder\'s screen', () => !!pty!.screenRead, 60_000)
      await until('Claude Code\'s prompt on the holder\'s screen', async () => {
        const read = pty!.screenRead
        if (!read) return false
        try { return readClaudeScreen((await read()).lines).screen === 'ready' } catch { return false }
      }, 120_000)
    } catch (err) {
      note('start-screen', await screenText())
      note('start-output-tail', out.slice(-4000))
      throw err
    }
    note('start-screen', await screenText())
    expect(pty.clipStandInReady, logs.filter((l) => l.includes('stand-in')).join('\n')).toBe(true)
    expect(pty.pasteStandIn).toBe(true)
    expect(pty.imagePasteKey).toEqual({ bytes: '\u0016', chord: 'ctrl+v', from: 'default' })
    // The CLI's own PATH has the session's bin/ first, after the login shell's rc files.
    const env = sshRun('for p in $(pgrep -x claude); do tr "\\0" "\\n" < /proc/$p/environ 2>/dev/null | grep "^PATH="; done')
    note('cli-path', env.out.trim().split('\n'))
    expect(env.out.split('\n').some((l) => l.startsWith(`PATH=${folder}/bin:`)), env.out).toBe(true)
    // The session's own xclip is the stand-in: no picture yet, so its list is empty and it exits 1.
    const empty = sshRun(`${q(`${folder}/bin/xclip`)} -selection clipboard -o -t TARGETS; echo "exit=$?"`)
    expect(empty.out.trim()).toBe('exit=1')
  }, 300_000)

  it('3. Alt+V from outside the terminal: picture A by file.put, only the key, the sentence and Enter typed, and the model gets A pixel for pixel', async () => {
    expect(pty && !exited).toBe(true)
    const ref = rgba(PICTURE_A)
    const from = events.length
    typed.length = 0
    const result = await route(PICTURE_A).paste('paste-tab', { press: { sessionId: 'paste-tab', chord: 'image', focused: false } })
    note('press-result', result)
    if (result.outcome !== 'sent') note('press-screen', await screenText())
    expect(result).toEqual({ outcome: 'sent' })
    expect(typed).toEqual(['\u0016', ` ${PASTE_SENTENCE}`, '\r'])
    // The stand-in serves the session's own xclip the picture's type.
    const listed = sshRun(`${q(`${folder}/bin/xclip`)} -selection clipboard -o -t TARGETS; echo "exit=$?"`)
    note('stand-in-targets', listed.out.trim())
    expect(listed.out.trim()).toBe('image/png\nexit=0')
    try {
      await until('the model to get picture A', () => carrying(from, ref).length > 0, 90_000)
    } catch (err) {
      note('press-screen', await screenText())
      throw err
    }
    note('press-model', carrying(from, ref).map((e) => e.images))
  }, 180_000)

  it('4. Snap: picture B the same way, with Snap\'s sentence, and the model gets B pixel for pixel', async () => {
    expect(pty && !exited).toBe(true)
    await until('Claude Code at its prompt again', async () => {
      try { const lines = (await pty!.screenRead!()).lines; return readClaudeScreen(lines).screen === 'ready' && claudePromptImages(lines) === 0 } catch { return false }
    }, 120_000).catch(async (err) => { note('snap-wait-screen', await screenText()); throw err })
    const ref = rgba(PICTURE_B)
    const from = events.length
    typed.length = 0
    const result = await route(PICTURE_B).paste('paste-tab', { snap: { picture: asPicture(PICTURE_B) as never, sentence: SNAP_RECTANGLE_SENTENCE } })
    note('snap-result', result)
    if (result.outcome !== 'sent') note('snap-screen', await screenText())
    expect(result).toEqual({ outcome: 'sent' })
    expect(typed).toEqual(['\u0016', ` ${SNAP_RECTANGLE_SENTENCE}`, '\r'])
    try {
      await until('the model to get picture B', () => carrying(from, ref).length > 0, 90_000)
    } catch (err) {
      note('snap-screen', await screenText())
      throw err
    }
    note('snap-model', carrying(from, ref).map((e) => e.images))
  }, 300_000)
})

// 2.1.3-beta.25 plan phase 5 (ADR-032 R4): Codex reads a
// picture from the session's private data-control socket, which its holder
// makes when the launch asks (helper-protocol.md, `wayland`).
describe('a picture into a Codex tab through the session helper, read from the session\'s data-control socket', () => {
  it('5. a Codex 0.157.1 tab there: the socket asked for and made, Codex runs with it, Ctrl+V its key, and its composer read on the holder\'s screen', async () => {
    expect(machine).toBeDefined()
    // The Claude Code tab is done with: one tab at a time on the machine.
    if (pty && !exited) { pty.kill(); await Promise.race([pty.ended, sleep(15_000)]) }
    const m: RemoteMachineRecord = { ...machine!, codex: { path: codex, version: CODEX_VERSION }, check: { at: Date.now(), ok: true } }
    const plan = remoteLaunchOf(codexRemoteLaunch, m, { provider: 'codex', codexOptions: { model: CODEX_MODEL, permissionsPreset: 'standard' }, ssh: { host: target.host, port: target.port, username: target.user, remotePath: `${hostDir}/project` } }, null, () => true, remoteSessionId(CODEX_TAB), 120, 40, false, false, { configDir: `${hostDir}/codex` })
    codexFolder = plan.helper.folder
    expect(plan.first.wayland).toBe(true)
    expect(plan.first.imagePasteKey).toEqual({ bytes: '\u0016', chord: 'ctrl+v', from: 'default' })
    codexPty = new RemoteHelperPty({ appPtyId: CODEX_TAB, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, log: (l) => { logs.push(l) } })
    const tab = codexPty
    let out = ''
    tab.onData((d) => { out += d })
    tab.onExit((e) => { codexExited = true; note('codex-exit', e) })
    // Codex's run screen, opened as the remote helper opens it (openRemoteRunScreen): the holder's screen, the tab's model.
    openCodexScreen(CODEX_TAB, {
      cols: 120,
      rows: 40,
      write: (data) => { codexTyped.push(data); tab.write(data) },
      current: () => !codexExited,
      clamp: (data) => data,
      remote: { read: () => { const read = tab.screenRead; return read ? read() : Promise.reject(new Error('the tab reads no screen now')) }, models: () => codexFooterModels([CODEX_MODEL], { unlisted: false }) },
    })
    // The run's CODEX_HOME is a new account to Codex, so this is that
    // account's first session there, and Codex shows what it shows a user
    // then (CODEX_FIRST_SCREENS): its review of the app's hooks, new to it,
    // then its offer of a newer model. The app types nothing into either (each
    // reads as blocked). The check answers each once, as the user does, then
    // waits for Codex's composer.
    const firstScreens: Array<{ kind: string; screen: string; read: string; keys: string[] }> = []
    try {
      await until('the Codex tab to read its holder\'s screen', () => !!tab.screenRead, 60_000)
      await until('Codex\'s ready composer on the holder\'s screen', async () => {
        const read = tab.screenRead
        if (!read) return false
        let rows: Awaited<ReturnType<NonNullable<typeof tab.screenRead>>>
        try { rows = await read() } catch { return false }
        const seen = readCodexScreen(rows.lines as never, codexFooterModels([CODEX_MODEL], { unlisted: false }), { title: rows.title }).screen
        if (seen === 'ready') return true
        const text = rows.lines.map((l) => l.text)
        const answered = (label: string) => firstScreens.some((f) => f.kind === label && f.keys.includes('\r'))
        // The live first screen (the title lowest on screen) and its menu. None on
        // screen, or one this check does not answer (the project is trusted here,
        // and the sandbox menu is Windows's): wait.
        const live = liveFirstScreen(text)
        const first = live ? CODEX_FIRST_SCREENS.find((s) => s.kind === live.kind) : undefined
        if (!live || !first) return false
        // An answered one that is still the lowest on screen is waiting for its redraw.
        if (answered(first.label)) return false
        // The live menu's marked option (its LAST marked row, never a stale frame's above it) and
        // the user's, by their numbers; either missing: not drawn whole yet.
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
        tab.write(key)
        // The screen redraws before the next look.
        await sleep(600)
        return false
      }, 120_000)
    } catch (err) {
      note('codex-first-screens', firstScreens)
      note('codex-start-screen', await codexScreenText())
      note('codex-start-output-tail', out.slice(-4000))
      throw err
    }
    note('codex-first-screens', firstScreens)
    // What this checks of the first screens: the account's first session
    // showed the review of the app's six hooks (required), read as blocked,
    // so the app typed nothing into it; each first screen met (the offer of a
    // newer model too, when Codex made it) read as blocked and was answered by
    // one Enter on the user's option. That the composer then showed is the
    // wait above, and step 6 pastes into it.
    const hooks = firstScreens.find((f) => f.kind === 'hooks review')
    expect(hooks, 'Codex did not ask to review the app\'s hooks on a new account').toBeDefined()
    expect(hooks!.read).toBe('blocked')
    expect(hooks!.screen).toContain(`${CODEX_HOOK_EVENTS.length} hooks are new or changed`)
    for (const f of firstScreens) {
      expect(f.read, f.kind).toBe('blocked')
      expect(f.keys.filter((k) => k === '\r'), f.kind).toHaveLength(1)
      expect(f.keys.at(-1), f.kind).toBe('\r')
    }
    note('codex-start-screen', await codexScreenText())
    // The holder answered ok: the socket is the session's, and the paste is served through it.
    expect(tab.pasteByDataControl, logs.filter((l) => l.includes('data-control')).join('\n')).toBe(true)
    expect(tab.pasteStandIn).toBe(true)
    expect(tab.pasteNotAvailable).toBeUndefined()
    expect(tab.imagePasteKey).toEqual({ bytes: '\u0016', chord: 'ctrl+v', from: 'default' })
    const wl = sshRun(`ls -ldn ${q(`${codexFolder}/wl`)} | cut -c1-10; id -u; ls -ldn ${q(`${codexFolder}/wl`)} | awk '{print $3}'`)
    note('codex-socket', wl.out.trim())
    const [kind, uid, owner] = wl.out.trim().split('\n')
    expect(kind).toBe('srw-------')
    expect(owner).toBe(uid)
    // Codex's own process (the native one the npm wrapper starts, which it hands its environment) has the
    // socket's display and the bus at /dev/null, as the holder sets them.
    const env = sshRun('for p in $(pgrep -x codex); do tr "\\0" "\\n" < /proc/$p/environ 2>/dev/null | grep -E "^(WAYLAND_DISPLAY|DBUS_SESSION_BUS_ADDRESS|CODEX_HOME)="; done | sort -u')
    note('codex-env', env.out.trim().split('\n'))
    expect(env.out).toContain(`CODEX_HOME=${hostDir}/codex`)
    expect(env.out.split('\n').some((l) => l.startsWith('WAYLAND_DISPLAY='))).toBe(true)
    expect(env.out).toContain('DBUS_SESSION_BUS_ADDRESS=unix:path=/dev/null')
  }, 300_000)

  it('6. Alt+V from outside the terminal: picture C by file.put, only Ctrl+V, the sentence and Enter typed, and the model gets C pixel for pixel on /v1/responses', async () => {
    expect(codexPty && !codexExited).toBe(true)
    const ref = rgba(PICTURE_C)
    const from = events.length
    codexTyped.length = 0
    const result = await codexRoute(PICTURE_C).paste(CODEX_TAB, { press: { sessionId: CODEX_TAB, chord: 'image', focused: false } })
    note('codex-press-result', result)
    if (result.outcome !== 'sent') note('codex-press-screen', await codexScreenText())
    expect(result).toEqual({ outcome: 'sent' })
    expect(codexTyped).toEqual(['\u0016', ` ${PASTE_SENTENCE}`, '\r'])
    try {
      await until('the model to get picture C', () => carrying(from, ref, '/v1/responses').length > 0, 90_000)
    } catch (err) {
      note('codex-press-screen', await codexScreenText())
      throw err
    }
    note('codex-press-model', carrying(from, ref, '/v1/responses').map((e) => e.images))
  }, 180_000)
})
