// 2.1.3-beta.32 (plan v3.2 D57 and section 3.4, lane L0): each SSH Persistent
// line a machine's card can carry today (remote-helper/machines.ts
// persistentNote) has its own code, from the same reading, so the page never
// draws "SSH Persistent: Off" for tabs that are in fact kept, or kept on the
// usual SSH path. Pinned against main's own notes, machine by machine.
// 2.1.3-beta.38 (the remote cutover, ADR-045; its fix round): no note says the
// usual SSH path. A machine whose logind gave no answer takes them through the
// helper not kept (the route state's Not kept, never Off), and one no Check read
// starts none until a Check.
import { describe, it, expect } from 'vitest'
import { WINDOWS_KEPT_NOTE, logoutCleanUp, persistentNote } from '../../../src/main/remote-helper/machines'
import { MACHINE_REASON_WORDS, machineReasonText, persistentReasonCode } from '../../../src/shared/machine-reason-words'

type Rec = Parameters<typeof persistentNote>[0]
const linux = (logind?: { kill: string; exclude: string; linger: string }): Rec => ({ os: 'Linux', user: 'dev', ...(logind ? { logind } : {}) })
const windows = (jobReading?: 'left' | 'stayed'): Rec => ({ os: 'Windows', user: 'dev', ...(jobReading ? { jobReading } : {}) })

const MACHINES: Array<[string, Rec]> = [
  ['Linux, logind ends your processes', linux({ kill: 'yes', exclude: '', linger: 'no' })],
  ['Linux, logind ends them but not for this user', linux({ kill: 'yes', exclude: 'root dev', linger: '' })],
  ['Linux, logind keeps them', linux({ kill: 'no', exclude: '', linger: 'yes' })],
  ['Linux, logind gave no answer', linux({ kill: '', exclude: '', linger: '' })],
  ['Linux, never read by a Check', linux()],
  ['Mac', { os: 'Darwin', user: 'dev' }],
  ['Windows, kept', windows('left')],
  ['Windows, not kept', windows('stayed')],
  ['Windows, no job reading', windows()],
]

describe('SSH Persistent: a code for each of main\'s notes', () => {
  it.each(MACHINES)('%s', (_name, m) => {
    const note = persistentNote(m)
    const code = persistentReasonCode(m.os === 'Windows', logoutCleanUp(m))
    // A card with no line has no code, and one with a line has one.
    expect(code === null).toBe(note === undefined)
    if (note === undefined || code === null) return
    expect(note).not.toMatch(/usual SSH path/)
    const kept = note === WINDOWS_KEPT_NOTE
    const unread = /got no answer from logind/.test(note)
    const notKept = /are not kept here/.test(note) && !unread
    const startsNothing = /start nothing here/.test(note)
    expect([kept, notKept, unread, startsNothing].filter(Boolean)).toHaveLength(1)
    expect(code === 'persistent-kept').toBe(kept)
    expect(code === 'persistent-off').toBe(notKept)
    expect(code === 'persistent-usual-path').toBe(unread)
    expect(code === 'persistent-unknown').toBe(startsNothing)
    if (unread) expect(note).toMatch(/are not kept here/)
    // Only the note that says Press Check offers Check.
    expect(MACHINE_REASON_WORDS[code].action === 'Check').toBe(/Press Check/.test(note))
    // "Off" is drawn only where logout ends them; an unread machine's tabs
    // read Not kept, the route's state.
    expect(machineReasonText(code) === 'SSH Persistent: Off').toBe(notKept)
  })

  it('each SSH Persistent code is reached by some machine', () => {
    const reached = new Set(MACHINES.map(([, m]) => persistentReasonCode(m.os === 'Windows', logoutCleanUp(m))))
    for (const c of ['persistent-off', 'persistent-kept', 'persistent-usual-path', 'persistent-unknown'] as const) expect(reached.has(c), c).toBe(true)
  })
})
