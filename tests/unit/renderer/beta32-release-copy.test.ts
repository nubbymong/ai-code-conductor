// 2.1.3-beta.32 release copy, pass 1 (lane L10: the user-facing surface
// sweep). The changelog guard checks only that CHANGELOG.md is in sync, and
// the release-copy tests of earlier betas pin what each surface must still
// say; this pins what beta.32 took away and put in:
//   - README: no shot of the old sidebar, Machines or Accounts UI; the one
//     sidebar shot is this beta's CI shot, with no text chunk in the file;
//     every picture it names is in the tree;
//   - the user guide: the Machines page, notices, copying and pictures;
//   - the tips: one for each new thing a user would not find alone;
//   - no surface names the update dialog's old button or the picture copy
//     Snap no longer keeps.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const tips = TIPS_LIBRARY.map((t) => flat(JSON.stringify(t.variants))).join('\n')
const cards = trainingSteps.map((s) => flat(JSON.stringify(s))).join('\n')

describe('README: the pictures are of the UI this beta ships', () => {
  const readme = (): string => read('README.md')

  it('shows the new sidebar from its CI shot and no shot of the old UI', () => {
    const r = readme()
    expect(r).toContain('<img src="docs/screenshots/shot-sidebar.png" alt="The session sidebar: Quick Start pins, and session cards with their machine, account and harness pill" width="256">')
    for (const old of ['hero-banner.png', 'shot-sessions.png', 'shot-canvas.png', 'shot-tokenomics.png', 'shot-logs.png', 'shot-insights.png']) {
      expect(r, old).not.toContain(`docs/screenshots/${old}`)
    }
  })

  it('names only pictures that are in the tree', () => {
    const named = [...readme().matchAll(/src="(docs\/screenshots\/[^"]+)"/g)].map((m) => m[1])
    expect(named.length).toBeGreaterThan(0)
    for (const file of named) expect(existsSync(resolve(ROOT, file)), file).toBe(true)
  })

  it('the sidebar shot is a small PNG with no text chunk (nothing but the picture)', () => {
    const file = resolve(ROOT, 'docs/screenshots/shot-sidebar.png')
    expect(statSync(file).size).toBeLessThan(200_000)
    const b = readFileSync(file)
    expect(b.subarray(1, 4).toString('latin1')).toBe('PNG')
    const kinds: string[] = []
    for (let i = 8; i + 8 <= b.length;) {
      const len = b.readUInt32BE(i)
      kinds.push(b.toString('latin1', i + 4, i + 8))
      i += 12 + len
    }
    expect(kinds[0]).toBe('IHDR')
    expect(kinds.at(-1)).toBe('IEND')
    expect(kinds.filter((k) => ['tEXt', 'iTXt', 'zTXt', 'eXIf'].includes(k))).toEqual([])
  })

  it('says what is built: the card, the Accounts page as cards, Keep running, and no picture kept', () => {
    const r = readme()
    expect(r).toContain('Each session card carries the whole picture: one pill at its top right for how it connects and the state it is in')
    expect(r).toContain('a session that needs you pulses three times, then holds, and its card glows amber from its right edge')
    expect(r).toContain('the Machines page on the left rail shows every machine as a card')
    expect(r).toContain('capped at 1920px, with no copy kept on disk.')
    expect(r).not.toMatch(/when you choose Save sessions|with a JPEG copy saved|green \*\*working\*\* pill|one line each with one figure|folded to one line until you open it/)
  })
})

describe('the user guide: the Machines page, notices, copying and pictures', () => {
  it('has the two new sections and says what each control does', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain('### The Machines page')
    expect(g).toContain('### Notices, copying and pictures')
    expect(g).toContain('**Shift+right-click** a selection (on a Mac, **Shift+Ctrl+click** too) for the terminal menu with the selection kept: **Copy one line** joins every selected line with single spaces, and **Copy as shown** copies exactly what is on screen.')
    expect(g).toContain('**Settings, General, Terminal, Start in PowerShell** and restart the tab.')
    expect(g).toContain('Snap and image paste keep no copy of the picture on disk.')
    expect(g).not.toMatch(/a note above the terminal|is a dashboard\.|its line reads \*Needs attention|This is still my account/)
  })
})

describe('the tips, the cards and the Feature Guide', () => {
  it('a tip for each new thing a user would not find alone', () => {
    for (const id of ['tip.machines-rename', 'tip.copy-one-line', 'tip.helper-update-kept-session', 'tip.claude-direct-start', 'tip.tab-toast']) {
      expect(TIPS_LIBRARY.some((t) => t.id === id), id).toBe(true)
    }
  })

  it('no surface names the update dialog\'s old button or a picture copy Snap no longer keeps', () => {
    for (const [name, text] of [['knowledge', knowledge], ['tips', tips], ['cards', cards]] as const) {
      expect(text, name).not.toMatch(/Save sessions|JPEG copy|Delete screenshots automatically/)
    }
  })

  it('the Machines card does not show the old Machines page', () => {
    expect(trainingSteps.find((s) => s.id === 'machines')!.screenshotFilename).not.toBe('step-machines.jpg')
  })
})

describe('the ADRs of this beta', () => {
  it('records the direct start, machines by address, and no picture on disk', () => {
    expect(read('architecture/decisions/2026-12-09-adr-035-a-native-claude-code-tab-on-windows-starts-directly.md')).toMatch(/^# ADR-035: A native Claude Code tab on Windows starts directly/)
    expect(read('architecture/decisions/2026-12-09-adr-036-a-machine-is-added-by-its-address-with-its-own-name-and-sign-in.md')).toMatch(/^# ADR-036: A machine is added by its address/)
    const adr032 = read('architecture/decisions/2026-11-28-adr-032-images-reach-every-cli-through-its-own-clipboard-paste.md')
    expect(adr032).toContain('## Amendment, 2.1.3-beta.32: declared exception 13')
    expect(adr032).toContain('becomes: "Snap and vision keep no picture on disk. The only files are (a) the old SSH path\'s fetch file')
  })
})
