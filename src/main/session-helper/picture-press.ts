// The one-use key of a picture, and the end of its turn (lane MACP41, stage 2 of the first lane
// of 2.1.3-beta.42, issue 813; docs/remote/helper-protocol.md section 15, "The session's picture").
//
// On a machine the account's sessions share one clipboard, a picture's paste key that arrives late
// pastes somebody else's picture. So the key is not typed through the tab's write (which queues
// while the link is off, and whose queue a reconnect carries to the next connection). It goes
// through this press, made at `file.stored` for the connection that got that answer:
//  - it is pressed once, as one raw frame on the terminal channel, by that connection only;
//  - it waits in the connection's input queue (behind a ping, or sent back as not taken, for a
//    resend) and in nowhere else: it is dropped, never carried, when the link closes, when the
//    15 s window after `file.stored` is over, when the door has answered, or when the tab is no
//    longer the one the picture was sent for;
//  - it says when it is really written (the placeholder wait starts then, not when the key was
//    handed over);
//  - when the door has answered, `settle()` withdraws a key that has not left and says whether it
//    had (a key that never left counts as never sent, so the turn ends with `file.done`);
//  - `done()` is the app's `file.done`: from this connection only, to a holder that offers
//    `picture` only, once.
// Clocks are passed in; nothing here sleeps for a real deadline in a test.
import { PICTURE_KEY_WINDOW_MS } from './protocol'

/** What a press came to: the key was written, the window was over (or the door had answered), or
 *  the link is not the one the picture was sent on. */
export type PressOutcome = 'sent' | 'expired' | 'link-changed'

/** What the door gets for one picture: it presses its key once, then settles. */
export interface PictureKey {
  /** Press `key` (the assistant's paste key) once. Resolves when it is written to the connection. */
  press(key: string): Promise<PressOutcome>
  /** The door answered: a key not yet written is withdrawn for good. True when the key had left
   *  (written and not sent back as not taken). */
  settle(): boolean
  /** End the picture's turn on the holder (`file.done`), from the connection that sent it. */
  done(): void
}

/** A clock that is passed in. `after` returns a way to cancel. */
export interface PressClock {
  after(ms: number, run: () => void): () => void
}

export const REAL_PRESS_CLOCK: PressClock = {
  after(ms, run) {
    const t = setTimeout(run, ms)
    t.unref?.()
    return () => clearTimeout(t)
  },
}

/** What a press needs of the connection it is tied to. */
export interface PressHost {
  /** The connection is open. */
  isOpen(): boolean
  /** The tab still uses this connection, attached (HelperPty's own answer). */
  isCurrent(): boolean
  /** Put the key's frame in the connection's input queue; the connection calls back. */
  enqueue(chunk: Buffer, turn: PictureTurn): void
  /** Take the key's frame out of the queue, if it is still there. */
  withdraw(chunk: Buffer): void
  /** The holder offers `picture`: only then does it take `file.done`. */
  offersDone(): boolean
  /** Send `file.done` for `put` on this connection. */
  sendDone(put: number): void
}

export class PictureTurn implements PictureKey {
  private chunk: Buffer | null = null
  private pressed = false
  private left = false
  private ended = false
  private expired = false
  private doneSent = false
  private resolve: ((o: PressOutcome) => void) | null = null
  private readonly cancelDeadline: () => void

  constructor(private readonly host: PressHost, private readonly put: number, clock: PressClock = REAL_PRESS_CLOCK) {
    this.cancelDeadline = clock.after(PICTURE_KEY_WINDOW_MS, () => this.deadline())
  }

  press(key: string): Promise<PressOutcome> {
    if (this.pressed || this.ended || this.expired) return Promise.resolve('expired')
    this.pressed = true
    if (!this.host.isOpen() || !this.host.isCurrent()) return Promise.resolve('link-changed')
    const chunk = Buffer.from(key, 'utf8')
    this.chunk = chunk
    const said = new Promise<PressOutcome>((resolve) => { this.resolve = resolve })
    this.host.enqueue(chunk, this)
    return said
  }

  settle(): boolean {
    if (!this.ended) {
      this.ended = true
      this.cancelDeadline()
      if (!this.left) this.drop('expired')
    }
    return this.left
  }

  done(): void {
    this.ended = true
    this.cancelDeadline()
    if (this.doneSent) return
    this.doneSent = true
    if (!this.host.isOpen() || !this.host.offersDone()) return
    this.host.sendDone(this.put)
  }

  // -- the connection's calls ---------------------------------------------------------------------

  /** The connection is about to write the key's frame: false when it must not (it is dropped). */
  mayWrite(): boolean {
    if (this.ended || this.expired) { this.drop('expired'); return false }
    if (!this.host.isCurrent()) { this.drop('link-changed'); return false }
    return true
  }

  /** The key's frame was written to the stream. */
  written(): void {
    this.left = true
    const say = this.resolve
    this.resolve = null
    say?.('sent')
  }

  /** The holder did not take the key's frame: the connection puts it back for a resend, if this
   *  says it may (the window is not over, the door has not answered, the link is still this one). */
  sentBack(): boolean {
    this.left = false
    if (this.ended || this.expired || !this.host.isOpen() || !this.host.isCurrent()) {
      this.drop('expired')
      return false
    }
    return true
  }

  /** The connection closed. A key that never left is dropped, and said so. */
  closed(): void {
    this.cancelDeadline()
    this.drop('link-changed')
  }

  private deadline(): void {
    this.expired = true
    // A key written in time is not recalled: only one still in the queue is withdrawn.
    if (!this.left) this.drop('expired')
  }

  private drop(says: PressOutcome): void {
    const chunk = this.chunk
    this.chunk = null
    if (chunk) this.host.withdraw(chunk)
    const say = this.resolve
    this.resolve = null
    say?.(says)
  }
}
