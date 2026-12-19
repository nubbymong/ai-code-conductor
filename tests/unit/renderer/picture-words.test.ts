// @vitest-environment jsdom
/**
 * Lane MACP41 (stage 2, issue 813; the design's section 7): the rows a picture into a tab on another machine adds,
 * read by code, never by matching a sentence (src/shared/picture-words.ts), applied in the toast's own words by
 * applyPasteResult (src/renderer/utils/imagePaste.ts) with the sentence on the hover:
 *  - `signed-out`: "Nobody signed in there", sign in there, the hover "Image paste needs this account signed in on that
 *    machine's own screen.";
 *  - `machine-busy`: "Not pasted: machine busy", try again, the hover "Another image is being pasted on that machine.";
 *  - every row is a state and at most three words, names no system, carries no word from a machine, and has no key
 *    in it (so a Mac's Option+V changes none);
 *  - every other reason is shown as before (by its sentence).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: () => {} }))

const { applyPasteResult } = await import('../../../src/renderer/utils/imagePaste')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { PICTURE_ROWS, pictureRow } = await import('../../../src/shared/picture-words')
const { PASTE_NOTES, noteForPlatform } = await import('../../../src/shared/clipboard-paste')
const { TOAST_MS, hintText, wordsOfNote } = await import('../../../src/renderer/lib/tab-toast-words')
import type { PasteKeyResult, PasteNotPastedReason } from '../../../src/shared/clipboard-paste'

const HOW = { focused: false, textChord: false }
const result = (reason: PasteNotPastedReason): PasteKeyResult => ({ outcome: 'not-pasted', reason, note: PASTE_NOTES[reason] })
const notice = (id: string) => usePasteHintStore.getState().notices[id]

beforeEach(() => { usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} }) })

describe('the new rows, read by code', () => {
  it('the closed list is the two codes, with the design\'s words', () => {
    expect(Object.keys(PICTURE_ROWS).sort()).toEqual(['machine-busy', 'signed-out'])
    expect(PICTURE_ROWS['signed-out']).toEqual({ text: 'Nobody signed in there', hint: 'sign in there', note: 'Image paste needs this account signed in on that machine\'s own screen.' })
    expect(PICTURE_ROWS['machine-busy']).toEqual({ text: 'Not pasted: machine busy', hint: 'try again', note: 'Another image is being pasted on that machine.' })
    expect(pictureRow('signed-out')).toBe(PICTURE_ROWS['signed-out'])
    expect(pictureRow('busy')).toBeNull()
    expect(pictureRow('toString')).toBeNull()
  })

  it('each row is a state and at most three words, names no system and no key, and no machine text can reach it', () => {
    for (const row of Object.values(PICTURE_ROWS)) {
      expect(row.text.length).toBeLessThanOrEqual(32)
      expect(row.text.trim().endsWith('.')).toBe(false)
      expect(row.hint.split(/\s+/).length).toBeLessThanOrEqual(3)
      expect(`${row.text} ${row.hint} ${row.note}`).not.toMatch(/\b(?:Mac|macOS|Windows|Linux)\b|Alt\+V|Option\+V|Ctrl/)
      expect(noteForPlatform(row.note, 'darwin')).toBe(row.note)
    }
  })

  it('applyPasteResult gives each row in the toast\'s own words, with the sentence as its hover', () => {
    for (const reason of ['signed-out', 'machine-busy'] as const) {
      const row = PICTURE_ROWS[reason]
      expect(applyPasteResult(`s-${reason}`, result(reason), HOW)).toBe(false)
      const n = notice(`s-${reason}`)
      expect(n).toMatchObject({ text: row.text, title: row.note, tone: 'info', ms: TOAST_MS.paste })
      expect(n.raw).toBeUndefined()
      expect(hintText(n.hint)).toBe(row.hint)
    }
  })

  it('every other reason is shown as before: its sentence, by the sentence rules', () => {
    applyPasteResult('s-busy', result('busy'), HOW)
    expect(notice('s-busy')).toMatchObject({ text: PASTE_NOTES.busy, raw: true })
    expect(wordsOfNote(PASTE_NOTES.busy).text).toBe('Not pasted: session busy')
  })
})
