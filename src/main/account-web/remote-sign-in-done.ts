/**
 * remote-sign-in-done.ts - a decoupling seam (plan 2.1.3-beta.32, lane L9).
 *
 * A sign-in tab signs an account in on another machine (remote-helper/index.ts
 * signInPty). When its sign-in program ends with exit code 0 and the machine
 * then reads the account as signed in there, the tab closes itself (D49), and
 * the account's sign-in window (sign-in-link.ts), which showed the CLI's code
 * page for it, has nothing left to do: it closes too, so no sign-in surface is
 * left behind (the owner's beta.31 report on #550: it "doesnt close after its
 * pointless").
 *
 * The remote module emits here, importing only this zero-dependency module:
 * importing sign-in-link.ts there would drag Electron and the account-web
 * graph into a module that has neither (as partition-revocation.ts keeps
 * sign-in.ts narrow). The owner subscribes at app start
 * (claude-web-wiring.ts). Handlers run synchronously, one after another.
 *
 * No default export (project convention).
 */
type SignInDoneHandler = (profileId: string) => void

const handlers = new Set<SignInDoneHandler>()

/** Subscribe a handler (idempotent for the same function reference). */
export function onRemoteSignInDone(handler: SignInDoneHandler): void {
  handlers.add(handler)
}

/** This account's sign-in on another machine ended signed in. */
export function notifyRemoteSignInDone(profileId: string): void {
  for (const handler of [...handlers]) {
    try { handler(profileId) } catch { /* one handler must not stop the rest */ }
  }
}

/** Tests only: drop all subscribers. */
export function _resetRemoteSignInDoneForTest(): void {
  handlers.clear()
}
