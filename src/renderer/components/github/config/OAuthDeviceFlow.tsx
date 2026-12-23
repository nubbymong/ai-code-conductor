import { useEffect, useRef, useState } from 'react'
import {
  DialogOverlay,
  DialogPanel,
  DialogHeader,
  DialogBody,
  DialogFooter,
  DialogButton,
  useDialogEscape,
} from '../../ui/Dialog'
import { usePageCloseEffect, usePageKeep, useSurfaceOnScreen } from '../../../stores/paneOcclusionStore'
import { useContainFocus } from '../../../onboarding/contain-focus'
import { WaitColumn, WAIT_LATE_USER_MS } from '../../ui/Waiting'

/** Main's answer to a sign-in poll. */
type PollAnswer = { ok: boolean; profileId?: string; error?: string }

/** Ask main for the flow's outcome. Async, so a bridge that throws at once
 *  gives a rejected answer the card shows, as a failed poll does. */
async function askOnce(flowId: string): Promise<PollAnswer> {
  return window.electronAPI.github.oauthPoll(flowId)
}

/** Tell main to drop a sign-in nobody can finish here any more. The answer
 *  does not matter, and a bridge already torn down (the window closing) is
 *  no error. */
function releaseFlow(github: { oauthCancel?: (flowId: string) => Promise<unknown> } | undefined, flowId: string): void {
  try {
    void Promise.resolve(github?.oauthCancel?.(flowId)).catch(() => {})
  } catch {
    // ignore: there is nothing left to release it in
  }
}

interface Props {
  flow: {
    flowId: string
    userCode: string
    verificationUri: string
    interval: number
    expiresIn: number
  }
  onDone: () => void
  onCancel: () => void
}

export default function OAuthDeviceFlow({ flow, onDone, onCancel }: Props) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const openRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  // The card takes focus on its primary button the first time it can be seen,
  // and when it goes it gives focus back to whatever had it at that moment:
  // the button that started the sign-in (re-sign-in in AccountPanel, the setup
  // step). Without the first, focus stayed on that button, behind the card: a
  // focus ring on a background control, and a screen reader announcing it
  // instead of the sign-in. Without the second, focus was left on the page
  // body when the card closed.
  //
  // Only on screen. The card can mount in a hidden Settings tab (Ctrl+1 while
  // the sign-in is starting): it then takes no focus from the terminal in
  // front and records nothing to return to until its tab is shown again. It
  // gives focus back only if it is on screen as it goes and focus went with it
  // (focus is on the body): focus that something else has placed stays put.
  // That covers AddProfileModal, which hands focus to its own opener as it
  // closes, before this card's release runs, and React StrictMode's rehearsal
  // unmount, which leaves the card, and its focus, in place. In AddProfileModal
  // the card's own return point is the body (the form it replaces had focus,
  // and is gone), so it gives nothing back there.
  const onScreen = useSurfaceOnScreen()
  const onScreenRef = useRef(onScreen)
  onScreenRef.current = onScreen
  const returnTo = useRef<Element | null>(null)
  const tookFocus = useRef(false)
  useEffect(() => {
    if (!onScreen || tookFocus.current) return
    tookFocus.current = true
    returnTo.current = document.activeElement
    openRef.current?.focus()
  }, [onScreen])
  useEffect(() => () => {
    const to = returnTo.current
    if (!onScreenRef.current || !(to instanceof HTMLElement) || to === document.body || !document.contains(to)) return
    const now = document.activeElement
    if (now && now !== document.body) return
    to.focus()
  }, [])

  // Tab stays in the card while it shows: Copy, Cancel and Open GitHub, round
  // from the last to the first, and Shift+Tab from the first to the last. The
  // card covers the window and is the only way on, but Tab used to walk out of
  // it to the Settings controls behind the scrim, or to the button that opened
  // it. On screen only, like its Escape: a card left in a hidden tab holds no
  // keys. On the setup step the card is drawn inside the onboarding shell,
  // whose own Tab containment gives way to it (contain-focus.ts).
  useContainFocus(panelRef, onScreen)

  // Hold onDone in a ref so the polling effect can invoke it without listing
  // it as a dep. Inline-arrow props get a fresh identity on every parent
  // re-render, which would otherwise tear down and restart the poll mid-
  // flight — racing the in-flight main-side poll for the single-use
  // device_code. Observed as "GitHub says authorised but modal stays on
  // Waiting". onCancel is only called from the Cancel button handler
  // directly, so it doesn't need the ref indirection.
  const onDoneRef = useRef(onDone)
  useEffect(() => {
    onDoneRef.current = onDone
  }, [onDone])

  // The flow this card has finished with: signed in, or cancelled by the
  // user. Nothing more is sent for it after that: no second cancel, and no
  // cancel after a sign-in that succeeded.
  const endedFlow = useRef<string | null>(null)
  // The one poll for the flow. Main's oauthPoll runs its own long-lived loop
  // inside pollForAccessToken: it waits interval seconds between GitHub calls
  // and only returns once a token arrives, the flow is cancelled, or the
  // endpoint errors. So the card asks once per flow and awaits that one
  // answer, however many times the effect below runs for the flow.
  const poll = useRef<{ flowId: string; answer: Promise<PollAnswer> } | null>(null)
  // A cancel the effect's cleanup has put off by one turn of the event loop.
  // React StrictMode (every development run) unmounts and remounts the card
  // once as a rehearsal, at once and in place: the run that follows for the
  // same flow takes the cancel back. A real unmount has no such run, and the
  // cancel goes.
  const pendingCancel = useRef<{ flowId: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  // The flow the card holds now, for the two places that cancel one.
  const flowIdRef = useRef(flow.flowId)
  flowIdRef.current = flow.flowId
  const scheduleCancel = (flowId: string) => {
    if (endedFlow.current === flowId) return
    const github = window.electronAPI?.github
    const timer = setTimeout(() => {
      if (pendingCancel.current?.timer === timer) pendingCancel.current = null
      if (endedFlow.current === flowId) return
      endedFlow.current = flowId
      releaseFlow(github, flowId)
    }, 0)
    pendingCancel.current = { flowId, timer }
  }

  useEffect(() => {
    const flowId = flow.flowId
    const held = pendingCancel.current
    if (held && held.flowId === flowId) {
      clearTimeout(held.timer)
      pendingCancel.current = null
    }
    // The rehearsal's run reuses the poll the first run started. Starting a
    // second one raced the first for the single-use device code, and the old
    // cleanup left the card ignoring the answer: a sign-in that succeeded
    // stayed on Waiting.
    if (poll.current?.flowId !== flowId) poll.current = { flowId, answer: askOnce(flowId) }
    const answer = poll.current.answer
    let live = true
    void (async () => {
      try {
        const r = await answer
        if (!live || endedFlow.current === flowId) return
        if (r.ok && r.profileId) {
          endedFlow.current = flowId
          onDoneRef.current()
          return
        }
        if (r.error && r.error !== 'pending' && r.error !== 'cancelled') {
          setError(r.error)
        }
      } catch (e) {
        if (!live || endedFlow.current === flowId) return
        setError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => {
      // A hidden page's effects are all let go (PageHost): the card stops
      // listening here, and takes the one poll's answer again when it is shown.
      live = false
      // The flow was replaced by another while the card stays: cancel the old one.
      if (flowIdRef.current !== flowId) scheduleCancel(flowId)
    }
  }, [flow.flowId])

  // The card going away mid sign-in (its Settings tab closed, its page
  // closed, the setup step left): cancel the flow, as Cancel would. Otherwise
  // main kept polling GitHub for the code until it expired, and a sign-in
  // finished in the browser saved, or replaced, an account with nothing on
  // screen to say so. Not when its page is merely hidden: the sign-in goes on
  // while the user looks at a session.
  usePageCloseEffect(() => scheduleCancel(flowIdRef.current))
  // The card exists only while a sign-in runs, so its page is pinned, not
  // closed, when another page opens: closing it would cancel the sign-in.
  usePageKeep(true)

  const copy = async () => {
    // Clipboard access can reject when the window isn't focused or OS policy
    // blocks it. Swallow so the click doesn't surface as an unhandled promise
    // rejection; the button simply doesn't flip to "Copied" on failure.
    try {
      await navigator.clipboard.writeText(flow.userCode)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // ignore — user can still see and type the code
    }
  }

  const openGitHub = () => {
    // window.open is denied by setWindowOpenHandler; shell.openExternal enforces https-only.
    void window.electronAPI.shell.openExternal(flow.verificationUri)
  }

  const cancel = async () => {
    // Sent once: a second press, or the unmount that follows, sends nothing
    // more, and the poll's answer is no longer acted on.
    const first = endedFlow.current !== flow.flowId
    endedFlow.current = flow.flowId
    // Run oauthCancel in a try/finally so a rejected IPC (main crash, channel
    // torn down during shutdown) can't leave the modal open. The user clicked
    // Cancel, so always tear down the modal.
    try {
      if (first) await window.electronAPI.github.oauthCancel(flow.flowId)
    } catch {
      // ignore — we're cancelling anyway
    } finally {
      onCancel()
    }
  }

  // Escape is the third way out alongside Cancel and the panel's own controls;
  // it runs the same teardown so the device_code is always released.
  useDialogEscape(() => { void cancel() })

  return (
    <DialogOverlay>
      <DialogPanel panelRef={panelRef} labelledBy="gh-device-flow-title" width="w-full" style={{ maxWidth: '28rem' }}>
        <DialogHeader titleId="gh-device-flow-title" title="Sign in with GitHub" />

        <DialogBody>
          <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
            Open{' '}
            <code className="px-1 rounded" style={{ background: 'var(--surface-overlay)', color: 'var(--text-primary)' }}>
              {flow.verificationUri}
            </code>{' '}
            and enter this code:
          </p>
          <div
            className="flex items-center gap-3 p-4 rounded-lg mb-4"
            style={{ background: 'var(--surface-base)', border: '1px solid var(--border-subtle)' }}
          >
            <code className="text-xl font-mono tracking-wider flex-1 text-center" style={{ color: 'var(--text-primary)' }}>
              {flow.userCode}
            </code>
            <DialogButton onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </DialogButton>
          </div>
          {/* The sign-in is over once it has an error: it is not waiting. */}
          {!error && (
            <WaitColumn word="Waiting for you to complete auth in the browser" appearAfterMs={0} lateAfterMs={WAIT_LATE_USER_MS} testId="gh-device-wait" />
          )}
          {error && (
            <div className="text-xs mt-2" style={{ color: 'var(--status-danger)' }} role="alert" aria-live="polite">
              Error: {error}
            </div>
          )}
        </DialogBody>

        <DialogFooter>
          <DialogButton variant="ghost" onClick={cancel}>
            Cancel
          </DialogButton>
          {/* Was `bg-blue text-base`: `text-base` is a font SIZE, so the label
              inherited its colour and sat unreadable on the brand fill (#360).
              The primary variant owns both the fill and the on-brand text. */}
          <DialogButton variant="primary" onClick={openGitHub} ref={openRef}>
            Open GitHub
          </DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
