/**
 * QWARN40: the one door Tell session types through, in the Restart warning
 * (lib/restartRun.ts tellSession) and in the close dialog (Close the app,
 * Update and restart: components/KeepRunningDialog.tsx). A module of its own so
 * the dialog does not bring the restart run's whole graph with it.
 */
import type { PromptButtonResult } from '../../shared/types'

export type SubmitTellDoor = (args: { sessionId: string; text: string }, onWaiting?: (drop: (() => void) | null) => void) => Promise<PromptButtonResult>

/** Type `text` into the session as a prompt, once, and wait for nothing else.
 *  True when it went: sent, typed for the user to send, or dropped by the
 *  session's own rule. A refusal and a throw are both "not told"; 'maybe'
 *  (#853): refused, but written before the answer, so it may be there. Where
 *  the text waits (for a turn to end, or any wait of 3 s or more),
 *  `onWaiting` is called with the way to take it back, or null while it is
 *  being typed (#904). */
export async function submitTell(
  sessionId: string,
  text: string,
  submit: SubmitTellDoor = (a, w) => window.electronAPI.pty.submitPrompt(a, w),
  onWaiting?: (drop: (() => void) | null) => void,
): Promise<boolean | 'maybe'> {
  let r: PromptButtonResult | null = null
  try { r = await submit({ sessionId, text }, onWaiting) } catch { r = null }
  if (r?.outcome === 'not-sent' && r.typed === true) return 'maybe'
  return !!r && (r.outcome === 'sent' || r.outcome === 'typed' || r.outcome === 'dropped')
}
