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
  /** Laid again where the live terminal is, after its size changed. */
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
  /** The tab's links, as the live terminal opens them. */
  links(reader: Terminal): void
  /** After the reader is in the pane (the agent session's hidden cursor). */
  opened(): void
}

export function openReaderPane({ reader, live, container, links, opened }: ReaderPaneOptions): ReaderPane {
  const box = document.createElement('div')
  box.setAttribute('data-testid', 'earlier-reader')
  box.style.position = 'absolute'
  box.style.overflow = 'hidden'
  box.style.background = 'var(--surface-stage)'
  let handle: WebglHandle | null = null
  let unregister: (() => void) | null = null
  let removed = false
  const place = (): void => {
    const el = live.element
    if (!el) return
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
    place,
    topLine: () => ({ top: box.offsetTop, left: box.offsetLeft, width: box.offsetWidth, height: box.offsetHeight / Math.max(1, reader.rows) }),
    webgl,
    remove: () => {
      webgl(false)
      removed = true
      box.remove()
    },
  }
}
