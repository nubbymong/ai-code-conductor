// src/main/attention-state.ts
// What the attention source keeps per session between its hook events (#861): the
// questions that wait for the user, the calls its agents have open, and the mark a
// finished turn arms for a CLI that says nothing of its own when it waits. A leaf
// module (no imports), so the release table's held row idleMarks can drop all three
// without loading the attention source's IPC side.

/** One pending mark per session: the timer, and how to stop it. */
export interface IdleMark {
  handle: ReturnType<typeof setTimeout>
  clear: (h: ReturnType<typeof setTimeout>) => void
}
export const idleMarks = new Map<string, IdleMark>()

/**
 * One question that waits for the user.
 *  - 'approval': a permission the CLI asks for (PermissionRequest).
 *  - 'ask': a tool by which the assistant asks a question (SessionProvider.questionTools).
 *  - 'elicitation': a question of an MCP server.
 *  - 'notice': told only by a notification, which names no call.
 *  - 'screen': a question on the screen that no hook tells of.
 */
export interface PendingQuestion {
  kind: 'approval' | 'ask' | 'elicitation' | 'notice' | 'screen'
  /** The agent that asked (`agent_id`); absent: the main agent, or none named. */
  agent?: string
  turn?: string
  tool?: string
  /** The call it is about, where known (an approval's request carries no call
   *  id: it is the open call the request pairs with). */
  callId?: string
  /** An approval's, where which call it asks for is not certain: the ids of
   *  those it may be, less each that has ended. The end of one of them ends
   *  nothing while another is left. */
  among?: Set<string>
  /** An approval's that came before its own call's PreToolUse: a digest of
   *  what it asks to do, to know that call by. Kept until then, never logged. */
  input?: string
  /** An approval's, for a CLI that does not wait for its hooks: no call is known
   *  to be its own yet. With input, the request came before its own call's
   *  PreToolUse, which is then taken as its own, once. */
  awaitingOwnPre?: boolean
  /** An approval's, for such a CLI, where the events carry no input: until when
   *  (an event's ts) a PreToolUse of its agent, turn and tool may be its own,
   *  and so joins `among`. None is taken for certain. */
  joinUntil?: number
  /** The order in which the questions were raised, for a reading of the screen:
   *  one asked before a question came says nothing of it. */
  seq?: number
  /** Its screen has been read showing a question since it was raised. */
  shown?: boolean
  /** A 'screen' question drawn above the composer, which it leaves free (#882):
   *  the user's next prompt ends it, as the screen does. */
  aboveComposer?: true
}
export const pendingQuestions = new Map<string, PendingQuestion[]>()

/** A PreToolUse whose PostToolUse has not come: its agent, turn, tool and call
 *  id, when the app received it (the event's ts), and a digest of its input
 *  where the event carries it (kept in memory with the call, never logged). */
export interface OpenCall {
  agent?: string
  turn?: string
  tool?: string
  callId?: string
  at: number
  input?: string
}
export const openCalls = new Map<string, OpenCall[]>()

/** #880: whether the CLI itself says it is asking: a question its hooks or its
 *  notification raised that has not ended. A 'screen' question is the app's own
 *  reading of the screen, not its report. */
export function isAsking(sessionId: string): boolean {
  return pendingQuestions.get(sessionId)?.some((q) => q.kind !== 'screen') === true
}

/** The most questions, and open calls, kept for a session: the bound for an end
 *  that never comes (a question or a call is otherwise let go of by its own
 *  events, or its agent's turn end). */
export const PENDING_MAX = 64

/** Drop the session's pending mark (its timer stopped), its questions and its
 *  open calls: its run ended, restarted or moved to another account. */
export function clearAttentionState(sessionId: string): void {
  const mark = idleMarks.get(sessionId)
  if (mark) {
    idleMarks.delete(sessionId)
    try { mark.clear(mark.handle) } catch { /* already gone */ }
  }
  pendingQuestions.delete(sessionId)
  openCalls.delete(sessionId)
}

/** Test seam: drop everything. */
export function _clearAllAttentionStateForTest(): void {
  for (const id of [...idleMarks.keys()]) clearAttentionState(id)
  pendingQuestions.clear()
  openCalls.clear()
}
