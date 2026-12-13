/**
 * S2.8: the tab's transport part, one field of the tab's record in the session directory, and its doors
 * (transportPartOf, dropTransportPart, transportParts), on their own. Opaque to the directory: the remote helper
 * module (remote-helper/index.ts) alone writes and reads it and lets go of each of its facts at that fact's own points
 * (pinned by transport-by-moment.test.ts). The directory makes it at the module's first write, keeps the record while
 * it is held (across a run's end, a kill, a Restart, the session's end), lets it go when the module drops it, and
 * gives a tab closed while a run of it still ends no new part (S2.7.4's closed rule) until a spawn opens it again.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as dir from '../../../src/main/sessions/session-directory'
import { createScope } from '../../../src/main/sessions/release-table'

let n = 0
const fresh = (): string => `transport-part-${++n}`
const fields = (pid: number) => ({ ptyProcess: { pid } as never, window: {} as never, agent: null, appStartedCli: false })
type Part = { held: string | null }
const make = (): Part => ({ held: 'a fact' })
/** A tab with a live run, its scopes open, as a spawn leaves it. */
function started(id: string, pid: number): dir.Run {
  dir.openScopes(id, createScope)
  const run = dir.adoptRun(id, fields(pid))
  dir.setSessionLive(id, true)
  return run
}
/** The session's end, as finishSession leaves the record. */
function ended(id: string): void {
  dir.dropRun(id, 'ended')
  dir.setSessionLive(id, false)
  dir.releaseSessionScope(id)
}

describe('the transport part and its doors', () => {
  it('a read makes nothing: no part, no record', () => {
    const id = fresh()
    expect(dir.transportPartOf<Part>(id)).toBeNull()
    expect(dir.session(id)).toBeUndefined()
  })

  it('the first write makes it, on a record made with it; a later make is given the same part', () => {
    const id = fresh()
    const part = dir.transportPartOf(id, make)!
    expect(part).toEqual({ held: 'a fact' })
    expect(dir.session(id), 'the part keeps the record').toBeDefined()
    expect(dir.transportPartOf<Part>(id)).toBe(part)
    expect(dir.transportPartOf(id, make), 'made once').toBe(part)
    dir.dropTransportPart(id)
    expect(dir.transportPartOf<Part>(id)).toBeNull()
    expect(dir.session(id), 'dropped: nothing else holds the record').toBeUndefined()
  })

  it('is kept across a run\'s end: a kill, the next run\'s adoption, the old run\'s exit, the session\'s end', () => {
    const id = fresh()
    const first = started(id, 1)
    const part = dir.transportPartOf(id, make)!
    dir.dropRun(id, 'ending')
    expect(dir.transportPartOf<Part>(id), 'killed').toBe(part)
    dir.adoptRun(id, fields(2))
    expect(dir.transportPartOf<Part>(id), 'the next run adopted').toBe(part)
    dir.runGone(first)
    expect(dir.transportPartOf<Part>(id), 'the old run\'s exit').toBe(part)
    ended(id)
    expect(dir.transportPartOf<Part>(id), 'the session\'s end').toBe(part)
    expect(dir.session(id), 'the part keeps the record').toBeDefined()
    dir.releaseTabScope(id)
    expect(dir.transportPartOf<Part>(id), 'the close lets go of nothing of it: its module does').toBe(part)
    dir.dropTransportPart(id)
    expect(dir.session(id), 'nothing of the tab is left').toBeUndefined()
  })

  it('a drop with something else holding the record keeps the record, and the run', () => {
    const id = fresh()
    const run = started(id, 3)
    dir.transportPartOf(id, make)
    dir.dropTransportPart(id)
    expect(dir.transportPartOf<Part>(id)).toBeNull()
    expect(dir.currentRun(id)).toBe(run)
    ended(id)
    expect(dir.session(id)).toBeUndefined()
  })

  it('a tab closed while a run of it still ends is given no new part, until a spawn opens it again', () => {
    const id = fresh()
    started(id, 4)
    dir.dropRun(id, 'ending')
    dir.releaseTabScope(id)
    expect(dir.session(id), 'the ending run keeps the record').toBeDefined()
    expect(dir.transportPartOf(id, make), 'closed').toBeNull()
    expect(dir.transportPartOf<Part>(id)).toBeNull()
    dir.openScopes(id, createScope)
    const part = dir.transportPartOf(id, make)
    expect(part, 'opened again by a spawn').toEqual({ held: 'a fact' })
    dir.dropTransportPart(id)
  })

  it('a part made before a close is still the module\'s to read and let go of after it', () => {
    const id = fresh()
    started(id, 5)
    const part = dir.transportPartOf(id, make)!
    dir.dropRun(id, 'ending')
    dir.releaseTabScope(id)
    expect(dir.transportPartOf(id, make)).toBe(part)
    dir.dropTransportPart(id)
    expect(dir.transportPartOf<Part>(id)).toBeNull()
  })

  it('transportParts lists every held part with its tab\'s id, in the order the records were made', () => {
    const a = fresh()
    const b = fresh()
    const c = fresh()
    const pa = dir.transportPartOf(a, make)!
    dir.transportPartOf(b, make)
    const pc = dir.transportPartOf(c, make)!
    dir.dropTransportPart(b)
    const listed = dir.transportParts().filter(([id]) => id === a || id === b || id === c)
    expect(listed).toEqual([[a, pa], [c, pc]])
    dir.dropTransportPart(a)
    dir.dropTransportPart(c)
    expect(dir.transportParts().filter(([id]) => id === a || id === c)).toEqual([])
  })

  it('the directory imports nothing from the remote helper module, and reads no member of the part', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/main/sessions/session-directory.ts'), 'utf8')
    expect(src).not.toMatch(/from '\.\.\/remote-helper/)
    expect(src).not.toMatch(/\.transport\??\./)
  })
})
