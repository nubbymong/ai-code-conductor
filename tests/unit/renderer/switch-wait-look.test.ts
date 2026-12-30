// The look of a waiting switch and of the menu that says it, where only the stylesheet holds it.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const CSS = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
/** The declarations of the rule that begins a line with `selector` alone. */
const rule = (selector: string): string => new RegExp(`(?:^|\\n)${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(CSS)?.[1] ?? ''

describe('the head of the list while a switch waits', () => {
  it('is inset 15px on both sides', () => {
    expect(rule('.sw-wait')).toContain('padding: 0 15px;')
  })
})

describe('the menus of the app', () => {
  it('a menu\'s rules are seen in the dark: they are drawn in the strong line colour', () => {
    expect(rule('.svc-menu .svc-mr')).toContain('background: var(--border-strong);')
  })
})

describe('the question about running work', () => {
  it('has air between its line, its number and its choice, more between rows than along one', () => {
    expect(rule('.sw-ask-work')).toContain('gap: 10px 8px;')
  })
})
