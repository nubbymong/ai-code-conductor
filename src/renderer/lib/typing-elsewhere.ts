// Whether the keyboard is in a text field of the window other than `own`: a field that appears leaves the keyboard where it is while you
// type in another one. A terminal's own hidden text area is no field of the window: the views that cover one take the keyboard from it.

const NOT_TEXT = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image', 'hidden'])

export function typingElsewhere(own: Element | null): boolean {
  const at = document.activeElement
  if (!at || at === own || at.classList.contains('xterm-helper-textarea')) return false
  if (at instanceof HTMLTextAreaElement) return true
  if (at instanceof HTMLInputElement) return !NOT_TEXT.has(at.type)
  return (at as HTMLElement).isContentEditable === true
}
