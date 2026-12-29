// The window a sign-in runs in where there is no panel for it: setup and the
// Switch account list (the Accounts page runs it in its right-hand panel). A shell round the parts:
// the run is the store's (stores/signInRunStore.ts), and this reads it and
// calls it. In the window Cancel, X and Escape all cancel (there is no card
// behind it to come back to); it says Stopping until main is done, keeps its
// page, and a page that closes cancels. A sign-in it did not start (one it was
// turned to by Show) is not ended by closing the window: only its Cancel does.
import React, { useEffect, useRef, useState } from 'react'
import type { IdentityColorKey } from '../../../../shared/identity-colors'
import { SIGN_IN_METHODS, type ProviderId, type SignInMethod } from '../../../../shared/providers'
import { useOnChange, usePageCloseEffect, usePageKeep } from '../../../stores/paneOcclusionStore'
import { providerView, useProviderAccountsStore } from '../../../stores/providerAccountsStore'
import { useSignInRunStore, type SignInRun, type StartSignIn } from '../../../stores/signInRunStore'
import { AccountsModal } from '../../settings/accounts/accounts-ui'
import { DialogBody, DialogHeader, useDialogEscape } from '../../ui/Dialog'
import { CONTINUE_WORD, SIGN_IN_ADD_TITLE, SIGN_IN_AGAIN_TITLE, SIGN_IN, noWayHere } from '../words'
import { busyLineOf, runOfBusy } from './busy'
import { AccountHead, InWindow } from './parts'
import { SignInAgainStep, type AgainDraft } from './SignInAgainStep'
import { SignInGo } from './SignInGo'
import { SignInRunBody } from './SignInRunBody'
import { SignInWays } from './SignInWays'

/** What the window was opened to do. */
export type SignInWindowOpen =
  /** A new account: `method` starts at once. Its name and colour are asked after. */
  | { kind: 'add'; method?: SignInMethod }
  | { kind: 'again'; accountId: string }

export interface SignInWindowProps {
  providerId: ProviderId
  open: SignInWindowOpen
  /** The overlay's stacking class, over a surface above the usual dialogs. */
  overlayZ?: string
  /** `signedIn`: it ended signed in as the account it was opened to sign in
   *  again (never for another account's sign-in it was turned to). */
  onClose: (signedIn: boolean) => void
  /** Opened to sign an account in again, the window is now about another one
   *  (a different account, or another person signed in): it stays open. */
  onOtherAccount?: () => void
}

const runOf = (id: string | null): SignInRun | undefined => useSignInRunStore.getState().runs.find((r) => r.id === id)

export function SignInWindow({ providerId, open, overlayZ, onClose, onOtherAccount }: SignInWindowProps) {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const provider = providerView(snapshot, providerId)
  const providerName = provider?.displayName ?? providerId
  const account = open.kind === 'again' ? snapshot?.accounts.find((a) => a.id === open.accountId) : undefined

  const [runId, setRunId] = useState<string | null>(null)
  const runs = useSignInRunStore((s) => s.runs)
  const run = runs.find((r) => r.id === runId) ?? null
  // "A different account" is chosen in the form: the window is about a new one.
  const [naming, setNaming] = useState<IdentityColorKey | null>(null)
  const [picked, setPicked] = useState<SignInMethod | null>(open.kind === 'add' ? open.method ?? null : null)

  // What was chosen to sign in again, for the form a stopped sign-in goes back to.
  const draft = useRef<AgainDraft | undefined>(undefined)
  const closed = useRef(false)
  const returning = useRef(false)
  const mounted = useRef(false)
  const current = useRef(runId)
  current.current = runId
  /** The runs this window started: closing it ends these alone. */
  const started = useRef(new Set<string>())
  const signedInOpened = (r: SignInRun) => open.kind === 'again' && r.kind === 'again' && r.accountId === open.accountId

  const closeOnce = (signedIn: boolean) => {
    if (closed.current) return
    closed.current = true
    onClose(signedIn)
  }

  const start = (input: StartSignIn) => {
    const answered = useSignInRunStore.getState().start(input)
    if (!answered.ok) return
    started.current.add(answered.runId)
    setRunId(answered.runId)
  }

  // What it was opened to do, done once: never again at a show of its page.
  useOnChange(() => {
    if (open.kind === 'add' && open.method && provider?.signInMethods[open.method]?.enabled) {
      start({ kind: 'add', providerId, method: open.method })
    }
  }, [])

  // How the run ends decides what the window does. One that is gone was
  // cancelled, left the list, or was let go by the Accounts page, which shows it
  // too: only one last seen signed in here ended signed in.
  const lastSeen = useRef<SignInRun | null>(null)
  if (run) lastSeen.current = run
  useOnChange(() => {
    if (!runId) return
    if (!run) {
      if (returning.current) { returning.current = false; setRunId(null); return }
      const last = lastSeen.current
      closeOnce(last?.id === runId && (last.state === 'done' || last.state === 'left') && signedInOpened(last))
      return
    }
    if (run.state === 'done') {
      // One this window did not start is let go by the Accounts page, which says what is left to say.
      if (started.current.has(run.id) || run.takenUp) useSignInRunStore.getState().dismiss(run.id)
      closeOnce(signedInOpened(run))
    }
  }, [run, runId])

  const otherTold = useRef(false)
  const other = open.kind === 'again' && !!run && (run.kind === 'add' || run.separate || run.accountId !== open.accountId)
  useEffect(() => {
    if (!other || otherTold.current) return
    otherTold.current = true
    onOtherAccount?.()
  }, [other, onOtherAccount])

  /** X, Escape and "Close": a finished run is let go, and so is one this window
   *  started whose setup main would not remove (it stays listed); any other this
   *  window started is cancelled; one it was only shown goes on, and the window
   *  closes. */
  const close = () => {
    returning.current = false
    if (!run) { closeOnce(false); return }
    const over = run.state === 'done' || run.state === 'left'
    if (over || (run.removeRefused && started.current.has(run.id))) {
      useSignInRunStore.getState().dismiss(run.id)
      closeOnce(over && signedInOpened(run))
      return
    }
    if (!started.current.has(run.id)) { closeOnce(false); return }
    void useSignInRunStore.getState().cancel(run.id)
  }
  /** The run's own Cancel: whoever started it. */
  const cancelRun = () => {
    if (!run) return
    returning.current = false
    void useSignInRunStore.getState().cancel(run.id)
  }

  // The page really closing (never a hide) cancels, as the window did before.
  // Queued behind the effects of a remount (StrictMode), and before any answer
  // of main's can be read, so a key is never sent after the window is gone.
  useEffect(() => { mounted.current = true }, [])
  usePageCloseEffect(() => {
    mounted.current = false
    queueMicrotask(() => {
      if (mounted.current || closed.current) return
      closed.current = true
      const left = runOf(current.current)
      if (!left || !started.current.has(left.id)) return
      const store = useSignInRunStore.getState()
      if (left.state === 'done' || left.state === 'left' || left.removeRefused) store.dismiss(left.id)
      else void store.cancel(left.id)
    })
  })
  // The window exists only while an account is being signed in or set up: its
  // page is kept, not closed, when another page opens.
  usePageKeep(true)
  // onBody: AccountsModal portals the window onto document.body.
  useDialogEscape(close, true, undefined, { onBody: true })

  if (!provider) return null

  const methods = SIGN_IN_METHODS.filter((m) => provider.signInMethods[m]?.enabled)
  const method = picked && methods.includes(picked) ? picked : methods[0] ?? null
  const showRun = (id: string) => { returning.current = false; setRunId(id) }
  // Back to this window's own form. One it was only turned to stands as it is:
  // its setup is not this window's to drop.
  const otherWay = (of: SignInRun) => {
    if (!started.current.has(of.id)) { returning.current = false; setRunId(null); return }
    returning.current = true
    // A setup main would not remove stands as it is, listed.
    if (of.removeRefused) useSignInRunStore.getState().dismiss(of.id)
    else void useSignInRunStore.getState().cancel(of.id)
  }
  // Who stands in the way of a new account's sign-in, and its line.
  const busy = run ? null : busyLineOf(runs, snapshot, providerId, providerName)

  const title = run
    ? (run.kind === 'again' ? SIGN_IN_AGAIN_TITLE : SIGN_IN_ADD_TITLE)
    : open.kind === 'again' && !naming ? SIGN_IN_AGAIN_TITLE : SIGN_IN_ADD_TITLE

  let body: React.ReactNode
  if (run) {
    body = (
      <SignInRunBody
        key={run.id}
        run={run}
        onCancel={cancelRun}
        onOtherWay={() => otherWay(run)}
        onClose={close}
        onDiscard={() => { returning.current = false; void useSignInRunStore.getState().discard(run.id) }}
        onShow={showRun}
      />
    )
  } else if (open.kind === 'again') {
    body = account && <SignInAgainStep account={account} draft={draft.current} onShow={showRun} onNaming={setNaming} onStart={(input, chosen) => { draft.current = chosen; start(input) }} />
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <AccountHead providerId={providerId} name={providerName} />
        <SignInWays providerId={providerId} methods={methods} chosen={method} onChoose={setPicked} experimental={(m) => provider.signInMethods[m]?.labelExperimental === true} none={noWayHere(providerName)} autoFocus />
        <SignInGo label={method === 'apiKey' ? CONTINUE_WORD : SIGN_IN} why={busy?.line ?? null}
          onShow={busy ? () => { const id = runOfBusy(busy); if (id) showRun(id) } : undefined}
          off={method === null} onGo={() => { if (method) start({ kind: 'add', providerId, method }) }} />
      </div>
    )
  }

  return (
    <AccountsModal labelledBy="sign-in-title" width="w-[400px]" testId="sign-in-window" overlayTestId="sign-in-overlay" focusKey={run ? run.state : 'form'} z={overlayZ}>
      <DialogHeader title={title} titleId="sign-in-title" onClose={close} closeTestId="sign-in-window-close" />
      <InWindow.Provider value={true}>
        <DialogBody>{body}</DialogBody>
      </InWindow.Provider>
    </AccountsModal>
  )
}
