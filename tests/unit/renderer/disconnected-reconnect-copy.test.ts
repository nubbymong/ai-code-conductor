// 2.1.3-beta.40 (DISC40 and its carries): what the user-facing surfaces say of a tab on another machine
// that lost its machine. The changelog guard checks only that CHANGELOG.md is in sync; the known issues
// Ask Conductor reads have no guard, and drift silently. This pins the lines this lane and its carries
// added: Disconnected with Reconnect, the Not restarted notice that now leaves, the Mac paste reason, and
// the known issues that ship with a workaround (Restart to Update on a tab that had ended, Mac paste).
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

  it('says the Mac paste notice names its reason, in a line and as a warning with the workaround', () => {
    const l = lines.find((x) => x.startsWith('A picture pasted into a tab on a Mac you added is still not sent'))!
    expect(l).toBeTruthy()
    expect(l).toMatch(/Image paste not available here/)
    expect(l).toMatch(/Not on Macs yet/)
    const w = (entry.warnings ?? []).find((x) => x.startsWith('Image paste and Snap into a tab through the session helper on a Mac you added are still not available'))!
    expect(w).toBeTruthy()
    expect(w).toMatch(/AirDrop or scp/)
    expect(w).toMatch(/type its path in the prompt/)
  })

  it('uses no em dash', () => {
    for (const l of [...lines, ...(entry.warnings ?? [])].filter((x) => /Mac you added|Not restarted|Disconnected/.test(x))) expect(l).not.toContain('\u2014')
  })
})

describe('the known issues that ship with a workaround', () => {
  it('Restart to Update on a tab on another machine that had ended (issue 806)', () => {
    expect(known).toMatch(/Restart to Update on a tab on another machine that had ended \(from 2\.1\.3-beta\.40\)/)
    expect(known).toMatch(/once the tab runs again, press Restart on it/)
  })

  it('image paste into a tab on a Mac names the notice the tab shows (issue 813), and still the workaround', () => {
    expect(known).toMatch(/Image paste into a tab on a Mac you added is not available yet\./)
    expect(known).toMatch(/Image paste not available here, with Not on Macs yet under it \(from 2\.1\.3-beta\.40/)
    expect(known).toMatch(/copy the picture to that Mac another way/)
  })
})
