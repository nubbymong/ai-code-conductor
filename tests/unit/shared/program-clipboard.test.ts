/**
 * 2.1.3-beta.42 (#854, ADR-069): a program in a terminal puts text on this
 * computer's clipboard (OSC 52). Every limit of that door has a test here that
 * fails without it. The wiring into the terminal is
 * renderer/terminalview-program-right-press.test.tsx.
 */
import { describe, it, expect } from 'vitest'
import {
  readProgramCopy,
  programCopyAllowed,
  isProgramCopyText,
  isProgramCopyKey,
  PROGRAM_COPY_MAX_BYTES,
  PROGRAM_COPY_GESTURE_MS,
} from '../../../src/shared/program-clipboard'

const b64 = (text: string | Uint8Array): string => Buffer.from(text).toString('base64')
const write = (text: string | Uint8Array, selection = 'c'): string => `${selection};${b64(text)}`
const textOf = (data: string): string | null => {
  const copy = readProgramCopy(data)
  return copy.kind === 'text' ? copy.text : null
}

describe('what one OSC 52 asks for', () => {
  it('a write of text to the "c" selection is that text, whole', () => {
    expect(textOf(write('hello'))).toBe('hello')
    expect(textOf(write('two\nlines\tand a tab, caf\u00e9 \u5b57 \u{1F600}'))).toBe('two\nlines\tand a tab, caf\u00e9 \u5b57 \u{1F600}')
    // Unpadded base64 is what some programs send.
    expect(textOf('c;aGVsbG8')).toBe('hello')
    // A byte order mark at the start is part of the text, not a mark to drop.
    expect(textOf(write('\ufeffhello'))).toBe('\ufeffhello')
  })

  it('a query asks to read the clipboard: it is no write, and nothing answers it', () => {
    expect(readProgramCopy('c;?')).toEqual({ kind: 'none' })
    expect(readProgramCopy(';?')).toEqual({ kind: 'none' })
    expect(readProgramCopy('p;?')).toEqual({ kind: 'none' })
  })

  it('an empty write (which would clear the clipboard) and a malformed one are no write', () => {
    expect(readProgramCopy('c;')).toEqual({ kind: 'none' })
    expect(readProgramCopy('c')).toEqual({ kind: 'none' })
    expect(readProgramCopy('')).toEqual({ kind: 'none' })
  })

  it.each(['p', 's', '0', '', 'cp', 'pc', 'C', 'q'])('only the "c" selection: a write naming "%s" is refused', (selection) => {
    expect(readProgramCopy(write('hello', selection))).toEqual({ kind: 'refused' })
  })

  it('text only: bytes that are no UTF-8, and a payload that is no base64, are refused', () => {
    expect(readProgramCopy(write(new Uint8Array([0x68, 0xff, 0xfe, 0x69])))).toEqual({ kind: 'refused' })
    expect(readProgramCopy(write(new Uint8Array([0xc3])))).toEqual({ kind: 'refused' })
    expect(readProgramCopy('c;not base64!')).toEqual({ kind: 'refused' })
    expect(readProgramCopy('c;aGVsbG8=;aGVsbG8=')).toEqual({ kind: 'refused' })
    expect(readProgramCopy('c;a')).toEqual({ kind: 'refused' })
    expect(readProgramCopy('c;aGV sbG8=')).toEqual({ kind: 'refused' })
  })

  it('at most 100,000 bytes, counted on the decoded text', () => {
    expect(PROGRAM_COPY_MAX_BYTES).toBe(100_000)
    expect(textOf(write('a'.repeat(100_000)))).toHaveLength(100_000)
    expect(readProgramCopy(write('a'.repeat(100_001)))).toEqual({ kind: 'refused' })
    // Bytes, not characters: 50,001 two-byte characters are 100,002 bytes.
    expect(readProgramCopy(write('\u00e9'.repeat(50_001)))).toEqual({ kind: 'refused' })
    expect(textOf(write('\u00e9'.repeat(50_000)))).toHaveLength(50_000)
  })

  it('control characters other than tab and newline are taken out', () => {
    const dirty = `a\u0000b\u0007c\u001b[201~d\re\u000bf\u000cg\u007fh\u0080i\u009bj\tk\nl`
    expect(textOf(write(dirty))).toBe('abc[201~defghij\tk\nl')
    // Nothing left is nothing to copy: the clipboard is not cleared.
    expect(readProgramCopy(write('\u001b\u0007\r'))).toEqual({ kind: 'refused' })
  })
})

describe('when a write is taken', () => {
  const at = { tabInFront: true, windowFocused: true, sinceGestureMs: 0 }

  it('the tab in front of a focused window, just after the user\'s own gesture', () => {
    expect(programCopyAllowed(at)).toBe(true)
    expect(programCopyAllowed({ ...at, sinceGestureMs: PROGRAM_COPY_GESTURE_MS })).toBe(true)
  })

  it('a tab that is not in front, or a window without the focus, is refused', () => {
    expect(programCopyAllowed({ ...at, tabInFront: false })).toBe(false)
    expect(programCopyAllowed({ ...at, windowFocused: false })).toBe(false)
  })

  it('only a short time after the gesture, and never without one', () => {
    expect(PROGRAM_COPY_GESTURE_MS).toBe(2_000)
    expect(programCopyAllowed({ ...at, sinceGestureMs: null })).toBe(false)
    expect(programCopyAllowed({ ...at, sinceGestureMs: PROGRAM_COPY_GESTURE_MS + 1 })).toBe(false)
    expect(programCopyAllowed({ ...at, sinceGestureMs: -1 })).toBe(false)
  })
})

describe('the keys a program copies on', () => {
  const key = (k: string, over: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: true, metaKey: false, altKey: false, ...over })

  // A terminal gives a program no Ctrl+Insert: it is the terminal's own copy.
  it('Ctrl+C, for every program, and no other key of its own', () => {
    expect(isProgramCopyKey(key('c'))).toBe(true)
    expect(isProgramCopyKey(key('C'))).toBe(true)
    expect(isProgramCopyKey(key('Insert'))).toBe(false)
  })

  it('an assistant\'s own, where its package declares it', () => {
    expect(isProgramCopyKey(key('o'))).toBe(false)
    expect(isProgramCopyKey(key('o'), ['o'])).toBe(true)
    expect(isProgramCopyKey(key('O'), ['o'])).toBe(true)
  })

  it('no other key, and none without Ctrl or with Alt or Meta', () => {
    expect(isProgramCopyKey(key('Enter'), ['o'])).toBe(false)
    expect(isProgramCopyKey(key('v'))).toBe(false)
    expect(isProgramCopyKey(key('c', { ctrlKey: false }))).toBe(false)
    expect(isProgramCopyKey(key('c', { altKey: true }))).toBe(false)
    expect(isProgramCopyKey(key('c', { metaKey: true }))).toBe(false)
  })
})

describe('what main will write', () => {
  it('the text the rule gives', () => {
    expect(isProgramCopyText('two\nlines\tand a tab, caf\u00e9')).toBe(true)
    expect(isProgramCopyText('a'.repeat(100_000))).toBe(true)
  })

  it('nothing that is not a string, not empty, with no other control character and within the limit', () => {
    for (const bad of [undefined, null, 1, {}, ['a'], '', 'a\u001b', 'a\r\nb', 'a\u007f', 'a\u009b', 'a'.repeat(100_001), '\u00e9'.repeat(50_001)]) {
      expect(isProgramCopyText(bad)).toBe(false)
    }
  })
})
