import React from 'react'
import { useSshCloseStore, endRemoteAndClose, leaveRunningAndClose } from '../stores/sshCloseStore'
import { useSessionStore } from '../stores/sessionStore'
import { DialogOverlay, DialogPanel, useDialogEscape, WINDOW_CLOSE_Z } from './ui/Dialog'
import { NdButton, NdChoices, NdFooter, NdTitle, WhereChip, type NdChoice } from './ui/NoticeDialogParts'
import { useContainFocus } from '../onboarding/contain-focus'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'

// SSH tmux enhancement (items 4 + 11): the confirmation shown when closing a
// PERSISTENT remote session. End session runs tmux kill-session + sidecar
// cleanup on the host (over a separate ssh exec), or ends it through the
// session helper that keeps it, then closes the tab. Leave running detaches
// only: the remote stays alive so it can be reattached later. Closing
// straight away (the old behaviour) silently stranded the remote, which is
// the exact wart this closes.
//
// 2.1.3-beta.34 (lane ND): drawn as the approved "Notices and dialogs" mockup
// v1 draws it (dlg-close): "Close <name>?" with where it runs (the harness
// logo, SSH with the link mark, the machine's own name), the two choices
// (Leave running, reattach later; End session, stops it there), Cancel and
// the action. Leave running is picked when it opens and the action says
// Close tab; picking End session turns the action into a red End session.
// No sentence (#565). The two choices are today's two behaviours, unchanged:
// leaveRunningAndClose and endRemoteAndClose (stores/sshCloseStore.ts).
//
// It paints on the top layer (WINDOW_CLOSE_Z), above the onboarding pages and
// the introduction's takeover and replay, and keeps Tab inside itself while
// open. Not the repo's useFocusTrap: that moves focus to the first control,
// the choices; the action keeps the focus it opens with, and it does the safe
// choice until End session is picked.

export type SshCloseChoice = 'leave' | 'end'

/** The words of the dialog (the approved mockup's). */
export const SSH_CLOSE_WORDS = {
  group: 'The session',
  leave: 'Leave running',
  leaveSub: 'reattach later',
  end: 'End session',
  endSub: 'stops it there',
  closeTab: 'Close tab',
  ending: 'Ending',
  cancel: 'Cancel',
} as const

const CHOICES: ReadonlyArray<NdChoice<SshCloseChoice>> = [
  { key: 'leave', name: SSH_CLOSE_WORDS.leave, sub: SSH_CLOSE_WORDS.leaveSub, testId: 'ssh-close-leave' },
  { key: 'end', name: SSH_CLOSE_WORDS.end, sub: SSH_CLOSE_WORDS.endSub, testId: 'ssh-close-end' },
]

export default function SshCloseDialog() {
  const pending = useSshCloseStore((s) => s.pending)
  const clear = useSshCloseStore((s) => s.clear)
  const session = useSessionStore((s) => (pending ? s.sessions.find((x) => x.id === pending.sessionId) ?? null : null))
  const [busy, setBusy] = React.useState(false)
  // The choice belongs to ONE question: every question opens on Leave
  // running, the safe one, with Close tab focused. This component stays
  // mounted (it draws nothing between questions), so the pick is tied to the
  // question itself (the store sets a new one for each close asked) and
  // dropped as soon as the question goes (Cancel, Escape, either choice):
  // End session picked, then Cancel, then the same tab closed again must
  // never open with the red End session focused.
  const [picked, setPicked] = React.useState<{ question: object; choice: SshCloseChoice } | null>(null)
  React.useEffect(() => { if (!pending) setPicked(null) }, [pending])
  useDialogEscape(pending ? clear : undefined, !busy)
  const panelRef = React.useRef<HTMLDivElement>(null)
  useContainFocus(panelRef, !!pending, { topmost: true })
  // Native panes paint above all HTML: hidden while this shows (the overlay
  // is `absolute`, and DialogOverlay holds that flag only for a `fixed` one).
  useOccludesNativePanes(!!pending)

  if (!pending) return null

  const choice: SshCloseChoice = picked?.question === pending ? picked.choice : 'leave'
  const end = async () => {
    setBusy(true)
    try {
      await endRemoteAndClose(pending.sessionId)
    } finally {
      setBusy(false)
    }
  }
  const leave = () => leaveRunningAndClose(pending.sessionId)
  const ending = choice === 'end'

  return (
    <DialogOverlay position="absolute" z={WINDOW_CLOSE_Z} testId="ssh-close-dialog">
      <DialogPanel key={pending.sessionId} width="w-[380px]" className="nd-dlg" labelledBy="ssh-close-heading" panelRef={panelRef}>
        <NdTitle id="ssh-close-heading" title={`Close ${pending.label}?`} where={session ? <WhereChip tab={session} testId="ssh-close-where" /> : undefined} />
        <NdChoices
          label={SSH_CLOSE_WORDS.group}
          choices={CHOICES}
          value={choice}
          onPick={(c) => setPicked({ question: pending, choice: c })}
          disabled={busy}
          testId="ssh-close-choices"
        />
        <NdFooter>
          <NdButton onClick={clear} disabled={busy} testId="ssh-close-cancel">{SSH_CLOSE_WORDS.cancel}</NdButton>
          <NdButton
            go={!ending}
            danger={ending}
            onClick={ending ? end : leave}
            disabled={busy}
            autoFocus
            testId="ssh-close-action"
            data-choice={choice}
          >
            {busy ? SSH_CLOSE_WORDS.ending : ending ? SSH_CLOSE_WORDS.end : SSH_CLOSE_WORDS.closeTab}
          </NdButton>
        </NdFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
