// 2.1.3-beta.37 lane TFONT: the pure parts of a live terminal font change
// (src/renderer/components/terminal/liveTerminalFont.ts). TerminalView's use of
// them is in terminalview-font-live.test.tsx.
import { describe, it, expect } from 'vitest'
import {
  TERMINAL_LINE_HEIGHT_DEFAULT,
  setTerminalFontOptions,
  terminalFontKey,
  terminalLiveFontOptions,
} from '../../../src/renderer/components/terminal/liveTerminalFont'
import { terminalFontOptions } from '../../../src/renderer/components/terminal/terminalFont'
import { DEFAULT_TERMINAL_SETTINGS } from '../../../src/renderer/stores/settingsStore'

describe('live terminal font options (lane TFONT)', () => {
  it('the line height default is the store default, and the options add only the line height to the font options', () => {
    expect(TERMINAL_LINE_HEIGHT_DEFAULT).toBe(DEFAULT_TERMINAL_SETTINGS.lineHeight)
    expect(terminalLiveFontOptions(undefined)).toEqual({ ...terminalFontOptions({}), lineHeight: DEFAULT_TERMINAL_SETTINGS.lineHeight })
    expect(terminalLiveFontOptions({ fontSize: 15, lineHeight: 1.5 })).toEqual({ ...terminalFontOptions({ fontSize: 15 }), lineHeight: 1.5 })
  })

  it('the key is the same for the same options and differs for a change of each one', () => {
    const base = { fontFamily: 'Fira Code', fontSize: 14, fontWeight: 400, lineHeight: 1.3 }
    expect(terminalFontKey({ ...base })).toBe(terminalFontKey({ ...base, cursorBlink: false } as typeof base))
    expect(terminalFontKey(undefined)).toBe(terminalFontKey({}))
    for (const change of [{ fontFamily: 'Consolas' }, { fontSize: 15 }, { fontWeight: 500 }, { lineHeight: 1.4 }]) {
      expect(terminalFontKey({ ...base, ...change }), JSON.stringify(change)).not.toBe(terminalFontKey(base))
    }
  })

  it('setTerminalFontOptions sets only the options that differ, and says whether it set any', () => {
    const sets: string[] = []
    const options = new Proxy({ ...terminalLiveFontOptions(undefined) } as Record<string, unknown>, {
      set: (target, key, value) => { sets.push(String(key)); target[key as string] = value; return true },
    })
    expect(setTerminalFontOptions(options, terminalLiveFontOptions(undefined)), 'the same options: nothing to set').toBe(false)
    expect(sets).toEqual([])
    expect(setTerminalFontOptions(options, terminalLiveFontOptions({ fontSize: 16, lineHeight: 1.5 }))).toBe(true)
    expect(sets).toEqual(['fontSize', 'lineHeight'])
    expect(options.fontSize).toBe(16)
    expect(options.lineHeight).toBe(1.5)
  })
})
