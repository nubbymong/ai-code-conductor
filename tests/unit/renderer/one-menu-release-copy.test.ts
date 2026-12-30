// 2.1.3-beta.38 release copy for the one menu, PR 3 (the command bar's menus
// and Snap's). The changelog guard checks only that CHANGELOG.md is in sync;
// this pins what the surfaces say about these menus now, so a later sweep
// cannot put back the one-row or two-row choice, "Collapse to a chip", or a
// section moved "between the Global and Session bands".
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const source = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!
const menusLine = (): string => changelog.find((e) => e.version === '2.1.3-beta.38')!.changes.map((c) => c.description).find((d) => d.startsWith('Every right-click and ... menu'))!

describe('the one menu, as the surfaces say it (2.1.3-beta.38, the command bar and Snap)', () => {
  it('the beta.38 menus line says every menu, names the command bar\'s and Snap\'s, and CHANGELOG.md carries it', () => {
    const line = menusLine()
    expect(line).toContain('Every right-click and ... menu in the app is now one menu, with one look, arrow keys and Escape, always inside the window')
    expect(line).toContain('the command bar\'s (a button\'s, a tool\'s, Partner\'s, a section\'s, a band\'s, the bar\'s own and Add\'s) and Snap\'s')
    expect(line).not.toMatch(/Thirty|Twenty/)
    expect(source('CHANGELOG.md')).toContain(flat(line))
  })

  it('the menus line says the row choice is gone and what a bar saved with two rows does', () => {
    const line = menusLine()
    expect(line).toContain('The command bar is always one row: the One row and Two rows choice is gone from its menu and from Settings, and a bar saved with two rows shows every button on one row, the rest in N more.')
    expect(line).toContain('All configs or This config only')
  })

  it('the menus line says which folds tick where the button is: Show in and Move to section, not Move (it ticks nothing)', () => {
    const line = menusLine()
    expect(line).toContain('Show in and Move to section tick where the button is now')
    expect(line).not.toContain('each ticking')
  })

  it('the tips name the menus\' items as they are now: no second row, Collapse, Move to All configs or This config only', () => {
    const oneRow = tip('tip.command-bar-one-row').variants.primary.body
    expect(oneRow).toContain('**Right-click** the command bar to add a command or a section')
    expect(oneRow).not.toMatch(/second row|by default\*\*|switch for the whole row/)
    expect(oneRow).toContain('Show hidden tools brings hidden tools back')
    const sections = tip('tip.command-sections')
    expect(sections.variants.primary.body).toContain('Right-click a section to rename, colour or collapse it.')
    expect(sections.variants.postUse!.body).toContain('Right-click a section and choose **Collapse** to fold it into one chip.')
    for (const t of [oneRow, sections.variants.primary.body, sections.variants.postUse!.body]) {
      expect(t).not.toMatch(/collapse (it )?to a chip|Global and Session bands|\*\*global\*\* commands/i)
    }
  })

  it('the guide lists the command bar\'s and Snap\'s menus with the menu keys; the features page names the menu head\'s words', () => {
    const guide = source('docs/USER_GUIDE.md')
    expect(guide).toContain('Every right-click and **...** menu is one menu, always inside the window:')
    expect(guide).toContain('the command bar\'s (a button\'s, a tool\'s, **Partner**\'s, a section\'s, a band\'s, the bar\'s own and **Add**\'s) and **Snap**\'s')
    const readme = source('docs/features.md')
    expect(readme).toContain('a button\'s right-click menu says which it is: All configs, This config only or Selected configs.')
    expect(readme).toContain('with **Switch account**, keeping its conversation')
  })
})
