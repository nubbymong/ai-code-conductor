// The dialog of Delete conversation and Delete all conversations: the Logs page's own (its More, and the open
// conversation's), and the Delete all of the Settings Logs group (LOGS40 PR 4: Clear index left Security, and the Logs page
// cannot be opened while Logging is off). A title, what it is about (the conversation's own name, or how many), a failure if
// there was one, Cancel and the red button.
//
// It is a modal: focus goes into it on Cancel (never on the red button), Tab stays inside, and focus goes back to what opened
// it when it closes. While a delete is under way (busy) Cancel and Escape are off.
import { useRef } from 'react'
import { DialogBody, DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel, useDialogEscape } from '../ui/Dialog'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useOnChange } from '../../stores/paneOcclusionStore'
import { WaitEdge } from '../ui/Waiting'
import type { DeleteConversationResult } from '../../../shared/logs-conversations'

/** Why a Delete came back without a deletion: it is live, or it could not be done. */
export type DeleteRefusal = 'live' | 'failed'

/** The refusal in a delete's answer, or null when it was deleted. */
export const refusalOf = (res: DeleteConversationResult | null | undefined): DeleteRefusal | null =>
  res && res.deleted === true ? null : res && res.deleted === false && 'live' in res && res.live ? 'live' : 'failed'

/** The words of a Delete that came back without a deletion. */
const REFUSED_WORDS: Readonly<Record<DeleteRefusal, string>> = { live: 'Still live', failed: 'Could not delete' }

export function DeleteDialog({ all, name, busy, failed, onConfirm, onCancel }: {
  all: boolean
  name: string
  busy: boolean
  failed: DeleteRefusal | null
  onConfirm: () => void
  onCancel: () => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  useDialogEscape(onCancel, !busy)
  // The trap puts focus on the first control (the close glyph); Cancel is the safe place to start.
  useFocusTrap(panelRef, true)
  useOnChange(() => { cancelRef.current?.focus() }, [])
  return (
    <DialogOverlay testId="logs-delete-dialog">
      <DialogPanel labelledBy="logs-delete-title" panelRef={panelRef}>
        <DialogHeader title={all ? 'Delete all conversations' : 'Delete conversation'} titleId="logs-delete-title" onClose={busy ? undefined : onCancel} />
        <DialogBody>
          <div className="lg-dname" data-testid="logs-delete-name" title={name}>{name}</div>
          {failed && <span role="alert" className="lg-state" data-testid="logs-delete-failed">{REFUSED_WORDS[failed]}</span>}
        </DialogBody>
        <DialogFooter>
          <DialogButton ref={cancelRef} onClick={onCancel} disabled={busy}>Cancel</DialogButton>
          <DialogButton variant="danger-solid" onClick={onConfirm} disabled={busy} className="relative overflow-hidden" testId="logs-delete-confirm">
            {all ? 'Delete all' : 'Delete'}
            {busy && <WaitEdge word="Deleting" showWord={false} appearAfterMs={0} testId="logs-delete-wait" />}
          </DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
