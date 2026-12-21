// 2.1.3-beta.40 (DISC40 and its carries): what the user-facing surfaces say of a tab on another machine
// that lost its machine. The changelog guard checks only that CHANGELOG.md is in sync; the known issues
// Ask Conductor reads have no guard, and drift silently. This pins the lines this lane and its carries
// added: Disconnected with Reconnect, the Not restarted notice that now leaves, the Mac paste reason, and
// the known issues that ship with a workaround (Mac paste; the Restart to Update entry of beta.40 is gone, see below).
import { describe, it, expect } from 'vitest'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const entry = changelog.find((e) => e.version === '2.1.3-beta.40')!
const lines = entry.changes.map((c) => c.description)
const known = flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body)

describe('the 2.1.3-beta.40 changelog lines of a tab that lost its machine', () => {
  it('says Disconnected with Reconnect, and Restart held back', () => {
    const l = lines.find((x) => x.startsWith('A tab on another machine that could not be attached to its session again'))!
    expect(l).toBeTruthy()
    expect(l).toMatch(/Disconnected/)
    expect(l).toMatch(/Reconnect/)
  })

  it('says the Not restarted notice leaves once the tab runs again, and Updating helper with it', () => {
    const l = lines.find((x) => x.startsWith('The Not restarted notice on a tab on another machine no longer stays'))!
    expect(l).toBeTruthy()
    expect(l).toMatch(/goes with the tab's next start, and when a later Restart goes through/)
    expect(l).toMatch(/Updating helper/)
  })

  // The release sweep: told once, as the warning; it was told again as a change.
  it('says the Mac paste notice names its reason, once, as a warning with the workaround', () => {
    expect(lines.filter((x) => /Image paste not available here/.test(x))).toEqual([])
    const w = (entry.warnings ?? []).find((x) => x.startsWith('Image paste and Snap into a tab through the session helper on a Mac you added are still not available'))!
    expect(w).toBeTruthy()
    expect(w).toMatch(/Image paste not available here, with Not on Macs yet/)
    expect(w).toMatch(/AirDrop or scp/)
    expect(w).toMatch(/type its path in the prompt/)
  })

  it('uses no em dash', () => {
    for (const l of [...lines, ...(entry.warnings ?? [])].filter((x) => /Mac you added|Not restarted|Disconnected/.test(x))) expect(l).not.toContain('\u2014')
  })
})

describe('the known issues that ship with a workaround', () => {
  // Lane PARI42 PR 4 (2.1.3-beta.42, issue 806): a Restart on a tab with no link now ends the program its machine still keeps, so
  // Restart to Update applies the update there too. The known issue beta.40 shipped with is gone; the beta.40 changelog stays.
  it('no longer lists Restart to Update on a tab on another machine that had ended (issue 806 is fixed)', () => {
    expect(known).not.toMatch(/Restart to Update on a tab on another machine that had ended/)
    expect(known).not.toMatch(/once the tab runs again, press Restart on it/)
  })

  // Lane MACP41 (2.1.3-beta.42, issue 813): the Mac took no picture in beta.40 and said so with Not on Macs yet. Now it
  // takes pictures, and the known issue says how far that was tried; the beta.40 warning above stays as that release said it.
  it('image paste into a tab on a Mac says how far it was tried, what an old holder says, and the workaround (issue 813)', () => {
    expect(known).toMatch(/Image paste into a tab on a Mac you added was tried whole on an Apple silicon Mac with macOS 26 only\./)
    expect(known).not.toMatch(/Not on Macs yet/)
    expect(known).toMatch(/Image paste not available here, with restart tab under it/)
    expect(known).toMatch(/was run in the app's tests on an Apple silicon Mac with macOS 26/)
    expect(known).toMatch(/copy the picture to that Mac another way/)
  })
})
