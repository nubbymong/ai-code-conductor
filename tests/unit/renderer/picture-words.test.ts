// @vitest-environment jsdom
/**
 * Lanes MACP41 (stage 2, issue 813; the design's section 7) and MACP43: the rows of a picture not pasted, one a
 * reason, read by code, never by matching a sentence (src/shared/picture-words.ts), applied in the toast's own words
 * by applyPasteResult (src/renderer/utils/imagePaste.ts) with the sentence on the hover, among them:
 *  - `signed-out`: "Nobody signed in there", sign in there, the hover "Image paste needs this account signed in on that
 *    machine's own screen.";
 *  - `machine-busy`: "Not pasted: machine busy", try again, the hover "Another image is being pasted on that machine.";
 *  - every row is a state and at most three words, names no system in them and carries no word from a machine; the
 *    image paste key is a part of a hint, so a Mac's Option+V is this computer's name for it.
 * The words of every reason, on both kinds of tab and with both key names: picture-words-today.test.tsx.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: () => {} }))

const { applyPasteResult } = await import('../../../src/renderer/utils/imagePaste')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { PICTURE_ROWS } = await import('../../../src/shared/picture-words')
const { PASTE_NOTES } = await import('../../../src/shared/clipboard-paste')
const { TOAST_MS, hintText } = await import('../../../src/renderer/lib/tab-toast-words')
import type { PasteKeyResult, PasteNotPastedReason } from '../../../src/shared/clipboard-paste'

const HOW = { focused: false, textChord: false }
const result = (reason: PasteNotPastedReason): PasteKeyResult => ({ outcome: 'not-pasted', reason, note: PASTE_NOTES[reason] })
const notice = (id: string) => usePasteHintStore.getState().notices[id]

beforeEach(() => { usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} }) })

/** A row's hint as one line, the image paste key as Alt+V. */
const hintLine = (reason: PasteNotPastedReason): string => (PICTURE_ROWS[reason].hint ?? [])
  .map((p) => (typeof p === 'string' ? p : 'code' in p ? p.code : 'kbd' in p ? p.kbd : 'Alt+V')).join('')

describe('the rows, read by code', () => {
  it('the table is the one list of the sentences: no module keeps a copy of it, or a time of its own for a note', async () => {
    expect(await import('../../../src/shared/clipboard-paste')).not.toHaveProperty('PASTE_NOTES')
    expect(await import('../../../src/renderer/lib/tab-toast-words')).not.toHaveProperty('noteMs')
  })

  it('every reason main can answer has one', () => {
    expect(Object.keys(PICTURE_ROWS).sort()).toEqual([
      'busy', 'machine-busy', 'no-clipboard-tool', 'no-key', 'no-picture', 'no-placeholder', 'not-available', 'not-connected', 'not-written',
      'old-holder', 'prompt-on-screen', 'sentence-not-sent', 'session-gone', 'signed-out', 'too-large', 'too-large-to-send',
    ])
  })

  it('each row is a state and at most three words, names no system in them and no key in its state', () => {
    for (const reason of Object.keys(PICTURE_ROWS) as PasteNotPastedReason[]) {
      const row = PICTURE_ROWS[reason]
      expect(row.text.length, reason).toBeLessThanOrEqual(32)
      expect(row.text.trim().endsWith('.'), reason).toBe(false)
      expect(hintLine(reason).split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length, reason).toBeLessThanOrEqual(3)
      expect(row.text, reason).not.toMatch(/\b(?:Mac|macOS|Windows|Linux)\b|Alt\+V|Option\+V|Ctrl/)
    }
  })

  it('applyPasteResult gives each row in the toast\'s own words, with the sentence as its hover', () => {
    for (const reason of Object.keys(PICTURE_ROWS) as PasteNotPastedReason[]) {
      expect(applyPasteResult(`s-${reason}`, result(reason), HOW)).toBe(false)
      const n = notice(`s-${reason}`)
      expect(n).toMatchObject({ text: PICTURE_ROWS[reason].text, title: PASTE_NOTES[reason], tone: 'info', ms: TOAST_MS.paste })
      expect(n.raw).toBeUndefined()
      expect(hintText(n.hint)).toBe(hintLine(reason))
    }
  })
})
