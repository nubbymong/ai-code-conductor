import { create } from 'zustand'
import type { DetachedRemote } from '../../shared/types'
import { REMOTE_DID_RE } from '../../shared/remote-machines'

/**
 * SSH Persistent — "Resume a Running Session" (Phase 1): the in-memory registry
 * of remote sessions the user LEFT RUNNING: tmux ones (a session an earlier
 * version kept there, which an Under tmux tab attaches to), and
 * (2.1.3-beta.19 section 1.2) ones the session helper keeps until they are
 * ended, each with its machine's device id (`mux: 'helper'`, `did`).
 *
 * Hydrated from session-state.json on restore (App.tsx) and folded back into it
 * by buildSessionState (session-persistence.ts), so an entry survives an app
 * restart. Lifecycle: `add` on Leave running; `remove` on reattach (Phase 3) or
 * End remote. No default export (project convention).
 */
/**
 * Upper bound on a hydrated registry.
 *
 * Every entry costs a card and a wait of its machine's owner of the tries in
 * main (which reads at most this many cards of a save), so an oversized file is
 * an amplifier pointed at whatever machines it names. A user with two hundred
 * remotes left running does not exist; a file that says so is corrupt or
 * hostile, and either way the tail is not worth honouring.
 */
export const DETACHED_REMOTES_MAX = 200

/**
 * Is this a DetachedRemote we can actually work with?
 *
 * `hydrate` reads session-state.json, which round-trips this array untouched by
 * design (the main-side loader migrates only `sessions`) — so what lands here is
 * whatever is on disk: a file edited by hand, written by an older build, or
 * truncated by a crash mid-write. The old check was `Array.isArray` alone, so a
 * `[null]` or a `{}` went straight into the store, and the first thing that
 * touched it threw: the cards' list and the registry's own readers read
 * `e.host` and `e.sessionId` of every row, and an unhandled rejection on each
 * save is not a degraded feature, it is a broken app.
 *
 * FAIL-OPEN PER ENTRY, the same posture as `sanitizeRestoredSpawnOptions`: a
 * malformed row is DROPPED and the rest of the registry survives. Losing one
 * card is recoverable (the remote is still on its host, and reattaching or
 * ending it is a config-driven action); losing the whole registry, or crashing
 * on it, is not. Only the fields something reads are required — `configId` and
 * `accountEmail` are optional in the type and stay optional here.
 */
function isUsableDetachedRemote(value: unknown): value is DetachedRemote {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const e = value as Record<string, unknown>
  return (
    typeof e.sessionId === 'string' && e.sessionId.length > 0 &&
    typeof e.host === 'string' && e.host.length > 0 &&
    typeof e.username === 'string' && e.username.length > 0 &&
    typeof e.remotePath === 'string' &&
    // A 'helper' entry is nothing without the machine whose helper keeps it.
    (e.mux === 'tmux' || e.mux === 'psmux' || (e.mux === 'helper' && typeof e.did === 'string' && REMOTE_DID_RE.test(e.did))) &&
    (e.did === undefined || typeof e.did === 'string') &&
    typeof e.label === 'string' &&
    typeof e.detachedAt === 'number' && Number.isFinite(e.detachedAt) &&
    (e.configId === undefined || typeof e.configId === 'string') &&
    (e.accountEmail === undefined || typeof e.accountEmail === 'string') &&
    // #54 destination fields: optional (absent on pre-#54 files), but when
    // present they drive the orphan decision, so a malformed one is a bad row.
    (e.port === undefined || (typeof e.port === 'number' && Number.isFinite(e.port))) &&
    (e.runtime === undefined || isUsableRuntime(e.runtime))
  )
}

/** A recorded runtime we can compare: an object whose `type` this build knows. */
function isUsableRuntime(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const t = (value as { type?: unknown }).type
  return t === 'host' || t === 'container'
}

/** A conversation id, as every resume target carries it (main's spawn schema checks the same form again). */
const RESUME_ID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

/**
 * 2.1.3-beta.42 (REACH41 PR 5): a card carries the conversation its session was on only on a helper card, and only as a conversation
 * id with a folder. Anything else is taken off the card and the card stays (the same entry is returned when there was nothing to take).
 */
function withCleanResume(e: DetachedRemote): DetachedRemote {
  if (e.resumeUuid === undefined && e.resumeCwd === undefined) return e
  const fine = e.mux === 'helper' && typeof e.resumeUuid === 'string' && RESUME_ID_RE.test(e.resumeUuid) && typeof e.resumeCwd === 'string' && e.resumeCwd !== ''
  if (fine) return e
  const { resumeUuid: _uuid, resumeCwd: _cwd, ...rest } = e
  return rest
}

/** Drop what cannot be used, then bound what is left. Exported so the boundary
 *  rule is tested against the real predicate rather than a copy of it. */
export function sanitizeRestoredDetachedRemotes(value: unknown): DetachedRemote[] {
  if (!Array.isArray(value)) return []
  return value.filter(isUsableDetachedRemote).slice(0, DETACHED_REMOTES_MAX).map(withCleanResume)
}

interface DetachedRemotesState {
  entries: DetachedRemote[]
  /** Add (or replace, by sessionId) a left-running remote. */
  add: (entry: DetachedRemote) => void
  /** Drop the entry for a session id (reattached / ended / stale). */
  remove: (sessionId: string) => void
  /** Replace the whole registry from persisted state on restore. */
  hydrate: (entries: DetachedRemote[] | undefined) => void
}

export const useDetachedRemotesStore = create<DetachedRemotesState>((set) => ({
  entries: [],
  add: (entry) =>
    set((s) => ({
      // Dedupe by sessionId: a re-detach of the same id supersedes the old
      // record rather than stacking a second, stale one.
      entries: [...s.entries.filter((e) => e.sessionId !== entry.sessionId), entry],
    })),
  remove: (sessionId) =>
    set((s) => {
      const entries = s.entries.filter((e) => e.sessionId !== sessionId)
      // Preserve array identity when nothing changed (no-op remove of an id that
      // was never registered — the common End-remote case), so subscribers don't
      // re-render on a teardown that touched no entry.
      return entries.length === s.entries.length ? s : { entries }
    }),
  hydrate: (entries) => set({ entries: sanitizeRestoredDetachedRemotes(entries) }),
}))
