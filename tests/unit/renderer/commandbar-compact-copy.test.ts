// 2.1.3-beta.37 (lane CBC): what the user-facing surfaces say about the
// command bar's Compact view. The changelog guard checks only that
// CHANGELOG.md is in sync; this pins that the beta.37 entry, the app's own
// knowledge (the Feature Guide and Ask Conductor) and the tips library each
// name it Compact view, as the menu item is (the sidebar's switch is named so;
// the status strip's Compact compacts the conversation, a different thing),
// where it is (the bar's right-click menu) and what it does (the
// symbol alone, in a square the size of Announce, the name on hover, kept
// between runs), in plain words and with no em dash.
import { describe, it, expect } from 'vitest'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')

describe('Compact on the release surfaces', () => {
  it('the 2.1.3-beta.37 entry has one feature line for it', () => {
    const entry = changelog.find((e) => e.version === '2.1.3-beta.37')
    expect(entry).toBeDefined()
    const lines = entry!.changes.filter((c) => /\bCompact view\b/.test(c.description))
    expect(lines).toHaveLength(1)
    expect(lines[0].type).toBe('feature')
    const d = flat(lines[0].description)
    expect(d).toContain('Compact view, in the command bar\'s right-click menu')
    expect(d).toContain('a square the size of Announce')
    expect(d).toContain('Point at a button for its name')
    expect(d).toContain('kept between runs')
    expect(d).not.toMatch(/\u2014/)
  })

  it('the app knowledge says it in one sentence beside Announce', () => {
    const body = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'sessions')!.body)
    const sentence = body.split('. ').find((s) => s.startsWith('The command bar\'s Compact view, ticked in its right-click menu'))
    expect(sentence, 'the Compact view sentence').toBeDefined()
    expect(sentence).toContain('its symbol alone in a square the size of Announce')
    expect(sentence).toContain('its name when you point at it')
    expect(sentence).toContain('kept between runs')
    expect(sentence).not.toMatch(/\u2014/)
    // Beside Announce: it follows Announce's own last sentence.
    expect(body).toContain('Announce is not a command button: it cannot be moved, edited or folded away. The command bar\'s Compact view, ticked')
  })

  it('one short tip names it and where it is', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.command-bar-compact')
    expect(tip).toBeDefined()
    expect(tip!.category).toBe('commands')
    const p = tip!.variants.primary
    expect(p.shortText.length).toBeLessThan(60)
    expect(p.body).toContain('Right-click the command bar and tick **Compact view**')
    expect(p.shortText).toContain('Compact view')
    expect(`${p.title} ${p.body} ${p.focusHint ?? ''}`).not.toMatch(/\u2014/)
  })
})
