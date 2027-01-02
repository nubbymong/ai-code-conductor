import { describe, it, expect } from 'vitest'
import { detectClaudeUi } from '../../../../src/main/providers/claude/ui-detection'

describe('Claude UI detection', () => {
  describe('detectClaudeUi', () => {
    it('matches strict box-drawing rules at any phase', () => {
      expect(detectClaudeUi('╭───────────────╮', false)).toBe(true)
    })
    it('does not match short box drawing pre-claudeSent (powerline-like)', () => {
      expect(detectClaudeUi('╭──╮', false)).toBe(false)
    })
    it('matches lenient markers only after claudeSent', () => {
      expect(detectClaudeUi('❯ hello', true)).toBe(true)
      expect(detectClaudeUi('❯ hello', false)).toBe(false)
    })
    it('matches vertical bars + glyphs after claudeSent', () => {
      expect(detectClaudeUi('│ some output', true)).toBe(true)
    })
  })
})
