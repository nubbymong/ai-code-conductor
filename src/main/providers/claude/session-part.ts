// S2.7, second part (the unified session, phase 3): what Claude Code keeps
// for one run, its run part. The run part is the session directory's
// RunPart.part for this provider's runs, opaque there and in pty-manager.ts;
// only this folder reads it. It is made by the launch's bind (and a
// take-over's), after its process started and before its adoption, so no
// start that waits (a refresh wait, the project gate, a preparation) holds
// one: every wait comes before the process. A launch that fails before its
// adoption lets go of it by the tab's id (the directory's dropSpawnClaims).
import * as os from 'os'
import * as path from 'path'
import type { ProviderId } from '../../../shared/providers'
import type { LifecycleCore } from '../types'
import { CLAUDE_TRANSCRIPTS_MAX } from '../types'
import { keepNotIndexedWindow, closeHeldNotIndexedWindow, conversationKey } from '../../logging/indexing-gaps'
import { claudeFolderKey, claudeProjectsRootKey, normaliseClaudeFolder } from '../../logging/claude-folder-key'
import { claudeProjectDirName, UUID_RE, canonicalizeTranscriptPath } from '../../logging/transcript-discovery'

/** The id this package's run parts and tab facts are kept under. */
const OWN_ID: ProviderId = 'claude'

/** What Claude Code keeps for one run: before S2.7's second part, two
 *  stores of pty-manager.ts keyed by the tab's id, each named beside its
 *  field. Each is let go of by the teardown's second part (unbindRunPart
 *  below), reached by the tab's id: at every kill and at the session's end. */
interface OwnRunPart {
  /** claudeTranscripts (P3.16, M1): the transcript the run is on, canonical,
   *  the latest its hooks or status line named (or its exact resume at
   *  launch), for the windows written while not indexed. Bounded. */
  transcript: string | null
  /** claudeFolders (P3.16 round 1, N1, N4): its projects folder, the
   *  canonical one its transcripts are bound under (from its launch folder);
   *  only a `<uuid>.jsonl` directly in it is taken as its transcript. Set at
   *  its launch; bounded. */
  folder: string | null
}

/** Each field's runs, oldest first: named again, a run is the newest; past
 *  CLAUDE_TRANSCRIPTS_MAX runs holding that field, the oldest one's goes.
 *  Before, each of the two maps was bounded by the tab's id the same way (a
 *  map keeps a key's order from its last set when it is deleted first); a
 *  tab's run lets go of its fields at its kill, before the tab's next run
 *  holds any, so each order holds one run of a tab at most. A package's own
 *  record of its runs, keyed by the run part and not the tab, so the session
 *  contract (S2.10) does not count it. */
const transcriptOrder = new Set<OwnRunPart>()
const folderOrder = new Set<OwnRunPart>()

function holdNewest(order: Set<OwnRunPart>, part: OwnRunPart, letGo: (oldest: OwnRunPart) => void): void {
  order.delete(part)
  order.add(part)
  while (order.size > CLAUDE_TRANSCRIPTS_MAX) {
    const oldest = order.values().next().value
    if (oldest === undefined) break
    order.delete(oldest)
    letGo(oldest)
  }
}

const newPart = (): OwnRunPart => ({ transcript: null, folder: null })

/** The part a read or a release by the tab's id reaches (the walk's run, the
 *  current run, the spawn under way), when it is this provider's. */
export function reachedPart(sessionId: string, core: LifecycleCore): OwnRunPart | undefined {
  const found = core.partOf(sessionId)
  return found?.id === OWN_ID ? (found.part as OwnRunPart) : undefined
}

/** The spawn under way's part, made now when it has none: the launch's bind
 *  and a take-over's, once the process has started. */
export function makeRunPart(sessionId: string, core: LifecycleCore): void {
  core.spawnPartOf(sessionId, OWN_ID, newPart)
}

/** P3.16 round 1 (N1): a local Claude session's projects folder, from the
 *  folder it is launched in (as the transcript binder binds it). Round 2
 *  (Q1): the folder Claude Code names for it (its real path, on Windows too
 *  since fixer 3, F6; past 200 characters, the name cut with the folder's
 *  hash). `reached`: this provider's run part, when the door that called
 *  already found it by the tab's id (looked up here when omitted). */
export function noteRunFolder(sessionId: string, launchCwd: string, core: LifecycleCore, reached?: unknown): void {
  if (typeof launchCwd !== 'string' || !launchCwd) return
  const part = (reached as OwnRunPart | undefined) ?? reachedPart(sessionId, core)
  if (!part) return
  part.folder = path.join(os.homedir(), '.claude', 'projects', claudeProjectDirName(launchCwd))
  holdNewest(folderOrder, part, (oldest) => { oldest.folder = null })
}

/** P3.16 (M1), round 1 (N2, N4): a Claude session is on the transcript at
 *  `transcriptPath` (its hook or status line said so, or its exact resume).
 *  Taken only as a `<uuid>.jsonl` directly in the session's own projects
 *  folder, or (round 2, Q3) directly in another project's folder under the
 *  Claude projects root (a /resume across projects); a subagent's transcript,
 *  or a path anywhere else, is not its conversation. Kept for the windows;
 *  while the session runs not indexed, that conversation's window opens from
 *  the moment it became not indexed and stays open beside the others it named
 *  until the session ends, and its folder's window, if it held one, closes
 *  now. Round 2 (Q2): past the most windows a session holds, a name is covered
 *  from that same moment until the session ends instead: by its own folder's
 *  window, opened again, or for another project's folder by one on the
 *  projects root, so no name the session gives is in no window. Only the name
 *  and folder are used; nothing is read. `reached`: as for noteRunFolder
 *  (every hook event of a session comes here: the part is found once). */
export function noteTranscript(sessionId: string, transcriptPath: string, core: LifecycleCore, reached?: unknown): void {
  if (typeof sessionId !== 'string' || !sessionId || typeof transcriptPath !== 'string') return
  const part = (reached as OwnRunPart | undefined) ?? reachedPart(sessionId, core)
  const folder = part?.folder
  if (!part || !folder) return
  const canonical = canonicalizeTranscriptPath(transcriptPath)
  if (!canonical) return
  const name = path.basename(canonical)
  if (!/\.jsonl$/.test(name) || !UUID_RE.test(name.slice(0, -'.jsonl'.length))) return
  const projectsRoot = path.join(os.homedir(), '.claude', 'projects')
  const ownFolder = normaliseClaudeFolder(path.dirname(canonical)) === normaliseClaudeFolder(folder)
  if (!ownFolder && normaliseClaudeFolder(path.dirname(path.dirname(canonical))) !== normaliseClaudeFolder(projectsRoot)) return
  part.transcript = canonical
  holdNewest(transcriptOrder, part, (oldest) => { oldest.transcript = null })
  const notIndexed = core.notIndexedOf(sessionId)
  if (notIndexed?.provider === OWN_ID) {
    const now = Date.now()
    let kept: ReturnType<typeof keepNotIndexedWindow> = 'invalid'
    try { kept = keepNotIndexedWindow(sessionId, conversationKey(canonical), notIndexed.since, now) } catch { /* best-effort */ }
    if (kept === 'full') {
      const cover = coverKey(folder, canonical)
      try { keepNotIndexedWindow(sessionId, cover, notIndexed.since, now, { cover: true }) } catch { /* best-effort */ }
    } else {
      // A cover window is left open (indexing-gaps closes only the folder's first one).
      try { closeHeldNotIndexedWindow(sessionId, claudeFolderKey(folder), now) } catch { /* best-effort */ }
    }
  }
}

/** The session became not indexed (pty-manager.ts markSessionNotIndexed, for
 *  a session that runs Claude Code): its first window is written at once,
 *  the transcript its run is on, or while it has named none, its projects
 *  folder. */
export function openNotIndexedWindows(sessionId: string, since: number, now: number, core: LifecycleCore): void {
  const part = reachedPart(sessionId, core)
  const named = part?.transcript ?? undefined
  const folder = part?.folder ?? undefined
  const key = named ? conversationKey(named) : folder ? claudeFolderKey(folder) : null
  let kept: ReturnType<typeof keepNotIndexedWindow> = 'invalid'
  if (key) { try { kept = keepNotIndexedWindow(sessionId, key, since, now, { writeNow: true }) } catch { /* best-effort */ } }
  // PR-level ADR-009 round 1 (C2): past the record's cap with every
  // conversation open, it is covered as past its own cap (noteTranscript).
  if (kept === 'full' && folder) {
    const cover = named ? coverKey(folder, named) : claudeFolderKey(folder)
    try { keepNotIndexedWindow(sessionId, cover, since, now, { writeNow: true, cover: true }) } catch { /* best-effort */ }
  }
}

/** P3.16a round 2 (Q2, Q3): the window that covers a transcript a Claude
 *  session named when it can have none of its own: its own folder's, or for a
 *  transcript of another project's folder the projects folders' root's. */
function coverKey(folder: string, canonical: string): string {
  const ownFolder = normaliseClaudeFolder(path.dirname(canonical)) === normaliseClaudeFolder(folder)
  return ownFolder ? claudeFolderKey(folder) : claudeProjectsRootKey(path.join(os.homedir(), '.claude', 'projects'))
}

/** The teardown's second part, this provider's half (launch-bindings.ts
 *  unbindLaunchTelemetry): the transcript and the folder the run was on are
 *  not the next launch's. Nothing to stop: no telemetry. */
export function unbindRunPart(sessionId: string, core: LifecycleCore): null {
  const part = reachedPart(sessionId, core)
  if (part) {
    part.transcript = null
    part.folder = null
    transcriptOrder.delete(part)
    folderOrder.delete(part)
  }
  return null
}

/** The transcript the run the tab's id reaches is on, or undefined. */
export function namedTranscript(sessionId: string, core: LifecycleCore): string | undefined {
  return reachedPart(sessionId, core)?.transcript ?? undefined
}

/** The teardown ledger's reader (launch-bindings.ts sessionStoresForTest):
 *  each fact under the ledger's name, read from the parts the tab's runs
 *  still carry and from its slot. */
export function partFactsForTest(sessionId: string, core: LifecycleCore): Record<string, boolean> {
  const parts = core.tabPartsOf(sessionId, OWN_ID) as OwnRunPart[]
  return {
    claudeTranscripts: parts.some((p) => p.transcript !== null),
    claudeFolders: parts.some((p) => p.folder !== null),
    lastResumeTarget: resumeTarget(sessionId, core) !== undefined,
  }
}

// The conversation a respawn of the tab captured before its own kill
// (restart-resume-target.ts), kept for the launch that follows: before S2.7's
// second part pty-manager.ts's lastResumeTarget, keyed by the tab. A tab fact
// (the tab's slot), unbounded as that map was. Kept after the respawn's own
// kill, so a capture survives it; read and let go of by the Claude Code launch
// that follows (takeResumeTarget: its spawn holds the tab's record until its
// adoption); let go of at every later kill (the cleanup's resumeTarget row) and
// by a start that asks for a new conversation (dropResumeTarget).
const RESUME = 'resumeTarget'
type ResumeTarget = { uuid: string; cwd: string }

export function keepResumeTarget(sessionId: string, target: ResumeTarget, core: LifecycleCore): void {
  core.setTabFact(sessionId, OWN_ID, RESUME, target, Infinity)
}
export function resumeTarget(sessionId: string, core: LifecycleCore): ResumeTarget | undefined {
  return core.tabFact(sessionId, OWN_ID, RESUME) as ResumeTarget | undefined
}
export function dropResumeTarget(sessionId: string, core: LifecycleCore): void {
  core.dropTabFact(sessionId, OWN_ID, RESUME)
}
export function takeResumeTarget(sessionId: string, core: LifecycleCore): ResumeTarget | undefined {
  return core.takeTabFact(sessionId, OWN_ID, RESUME) as ResumeTarget | undefined
}
