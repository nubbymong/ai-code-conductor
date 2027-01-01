/**
 * docs/accounts-and-terms.md: what the app does with a person's sign-ins, and how the project reads the providers'
 * terms. Its sentences were checked against the code by hand; held here is what can go stale without anyone noticing.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

const root = path.join(__dirname, '../../..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')
const page = read('docs/accounts-and-terms.md')

describe('the page on accounts and the providers\' terms', () => {
  it('is our understanding: it claims no approval and no compliance', () => {
    expect(page).toContain('This page is our understanding, not legal advice, and neither Anthropic nor OpenAI has reviewed or approved it.')
    expect(page).not.toMatch(/\bcompl(y|ies|iant|iance with)\b|allowed by|permitted by|approved by/i)
  })

  it('names both pages that were read, and the day', () => {
    expect(page).toContain('(https://code.claude.com/docs/en/legal-and-compliance)')
    expect(page).toContain('(https://learn.chatgpt.com/docs/auth)')
    expect(page).toMatch(/Last read: \d{1,2} [A-Z][a-z]+ \d{4}\./)
  })

  it('every link to a file of this repository leads to one, and the features page and the user guide link the page', () => {
    const local = [...page.matchAll(/\]\((?!https:)([^)#]+)/g)].map((m) => m[1])
    expect(local.length).toBeGreaterThan(0)
    for (const l of local) expect(fs.existsSync(path.join(root, 'docs', l)), l).toBe(true)
    for (const f of ['docs/features.md', 'docs/USER_GUIDE.md']) expect(read(f), f).toMatch(/\]\((\.\/)?accounts-and-terms\.md\)/)
  })

  it('a setup token lasts as long as the page says', () => {
    expect(page).toContain('makes it, and it lasts a year')
    expect(read('src/main/providers/claude/setup-token.ts')).toMatch(/days: 365\b/)
  })
})
