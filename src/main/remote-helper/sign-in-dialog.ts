/**
 * The questions the askpass server asks the user (2.1.3-beta.26, planning
 * #487; askpass.ts AskpassDeps.ask): each is sent to the app window
 * (IPC.REMOTE_SIGN_IN_ASK) with an id and how long it waits, and is answered
 * once, by the renderer's RemoteSignInDialog (IPC.REMOTE_SIGN_IN_ANSWER, from
 * the app window only: remote-machines-handlers.ts), or by its wait running
 * out (no answer). An answer for an id not open, or one already answered, is
 * ignored. Nothing here logs an answer.
 *
 * This file imports nothing of Electron.
 */
import { randomBytes } from 'crypto'
import { REMOTE_SIGN_IN_WAIT_MS, signInAnswerProblem, type RemoteSignInAsk, type RemoteSignInQuestion, type RemoteSignInReply } from '../../shared/remote-sign-in'

export interface SignInDialogDeps {
  /** Show a question in the app window; false when there is none to show it. */
  send: (ask: RemoteSignInAsk) => boolean
  waitMs?: number
}

export class SignInDialogs {
  private readonly open = new Map<string, (r: RemoteSignInReply | null) => void>()

  constructor(private readonly d: SignInDialogDeps) {}

  /** Ask the user; their answer, or null (Cancel, no window, or no answer in time). */
  ask(q: RemoteSignInQuestion): Promise<RemoteSignInReply | null> {
    const id = randomBytes(16).toString('hex')
    const waitMs = this.d.waitMs ?? REMOTE_SIGN_IN_WAIT_MS
    return new Promise((resolve) => {
      // Once: answer() finds it open only until it is done, and a promise settles once.
      const done = (r: RemoteSignInReply | null) => {
        this.open.delete(id)
        clearTimeout(t)
        resolve(r)
      }
      const t = setTimeout(() => done(null), waitMs)
      t.unref?.()
      this.open.set(id, done)
      let sent = false
      try { sent = this.d.send({ id, kind: q.kind, machine: q.machine, subject: q.subject, firstConnection: q.firstConnection, waitMs }) } catch { sent = false }
      if (!sent) done(null)
    })
  }

  /** The renderer's answer to one open question: true when it answered one. */
  answer(a: unknown): boolean {
    if (!a || typeof a !== 'object') return false
    const { id, answer, keep } = a as { id?: unknown; answer?: unknown; keep?: unknown }
    if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) return false
    const done = this.open.get(id)
    if (!done) return false
    if (answer === null) { done(null); return true }
    if (signInAnswerProblem(answer) !== null) { done(null); return false }
    done({ answer: answer as string, keep: keep === true })
    return true
  }

  /** Questions open now (tests). */
  get openCount(): number {
    return this.open.size
  }
}
