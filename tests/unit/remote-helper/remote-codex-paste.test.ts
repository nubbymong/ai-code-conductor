/**
 * 2.1.3-beta.25 plan phase 5 (ADR-032 R4), moved to the one picture request in 2.1.3-beta.42 (lane MACP41, stage 6): a
 * picture into a Codex tab through the session helper on a Linux machine, through the real remote driver
 * (src/main/remote-helper/session.ts), the real paste route (src/main/paste/helper-route.ts) and Codex's real run
 * screen and composer rule (src/main/providers/codex/session-screen.ts), against a fake holder whose screen a fake
 * Codex draws, and a fake ssh:
 *
 * - its launch says Codex reads the clipboard itself (`pictures: 'clipboard'`) to a holder that offers `picture`, and names
 *   neither variable the holder sets (the holder makes the session's private data-control socket); the app sends no
 *   `wayland` field and reads no socket; the tab's paste is served: Alt+V from outside the terminal sends the
 *   picture by file.put, then types only Ctrl+V, and once Codex shows [Image #1] on the holder's screen (the stricter
 *   check: the footer names the tab's own model once Codex has reported it after a turn, and before that any model
 *   with one of Codex's levels), the sentence and Enter;
 * - a holder that could not make the socket says no-reader with its reason at the first file.put (the one set of
 *   words), a launch whose environment names a variable the holder sets goes without the reader and says so, and a
 *   holder from before (it offers none of the three) is told to start the tab again: the session starts in each, and a
 *   paste sends and types nothing;
 * - a holder kept from beta.25 to beta.41 (it offers `wayland`) serves the tab through the socket its own launch
 *   made: a PNG only, no field sent, nothing read at an attach;
 * - Codex shows no placeholder within the wait (a command it runs holds the socket): the hint says so plainly, and
 *   nothing more is typed;
 * - an attach to a session kept for the tab (SSH Persistent, after the app restarts) sends no launch and reads
 *   nothing: the holder's offers decide, as for a launch.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({}) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import type { SessionProvider, SessionRunScreen } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { openCodexScreen, feedCodexScreen, resizeCodexScreen, closeCodexScreen, hasCodexScreen, submitCodexText, submitCodexClipboard, _resetCodexScreensForTest } from '../../../src/main/providers/codex/session-screen'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabPaste, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { PICTURE_OLD_HOLDER, remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { HELPER_CODEX_NO_PLACEHOLDER_NOTE, HELPER_NO_READER_NOTES, helperPasteRoute, type RoutePicture } from '../../../src/main/paste/helper-route'
import { PASTE_SENTENCE } from '../../../src/shared/clipboard-paste'
import { PICTURE_ROWS } from '../../../src/shared/picture-words'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: null,
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  // A host where logind keeps a user's processes after a sign-out, so an SSH Persistent tab is kept there.
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  codex: { path: '/home/dev/.local/bin/codex', version: '0.157.1' },
}
/** What a Linux holder of this build offers (`picture`); KEPT is one from 2.1.3-beta.25 to beta.41 (`wayland`); BEFORE one from before the socket. */
const BASE = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app']
const OFFERS = [...BASE, 'picture']
const KEPT = [...BASE, 'wayland']
const BEFORE = BASE
const SSH_TAB: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const PERSISTENT: SSHOptions = { ...SSH_TAB, detachable: true }
const CODEX = { provider: 'codex' as const, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' as const } }
const GLYPH = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const CTRL_U = String.fromCharCode(0x15)
const CTRL_V = String.fromCharCode(0x16)
const BACKSPACE = String.fromCharCode(0x7f)
const PASTE_MARKS = new RegExp(`${String.fromCharCode(27)}\\[20[01]~`, 'g')
const TURN_ENTER = `${String.fromCharCode(27)}[3~\r`
/** The keys a picture press and its sentence write: the one way into a turn types the "/", Backspace with the sentence as one paste, then Delete with Enter. */
const PASTE_KEYS = [CTRL_V, '/', `${BACKSPACE}${String.fromCharCode(27)}[200~ ${PASTE_SENTENCE}${String.fromCharCode(27)}[201~`, TURN_ENTER]
/** A picture on this computer's clipboard: its PNG bytes (the route sends them as they are). */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const picture = (bytes: Buffer): RoutePicture => ({ isEmpty: () => false, toPNG: () => bytes, toJPEG: () => Buffer.from('jpeg') }) as unknown as RoutePicture

const runScreen = {
  open: (sessionId, o) => openCodexScreen(sessionId, o),
  feed: (sessionId, data) => feedCodexScreen(sessionId, data),
  resize: (sessionId, cols, rows) => resizeCodexScreen(sessionId, cols, rows),
  close: (sessionId) => closeCodexScreen(sessionId),
  has: (sessionId) => hasCodexScreen(sessionId),
  submit: (sessionId, text, o) => submitCodexText(sessionId, text, o),
} as SessionRunScreen
const provider = {
  id: 'codex', displayName: 'Codex', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: codexRemoteLaunch, runScreen,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
let logs: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
  })
}

/** The host for `holder`: a hold once launched exits 3 and list mode lists
 *  it (kept until it is ended, for `kept`). */
function host(holder: FakeHolder, kept = false): void {
  const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...(kept ? { away: null, lifetime: 'until-ended' } : {}) })
  ssh.host = {
    answer: (c: ExecCall) => {
      const n = c.values[0]
      if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') {
        if (holder.launch && !holder.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: holder.launch && !holder.ended ? [record()] : [], removed: 0, skipped: 0 })}\n` }
      return { code: 1 }
    },
    bridge: () => (holder.ended ? null : holder.connect()),
  }
}

/** A fake Codex in `holder`, its screen the holder's: the composer (its
 *  placeholder dim while empty) and the footer naming `model`. Ctrl+V reads
 *  the session's picture through the socket and shows [Image #N] in the
 *  composer, unless `socketHeld` (a command of Codex's holds the socket's one
 *  client turn: Codex gets no picture); typed text goes in the composer, Enter
 *  submits it, Ctrl+U clears it. */
function drawCodex(holder: FakeHolder, model = 'gpt-5.5'): { submitted: string[]; socketHeld: boolean } {
  const codex = { submitted: [] as string[], socketHeld: false }
  let composer = ''
  let images = 0
  holder.onTyped = (bytes) => {
    const s = bytes.toString('utf8')
    if (s === '\r' || s === TURN_ENTER) { if (composer) codex.submitted.push(composer); composer = '' }
    else if (s.startsWith(BACKSPACE)) composer = composer.slice(0, -1) + s.slice(1).replace(PASTE_MARKS, '')
    else if (s === CTRL_U) composer = ''
    else if (s === CTRL_V) { if (!codex.socketHeld && holder.pictures.length > 0) composer += `[Image #${++images}]` }
    else composer += s
  }
  holder.screenDrawn = () => [
    { text: '  Tip: New Build faster with Codex.' },
    { text: '' },
    composer ? { text: `${GLYPH} ${composer}` } : { text: `${GLYPH} Ask Codex to do anything`, typed: GLYPH },
    { text: '' },
    { text: `  ${model} medium ${DOT} ~/work` },
  ]
  return codex
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

function holderFor(id: string, caps = OFFERS): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = caps
  return h
}

/** The app's paste route for helper tabs, as the IPC layer wires it, with
 *  Codex's own clipboard member as the session input module's door (its
 *  placeholder wait `placeholderWaitMs`). */
function route(onClipboard: Buffer, placeholderWaitMs = 5_000) {
  return helperPasteRoute({
    tab: (sid) => remoteTabPaste(sid),
    readPicture: async () => picture(onClipboard),
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    door: (sid, key, sentence) => submitCodexClipboard(sid, key, sentence, { readyWaitMs: 3_000, placeholderWaitMs }),
    log: (l) => logs.push(l),
  })
}
const press = { press: { sessionId: '', chord: 'image' as const, focused: false } }

const launchOf = (h: FakeHolder) => h.launch as { wayland?: unknown; pictures?: unknown; env: Record<string, string> } | null

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-codex-paste-'))
  logs = []
  registerProvider(provider)
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  _resetCodexScreensForTest()
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a Codex tab on a Linux machine reads its pictures from the session\'s data-control socket, which its holder makes', () => {
  it('its launch says Codex reads the clipboard itself and asks for no socket; Alt+V sends the picture by file.put, types only Ctrl+V, then the sentence and Enter once Codex shows [Image #1]', async () => {
    const id = 'codex-paste-ok'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const codex = drawCodex(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(launchOf(holder)?.pictures).toBe('clipboard')
    expect(launchOf(holder)).not.toHaveProperty('wayland')
    expect(Object.keys(launchOf(holder)!.env).filter((k) => /wayland|dbus/i.test(k))).toEqual([])
    const tab = remoteTabPaste(id)!
    expect(tab).toMatchObject({ standIn: true, key: { bytes: CTRL_V, chord: 'ctrl+v', from: 'default' } })
    expect(tab).not.toHaveProperty('pngOnly')
    expect(tab.notAvailable).toBeUndefined()
    // Nothing is run on the machine for the socket or the scripts: the holder made them.
    expect(ssh.scripts()).not.toContain('wlsock')
    expect(ssh.scripts()).not.toContain('standin')

    const answer = await route(PNG).paste(id, { press: { ...press.press, sessionId: id } })
    expect(answer).toEqual({ outcome: 'sent' })
    expect(holder.pictures.map((p) => p.bytes)).toEqual([PNG])
    await until('the Enter', () => holder.input.length >= PASTE_KEYS.length)
    expect(holder.input.map((b) => b.toString('utf8'))).toEqual(PASTE_KEYS)
    await until('the turn', () => codex.submitted.length > 0)
    expect(codex.submitted[0].startsWith('[Image #1]')).toBe(true)
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('a holder that could not make the socket (not-private): the session still starts, and a paste says why it is not available in the one set of words, typing nothing', async () => {
    const id = 'codex-paste-not-private'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    drawCodex(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(launchOf(holder)?.pictures).toBe('clipboard')
    // The holder answers the first picture with no-reader and the reason (its prepare failed at the launch).
    holder.pasteRefusal = 'no-reader'
    holder.pasteWhy = 'not-private'
    const answer = await route(PNG).paste(id, { press: { ...press.press, sessionId: id } })
    expect(answer).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: `Image paste is not available in this tab: ${HELPER_NO_READER_NOTES['not-private']}.` })
    expect(holder.pictures).toEqual([])
    expect(holder.input).toEqual([])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('a holder from before (it offers none of picture, clipboard and wayland): the launch goes without the field and starts, and a paste says to start the tab again', async () => {
    const id = 'codex-paste-old-helper'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, BEFORE)
    host(holder)
    drawCodex(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(launchOf(holder)).not.toHaveProperty('wayland')
    expect(launchOf(holder)).not.toHaveProperty('pictures')
    const answer = await route(PNG).paste(id, { press: { ...press.press, sessionId: id } })
    expect(answer).toEqual({ outcome: 'not-pasted', reason: 'old-holder', note: `Image paste is not available in this tab: ${PICTURE_OLD_HOLDER}.` })
    expect(holder.pictures).toEqual([])
    expect(holder.input).toEqual([])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('a launch whose env names a variable the holder sets: no reader is asked for (the holder would refuse the launch), the session starts, and a paste says its launch could not ask', async () => {
    registerProvider({ ...provider, remoteLaunch: { ...codexRemoteLaunch, launch: (...a: Parameters<typeof codexRemoteLaunch.launch>) => { const l = codexRemoteLaunch.launch(...a); return { ...l, env: { ...l.env, wayland_display: 'wayland-1' } } } } } as unknown as SessionProvider)
    const id = 'codex-paste-env'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    drawCodex(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(launchOf(holder)).not.toHaveProperty('wayland')
    expect(launchOf(holder)).not.toHaveProperty('pictures')
    const answer = await route(PNG).paste(id, { press: { ...press.press, sessionId: id } })
    expect(answer).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: 'Image paste is not available in this tab: its launch could not ask for it.' })
    expect(holder.pictures).toEqual([])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('a holder kept from beta.25 to beta.41 (it offers wayland, not picture): no field is sent, its own socket serves the tab, and only a PNG goes to it', async () => {
    const id = 'codex-paste-kept-holder'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, KEPT)
    host(holder)
    const codex = drawCodex(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(launchOf(holder)).not.toHaveProperty('wayland')
    expect(launchOf(holder)).not.toHaveProperty('pictures')
    expect(remoteTabPaste(id)).toMatchObject({ standIn: true, pngOnly: true })
    const answer = await route(PNG).paste(id, { press: { ...press.press, sessionId: id } })
    expect(answer).toEqual({ outcome: 'sent' })
    await until('the turn', () => codex.submitted.length > 0)
    expect(holder.pictureDone).toEqual([])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('Codex shows no [Image #N] within the wait, on a holder of this build: the route\'s one line, as on a Mac or Windows tab, and only Ctrl+V was typed', async () => {
    const id = 'codex-paste-held'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const codex = drawCodex(holder)
    codex.socketHeld = true
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const answer = await route(PNG, 600).paste(id, { press: { ...press.press, sessionId: id } })
    expect(answer).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: PICTURE_ROWS['no-placeholder'].noteThere })
    expect(holder.pictures).toHaveLength(1)
    expect(holder.input.map((b) => b.toString('utf8'))).toEqual([CTRL_V])
    expect(codex.submitted).toEqual([])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('Codex shows no [Image #N] within the wait, on a holder kept from before (its own socket, a PNG only): the plain line about a command holding the clipboard, and only Ctrl+V was typed', async () => {
    const id = 'codex-paste-held-kept'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, KEPT)
    host(holder)
    const codex = drawCodex(holder)
    codex.socketHeld = true
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const answer = await route(PNG, 600).paste(id, { press: { ...press.press, sessionId: id } })
    expect(answer).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: HELPER_CODEX_NO_PLACEHOLDER_NOTE })
    expect(HELPER_CODEX_NO_PLACEHOLDER_NOTE).toContain('did not show it within 10 seconds')
    expect(holder.pictures).toHaveLength(1)
    expect(holder.input.map((b) => b.toString('utf8'))).toEqual([CTRL_V])
    expect(codex.submitted).toEqual([])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })
})

// After Codex's "Try new model" (an account's first
// session), the footer names the offered model, one the tab was not told
// about, until Codex reports the run's model after the first turn. The paste
// used to wait for a composer on the config's model, never saw [Image #1]
// there and said Codex did not show the picture (HELPER_CODEX_NO_PLACEHOLDER_NOTE).
describe('a Codex tab whose run took the offer of a newer model (#506)', () => {
  it('Alt+V pastes before Codex has reported a model: Ctrl+V, then the sentence and Enter once Codex shows [Image #1]', async () => {
    const id = 'codex-paste-offered'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const codex = drawCodex(holder, 'GPT-6 Sol')
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const answer = await route(PNG, 3_000).paste(id, { press: { ...press.press, sessionId: id } })
    expect(answer).not.toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: HELPER_CODEX_NO_PLACEHOLDER_NOTE })
    expect(answer).toEqual({ outcome: 'sent' })
    await until('the Enter', () => holder.input.length >= PASTE_KEYS.length)
    expect(holder.input.map((b) => b.toString('utf8'))).toEqual(PASTE_KEYS)
    await until('the turn', () => codex.submitted.length > 0)
    expect(codex.submitted[0].startsWith('[Image #1]')).toBe(true)
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('Alt+V in the terminal before Codex has reported a model: only Ctrl+V is typed, Codex shows [Image #1], and the app says nothing went wrong', async () => {
    const id = 'codex-paste-offered-in-terminal'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    drawCodex(holder, 'GPT-6 Sol')
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const answer = await route(PNG, 3_000).paste(id, { press: { ...press.press, sessionId: id, focused: true } })
    expect(answer).not.toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: HELPER_CODEX_NO_PLACEHOLDER_NOTE })
    expect(answer).toEqual({ outcome: 'pasted' })
    expect(holder.pictures.map((x) => x.bytes)).toEqual([PNG])
    expect(holder.input.map((b) => b.toString('utf8'))).toEqual([CTRL_V])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })
})

describe('an attach to a session kept for a Codex tab reads nothing: the holder\'s offers decide', () => {
  async function keptAttach(id: string, caps: string[]): Promise<{ holder: FakeHolder; second: RemoteHelperPty }> {
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, caps)
    host(holder, true)
    drawCodex(holder)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    first.kill()
    await until('let go', () => holder.attached === null)
    forgetRemoteHelperTab(id)
    const launches = ssh.scripts().length
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper', ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('attached again', () => holder.attached !== null)
    expect(second.attachedToKept).toBe(true)
    // Nothing is read for a socket or a script (the standin and wlsock reads are gone): the same four runs as any attach.
    expect(ssh.scripts().slice(launches).filter((n) => n !== 'reads' && n !== 'field')).toEqual(['hold', 'list', 'bridge'])
    return { holder, second }
  }

  it('a holder of this build: the paste is served, the picture by file.put and Ctrl+V typed', async () => {
    const { holder, second } = await keptAttach('codex-paste-kept', OFFERS)
    expect(remoteTabPaste('codex-paste-kept')).toMatchObject({ standIn: true })
    expect(remoteTabPaste('codex-paste-kept')).not.toHaveProperty('pngOnly')
    holder.input.length = 0
    const answer = await route(PNG).paste('codex-paste-kept', { press: { ...press.press, sessionId: 'codex-paste-kept' } })
    expect(answer).toEqual({ outcome: 'sent' })
    await until('the Enter', () => holder.input.length >= PASTE_KEYS.length)
    expect(holder.input.map((b) => b.toString('utf8'))).toEqual(PASTE_KEYS)
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('a holder kept from beta.25 to beta.41: its own socket serves the tab, a PNG only, with nothing read', async () => {
    const { holder, second } = await keptAttach('codex-paste-kept-old', KEPT)
    expect(remoteTabPaste('codex-paste-kept-old')).toMatchObject({ standIn: true, pngOnly: true })
    holder.input.length = 0
    const answer = await route(PNG).paste('codex-paste-kept-old', { press: { ...press.press, sessionId: 'codex-paste-kept-old' } })
    expect(answer).toEqual({ outcome: 'sent' })
    expect(holder.pictures.map((p) => p.bytes)).toEqual([PNG])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('a holder from before the socket: not available, saying to start the tab again, and nothing sent or typed', async () => {
    const { holder, second } = await keptAttach('codex-paste-kept-none', BEFORE)
    holder.input.length = 0
    const answer = await route(PNG).paste('codex-paste-kept-none', { press: { ...press.press, sessionId: 'codex-paste-kept-none' } })
    expect(answer).toEqual({ outcome: 'not-pasted', reason: 'old-holder', note: `Image paste is not available in this tab: ${PICTURE_OLD_HOLDER}.` })
    expect(holder.pictures).toHaveLength(0)
    expect(holder.input).toEqual([])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })
})

// 2.1.3-beta.30 (lane L8 part 2's fix round, review MINOR; step L8.3): on a
// Windows machine Codex reads a pasted picture from that machine's own
// clipboard, where its holder puts each picture file.put stores
// (helper/src/hostclip.rs), never through a socket and never by a typed path.
// From 2.1.3-beta.42 (lane MACP41, stage 4) the tab's paste is served through
// that holder when it offers `picture` (the one request, as a Mac's), or
// `clipboard` (a holder kept from beta.30 to beta.41, served as it was), and
// says to start the tab again for a holder that offers neither.
// windows-paste-tab.test.ts covers a Claude Code tab there; this is the
// second CLI's own launch, with its own paste fields (its `pictures`, its
// Windows key). Its launch is the app's own, unchanged:
// since lane L7 part 2b's third fix round (plan step L6.3) its hook command
// and its store variable take the Windows helper's drive paths
// (codexRemoteHookCommand with the launcher hostHookLauncher picks,
// codexRemoteEnv), so the launch here carries the machine's own helper path
// and store (lane L7 part 2e, item H: before, this file gave it POSIX
// stand-ins, from when that launch stopped at its hook command).
// Everything the paste reads is the launch's own.
describe('a Codex tab on a Windows machine reads its pictures from that machine\'s clipboard', () => {
  const WINDOWS: RemoteMachineRecord = {
    did: '0123456789abcdef0123456789abcdef', host: 'win.lan', port: 22, user: 'ops', label: 'Win', addedAt: 1,
    os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
    claudePath: null, path: '', lang: null,
    helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
    check: { at: 1, ok: true }, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', local: 'C:\\Users\\ops\\AppData\\Local', jobReading: 'left',
    codex: { path: 'C:\\Users\\ops\\.local\\bin\\codex.exe', version: '0.157.1' },
  }
  /** What a Windows holder of this build offers (`picture`); WIN_KEPT is one from beta.30 to beta.41 (`clipboard`); WIN_BEFORE one from before. */
  const WIN_OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'picture', 'sudo']
  const WIN_KEPT = WIN_OFFERS.map((c) => (c === 'picture' ? 'clipboard' : c))
  const WIN_BEFORE = WIN_OFFERS.filter((c) => c !== 'picture')
  const WIN_TAB: SSHOptions = { host: 'win.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }
  const ESC_V = String.fromCharCode(0x1b) + 'v'
  let winSsh: FakeWindowsSsh

  /** The machine's helper and store, as remoteHelperCommands names them there (drive paths). */
  const WIN_DEVICE = `C:\\Users\\ops\\AppData\\Local\\aicc\\${WINDOWS.did}`
  const WIN_HELPER = `${WIN_DEVICE}\\helper\\${WINDOWS.helper.folder}\\aicc-helper.exe`

  beforeEach(() => {
    winSsh = new FakeWindowsSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
    setRemoteHelperDeps({
      platform: 'win32',
      settings: () => ({}),
      machines: { findByTarget: () => WINDOWS, get: () => WINDOWS, list: () => [WINDOWS], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
      runner: winSsh,
      bundledSha256: () => SHA,
      systemPrefersDark: () => true,
      log: (m) => logs.push(m),
    })
  })

  /** The Windows host for `holder`: a hold once launched exits 3 and list mode lists it; every other exec answers with nothing to say. */
  function winHost(holder: FakeHolder): void {
    const pipe = `\\\\.\\pipe\\aicc-helper-${holder.sid}-${'0123456789abcdef'.repeat(2)}`
    const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: pipe })
    const hash = (c: ExecCall): string => `AICC-HASH ${c.values[0]} ok ${SHA}\n`
    winSsh.host = {
      answer: (c: ExecCall) => {
        if (c.script === 'hold') return holder.launch && !holder.ended ? { stdout: hash(c), code: 3 } : { stdout: `${hash(c)}${JSON.stringify(record())}\n` }
        if (c.script === 'list') return { stdout: `${hash(c)}${JSON.stringify({ v: 1, sessions: holder.launch && !holder.ended ? [record()] : [], removed: 0, skipped: 0 })}\n` }
        if (c.script === 'field') return { stdout: hash(c) }
        return { stdout: result(c.values[0], {}) }
      },
      bridge: () => (holder.ended ? null : holder.connect()),
    }
  }

  /** The route, with a door that records each key it is asked to type (the session input module's, which would type it). */
  function winRoute(onClipboard: Buffer) {
    const typed: Array<{ key: string; sentence: string | null }> = []
    const r = helperPasteRoute({
      tab: (sid) => remoteTabPaste(sid),
      readPicture: async () => picture(onClipboard),
      readCopiedImage: async () => ({ error: 'no-image' }),
      write: async () => 'written',
      door: async (_sid, key, sentence) => { typed.push({ key, sentence }); return { outcome: 'sent' } as never },
      log: (l) => logs.push(l),
    })
    return { r, typed }
  }

  it('a holder that offers picture: the paste is served, the PNG goes by file.put and only Alt+V is typed; no socket and no stand-in is asked for', async () => {
    const id = 'codex-win-paste-ok'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, WIN_OFFERS)
    winHost(holder)
    const pty = remoteHelperPty(win, id, { ssh: WIN_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(winSsh.windows.every((w) => w)).toBe(true)
    expect(launchOf(holder)).not.toHaveProperty('wayland')
    expect(launchOf(holder)).toHaveProperty('pictures', 'clipboard')
    // The app's own launch, with the machine's drive paths: the CLI by its
    // record's path, the helper by its path in each hook entry, the store
    // as its hook mode's variable.
    const launched = holder.launch as { argv: string[]; env: Record<string, string> }
    expect(launched.argv[0]).toBe('C:\\Users\\ops\\.local\\bin\\codex.exe')
    expect(launched.argv.find((a) => a.startsWith('hooks.SessionStart='))).toContain(`command='${WIN_HELPER.split('\\').join('/')} hook',`)
    expect(Object.values(launched.env)).toContain(`${WIN_DEVICE}\\store`)
    expect(JSON.stringify(launched)).not.toContain('/stand-in/')
    expect(holder.attached!.ackedCaps).not.toContain('clipboard')
    const tab = remoteTabPaste(id)!
    expect(tab).toMatchObject({ standIn: true, key: { bytes: ESC_V, chord: 'alt+v', from: 'default' } })
    expect(tab).not.toHaveProperty('pngOnly')
    expect(tab.notAvailable).toBeUndefined()

    const { r, typed } = winRoute(PNG)
    expect(await r.paste(id, { press: { ...press.press, sessionId: id } })).toEqual({ outcome: 'sent' })
    expect(holder.pictures.map((p) => p.bytes)).toEqual([PNG])
    expect(typed).toEqual([{ key: ESC_V, sentence: PASTE_SENTENCE }])
    expect(winSsh.calls.map((c) => c.script)).not.toContain('wlsock')
    expect(winSsh.calls.map((c) => c.script)).not.toContain('standin')
    pty.kill()
    await pty.ended
  })

  it('a holder kept from before (it offers clipboard, not picture): still served, with no pictures field', async () => {
    const id = 'codex-win-paste-kept'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, WIN_KEPT)
    winHost(holder)
    const pty = remoteHelperPty(win, id, { ssh: WIN_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(launchOf(holder)).not.toHaveProperty('pictures')
    expect(launchOf(holder)).not.toHaveProperty('wayland')
    const tab = remoteTabPaste(id)!
    expect(tab).toMatchObject({ standIn: true, key: { bytes: ESC_V, chord: 'alt+v', from: 'default' } })
    expect(tab.notAvailable).toBeUndefined()
    const { r, typed } = winRoute(PNG)
    expect(await r.paste(id, { press: { ...press.press, sessionId: id } })).toEqual({ outcome: 'sent' })
    expect(holder.pictures.map((p) => p.bytes)).toEqual([PNG])
    expect(typed).toEqual([{ key: ESC_V, sentence: PASTE_SENTENCE }])
    expect(holder.pictureDone).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('a holder that offers neither (one from before beta.30): the tab starts, and a paste says to start the tab again, sending and typing nothing', async () => {
    const id = 'codex-win-paste-old'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, WIN_BEFORE)
    winHost(holder)
    const pty = remoteHelperPty(win, id, { ssh: WIN_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(launchOf(holder)).not.toHaveProperty('pictures')
    const notAvailable = `Image paste is not available in this tab: ${PICTURE_OLD_HOLDER}.`
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(false)
    expect(tab.notAvailable).toBe(notAvailable)
    const { r, typed } = winRoute(PNG)
    expect(await r.paste(id, { press: { ...press.press, sessionId: id } })).toEqual({ outcome: 'not-pasted', reason: 'old-holder', note: notAvailable })
    expect(holder.pictures).toEqual([])
    expect(typed).toEqual([])
    pty.kill()
    await pty.ended
  })
})
