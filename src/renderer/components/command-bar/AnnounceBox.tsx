import React from 'react'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import { isContextMenuGesture } from '../../lib/pointer'
import { ON_BRAND } from '../ui/Dialog'
import { ANNOUNCE_MAX_CODE_POINTS, announcementText, capAnnouncement } from '../../lib/commandBroadcast'

/** 2.1.3-beta.33 (lane V1, the Fable review of the released beta.32, finding
 *  13; the owner's no-sentence rule, planning #565): the box's words. Under
 *  the field, two key caps, each with what it does; the sentences that said
 *  it (announceHint) and the cap's reason are their hovers. */
export const ANNOUNCE_WORDS = Object.freeze({
  enter: 'Enter',
  shiftEnter: 'Shift+Enter',
  send: 'Send',
  type: 'Type',
  newLine: 'New line',
  /** The field took a paste cut at the cap. */
  cut: (max: string) => `Cut to ${max} characters`,
  /** The field is at the cap. */
  atCap: (max: string) => `${max} characters max`,
  /** The cap's hover: why it is there. */
  capHover: (max: string) => `${max} characters is the most one announcement holds.`,
})

/** The key caps' hover. With "Type it only" it does not promise a send. */
export function announceHint(typeOnly: boolean): string {
  return typeOnly
    ? 'Enter types it into each session without sending it. Shift+Enter starts a new line.'
    : 'Enter sends. Shift+Enter starts a new line.'
}

/** One key cap and what it does. */
function KeyCap({ cap, does }: { cap: string; does: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <kbd className="font-mono text-[10px] rounded px-1 leading-[15px]" style={{ background: 'var(--surface-base)', border: '1px solid var(--border-strong)', color: 'var(--text-secondary)' }}>{cap}</kbd>
      <span>{does}</span>
    </span>
  )
}

/**
 * aicc_planning#538 (2.1.3-beta.31, change 2): Announce's compose box, in the
 * shape of ArgsPopover: above the button, the overlay surface and the strong
 * border, closed by a press outside it or Escape. A multi-line field, Cancel
 * and Send ("Type" under "Type it only"). Enter sends; Shift+Enter is a new
 * line; Send is off while the text is empty or only white space.
 *
 * The draft is the app's one draft (commandBarStore's announceDraft), so
 * closing the box unsent, or switching tabs, keeps it. The field takes at
 * most ANNOUNCE_MAX_CODE_POINTS code points: a paste past it is cut there,
 * and the box says so.
 *
 * The backdrop dismisses on MOUSEDOWN, never on click, and a right-click on
 * it is an inert dismiss, as ArgsPopover's (a Ctrl+C in the terminal fires
 * click events on backdrops; the terminal's right-click would paste). Behind
 * a page tab the bar stays mounted unseen: the box then hears no Escape
 * (TabOnScreen).
 */
export function AnnounceBox({ rect, draft, typeOnly, onDraft, onSend, onClose }: {
  /** The Announce button's rect: the box opens above it. */
  rect: DOMRect
  draft: string
  /** Prompt buttons are set to "Type it only". */
  typeOnly: boolean
  onDraft: (text: string) => void
  /** Send was pressed (or Enter) with this text: the draft less its trailing
   *  white space, never empty. */
  onSend: (text: string) => void
  /** Cancel, Escape or a press outside: the draft stays. */
  onClose: () => void
}) {
  useMenuOccludesNativePanes()
  const boxRef = React.useRef<HTMLDivElement>(null)
  const fieldRef = React.useRef<HTMLTextAreaElement>(null)
  const [pos, setPos] = React.useState<{ left: number; top?: number; bottom?: number }>({ left: 0 })
  const [cut, setCut] = React.useState(false)
  const text = announcementText(draft)
  const atCap = [...draft].length >= ANNOUNCE_MAX_CODE_POINTS
  const max = ANNOUNCE_MAX_CODE_POINTS.toLocaleString('en-US')

  // Above the button by default; below if there is no room above.
  React.useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    const viewW = window.innerWidth
    const viewH = window.innerHeight
    let left = rect.left
    if (left + box.width > viewW - 8) left = viewW - box.width - 8
    if (left < 8) left = 8
    if (rect.top - box.height - 4 > 0) setPos({ left, bottom: viewH - rect.top + 4 })
    else setPos({ left, top: rect.bottom + 4 })
  }, [rect])

  // The field takes the keyboard, its caret after the draft.
  React.useEffect(() => {
    const el = fieldRef.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  const onScreen = useSurfaceOnScreen()
  React.useEffect(() => {
    if (!onScreen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, onScreen])

  const send = () => { if (text !== null) onSend(text) }

  return (
    <div className="fixed inset-0 z-50" onMouseDown={(e) => { if (!isContextMenuGesture(e)) onClose() }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onClose() }} data-testid="announce-backdrop">
      <div
        ref={boxRef}
        className="fixed rounded-lg shadow-xl p-3 w-[380px] max-w-[92vw]"
        style={{ ...pos, background: 'var(--surface-overlay)', border: '1px solid var(--border-strong)' }}
        onMouseDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => { e.stopPropagation() }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Announce"
        data-testid="announce-box"
      >
        <textarea
          ref={fieldRef}
          value={draft}
          rows={4}
          onChange={(e) => {
            const next = capAnnouncement(e.target.value)
            setCut(next !== e.target.value)
            onDraft(next)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (!e.repeat) send()
          }}
          className="w-full px-2 py-1.5 text-xs rounded border outline-none resize-y min-h-[72px] max-h-[40vh]"
          style={{ background: 'var(--surface-base)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          placeholder="Write a message for the open sessions"
          aria-label="Announcement"
          data-testid="announce-text"
        />
        <div className="mt-1 flex items-center gap-3 text-[11px] leading-tight" style={{ color: 'var(--text-muted)' }} title={announceHint(typeOnly)} data-testid="announce-hint">
          <KeyCap cap={ANNOUNCE_WORDS.enter} does={typeOnly ? ANNOUNCE_WORDS.type : ANNOUNCE_WORDS.send} />
          <KeyCap cap={ANNOUNCE_WORDS.shiftEnter} does={ANNOUNCE_WORDS.newLine} />
        </div>
        {(cut || atCap) && (
          <div className="mt-1 text-[11px] leading-tight" style={{ color: 'var(--status-warning)' }} role="status" title={ANNOUNCE_WORDS.capHover(max)} data-testid="announce-cap">
            {cut ? ANNOUNCE_WORDS.cut(max) : ANNOUNCE_WORDS.atCap(max)}
          </div>
        )}
        <div className="mt-2 flex justify-end gap-1.5">
          <button type="button" onClick={onClose} className="h-7 px-3 rounded-md text-xs" style={{ background: 'var(--surface-raised)', color: 'var(--text-secondary)' }} data-testid="announce-cancel">Cancel</button>
          <button
            type="button"
            onClick={send}
            disabled={text === null}
            className="h-7 px-3 rounded-md text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: 'var(--brand)', color: ON_BRAND }}
            data-testid="announce-send"
          >
            {typeOnly ? ANNOUNCE_WORDS.type : ANNOUNCE_WORDS.send}
          </button>
        </div>
      </div>
    </div>
  )
}
