import type { TkConfigDim, TkPricing, TkSessionsRoot, TkAccountReread, TkAccountKey, TkWalkStats } from './tk-types'

/** Where one assistant's usage files are on this computer: its package's folder below the user's home. */
export interface TkAssistantHome { id: string; dir: string }
/** The folders of one assistant's accounts, each with the account's key (WP2, plan A13; usage track MP9). */
export interface TkAccountFolders { id: string; dirs: TkSessionsRoot[] }

export type ToTkWorker =
  /** `assistants` are the ones whose usage is read, each with its folder on
   *  this computer; where an assistant's accounts each keep a folder of their
   *  own, that folder is this computer's own sign-in's. `accountFolders` has
   *  an entry for each assistant whose account folders the app has named (an
   *  entry with none says it has none): one that keeps such folders and has
   *  no entry has not been named yet (MP9 round 1, Q-4).
   *  `watch` (TK1): false opens the database, says `ready` and does nothing
   *  else (no pass, no folder watcher, no timer) until `watch` is sent.
   *  Absent means true, as `open` always was. `onScreen` (TKST43): the page
   *  is on screen, as `page` says later. Absent means false. */
  | { type: 'open'; dbPath: string; pricing: Record<string, TkPricing>; configs: TkConfigDim[]; assistants: TkAssistantHome[]; accountFolders?: TkAccountFolders[]; watch?: boolean; onScreen?: boolean }
  /** TKST43: the page came on screen, or went. A step during which the worker
   *  cannot answer waits until it has gone. */
  | { type: 'page'; onScreen: boolean }
  /** TK1: start watching, once (asked again it changes nothing): one pass
   *  from each file's saved place, then the folder watchers and the 5 s
   *  check. There is no turning it off: the process is stopped instead. */
  | { type: 'watch' }
  | { type: 'set-pricing'; pricing: Record<string, TkPricing> }
  /** An assistant's account folders as they are now (an account added, removed or signed out). */
  | { type: 'set-account-folders'; id: string; dirs: TkSessionsRoot[] }
  | { type: 'set-configs'; configs: TkConfigDim[] }
  /** Usage track MP10: a session id, of an assistant whose files say no
   *  account, and the account it runs under now; another account than before
   *  applies from then on. `transcriptPath` (TK1) is the transcript the
   *  session reported: when the session already has another account, what was
   *  written to it is read to its end first, so it keeps that account. It is a
   *  session's own report and is read only inside that assistant's folder on
   *  this computer (the worker checks). */
  | { type: 'set-session-account'; sessionId: string; accountKey: TkAccountKey; transcriptPath?: string }
  | { type: 'reindex' }
  /** The page's Rescan (2.1.3-beta.4): every file's stored progress is put
   *  back to its start and each is read again from its first byte. Rows
   *  already stored are kept. */
  | { type: 'rescan' }
  | { type: 'query'; id: number; kind: string; args: Record<string, unknown> }
  | { type: 'shutdown' }

export type FromTkWorker =
  /** `firstIndexComplete` is what the DB already knows at open. The supervisor
   *  used to learn it only from a fresh `index-complete`, so every launch showed
   *  "Indexing" until a whole sweep finished - or forever, if it did not. */
  | { type: 'ready'; firstIndexComplete: boolean; eventsTotal: number }
  | { type: 'health'; eventsTotal: number; filesTracked: number; dbBytes: number }
  /** TKST43: the worker cannot answer for a while (`away`, said before it
   *  starts), and can again (`back`). `again` on a `back`: another such step
   *  follows at once, so whoever waits to stop the worker goes on waiting. */
  | { type: 'away' }
  | { type: 'back'; again?: boolean }
  /** `accountReread` (MP9): the one-off account attribution, while it runs. */
  | { type: 'index-progress'; filesDone: number; filesTotal: number; eventsIngested: number; phase: 'initial' | 'incremental'; accountReread?: TkAccountReread | null }
  /** `drained` = every file this sweep visited that COULD be read was read to
   *  its end; `filesFailed` counts the ones that could not be opened or read at
   *  all. Those are separate on purpose — a file that is unreadable now may be
   *  unreadable forever, so letting it block completion left a first index
   *  permanently unfinished. A sweep FINISHING is a third thing again: with a
   *  per-tick byte budget a multi-GB rollout needs tens of sweeps, so a sweep
   *  can finish with most of the user's spend still unread. Anything deciding
   *  whether to stop saying "Indexing" must gate on this, not on the message
   *  merely arriving — which is what left the page showing a confidently wrong
   *  total after the very first sweep. `walk` (2.1.3-beta.4): what a full
   *  pass over the transcript roots touched; absent from a pass that read
   *  only the transcripts the watcher reported. */
  | { type: 'index-complete'; firstIndex: boolean; drained: boolean; filesFailed: number; eventsTotal: number; walk?: TkWalkStats }
  | { type: 'log'; entry: { level: 'info' | 'warn' | 'error'; message: string } }
  | { type: 'query-result'; id: number; rows: unknown[] }
  | { type: 'error'; id?: number; message: string }

export interface TkWorkerTransport {
  post(msg: ToTkWorker): void
  onMessage(handler: (msg: FromTkWorker) => void): void
  kill(): void
}

export interface TkWorkerHostTransport {
  post(msg: FromTkWorker): void
  onMessage(handler: (msg: ToTkWorker) => void): void
}

export class FakeTkWorkerTransport implements TkWorkerTransport {
  private workerHandler: ((m: ToTkWorker) => void) | null = null
  private mainHandler: ((m: FromTkWorker) => void) | null = null
  killed = false
  workerMessages: ToTkWorker[] = []
  post(msg: ToTkWorker): void { this.workerMessages.push(msg); this.workerHandler?.(msg) }
  onMessage(handler: (m: FromTkWorker) => void): void { this.mainHandler = handler }
  kill(): void { this.killed = true }
  onWorker(handler: (m: ToTkWorker) => void): void { this.workerHandler = handler }
  emitToMain(msg: FromTkWorker): void { this.mainHandler?.(msg) }
  asWorkerSide(): TkWorkerHostTransport {
    return { post: (m) => this.emitToMain(m), onMessage: (h) => this.onWorker(h) }
  }
}
