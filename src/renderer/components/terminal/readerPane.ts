/**
 * The second terminal of a tab's earlier lines (terminalReader.ts, #848) on screen: a box in the pane at the live
 * terminal's own place, over it, with the live one's renderer while the tab is shown. Read only; the keyboard stays with
 * the live terminal, so typing and pasting go to the program.
 */
import type { Terminal } from '@xterm/xterm'
import { WebglAddon } from '@xterm/addon-webgl'
import { installWebglWithRecovery, createAtlasResync, type WebglHandle } from './terminalWebgl'
import { atlasCoordinator } from './atlasCoordinator'
import { keepLineSelection } from './lineSelectionKeep'
import { keepLinesAtWidth } from './lineStorage'

export interface ReaderPane {
  /** Laid where the live terminal is now, and seen from here. */
  show(): void
  /** Laid again where the live terminal is, after its size changed or its tab is shown again. */
  place(): void
  /** The place of the row at the reader's top: its first line. */
  topLine(): { top: number; left: number; width: number; height: number }
  /** The WebGL renderer, while the tab is on screen and GPU rendering is on. */
  webgl(on: boolean): void
  remove(): void
}

export interface ReaderPaneOptions {
  reader: Terminal
  live: Terminal
  container: HTMLElement
  /** It holds the whole copy (else the copy's newest part). */
  whole: boolean
  /** The tab's links, as the live terminal opens them. */
  links(reader: Terminal): void
  /** After the reader is in the pane (the agent session's hidden cursor). */
  opened(): void
}

/** The first row of the terminal on `element`, `rows` rows high, in its container's coordinates. */
export function topRowOf(element: HTMLElement, rows: number): { top: number; left: number; width: number; height: number } {
  return { top: element.offsetTop, left: element.offsetLeft, width: element.offsetWidth, height: element.offsetHeight / Math.max(1, rows) }
}

export function openReaderPane({ reader, live, container, whole, links, opened }: ReaderPaneOptions): ReaderPane {
  const box = document.createElement('div')
  box.setAttribute('data-earlier', whole ? 'all' : 'newest')
  // Laid out and drawn, not seen, until the reader's view is where the live one's is (show).
  box.style.visibility = 'hidden'
  box.style.position = 'absolute'
  box.style.overflow = 'hidden'
  box.style.background = 'var(--surface-stage)'
  let handle: WebglHandle | null = null
  let unregister: (() => void) | null = null
  let removed = false
  const place = (): void => {
    const el = live.element
    // A tab not on screen has no size: the box stays where it was until the tab is shown.
    if (!el || el.offsetWidth === 0 || el.offsetHeight === 0) return
    box.style.top = `${el.offsetTop}px`
    box.style.left = `${el.offsetLeft}px`
    box.style.width = `${el.offsetWidth}px`
    box.style.height = `${el.offsetHeight}px`
  }
  place()
  container.appendChild(box)
  links(reader)
  reader.open(box)
  keepLineSelection(reader)
  keepLinesAtWidth(reader)
  reader.textarea?.addEventListener('focus', () => live.focus())
  opened()

  const webgl = (on: boolean): void => {
    if (on === (handle !== null) || removed) return
    if (!on) {
      unregister?.()
      unregister = null
      handle?.dispose()
      handle = null
      return
    }
    handle = installWebglWithRecovery(reader, { WebglAddonCtor: WebglAddon, raf: requestAnimationFrame, isDisposed: () => removed })
    const resync = createAtlasResync(
      () => handle,
      () => { try { reader.options.theme = { ...reader.options.theme } } catch { /* disposed */ } },
      () => { try { reader.refresh(0, reader.rows - 1) } catch { /* disposed */ } },
    )
    unregister = atlasCoordinator.register(resync, 'earlier-lines')
  }

  return {
    show: () => {
      place()
      // The box this one takes the place of is under it for a frame more: one box is named.
      for (const other of Array.from(container.querySelectorAll('[data-testid="earlier-reader"]'))) other.removeAttribute('data-testid')
      box.setAttribute('data-testid', 'earlier-reader')
      box.style.visibility = ''
    },
    place,
    topLine: () => topRowOf(box, reader.rows),
    webgl,
    remove: () => {
      webgl(false)
      removed = true
      box.remove()
    },
  }
}
