/**
 * QWARN40: the one door Tell session types through, in the Restart warning
 * (lib/restartRun.ts tellSession) and in the close dialog (Close the app,
 * Update and restart: components/KeepRunningDialog.tsx). A module of its own so
 * the dialog does not bring the restart run's whole graph with it.
 */
import type { PromptButtonResult } from '../../shared/types'

/** Type `text` into the session as a prompt, once, and wait for nothing else.
 *  True when it went: sent, typed for the user to send, or dropped by the
 *  session's own rule. A refusal and a throw are both "not told". */
export async function submitTell(
  sessionId: string,
  text: string,
  submit: (args: { sessionId: string; text: string }) => Promise<PromptButtonResult> = (a) => window.electronAPI.pty.submitPrompt(a),
): Promise<boolean> {
  let r: PromptButtonResult | null = null
  try { r = await submit({ sessionId, text }) } catch { r = null }
  return !!r && (r.outcome === 'sent' || r.outcome === 'typed' || r.outcome === 'dropped')
}
