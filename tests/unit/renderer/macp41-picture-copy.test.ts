// 2.1.3-beta.42 lane MACP41 (stage 2, issue 813): what the user-facing surfaces say of a picture into a tab on another
// machine, a Mac you added included. The changelog guard checks only that CHANGELOG.md is in sync; the known issues Ask
// Conductor reads, the tips, the user guide and the README have no guard and drift silently. This pins:
//   - the changelog entry (beta.42) and its warning, which replaces beta.40's "Not on Macs yet" one;
//   - the known issues (a Mac takes pictures; how far it was tried; what an old holder says; the workaround);
//   - the tip, the user guide and the README line about what is kept on disk;
//   - the running log's fragment, with the ADR-009 surfaces for the pass.
// A Mac is claimed to work only as far as a run showed: the helper's part was run on Macs (CI), the app's part against a
// stand-in helper in stage 2; stage 3's live job ran a whole paste into Claude Code and Codex on an Apple silicon Mac, and the
// copy says that and nothing wider (not an Intel Mac, not another macOS).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const entry = changelog.find((e) => e.version === '2.1.3-beta.42')!
const lines = (entry?.changes ?? []).map((c) => c.description)
const warnings = entry?.warnings ?? []

describe('the 2.1.3-beta.42 changelog entry for a picture into a tab on another machine', () => {
  it('sits above beta.40 (beta.41 went out without this lane, as a small release of its own)', () => {
    expect(entry).toBeDefined()
    expect(changelog.findIndex((e) => e.version === '2.1.3-beta.42')).toBeLessThan(changelog.findIndex((e) => e.version === '2.1.3-beta.40'))
    expect(changelog.findIndex((e) => e.version === '2.1.3-beta.40')).toBeGreaterThan(0)
  })

  it('warns that a Mac takes pictures now and how far a whole paste there was tried, what an old holder says, and the workaround', () => {
    const w = warnings.find((x) => x.startsWith('Image paste and Snap into a tab through the session helper on a Mac you added now take pictures'))!
    expect(w).toBeTruthy()
    // The systems the last CI run of this lane's paste check passed on with the real Claude Code and Codex (stage 3), and the one it did not try.
    expect(w).toMatch(/In the app's tests for this release, a whole paste into the real Claude Code and Codex took a picture on an Apple silicon Mac with macOS 26, on a Linux x64 machine, a Linux arm64 machine, a Windows x64 machine and a Windows arm64 machine, each reached from the same type of computer, and from a Windows computer into a Linux in WSL; it was not tried with them on an Intel Mac or another macOS version, so a paste may still fail there\./)
    expect(w).not.toMatch(/has not been tried yet|on yours a paste may still fail/)
    expect(w).toMatch(/Image paste not available here, with restart tab under it/)
    expect(w).toMatch(/AirDrop or scp/)
    expect(w).toMatch(/type its path in the prompt/)
    expect(warnings.join('\n')).not.toMatch(/Not on Macs yet/)
  })

  it('carries beta.40\'s other warnings in one line that names it, last, and says which one this release replaces', () => {
    expect(warnings.at(-1)).toMatch(/^The warnings of 2\.1\.3-beta\.40 still apply, except the one about image paste on a Mac/)
  })

  it('says the one request for a picture into a tab on another machine, with the notices it adds, as a feature', () => {
    const l = lines.find((x) => x.startsWith('Alt+V, Ctrl+V with only a picture on the clipboard, and Snap into a tab on another machine'))!
    expect(l).toBeTruthy()
    expect(l).toMatch(/Not pasted: machine busy/)
    expect(l).toMatch(/Nobody signed in there/)
    expect(l).toMatch(/15 seconds/)
    expect(l).toMatch(/Claude Code and Codex/)
  })

  // Review of stage 2, finding 2: the line said an older holder's tab says the same words "on every system". A kept
  // Linux holder that offers `wayland` (since beta.25) and a kept Windows holder that offers `clipboard` (since
  // beta.30) paste as before, by design section 5, and an older Windows holder keeps its own words ("update
  // helper"). In practice the new words reach a Mac tab kept from before the update, and the line says so.
  it('says the new words reach a Mac tab kept from before the update, and that Linux and Windows tabs go on as before', () => {
    const l = lines.find((x) => x.startsWith('A tab on a Mac that was kept running from before this update'))!
    expect(l).toBeTruthy()
    expect(l).toMatch(/Image paste not available here, with restart tab under it/)
    expect(l).toMatch(/Tabs kept on Linux and Windows machines go on taking pictures as before/)
    expect(lines.join('\n')).not.toMatch(/same words on every system/)
  })

  it('uses no em dash and names no machine, address or user', () => {
    for (const l of [...lines, ...warnings, entry.highlights ?? '']) {
      expect(l).not.toContain('\u2014')
      expect(l).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)
    }
  })
})

describe('the known issues, the guide, the tip, the README and the log say the same', () => {
  const known = section('known-issues')

  it('a Mac takes pictures; how far it was tried; an old holder; the workaround; what stays on that Mac', () => {
    const k = known.split('\n\n').join(' ')
    expect(k).toMatch(/Image paste into a tab on a Mac you added was tried whole on an Apple silicon Mac with macOS 26 only\./)
    expect(k).not.toMatch(/not on yours|on your Mac a paste may still fail/)
    expect(k).toMatch(/from 2\.1\.3-beta\.42/)
    expect(k).toMatch(/A whole paste, Alt\+V and Snap, into Claude Code 2\.1\.332 and Codex 0\.157\.1 was run in the app's tests on an Apple silicon Mac with macOS 26/)
    expect(k).toMatch(/in one tab, in two Claude Code tabs at once, in a Claude Code tab and a Codex session at once, and, with Claude Code, after the link was cut between two pastes, with a desktop session signed in that nobody used/)
    expect(k).toMatch(/It was not run on an Intel Mac, on another version of macOS, or with someone using the desktop/)
    expect(k).toMatch(/so a paste may still fail in those cases\./)
    expect(k).not.toMatch(/has not been tried whole yet/)
    expect(k).toMatch(/Image paste not available here, with restart tab under it/)
    expect(k).toMatch(/Workaround: restart the tab; if a paste still does not work, copy the picture to that Mac another way/)
    expect(k).toMatch(/stays on that Mac's clipboard until something else is copied there/)
    expect(k).not.toMatch(/Not on Macs yet|is not available yet\. Alt\+V and Snap/)
  })

  it('the Feature Guide\'s pictures paragraph names the Mac, and what each system keeps', () => {
    const m = section('machines')
    expect(m).toContain('pictures to Linux, Windows and Mac machines')
    expect(m).toContain('on a Mac you added the session helper puts the picture on that Mac\'s clipboard for that Mac only')
  })

  it('the tip says a Mac is taken, and from when', () => {
    const t = TIPS_LIBRARY.find((x) => x.id === 'tip.paste-image')!
    expect(t.variants.primary.body).toContain('A Mac you added is taken too, from 2.1.3-beta.42')
    expect(t.variants.primary.body).toContain('over the tab\'s own connection')
  })

  it('the user guide and the README say what is kept on disk, true for all three systems', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain('Snap and image paste keep no copy of the picture on disk.')
    // Stage 4 (Windows): a Windows machine's helper removes the stored file once it is on the clipboard.
    expect(g).toContain('a Linux machine you added keeps the last picture in that session\'s private folder until the next one or the session\'s end')
    expect(g).toContain('a Windows machine keeps it there only while its session helper puts it on that machine\'s clipboard, and removes it then')
    expect(g).toContain('a Mac keeps none on disk')
    const r = read('README.md')
    expect(r).toContain('capped at 1920px, with no copy kept on disk.')
    expect(r).toContain('a Linux machine you added keeps the last picture in that session\'s private folder until the next one or the session\'s end')
    expect(r).toContain('a Windows machine keeps it there only while its session helper puts it on that machine\'s clipboard')
    expect(r).toContain('a Mac keeps none on disk')
  })

  it('the running log names what was built, what was run, what is not shown, and the surfaces for the ADR-009 pass', () => {
    const f = read('CONTEXT.d/2026-12-19-macp41-stage2-picture-app.md')
    expect(f).toContain('ADR-009')
    for (const surface of ['connection input queue', 'PTY key path', 'paste route', 'IPC door', 'file.done', 'pictures']) expect(f, surface).toContain(surface)
    expect(f).toMatch(/not shown|Not shown/)
    expect(f).toMatch(/live (paste )?job on a Mac is stage 3/)
  })
})
