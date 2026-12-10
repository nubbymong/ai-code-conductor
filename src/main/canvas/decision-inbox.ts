/**
 * The app's record of each tab's canvas decisions, and its one door
 * (nubbymong/aicc_planning#536; plan section 3.4, D6, D9 and D15). One item
 * per decision, keyed as the session's holder keys it
 * (session-helper/protocol.ts INBOX_KEY_RE). A decision is in one place at a
 * time, with the session's holder or with the app, and only the one that has
 * it may deliver it. A decision is never dropped.
 *
 * 2.1.3-beta.31 (lane L6). THE ONE DOOR. Nothing types a decision, lists it
 * for a pull or sends it again without a claim from this record:
 *  - an item with the holder is claimed by a take the holder answered `held`
 *    (it is the app's now); `offered` (a hook reply that carries it is open)
 *    waits for the holder's next word; `handed` (it arrived) ends it; `none`
 *    (the holder does not have it: a new holder, or a crash between a take
 *    and the typing) makes it the app's;
 *  - an item with the app is refused while a hook reply that carries it is
 *    open (`offered`), while another claim holds it, and once it is
 *    delivered.
 * The marker queue and the typing chain (canvas-marker-queue.ts,
 * claude-marker-typing.ts) ask this door; they keep no decision of their own.
 *
 * WHERE A DECISION GOES is decided at each put by where the tab's hooks go,
 * not by whether the helper holds the tab (DecisionRoute):
 *  - `holder`: a holder that offers `inbox` is attached for the tab and its
 *    hooks go to it (attachInboxHolder: the session helper manager registers
 *    one for a held tab here, the remote helper for a tab through the helper
 *    on another machine). The item is put there on filing, whatever the
 *    app's own reading of the turn says, and the holder's hook mode hands it
 *    to the agent in its reply to the main agent's Stop or prompt;
 *  - `gateway`: the tab's hooks go to the app's hooks gateway, and it can
 *    answer them. The app has the item from start to end; the gateway's
 *    reply to the main agent's Stop or prompt carries it (replyFor), and it
 *    is handed only when the request's socket was still open once the reply
 *    was written (replyWritten);
 *  - `none`: nowhere the app can answer (a usual-path SSH tab, a tab started
 *    while the gateway was off, a holder with no `inbox`, a provider that
 *    reads no hook's reply). The item stays with the app, is typed at the
 *    idle prompt, never dropped, and the notice says which of these it is.
 *
 * AT LEAST ONCE (D15). A decision reaches the agent twice in three named
 * cases only: a reply that was printed and whose "printed" word was never
 * written (the holder's side), a typed line the app could not confirm, and an
 * app crash between typing a line and saving that it did. Every line names
 * its canvas's review or version, so a repeat reads as the same decision. A
 * put of a key the holder already has changes nothing there. A put whose
 * answer never came (no answer in time, the connection lost under it) leaves
 * the item with the holder: the holder may have it, and only its word (a
 * take's answer, or its list at the next attach) moves it back to the app.
 *
 * ENDED (fix round 1, the session teardown invariant of
 * sessions/launch-bindings.ts, adversarial review 2026-09-01, HIGH): a
 * decision filed against one conversation is never written into another. A
 * decision not delivered when its tab's session ends (sessionEnded: a close, a
 * Restart, a switch of account, a natural exit, the app's quit) or when the
 * app's run ends (load: the next run reads it back) is ENDED. Nothing delivers
 * an ended item on its own: it is not put into a holder, not carried in a
 * gateway reply, not handed to the typing, not claimed and not pulled. It is
 * kept, with its reason, so the tab and the canvas say so and offer Copy and
 * Send again. It comes back only by the word of the conversation it was filed
 * in, or by the user: the list of the holder of a take-over of the session
 * kept running (InboxHolderPort.adopted) that still has it, a new filing of
 * the same decision, or Send again (unpark).
 *
 * Fix round 2 (recheck MAJOR and MINOR): the holder's own list is the only
 * proof that an item is the conversation of the session running now. The
 * record keeps no stamp of the session an item was filed in, and an update
 * or a crash leaves the items of a session a Restart ended beside those of
 * the session kept running, ENDED alike. So a take-over brings back only
 * what its holder lists; what was with the app when the run ended waits for
 * Send again. And only the tab's registered holder moves an item: a port
 * that is not (one whose session ended, its connection still open until its
 * term.end is answered) is heard only when it says a decision was handed,
 * and is never attached again.
 */
import { createHash } from 'crypto'
import type { InboxStateItem, InboxTook } from '../session-helper/protocol'
import { INBOX_ITEMS_MAX, INBOX_KEY_RE, INBOX_LINE_MAX, INBOX_OFFERS_MAX } from '../session-helper/protocol'
import { compareVersions } from '../../shared/version-order'
import { markerRefOf } from '../../shared/canvas-marker-line'

/** Where a tab's hooks go, which decides who has its decisions. */
export type DecisionRoute =
  /** To its holder, which offers `inbox`: the holder has each decision until
   *  the app takes it back to type it or to answer a pull. */
  | 'holder'
  /** To the app's hooks gateway: the app has each decision from start to end. */
  | 'gateway'
  /** Nowhere the app can answer: typed at the idle prompt, or pulled. */
  | 'none'

/** Where one decision is now. */
export type DecisionPlace = 'holder' | 'app'

/** What has become of one decision. `handed`: a hook reply carried it to the
 *  agent; `typed`: the app typed it at the prompt; `pulled`: the agent listed
 *  it. The last three are delivered. */
export type DecisionState = 'waiting' | 'offered' | 'handed' | 'typed' | 'pulled'

/** One decision in a tab's inbox. */
export interface DecisionInboxItem {
  /** The canvas id and the review id, or the canvas id, the version id and
   *  its verdict (protocol.ts INBOX_KEY_RE). */
  key: string
  /** The app's session id of the tab that owns the decision's canvas. */
  sessionId: string
  /** The marker line the agent is given (shared/canvas-marker-line.ts). */
  line: string
  /** The conversation it was filed in, when the app knows it. */
  conversationId?: string
  place: DecisionPlace
  state: DecisionState
  /** How many times it has been offered to the agent, 0 to INBOX_OFFERS_MAX
   *  (session-helper/protocol.ts). For an item with the holder it is the
   *  holder's count (InboxStateItem.offers); for one on the gateway's route
   *  it is the app's own, one more each time a reply that carried it was not
   *  delivered (the request's socket had closed before the write). At the cap
   *  the item waits for the idle prompt or a pull. */
  offers: number
  /** While it is not delivered: why, in one word, for the tab's notice. */
  reason?: string
  /** Fix round 1: its session, or the app's run, ended before it was
   *  delivered (see ENDED in the header). Nothing delivers it on its own. */
  ended?: true
}

/** One item as the record keeps it: with the canvas it was filed on, when
 *  the caller named one. */
export interface DecisionInboxRecordItem extends DecisionInboxItem {
  canvasId?: string
}

/** The run screens (SessionProvider.runScreen) of the providers whose CLI
 *  reads a hook's reply: only their decisions are put into a holder or
 *  carried in the gateway's reply. Each such provider's own package names its
 *  run screen here as it loads (readsHookReplyBy); the app asks by the
 *  session's own provider through the registry (readsHookReply), never by a
 *  provider's name. Every other provider keeps its composer door, never
 *  dropped, and retried at its next Stop (canvas-marker-delivery.ts). */
const HOOK_REPLY_SCREENS = new WeakSet<object>()

/** A provider's package: its CLI reads a hook's reply (a Stop's
 *  `decision: block`, a prompt's added context). */
export function readsHookReplyBy(runScreen: object): void {
  HOOK_REPLY_SCREENS.add(runScreen)
}

/** Whether a provider (the registry's, for the session's own provider id)
 *  reads a hook's reply. None, or one whose package did not say so: no. */
export function readsHookReply(provider: { readonly runScreen?: object } | null | undefined): boolean {
  const screen = provider?.runScreen
  return screen !== undefined && HOOK_REPLY_SCREENS.has(screen)
}

/** Why a tab is on the no-reply route, in one word, for its notice (S21, S25). */
export type NoReplyWhy =
  /** A tab on the usual SSH path: it has no hook reply on purpose. */
  | 'usual-ssh'
  /** The hooks gateway was off or not listening when it started, or it holds
   *  no token for the tab. */
  | 'gateway-off'
  /** The hooks gateway runs where it cannot carry a decision in its reply. */
  | 'gateway-no-reply'
  /** Its hooks go to a holder that does not offer `inbox`, one older than
   *  the app's own helper copy: restarting the session once gives it that. */
  | 'restart-once'
  /** Its hooks go to a holder that does not offer `inbox`. */
  | 'holder-no-inbox'
  /** Its hooks were not switched to its holder and stay nowhere the app can
   *  answer (the hooks switch's `no-gateway-hooks`). */
  | 'no-gateway-hooks'
  /** Its provider's CLI reads no hook's reply (it keeps its composer door). */
  | 'composer'

/**
 * Why a tab whose hooks go to a holder that does not offer `inbox` has no
 * hook reply (plan section 3.4, S21): `restart-once` only when that holder is
 * older than the app's own copy of the helper for its machine (restarting the
 * session once starts it on that copy), `holder-no-inbox` otherwise: a holder
 * of the same version or a newer one, or either version not known.
 */
export function noInboxWhy(holderVersion: string | undefined, appCopyVersion: string | undefined): 'restart-once' | 'holder-no-inbox' {
  if (typeof holderVersion !== 'string' || holderVersion === '' || typeof appCopyVersion !== 'string' || appCopyVersion === '') return 'holder-no-inbox'
  return compareVersions(holderVersion, appCopyVersion) < 0 ? 'restart-once' : 'holder-no-inbox'
}

/** How the app reads a tab's route when no holder routed for it is attached. */
export interface RouteReading {
  route: Exclude<DecisionRoute, 'holder'>
  /** With `none`: why. */
  why?: NoReplyWhy
}

/** The holder side of one tab's inbox: the frames on the app connection
 *  that acked `inbox` and is attached to the terminal (connection.ts; the
 *  holder answers any other connection `not-connected`). Each rejects when
 *  the connection is gone or the holder refuses, with the holder's code
 *  (HolderError.code) when it answered. */
export interface InboxHolderPort {
  put(key: string, line: string): Promise<InboxStateItem[]>
  take(keys: string[]): Promise<Array<{ key: string; was: InboxTook }>>
  list(): Promise<InboxStateItem[]>
  /** Whether the tab's hooks go to this holder now (its hooks switch answered
   *  `switched`, a take-over, or a launch that carried the hook mode). */
  routed(): boolean
  /** Fix round 1: this attach is to a session kept running from before this
   *  app's run (a take-over). Fix round 2 (recheck MAJOR): the decisions
   *  that ended with that run which its holder still lists are that
   *  conversation's, and come back (see ENDED in the header); none other.
   *  Absent or false: a session this run launched, whose holder lists no
   *  ENDED item but by a fault, and brings none back. */
  readonly adopted?: boolean
}

/** Fix round 1: the codes a holder (or the connection, before it sends)
 *  answers when it did not take a frame: the session's launch did not ask
 *  for the inbox, or the key or the line breaks its pattern (`bad-field`);
 *  its inbox is full (`busy`); the connection is not the one attached to the
 *  terminal (`not-connected`); the connection did not ack `inbox`
 *  (`unknown-type`). Any other failure (no answer in time, the connection
 *  lost under the frame, an answer that does not read) leaves it unknown
 *  whether the holder took it. */
const NOT_TAKEN_CODES: ReadonlySet<string> = new Set(['bad-field', 'busy', 'not-connected', 'unknown-type'])
const codeOf = (err: unknown): string | undefined => {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : undefined
}
const notTaken = (err: unknown): boolean => NOT_TAKEN_CODES.has(codeOf(err) ?? '')

/** What a claim answers: type it (`go`), not now (`wait`), or nothing to do,
 *  it is delivered or not in the record (`done`). */
export type ClaimAnswer = 'go' | 'wait' | 'done'

/** A gateway reply built from the record: the JSON body and the keys it carries. */
export interface GatewayReply {
  keys: string[]
  body: Record<string, unknown>
}

export interface DecisionInboxDeps {
  /** The route of a tab with no holder routed for it attached. */
  route(sessionId: string): RouteReading
  /** Whether the session's provider reads a hook's reply (readsHookReply). */
  takesHookReply(sessionId: string): boolean
  /** The whole record, after each change (kept with the canvas record). */
  save?(items: DecisionInboxRecordItem[]): void
  /** Told after each change of a session's items (the tab's notice, the canvas). */
  changed?(sessionId: string): void
  /** Fix round 1: a take-over brought a session's ended decisions back (fix
   *  round 2: the ones its holder lists; see ENDED in the header): the
   *  typing is handed them again (canvas-marker-delivery.ts). */
  resumed?(sessionId: string): void
  log?(message: string): void
}

/** Fix round 1 (review NIT): what names a decision, as the canvas knows it:
 *  the review id, or the version id and its verdict. Given, the key is made
 *  from these and the canvas id, never read back out of the marker line, so
 *  a change of the line's words does not change the key. */
export interface DecisionRef {
  reviewId?: string
  versionId?: string
  verdict?: string
}

const DELIVERED: ReadonlySet<DecisionState> = new Set<DecisionState>(['handed', 'typed', 'pulled'])
export const isDelivered = (s: DecisionState): boolean => DELIVERED.has(s)

const VERDICTS = ['approved', 'rejected', 'superseded', 'withdrawn', 'dismissed'] as const
const REVIEW_IN_LINE = /\bcanvas_review (R[0-9]{1,9})\b/
const VERSION_IN_LINE = /\b(v[0-9]{1,9})\b/
const VERDICT_IN_LINE = new RegExp(`\\b(${VERDICTS.join('|')})\\b`, 'i')
const CANVAS_IN_KEY = /^[a-z0-9][a-z0-9-]{0,63}$/
const REVIEW_ID = /^R[0-9]{1,9}$/
const VERSION_ID = /^v[0-9]{1,9}$/

/**
 * The key of the decision a marker tells: the canvas id and the review id
 * (`canvas_review R3`), or the canvas id, the version and its verdict
 * (`Approved v7 ...`), joined by `:`. Taken from `ref` when the caller named
 * them (fix round 1: the canvas's own fields), otherwise read out of the
 * line: first as the shapes the canvas builds since beta.31
 * (shared/canvas-marker-line.ts markerRefOf: `Review R3 · 5 notes · canvas
 * <id>`, `Approved v3 · canvas <id>`, lane L7's fix round: the old regexes
 * below do not read the new review line), for the canvas it is filed on
 * only, then by the older words. A marker that names neither is keyed by a
 * digest of its words. Always within INBOX_KEY_RE.
 */
export function decisionKeyOf(canvasId: string | undefined, line: string, ref?: DecisionRef): string {
  const canvas = typeof canvasId === 'string' && CANVAS_IN_KEY.test(canvasId) ? canvasId : 'nocanvas'
  if (ref && typeof ref.reviewId === 'string' && REVIEW_ID.test(ref.reviewId)) return `${canvas}:${ref.reviewId}`
  if (ref && typeof ref.versionId === 'string' && VERSION_ID.test(ref.versionId) && typeof ref.verdict === 'string') {
    const verdict = ref.verdict.toLowerCase()
    if ((VERDICTS as readonly string[]).includes(verdict)) return `${canvas}:${ref.versionId}:${verdict}`
  }
  const named = markerRefOf(line)
  if (named && named.canvasId === canvas) {
    if (named.reviewId) return `${canvas}:${named.reviewId}`
    if (named.versionId && named.verdict) return `${canvas}:${named.versionId}:${named.verdict}`
  }
  const review = REVIEW_IN_LINE.exec(line)
  if (review) return `${canvas}:${review[1]}`
  const version = VERSION_IN_LINE.exec(line)
  const verdict = VERDICT_IN_LINE.exec(line)
  if (version && verdict) return `${canvas}:${version[1]}:${verdict[1].toLowerCase()}`
  const digest = createHash('sha256').update(line, 'utf8').digest('hex').slice(0, 16)
  return `${canvas}:x${digest}`
}

/** A line the holder takes: within INBOX_LINE_MAX code points, none a
 *  control character (the marker bound already holds every marker line). */
function lineFits(line: string): boolean {
  // eslint-disable-next-line no-control-regex -- matching the control range IS the point
  return [...line].length <= INBOX_LINE_MAX && !/[\u0000-\u001F\u007F-\u009F]/.test(line)
}

const STATES: ReadonlySet<string> = new Set<DecisionState>(['waiting', 'offered', 'handed', 'typed', 'pulled'])
/** The reason an ended item shows: its session ended in this run. */
export const ENDED_SESSION_GONE = 'session-gone'
/** The reason an item shows that the app's last run did not deliver (load). */
export const ENDED_APP_RESTARTED = 'app-restarted'

interface Live {
  item: DecisionInboxRecordItem
  /** A claim holds it (it is being typed, or listed for a pull). */
  claimed: boolean
  /** Fix round 2 (recheck MINOR): one more at each claim that takes it from
   *  the holder and at its session's end, so a claim whose take was on its
   *  way knows whether it still holds the item when the answer comes. */
  turn: number
}

export class DecisionInbox {
  private readonly deps: DecisionInboxDeps
  private readonly sessions = new Map<string, Map<string, Live>>()
  private readonly holders = new Map<string, InboxHolderPort>()
  /** Fix round 2 (recheck MINOR): the ports of sessions that ended. Never
   *  attached again: an attach answered after the end (its connection stays
   *  open until its term.end is answered) is that session's, not the next. */
  private readonly retired = new WeakSet<InboxHolderPort>()
  /** What the session helper said of a tab's hooks: they go to its holder
   *  (`holder`, kept while its connection drops and comes back), or nowhere
   *  the app can answer, and why. No note: the gateway reading decides. */
  private readonly notes = new Map<string, NoReplyWhy | 'holder'>()

  constructor(deps: DecisionInboxDeps) {
    this.deps = deps
  }

  private log(message: string): void {
    try { this.deps.log?.(`[decision-inbox] ${message}`) } catch { /* a log line never breaks the record */ }
  }

  private items(sessionId: string): Map<string, Live> {
    let m = this.sessions.get(sessionId)
    if (!m) {
      m = new Map()
      this.sessions.set(sessionId, m)
    }
    return m
  }

  private changed(sessionId: string): void {
    try { this.deps.save?.(this.all()) } catch (err) { this.log(`the record could not be saved: ${(err as Error).message}`) }
    try { this.deps.changed?.(sessionId) } catch { /* a listener never breaks the record */ }
  }

  /** Every item, in filing order per session. */
  all(): DecisionInboxRecordItem[] {
    const out: DecisionInboxRecordItem[] = []
    for (const m of this.sessions.values()) for (const l of m.values()) out.push({ ...l.item })
    return out
  }

  /** One session's items, in filing order (the tab's notice, canvas_inbox). */
  list(sessionId: string): DecisionInboxRecordItem[] {
    return [...(this.sessions.get(sessionId)?.values() ?? [])].map((l) => ({ ...l.item }))
  }

  /** One item, or undefined. */
  get(sessionId: string, key: string): DecisionInboxRecordItem | undefined {
    const l = this.sessions.get(sessionId)?.get(key)
    return l ? { ...l.item } : undefined
  }

  /** The route a put for this session takes now, and why when it is `none`. */
  routeOf(sessionId: string): { route: DecisionRoute; why?: NoReplyWhy } {
    if (!this.deps.takesHookReply(sessionId)) return { route: 'none', why: 'composer' }
    const port = this.holders.get(sessionId)
    if (port && port.routed()) return { route: 'holder' }
    const note = this.notes.get(sessionId)
    if (note === 'holder') return { route: 'holder' }
    if (note !== undefined) return { route: 'none', why: note }
    const r = this.deps.route(sessionId)
    return r.route === 'none' ? { route: 'none', ...(r.why ? { why: r.why } : {}) } : { route: r.route }
  }

  /** What the session helper says of a tab's hooks (HelperInboxDeps.noReply):
   *  nowhere the app can answer, and why; null clears the note, and the
   *  gateway reading decides again. */
  noteRoute(sessionId: string, why: NoReplyWhy | null): void {
    if (why === null) this.notes.delete(sessionId)
    else this.notes.set(sessionId, why)
  }

  /**
   * Items kept from the last run (the saved record), before any tab starts.
   * Fix round 1: what the last run delivered is not kept (nothing reads it
   * again: a holder that still lists a handed key has it taken all the same,
   * holderSaid), so the file does not grow with every session that ever
   * filed a decision. Every item it did not deliver is kept, and is ENDED
   * (see the header): no session runs yet, and the next run in its tab may be
   * another conversation. An offer that was open when the app went away
   * comes back as waiting, with that offer counted: its reply may not have
   * been written. A field that does not read (a hand-edited or damaged file)
   * reads as the safe value: a state not known as waiting, a place not known
   * as the app's; an item whose key or line does not fit is skipped.
   */
  load(items: readonly DecisionInboxRecordItem[]): void {
    for (const raw of items) {
      if (!raw || typeof raw !== 'object' || typeof raw.sessionId !== 'string' || raw.sessionId === '' || typeof raw.key !== 'string' || !INBOX_KEY_RE.test(raw.key)) continue
      if (typeof raw.line !== 'string' || raw.line === '' || !lineFits(raw.line)) continue
      const state: DecisionState = typeof raw.state === 'string' && STATES.has(raw.state) ? raw.state : 'waiting'
      if (isDelivered(state)) continue
      const item: DecisionInboxRecordItem = {
        key: raw.key,
        sessionId: raw.sessionId,
        line: raw.line,
        ...(typeof raw.conversationId === 'string' ? { conversationId: raw.conversationId } : {}),
        ...(typeof raw.canvasId === 'string' && raw.canvasId !== '' && raw.canvasId.length <= 128 ? { canvasId: raw.canvasId } : {}),
        place: raw.place === 'holder' ? 'holder' : 'app',
        state,
        offers: Number.isSafeInteger(raw.offers) ? Math.max(0, Math.min(INBOX_OFFERS_MAX, raw.offers)) : 0,
        ended: true,
        reason: raw.ended === true && raw.reason === ENDED_SESSION_GONE ? ENDED_SESSION_GONE : ENDED_APP_RESTARTED,
      }
      if (item.state === 'offered') {
        item.state = 'waiting'
        if (item.place === 'app') item.offers = Math.min(INBOX_OFFERS_MAX, item.offers + 1)
      }
      this.items(item.sessionId).set(item.key, { item, claimed: false, turn: 0 })
    }
  }

  /**
   * The record's key for a marker the queue or the typing chain carries (its
   * line and canvas): the key of the item filed with that line and canvas
   * (one not delivered first), so the key never depends on reading the line
   * again; decisionKeyOf for a marker the record does not have.
   */
  keyOf(sessionId: string, line: string, canvasId?: string): string {
    let delivered: string | undefined
    for (const l of this.sessions.get(sessionId)?.values() ?? []) {
      if (l.item.line !== line || l.item.canvasId !== canvasId) continue
      if (!isDelivered(l.item.state)) return l.item.key
      delivered = l.item.key
    }
    return delivered ?? decisionKeyOf(canvasId, line)
  }

  /**
   * A decision filed for a tab. Kept in the record at once; on the holder's
   * route it is put there too, whatever the app's own reading of the turn
   * says. A key the record has and has not delivered is the same decision:
   * nothing more is put (the line is the newer one). A key it delivered, or
   * one that ENDED (see the header: the user filed it again in the run now),
   * is a new filing of the same decision (a version approved again after a
   * reopen) and starts again. `ref`: the canvas's own fields that name it
   * (decisionKeyOf). `settled` resolves once the put (if any) has been
   * answered.
   */
  file(sessionId: string, line: string, canvasId?: string, conversationId?: string, ref?: DecisionRef): { key: string; settled: Promise<void> } {
    const key = decisionKeyOf(canvasId, line, ref)
    const m = this.items(sessionId)
    const had = m.get(key)
    if (had && !isDelivered(had.item.state) && !had.item.ended) {
      if (had.item.line !== line) { had.item.line = line; this.changed(sessionId) }
      return { key, settled: Promise.resolve() }
    }
    if (had) m.delete(key)
    const route = this.routeOf(sessionId)
    const item: DecisionInboxRecordItem = {
      key,
      sessionId,
      line,
      ...(conversationId ? { conversationId } : {}),
      ...(canvasId ? { canvasId } : {}),
      place: 'app',
      state: 'waiting',
      offers: 0,
      ...(route.route === 'none' && route.why ? { reason: route.why } : {}),
    }
    m.set(key, { item, claimed: false, turn: 0 })
    this.prune(sessionId)
    this.changed(sessionId)
    const settled = route.route === 'holder' ? this.putToHolder(sessionId, key) : Promise.resolve()
    return { key, settled }
  }

  /** Keep at most INBOX_ITEMS_MAX items per session: delivered ones go first,
   *  oldest first. One not delivered is never dropped. */
  private prune(sessionId: string): void {
    const m = this.sessions.get(sessionId)
    if (!m || m.size <= INBOX_ITEMS_MAX) return
    for (const [key, l] of m) {
      if (m.size <= INBOX_ITEMS_MAX) break
      if (isDelivered(l.item.state)) m.delete(key)
    }
  }

  /**
   * Give one waiting item of the app's to the holder. A refusal (the holder,
   * or the connection before it sent, did not take it: NOT_TAKEN_CODES)
   * leaves it with the app, with the reason. Fix round 1 (review MINOR):
   * any other failure (no answer in time, the connection lost under it)
   * leaves it with the holder, which may have it: the app moving it back
   * would type it while the holder hands it at its next Stop, a repeat
   * outside the three D15 names. The holder's own word settles it: a claim's
   * take (`held` or `none` makes it the app's), or its list at the next
   * attach.
   */
  private async putToHolder(sessionId: string, key: string): Promise<void> {
    const port = this.holders.get(sessionId)
    const l = this.sessions.get(sessionId)?.get(key)
    if (!port || !l || l.claimed || l.item.ended || l.item.place !== 'app' || l.item.state !== 'waiting') return
    if (!lineFits(l.item.line)) {
      this.log(`${sessionId}: a decision's line does not fit the holder's bound, so the app keeps it`)
      return
    }
    // With the holder from the moment the put is sent: nothing of the app's
    // types it while the put is on its way (a take sent after it is answered
    // after it, on the one connection).
    l.item.place = 'holder'
    l.item.reason = undefined
    let list: InboxStateItem[]
    try {
      list = await port.put(key, l.item.line)
    } catch (err) {
      if (this.sessions.get(sessionId)?.get(key) !== l || l.item.place !== 'holder' || isDelivered(l.item.state)) return
      // Fix round 2: an item that ENDED while its put was on its way keeps
      // the reason it ended with (the notice offers Send again by it).
      if (notTaken(err)) {
        l.item.place = 'app'
        l.item.state = 'waiting'
        if (!l.item.ended) l.item.reason = 'holder-put-failed'
        this.log(`${sessionId}: the holder did not take a decision (${codeOf(err)}: ${(err as Error).message}), so the app keeps it`)
      } else {
        // It may be with the holder: its word decides.
        if (!l.item.ended) l.item.reason = 'holder-unconfirmed'
        this.log(`${sessionId}: a decision's put had no answer (${(err as Error).message}); it stays with the holder until the holder says`)
      }
      this.changed(sessionId)
      return
    }
    // Its answer is heard as the port's list: from a port that is no longer
    // the tab's holder (its session ended while the put was on its way),
    // only a handed key counts (holderSaid).
    this.holderSaid(sessionId, list, port)
  }

  /**
   * What the holder says it has (its answer to a put or a list, or the list
   * its pump writes after a hand-over or a return). The app shows what the
   * holder last said; it never works out for itself whether an item with the
   * holder arrived. A handed key is recorded and taken, so the holder can
   * forget it. One the app delivered (typed, or pulled) that the holder
   * still lists as held is taken too, so the holder never hands it again.
   *
   * Fix round 2 (recheck MAJOR and MINOR): only the tab's registered holder
   * (`port` is this.holders' own) moves an item or brings an ENDED one
   * back, and an ENDED item comes back only by the list of an adopted port
   * (a take-over of the session kept running: see ENDED in the header). A
   * port that is not the tab's holder (its session ended, its connection
   * still open: an offer the kill cut comes back as held, a put's answer
   * that was on its way) is heard only for what it handed: that reached the
   * agent of its own conversation before the end. The typing is told
   * (`resumed`) when an adopted port's list brought an item back.
   */
  holderSaid(sessionId: string, list: readonly InboxStateItem[], port: InboxHolderPort): void {
    if (this.said(sessionId, list, port)) this.resume(sessionId)
  }

  /** holderSaid's reading; true when it brought an ENDED item back. */
  private said(sessionId: string, list: readonly InboxStateItem[], port: InboxHolderPort): boolean {
    const m = this.sessions.get(sessionId)
    const holder = this.holders.get(sessionId) === port
    const adopted = holder && port.adopted === true
    const taken: string[] = []
    let moved = false
    let back = false
    const said = new Map(list.map((i) => [i.key, i]))
    for (const l of m?.values() ?? []) {
      const s = said.get(l.item.key)
      if (!s) continue
      if (s.state === 'handed') {
        // The holder's word that it arrived stands wherever the app last
        // thought the item was (a put whose answer was lost, then handed).
        if (!isDelivered(l.item.state)) { l.item.state = 'handed'; l.item.place = 'holder'; moved = true }
        if (l.item.reason !== undefined || l.item.ended) moved = true
        l.item.reason = undefined
        delete l.item.ended
        taken.push(l.item.key)
        continue
      }
      if (isDelivered(l.item.state)) {
        // Delivered by the app (typed, pulled) and still held there (a put
        // whose answer never came, then typed): taken, so it is not handed
        // again. One offered now cannot be taken; its hand-over is the
        // holder's own repeat.
        if (s.state === 'held') taken.push(l.item.key)
        continue
      }
      // Not the tab's holder: nothing else it says moves an item.
      if (!holder) continue
      if (l.item.ended) {
        // Only the holder of a take-over of the session kept running speaks
        // for the conversation it was filed in. Any other that lists it (by a
        // fault: nothing puts an ENDED item) gives it back, so it never hands
        // it into a conversation of its own.
        if (!adopted) {
          if (s.state === 'held') taken.push(l.item.key)
          continue
        }
        delete l.item.ended
        l.item.reason = undefined
        moved = true
        back = true
      }
      if (l.item.place !== 'holder') {
        // The holder has an item the app thought it kept (a put whose answer
        // was lost): it is the holder's, unless a claim of the app's holds it.
        if (l.claimed) continue
        l.item.place = 'holder'
        l.item.reason = undefined
        moved = true
      } else if (l.item.reason === 'holder-unconfirmed') {
        l.item.reason = undefined
        moved = true
      }
      const state: DecisionState = s.state === 'offered' ? 'offered' : 'waiting'
      const offers = Math.max(0, Math.min(INBOX_OFFERS_MAX, s.offers))
      if (l.item.state !== state || l.item.offers !== offers) {
        l.item.state = state
        l.item.offers = offers
        moved = true
      }
    }
    // A handed key no item of the app's has (taken already, or from before
    // the app's own record) is taken too: the holder can forget it.
    for (const s of list) if (s.state === 'handed' && !taken.includes(s.key)) taken.push(s.key)
    if (moved) this.changed(sessionId)
    if (taken.length > 0) void port.take(taken).catch(() => undefined)
    return back
  }

  /** The typing is handed the session's decisions again (`resumed`). */
  private resume(sessionId: string): void {
    try { this.deps.resumed?.(sessionId) } catch { /* the typing's own */ }
  }

  /**
   * A holder that offers `inbox` is attached for the tab. Its list is read
   * before anything is put: what it handed while the app was away is
   * recorded and taken, and only the waiting items it does not have are put.
   * A key the holder knows is never put again.
   *
   * Fix round 1 (review BLOCKER 1): called only once the connection is the
   * one attached to the terminal (the holder answers any other
   * `not-connected`). A list the holder refuses `bad-field` (the session's
   * launch did not ask for the inbox: one from before the update, taken
   * over) means it keeps no decision for this session: its hooks reply with
   * none, and every item with it is the app's. Any other failure (no answer
   * in time, the connection lost, `not-connected`) says nothing of what it
   * keeps: the note and the items are left as they are, and the next attach
   * reads the list again. A port whose `adopted` is set (a take-over of the
   * session kept running) brings back the session's ENDED items its list
   * names (fix round 2, recheck MAJOR: those only; see ENDED in the header).
   * A port whose session ended is never attached again (fix round 2).
   */
  async attachHolder(sessionId: string, port: InboxHolderPort): Promise<void> {
    if (!this.deps.takesHookReply(sessionId)) return
    if (this.retired.has(port)) {
      this.log(`${sessionId}: an attach of the holder of a session that ended is not taken`)
      return
    }
    this.holders.set(sessionId, port)
    let list: InboxStateItem[]
    try {
      list = await port.list()
    } catch (err) {
      if (codeOf(err) === 'bad-field') {
        if (this.holders.get(sessionId) === port) {
          this.holders.delete(sessionId)
          // Its hooks go to a holder that keeps no decision for it.
          this.notes.set(sessionId, 'holder-no-inbox')
        }
        this.log(`${sessionId}: its holder keeps no canvas decision for it (its launch did not ask), so the app keeps its decisions`)
        this.backToApp(sessionId, 'holder-no-inbox')
        return
      }
      if (this.holders.get(sessionId) === port && !port.routed()) this.holders.delete(sessionId)
      this.log(`${sessionId}: its holder's inbox list could not be read now (${codeOf(err) ?? 'no code'}: ${(err as Error).message}); its decisions stay as they are until the next attach`)
      return
    }
    if (this.holders.get(sessionId) !== port) return
    // Its hooks go to this holder, also while its connection drops and comes back.
    if (port.routed()) this.notes.set(sessionId, 'holder')
    const m = this.sessions.get(sessionId)
    const known = new Set(list.map((i) => i.key))
    // A take-over of the session kept running: what ended with the last run
    // and its holder lists is its conversation's, and comes back. Nothing
    // else does: the record cannot tell an item of that conversation from
    // one of a session a Restart ended before it (fix round 2).
    const resumed = this.said(sessionId, list, port)
    if (!m) return
    let moved = false
    for (const l of m.values()) {
      if (isDelivered(l.item.state) || l.claimed || l.item.place !== 'holder' || known.has(l.item.key)) continue
      // The holder does not have it: the app's. Put once more below when it
      // is not ENDED (a crash between a take and the typing, the holder kept
      // running); an ended one (an earlier holder of a session that ended)
      // stays ended, for Send again.
      l.item.place = 'app'
      l.item.state = 'waiting'
      moved = true
    }
    if (moved) this.changed(sessionId)
    if (resumed) this.resume(sessionId)
    if (!port.routed()) return
    for (const l of [...m.values()]) {
      if (l.claimed || l.item.ended || l.item.place !== 'app' || l.item.state !== 'waiting' || known.has(l.item.key)) continue
      await this.putToHolder(sessionId, l.item.key)
    }
  }

  /** The tab's holder connection is gone (or replaced). Items with the
   *  holder stay with it: the next attach reads its list. */
  detachHolder(sessionId: string, port?: InboxHolderPort): void {
    if (port && this.holders.get(sessionId) !== port) return
    this.holders.delete(sessionId)
  }

  /** Whether a holder is registered for the tab (diagnostics, tests). */
  hasHolder(sessionId: string): boolean {
    return this.holders.has(sessionId)
  }

  /** Every item with the holder becomes the app's again (its holder has no
   *  inbox after all), with the reason. */
  private backToApp(sessionId: string, reason: string): void {
    const m = this.sessions.get(sessionId)
    if (!m) return
    let moved = false
    for (const l of m.values()) {
      if (l.item.place !== 'holder' || isDelivered(l.item.state)) continue
      l.item.place = 'app'
      l.item.state = 'waiting'
      // An ENDED item keeps the reason it ended with.
      if (!l.item.ended) l.item.reason = reason
      moved = true
    }
    if (moved) this.changed(sessionId)
  }

  /**
   * Ask to deliver one item now (type it, list it for a pull, send it
   * again). `go`: the item is the app's and held by this claim until
   * delivered() or release(). `wait`: a hook reply that carries it is open,
   * another claim holds it, it is with a holder that is not attached now, or
   * it ENDED (see the header: only the user's Send again brings it back),
   * also while its take was on its way (fix round 2, recheck MINOR: its
   * session ended under the claim). `done`: it is delivered, or the record
   * has no such item.
   */
  async claim(sessionId: string, key: string): Promise<ClaimAnswer> {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l || isDelivered(l.item.state)) return 'done'
    if (l.claimed || l.item.ended) return 'wait'
    if (l.item.place === 'app') {
      if (l.item.state === 'offered') return 'wait'
      l.claimed = true
      return 'go'
    }
    const port = this.holders.get(sessionId)
    // No holder attached now: the app cannot learn whether it arrived. It
    // waits for the next attach, which reads the holder's list.
    if (!port) return 'wait'
    l.claimed = true
    const turn = ++l.turn
    let was: InboxTook = 'none'
    try {
      const took = await port.take([key])
      was = took.find((t) => t.key === key)?.was ?? 'none'
    } catch {
      if (l.turn === turn) l.claimed = false
      return 'wait'
    }
    if (this.sessions.get(sessionId)?.get(key) !== l) return 'done'
    if (was === 'handed') {
      l.claimed = false
      if (!isDelivered(l.item.state)) l.item.state = 'handed'
      l.item.reason = undefined
      delete l.item.ended
      this.changed(sessionId)
      return 'done'
    }
    if (l.turn !== turn || l.item.ended) {
      // Its session ended while the take was on its way (fix round 2): this
      // claim goes no further, and never clears another's (a Send again
      // since). The holder gave it up (`held`) or never had it (`none`):
      // with no claim on it, the app keeps it (ENDED, for Send again).
      if (l.turn === turn) l.claimed = false
      if (was !== 'offered' && !l.claimed) {
        l.item.place = 'app'
        l.item.state = 'waiting'
      }
      this.changed(sessionId)
      return 'wait'
    }
    if (was === 'offered') {
      l.claimed = false
      if (!isDelivered(l.item.state)) l.item.state = 'offered'
      this.changed(sessionId)
      return 'wait'
    }
    // `held` (the holder gave it up) or `none` (the holder does not have it):
    // the app's now, held by this claim.
    l.item.place = 'app'
    l.item.state = 'waiting'
    this.changed(sessionId)
    return 'go'
  }

  /**
   * Fix round 1 (review MINOR, the composer door): a claim taken at once, for
   * a door that writes as soon as it is handed a line (a provider whose CLI
   * reads no hook reply: its items are never put into a holder). `go` only
   * for an item with the app, waiting, not ENDED and held by no other claim;
   * `wait` for one with the holder (claim takes it there) or one that is
   * claimed, offered or ended; `done` for one delivered or not in the record.
   */
  claimHere(sessionId: string, key: string): ClaimAnswer {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l || isDelivered(l.item.state)) return 'done'
    if (l.claimed || l.item.ended || l.item.place !== 'app' || l.item.state !== 'waiting') return 'wait'
    l.claimed = true
    return 'go'
  }

  /** A claimed item was delivered: typed at the prompt, or listed for a pull. */
  delivered(sessionId: string, key: string, how: 'typed' | 'pulled'): void {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l) return
    l.claimed = false
    l.item.place = 'app'
    if (!isDelivered(l.item.state)) l.item.state = how
    l.item.reason = undefined
    delete l.item.ended
    this.changed(sessionId)
  }

  /**
   * A claimed item was not delivered (a line that could not be typed or
   * confirmed). It goes back: on the holder's route, with a put; otherwise
   * it waits with the app, with `reason` when given.
   */
  release(sessionId: string, key: string, reason?: string): void {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l) return
    l.claimed = false
    if (isDelivered(l.item.state)) return
    l.item.place = 'app'
    l.item.state = 'waiting'
    // An ENDED item keeps the reason it ended with, and is put nowhere.
    if (reason && !l.item.ended) l.item.reason = reason
    this.changed(sessionId)
    if (!l.item.ended && this.routeOf(sessionId).route === 'holder') void this.putToHolder(sessionId, key)
  }

  /** The reason an item waits, for the tab's notice (the prompt has not read
   *  ready within the bound, its session ended). Never drops it. */
  setReason(sessionId: string, key: string, reason: string): void {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l || isDelivered(l.item.state) || l.item.ended || l.item.reason === reason) return
    l.item.reason = reason
    this.changed(sessionId)
  }

  /**
   * The gateway's reply to a hook event of a tab on its route: for the main
   * agent's Stop or prompt (an event with no agent id) of a provider that
   * reads a hook's reply, every waiting item of the app's that no claim holds
   * and that is under the offer cap, marked offered, in filing order. Built
   * before the event is passed on, so the typing that the same Stop sets off
   * skips them. Null when there is nothing to carry.
   */
  replyFor(sessionId: string, event: string, agentId?: string): GatewayReply | null {
    if (event !== 'Stop' && event !== 'UserPromptSubmit') return null
    if (typeof agentId === 'string' && agentId !== '') return null
    const m = this.sessions.get(sessionId)
    if (!m || this.routeOf(sessionId).route !== 'gateway') return null
    const carried: Live[] = []
    for (const l of m.values()) {
      if (l.claimed || l.item.ended || l.item.place !== 'app' || l.item.state !== 'waiting' || l.item.offers >= INBOX_OFFERS_MAX) continue
      carried.push(l)
    }
    if (carried.length === 0) return null
    for (const l of carried) l.item.state = 'offered'
    this.changed(sessionId)
    const lines = carried.map((l) => l.item.line).join('\n')
    const body: Record<string, unknown> = event === 'Stop'
      ? { decision: 'block', reason: lines }
      : { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: lines } }
    return { keys: carried.map((l) => l.item.key), body }
  }

  /** The gateway wrote a reply that carried `keys`: handed when the
   *  request's socket was still open once it was written; otherwise back to
   *  waiting, with one offer counted. */
  replyWritten(sessionId: string, keys: readonly string[], delivered: boolean): void {
    const m = this.sessions.get(sessionId)
    if (!m) return
    let moved = false
    for (const key of keys) {
      const l = m.get(key)
      if (!l || l.item.state !== 'offered' || l.item.place !== 'app') continue
      if (delivered) {
        l.item.state = 'handed'
        l.item.reason = undefined
      } else {
        l.item.state = 'waiting'
        l.item.offers = Math.min(INBOX_OFFERS_MAX, l.item.offers + 1)
      }
      moved = true
    }
    if (moved) this.changed(sessionId)
  }

  /**
   * A pull (the agent's `canvas_inbox`): each undelivered item is claimed
   * first. One the claim took is listed and is delivered by being listed;
   * one whose offer is open is named as arriving, not listed. An ENDED one is
   * neither: it may be another conversation's (see the header).
   */
  async pull(sessionId: string): Promise<{ listed: Array<{ key: string; line: string }>; arriving: string[] }> {
    const listed: Array<{ key: string; line: string }> = []
    const arriving: string[] = []
    for (const item of this.list(sessionId)) {
      if (isDelivered(item.state) || item.ended) continue
      const answer = await this.claim(sessionId, item.key)
      if (answer === 'go') {
        listed.push({ key: item.key, line: this.sessions.get(sessionId)?.get(item.key)?.item.line ?? item.line })
        this.delivered(sessionId, item.key, 'pulled')
      } else if (answer === 'wait') {
        arriving.push(item.key)
      }
    }
    return { listed, arriving }
  }

  /** Whether the item is delivered, or not in the record. */
  settled(sessionId: string, key: string): boolean {
    const l = this.sessions.get(sessionId)?.get(key)
    return !l || isDelivered(l.item.state)
  }

  /**
   * The tab's session ended (a close, a Restart, a switch of account, a
   * natural exit, the app's quit): its holder connection is gone. What it
   * delivered leaves the record. Fix round 1 (review BLOCKER 2 and MINOR):
   * every item it did not deliver, with the app or with the holder, is kept
   * and ENDED (see the header), with the reason `session-gone`, so the tab
   * and the canvas say so and offer Copy and Send again; nothing delivers it
   * into the next run of the tab. One with the holder keeps its place: a
   * holder kept running through the app's quit still has it, and its list
   * at the take-over settles it (the next attach of another holder makes it
   * the app's, still ENDED).
   *
   * Lane L19 recheck (planning #553, MAJOR 1): an item the app's last run did
   * not deliver (load: `app-restarted`) keeps that reason. It was never in a
   * session of this run: nothing hands an ENDED item to one on its own, so no
   * session here could lose it. The first end it sees is the kill before its
   * tab's new run starts (spawnPty's killPty, launch-bindings.ts
   * unbindLaunchRegistrations, forgetCanvasMarkers), and "session ended"
   * would be false on a tab that is live. Send again (unpark) or a new filing
   * brings it into the run; from then on its session's end makes it
   * `session-gone`, as every item filed in this run is.
   */
  sessionEnded(sessionId: string): void {
    // Fix round 2: its port is heard after this only for what it handed, and
    // never attached again.
    const port = this.holders.get(sessionId)
    if (port) this.retired.add(port)
    this.holders.delete(sessionId)
    this.notes.delete(sessionId)
    const m = this.sessions.get(sessionId)
    if (!m) return
    let moved = false
    for (const [key, l] of [...m]) {
      // A claim whose take is on its way goes no further (claim).
      l.claimed = false
      l.turn++
      if (isDelivered(l.item.state)) { m.delete(key); moved = true; continue }
      if (l.item.state === 'offered') { l.item.state = 'waiting'; moved = true }
      // Lane L19 recheck: what the last run left undelivered stays its own.
      if (l.item.ended && l.item.reason === ENDED_APP_RESTARTED) continue
      if (!l.item.ended || l.item.reason !== ENDED_SESSION_GONE) {
        l.item.ended = true
        l.item.reason = ENDED_SESSION_GONE
        moved = true
      }
    }
    if (m.size === 0) this.sessions.delete(sessionId)
    if (moved) this.changed(sessionId)
  }

  /**
   * Fix round 1: the user's Send again for an ENDED item (the tab's notice,
   * the canvas front page): it comes back, to be delivered by the session
   * running in the tab now. One with a holder that is not attached now is
   * the app's (that holder ended, or is out of reach: the user asked now).
   * False when the record has no such item undelivered.
   */
  unpark(sessionId: string, key: string): boolean {
    const l = this.sessions.get(sessionId)?.get(key)
    if (!l || isDelivered(l.item.state)) return false
    if (!l.item.ended) return true
    delete l.item.ended
    l.item.reason = undefined
    if (l.item.place === 'holder' && !this.holders.has(sessionId)) {
      l.item.place = 'app'
      l.item.state = 'waiting'
    }
    this.changed(sessionId)
    return true
  }

  /** One decision leaves the record (its canvas is gone, or the user
   *  dismissed it after Copy). */
  remove(sessionId: string, key: string): void {
    const m = this.sessions.get(sessionId)
    if (m?.delete(key)) this.changed(sessionId)
  }

  /** beta.34 S2.1.2 (planning #307 phase 3): whether each per-session store
   *  holds `sessionId`, for the teardown ledger only. Reads; never writes. */
  storesForTest(sessionId: string): Readonly<Record<string, boolean>> {
    return { holders: this.holders.has(sessionId), notes: this.notes.has(sessionId) }
  }
}

// ── the app's one record ─────────────────────────────────────────────────────

let inbox: DecisionInbox | null = null
const listeners = new Set<(sessionId: string) => void>()
const resumedListeners = new Set<(sessionId: string) => void>()

/** Start the app's record (once, at boot: src/main/index.ts), with the items
 *  kept from the last run. */
export function startDecisionInbox(deps: DecisionInboxDeps, kept: readonly DecisionInboxRecordItem[] = []): DecisionInbox {
  if (inbox) return inbox
  inbox = new DecisionInbox({
    ...deps,
    changed: (sessionId) => {
      try { deps.changed?.(sessionId) } catch { /* a listener never breaks the record */ }
      for (const cb of [...listeners]) { try { cb(sessionId) } catch { /* a listener never breaks the record */ } }
    },
    resumed: (sessionId) => {
      try { deps.resumed?.(sessionId) } catch { /* a listener never breaks the record */ }
      for (const cb of [...resumedListeners]) { try { cb(sessionId) } catch { /* a listener never breaks the record */ } }
    },
  })
  inbox.load(kept)
  return inbox
}

/** The app's record, or null before boot (and in tests that never start it). */
export function decisionInbox(): DecisionInbox | null {
  return inbox
}

/** Told the session id after each change of its decisions (the tab's notice). */
export function onDecisionInboxChanged(cb: (sessionId: string) => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

/** Fix round 1: told the session id when a take-over of the session kept
 *  running brought its ENDED decisions back (fix round 2: the ones its
 *  holder lists; the marker wiring hands them to the typing again). */
export function onDecisionsResumed(cb: (sessionId: string) => void): () => void {
  resumedListeners.add(cb)
  return () => { resumedListeners.delete(cb) }
}

/** A holder that offers `inbox` is attached for the tab (the session helper
 *  manager for a held tab here, the remote helper for a tab through the
 *  helper on another machine). Nothing before boot. */
export function attachInboxHolder(sessionId: string, port: InboxHolderPort): void {
  void inbox?.attachHolder(sessionId, port)
}

/** The tab's connection that acked `inbox` is gone. */
export function detachInboxHolder(sessionId: string, port: InboxHolderPort): void {
  inbox?.detachHolder(sessionId, port)
}

/** The holder's pump wrote its list after a hand-over or a return. */
export function inboxStateFromHolder(sessionId: string, items: readonly InboxStateItem[], port: InboxHolderPort): void {
  inbox?.holderSaid(sessionId, items, port)
}

/** The agent's pull (`canvas_inbox`, lane L7): claims each item first. */
export function pullDecisions(sessionId: string): Promise<{ listed: Array<{ key: string; line: string }>; arriving: string[] }> {
  return inbox ? inbox.pull(sessionId) : Promise.resolve({ listed: [], arriving: [] })
}

/** A session's decisions, for its notice (lane L7). */
export function listDecisions(sessionId: string): DecisionInboxRecordItem[] {
  return inbox?.list(sessionId) ?? []
}

/** beta.34 S2.1.2 (planning #307 phase 3): the app's record's per-session
 *  stores for `sessionId`, for the teardown ledger only; null before boot.
 *  Reads; never writes. */
export function decisionInboxStoresForTest(sessionId: string): Readonly<Record<string, boolean>> | null {
  return inbox ? inbox.storesForTest(sessionId) : null
}

/** Test seam. */
export function _resetDecisionInboxForTest(): void {
  inbox = null
  listeners.clear()
  resumedListeners.clear()
}
