// A key passphrase or a password the user types for the session helper's ssh
// (2.1.3-beta.26, planning #487): main asks (remote-helper/askpass.ts, through
// remote-helper/sign-in-dialog.ts and IPC.REMOTE_SIGN_IN_ASK), the renderer's
// RemoteSignInDialog shows it, and its answer comes back once
// (IPC.REMOTE_SIGN_IN_ANSWER). Shared by both processes.

/** How long a question waits for the user's answer. */
export const REMOTE_SIGN_IN_WAIT_MS = 90_000
/** The longest answer, in bytes (askpass.rs ANSWER_MAX). */
export const REMOTE_SIGN_IN_ANSWER_MAX = 1024

/** What one ssh asks. */
export interface RemoteSignInQuestion {
  kind: 'passphrase' | 'password'
  /** The machine, as `user@host:port`. */
  machine: string
  /** A passphrase's key file as ssh names it; a password's `user@host` as ssh's prompt names it. */
  subject: string
  /** The machine's first connection from the app (Add): its host key is
   *  accepted as ssh's accept-new does, with no question. */
  firstConnection: boolean
}

/** A question as the renderer gets it: its id, and how long it waits. */
export interface RemoteSignInAsk extends RemoteSignInQuestion {
  id: string
  waitMs: number
}

/** The user's answer, and whether the app keeps it in memory for the rest of the run. */
export interface RemoteSignInReply {
  answer: string
  keep: boolean
}

/** What the renderer sends back: an answer, or null (Cancel, or the dialog closed). */
export interface RemoteSignInAnswer {
  id: string
  answer: string | null
  keep: boolean
}

/** Why an answer cannot go to ssh's prompt, or null. */
export function signInAnswerProblem(answer: unknown): string | null {
  if (typeof answer !== 'string' || answer === '') return 'nothing was typed'
  if (/[\r\n\0]/.test(answer)) return 'it holds a line break'
  if (new TextEncoder().encode(answer).length > REMOTE_SIGN_IN_ANSWER_MAX) return 'it is longer than 1024 bytes'
  return null
}

/** The dialog's words for a question. */
export function remoteSignInText(q: Pick<RemoteSignInQuestion, 'kind' | 'machine' | 'subject' | 'firstConnection'>): { title: string; prompt: string; label: string; note: string | null } {
  const passphrase = q.kind === 'passphrase'
  return {
    title: passphrase ? 'Key passphrase' : 'Password',
    prompt: passphrase
      ? `The ssh to ${q.machine} asks for the passphrase of the key ${q.subject}.`
      : `The ssh to ${q.machine} asks for the password of ${q.subject}.`,
    label: passphrase ? 'Passphrase' : 'Password',
    note: !passphrase && q.firstConnection
      ? 'This is the app\'s first connection to this machine: its host key was accepted with no question, as ssh\'s accept-new does. Type the password only if this is the machine you mean.'
      : null,
  }
}
