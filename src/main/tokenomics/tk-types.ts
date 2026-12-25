export type TkProvider = 'claude' | 'codex'

/**
 * Whose usage a row is (usage track MP9): `''` not recorded; `codex:external`
 * this computer's own Codex sign-in (~/.codex, or an inherited CODEX_HOME);
 * `<provider>:<accountId>` an account the app manages. `''` rather than NULL
 * inside every key: SQLite upserts never match NULLs.
 */
export type TkAccountKey = string
export const TK_ACCOUNT_NOT_RECORDED = ''
export const TK_CODEX_EXTERNAL = 'codex:external'
const TK_ACCOUNT_KEY_RE = /^(claude|codex):[A-Za-z0-9_-]{1,128}$/
/** A well-formed account key: not recorded, or a provider and an id. */
export function tkAccountKeyOk(key: unknown): key is TkAccountKey {
  return key === TK_ACCOUNT_NOT_RECORDED || (typeof key === 'string' && TK_ACCOUNT_KEY_RE.test(key))
}
/** An account's key: its provider and its opaque id; not recorded when
 *  either is not well formed. */
export function tkAccountKey(provider: TkProvider, accountId: string | null | undefined): TkAccountKey {
  // No id joins as `<provider>:`, which is not well formed.
  const key = [provider, accountId ?? ''].join(':')
  return tkAccountKeyOk(key) ? key : TK_ACCOUNT_NOT_RECORDED
}
// 2.1.3-beta.44: a session of another machine is stored under its own id and the machine's (the store's key is the session id
// alone, and an older build opens the same file), so no turn of a machine can join, or take the account of, a session of this
// computer or of another machine. These two are the only places that know the shape.
export function tkStoredSessionId(sessionId: string, machine: string): string {
  return machine ? `${sessionId}\u001f${machine}` : sessionId
}
/** A stored id as it is shown: the session's own, and the stored one beside it where the two differ (to ask for it again). */
export function tkShownSession(stored: string): { sessionId: string; key?: string } {
  const at = stored.lastIndexOf('\u001f')
  return at < 0 ? { sessionId: stored } : { sessionId: stored.slice(0, at), key: stored }
}

/** A transcript folder and whose sessions it holds. */
export interface TkSessionsRoot { dir: string; accountKey: TkAccountKey }

/** Most accounts the figures can leave out (Settings, Tokenomics). */
export const TK_EXCLUDED_ACCOUNTS_MAX = 64
/** The accounts a list names to leave out of the figures: the well-formed
 *  keys of an account (never "not recorded"), each once, within the bound.
 *  Anything else in the list, and a value that is not a list, is dropped. */
export function tkExcludedAccounts(list: unknown): TkAccountKey[] {
  if (!Array.isArray(list)) return []
  const out: TkAccountKey[] = []
  for (const key of list) {
    if (key === TK_ACCOUNT_NOT_RECORDED || !tkAccountKeyOk(key) || out.includes(key)) continue
    out.push(key)
    if (out.length >= TK_EXCLUDED_ACCOUNTS_MAX) break
  }
  return out
}

/** What one walk of a transcript root touched: the folders it listed, the
 *  names those listings returned (files, folders and links alike), and the
 *  transcripts it found among them. */
export interface TkWalkCount { dirs: number; entries: number; files: number }
/** The last full pass over the transcript roots (2.1.3-beta.4): when it
 *  finished, how long it took, what each of the two walks touched (the
 *  projects folder's transcripts, and the sessions folders' rollouts), and
 *  how many of the files it found were opened to be read. A pass that reads
 *  only the transcripts the watcher reported walks nothing and is not one. */
export interface TkWalkStats { at: number; ms: number; transcripts: TkWalkCount; rollouts: TkWalkCount; filesRead: number }

/** Session attributions kept for a worker that is not listening, or for a
 *  supervisor that is not running (MP10): the latest per session, the oldest
 *  dropped past this many. */
export const TK_SESSION_ACCOUNTS_KEPT = 4096

/** A Claude session id as its transcript file names it, exactly: a lower-case
 *  UUID (usage track MP10). */
const TK_SESSION_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export function tkSessionUuidOk(id: unknown): id is string {
  return typeof id === 'string' && TK_SESSION_UUID_RE.test(id)
}
/** An account a Claude session can be attributed to (MP10): a Claude
 *  account's key, never "not recorded" and never another provider's. */
export function tkClaudeAccountKeyOk(key: unknown): key is TkAccountKey {
  return typeof key === 'string' && key.startsWith('claude:') && tkAccountKeyOk(key)
}

/** One billable unit, normalized across providers. */
export interface TkEvent {
  dedupKey: string        // claude: `c:${messageId}:${requestId}`  codex: `x:${sessionId}:${ordinal}`
  sessionId: string
  provider: TkProvider
  model: string           // raw, for display
  priceModel: string      // canonical pricing key, for the SQL cost join
  ts: number              // epoch ms
  cwd: string             // '' if unknown on this line
  inTok: number
  outTok: number
  cacheReadTok: number
  cacheCreateTok: number
  /** Whose usage (MP9); absent = not recorded. Stamped at ingest from the
   *  folder the transcript came from. */
  accountKey?: TkAccountKey
  /** 2.1.3-beta.44: the machine whose copy the line was in; absent = this computer. */
  machine?: string
}

/** Per-1M-token USD pricing (cacheWrite is 0 for codex). */
export interface TkPricing { input: number; output: number; cacheRead: number; cacheWrite: number }

export interface TkConfigDim { configId: string; label: string; workingDirectory: string }

/** Tokens by kind, and their sum (2.1.3-beta.4). Every model is counted,
 *  priced or not: a token count needs no price. */
export interface TkTokenTotals { input: number; output: number; cacheRead: number; cacheWrite: number; total: number }

/** Summary payload — constant size regardless of corpus. */
/** The headline figures; costs cover models with a price only (MP11).
 *  The token figures (2.1.3-beta.4) cover the same windows and filters as
 *  the costs beside them, and every model. */
export interface TkKpis {
  lifeToDateCostUsd: number
  last7dCostUsd: number
  prev7dCostUsd: number
  cacheEfficiencyPct: number
  cacheSavingsUsd: number
  lifeToDateTokens: TkTokenTotals
  last7dTokens: TkTokenTotals
}

/** One day of the daily series. The costs are of priced models only, and
 *  `byProvider` splits them (MP11); the tokens are of every model, and
 *  `tokensByProvider` splits their total the same way (2.1.3-beta.4). */
export interface TkDailyPoint {
  day: string
  costUsd: number
  byProvider: Record<TkProvider, number>
  tokens: TkTokenTotals
  tokensByProvider: Record<TkProvider, number>
}

export interface TkSummary {
  /** 2.1.3-beta.44: the figures hold usage of another machine. */
  machines?: boolean
  kpis: TkKpis
  /** Usage track MP11: the same figures for each provider. */
  kpisByProvider: Record<TkProvider, TkKpis>
  dailySeries: TkDailyPoint[]
  /** `costUsd` is null for a model with no price (MP11), never 0. */
  modelSplit: Array<{ model: string; costUsd: number | null; tokens: number }>
  /** MP11: the models in these figures that have no price, with their
   *  provider and tokens; their cost is in no figure. */
  unpriced: Array<{ model: string; provider: TkProvider; tokens: number }>
  cacheSplit: { inputUsd: number; outputUsd: number; cacheReadUsd: number; cacheCreateUsd: number }
  /** `costUsd` is null for a config whose usage has no price (MP11). */
  costByConfig: Array<{ configId: string | null; label: string; costUsd: number | null; sessions: number }>
  heatmap: Array<{ bucket: number; tokens: number }>
}

export interface TkSessionRow {
  sessionId: string
  /** 2.1.3-beta.44: what the session is asked for by, where that is not its id (one of another machine). */
  key?: string
  provider: TkProvider
  configId: string | null
  configLabel: string
  model: string
  /** Null when none of its models has a price (MP11). */
  costUsd: number | null
  /** Tokens of its models that have no price (MP11); 0 when all are priced. */
  unpricedTokens: number
  inTok: number
  outTok: number
  cacheReadTok: number
  cacheCreateTok: number
  msgCount: number
  lastTs: number
  /** Whose session (MP9): '' not recorded. */
  accountKey: TkAccountKey
}

export interface TkSessionsPage {
  rows: TkSessionRow[]
  nextCursor: { lastTs: number; sessionId: string } | null
}

export interface TkSessionDetail extends TkSessionRow {
  firstTs: number
  projectDir: string
  byModel: Array<{ model: string; costUsd: number | null; inTok: number; outTok: number; cacheReadTok: number; cacheCreateTok: number; msgCount: number }>
}

export interface TkIndexStatus {
  firstIndexComplete: boolean
  indexing: boolean
  filesDone: number
  filesTotal: number
  eventsTotal: number
  lastIndexAt: number | null
  /** Files the index could not open or read at all. They do NOT hold the index
   *  back — gating on one unreadable file left a first index unfinished for the
   *  life of the install — so this is how the user learns something is missing. */
  filesFailed?: number
  /** Non-null when the worker reported a fatal/uncorrelated error (e.g. a failed
   *  DB open). The renderer surfaces this instead of an endless 'indexing' state. */
  error?: string | null
  /** Usage track MP9: the one-off attribution of stored history to accounts,
   *  while it runs: re-reading the Codex history (files done of total), then
   *  rebuilding the daily and hourly rollups (rows done of total). Totals are
   *  whole throughout; only the split by provider and account is incomplete. */
  accountReread?: TkAccountReread | null
  /** True when Tokenomics is switched off in Settings (2.1.3-beta.4): no
   *  worker runs, nothing is read, and what was recorded before is kept. */
  off?: boolean
}

export interface TkAccountReread {
  stage: 'reread' | 'rebuild'
  done: number
  total: number
  /** Stage 1 before its files are counted: the list is being made, or the
   *  account folders are not named yet. */
  counting?: boolean
}

/** An account present in the stored usage (MP9). */
export interface TkAccountPresent { provider: TkProvider; accountKey: TkAccountKey }

/** `provider` and `accountKey` (MP9): only that provider's, or that account's,
 *  usage; `accountKey: ''` is the usage not recorded to any account.
 *  `excludeAccountKeys` (2.1.3-beta.4): the accounts Settings leaves out of
 *  every figure. Main adds it to a query; the page never sends it. */
export interface TkSummaryFilter { configId?: string | null; from?: number; to?: number; model?: string; provider?: TkProvider; accountKey?: TkAccountKey; excludeAccountKeys?: TkAccountKey[] }
export interface TkSessionsQuery extends TkSummaryFilter { search?: string; cursor?: { lastTs: number; sessionId: string } | null; limit?: number }
