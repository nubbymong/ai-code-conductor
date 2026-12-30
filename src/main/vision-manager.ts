/**
 * Vision Manager -- global CDP browser automation for Claude Code via MCP.
 * Manages a single VisionManager instance (singleton) with CDP connection,
 * heartbeat, and browser launching. The MCP SSE server (conductor-mcp-server.ts)
 * wraps this to expose tools to Claude Code sessions.
 *
 * PER-SESSION ROUTER (Bug 4): there is one shared browser, but each CCC session
 * gets its OWN pinned CDP target inside its OWN BrowserContext (incognito-like:
 * isolated cookies/storage). A tool call carries the calling session id, so a second session activating a tab can NEVER repoint
 * another session's calls -- the prior "shared single client" model leaked across
 * sessions. The per-session target is allocated lazily on a session's first vision
 * call and torn down when the session ends. BrowserContext creation degrades
 * gracefully to a plain pinned target (still bleed-proof) if the Chrome build
 * rejects the Target.* calls.
 */

import * as http from 'http'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import { spawn, execFile } from 'child_process'
import { app, BrowserWindow, nativeImage } from 'electron'
import { logInfo, logError } from './debug-logger'
import { noteMainThreadOp } from './main-thread-ops'
import { getConductorMcpPort } from './conductor-mcp-server'
import { getBrowserPaths } from './browser-paths'
import { bundledHelperPath, checkedHelperCopySync, instanceRecordPath } from './session-helper/install'
import { atomicWriteFileSync } from './atomic-write'
import {
  VisionPortHeldError, VisionStartCancelledError, scanAppVisionBrowsers, factsOfPid, endVerified, endOwnChild, endOwnChildSync,
  endStartedBrowser, endStartedBrowserSync, endThroughHelper,
  defaultOwnerPorts, type EndResult, type OwnerPorts, type OwnChild, type ProcessFacts, type ProfileLockState,
} from './vision-browser-owner'
import type { GlobalVisionConfig } from '../shared/types'
import { visionPageGoneWords } from '../shared/agent-tools'
import { cleanLogHead } from './log-clean'
import { browsersOwnPortPatterns, isAgentBrowserAddress, isBrowsersOwnPort, webOnlyWords } from './vision-address'
import { sessionPages, type BrowserTarget } from './vision-session-pages'
import { openAndWait, PAGE_LOAD_WAIT_SECONDS } from './vision-page-load'
import { readDevtoolsEndpoint, removeDevtoolsPortFile, type DevtoolsEndpoint } from './devtools-port-file'
import { findOnPosixPathAsync, keptLoginShellPath } from './login-shell'
import { ownProfileDir } from './vision-profile-dir'
import { getDataDirectory } from './data-paths'

export { VisionPortHeldError, VisionStartCancelledError }

// chrome-remote-interface (lazy require so a missing optional dep never crashes
// boot). Test seam: _setCdpForTest injects a fake so the router logic is unit-
// testable without a real browser.
let CDP: any = null
let cdpOverride: any = null
function getCDP(): any {
  if (cdpOverride) return cdpOverride
  if (!CDP) CDP = require('chrome-remote-interface')
  return CDP
}
/** Test seam: inject a fake chrome-remote-interface. Pass null to restore. */
export function _setCdpForTest(fake: any): void { cdpOverride = fake }

/** The profile folder of the last start of each lane, where its browser writes its port. */
const startedProfileDirs = new Map<number, string>()
/** The temp folder the browser's profile folder lies in. */
function visionTmpDir(): string {
  const tmpDir = process.env.TEMP || process.env.TMP || os.tmpdir()
  return tmpDir
}
/** Where the browser of `lane` writes its port: the last start's folder, else the one a start would use. */
function laneProfileDir(lane: number, browser: string): string {
  return startedProfileDirs.get(lane) ?? path.join(visionTmpDir(), `${browser === 'edge' ? 'edge' : 'chrome'}-debug-${lane}`)
}

let endpointOverride: ((profileDir: string) => Promise<DevtoolsEndpoint | null>) | null = null
/** Test seam: where the browser says it is. Pass null to read the profile folder again. */
export function _setDevtoolsEndpointForTest(read: typeof endpointOverride): void { endpointOverride = read }
const readEndpoint = (profileDir: string): Promise<DevtoolsEndpoint | null> => (endpointOverride ?? readDevtoolsEndpoint)(profileDir)

/** The browser's own path in a /json/version answer; null for anything else. */
function browserPathOf(body: string): string | null {
  try { return new URL(String(JSON.parse(body).webSocketDebuggerUrl)).pathname } catch { return null }
}

export interface VisionCommand {
  command: string
  args: string[]
  /** The CCC session that issued this call. Routes to that session's pinned
   *  target/context. Undefined falls back to a single shared "__global__" lane
   *  (legacy / external connections that don't bind a CCC session). */
  sessionId?: string
  /** The caller is a session on another machine: it picks the words of a refusal. */
  fromAnotherMachine?: boolean
}

export interface VisionResult {
  ok: boolean
  data?: any
  error?: string
  /** `screenshot`'s picture, held in memory and never written to a file
   *  (2.1.3-beta.32): its JPEG bytes as base64. */
  image?: { base64: string; mimeType: 'image/jpeg' }
}

// === Singleton state ===

let globalManager: VisionManager | null = null
let globalConfig: GlobalVisionConfig | null = null

const GLOBAL_LANE = '__global__'

interface SessionBrowser {
  /** The client of the current page; null when it has to be made again. */
  client: any
  /** The session's own browser context; none when the browser gave none, and
   *  its pages then share sign-ins with the others. */
  contextId: string | undefined
  /** The current page; null when it was closed. */
  targetId: string | null
  /** Without a context: the pages made for the session, and those seen as
   *  opened from them. */
  pageIds: Set<string>
  /** The pages of the last vision_tabs, in its order: the numbers vision_tab takes. */
  listed: string[] | null
  /** The session has been told that its pages share sign-ins. */
  toldShared: boolean
  /** How many commands that can open a page it has given. */
  asked: number
}

const NO_BROWSER_WORDS = 'Chrome or Edge was not found on this computer. Install one of them, then press Start browser on the MCP server row in Services.'
/** The commands that give back what is on the page. */
const READS_THE_PAGE = new Set(['text', 'html', 'screenshot', 'eval', 'url', 'title'])
/** The commands after which another page can be on its way. */
const CAN_OPEN_A_PAGE = new Set(['navigate', 'reload', 'back', 'forward', 'click', 'type', 'eval'])
const NO_PAGE_WORDS = 'A page for this session could not be opened in the browser. Press Start browser on the MCP server row in Services, then try again.'
const SHARED_SIGN_INS = 'Sessions share sign-ins in this browser.'
const STILL_LOADING = `The page was still loading after ${PAGE_LOAD_WAIT_SECONDS} seconds. What has arrived can be read.`
/** The browser's word for an address that opened no page: a file, an empty answer, or another address opened meanwhile. */
const NO_PAGE_OPENED = 'net::ERR_ABORTED'
const NO_NEW_PAGE = `No new page opened within ${PAGE_LOAD_WAIT_SECONDS} seconds. vision_url says which page is open.`
const PAGE_LET_GO = "The connection to this session's page ended. Try again."
const TAB_CLOSED = `This session's browser tab was closed; run vision_navigate to start a fresh one.`

/** What vision_text runs in the page: the text that shows in the element, empty
 *  when nothing of it is drawn, undefined when there is no such element. The
 *  browser's innerText of an element that is not drawn is all of its source
 *  text, so what is drawn is asked first; an element with no box of its own
 *  (display: contents, a part of a drawing) is read through its parts. */
function shownTextExpression(selector: string): string {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return undefined;
    const drawn = (n) => (n.checkVisibility ? n.checkVisibility() : n.getClientRects().length > 0);
    const shown = (n) => {
      if (n.nodeType === 3) return n.textContent;
      if (n.nodeType !== 1) return '';
      if (getComputedStyle(n).display !== 'contents') {
        if (!drawn(n)) return '';
        if (typeof n.innerText === 'string') return n.innerText;
      }
      return Array.from(n.childNodes, shown).join('');
    };
    let box = el;
    while (box && getComputedStyle(box).display === 'contents') box = box.parentElement;
    return box && !drawn(box) ? '' : shown(el);
  })()`
}

export class VisionManager {
  private debugPort: number
  private browser: string
  private rootClient: any = null            // browser-level client for Target.* + listing
  private sessions = new Map<string, SessionBrowser>() // cccSessionId -> pinned target/context
  private opening = new Map<string, Promise<SessionBrowser>>() // cccSessionId -> its page being made
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private connected: boolean = false
  /** Where the browser was at the last connect, as its profile folder said. */
  private endpoint: DevtoolsEndpoint | null = null
  /** Set when this manager is stopped: a call that was waiting for the browser
   *  stops waiting, and nothing connects to it again. */
  private stopped = false
  /** The connection attempt in flight, if any: the heartbeat and a first call
   *  that wait for the browser share one, so they never make two. */
  private reconnecting: Promise<void> | null = null
  private getWindow: (() => BrowserWindow | null) | null = null

  constructor(debugPort: number, browser: string) {
    this.debugPort = debugPort
    this.browser = browser
  }

  async start(getWindow: () => BrowserWindow | null): Promise<void> {
    this.getWindow = getWindow
    this.stopped = false
    try {
      await this.connectRoot()
    } catch {
      logInfo(`[vision] Browser of lane ${this.debugPort} not reachable yet — heartbeat will reconnect when it launches`)
    }
    this.startHeartbeat()
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.stopHeartbeat()
    await this.teardownAll()
    await this.disconnectRoot()
    this.connected = false
    logInfo(`[vision] Stopped VisionManager for lane ${this.debugPort}`)
  }

  isConnected(): boolean { return this.connected }
  /** 2.1.3-beta.42 (#787): one attempt to reach the browser now. A first vision
   *  call repeats it while the browser it started comes up (the heartbeat's own
   *  look is every 30 s). False once this manager is stopped, with nothing
   *  tried. */
  async connectNow(): Promise<boolean> {
    if (this.connected) return true
    if (this.stopped) return false
    await this.reconnectRoot()
    return this.connected && !this.stopped
  }
  /** The sessions that hold a page in this browser now. */
  sessionIds(): string[] { return [...this.sessions].filter(([, sb]) => sb.targetId !== null).map(([id]) => id) }
  getBrowser(): string { return this.browser }
  /** The lane number: it names the profile folder, not the browser's port. */
  getDebugPort(): number { return this.debugPort }
  /** The port the browser listens on now; null before the first connect. */
  getBrowserPort(): number | null { return this.endpoint?.port ?? null }

  private async connectRoot(): Promise<void> {
    const endpoint = await readEndpoint(laneProfileDir(this.debugPort, this.browser))
    try {
      if (!endpoint?.path) throw new Error('no port written yet')
      const cdp = getCDP()
      // The browser's own connection, by the path it wrote: closing a page does not end it.
      const root = await cdp({ host: '127.0.0.1', port: endpoint.port, target: endpoint.path })
      // Stopped while it was made: it is not kept.
      if (this.stopped) { void Promise.resolve(root.close()).catch(() => {}); throw new Error('stopped') }
      this.rootClient = root
      root.on?.('disconnect', () => this.rootLost(root))
      this.endpoint = endpoint
      this.connected = true
      logInfo(`[vision] CDP root connected to ${this.browser}`)
    } catch {
      this.connected = false
      throw new Error(`Cannot connect to the browser of lane ${this.debugPort}`)
    }
  }

  /** The browser's connection ended by itself: connect again. */
  private rootLost(root: unknown): void {
    if (this.rootClient !== root || this.stopped) return
    this.rootClient = null
    this.connected = false
    this.dropSessions()
    this.notifyStatusChange()
    void this.reconnectRoot()
  }

  /** The browser's own port, for a page client or the list of pages. */
  private browserPort(): number {
    if (!this.endpoint) throw new Error('not connected to the browser')
    return this.endpoint.port
  }

  private async disconnectRoot(): Promise<void> {
    const root = this.rootClient
    this.rootClient = null
    if (root) {
      try { await root.close() } catch { /* ignore */ }
    }
  }

  private async ensureRoot(): Promise<any> {
    if (!this.rootClient) await this.connectRoot()
    return this.rootClient
  }

  /** End a session's connection to its page. It leaves the session first, so
   *  that nothing else closes it again: of two closes of one client the first
   *  never ends. */
  private async letGo(sb: SessionBrowser): Promise<void> {
    const client = sb.client
    sb.client = null
    try { await client?.close() } catch { /* ignore */ }
  }

  /** Drop every per-session client (close its socket best-effort) so they
   *  re-allocate lazily against the fresh browser; avoids leaking sockets on a
   *  transient reconnect to a still-live browser. */
  private dropSessions(): void {
    for (const sb of this.sessions.values()) void this.letGo(sb)
    this.sessions.clear()
    this.opening.clear()
  }

  private reconnectRoot(): Promise<void> {
    if (!this.reconnecting) this.reconnecting = this.doReconnectRoot().finally(() => { this.reconnecting = null })
    return this.reconnecting
  }

  private async doReconnectRoot(): Promise<void> {
    const wasConnected = this.connected
    // A dropped browser invalidates every per-session client -- drop them so they
    // re-allocate lazily against the fresh browser on the next call.
    this.dropSessions()
    await this.disconnectRoot()
    try {
      await this.connectRoot()
      if (!wasConnected) this.notifyStatusChange()
    } catch {
      if (wasConnected) { this.connected = false; this.notifyStatusChange() }
    }
  }

  private notifyStatusChange(): void {
    const win = this.getWindow?.()
    if (!win || win.isDestroyed()) return
    win.webContents.send('vision:statusChanged', {
      connected: this.connected,
      browser: this.browser,
      mcpPort: getConductorMcpPort(),
    })
  }

  /** After Start browser: up to five looks, 1.5 s apart, until the browser is
   *  connected. A connection already made, by a waiting call or the
   *  heartbeat, is left as it is, with its pages. */
  async tryReconnectNow(): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise(r => setTimeout(r, 1500))
      if (this.stopped) return
      if (await this.connectNow()) return
    }
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => { void this.heartbeat() }, 30000)
  }

  /** One look at the browser, where its profile folder says it is now; while
   *  connected and with no port file to read, at the address in use. */
  private async heartbeat(): Promise<void> {
    const written = await readEndpoint(laneProfileDir(this.debugPort, this.browser))
    if (this.stopped) return
    const endpoint = written?.path ? written : (this.connected ? this.endpoint : null)
    if (!endpoint?.path) { this.unreachable(); return }
    // An answer that comes after a stop, or once another browser is connected, says nothing of the browser in use.
    const inUse = this.endpoint
    const late = (): boolean => this.stopped || this.endpoint !== inUse
    const req = http.request({ hostname: '127.0.0.1', port: endpoint.port, path: '/json/version', method: 'GET', timeout: 5000 }, (res) => {
      let body = ''
      res.on('data', (c) => { body += c })
      res.on('end', () => {
        if (late()) return
        // Another program that answers on the same port is not our browser.
        if (browserPathOf(body) !== endpoint.path) { this.unreachable(); return }
        // A browser at another port or with another path is another browser: connect to it.
        if (!this.connected || this.endpoint?.port !== endpoint.port || this.endpoint?.path !== endpoint.path) {
          logInfo(`[vision] Browser heartbeat restored for lane ${this.debugPort}, reconnecting...`)
          // Connection is back — re-arm auto-relaunch for any FUTURE crash.
          resetVisionRelaunchBreaker()
          this.reconnectRoot()
        }
      })
    })
    req.on('error', () => { if (!late()) this.unreachable() })
    req.on('timeout', () => { req.destroy(); if (!late()) this.unreachable() })
    req.end()
  }

  /** The browser does not answer. Whether or not it was ever connected, OUR
   *  browser is started again (cooldown-limited). */
  private unreachable(): void {
    if (this.connected) {
      logInfo(`[vision] Browser heartbeat lost for lane ${this.debugPort}`)
      this.connected = false
      this.dropSessions()
      this.notifyStatusChange()
    }
    maybeAutoRelaunchBrowser(this.debugPort)
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null }
  }

  /** List every page target across the whole browser (all contexts). */
  private async listPages(): Promise<any[]> {
    const cdp = getCDP()
    const targets = await cdp.List({ host: '127.0.0.1', port: this.browserPort() })
    return targets.filter((t: any) => t.type === 'page')
  }

  private async openClient(targetId: string): Promise<any> {
    const cdp = getCDP()
    const client = await cdp({ host: '127.0.0.1', port: this.browserPort(), target: targetId })
    await client.Page.enable(); await client.Runtime.enable()
    // A page does not reach the browser's own port by itself (a link, a redirect, a frame, a script).
    await client.Network.enable({ maxTotalBufferSize: 1_000_000, maxResourceBufferSize: 100_000 })
    await client.Network.setBlockedURLs({ urls: browsersOwnPortPatterns(this.browserPort()) })
    return client
  }

  /** Whether the page, or a frame in it, is at the browser's own port: what the block above did not stop is not read. */
  private async showsBrowsersOwnPort(sb: SessionBrowser): Promise<boolean> {
    const urls: string[] = []
    const add = (node: any): void => { urls.push(node.frame.url); node.childFrames?.forEach(add) }
    add((await sb.client.Page.getFrameTree()).frameTree)
    // A frame of another site runs as a target of its own.
    const root = await this.ensureRoot()
    const { targetInfos } = await root.Target.getTargets()
    for (const t of targetInfos) {
      if (t.type === 'iframe' && (sb.contextId === undefined || t.browserContextId === sb.contextId)) urls.push(t.url)
    }
    return urls.some((url) => isBrowsersOwnPort(url, this.getBrowserPort()))
  }

  /** No new page came in time: the browser stops asking for it, so that a late
   *  one does not take the open page's place under the session's next call.
   *  Unless a call that can open a page has come since (`last` false): the stop
   *  would end its page too. A late page can then still come. */
  private gaveUp(client: any, last: boolean): VisionResult {
    if (last) client.Page.stopLoading().catch(() => { /* the connection has ended */ })
    return { ok: false, error: NO_NEW_PAGE }
  }

  /** A page's title and address as a session is told them. */
  private told(page: { title: string; url: string }): { title: string; url: string } {
    return isBrowsersOwnPort(page.url, this.getBrowserPort()) ? { title: '', url: '' } : { title: page.title, url: page.url }
  }

  /** A new page of the session's own, current from now: in its context, or,
   *  without one, in the default context. */
  private async openPage(sb: SessionBrowser): Promise<void> {
    const root = await this.ensureRoot()
    const { targetId } = await root.Target.createTarget({ url: 'about:blank', ...(sb.contextId ? { browserContextId: sb.contextId } : {}) })
    try {
      sb.client = await this.openClient(targetId)
    } catch (e) {
      try { await root.Target.closeTarget({ targetId }) } catch { /* may already be gone */ }
      throw e
    }
    sb.targetId = targetId
    sb.pageIds.add(targetId)
  }

  /** The session's page, made once: calls that come while it is being made wait for the same one. */
  private ensureSessionBrowser(sessionId: string): Promise<SessionBrowser> {
    const under = this.opening.get(sessionId)
    if (under) return under
    const opening = this.openSessionBrowser(sessionId).finally(() => { if (this.opening.get(sessionId) === opening) this.opening.delete(sessionId) })
    this.opening.set(sessionId, opening)
    return opening
  }

  /** Allocate (or return) a session's page in a BrowserContext of its own.
   *  Where the browser gives none (private windows switched off), the page is
   *  made in the default context. A session is only ever given a page made for
   *  it. */
  private async openSessionBrowser(sessionId: string): Promise<SessionBrowser> {
    const existing = this.sessions.get(sessionId)
    if (existing) {
      if (existing.client) return existing
      try {
        if (existing.targetId && await this.targetAlive(existing.targetId)) existing.client = await this.openClient(existing.targetId)
        else await this.openPage(existing)
        return existing
      } catch (e: any) {
        logInfo(`[vision] session ${sessionId}: its page could not be opened again (${e?.message ?? e}); starting anew`)
        await this.endSession(sessionId)
      }
    }
    const root = await this.ensureRoot()
    const sb: SessionBrowser = { client: null, contextId: undefined, targetId: null, pageIds: new Set(), listed: null, toldShared: false, asked: 0 }

    // Preferred: a BrowserContext of its own, which ends with this connection, and a page in it.
    try {
      const { browserContextId } = await root.Target.createBrowserContext({ disposeOnDetach: true })
      sb.contextId = browserContextId
      await this.openPage(sb)
      this.sessions.set(sessionId, sb)
      logInfo(`[vision] session ${sessionId}: isolated context ${browserContextId} target ${sb.targetId}`)
      return sb
    } catch (e: any) {
      logInfo(`[vision] session ${sessionId}: BrowserContext unavailable (${e?.message ?? e}); a page in the default context`)
      if (sb.contextId) { try { await root.Target.disposeBrowserContext({ browserContextId: sb.contextId }) } catch { /* ignore */ } }
      sb.contextId = undefined
      // The browser went meanwhile: the one that comes next may give a context.
      if (this.rootClient !== root) throw new Error(NO_PAGE_WORDS)
    }

    try {
      await this.openPage(sb)
      this.sessions.set(sessionId, sb)
      return sb
    } catch (e: any) {
      logInfo(`[vision] session ${sessionId}: no page could be made (${e?.message ?? e})`)
      throw new Error(NO_PAGE_WORDS)
    }
  }

  /** The session's own pages, from the browser's list of targets. */
  private async ownPages(sb: SessionBrowser): Promise<BrowserTarget[]> {
    const root = await this.ensureRoot()
    const { targetInfos } = await root.Target.getTargets()
    const pages = sessionPages(targetInfos as BrowserTarget[], { contextId: sb.contextId, pageIds: sb.pageIds })
    // Without a context, a page seen stays the session's after the page that opened it has gone.
    if (!sb.contextId) for (const page of pages) sb.pageIds.add(page.targetId)
    return pages
  }

  private async listTabs(sessionId: string): Promise<VisionResult> {
    const sb = this.sessions.get(sessionId)
    if (!sb) return { ok: true, data: [] }
    const pages = await this.ownPages(sb)
    sb.listed = pages.map((t) => t.targetId)
    return { ok: true, data: pages.map((t, i) => ({ index: i, ...this.told(t), current: t.targetId === sb.targetId })) }
  }

  /** Make another of the session's own pages current. The context and the other pages stay. */
  private async switchTab(sessionId: string, arg: string | undefined): Promise<VisionResult> {
    const idx = parseInt(arg ?? '', 10)
    if (isNaN(idx)) return { ok: false, error: 'tab requires a numeric index' }
    const sb = this.sessions.get(sessionId)
    if (!sb) return { ok: false, error: 'This session has no page yet. Open one with vision_navigate.' }
    const pages = await this.ownPages(sb)
    // The numbers are those vision_tabs gave; without a list yet, those it would give now.
    const ids = sb.listed ?? pages.map((t) => t.targetId)
    if (idx < 0 || idx >= ids.length) return { ok: false, error: `Tab index ${idx} out of range (0-${ids.length - 1})` }
    const page = pages.find((t) => t.targetId === ids[idx])
    if (!page) return { ok: false, error: 'That tab was closed. Run vision_tabs again for the tabs there are now.' }
    const client = await this.openClient(page.targetId)
    const before = sb.client
    sb.client = client
    sb.targetId = page.targetId
    try { await before?.close() } catch { /* ignore */ }
    return { ok: true, data: { index: idx, ...this.told(page) } }
  }

  /** A session has ended: its pages, context and client go, those being made for it too. Best-effort. */
  async teardownSession(sessionId: string): Promise<void> {
    const opening = this.opening.get(sessionId)
    if (opening) await opening.catch(() => { /* there is none then */ })
    await this.endSession(sessionId)
  }

  private async endSession(sessionId: string): Promise<void> {
    const sb = this.sessions.get(sessionId)
    if (!sb) return
    this.sessions.delete(sessionId)
    await this.letGo(sb)
    try {
      const root = await this.ensureRoot()
      const pages = await this.ownPages(sb).catch(() => [])
      for (const page of pages) { try { await root.Target.closeTarget({ targetId: page.targetId }) } catch { /* may already be gone */ } }
      // The context goes as a whole, with every page in it.
      if (sb.contextId) { try { await root.Target.disposeBrowserContext({ browserContextId: sb.contextId }) } catch { /* ignore */ } }
    } catch { /* root unavailable */ }
  }

  private async teardownAll(): Promise<void> {
    const ids = [...this.sessions.keys()]
    for (const id of ids) await this.endSession(id)
  }

  /** True when the session's pinned target still exists in the browser. */
  private async targetAlive(targetId: string): Promise<boolean> {
    try {
      const pages = await this.listPages()
      return pages.some((t: any) => t.id === targetId)
    } catch { return false }
  }

  /** Execute a vision command for a specific session against its pinned target. */
  async executeCommand(cmd: VisionCommand): Promise<VisionResult> {
    if (!this.connected) {
      return { ok: false, error: 'The browser is not running. Press Start browser on the MCP server row in Services.' }
    }
    const sid = cmd.sessionId || GLOBAL_LANE

    // An address is looked at before a page is made for it.
    if (cmd.command === 'navigate') {
      const url = cmd.args[0]
      if (!url) return { ok: false, error: 'navigate requires a URL' }
      if (!isAgentBrowserAddress(url) || isBrowsersOwnPort(url, this.getBrowserPort())) {
        return { ok: false, error: webOnlyWords(cmd.fromAnotherMachine === true) }
      }
    }

    // Browser-wide commands need no pinned target.
    if (cmd.command === 'status') {
      return { ok: true, data: { connected: true, browser: this.browser } }
    }
    // A session's own pages: nothing is made for either.
    if (cmd.command === 'tabs' || cmd.command === 'tab') {
      try {
        return cmd.command === 'tabs' ? await this.listTabs(sid) : await this.switchTab(sid, cmd.args[0])
      } catch (err: any) { return { ok: false, error: err?.message || `${cmd.command} failed` } }
    }

    let sb: SessionBrowser
    try {
      sb = await this.ensureSessionBrowser(sid)
    } catch (err: any) {
      return { ok: false, error: err?.message || 'could not allocate a browser target for this session' }
    }

    // Guard: never operate on a page that has been closed under this session.
    // Its other pages stay; the next call makes a page in its context.
    if (!sb.targetId || !(await this.targetAlive(sb.targetId))) {
      sb.targetId = null
      await this.letGo(sb)
      return { ok: false, error: TAB_CLOSED }
    }

    const client = sb.client
    if (!client) return { ok: false, error: PAGE_LET_GO }  // while its page was looked for
    const asked = CAN_OPEN_A_PAGE.has(cmd.command) ? ++sb.asked : sb.asked
    const stillThisPage = (): boolean => this.sessions.get(sid) === sb && sb.client === client
    try {
      if (READS_THE_PAGE.has(cmd.command) && await this.showsBrowsersOwnPort(sb)) {
        return { ok: false, error: webOnlyWords(cmd.fromAnotherMachine === true) }
      }
      switch (cmd.command) {
        case 'setViewport': {
          const width = parseInt(cmd.args[0], 10)
          const height = parseInt(cmd.args[1], 10)
          const dsf = cmd.args[2] !== undefined ? parseFloat(cmd.args[2]) : 1
          if (isNaN(width) || isNaN(height) || width <= 0 || height <= 0) {
            return { ok: false, error: 'setViewport requires positive width and height' }
          }
          await client.Emulation.setDeviceMetricsOverride({
            width, height,
            deviceScaleFactor: isNaN(dsf) || dsf <= 0 ? 1 : dsf,
            mobile: false,
          })
          return { ok: true, data: { width, height, deviceScaleFactor: isNaN(dsf) || dsf <= 0 ? 1 : dsf } }
        }

        case 'screenshot': {
          // 2.1.3-beta.32: the picture is returned from
          // memory and written nowhere. Until this beta each one was saved in
          // the shared screenshots folder and kept for good, and the tool read
          // it back from there. A session that wants a copy asks for one
          // (vision_screenshot's saveTo, src/main/picture-save.ts).
          const { data } = await client.Page.captureScreenshot({ format: 'jpeg', quality: 75 })
          const MAX_WIDTH = 1280
          const rawBuffer = Buffer.from(data, 'base64')
          const img = nativeImage.createFromBuffer(rawBuffer)
          const size = img.getSize()
          if (size.width > MAX_WIDTH) {
            const scale = MAX_WIDTH / size.width
            // 2.1.3-beta.34 (freeze tracking): the resize and the encode run on
            // the main thread; one main-thread operation, so a stall is named.
            const endOp = noteMainThreadOp('vision screenshot downscale')
            let base64: string
            try {
              const resized = img.resize({ width: MAX_WIDTH, height: Math.round(size.height * scale) })
              base64 = resized.toJPEG(75).toString('base64')
            } finally {
              endOp()
            }
            logInfo(`[vision] Screenshot downscaled ${size.width}x${size.height} -> ${MAX_WIDTH}x${Math.round(size.height * scale)}`)
            return { ok: true, image: { base64, mimeType: 'image/jpeg' } }
          }
          return { ok: true, image: { base64: rawBuffer.toString('base64'), mimeType: 'image/jpeg' } }
        }

        case 'navigate': {
          const url = cmd.args[0]
          type Answer = { loaderId?: string; errorText?: string; isDownload?: boolean } | undefined
          const { answer, load } = await openAndWait<Answer>(client, () => client.Page.navigate({ url }),
            (a) => (a?.errorText !== NO_PAGE_OPENED && a?.loaderId) || null, stillThisPage)
          if (load === 'unopened') return this.gaveUp(client, sb.asked === asked)
          if (answer?.errorText === NO_PAGE_OPENED) {
            return { ok: false, error: `${answer.isDownload ? 'That address is a file to download, not a page.' : `That address opened no page (${NO_PAGE_OPENED}).`} vision_url says which page is open.` }
          }
          const notes = load === 'loading' ? [STILL_LOADING] : []
          if (!sb.contextId && !sb.toldShared) { sb.toldShared = true; notes.push(SHARED_SIGN_INS) }
          return { ok: true, data: { url, ...(notes.length > 0 ? { note: notes.join(' ') } : {}) } }
        }

        case 'click': {
          const target = cmd.args[0]
          if (!target) return { ok: false, error: 'click requires a CSS selector or x,y coordinates' }
          const coordMatch = target.match(/^(\d+),(\d+)$/)
          if (coordMatch) {
            const x = parseInt(coordMatch[1], 10), y = parseInt(coordMatch[2], 10)
            await client.Input.dispatchMouseEvent({ type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
            await client.Input.dispatchMouseEvent({ type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
            return { ok: true, data: { x, y } }
          }
          const { result } = await client.Runtime.evaluate({
            expression: `(() => {
              const el = document.querySelector(${JSON.stringify(target)});
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { x: r.x + r.width/2, y: r.y + r.height/2 };
            })()`,
            returnByValue: true
          })
          if (!result.value) return { ok: false, error: `Element not found: ${target}` }
          const { x, y } = result.value
          await client.Input.dispatchMouseEvent({ type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
          await client.Input.dispatchMouseEvent({ type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
          return { ok: true, data: { selector: target, x, y } }
        }

        case 'type': {
          const selector = cmd.args[0]
          const text = cmd.args.slice(1).join(' ')
          if (!selector || !text) return { ok: false, error: 'type requires <selector> <text>' }
          await client.Runtime.evaluate({ expression: `document.querySelector(${JSON.stringify(selector)})?.focus()` })
          for (const char of text) {
            await client.Input.dispatchKeyEvent({ type: 'keyDown', text: char })
            await client.Input.dispatchKeyEvent({ type: 'keyUp', text: char })
          }
          return { ok: true, data: { selector, text } }
        }

        case 'eval': {
          const expression = cmd.args.join(' ')
          if (!expression) return { ok: false, error: 'eval requires an expression' }
          const { result, exceptionDetails } = await client.Runtime.evaluate({ expression, returnByValue: true, awaitPromise: true })
          if (exceptionDetails) return { ok: false, error: exceptionDetails.text || 'Evaluation error' }
          return { ok: true, data: result.value }
        }

        case 'wait': {
          const selector = cmd.args[0]
          const timeoutMs = parseInt(cmd.args[1], 10) || 5000
          if (!selector) return { ok: false, error: 'wait requires a CSS selector' }
          const startTime = Date.now()
          while (Date.now() - startTime < timeoutMs) {
            const { result } = await client.Runtime.evaluate({ expression: `!!document.querySelector(${JSON.stringify(selector)})`, returnByValue: true })
            if (result.value) return { ok: true, data: { selector, elapsed: Date.now() - startTime } }
            await new Promise(r => setTimeout(r, 200))
          }
          return { ok: false, error: `Timeout waiting for ${selector} (${timeoutMs}ms)` }
        }

        case 'html': {
          const selector = cmd.args[0] || 'body'
          const { result } = await client.Runtime.evaluate({ expression: `document.querySelector(${JSON.stringify(selector)})?.innerHTML`, returnByValue: true })
          if (result.value === undefined) return { ok: false, error: `Element not found: ${selector}` }
          return { ok: true, data: result.value }
        }

        case 'text': {
          const selector = cmd.args[0] || 'body'
          const { result } = await client.Runtime.evaluate({ expression: shownTextExpression(selector), returnByValue: true })
          if (result.value === undefined) return { ok: false, error: `Element not found: ${selector}` }
          return { ok: true, data: result.value }
        }

        case 'title': {
          const { result } = await client.Runtime.evaluate({ expression: 'document.title', returnByValue: true })
          return { ok: true, data: result.value }
        }

        case 'url': {
          const { result } = await client.Runtime.evaluate({ expression: 'window.location.href', returnByValue: true })
          return { ok: true, data: result.value }
        }

        case 'back':
          await client.Runtime.evaluate({ expression: 'window.history.back()' })
          await new Promise(r => setTimeout(r, 500))
          return { ok: true, data: 'navigated back' }

        case 'forward':
          await client.Runtime.evaluate({ expression: 'window.history.forward()' })
          await new Promise(r => setTimeout(r, 500))
          return { ok: true, data: 'navigated forward' }

        case 'reload': {
          const { load } = await openAndWait(client, () => client.Page.reload(), () => true, stillThisPage)
          if (load === 'unopened') return this.gaveUp(client, sb.asked === asked)
          return { ok: true, data: load === 'loading' ? `reloaded. ${STILL_LOADING}` : 'reloaded' }
        }

        case 'scroll': {
          const direction = cmd.args[0] || 'down'
          const px = parseInt(cmd.args[1], 10) || 400
          const scrollMap: Record<string, string> = {
            down: `window.scrollBy(0, ${px})`, up: `window.scrollBy(0, -${px})`,
            left: `window.scrollBy(-${px}, 0)`, right: `window.scrollBy(${px}, 0)`,
          }
          const expr = scrollMap[direction]
          if (!expr) return { ok: false, error: `Invalid scroll direction: ${direction}. Use up/down/left/right.` }
          await client.Runtime.evaluate({ expression: expr })
          return { ok: true, data: { direction, px } }
        }

        default:
          return { ok: false, error: `Unknown command: ${cmd.command}. Available: status, tabs, tab, setViewport, screenshot, navigate, click, type, eval, wait, html, text, title, url, back, forward, reload, scroll` }
      }
    } catch (err: any) {
      logError(`[vision] Command '${cmd.command}' failed:`, err?.message || err)
      if (err?.message?.includes('not attached') || err?.message?.includes('ECONNREFUSED') || err?.message?.includes('WebSocket')) {
        // This page's client is dead: the next call makes it again. One that a vision_tab put in its place stays.
        if (sb.client === client) await this.letGo(sb)
      }
      return { ok: false, error: err?.message || 'Command failed' }
    }
  }
}

/** One-time cleanup: remove old CLAUDE.md vision markers from the legacy per-session system. */
export function cleanupLegacyVisionMarkers(
  claudeMdPath: string = path.join(os.homedir(), '.claude', 'CLAUDE.md'),
): void {
  try {
    if (!fs.existsSync(claudeMdPath)) return
    const content = fs.readFileSync(claudeMdPath, 'utf-8')
    const markerRegex = /\n?\n?<!-- VISION-INSTRUCTIONS-START -->[\s\S]*?<!-- VISION-INSTRUCTIONS-END -->\n?/g
    if (markerRegex.test(content)) {
      const cleaned = content.replace(markerRegex, '').trim()
      // Never unlink the user's file -- if the strip empties it, leave it empty.
      fs.writeFileSync(claudeMdPath, cleaned.length === 0 ? '' : cleaned + '\n')
      logInfo('[vision] Cleaned up legacy vision markers from ~/.claude/CLAUDE.md')
    }
  } catch (err: any) {
    logError('[vision] Failed to clean legacy CLAUDE.md markers:', err?.message)
  }
}

// === Public API (global singleton) ===

export function getGlobalManager(): VisionManager | null { return globalManager }

export async function startGlobalVision(
  config: GlobalVisionConfig,
  getWindow: () => BrowserWindow | null,
): Promise<void> {
  if (globalManager) await stopGlobalVision()
  const stops = stopGeneration
  globalConfig = config
  const manager = new VisionManager(config.debugPort, config.browser)
  await manager.start(getWindow)
  if (stopGeneration !== stops) {
    // A Stop, the Vision switch turned off or the quit's end came while the manager
    // was starting. That stop found no manager (it is assigned below), so it could
    // not stop this one: it is stopped here, with its heartbeat timer and its CDP
    // socket, and not kept, with the config the stop cleared left as it is.
    logInfo('[vision] A stop came while vision was starting; the manager is stopped and not kept')
    await manager.stop().catch(() => { /* best-effort */ })
    return
  }
  globalManager = manager
  cleanupLegacyVisionMarkers()
  logInfo(`[vision] Global vision started: lane ${config.debugPort}, MCP port ${getConductorMcpPort()}`)
}

export async function stopGlobalVision(): Promise<void> {
  // First, before any await: a browser start still making ready is overtaken.
  // The number this Stop took is the line between what it ends and what it
  // leaves: a browser made by a start that began before it, which it ends
  // below, and one made by a start that began after it, which it never does
  // (a Start browser pressed while the manager is still stopping).
  const stop = ++startGeneration
  stopGeneration++
  if (globalManager) {
    await globalManager.stop()
    globalManager = null
    logInfo('[vision] Browser automation stopped (MCP server continues running)')
  }
  globalConfig = null
  // Deterministic teardown of the headless browser CCC spawned, so it never
  // survives stop/app-quit (called from before-quit's stopGlobalVision()).
  await endSpawnedBrowserAtStop(stop)
}

/** Told when a session's vision state is torn down: its id, and whether it held a page then. */
type VisionSessionTeardownListener = (sessionId: string, heldPage: boolean) => void
const teardownListeners = new Set<VisionSessionTeardownListener>()

/** 2.1.3-beta.42 (#787): Vision's browser waits for a session holding a page while
 *  that session is at work (vision-switch.ts); the end of the last such session
 *  arms the idle end. The switch listens here (it imports this module, so this
 *  one cannot import it). Returns the way to stop listening. */
export function onVisionSessionTeardown(listener: VisionSessionTeardownListener): () => void {
  teardownListeners.add(listener)
  return () => { teardownListeners.delete(listener) }
}

/** Tear down a session's pinned browser target/context (called on PTY exit). */
export function teardownVisionSession(sessionId: string): void {
  lostPages.delete(sessionId)
  const heldPage = globalManager?.sessionIds().includes(sessionId) ?? false
  globalManager?.teardownSession(sessionId).catch(() => { /* best-effort */ })
  for (const listener of [...teardownListeners]) {
    try { listener(sessionId, heldPage) } catch { /* a listener never stops the teardown */ }
  }
}

/** 2.1.3-beta.42 (#787): the sessions whose page the idle end took, so the next
 *  page command of such a session is told, instead of acting on a blank page.
 *  Cleared by that session's vision_navigate and by its end. */
const lostPages = new Set<string>()

/** The idle end calls this just before it stops the browser: every session that
 *  holds a page now loses it. */
export function rememberPagesLostToIdleEnd(): void {
  for (const id of globalManager?.sessionIds() ?? []) lostPages.add(id)
}

/** Commands that need no page of the session's own: they read the browser, or
 *  set how a page will be drawn. */
const PAGELESS_COMMANDS = new Set(['status', 'tabs', 'setViewport'])

/** What a page command of a session whose page was taken is told (null: go on).
 *  A navigate opens a page again and clears it. */
export function pageLostWords(sessionId: string | null, command: string): string | null {
  if (!sessionId || !lostPages.has(sessionId)) return null
  if (command === 'navigate') { lostPages.delete(sessionId); return null }
  if (PAGELESS_COMMANDS.has(command)) return null
  return visionPageGoneWords()
}

/** Why the last browser start could not run its program ("spawn ... ENOENT"),
 *  or null: a first call stops waiting for a browser that was never started. */
let launchProblem: string | null = null
export function visionBrowserLaunchProblem(): string | null { return launchProblem }

export function getGlobalVisionStatus(): { running: boolean; connected: boolean; browser: string; mcpPort: number } {
  if (!globalManager || !globalConfig) {
    return { running: false, connected: false, browser: 'chrome', mcpPort: getConductorMcpPort() }
  }
  return {
    running: true,
    connected: globalManager.isConnected(),
    browser: globalManager.getBrowser(),
    mcpPort: getConductorMcpPort(),
  }
}

export function isGlobalVisionRunning(): boolean { return globalManager !== null }
export function getGlobalVisionConfig(): GlobalVisionConfig | null { return globalConfig }
export function tryReconnectGlobalVision(): void { if (globalManager) globalManager.tryReconnectNow() }

// === Browser launching (unchanged) ===

/** Candidate executable paths per browser. Pure + exported for unit testing —
 *  `platform` is a parameter because process.platform is baked at test runtime,
 *  and `env` likewise because the Windows list is environment-dependent: the
 *  per-user install hangs off %LOCALAPPDATA%, so a win32
 *  list is three entries when that variable is set, two when it is not.
 *
 *  Moved to ./browser-paths so a caller wanting one list of paths does not pull
 *  this module (and conductor-mcp-server -> update-watcher -> app.isPackaged) in
 *  behind it. Re-exported here because existing importers reference it from
 *  vision-manager; the import above is what binds it for THIS module's own use,
 *  which a bare `export ... from` would not do. */
export { getBrowserPaths }

// Any browser the app starts outlives the app unless the app ends it, so the
// app ends it itself: at stop/quit (killSpawnedBrowser) and before any
// relaunch. Two kinds:
// - 'child': the app spawned it (detached + unref'd; macOS and Linux, and
//   Windows when the session helper cannot start it). It is tracked by its
//   ChildProcess. While the child's exit has not been observed (exitCode and
//   signalCode both null) libuv still holds the process, so its pid is still
//   the browser's: it is ended by that pid, with no read-back
//   (vision-browser-owner endOwnChild / endOwnChildSync). Once its exit was
//   observed nothing is done with that pid.
// - 'started' (Windows): the session helper's start mode started it, so it
//   keeps none of the app's handles (startThroughHelper). It is not the app's
//   child, so once it exits its pid can name another process: it is tracked
//   by the pid and creation time the helper reported, and ended only while
//   that pid still has that creation time, never by its pid alone: through
//   the helper's end mode (endHelperPath; vision-browser-owner
//   endStartedBrowserSync at quit, endStartedBrowser at a stop or a
//   relaunch), or, at a stop or a relaunch only, the awaited PowerShell end
//   when no helper can be used. It stays tracked until an end
//   has a definite answer ('ended', or 'left': nothing of it runs). Its pid
//   and creation time are also kept in a record in the user data folder
//   until then (recordStartedBrowser), so a browser this run could not end
//   is ended at the next start (endRecordedVisionBrowser). When the program
//   the helper started exits at once, having handed off to another browser
//   process on the same profile, that one is found by profile and
//   tracked the same way in its place (trackBrowserInItsPlace).
// Browsers left by an earlier run are otherwise found by profile and ended
// only once identified (freeProfileFolder).
interface ChildBrowser {
  kind: 'child'
  child: OwnChild
  pid: number
  /** The number of the start that made it (startGeneration). */
  start: number
}
/** A browser the session helper started, or the one found in its place
 *  (trackBrowserInItsPlace). */
interface StartedBrowser {
  kind: 'started'
  pid: number
  /** Its creation time as vision-browser-owner reads one (ProcessFacts.created):
   *  the one the helper reported, or the one the scan by profile read. */
  created: string
  /** The number of the start that made it (startGeneration); the browser found
   *  in its place has the number of the one it took the place of. */
  start: number
}
type TrackedBrowser = ChildBrowser | StartedBrowser
let spawnedBrowser: TrackedBrowser | null = null

/** Whether a browser start is still wanted. A start takes the next number when
 *  it begins (launchBrowser) and is overtaken once the counter has moved on
 *  from it: a newer start takes the next number, and every stop (stopGlobalVision:
 *  Stop, the Vision switch turned off, the quit) and the quit's own end
 *  (killSpawnedBrowser) moves it on. A start checks after each of its awaits,
 *  because until it has recorded its browser there is nothing for a stop to
 *  end: one that is overtaken starts nothing, or ends the one browser it has
 *  started, and says so with VisionStartCancelledError. */
let startGeneration = 0

/** How many browser starts are running now (launchBrowser, until it ends
 *  however it ends). The heartbeat's relaunch (maybeAutoRelaunchBrowser) does
 *  not begin while one is: Start browser clears the relaunch cooldown, so a
 *  tick of the heartbeat during that start would otherwise begin a relaunch
 *  at once, take a newer number, and cancel the user's own start. */
let startsRunning = 0

/** Moves on at every stop (stopGlobalVision, killSpawnedBrowser) and at no
 *  start, unlike startGeneration: startGlobalVision compares it after
 *  manager.start, since a stop that comes meanwhile cannot see a manager that is
 *  not assigned yet. A browser start that begins meanwhile (the heartbeat's
 *  relaunch, Start browser) must not read as a stop. */
let stopGeneration = 0

/** Set once the app has begun to quit (refuseVisionStartsAtQuit): no browser
 *  start begins from then on. The boot's timers (index.ts startVisionOnce,
 *  1.5 s after the window loads and an 8 s fallback) can fire after the quit's
 *  end has run; a start then takes a number above the quit's, nothing
 *  overtakes it, and it would start a browser nothing ends. */
let quitting = false

/** Called first by the quit (index.ts quitTeardown), before it stops vision and
 *  ends the browser, and by the exits that skip it (hard-exit.ts), before they
 *  end the browser: no start begins after it. The app is on its way out, so
 *  nothing sets it back. */
export function refuseVisionStartsAtQuit(): void { quitting = true }

/** Test seam: the flag outlives a test file otherwise. */
export function _resetVisionQuitForTest(): void { quitting = false }

/** The check for a browser in the place of one that exited at its start
 *  (trackBrowserInItsPlace), while it runs: the browser it is for, and its
 *  answer (the browser it tracked in its place, or null). A Stop that comes
 *  while it runs waits for it (endSpawnedBrowserAtStop). */
let placeCheck: { from: StartedBrowser; answer: Promise<StartedBrowser | null> } | null = null

/** The look START_CHECK_MS after a start through the helper, while its timer
 *  has not fired (lookAtStartedBrowserSoon): the browser it is for, its timer,
 *  and the lane and profile folders its check scans. A Stop that comes
 *  before the timer, once that browser has already exited, runs the look at
 *  once (endSpawnedBrowserAtStop). */
interface PendingLook {
  browser: StartedBrowser
  timer: ReturnType<typeof setTimeout>
  debugPort: number
  profileDirs: string[]
}
let pendingLook: PendingLook | null = null

/** How the owner checks reach the OS. Test seam: _setVisionOwnerPortsForTest. */
let ownerPortsOverride: OwnerPorts | null = null
const ownerPorts = (): OwnerPorts => ownerPortsOverride ?? defaultOwnerPorts()
/** Test seam: inject a fake OS for the owner checks. Pass null to restore. */
export function _setVisionOwnerPortsForTest(ports: OwnerPorts | null): void { ownerPortsOverride = ports }

/** How long the launch waits for the profile folder to come free,
 *  how often it looks, and at most how many times. */
const PROFILE_FREE_WAIT_MS = 5000
const PROFILE_FREE_POLL_MS = 150
const PROFILE_FREE_MAX_POLLS = 40

// ── Heartbeat auto-relaunch (backoff + circuit breaker) ───────────────────
let lastAutoRelaunchAt = 0
let relaunchAttempts = 0
let relaunchDisabled = false
// Give up after this many consecutive relaunches that never restored a
// connection — a browser that keeps dying (bad Chrome, GPU/driver crash, policy
// block) should not be retried forever; the user re-arms it with Start.
const MAX_RELAUNCH_ATTEMPTS = 4
// Exponential backoff between attempts (15s, 30s, 60s, 120s, capped at 5min).
const AUTO_RELAUNCH_BASE_MS = 15_000
const AUTO_RELAUNCH_MAX_MS = 300_000

function relaunchBackoffMs(): number {
  return Math.min(AUTO_RELAUNCH_BASE_MS * 2 ** relaunchAttempts, AUTO_RELAUNCH_MAX_MS)
}

/** The heartbeat found the CDP endpoint dead. While vision is running
 *  (globalConfig set), relaunch OUR browser instead of reconnecting to a corpse
 *  forever — the panel otherwise sticks on "Browser launching…" until the user
 *  manually Stop/Starts.
 *
 *  Resilience: exponential backoff between attempts + a circuit breaker that
 *  DISABLES auto-relaunch after MAX_RELAUNCH_ATTEMPTS consecutive failures, so a
 *  crash-looping browser can never spawn-storm or (with the now non-blocking
 *  kills) churn in the background. The breaker resets when a connection is
 *  restored (resetVisionRelaunchBreaker) or the user presses Start browser.
 *  Returns whether a relaunch was attempted. Exported for tests. */
export function maybeAutoRelaunchBrowser(debugPort: number): boolean {
  const cfg = globalConfig
  if (!cfg || cfg.debugPort !== debugPort) return false
  if (relaunchDisabled) return false
  // A start is still making ready (the user's Start browser, or an earlier
  // relaunch): the tick that finds the browser not answering yet is not a
  // reason to start another, which would cancel it. The next tick looks again.
  if (startsRunning > 0) return false
  const now = Date.now()
  if (now - lastAutoRelaunchAt < relaunchBackoffMs()) return false
  lastAutoRelaunchAt = now
  relaunchAttempts += 1
  if (relaunchAttempts > MAX_RELAUNCH_ATTEMPTS) {
    relaunchDisabled = true
    logInfo(`[vision] Browser of lane ${debugPort} keeps dying after ${MAX_RELAUNCH_ATTEMPTS} attempts — auto-relaunch disabled. Use Start browser in the MCP server row's menu in Services to retry.`)
    return false
  }
  logInfo(`[vision] Browser of lane ${debugPort} gone — auto-relaunching (attempt ${relaunchAttempts}/${MAX_RELAUNCH_ATTEMPTS})`)
  // launchBrowser is async (it awaits the previous-browser kill); fire-and-forget
  // from the heartbeat — a launch error just means the next tick retries. A
  // relaunch a Stop or a quit overtakes (VisionStartCancelledError) started
  // nothing, and the next tick finds vision stopped.
  void launchBrowser(cfg.browser, cfg.debugPort, cfg.url, cfg.headless !== false)
    .catch((err) => logInfo(err instanceof VisionStartCancelledError
      ? `[vision] Auto-relaunch cancelled: ${err.message}`
      : `[vision] Auto-relaunch failed (heartbeat will retry): ${(err as Error)?.message ?? err}`))
  return true
}

/** Re-arm auto-relaunch: called when a connection is restored (success) or the
 *  user manually Starts vision. Clears the backoff + circuit breaker. */
export function resetVisionRelaunchBreaker(): void {
  lastAutoRelaunchAt = 0
  relaunchAttempts = 0
  relaunchDisabled = false
}

/** Test seam: clear the auto-relaunch cooldown + breaker. */
export function _resetAutoRelaunchForTest(): void { resetVisionRelaunchBreaker() }

/** Test seam: clear ONLY the backoff timer (keep the attempt count) so a test
 *  can drive consecutive attempts and exercise the circuit breaker. */
export function _clearRelaunchCooldownForTest(): void { lastAutoRelaunchAt = 0 }

/** Before a launch, end the app's vision browsers left from an earlier run and
 *  wait for the PROFILE folder to be free, so the new browser does not hand off
 *  to one that holds it (after a crash the leftover can hold the profile, and
 *  the new browser then exits at once). The port is the system's to give, so
 *  whatever holds another port does not matter.
 *
 *  The leftovers are found by profile, whether or not they listen: main
 *  browser processes whose command line names this lane's profile folder
 *  (`chrome-debug-<lane>` or `edge-debug-<lane>`: the executable may fall back
 *  to the other browser) and a debug port of 0 or of the lane's number, one
 *  filtered OS query.
 *  Each is ended only once identified, through the verified path (the kill
 *  re-reads its creation time).
 *
 *  Fast path (P3.16a round 2, Q5): neither profile folder locked (a browser
 *  holds its profile's lock for as long as it runs) means no leftover can be
 *  there: no process query, no further work. Otherwise the query runs, and the
 *  ended leftovers and the folder get PROFILE_FREE_WAIT_MS; a folder still in use
 *  after that stops the launch with VisionPortHeldError. Round 2 (Q4): a query
 *  that fails or times out identifies nothing, so nothing is ended.
 *
 *  A folder that reads held:
 *  - on Windows stops the launch whatever the query answered: the lock is the
 *    browser's open file, so something runs in that folder, and a new browser
 *    would hand off to it;
 *  - on macOS and Linux stops it only while ended leftovers wind down or when
 *    the query gave no answer: the lock there names a pid, which after a crash
 *    can be any program's, and must not stop a start for good.
 *  A lock that cannot be read stops the launch only when the query gave no
 *  answer.
 *
 *  First of all, a browser the session helper started that the record names
 *  is ended by its recorded pid and creation time, through the helper's end
 *  mode alone (endRecordedVisionBrowser); the scan by profile is the second
 *  step, for what was not recorded. */
async function freeProfileFolder(debugPort: number, tmpDir: string, profileDir: string, stillWanted: () => boolean = () => true): Promise<void> {
  await endRecordedVisionBrowser()
  const ports = ownerPorts()
  const profileDirs = visionProfileDirs(debugPort, tmpDir)
  const locks = (): ProfileLockState[] => profileDirs.map((d) => profileLockState(d, ports))
  if (locks().every((s) => s === 'free')) return
  const found = await scanAppVisionBrowsers(debugPort, profileDirs, ports)
  const answered = found !== null
  if (!answered) logInfo(`[vision] The check of the browsers of lane ${debugPort} did not answer; nothing is ended`)
  const leftovers = found ?? []
  for (const facts of leftovers) {
    // One found before a newer start began can be that start's own browser by now.
    if (!stillWanted()) throw startOvertaken('while the profile folder was freed')
    logInfo(`[vision] Ending the app's vision browser left from an earlier run (pid ${facts.pid}) of lane ${debugPort}`)
    await endVerified(facts, ports)
  }
  const deadline = Date.now() + PROFILE_FREE_WAIT_MS
  let leftoversRunning = leftovers.length > 0
  for (let polls = 0; ; polls++) {
    // A start overtaken while it waits ends here, with the cancel, not after the
    // wait with a folder held by the browser of the start that overtook it.
    if (!stillWanted()) throw startOvertaken('while the profile folder was freed')
    if (leftoversRunning) leftoversRunning = await anyStillRunning(leftovers, ports)
    const states = locks()
    const heldCounts = ports.platform === 'win32' || leftovers.length > 0 || !answered
    const lockHeld = heldCounts && states.some((s) => s === 'held' || (!answered && s === 'unknown'))
    const profileHeld = leftoversRunning || lockHeld
    if (!profileHeld) return
    if (polls >= PROFILE_FREE_MAX_POLLS || Date.now() >= deadline) {
      const err = new VisionPortHeldError(profileDirs.find((_, i) => states[i] !== 'free') ?? profileDir)
      logInfo(`[vision] Not launching: ${err.message}`)
      throw err
    }
    await ports.sleep(PROFILE_FREE_POLL_MS)
  }
}

/** The profile folders the app's vision browser on `debugPort` may use: the
 *  launch's own, and the other browser's, since the executable may fall back
 *  to the other browser; off Windows also those of the same names in the app's
 *  data folder. */
function visionProfileDirs(debugPort: number, tmpDir: string): string[] {
  const roots = ownerPorts().platform === 'win32' ? [tmpDir] : [tmpDir, getDataDirectory()]
  return roots.flatMap((root) => (['chrome', 'edge'] as const).map((b) => path.join(root, `${b}-debug-${debugPort}`)))
}

/** The folder the start uses: `inTemp`, except on macOS and Linux where that one is not
 *  this account's alone (vision-profile-dir.ts). */
async function usableProfileDir(inTemp: string): Promise<string> {
  if (ownerPorts().platform === 'win32') return inTemp
  const elsewhere = path.join(getDataDirectory(), path.basename(inTemp))
  const dir = await ownProfileDir(inTemp, elsewhere)
  if (dir !== inTemp) logInfo(`[vision] ${inTemp} is not a folder of this account; the browser's profile folder is ${dir}`)
  return dir
}

/** P3.16a round 2 (Q4, Q5): a profile folder's lock as the OS reads it; any
 *  failure, or no way to read it, is 'unknown'. */
function profileLockState(dir: string, ports: OwnerPorts): ProfileLockState {
  try { return ports.profileLock?.(dir) ?? 'unknown' } catch { return 'unknown' }
}

/** Whether any of `ended` still runs: the same pid with the same creation time. */
async function anyStillRunning(ended: ProcessFacts[], ports: OwnerPorts): Promise<boolean> {
  for (const f of ended) {
    const now = await factsOfPid(f.pid, ports)
    if (now && now.created === f.created) return true
  }
  return false
}

/** Awaited counterpart to killSpawnedBrowser, used on the launch/relaunch path
 *  so the previous browser is gone (its profile folder free) before the next
 *  start. Two kinds (TrackedBrowser):
 *  - the app's own child: while its exit has not been observed it is ended
 *    (on Windows through its own kill, its process handle, P3.16a round 2,
 *    Q5; elsewhere by its process group), and its exit is awaited (bounded);
 *    once observed, nothing;
 *  - a browser the session helper started, or the one found in its place
 *    (trackBrowserInItsPlace): ended through the awaited end that checks its
 *    pid and creation time (endTrackedStartedBrowser), with no wait for an
 *    exit. A relaunch does not wait for a check for one in its place that is
 *    still running: the scan by profile just before the start (freeProfileFolder)
 *    ends one that runs. When that end cannot tell, the start that follows
 *    replaces it as the tracked browser, and the steps just before that start
 *    (freeProfileFolder: its record, then the scan by profile) end it if it still
 *    runs. */
async function killSpawnedBrowserForRelaunch(): Promise<void> {
  const t = spawnedBrowser
  if (!t) return
  if (t.kind === 'started') {
    if ((await endTrackedStartedBrowser(t)).answer === 'ended') logInfo(`[vision] Ended the previous app-started browser (pid ${t.pid}) before relaunch`)
    return
  }
  spawnedBrowser = null
  if (await endOwnChild(t.child, ownerPorts())) {
    logInfo(`[vision] Ended the previous app-started browser (pid ${t.pid}) before relaunch`)
  }
}

/** End a browser the session helper started, or the one found in its place
 *  (trackBrowserInItsPlace), awaited (a stop and a relaunch), so the check
 *  holds up nothing: only while its pid still has the creation time the
 *  helper reported or the scan read (vision-browser-owner endStartedBrowser,
 *  through the helper's end mode, or the PowerShell end when no helper can
 *  be used). It stays tracked until that has answered, so an exit that
 *  comes first (killSpawnedBrowser, synchronous) still ends it. A definite
 *  answer ('ended', or 'left': nothing of it runs) stops tracking it and
 *  removes its record. One that cannot tell keeps it tracked and recorded,
 *  with one line in the log that says why: after a stop until the next end,
 *  at quit at the latest; at a relaunch the next start replaces it (see
 *  killSpawnedBrowserForRelaunch). Never throws. */
async function endTrackedStartedBrowser(t: StartedBrowser): Promise<EndResult> {
  const result = await endStartedBrowser({ pid: t.pid, created: t.created }, endHelperPath(), ownerPorts())
  if (result.answer === 'unknown') {
    logInfo(`[vision] Could not check the app-started browser (pid ${t.pid}), so it was not ended (${result.reason}); it is checked again at the next end`)
    return result
  }
  if (spawnedBrowser === t) spawnedBrowser = null
  forgetStartedBrowser(t)
  return result
}

/** Stop (stopGlobalVision): the app's own child is ended as at quit
 *  (killSpawnedBrowser, today's synchronous end); a browser the helper
 *  started, or the one found in its place, through the awaited end, so that
 *  check does not hold up the main process.
 *
 *  A Stop that comes while the check for a browser in the place of the
 *  tracked one runs (placeCheck, a few seconds after a start) first waits
 *  for that check's answer, bounded by the scan's own time limit, and then
 *  ends the browser it tracked in its place. Without that wait the Stop
 *  would find the first browser gone and stop tracking it, the check's
 *  answer would then be dropped, and the browser in its place would run on
 *  past the quit. It waits only for a check that is for
 *  the browser tracked when the Stop came, and then ends only the browser
 *  that check tracked. So a Stop after a relaunch ends the new browser at
 *  once, without waiting for an older check, and no check's answer makes a
 *  Stop end a browser a later launch started.
 *
 *  A Stop that comes before that look (in the first START_CHECK_MS after a
 *  start, pendingLook), when the browser the helper started has already
 *  exited, runs the look at once instead of at its timer, and then waits for
 *  its check the same way. Without that the Stop would find that browser
 *  gone and stop tracking it, the look would then do nothing, and the
 *  browser in its place would run on untracked. One whose pid still runs is
 *  ended as before, and its look still comes at its time. */
async function endSpawnedBrowserAtStop(stop: number): Promise<void> {
  const first = spawnedBrowser
  // A browser made by a start that began after this Stop (a number above its
  // own) is wanted: it is left, whatever the Stop's own manager was doing.
  if (!first || first.start > stop) return
  if (first.kind === 'child') {
    // As at quit, but with no move of the counter (killSpawnedBrowser moves it):
    // no start that began after this Stop is cancelled by the end of this one.
    spawnedBrowser = null
    if (endOwnChildSync(first.child, ownerPorts())) logInfo(`[vision] Ended the app-started browser (pid ${first.pid})`)
    return
  }
  const look = pendingLook
  if (look && look.browser === first && startedBrowserGone(first)) {
    clearTimeout(look.timer)
    lookAtStartedBrowser(look)
  }
  let t: StartedBrowser = first
  const check = placeCheck
  if (check && check.from === first) {
    const inItsPlace = await check.answer
    if (!inItsPlace) return
    t = inItsPlace
  }
  if ((await endTrackedStartedBrowser(t)).answer === 'ended') logInfo(`[vision] Ended the app-started browser (pid ${t.pid})`)
}

/**
 * End the browser tree the app started, if any, synchronously (quit, and the
 * update install and SIGTERM exits through hard-exit.ts: the process may exit
 * before an awaited kill runs). Two kinds (TrackedBrowser):
 * - the app's own child: while its exit has not been observed it is ended by
 *   its pid (Windows: taskkill /T /F, bounded; Linux and macOS: its process
 *   group, SIGTERM then SIGKILL after a short bounded wait), with no
 *   read-back. Once its exit was observed nothing is done with that pid;
 * - a browser the session helper started (Windows), or the one found in its
 *   place (trackBrowserInItsPlace): its tree is ended only while its pid
 *   still has the creation time the helper reported or the scan read,
 *   checked at that moment, never by its pid alone (endStartedBrowserSync:
 *   nothing run when no process has the pid; else the helper's end mode, a few
 *   milliseconds, a second more at most when an end fails (protocol 15),
 *   bounded by HELPER_END_TIMEOUT_MS). With no helper that can be used
 *   (endHelperPath) nothing is run and nothing waits: the PowerShell end
 *   would wait on WMI, which a sign-in that may not read it does until its
 *   bound, and then end nothing (#329). A definite answer removes its
 *   record; one that cannot tell is logged with its reason and keeps the
 *   record, so the next start ends it (endRecordedVisionBrowser).
 * Safe to call repeatedly; clears the tracked browser.
 */
export function killSpawnedBrowser(): void {
  // The quit's end: a browser start still making ready is overtaken too.
  startGeneration++
  stopGeneration++
  const t = spawnedBrowser
  spawnedBrowser = null
  if (!t) return
  const ports = ownerPorts()
  if (t.kind === 'child') {
    if (endOwnChildSync(t.child, ports)) logInfo(`[vision] Ended the app-started browser (pid ${t.pid})`)
    return
  }
  const result = endStartedBrowserSync({ pid: t.pid, created: t.created }, endHelperPath(), ports)
  if (result.answer === 'unknown') {
    logInfo(`[vision] Could not check the app-started browser (pid ${t.pid}) at exit, so it was not ended (${result.reason}); the next start ends it if it still runs`)
    return
  }
  if (result.answer === 'ended') logInfo(`[vision] Ended the app-started browser (pid ${t.pid})`)
  forgetStartedBrowser(t)
}

/** How long after a start through the helper the app looks once whether the
 *  browser still runs. */
const START_CHECK_MS = 2000

/**
 * One look, START_CHECK_MS after a start through the helper, at whether the
 * browser still runs. A browser that hands off to another one exits at once;
 * the spawn path logs every exit of its child, and this tells the same for a
 * browser that is not the app's child. One that has already exited (no
 * process has its pid: a definite answer, read without starting a program)
 * is logged, and the browser that took its place, if one did, is tracked
 * instead (trackBrowserInItsPlace). That check is kept in placeCheck while
 * it runs, so a Stop that comes meanwhile waits for it. Nothing is logged
 * while the browser runs. The timer never holds the app open. Until it
 * fires the look is kept in pendingLook, so a Stop that comes first, once
 * the browser has exited, runs it at once (endSpawnedBrowserAtStop).
 */
function lookAtStartedBrowserSoon(t: StartedBrowser, debugPort: number, profileDirs: string[]): void {
  // A look still pending for an earlier start is replaced here; when its
  // timer fires it finds its browser no longer tracked and does nothing.
  const look: PendingLook = { browser: t, debugPort, profileDirs, timer: setTimeout(() => lookAtStartedBrowser(look), START_CHECK_MS) }
  if (typeof look.timer.unref === 'function') look.timer.unref()
  pendingLook = look
}

/** The look itself, run by its timer, or at once by a Stop that comes first
 *  (endSpawnedBrowserAtStop). It is no longer pending once it runs. */
function lookAtStartedBrowser(look: PendingLook): void {
  if (pendingLook === look) pendingLook = null
  const t = look.browser
  if (spawnedBrowser !== t) return
  if (!startedBrowserGone(t)) return
  logInfo(`[vision] The vision browser (pid ${t.pid}) exited within ${START_CHECK_MS / 1000} s of its start`)
  const check = { from: t, answer: trackBrowserInItsPlace(t, look.debugPort, look.profileDirs) }
  placeCheck = check
  void check.answer.then(() => { if (placeCheck === check) placeCheck = null })
}

/** Whether no process has the pid of a browser the helper started: a
 *  definite answer, read without starting a program. Any failure to tell is
 *  false: it may still run. */
function startedBrowserGone(t: StartedBrowser): boolean {
  try { return ownerPorts().pidGone?.(t.pid) === true } catch { return false }
}

/**
 * The browser the helper started has exited within START_CHECK_MS. On
 * Windows the program started can hand off to another browser process on
 * the same lane and profile and exit, and that process is the app's
 * vision browser from then on: on the 2.1.3-beta.21 smoke Edge pid 9228
 * exited within 2 s and pid 8740 ran on in its place, past the quit.
 * It is found the way a launch finds one an earlier run
 * left (scanAppVisionBrowsers): a main browser process whose command line
 * names a debug-port argument of 0 or of the lane's number and one of this lane's profile folders. The user's
 * own browser never names those, so it is never found here. Exactly one
 * found is tracked in its place, by the pid and creation time the check
 * read, and ended as the one the helper started would have been: only while
 * that pid still has that creation time (at quit through the helper's end
 * mode, killSpawnedBrowser). Its record replaces the first one's, so the
 * next start ends it if this run cannot. None found, more than one, or a
 * check that did not answer leaves nothing tracked, as before, and the next
 * launch's scan by profile ends what runs.
 *
 * The first browser stays tracked until the check answers (the check runs
 * from the look, START_CHECK_MS after the start or at once at a Stop that
 * comes before then, for about 1 s up to the scan's time limit), and the
 * answer is used only while it still is:
 * - a Stop that comes while the check runs waits for the answer, then ends
 *   the browser tracked in its place (endSpawnedBrowserAtStop); a Stop that
 *   comes before the look, once the first browser has exited, runs the look
 *   at once and then does the same;
 * - a relaunch that comes meanwhile ends the first browser (it is gone, so
 *   nothing is run), and its own scan by profile ends the one in its place
 *   (freeProfileFolder); the answer then changes nothing, so it never replaces a
 *   newer browser's tracking;
 * - a quit before the check has answered (from the start on, including the
 *   first START_CHECK_MS: the window-close quit, the update install, a
 *   SIGTERM exit) does NOT end the browser in its place: the quit's end is
 *   synchronous and cannot wait for the scan, so it finds the first browser
 *   gone and stops tracking it. That browser then runs on, debug port open,
 *   until the next launch's scan by profile ends it.
 * Answers the browser tracked in its place, or null. Never throws.
 */
async function trackBrowserInItsPlace(t: StartedBrowser, debugPort: number, profileDirs: string[]): Promise<StartedBrowser | null> {
  let found: ProcessFacts[] | null = null
  try { found = await scanAppVisionBrowsers(debugPort, profileDirs, ownerPorts()) } catch { found = null }
  if (spawnedBrowser !== t) return null
  if (found !== null && found.length === 1) {
    const next: StartedBrowser = { kind: 'started', pid: found[0].pid, created: found[0].created, start: t.start }
    spawnedBrowser = next
    recordStartedBrowser(next)
    logInfo(`[vision] The vision browser that took its place (pid ${next.pid}) of lane ${debugPort} is tracked instead, so a stop or a quit ends it`)
    return next
  }
  spawnedBrowser = null
  forgetStartedBrowser(t)
  if (found === null) {
    logInfo(`[vision] The check for a vision browser in its place of lane ${debugPort} did not answer; none is tracked, and the next launch ends any that runs`)
  } else if (found.length > 1) {
    logInfo(`[vision] ${found.length} vision browsers of lane ${debugPort} run in its place; none is tracked, and the next launch ends them`)
  }
  return null
}

/** How long the session helper's start mode may take. */
const HELPER_START_TIMEOUT_MS = 10_000
/** The most of the helper's answer that is read. */
const HELPER_START_MAX_OUTPUT = 64 * 1024

/** The session helper the installer put beside the app, when it is there.
 *  A start is short-lived, so it runs from there: only a holder, which
 *  outlives the app, needs the per-user copy (session-helper/install.ts). */
function visionHelperPath(): string | null {
  try {
    const p = bundledHelperPath({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath(), platform: 'win32' })
    return fs.existsSync(p) ? p : null
  } catch { return null }
}

/** The one line the helper's start mode prints, read strictly: exactly a pid
 *  and a creation time of digits. Anything else is null. Exported for tests. */
export function parseHelperStart(stdout: string): { pid: number; created: string } | null {
  const line = String(stdout ?? '').trim()
  if (line === '' || /[\r\n]/.test(line)) return null
  let v: unknown
  try { v = JSON.parse(line) } catch { return null }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (Object.keys(o).join(',') !== 'pid,created') return null
  const { pid, created } = o
  if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0 || pid > 0xffffffff) return null
  if (typeof created !== 'string' || !/^\d{1,20}$/.test(created)) return null
  return { pid, created }
}

/**
 * The helper that ends a browser it started (#329): the one beside the app,
 * else the per-user copy the session helper put in place and checked this
 * run, its SHA-256 read again now (session-helper/install.ts
 * checkedHelperCopySync). An uninstall for all users can remove the one
 * beside the app while the app still runs. Null when neither can be used.
 */
function endHelperPath(): string | null {
  return visionHelperPath() ?? checkedHelperCopySync()
}

// ── The record of the browser the helper started (#329) ───────────────────
// One file in this instance's data folder (startedRecordPath),
// `vision-started.json`, holds the pid and creation time the helper reported,
// written when the browser starts and removed once an end has a definite
// answer. A browser this run could not end (an end that could not tell, or an
// app ended from outside) is then ended at the next start, and before each
// launch, by that pid and creation time through the helper's end mode alone:
// never by its pid alone, and with no PowerShell and no WMI, which a sign-in
// that may not read WMI cannot use.

const STARTED_RECORD = 'vision-started.json'
/** A record is one short line; a larger file is not one. */
const STARTED_RECORD_MAX_BYTES = 256

type StartedRecord = { pid: number; created: string }

/**
 * Where this instance keeps the record: the user data folder for an
 * installed app; an E2E or dev run's own data root otherwise, by the rule in
 * dev-data-root.ts devDataRoot (through session-helper/install.ts
 * instanceRecordPath, as app-run.json is placed). A dev run shares the user
 * data folder with an installed app on the same computer
 * (docs/dev-alongside-prod.md), and must never end that app's browser. A root
 * that is not absolute gives no record at all. Null when there is no folder
 * to use.
 */
function startedRecordPath(): string | null {
  try {
    return instanceRecordPath(STARTED_RECORD, { isPackaged: app.isPackaged, userData: () => app.getPath('userData') })
  } catch { return null }
}

/** Write the record of `t`: the whole file or none (atomic), owner-only where
 *  the OS has file modes (the user data folder is the user's own on
 *  Windows). A write that fails is logged; the launch goes on. */
function recordStartedBrowser(t: StartedRecord): void {
  const file = startedRecordPath()
  if (!file) return
  try {
    atomicWriteFileSync(file, `${JSON.stringify({ pid: t.pid, created: t.created })}\n`, { mode: 0o600 })
  } catch (err) {
    logInfo(`[vision] The record of the vision browser (pid ${t.pid}) could not be written: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/** The record as it is: none, one that does not read ('bad': not a plain
 *  file, too large, or not exactly a pid and a creation time of digits), or
 *  the browser it names. Reads only. */
function readStartedRecord(file: string): StartedRecord | 'bad' | null {
  let st: fs.Stats
  try { st = fs.lstatSync(file) } catch { return null }
  if (!st.isFile() || st.size > STARTED_RECORD_MAX_BYTES) return 'bad'
  try { return parseHelperStart(fs.readFileSync(file, 'utf8')) ?? 'bad' } catch { return 'bad' }
}

/** Remove the record: true when it is gone now, false when it could not be
 *  removed (a folder in its place, say; tried again at the next start). */
function removeStartedRecord(file: string): boolean {
  try { fs.unlinkSync(file); return true } catch (err) { return (err as NodeJS.ErrnoException | null)?.code === 'ENOENT' }
}

/** Remove the record once `t` has a definite end, unless it names another
 *  browser by then (a later start writes its own). */
function forgetStartedBrowser(t: StartedRecord): void {
  const file = startedRecordPath()
  if (!file) return
  const now = readStartedRecord(file)
  if (now === null) return
  if (now !== 'bad' && (now.pid !== t.pid || now.created !== t.created)) return
  removeStartedRecord(file)
}

/** One end of the recorded browser at a time: the start-up's and a launch's share it. */
let recordedEnd: Promise<void> | null = null

/**
 * End the vision browser the record names (Windows): at start-up (index.ts)
 * and before each launch's scan by profile (freeProfileFolder). Only while its
 * pid still has the recorded creation time, through the helper's end mode
 * alone (endThroughHelper, with the helper endHelperPath picks): never by its
 * pid alone, and with no PowerShell. A definite answer removes the record;
 * one that cannot tell (no helper to use, or an end that failed) keeps it
 * for the next try, with one line in the log that says why. A record that
 * does not read is removed and ends nothing. Elsewhere than Windows, and with
 * no record, nothing is done. Never throws.
 */
export function endRecordedVisionBrowser(): Promise<void> {
  if (!recordedEnd) {
    const run = endRecordedBrowser().catch(() => { /* never throws; nothing more to do */ })
    recordedEnd = run
    void run.finally(() => { if (recordedEnd === run) recordedEnd = null })
  }
  return recordedEnd
}

async function endRecordedBrowser(): Promise<void> {
  const ports = ownerPorts()
  if (ports.platform !== 'win32') return
  const file = startedRecordPath()
  if (!file) return
  const rec = readStartedRecord(file)
  if (rec === null) return
  if (rec === 'bad') {
    const removed = removeStartedRecord(file)
    logInfo(`[vision] The record of the vision browser an earlier start left could not be read; ${removed ? 'it was removed' : 'it could not be removed'} and nothing was ended`)
    return
  }
  const result = await endThroughHelper(rec, endHelperPath(), ports)
  if (result.answer === 'unknown') {
    logInfo(`[vision] Could not check the vision browser an earlier start recorded (pid ${rec.pid}), so it was not ended (${result.reason}); its record is kept for the next try`)
    return
  }
  if (result.answer === 'ended') logInfo(`[vision] Ended the vision browser an earlier start recorded (pid ${rec.pid}), by its pid and start time`)
  forgetStartedBrowser(rec)
}

/**
 * Windows: start the browser through the session helper's start mode
 * (`aicc-helper start`), which passes on none of the app's handles. A browser
 * the app spawns itself inherits every handle the app lets a child inherit,
 * and keeps each for as long as it runs, after the app has ended too. The
 * helper is given the browser by its full path, its arguments unchanged, and
 * the browser's own folder to run in, so it keeps no folder of the app's open
 * either. Resolves the pid and creation time the helper reports, or null
 * after one log line saying why the helper was not used: no helper in this
 * install, a browser named by a bare name (found on PATH, which the helper
 * never searches), or a start that started nothing (helperStartedNothing; a
 * helper Windows could not load is logged by its status, in hex). On null the
 * launch is the plain spawn, as before. A start that may have started the
 * browser without saying so (a timeout, a crash, an answer that cannot be
 * read) is not followed by a second one: a second browser on the same profile
 * would hand off to the first and exit, and the first would run untracked.
 * That rejects, after one log line; the next launch's scan by profile
 * (freeProfileFolder) ends the browser if it runs. Elsewhere than Windows: null,
 * with nothing logged.
 */
async function startThroughHelper(executable: string, args: string[], headless: boolean): Promise<{ pid: number; created: string } | null> {
  if (ownerPorts().platform !== 'win32') return null
  const helper = visionHelperPath()
  if (!helper) {
    logInfo('[vision] The session helper is not in this install; the vision browser is started directly')
    return null
  }
  if (!/^[A-Za-z]:[\\/]/.test(executable)) {
    logInfo(`[vision] The browser is named without a full path (${executable}); it is started directly`)
    return null
  }
  const helperArgs = ['start', ...(headless ? ['--hide'] : []), '--cwd', path.win32.dirname(executable), '--', executable, ...args]
  return new Promise((resolve, reject) => {
    const startedNothing = (why: string) => {
      logInfo(`[vision] The session helper could not start the vision browser (${cleanLogHead(why, 300)}); it is started directly`)
      resolve(null)
    }
    // The helper never ran, so Node's message ("Command failed: <helper> start
    // ...") says nothing about why; the status Windows gave does.
    const notLoaded = (status: number) => {
      logInfo(`[vision] Windows could not load the session helper (status ${'0x' + status.toString(16).toUpperCase()}); the vision browser is started directly`)
      resolve(null)
    }
    const noAnswer = (why: string) => {
      logInfo(`[vision] The session helper did not say whether it started the vision browser (${cleanLogHead(why, 300)}); it is not started again, and the next launch ends it if it runs`)
      reject(new Error('the session helper did not say whether it started the vision browser; vision was not started'))
    }
    try {
      execFile(helper, helperArgs, { windowsHide: true, timeout: HELPER_START_TIMEOUT_MS, maxBuffer: HELPER_START_MAX_OUTPUT, encoding: 'utf8' }, (err, stdout, stderr) => {
        if (err) {
          const status = (err as { code?: unknown }).code
          if (helperStartedNothing(err) && typeof status === 'number' && HELPER_NOT_LOADED.has(status)) return notLoaded(status)
          // Node's message for a program that failed holds its whole command line, the start address with it: the status stands for it.
          const said = err instanceof Error ? err.message : String(err)
          const why = String(stderr ?? '').trim()
            || ((err as { killed?: unknown }).killed === true ? `no answer within ${HELPER_START_TIMEOUT_MS / 1000} s` : '')
            || (said.startsWith('Command failed') ? `Command failed, exit status ${String(status)}` : said)
          return helperStartedNothing(err) ? startedNothing(why) : noAnswer(why)
        }
        const started = parseHelperStart(String(stdout ?? ''))
        if (!started) return noAnswer('its answer could not be read')
        resolve(started)
      })
    } catch (err) {
      // execFile threw before the helper ran.
      startedNothing(err instanceof Error ? err.message : String(err))
    }
  })
}

/**
 * The exit statuses Windows ends a program with when it cannot load it, before
 * any of the program's own code runs, as Node reports them (unsigned): a DLL
 * it needs is missing (0xC0000135, as for a helper built before 2.1.3-beta.8
 * on a PC without the Visual C++ runtime), a DLL lacks a function it needs
 * (0xC0000139), a file is not a program this Windows can run (0xC000007B), or
 * a DLL failed to start (0xC0000142).
 */
const HELPER_NOT_LOADED = new Set([3221225781, 3221225785, 3221225595, 3221225794])

/**
 * Whether a helper start that failed started nothing, so the plain spawn may
 * follow: the helper exited 1 (it refused the program, or the start failed:
 * by its contract nothing is left running) or 2 (a command line it could not
 * read), Windows could not load it (HELPER_NOT_LOADED: none of its code ran),
 * or the helper itself never ran (its own start failed, a `spawn` error).
 * Anything else (killed at the timeout, ended by a signal, an answer over the
 * size bound, another exit status) can come after the browser has started.
 */
function helperStartedNothing(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: unknown; killed?: unknown; signal?: unknown; syscall?: unknown }
  if (e.killed === true || (e.signal !== null && e.signal !== undefined)) return false
  if (e.code === 1 || e.code === 2) return true
  if (typeof e.code === 'number' && HELPER_NOT_LOADED.has(e.code)) return true
  return typeof e.code === 'string' && typeof e.syscall === 'string' && e.syscall.startsWith('spawn')
}

/**
 * Build the browser launch args. Pure + exported for unit testing.
 *
 * P2.7: bind the CDP debug port to loopback (`--remote-debugging-address=
 * 127.0.0.1`) so the DevTools endpoint is never reachable from other hosts —
 * defense-in-depth rather than relying on Chrome's default-localhost behaviour.
 */
export function buildBrowserLaunchArgs(
  profileDir: string,
  headless: boolean,
  url?: string,
): string[] {
  const args = [
    // The system picks the port; the browser writes it in the profile folder.
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profileDir}`,
    // Automation hygiene: skip Chrome's first-run flow (it creates/repairs the
    // desktop + Start-menu shortcuts — on a OneDrive-synced Desktop that makes the
    // "Google Chrome" icon's sync-overlay flicker), and never prompt to become the
    // default browser. The debug profile is fresh each time, so first-run would
    // otherwise fire on every launch.
    '--no-first-run',
    '--no-default-browser-check',
  ]
  // --window-position offscreen is belt-and-braces: `--headless=new` is meant to
  // be windowless, but on Windows it can still flash/leak a blank window. Parking
  // it at -32000,-32000 means the user never sees it even if that happens.
  if (headless) args.push('--headless=new', '--disable-gpu', '--window-position=-32000,-32000')
  // A start address that is no web page is left out.
  if (url && isAgentBrowserAddress(url)) args.push(url)
  return args
}

/** The end of a start that a stop, a quit or a newer start has overtaken,
 *  found after one of its awaits (startGeneration): it goes no further. */
function startOvertaken(where: string): VisionStartCancelledError {
  logInfo(`[vision] The browser start was overtaken ${where}; the browser is not started`)
  return new VisionStartCancelledError()
}

/** A start that was overtaken after the session helper had started its
 *  browser: end that one browser, and no other, by the pid and creation time
 *  the helper reported (the same end a stop makes, endStartedBrowser).
 *
 *  It is recorded BEFORE the awaited end, so an exit in the middle of the end
 *  (the quit that overtook the start) leaves the record that
 *  endRecordedVisionBrowser reads at the next start-up, and a definite answer
 *  removes it. One that cannot tell is tracked and recorded as any started
 *  browser is, so the quit or the next start ends it. Both are left undone
 *  when the browser of a NEWER start is tracked already (a start number above
 *  this one's): that one is the wanted browser, and its record is the one that
 *  stands. An older tracked browser (one whose own end could not tell either)
 *  is replaced: one browser is tracked at a time, and the next launch's scan by
 *  profile ends the other if it still runs. A definite answer removes this
 *  browser's record and writes again the record of the browser still tracked,
 *  which this one's record had replaced. Never throws. */
async function endBrowserOfOvertakenStart(started: { pid: number; created: string }, mine: number): Promise<void> {
  const browser: StartedBrowser = { kind: 'started', pid: started.pid, created: started.created, start: mine }
  const newerTracked = (): boolean => spawnedBrowser !== null && spawnedBrowser.start > mine
  if (!newerTracked()) recordStartedBrowser(browser)
  const result = await endStartedBrowser(started, endHelperPath(), ownerPorts())
  if (result.answer === 'unknown') {
    logInfo(`[vision] Could not check the browser (pid ${started.pid}) whose start was overtaken, so it was not ended (${result.reason}); it is checked again at the next end`)
    if (!newerTracked()) {
      spawnedBrowser = browser
      recordStartedBrowser(browser)
    }
    return
  }
  if (result.answer === 'ended') logInfo(`[vision] Ended the browser (pid ${started.pid}) whose start was overtaken`)
  forgetStartedBrowser(browser)
  // The record above was this browser's, written over the one of a tracked browser that is not newer; that browser is still tracked, and
  // a quit whose own end cannot tell, or an exit, would leave nothing for the next start-up to end it by. Its record is written again.
  if (spawnedBrowser?.kind === 'started') recordStartedBrowser(spawnedBrowser)
}

/** A browser start, from the line that takes its number to the line that ends it,
 *  however it ends. The heartbeat's relaunch does not begin while one runs
 *  (maybeAutoRelaunchBrowser), so it never overtakes a start that is still
 *  making ready. */
export async function launchBrowser(browser: 'chrome' | 'edge', debugPort: number, url?: string, headless: boolean = true): Promise<{ pid: number; command: string }> {
  if (quitting) throw startOvertaken('after the app began to quit')
  const mine = ++startGeneration
  startsRunning++
  try {
    return await runStart(mine, browser, debugPort, url, headless)
  } finally {
    startsRunning--
  }
}

async function runStart(mine: number, browser: 'chrome' | 'edge', debugPort: number, url: string | undefined, headless: boolean): Promise<{ pid: number; command: string }> {
  launchProblem = null
  const tmpDir = visionTmpDir()
  const profileDir = path.join(tmpDir, `${browser}-debug-${debugPort}`)
  // Relaunch path: end the previous app-started browser first (the app's own
  // child while its exit is not observed, or one the session helper started
  // while its pid has its creation time), so browsers never stack up (the
  // --user-data-dir singleton means a stale one would also take over the new
  // launch). Then end the app's vision browsers left by an earlier run (found
  // by profile, identified) and wait for the profile folder, or stop with
  // VisionPortHeldError when it stays in use. Both are awaited before the
  // spawn.
  //
  // A stop, a quit or a newer start can land at each of these awaits, before
  // there is a browser of this start to end (startGeneration): each is
  // checked after, and an overtaken start starts nothing.
  await killSpawnedBrowserForRelaunch()
  if (startGeneration !== mine) throw startOvertaken('while the previous browser was ended')
  await freeProfileFolder(debugPort, tmpDir, profileDir, () => startGeneration === mine)
  if (startGeneration !== mine) throw startOvertaken('while the profile folder was freed')
  const userDataDir = await usableProfileDir(profileDir)
  if (startGeneration !== mine) throw startOvertaken('while the profile folder was made ready')
  // The port file of a browser before this one goes before the new one starts.
  try {
    await removeDevtoolsPortFile(userDataDir)
  } catch {
    throw new Error("the vision browser's old port file could not be removed; vision was not started")
  }
  if (startGeneration !== mine) throw startOvertaken('while the old port file was removed')
  startedProfileDirs.set(debugPort, userDataDir)

  const other: 'chrome' | 'edge' = browser === 'edge' ? 'chrome' : 'edge'
  // With no known place holding one: off Windows the browser by its name, in the folders the
  // login shell's PATH and PATH name in full, started by that full path. On Linux the
  // conventional name is `chromium`/`microsoft-edge` (`chrome` exists on no mainstream distro).
  // Nothing is ever started by a bare name.
  const fallback = process.platform === 'darwin'
    ? (browser === 'edge' ? 'Microsoft Edge' : 'Google Chrome')
    : (browser === 'edge' ? 'microsoft-edge' : 'chromium')
  const executable =
    getBrowserPaths(browser).find(p => fs.existsSync(p)) ||
    getBrowserPaths(other).find(p => fs.existsSync(p)) ||
    (process.platform === 'win32'
      ? null
      : await findOnPosixPathAsync(fallback, [keptLoginShellPath(), process.env.PATH].filter(Boolean).join(':')))
  if (startGeneration !== mine) throw startOvertaken('while the browser was looked for')
  if (!executable) throw new Error(NO_BROWSER_WORDS)

  const args = buildBrowserLaunchArgs(userDataDir, headless, url)

  const command = `"${executable}" ${args.join(' ')}`
  // The program, its port and its own profile folder, never the address it opens.
  logInfo(`[vision] Launching browser: "${executable}" --remote-debugging-port=0 --user-data-dir=${userDataDir}`)
  // Windows: through the session helper when it can, so the browser keeps
  // none of the app's handles; it is then tracked by pid and creation time.
  const started = await startThroughHelper(executable, args, headless)
  if (startGeneration !== mine) {
    // The helper may have started the browser already, with nothing yet
    // tracking it: end that one.
    if (started) await endBrowserOfOvertakenStart(started, mine)
    throw startOvertaken('while the session helper started the browser')
  }
  if (started) {
    const tracked: StartedBrowser = { kind: 'started', pid: started.pid, created: started.created, start: mine }
    spawnedBrowser = tracked
    recordStartedBrowser(tracked)
    logInfo(`[vision] The session helper started the vision browser (pid ${started.pid})`)
    lookAtStartedBrowserSoon(tracked, debugPort, visionProfileDirs(debugPort, tmpDir))
    return { pid: started.pid, command }
  }
  const child = spawn(executable, args, { detached: true, stdio: 'ignore', windowsHide: headless })
  child.on('error', (err) => {
    launchProblem = err instanceof Error ? err.message : String(err)
    logInfo(`[vision] Browser launch failed; vision disabled (non-fatal): ${err instanceof Error ? err.message : String(err)}`)
  })
  const spawnedPid = child.pid
  // The pid it was started with, as the helper's start says its own: a reading
  // of the programs left after the app (an e2e app that crashed) ties a
  // browser, or the one it handed over to, to this start. Worded apart from the
  // helper's start and end decisions ("started directly", "session helper"),
  // which a reader of those decisions counts.
  if (spawnedPid) logInfo(`[vision] The app spawned the vision browser (pid ${spawnedPid})`)
  // Say when the browser ends and how: a browser that ends at once (another
  // one holds its profile) reads differently from one that keeps running.
  child.once('exit', (code, signal) => {
    logInfo(`[vision] The vision browser (pid ${spawnedPid ?? 'unknown'}) exited (code ${code ?? 'none'}, signal ${signal ?? 'none'})`)
  })
  child.unref()
  // Track EVERY browser the app spawns (headless or headed) for teardown: it is
  // the app's own detached child, so the app ends it at stop/quit and before a
  // relaunch, by its pid while its exit has not been observed. (A browser the
  // USER opened themselves never comes through here, so it is never tracked.)
  if (spawnedPid) spawnedBrowser = { kind: 'child', child, pid: spawnedPid, start: mine }
  return { pid: child.pid || 0, command }
}
