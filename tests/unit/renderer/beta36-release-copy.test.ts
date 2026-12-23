// 2.1.3-beta.36 release copy (the release sweep before the cut). The changelog
// guard checks only that CHANGELOG.md is in sync, and the release-copy tests of
// earlier betas pin what each surface must still say; this pins what the
// beta.36 sweep added on top of the lanes' own surface changes:
//   - the top entry: highlights that name every user-facing lane (Services
//     usage, Sentinel, the second partner terminal and where a command button
//     runs, the teardown and registry fixes), beta.35's warnings carried in one
//     line, and the way back to beta.35;
//   - the known issue of a partner on this computer whose shell is slow to
//     start, tied to the cap and the words in the source;
//   - the short button dialog's names, as the dialog shows them (Broadcast
//     under More, Page watch, a Page button) in the knowledge, the tips, the
//     Feature Guide cards and the README;
//   - the update screen's Sentinel line, which says where to turn it on;
//   - the README's shot of the far session's button dialog.
// No word of the second assistant is in this file, for the WP1 gate (the
// legacy-assistant manifest lists every file that names it).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const source = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')

const entry = changelog.find((e) => e.version === '2.1.3-beta.36')
const warnings = (): string[] => entry?.warnings ?? []

describe('the 2.1.3-beta.36 changelog entry', () => {
  it('is above beta.35, once, dated, with highlights, warnings and changes', () => {
    expect(entry).toBeDefined()
    expect(changelog.filter((e) => e.version === '2.1.3-beta.36')).toHaveLength(1)
    // Pins the order, not the place: a later cut puts its own entry on top.
    expect(changelog[changelog.indexOf(entry!) + 1]?.version).toBe('2.1.3-beta.35')
    expect(entry!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(entry!.highlights?.length ?? 0).toBeGreaterThan(200)
    expect(entry!.changes.length).toBeGreaterThan(0)
    for (const c of entry!.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('has highlights that name each user-facing lane', () => {
    const h = entry!.highlights ?? ''
    expect(h).toContain('In the Services overlay\'s Advanced view, a chevron reads where the CPU and memory go')
    expect(h).toContain('Sentinel opens beside Services')
    expect(h).toContain('A session on another machine has a second partner terminal, on This computer, and a command button runs where its short dialog says: on that machine or on This computer.')
    expect(h).toContain('a start that fails after its process launched, a broken input or output, and a process that ends without reporting it.')
    expect(h).toContain('On Windows a registry that does not answer no longer holds the app\'s start for good.')
    expect(h).not.toMatch(/[*`#—]/)
  })

  it('ends its warnings with beta.35\'s carried in one line and the way back to beta.35', () => {
    const w = warnings()
    expect(w.length).toBeGreaterThanOrEqual(5)
    expect(w[w.length - 2]).toBe('The warnings of 2.1.3-beta.35 still apply.')
    expect(w[w.length - 1]).toBe('To go back to 2.1.3-beta.35, download its installer from the GitHub releases page and run it over this version.')
  })

  it('says each change once, with no em dash and no Markdown', () => {
    const lines = [entry!.highlights ?? '', ...warnings(), ...entry!.changes.map((c) => c.description)]
    for (const l of lines) expect(l, l.slice(0, 60)).not.toMatch(/[—*`#]/)
    const descriptions = entry!.changes.map((c) => c.description)
    expect(new Set(descriptions).size).toBe(descriptions.length)
  })
})

describe('a partner on this computer whose shell is slow to start', () => {
  it('waits 10 seconds and says Not typed: partner not up, press again (the source)', () => {
    expect(source('src/renderer/components/CommandBar.tsx')).toContain('const SHELL_UP_CAP_MS = 10_000')
    expect(source('src/renderer/lib/tab-toast-words.ts')).toContain('notUp: { text: \'Not typed: partner not up\', hint: \'press again\' }')
  })

  it('is a known issue with its workaround, and the sessions topic points to it', () => {
    expect(section('known-issues')).toContain('waits up to 10 seconds for that partner\'s shell when the press is what opens it. A shell that takes longer than that to start types nothing, and the tab says Not typed: partner not up. Workaround: press the button again once the partner shows its prompt.')
    expect(section('sessions')).toContain('types once its shell is up; see Known issues and workarounds for a shell slow to start)')
  })
})

describe('the short button dialog, by its own names', () => {
  it('the switch is Broadcast, under More, by the name the row shows', () => {
    // The row's visible name, and the switch's own label since 2.1.3-beta.42
    // (it was 'Send to every open session', words a user never read there).
    expect(source('src/renderer/components/CommandDialog.tsx')).toContain('<MoreRow name="Broadcast"')
    expect(section('sessions')).toContain('Turn on Broadcast, under More in its edit dialog')
    expect(knowledge).not.toContain('Tick Send to every open session')
    expect(knowledge).not.toContain('Turn on Send to every open session')
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.command-broadcast-shift-click')!
    expect(tip.variants.primary.body).toContain('turn on **Broadcast**, under **More**')
    expect(tip.variants.primary.body).not.toContain('**Send to every open session**')
    expect(source('README.md')).toContain('turn on **Broadcast** under More')
    expect(source('README.md')).not.toContain('**Send to every open session**')
  })

  it('the Webview Pane card names Page watch, the Page button and the Browser button', () => {
    const card = trainingSteps.find((s) => s.id === 'webview')!
    const all = flat(JSON.stringify(card))
    expect(all).toContain('**Page watch**, under **More** in its dialog')
    // Ask Conductor's bar has no Browser button (CommandBar: !caps.isAsk).
    expect(all).toContain('Browser in the command bar, on every session but Ask Conductor')
    expect(source('src/renderer/components/CommandBar.tsx')).toContain('{!caps.isAsk && !hiddenHere.has(\'browser\') && coreWrap(\'browser\', <WebviewButton')
    expect(all).not.toContain('watch for a page\\"')
    expect(all).not.toContain('Session toolbar → Web')
    expect(all).not.toContain('enable webview')
    expect(source('README.md')).not.toContain('("watch for a page")')
  })

  it('the Settings card says what Custom Commands lists for each button', () => {
    const card = trainingSteps.find((s) => s.id === 'settings')!
    expect(card.highlights.join('\n')).toContain('Each button\'s row gives its kind, where it runs and where it shows')
  })
})

describe('the update screen\'s Sentinel line', () => {
  it('says Sentinel is off until it is turned on, and where: Settings, General', () => {
    // Sentinel is off by default, and while it is off its title-bar part is a
    // ring with nothing to press, so the line starts with where to turn it on.
    expect(source('src/renderer/onboarding/WhatsNewV2Step.tsx')).toContain('title: \'Sentinel beside Services.\', desc: \'Turn it on in Settings, General: one row for each assistant, and a count on its group in the title bar.\'')
    expect(source('src/renderer/onboarding/WhatsNewV2Step.tsx')).not.toContain('it never opens by itself')
    expect(source('src/renderer/components/SettingsPage.tsx')).toContain('Enable Sentinel')
  })
})

describe('the version check Sentinel shows for a newer assistant', () => {
  it('reads newer or untested, as the source names them; no notice', () => {
    expect(source('src/shared/sentinel-result.ts')).toContain('return analysed ? \'newer\' : \'untested\'')
    expect(knowledge).toContain('row, whose version check reads newer, or untested until Sentinel has checked that version')
    expect(knowledge).not.toContain('shows a notice that its version is newer than AI Code Conductor was tested with')
  })
})

describe('the README', () => {
  it('shows the far session\'s button dialog, as taken, and says what it shows', () => {
    const r = source('README.md')
    expect(r).toContain('<img src="docs/screenshots/shot-command-dialog.png" alt="The New button dialog on a session on another machine: Prompt, Command or Page, the label and the command, then Where it runs, with that machine by its name and This computer, and More closed" width="440">')
    const png = readFileSync(resolve(ROOT, 'docs/screenshots/shot-command-dialog.png'))
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(440)
    expect(r).not.toContain('Screenshot owed (2.1.3-beta.36')
  })

  it('says the Services figures are read once, as the page opens (2.1.3-beta.43, #850: no press, no chevron)', () => {
    const r = source('README.md')
    expect(r).toContain('The CPU and memory are read once, as the page opens')
    expect(r).toContain('has one card for each machine, with everything that runs there')
    expect(r).not.toContain('the chevron on the App head')
  })

  it('the Settings card says each card\'s figures are read once as the page opens, with no chevron (2.1.3-beta.43, #850)', () => {
    const card = trainingSteps.flatMap((step) => [...step.bullets, ...(step.highlights ?? [])]).find((bullet) => bullet.startsWith('Services -- '))!
    expect(card).toContain('Each card\'s CPU and memory are read once, as the page opens')
    expect(card).not.toMatch(/chevron|arrow/i)
  })
})
