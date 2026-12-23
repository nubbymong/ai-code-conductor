/**
 * THE PERSON TOOK A TERMINAL'S VIEW UP (#848): the one place that knows it, and what asks for the earlier lines. It
 * hears their own input on the tab's pane, never the view's moves: output that scrolls, a line trimmed at the top and a
 * size change move a view too.
 *
 * The wheel and Shift+Page Up say it themselves, also where the view cannot move (at its first line). The scroll bar and
 * a drag are read at the button's release: the view is then above the line that was at its top at the press, which a
 * marker follows, so what is trimmed meanwhile counts for nothing.
 *
 * Shift+Page Up and Down are the live terminal's (the keyboard stays with it): over the earlier lines they move those.
 */
import type { IMarker, Terminal } from '@xterm/xterm'

export function watchPersonScroll(pane: HTMLElement, live: Terminal, over: () => Terminal | null, up: () => void): () => void {
  const viewed = (): Terminal => over() ?? live
  let pressed: { term: Terminal; top: IMarker | undefined } | null = null
  // xterm moves the view while the event is handled, after this has heard it.
  const soon = (): void => { setTimeout(up, 0) }
  const wheel = (e: WheelEvent): void => {
    // The wheel of a program that takes the mouse is the program's.
    const mouse = viewed().modes?.mouseTrackingMode
    if (e.deltaY < 0 && (!mouse || mouse === 'none')) soon()
  }
  const press = (): void => {
    const term = viewed()
    const buf = term.buffer.active
    pressed?.top?.dispose()
    pressed = { term, top: term.registerMarker?.(buf.viewportY - buf.baseY - buf.cursorY) }
  }
  const release = (): void => {
    const was = pressed
    pressed = null
    // (A marker whose line was trimmed reads -1: nothing is above it.)
    if (!was?.top) return
    if (was.term.buffer.active.viewportY < was.top.line) up()
    was.top.dispose()
  }
  live.attachCustomKeyEventHandler?.((e) => {
    // As xterm: Shift with Page Up or Down moves the view, whatever else is held.
    if (!e.shiftKey || (e.key !== 'PageUp' && e.key !== 'PageDown')) return true
    const top = over()
    if (e.type === 'keydown') {
      top?.scrollPages(e.key === 'PageUp' ? -1 : 1)
      if (e.key === 'PageUp') soon()
    }
    // Over the earlier lines xterm does nothing more with it.
    return !top
  })
  const heard = { capture: true, passive: true }
  pane.addEventListener('wheel', wheel, heard)
  pane.addEventListener('pointerdown', press, true)
  window.addEventListener('pointerup', release, true)
  window.addEventListener('pointercancel', release, true)
  return () => {
    pane.removeEventListener('wheel', wheel, heard)
    pane.removeEventListener('pointerdown', press, true)
    window.removeEventListener('pointerup', release, true)
    window.removeEventListener('pointercancel', release, true)
  }
}
