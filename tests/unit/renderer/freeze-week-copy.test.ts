// 2.1.3-beta.40 (FRZ40 PR 4): what the user-facing surfaces say of This week.
// The changelog guard checks only that CHANGELOG.md is in sync; the Feature
// Guide, what Ask Conductor knows, the tips and the user guide have no guard,
// and drift silently. This pins that each one names This week, the Slow word
// on the title bar, the thresholds and the files' new fields, and that the
// changelog lines say none of it as a sentence of promise (no em dash).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const tipText = (id: string): string => flat(JSON.stringify(TIPS_LIBRARY.find((t) => t.id === id)!.variants))

describe('the 2.1.3-beta.40 changelog lines for This week', () => {
  const entry = changelog.find((e) => e.version === '2.1.3-beta.40')!
  const lines = entry.changes.map((c) => c.description)
  const mine = lines.filter((l) => /This week|PC busy/.test(l))

  it('says This week, Slow, the thresholds, and that a stable build shows none', () => {
    const week = lines.find((l) => l.startsWith('Services, Advanced has This week'))!
    expect(week).toBeTruthy()
    for (const w of ['Freezes today', 'New mark', 'Copy', '3 times', '60 seconds', '5 percent of a core', 'six hours in a row', 'Slow in amber', 'never as a toast', 'A stable build shows none of this']) expect(week).toContain(w)
  })

  // The release sweep: the fields of the record files, the usage index's count and the replaced load are in no line, as no
  // user sees them; the Feature Guide names the files' fields (below).
  it('names whose a freeze was, and nothing that only a log file shows', () => {
    const all = flat(lines.join(' '))
    for (const w of ['App when the app\'s own work used most of it', 'PC busy', 'Not tracked']) expect(all).toContain(w)
    for (const w of ['freeze-counts.jsonl', 'freezes.jsonl', 'usage index', 'another navigation replaced']) expect(all).not.toContain(w)
  })

  it('uses no em dash', () => {
    expect(mine.length).toBeGreaterThanOrEqual(2)
    for (const l of mine) expect(l).not.toContain('\u2014')
  })
})

// #827 (2.1.3-beta.42): only freezes of the running version raise Slow, and the mark stays until its row was drawn.
describe('the 2.1.3-beta.42 words for what makes Services say Slow', () => {
  const entry = changelog.find((e) => e.version === '2.1.3-beta.42')!
  const line = entry.changes.map((c) => c.description).find((l) => l.startsWith('On a beta, Services no longer says Slow for a freeze'))!

  it('the changelog line is one plain sentence, names the version rule, the row and the amber dot, and CHANGELOG.md carries it', () => {
    expect(line).toBeTruthy()
    for (const w of ['that an update has already fixed', 'only the freezes of the version you are running make it say Slow', 'This week still lists the older ones', 'until you have seen its row there', 'which opening Services in Simple does not show', 'marked with an amber dot']) expect(line).toContain(w)
    expect(line.match(/[.!?](?:\s|$)/g)).toHaveLength(1)
    expect(line).not.toContain('\u2014')
    expect(flat(readFileSync(resolve(ROOT, 'CHANGELOG.md'), 'utf8'))).toContain(flat(line))
  })

})

// 2.1.3-beta.45: the word on the title bar is for the app being slow now. The changelog lines above stay as history.
describe('the words for when Services says Slow', () => {
  it('the Feature Guide says only while the app is slow, and that a cause that keeps coming back puts no word there', () => {
    const s = section('services')
    for (const w of ['says Slow, in amber, only while the app is slow', 'A cause that keeps coming back is in that Copy with its count, and puts no word on the title bar', 'a press opens Advanced at the line', 'it says Slow until 10 minutes after the last of them']) expect(s).toContain(w)
    expect(s).not.toContain('until the line has been on show')
    expect(s).not.toContain('once for each cause')
  })

  it('the user guide says the same', () => {
    const guide = flat(readFileSync(resolve(ROOT, 'docs/USER_GUIDE.md'), 'utf8'))
    for (const w of ['The word goes 10 minutes after the last such freeze: a cause that keeps coming back over the week puts nothing on the title bar.', 'press it to open Advanced at that line']) expect(guide).toContain(w)
    expect(guide).not.toContain('until the line has been on show')
    expect(guide).not.toContain('once for each cause')
  })
})

describe('the Feature Guide, Ask Conductor, the tip and the user guide', () => {
  it('Services and Troubleshooting name This week, Slow, App and PC busy, and the files\' new fields', () => {
    const s = section('services')
    // The beta.34 wording stays. (Services v2, 2.1.3-beta.43: the week is one line, on every build.)
    expect(s).toContain('Not tracked when nothing could be named')
    for (const w of ['ends with one line, This week', 'New on a cause the week before did not have', 'over 5 percent of a core for six hours in a row', 'says Slow, in amber', 'opens Advanced at the line', 'App when the app\'s own work used most of it', 'PC busy when the PC was loaded']) expect(s).toContain(w)
    const t = section('troubleshooting')
    // From beta.43 the hourly file is gone: the minute lines of app.log hold what it held of memory and processor.
    for (const w of ['On every build, Services, Advanced ends with This week', 'The [minute] lines of app.log', 'memory and processor use', 'Its cpu part tells whose freeze it was', 'its Copy gives each cause and each of today\'s freezes with its report']) expect(t).toContain(w)
    for (const w of ['the programs the app started', 'hidden, unfocused and in front']) expect(t).not.toContain(w)
  })

  it('the freeze tip names This week, Copy and Slow, and keeps its id', () => {
    const tip = tipText('tip.freeze-report')
    for (const w of ['This week', 'Copy', 'Slow', 'last seven days']) expect(tip).toContain(w)
  })

  it('the user guide names This week in the Services overlay and in the freeze entry', () => {
    const guide = flat(readFileSync(resolve(ROOT, 'docs/USER_GUIDE.md'), 'utf8'))
    for (const w of ['ends with one line, *This week*', 'gives the week by cause', 'makes **Services** in the title bar say **Slow**', 'press it to open Advanced at that line']) expect(guide).toContain(w)
    for (const w of ['one line that starts with `[minute]`', 'counted since the app started']) expect(guide).toContain(w)
    expect(guide).not.toContain('freeze-counts.jsonl')
  })
})
