import { useState, useRef } from 'react'
import WindowPickerModal from './WindowPickerModal'
import { ReservedLabel } from './command-bar/chips'
import { reportSnapPaste } from '../utils/imagePaste'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { ItemMenu, type MenuEntry } from './ui/ItemMenu'
import { asks } from './ui/menuWords'
import { SNAP_NO_DESKTOP_TEXT, isSnapNotCaptured } from '../../shared/snap-engine'
import { isSnapPasteAnswer, SNAP_RECTANGLE_SENTENCE, SNAP_WINDOW_SENTENCE, type SnapItem } from '../../shared/clipboard-paste'

/** How long the line a press that captured nothing stays up. */
const SNAP_NOTE_MS = 6000

interface Props {
  // How the picture reaches the session (ADR-032; plan 2.1.3-beta.21 phase
  // 2, 2.1.5): main's capture keeps the picture and answers a token for it,
  // never its path; the token goes back on the paste channel, and the paste
  // module writes the picture to the clipboard and presses the CLI's own
  // paste key, then the sentence and Enter. A tab on the old SSH path gets
  // today's request naming the saved file for the Conductor MCP server's
  // fetch_host_screenshot tool, from main's answer on that channel. (The
  // path route's answer, a saved file for 2.1.3-beta.20's flow, went in
  // 2.1.3-beta.22 with the session type it read: aicc_planning#459.)
  sessionId: string
}

/** A capture's answer applied: its token handed to the paste (not awaited:
 *  the capture has ended and the button is usable again while the paste
 *  runs; its hint, or the old SSH path's request, follows). */
function applySnapAnswer(sessionId: string, answer: unknown, item: SnapItem): boolean {
  const sentence = item === 'window' ? SNAP_WINDOW_SENTENCE : SNAP_RECTANGLE_SENTENCE
  if (isSnapPasteAnswer(answer)) {
    void reportSnapPaste(sessionId, answer.snapToken, item, sentence)
    return true
  }
  return false
}

/** Resolves once the page has made two frames: the first animation frame runs
 *  before the frame that draws what was just changed, the second once that
 *  frame is made. A page that is hidden, or hides meanwhile, makes no frames
 *  and shows nothing, so it resolves then. Snap asks for its capture only
 *  after this, so the menu it just closed is off the screen before the picture
 *  is taken (aicc_planning#406). */
function afterTwoFrames(): Promise<void> {
  return new Promise((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      document.removeEventListener('visibilitychange', onHidden)
      resolve()
    }
    const onHidden = () => { if (document.visibilityState === 'hidden') finish() }
    if (document.visibilityState === 'hidden') return finish()
    document.addEventListener('visibilitychange', onHidden)
    requestAnimationFrame(() => requestAnimationFrame(finish))
  })
}

/** Snap's menu (23), on the one menu part: Rectangle, then Window… (it
 *  asks which window first). */
function snapMenu(onRectangle: () => void, onWindow: () => void): MenuEntry[] {
  return [
    { id: 'rectangle', label: 'Rectangle', run: onRectangle, testId: 'snap-rectangle' },
    { id: 'window', label: asks('Window'), run: onWindow, testId: 'snap-window' },
  ]
}

export default function ScreenshotButton({ sessionId }: Props) {
  /** The Snap button while its menu is open (the menu opens from it). A
   *  press outside the menu, the button's own too, closes it: the one menu
   *  part takes that press. */
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null)
  const [showWindowPicker, setShowWindowPicker] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const toggleDropdown = () => setMenuAt((open) => (open ? null : buttonRef.current))

  // The menu is closed (by the part) before this runs.
  const handleRectangle = async () => {
    setCapturing(true)
    try {
      // The new Snap pictures the screen as soon as it is asked: the menu's
      // close is drawn first, or the menu can be in the picture.
      await afterTwoFrames()
      const answer = await window.electronAPI.screenshot.captureRectangle(sessionId)
      if (applySnapAnswer(sessionId, answer, 'rectangle')) {
        // the token went to the paste; its hint follows
      } else if (isSnapNotCaptured(answer)) {
        // 2.1.3-beta.19 fix round: nothing opened, so say why, above the bar.
        usePasteHintStore.getState().show(sessionId, SNAP_NO_DESKTOP_TEXT, SNAP_NOTE_MS)
      }
    } finally {
      setCapturing(false)
    }
  }

  const handleWindowCapture = async (sourceId: string) => {
    setShowWindowPicker(false)
    setCapturing(true)
    try {
      const answer = await window.electronAPI.screenshot.captureWindow(sourceId, sessionId)
      applySnapAnswer(sessionId, answer, 'window')
    } finally {
      setCapturing(false)
    }
  }

  // Right-click is the command bar's: Snap is a Core tool and gets the shared
  // Core menu (Screenshot settings… → Settings → Custom Commands, Hide this
  // tool). The Snap card on that Settings page shows the old pictures, with
  // Clear (ADR-018 M4).
  return (
    <>
      <div className="relative">
        <button
          ref={buttonRef}
          onClick={toggleDropdown}
          disabled={capturing}
          className="flex items-center gap-1.5 px-2 h-7 text-xs rounded bg-surface0/60 border border-surface1/80 hover:bg-surface1 text-overlay1 hover:text-text transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          title="Take a screenshot and send it to the agent"
          aria-haspopup="menu"
          aria-expanded={menuAt !== null}
          data-testid="snap-button"
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="2" width="5" height="5" rx="0.5" />
            <rect x="9" y="2" width="5" height="5" rx="0.5" />
            <rect x="2" y="9" width="5" height="5" rx="0.5" />
            <rect x="9" y="9" width="5" height="5" rx="0.5" />
          </svg>
          <ReservedLabel current={capturing ? '...' : 'Snap'} />
        </button>

        {menuAt && (
          <ItemMenu
            label="Snap"
            at={menuAt}
            onClose={() => setMenuAt(null)}
            testId="snap-menu"
            items={snapMenu(() => { void handleRectangle() }, () => setShowWindowPicker(true))}
          />
        )}
      </div>

      {showWindowPicker && (
        <WindowPickerModal
          onCapture={handleWindowCapture}
          onCancel={() => setShowWindowPicker(false)}
        />
      )}
    </>
  )
}
