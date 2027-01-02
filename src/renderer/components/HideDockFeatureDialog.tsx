import React, { useEffect, useRef } from 'react'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'
import { scrim } from './ui/Dialog'
import { NdButton, NdFooter, NdLine, NdTitle } from './ui/NoticeDialogParts'

export type DockFeature = 'tips' | 'ask'

interface Props {
  feature: DockFeature
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Confirmation for hiding one of the sidebar dock's two features, drawn as the
 * approved "Notices and dialogs" mockup v1 draws it (dlg-hide-ask; 2.1.3-
 * beta.34, lane ND): the title, one line, Cancel and Hide.
 *
 * It asks because hiding here turns the FEATURE off, not just its row: with
 * tips hidden nothing is picked at launch and no tip is ever raised, and with
 * Ask Conductor hidden there is no way to start one. The row it was hidden
 * from is gone, so the one line names where it comes back: Settings.
 *
 * No `onClick` on the backdrop (house rule): Ctrl+C fires click events, so a
 * dismiss-on-backdrop modal gets closed spuriously. Escape cancels.
 *
 * The backdrop is `fixed`, not `absolute`, like every other modal here. It is
 * rendered from inside the sidebar dock, and the sidebar root is `relative`, so
 * an absolutely-positioned backdrop covers the 256px rail instead of the window
 * -- the dialog then renders as a squeezed column with its title wrapped. jsdom
 * has no layout, so only a desktop run shows it.
 *
 * The frame is hand-rolled rather than `DialogOverlay`/`DialogPanel` because
 * the dock's UX-id contract (`data-ux-id` on the backdrop, the panel and both
 * buttons, asserted by sidebar-dock-tips.test.tsx) has no pass-through on
 * those primitives. The parts are the shared ones (ui/NoticeDialogParts.tsx).
 */
const COPY: Record<DockFeature, { title: string; line: string }> = {
  tips: { title: 'Hide tips?', line: 'Show them again in Settings.' },
  ask: { title: 'Hide Ask Conductor?', line: 'Show it again in Settings.' },
}

export default function HideDockFeatureDialog({ feature, onConfirm, onCancel }: Props) {
  // Window-covering modal with its own backdrop (not DialogOverlay): hold the
  // native panes hidden while mounted, or the browser pane paints over it.
  useOccludesNativePanes()
  const copy = COPY[feature]
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    confirmRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCancel()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: scrim(0.6) }}
      data-ux-id="hide-dock-feature-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="hide-dock-feature-title"
        aria-describedby="hide-dock-feature-line"
        data-ux-id="hide-dock-feature-dialog"
        className="nd-dlg w-[380px] max-w-[94vw] border"
        style={{ background: 'var(--surface-raised)', color: 'var(--text-primary)' }}
      >
        <NdTitle id="hide-dock-feature-title" title={copy.title} />
        <NdLine id="hide-dock-feature-line">{copy.line}</NdLine>
        <NdFooter>
          <NdButton onClick={onCancel} data-ux-id="hide-dock-feature-cancel">Cancel</NdButton>
          <NdButton ref={confirmRef} go onClick={onConfirm} data-ux-id="hide-dock-feature-confirm">Hide</NdButton>
        </NdFooter>
      </div>
    </div>
  )
}
