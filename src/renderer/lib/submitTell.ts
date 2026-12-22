/**
 * QWARN40: the one door Tell session types through, in the Restart warning
 * (lib/restartRun.ts tellSession) and in the close dialog (Close the app,
 * Update and restart: components/KeepRunningDialog.tsx). A module of its own so
 * the dialog does not bring the restart run's whole graph with it.
 */
import type { PromptButtonResult } from '../../shared/types'

export type SubmitTellDoor = (args: { sessionId: string; text: string }, onWaiting?: (drop: () => void) => void) => Promise<PromptButtonResult>

/** Type `text` into the session as a prompt, once, and wait for nothing else.
 *  True when it went: sent, typed for the user to send, or dropped by the
 *  session's own rule. A refusal and a throw are both "not told". #853: where
 *  the text waits for a turn to end, `onWaiting` is called with the way to
 *  take it back. */
export async function submitTell(
  sessionId: string,
  text: string,
  submit: SubmitTellDoor = (a, w) => window.electronAPI.pty.submitPrompt(a, w),
  onWaiting?: (drop: () => void) => void,
): Promise<boolean> {
  let r: PromptButtonResult | null = null
  try { r = await submit({ sessionId, text }, onWaiting) } catch { r = null }
  return !!r && (r.outcome === 'sent' || r.outcome === 'typed' || r.outcome === 'dropped')
}
