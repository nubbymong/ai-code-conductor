/**
 * One definition of the host light/dark signal for every launch path (book
 * item 34): the local Claude env, the Codex env and a remote tab through the
 * session helper.
 */
import { describe, it, expect } from 'vitest'
import { colorFgBgValue, resolveHostColorScheme } from '../../../src/main/providers/host-color-scheme'

describe('colorFgBgValue', () => {
  it('light -> "0;15", dark -> "15;0" (Claude reads the background field)', () => {
    expect(colorFgBgValue('light')).toBe('0;15')
    expect(colorFgBgValue('dark')).toBe('15;0')
  })
})

describe('resolveHostColorScheme (moved here from the Claude provider; same table)', () => {
  it.each([
    ['light', true, 'light'],
    ['light', false, 'light'],
    ['dark', false, 'dark'],
    ['dark', true, 'dark'],
    ['system', true, 'dark'],
    ['system', false, 'light'],
    [undefined, true, 'dark'],
    [undefined, false, 'dark'],
  ] as const)('theme=%s systemDark=%s -> %s', (theme, sysDark, want) => {
    expect(resolveHostColorScheme(theme, sysDark)).toBe(want)
  })
})
