/**
 * A tab through the session helper on another machine gets its status line,
 * its hook events and its tool calls through its holder (2.1.3-beta.18, plan
 * section 3.2). The helper carries frames only and has no
 * provider branch: what each frame means is the app's, and what of it is kept
 * is the tab's provider's (its launch's keep-lists, ./session-files.ts
 * keepFields).
 *
 * - The status line: the CLI runs the helper's status mode, the holder keeps
 *   the newest and sends it as `status` on the tab's connection (it acked
 *   `status`). The payload is cut to the launch's `statusKeep`, mapped by the
 *   provider (statusLine), and delivered for the tab's own id: never a
 *   session id the payload names. A remote path in it is display text only.
 * - Hook events: the CLI runs the helper's hook mode, the holder queues each
 *   event while no app is attached and sends it as `event` on the tab's
 *   connection (it acked `hooks`). The payload is cut to `hookKeep` and goes
 *   to the session signals module for the tab's id.
 * - Tool calls: the CLI's `conductor` tool server is the helper's relay; each
 *   stream it opens comes as `mcp.open` on the tab's connection (it acked
 *   `mcp`) and is served by the tool host for the tab, with no credential.
 * - The account (2.1.3-beta.19 section 3): every start of
 *   the tab, launch or attach, reads the one host field that names the
 *   account its CLI is signed in as (./host-reads.ts readHostForStart), and
 *   the answer goes to the app's side for the tab's id: its label, and the
 *   source of its weekly bars and extra usage, set again at each start.
 *
 * A dropped link attaches again: the holder sends the newest status once on
 * the new connection's ack and the events it queued meanwhile, and gives the
 * tool streams it kept back. A status or an event whose `seq` this tab has
 * had already is not delivered twice.
 *
 * The tab's end (./session.ts RemoteDriver.ending, once its holder ended, or
 * once the tab let go of a session kept until it is ended, which runs on):
 * the app's hook state for the tab's id goes (`ended`), as a held session's
 * on this computer does, so a Restart, which reuses the tab's id, starts
 * as a tab nothing was heard from, with its lost-event line armed.
 *
 * This file imports nothing of Electron: the app's side comes in as
 * RemoteSignalDeps (ipc/remote-machines-handlers.ts gives it).
 */
import type { HolderConnection } from '../session-helper/connection'
import type { HookEventFrame } from '../session-helper/protocol'
import type { HostAccountRead } from './host-reads'
import { toolsChangedOn, wireToolStreams, type HelperToolLink } from '../session-helper/tool-links'
import type { ProviderId } from '../../shared/providers/ids'
import type { ProviderRemoteLaunch, RemoteAccountUsage, RemoteLaunch, RemoteLaunchOptions, RemoteRunFacts, RemoteStatusLine } from '../providers/types'
import { keepFields } from './session-files'
import { watchKeptScreen } from '../question-watch'
import { limitsTabUp, type LimitsAsker, type LimitsSessionFacts, type LimitsTab } from './machine-limits'
import type { HelperLimitsReport } from '../../shared/helper-limits'

/** What a remote tab's status line, hook events and tool streams need of the app. */
export interface RemoteSignalDeps {
  /** The app serves its tools now: the built-in tools are on and their server is started. */
  toolsServed(): boolean
  /** The app's skills the switches keep from a start now, by folder name. Absent: none. */
  skillsOff?(): readonly string[]
  /** One status line for the tab `appPtyId` (session-signals/helper-status.ts
   *  dispatchHelperStatus: the sanitiser's bounds, then deliverStatus). */
  status(appPtyId: string, line: RemoteStatusLine): void
  /** 2.1.3-beta.42 (#847): what the tab is told of its run at a start (ProviderRemoteLaunch.runFacts). */
  runFacts?(appPtyId: string, facts: RemoteRunFacts): void
  /** A connection of the tab's that passes on its hook events is there, before
   *  the first of them (session-signals/hooks.ts beginHelperHooks). */
  began?(appPtyId: string): void
  /** The tab (closed, restarted, or the app quitting) let go of a session that
   *  runs on: its hook events come no more, until a start attaches again. */
  letGo?(appPtyId: string): void
  /** One hook event of the tab (session-signals/hooks.ts helperHookEvent, its
   *  transcript path kept from the binder). */
  event(appPtyId: string, e: HookEventFrame): void
  /** Serve one tool stream for the tab, as provider `provider`'s session
   *  (conductor-mcp-server.ts recordHeldToolSession, then serveToolStream).
   *  False when it was refused: the link is closed then. `toolsChanged`
   *  (2.1.3-beta.42, PARI42 PR 6, D47): the stream was given back to this run
   *  by a start that attached, whose CLI lists its tools again
   *  (tool-links.ts toolsChangedOn): it is told its list may have changed. */
  serve(appPtyId: string, provider: ProviderId, link: HelperToolLink, opts?: { toolsChanged?: boolean }): boolean
  /** 2.1.3-beta.19 section 3: the account one start of
   *  the tab read on its host, launch or attach (session-signals/helper-status.ts
   *  setHelperAccount: the label through the display gate), and `usage`, the
   *  source of the weekly bars and extra usage: the provider package's
   *  (ProviderRemoteLaunch.accountUsage, this computer's own usage read of
   *  that account), undefined when it gives none, so nothing is looked up.
   *  Absent: the tab names no account. */
  account?(appPtyId: string, read: HostAccountRead, usage: RemoteAccountUsage | undefined, binding?: 'own' | 'folder'): void
  /** 2.1.3-beta.42 (PARI42 PR 8, D15): how the machine's CLI is signed in, as a start read it. Absent: not told. */
  signInMethod?(appPtyId: string, method: 'apiKey' | 'account'): void
  /** 2.1.3-beta.42 (PARI42 PR 8): one answer of the limits read for the tab (./machine-limits.ts, or the field read after an attach
   *  to an older holder, ./host-reads.ts), received at `receivedAt` by this computer's clock (session-signals/helper-status.ts
   *  noteHelperLimits). Absent: not told. */
  limits?(appPtyId: string, report: HelperLimitsReport, receivedAt: number): void
  /** Whether this start of the tab launched its session or attached to one
   *  kept for it, on the machine `machineId` (its did), once its holder
   *  answered (owner, 12 Dec 2026; session-signals/helper-status.ts noteHelperStart:
   *  which account the tab's usage is filed under). Absent: not told. */
  started?(appPtyId: string, kind: 'launch' | 'attach', machineId: string): void
  /** 2.1.3-beta.42 (PARI42 PR 5, D8): the account the tab's own session signed in as after its start, read once on its machine
   *  (./sign-in-notice.ts), and the machine's did: the tab takes it as its account and its launch's (session-signals/helper-status.ts
   *  moveHelperAccount). 'same': it was the account the tab is on, so nothing moved; 'unusable': the tab has no
   *  account record or the read named no label, so nothing moved either (and the tab stays held to agreement). Absent: not told. */
  moved?(appPtyId: string, read: { account: string }, usage: RemoteAccountUsage | undefined, machineId: string): 'moved' | 'same' | 'unusable'
  /** A link of the tab's came back (a connection after its first, of the same
   *  start), and the first status on it is one this tab has not had: its
   *  holder sends the newest status it kept right after the ack, so that one
   *  was made while the link was down, and may be hours old. Told just before
   *  that status, so its windows are held back as an attach's are
   *  (session-signals/helper-status.ts noteHelperRelinked). A kept status
   *  with a seq already seen is dropped and nothing is told. Absent: not told. */
  relinked?(appPtyId: string): void
  /** 2.1.3-beta.42 (PARI42 PR 6, D35): no status line that shows anything came within the wait the provider package names
   *  (ProviderRemoteLaunch.noReadingAfterMs), so nothing will report this tab's allowance: the strip is told once, as a local
   *  tab's is (session-signals/helper-status.ts noteHelperNoReading). Absent: not told. */
  noReading?(appPtyId: string): void
  /** The tab's session is over and its holder ended: its hook state goes
   *  (session-signals/hooks.ts endHelperHooks: the mark that an event was
   *  heard from it, and its lost-event mark). Once per run, before a Restart's run starts.
   *  `runsOn`: the tab only let go of a session kept until it is ended (its
   *  link stayed down, or another connection took it), whose holder runs on
   *  there and which its Reconnect attaches to again; absent or false: its
   *  holder ended. */
  ended(appPtyId: string, runsOn?: boolean): void
}

/** What of a launch its signals are routed by: its keep-lists, and the hook
 *  kinds its CLI's events are named by (2.1.3-beta.25 phase 2; absent: the
 *  holder's defaults, HELPER_HOOK_KINDS). */
type LaunchKeeps = Pick<RemoteLaunch, 'statusKeep' | 'hookKeep' | 'hookKinds'>

/** What one tab's signals are routed by. */
export interface RemoteSignalsOptions {
  appPtyId: string
  provider: ProviderId
  via: ProviderRemoteLaunch
  /** The launch as it went: its keep-lists and hook kinds. */
  launch: LaunchKeeps
  /** The launch names the app's tool server. */
  tools: boolean
  /** The machine the tab runs on (its did), for `started`. */
  machineId?: string
  /** The tab waits for the user to pick a conversation in the CLI's own list: no status line is due until they have, so the wait for
   *  one (noReadingAfterMs) is not armed (a local tab that waits for a pick has no deadline either). */
  waitsForUser?: boolean
  deps: RemoteSignalDeps
  log: (message: string) => void
}

/** One remote tab's status line, hook events and tool streams. */
export class RemoteSignals {
  private lastStatus = 0
  private lastEvent = 0
  /** The tab connections made so far: the first is the start's, any after it a link that came back. */
  private links = 0
  private launch: LaunchKeeps
  /** How this start went, once its holder answered (`started`): the first connection of one that attached is given tool streams that
   *  an earlier run served (D47). Not told: a start of the usual kind. */
  private kind: 'launch' | 'attach' | null = null
  /** Something came in this run that says the session reports: a status line that showed something, or a hook event that named its
   *  conversation (the remote side of a rollout being claimed). The wait for a status line is over (D35). */
  private shown = false
  /** The wait of one start for a status line, while it runs (D35). */
  private wait: ReturnType<typeof setTimeout> | null = null
  /** PARI42 PR 8: the start's binding, for the header, and the windows its status line last reported. */
  private binding: 'own' | 'folder' | undefined
  private windows = ''
  /** PARI42 PR 8: the asker of the tab's newest connection for its machine's copy of the limits (./machine-limits.ts). */
  private asker: LimitsAsker | null = null
  /** PARI42 PR 9: what the run of the tab has said of its session, for the machine's own reading (facts()). */
  private since: number | null = null
  private said: Readonly<Record<string, unknown>> | undefined
  private figures: string | undefined
  private workedAt: number | null = null

  constructor(private readonly o: RemoteSignalsOptions) {
    this.launch = o.launch
  }

  /** The keep-lists of the launch that went (the one asked with the host's reads). */
  launched(launch: LaunchKeeps): void {
    this.launch = launch
  }

  /** What the tab's connections ask for: hooks and the status line when the
   *  launch keeps any of them, tool streams when it names the app's tool
   *  server; and the hook kinds they report (2.1.3-beta.25 phase 2), when the
   *  launch names its own (ConnectionOptions.hookKinds; absent: the holder's defaults). */
  get asks(): { hooks: boolean; mcp: boolean; status: boolean; hookKinds?: readonly string[] } {
    const kinds = this.launch.hookKinds
    return {
      hooks: this.launch.hookKeep.length > 0,
      mcp: this.o.tools,
      status: this.launch.statusKeep.length > 0 && typeof this.o.via.statusLine === 'function',
      ...(kinds ? { hookKinds: kinds } : {}),
    }
  }

  /** The account a start of the tab read on its host (./host-reads.ts), for
   *  the app's side, with the provider package's usage source for it: for
   *  the launch options of that start (2.1.3-beta.25 plan phase 5: a Codex
   *  tab's account, by the folder it runs in). */
  account(read: HostAccountRead, options?: RemoteLaunchOptions): void {
    if (this.chosen?.ofKept) { this.waiting = [read, options]; return }
    this.tellAccount(this.chosen ? { account: this.chosen.address, token: true } : read, options)
  }

  /** 2.1.3-beta.44: the address this computer chose for a session on a setup token, which the machine's own sign-in never
   *  replaces. `ofKept`: it is the launch record's, so it stands only where this start attaches; the read waits for that. */
  chose(address: string | null, ofKept = false): void {
    this.chosen = address === null ? null : { address, ofKept }
    this.waiting = null
  }

  private chosen: { address: string; ofKept: boolean } | null = null
  private waiting: [HostAccountRead, RemoteLaunchOptions | undefined] | null = null

  private tellAccount(read: HostAccountRead, options?: RemoteLaunchOptions): void {
    try {
      const usage = this.o.via.accountUsage?.(options)
      if (this.binding) this.o.deps.account?.(this.o.appPtyId, read, usage, this.binding)
      else this.o.deps.account?.(this.o.appPtyId, read, usage)
    } catch (err) {
      this.o.log(`[remote-helper] ${this.o.appPtyId}: the account read did not reach the tab (${(err as Error).message})`)
    }
  }

  /** PARI42 PR 8: whether this start runs on the account's own folder or on the machine's own sign-in, told with its account. */
  bound(binding: 'own' | 'folder'): void {
    this.binding = binding
  }

  /** PARI42 PR 8: a connection of the tab's is up and asks for its machine's copy of the limits; the one before it asks and takes
   *  nothing more. */
  limitsFrom(tab: LimitsTab): void {
    this.asker?.gone()
    this.asker = limitsTabUp(tab)
  }

  /** PARI42 PR 8: the copy asked at once on the tab's connection (a sign-in inside a container tab); null with no asker. */
  askLimitsNow(): Promise<HelperLimitsReport | null> {
    return this.asker ? this.asker.now() : Promise.resolve(null)
  }

  /** PARI42 PR 8 (D15): how the machine's CLI is signed in, as a start read it. */
  signInMethod(method: 'apiKey' | 'account'): void {
    this.o.deps.signInMethod?.(this.o.appPtyId, method)
  }

  /** PARI42 PR 8: one answer of the limits read for the tab. */
  limits(report: HelperLimitsReport, receivedAt: number): void {
    try {
      this.o.deps.limits?.(this.o.appPtyId, report, receivedAt)
    } catch (err) {
      this.o.log(`[remote-helper] ${this.o.appPtyId}: the machine's copy of the limits did not reach the tab (${(err as Error).message})`)
    }
  }

  /** What the tab is told of its run at this start, where there is any. */
  runFacts(facts: RemoteRunFacts | undefined): void {
    if (!facts) return
    try {
      this.o.deps.runFacts?.(this.o.appPtyId, facts)
    } catch (err) {
      this.o.log(`[remote-helper] ${this.o.appPtyId}: what is known of its run did not reach the tab (${(err as Error).message})`)
    }
  }

  /** This start launched the tab's session (`launch`) or attached to one
   *  kept for it (`attach`), as its holder answered; told once per start. */
  started(kind: 'launch' | 'attach'): void {
    const waited = this.waiting
    this.waiting = null
    if (waited && this.chosen) this.tellAccount(kind === 'attach' ? { account: this.chosen.address, token: true } : waited[0], waited[1])
    this.kind = kind
    this.since = Date.now()
    this.awaitStatus()
    // #871: an attach reaches a session this run did not start, which may stand at a question no event will tell of.
    if (kind === 'attach') watchKeptScreen(this.o.appPtyId)
    const machineId = this.o.machineId
    if (!machineId) return
    try {
      this.o.deps.started?.(this.o.appPtyId, kind, machineId)
    } catch (err) {
      this.o.log(`[remote-helper] ${this.o.appPtyId}: the start's kind did not reach the tab (${(err as Error).message})`)
    }
  }

  /** D35: one one-shot wait per start, for the first sign that the session reports: a status line that shows anything, or a hook event
   *  that names its conversation. The local tail tells a local tab only when no rollout is claimed by its deadline, and a claim is the
   *  file appearing or the session's own hook naming it; the helper sends a status line only once the rollout holds a line worth reading,
   *  so an idle tab after its launch is heard from by its hook events alone. When neither came in the time the provider package names
   *  (noReadingAfterMs, the same number), the app's side is told once that no limits are coming. Not armed when the package names no wait,
   *  the launch keeps no status line, the tab waits for the user to pick a conversation, the app's side takes no such word, or a sign
   *  already came in this run. The timer does not keep the process alive. */
  private awaitStatus(): void {
    this.stopWaiting()
    const ms = this.o.via.noReadingAfterMs
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return
    if (this.shown || this.o.waitsForUser === true || !this.asks.status || typeof this.o.deps.noReading !== 'function') return
    const timer = setTimeout(() => {
      if (this.wait !== timer) return
      this.wait = null
      try { this.o.deps.noReading?.(this.o.appPtyId) } catch (err) { this.o.log(`[remote-helper] ${this.o.appPtyId}: the word that no limits are coming did not reach the tab (${(err as Error).message})`) }
    }, ms)
    timer.unref?.()
    this.wait = timer
  }

  /** D35: a hook event, as the tab keeps it, that names the session's conversation (the provider's own rule: conversationOf) says the
   *  session runs and reports, as a claimed rollout does for a local tab: the wait for a status line is over. */
  private heardFrom(payload: Readonly<Record<string, unknown>>): void {
    const of = this.o.via.conversationOf
    if (typeof of !== 'function') return
    let id: string | null = null
    try { id = of(payload) } catch { id = null }
    if (id === null) return
    this.shown = true
    this.stopWaiting()
  }

  private stopWaiting(): void {
    if (this.wait) clearTimeout(this.wait)
    this.wait = null
  }

  /** The tab's run is over (its end, or it let go of a session that runs on): no wait is left, and the next start is a run nothing
   *  was heard from. */
  stop(): void {
    this.stopWaiting()
    this.shown = false
    this.windows = ''
    this.since = null
    this.said = undefined
    this.figures = undefined
    this.workedAt = null
    this.asker?.gone()
    this.asker = null
  }

  /** One hook event's payload as the tab keeps it: cut to the launch's
   *  `hookKeep`, then (2.1.3-beta.25 plan phase 3) each field in its own
   *  shape where the provider names them (ProviderRemoteLaunch.hookFields).
   *  A provider read that throws keeps nothing of the payload. */
  private hookPayload(payload: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const cut = keepFields(payload, this.launch.hookKeep)
    if (typeof this.o.via.hookFields !== 'function') return cut
    try {
      return this.o.via.hookFields(cut)
    } catch (err) {
      this.o.log(`[remote-helper] ${this.o.appPtyId}: a hook event's fields did not read (${(err as Error).message})`)
      return {}
    }
  }

  /** PARI42 PR 9: what the tab's session has said of itself in this run (machine-limits.ts reads it at each look). */
  facts(versionOf: (status: Readonly<Record<string, unknown>>) => string | null): LimitsSessionFacts {
    const version = this.said ? versionOf(this.said) : null
    return { since: this.since, ...(version !== null ? { version } : {}), workedAt: this.workedAt }
  }

  /** PARI42 PR 9: a status is what the session says of itself (`said`, its kept fields, where the provider reads the version) and,
   *  when a figure the session's own work moves has moved, that it worked. The first status of a run is where its figures start:
   *  what a kept session did before is not this run's to count. */
  private noteSession(said: Readonly<Record<string, unknown>>, line: RemoteStatusLine): void {
    const first = this.said === undefined
    this.said = said
    const figures = [line.inputTokens, line.outputTokens, line.costUsd, line.linesAdded, line.linesRemoved].join('|')
    const worked = this.figures !== undefined && figures !== this.figures
    if (worked) this.workedAt = Date.now()
    this.figures = figures
    if (first || worked) try { this.asker?.look() } catch { /* the asker's own */ }
  }

  /** PARI42 PR 8: windows other than the last status line's are new ones. */
  private noteWindows(line: RemoteStatusLine): void {
    const l = line as Readonly<Record<string, unknown>>
    if (l.rateLimitCurrent === undefined && l.rateLimitWeekly === undefined) return
    const windows = [l.rateLimitCurrent, l.rateLimitCurrentResets, l.rateLimitWeekly, l.rateLimitWeeklyResets].join('|')
    if (windows === this.windows) return
    this.windows = windows
    try { this.asker?.due() } catch { /* the asker's own */ }
  }

  /** A connection of the tab's (its launch's or one that attached again). */
  connected(conn: HolderConnection): void {
    const { appPtyId, deps } = this.o
    // The first connection is the start's; on any after it the holder sends
    // the newest status it kept first (protocol: right after the ack, before
    // anything else), the one made while the link was down when its seq is new.
    const again = this.links++ > 0
    let keptFirst = again
    if (this.asks.hooks) deps.began?.(appPtyId)
    // The connection reports each only when it acked its capability (connection.ts).
    conn.on('status', (s) => {
      const kept = keptFirst
      keptFirst = false
      if (s.seq <= this.lastStatus) return
      this.lastStatus = s.seq
      let line: RemoteStatusLine | null = null
      let said: Readonly<Record<string, unknown>> = {}
      try {
        said = keepFields(s.payload, this.launch.statusKeep)
        line = this.o.via.statusLine?.(said) ?? null
      } catch (err) {
        this.o.log(`[remote-helper] ${appPtyId}: a status line did not read (${(err as Error).message})`)
      }
      if (!line) return
      this.shown = true
      this.stopWaiting()
      this.noteSession(said, line)
      this.noteWindows(line)
      if (kept) {
        try { deps.relinked?.(appPtyId) } catch (err) { this.o.log(`[remote-helper] ${appPtyId}: a link that came back did not reach the tab (${(err as Error).message})`) }
      }
      deps.status(appPtyId, line)
    })
    conn.on('event', (e) => {
      if (e.seq <= this.lastEvent) return
      this.lastEvent = e.seq
      const payload = this.hookPayload(e.payload)
      if (!this.shown) this.heardFrom(payload)
      deps.event(appPtyId, { ...e, payload })
    })
    // The links and their routing are a held session's on this computer
    // (session-helper/tool-links.ts); each stream is served as the tab's.
    // D47: a start that attached is given back the streams its holder kept, whose CLI read the app's tools from the run before.
    const toolsChanged = toolsChangedOn({ givenBack: this.kind === 'attach', again, listsAgain: this.o.via.listsToolsAgain })
    wireToolStreams(conn, (link) => (toolsChanged ? deps.serve(appPtyId, this.o.provider, link, { toolsChanged: true }) : deps.serve(appPtyId, this.o.provider, link)), (m) => this.o.log(`[remote-helper] ${appPtyId}: ${m}`))
  }
}
