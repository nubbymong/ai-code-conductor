import React, { useMemo } from 'react'
import { ItemMenu, menuRule, type MenuEntry } from './ui/ItemMenu'

// The terminal's right-click menu (13), on the one menu part (2.1.3-beta.38,
// lane MENU38: ui/ItemMenu.tsx) — the fail-safe half of the right-click fix.
// It appears exactly when a blind action would be wrong: while a
// mouse-tracking program owns the mouse (xterm's selection service is off,
// so "no selection" proves nothing about the user's intent), when classic
// copy/paste is disabled (the old code blind-pasted on a false copy-on-select
// premise), or when a blind classic paste would submit multi-line clipboard at
// a raw prompt. Copy/Paste here are explicit presses, so nothing reaches the
// PTY unasked; a right-click outside the open menu is the part's inert
// dismiss and never reaches the terminal, whose right-click pastes.
// Shift+right-click (on macOS Shift+Ctrl+click too) opens it with a selection
// kept, the only way its copy items get one (planning #563); a plain
// right-click on a selection copies it.

/** What the terminal's menu is built from. */
export interface TerminalMenuView {
  hasSelection: boolean
  /** #21: the http/https link under the cursor, if any — offers "Copy link address". */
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
  /** The key that makes a drag select over a program tracking the mouse:
   *  xterm forces a selection with Shift, and on macOS with Option instead
   *  (TerminalView sets macOptionClickForcesSelection). */
  forceKey: 'Shift' | 'Option'
}

/** 13 The terminal's: Copy link address (a link under the pointer), the copy
 *  items (refused with nothing selected, which says the key that selects),
 *  Paste, then Repaint terminal. */
export function terminalMenu(v: TerminalMenuView): MenuEntry[] {
  // #565: a state and the key, the sentence on hover.
  const why = v.hasSelection ? null : `Nothing selected: ${v.forceKey}+drag`
  const hover = v.hasSelection ? undefined : `Select text to copy. If the app is tracking the mouse (full-screen apps like Claude Code's login), hold ${v.forceKey} while dragging.`
  const out: MenuEntry[] = []
  const { linkUri, onCopyLink } = v
  if (linkUri && onCopyLink) out.push({ id: 'copy-link', label: 'Copy link address', hover: linkUri, run: () => onCopyLink(linkUri), testId: 'terminal-ctx-copy-link' })
  out.push({ id: 'copy', label: 'Copy', keys: 'Ctrl+Shift+C', why, hover, run: v.onCopy, testId: 'terminal-ctx-copy' })
  if (v.onCopyOneLine) out.push({ id: 'copy-one-line', label: 'Copy one line', why, hover, run: v.onCopyOneLine, testId: 'terminal-ctx-copy-one-line' })
  if (v.onCopyAsShown) out.push({ id: 'copy-as-shown', label: 'Copy as shown', why, hover, run: v.onCopyAsShown, testId: 'terminal-ctx-copy-as-shown' })
  out.push(
    { id: 'paste', label: 'Paste', keys: 'Ctrl+V', run: v.onPaste, testId: 'terminal-ctx-paste' },
    menuRule('repaint-rule'),
    {
      id: 'repaint', label: 'Repaint terminal', keys: 'Ctrl+Alt+R', run: v.onRepaint, testId: 'terminal-ctx-repaint',
      hover: 'Re-confirms the terminal size and redraws — stops NEW garbling after something printed over the pane. Lines already written stay as they arrived.',
    },
  )
  return out
}

interface Props extends Omit<TerminalMenuView, 'forceKey'> {
  /** Where the right-click was. */
  x: number
  y: number
  /** The terminal it opened on: the menu follows it, and closes when it goes. */
  from?: Element
  onClose: () => void
}

/** The terminal's menu, on the one menu part, at the right-click. */
export default function TerminalContextMenu({ x, y, from, onClose, ...v }: Props) {
  const at = useMemo(() => ({ x, y, from: from ?? document.body }), [x, y, from])
  const forceKey = window.electronPlatform === 'darwin' ? 'Option' : 'Shift'
  return <ItemMenu label="Terminal" items={terminalMenu({ ...v, forceKey })} at={at} onClose={onClose} testId="terminal-ctx-menu" />
}
