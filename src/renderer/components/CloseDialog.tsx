import React, { useEffect, useRef, useState } from 'react'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, DialogButton, useDialogEscape, WINDOW_CLOSE_Z } from './ui/Dialog'
import { useContainFocus } from '../onboarding/contain-focus'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'
import { closeDialogText, updateKeepQuestion, type CloseDialogTab } from '../utils/closeDialogText'
import { NOTHING_KEPT, updateKeepCountsFrom, type UpdateKeepCounts } from '../../shared/update-keep'

interface CloseDialogProps {
  mode: 'close' | 'update'
  /** The tabs open when the dialog opens; it reads them once. */
  tabs: ReadonlyArray<CloseDialogTab>
  onSaveAndClose: () => void
  onCloseWithoutSaving: () => void
  onCancel: () => void
}

/**
 * aicc_planning#514: how many of `tabs` an update now would keep running, by
 * kind, as main answers (update:sessionsKept, by the rule the update itself
 * goes by). Null while the answer is out. A quit keeps none, and so does an
 * update with no local tab, a question that fails or an answer that does not
 * read: the dialog then says less is kept, never more.
 */
function useKeptThroughUpdate(mode: 'close' | 'update', tabs: ReadonlyArray<CloseDialogTab>): UpdateKeepCounts | null {
  const [kept, setKept] = useState<UpdateKeepCounts | null>(mode === 'update' ? null : NOTHING_KEPT)
  useEffect(() => {
    const question = updateKeepQuestion(tabs)
    const ask = window.electronAPI?.update?.sessionsKept
    if (mode !== 'update' || !ask || question.agents.length + question.terminals.length === 0) {
      setKept(NOTHING_KEPT)
      return
    }
    let live = true
    setKept(null)
    Promise.resolve()
      .then(() => ask(question))
      .then((answer) => { if (live) setKept(updateKeepCountsFrom(answer) ?? NOTHING_KEPT) }, () => { if (live) setKept(NOTHING_KEPT) })
    return () => { live = false }
  }, [mode, tabs])
  return kept
}

/**
 * Closing (or updating) with sessions open: save them, close them, or cancel.
 * It says what each choice does to the tabs open now, with counts
 * (closeDialogText, aicc_planning#514): a lead-in naming Save sessions, a
 * line for each kind of tab open (what that button does), then one that
 * starts with Close sessions, so each half names its button.
 * It paints on the top layer (WINDOW_CLOSE_Z), above the onboarding pages and
 * the introduction's takeover and replay, and keeps Tab inside itself while
 * it is open: it was once painted under those surfaces, invisible, with focus
 * on "Save sessions", and Tab walked out of it into the page behind.
 */
export default function CloseDialog({ mode, tabs, onSaveAndClose, onCloseWithoutSaving, onCancel }: CloseDialogProps) {
  useDialogEscape(onCancel)
  const panelRef = useRef<HTMLDivElement>(null)
  // "Save sessions" keeps the focus it opens with (autoFocus below); the trap
  // only keeps Tab and Shift+Tab inside.
  useContainFocus(panelRef, true, { topmost: true })
  // The native panes (the in-app browser, the claude.ai account view) paint
  // above all HTML, so they hide while this shows. The overlay is `absolute`,
  // and DialogOverlay holds that flag only for a `fixed` one.
  useOccludesNativePanes()
  // The tabs as they were when it opened: the count, the lines and main's
  // answer are all about the same set, and main is asked once.
  const [open] = useState(tabs)
  const kept = useKeptThroughUpdate(mode, open)
  const text = kept ? closeDialogText(mode, open, kept) : null
  const sessionCount = open.length
  return (
    <DialogOverlay position="absolute" z={WINDOW_CLOSE_Z} testId="close-dialog">
      <DialogPanel width="w-[400px]" labelledBy="close-dialog-title" panelRef={panelRef}>
        <DialogHeader
          titleId="close-dialog-title"
          title={mode === 'update' ? 'Update and restart' : 'Close the app'}
          subtitle={<>You have {sessionCount} active session{sessionCount !== 1 ? 's' : ''}.</>}
        />
        <DialogBody>
          {text && (
            <div className="space-y-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }} data-testid="close-dialog-lines">
              <p className="font-medium" data-testid="close-dialog-lead">{text.lead}</p>
              {text.lines.map((line) => <p key={line}>{line}</p>)}
              <p className="pt-1.5" data-testid="close-dialog-close-line">{text.close}</p>
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogButton variant="ghost" onClick={onCancel} testId="close-dialog-cancel">Cancel</DialogButton>
          <DialogButton variant="secondary" onClick={onCloseWithoutSaving} testId="close-dialog-discard">Close sessions</DialogButton>
          <DialogButton variant="primary" onClick={onSaveAndClose} testId="close-dialog-save" autoFocus>Save sessions</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
