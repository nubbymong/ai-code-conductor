// The window keeps 1,000 lines of a session's terminal, and the reader of the earlier lines 10,000 (#848). One
// constant each, read by the view and the reader, so the two cannot drift.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { READ_BACK_LINES, TERMINAL_SCROLLBACK_LINES } from '../../../src/shared/terminal-scrollback'

const src = (...parts: string[]): string => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', ...parts), 'utf8')

describe('the lines a terminal keeps', () => {
  it('a session\'s terminal keeps 1,000 lines, reads the constant, and names no number of its own', () => {
    expect(TERMINAL_SCROLLBACK_LINES).toBe(1_000)
    const view = src('renderer', 'components', 'TerminalView.tsx')
    expect(view).toContain('scrollback: TERMINAL_SCROLLBACK_LINES')
    expect(view).not.toMatch(/scrollback:\s*\d/)
  })

  it('the reader keeps what a tab kept before, 10,000 at most (AGENTS.md)', () => {
    expect(READ_BACK_LINES).toBe(10_000)
  })

  it('the session helper keeps no line count of its own: it sends a replay whole', () => {
    expect(src('main', 'session-helper', 'helper-pty.ts')).not.toContain('terminal-scrollback')
  })
})
