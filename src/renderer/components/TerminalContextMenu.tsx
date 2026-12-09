import React, { useEffect, useLayoutEffect, useRef } from 'react'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../stores/paneOcclusionStore'
import { isContextMenuGesture } from '../lib/pointer'

// Explicit right-click menu for terminals — the fail-safe half of the
// right-click fix. It appears exactly when a blind action would be wrong:
// while a mouse-tracking program owns the mouse (xterm's selection service is
// off, so "no selection" proves nothing about the user's intent), when classic
// copy/paste is disabled (the old code blind-pasted on a false copy-on-select
// premise), or when a blind classic paste would submit multi-line clipboard at
// a raw prompt. Copy/Paste here are explicit clicks, so nothing reaches the
// PTY unasked. Shift+right-click (on macOS Shift+Ctrl+click too) opens it
// with a selection kept, the only way its copy items get one (planning #563);
// a plain right-click on a selection copies it.
interface Props {
  x: number
  y: number
  hasSelection: boolean
  /** #21: the http/https link under the cursor, if any — enables "Copy link address". */
  linkUri?: string
  onCopyLink?: (uri: string) => void
  onCopy: () => void
  /** Plan 2.1.3-beta.32 D53 (planning #563): "Copy one line", every selected
   *  line joined with single spaces, for a copy smart copy gets wrong. */
  onCopyOneLine?: () => void
  /** "Copy as shown", xterm's own text as copy gave it before smart copy;
   *  given only in a tab smart copy joins rows in. */
  onCopyAsShown?: () => void
  onPaste: () => void
  /** Repaint + geometry re-sync (#503) — the rescue for a pane something wrote
   *  over (an ssh host-key prompt, a console-attached tool). */
  onRepaint: () => void
  onClose: () => void
}

export default function TerminalContextMenu({ x, y, hasSelection, linkUri, onCopyLink, onCopy, onCopyOneLine, onCopyAsShown, onPaste, onRepaint, onClose }: Props) {
  const menuRef = useRef<HTMLDivElement>(null)
  useMenuOccludesNativePanes()
  // The key that makes a drag select over a program tracking the mouse: xterm
  // forces a selection with Shift, and on macOS with Option instead
  // (TerminalView sets macOptionClickForcesSelection).
  const forceKey = window.electronPlatform === 'darwin' ? 'Option' : 'Shift'

  // Clamp into the viewport after first paint (below-right of the pointer when
  // it fits; flipped/pinned otherwise). Rendered transparent until positioned.
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    let left = x
    let top = y
    if (left + rect.width > window.innerWidth - 4) left = window.innerWidth - rect.width - 4
    if (top + rect.height > window.innerHeight - 4) top = y - rect.height - 4
    if (left < 4) left = 4
    if (top < 4) top = 4
    el.style.left = `${left}px`
    el.style.top = `${top}px`
    el.style.opacity = '1'
  }, [x, y])

  // Escape dismisses. Capture phase + stopPropagation so a modal / keybinding
  // behind the menu does not also act on the same keystroke. Only while its
  // session is on screen: a menu left open in a session the user switched away
  // from would otherwise swallow the Escape meant for the terminal in front
  // (TabOnScreen).
  const onScreen = useSurfaceOnScreen()
  useEffect(() => {
    if (!onScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose, onScreen])

  const itemClass =
    'w-full flex items-center justify-between gap-6 px-3 py-1.5 text-xs text-[var(--text-primary)] text-left ' +
    'hover:bg-[var(--surface-overlay)] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent'

  return (
    // mousedown (not click) so the dismiss cannot be triggered by a synthetic
    // click event, and so the menu is gone before any mouseup reaches xterm.
    // A context-menu gesture (lib/pointer.ts) is left to the contextmenu that
    // follows it: dismissed on its mousedown, the backdrop would be gone and
    // the right-click would land on the terminal underneath, whose right-click
    // pastes.
    <div
      className="fixed inset-0 z-50"
      onMouseDown={(e) => { if (!isContextMenuGesture(e)) onClose() }}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }}
    >
      <div
        ref={menuRef}
        className="fixed rounded-lg shadow-xl py-1 w-56"
        style={{ left: x, top: y, opacity: 0, background: 'var(--surface-raised)', border: '1px solid var(--border-subtle)' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {linkUri && onCopyLink && (
          <button type="button" className={itemClass} onClick={() => onCopyLink(linkUri)} title={linkUri}>
            <span>Copy link address</span>
          </button>
        )}
        <button type="button" className={itemClass} onClick={onCopy} disabled={!hasSelection}>
          <span>Copy</span>
          <span style={{ color: 'var(--text-muted)' }}>Ctrl+Shift+C</span>
        </button>
        {onCopyOneLine && (
          <button type="button" className={itemClass} onClick={onCopyOneLine} disabled={!hasSelection} data-testid="terminal-ctx-copy-one-line">
            <span>Copy one line</span>
          </button>
        )}
        {onCopyAsShown && (
          <button type="button" className={itemClass} onClick={onCopyAsShown} disabled={!hasSelection} data-testid="terminal-ctx-copy-as-shown">
            <span>Copy as shown</span>
          </button>
        )}
        {/* #565: a state and the key, the sentence on hover. */}
        {!hasSelection && (
          <div
            className="flex items-center justify-between gap-6 px-3 pb-1.5 pt-0.5 text-[10px] leading-snug"
            style={{ color: 'var(--text-muted)' }}
            title={`Select text to copy. If the app is tracking the mouse (full-screen apps like Claude Code's login), hold ${forceKey} while dragging.`}
            data-testid="terminal-ctx-no-selection"
          >
            <span>Nothing selected</span>
            <span>{forceKey}+drag</span>
          </div>
        )}
        <button type="button" className={itemClass} onClick={onPaste}>
          <span>Paste</span>
          <span style={{ color: 'var(--text-muted)' }}>Ctrl+V</span>
        </button>
        <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
        <button
          type="button"
          className={itemClass}
          onClick={onRepaint}
          title="Re-confirms the terminal size and redraws — stops NEW garbling after something printed over the pane. Lines already written stay as they arrived."
          data-testid="terminal-ctx-repaint"
        >
          <span>Repaint terminal</span>
          <span style={{ color: 'var(--text-muted)' }}>Ctrl+Alt+R</span>
        </button>
      </div>
    </div>
  )
}
