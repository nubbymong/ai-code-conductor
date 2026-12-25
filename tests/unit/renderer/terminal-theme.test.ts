// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { getTerminalTheme } from '../../../src/renderer/components/terminal/terminalTheme'

afterEach(() => { document.documentElement.style.cssText = '' })

describe('getTerminalTheme', () => {
  it('reads background from --surface-stage', () => {
    document.documentElement.style.setProperty('--surface-stage', '#123456')
    expect(getTerminalTheme().background).toBe('#123456')
  })
  it('reads foreground from --terminal-foreground', () => {
    document.documentElement.style.setProperty('--terminal-foreground', '#abcdef')
    expect(getTerminalTheme().foreground).toBe('#abcdef')
  })
  it('maps ansi red to --status-danger', () => {
    document.documentElement.style.setProperty('--status-danger', '#ff0000')
    expect(getTerminalTheme().red).toBe('#ff0000')
  })
  it('honors a user terminal-background override when provided', () => {
    document.documentElement.style.setProperty('--surface-stage', '#111111')
    expect(getTerminalTheme('#00ff00').background).toBe('#00ff00')
  })
})

// 2.1.3-beta.43 (FLT43 PR 7): selected text was hard to see (1.07 to 1 against the terminal in the dark theme).
describe('selected text', () => {
  it('reads the selection from --terminal-selection, with the terminal text colour on it', () => {
    document.documentElement.style.setProperty('--terminal-selection', '#386ca9')
    document.documentElement.style.setProperty('--terminal-foreground', '#eef2f7')
    expect(getTerminalTheme().selectionBackground).toBe('#386ca9')
    expect(getTerminalTheme().selectionForeground).toBe('#eef2f7')
  })
  it('keeps the selection under a user terminal background', () => {
    document.documentElement.style.setProperty('--terminal-selection', '#4f88c5')
    expect(getTerminalTheme('#00ff00').selectionBackground).toBe('#4f88c5')
  })
})

describe('one theme builder', () => {
  const RENDERER = path.resolve(__dirname, '../../../src/renderer')
  const sources = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? sources(p) : /\.tsx?$/.test(e.name) ? [p] : []
  })

  it('the second builder is gone, and nothing imports it', () => {
    expect(fs.existsSync(path.join(RENDERER, 'lib', 'terminal-theme.ts'))).toBe(false)
    const importers = sources(RENDERER).filter((f) => /from '[^']*lib\/terminal-theme'/.test(fs.readFileSync(f, 'utf8')))
    expect(importers).toEqual([])
    expect(fs.readFileSync(path.join(RENDERER, 'components', 'SetupDialog.tsx'), 'utf8')).toContain("import { getTerminalTheme } from './terminal/terminalTheme'")
  })
})
