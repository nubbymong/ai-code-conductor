/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): the spawn flag `attachOnly`, a start that can only attach.
 *
 * The window sends it for a start that must never launch a program on a machine: a press on a left-running card, a Re-attach
 * on the Machines page, and the start that follows a helper update the app's own try ran. It can only TAKE a start's rights AWAY
 * (main reads it as "this start attaches to the session its machine keeps, or says it has none, and starts nothing"), never add
 * one, so the door is strict: a literal `true`, and only for a tab that goes to a session its machine keeps (ssh and the tab's
 * kept mark), never a Terminal only tab, a partner terminal or a sign-in tab.
 *
 * These parse the REAL schema (spawnOptionsSchema), as the door does; the route's own refusals (a container and its step, a tab
 * under tmux) are read where the route is (tests/unit/remote-helper/attach-only.test.ts).
 */
import { describe, it, expect } from 'vitest'
import { spawnOptionsSchema } from '../../../src/main/ipc/pty-handlers'

const SSH = { host: 'example.com', port: 22, username: 'me', remotePath: '~/proj' }
const KEPT = { ssh: SSH, remoteVia: 'helper' as const }
const parses = (o: Record<string, unknown>): boolean => spawnOptionsSchema.safeParse(o).success

describe('attachOnly at the spawn door', () => {
  it('is taken for a tab on another machine that carries the kept mark', () => {
    expect(parses({ ...KEPT, attachOnly: true })).toBe(true)
    expect(parses({ ...KEPT })).toBe(true)
  })

  it('is a strict true: false, a string, a number and anything else is refused', () => {
    for (const v of [false, 'true', 1, 0, null, {}, [], [true]]) {
      expect(parses({ ...KEPT, attachOnly: v }), JSON.stringify(v)).toBe(false)
    }
  })

  it('is refused without ssh', () => {
    expect(parses({ remoteVia: 'helper', attachOnly: true })).toBe(false)
    expect(parses({ attachOnly: true })).toBe(false)
  })

  it('is refused without the kept mark', () => {
    expect(parses({ ssh: SSH, attachOnly: true })).toBe(false)
    expect(parses({ ssh: SSH, remoteVia: undefined, attachOnly: true })).toBe(false)
  })

  it('is refused with shellOnly, a partner or Terminal only tab (plainTerminal), and each kind of sign-in', () => {
    expect(parses({ ...KEPT, attachOnly: true, shellOnly: true })).toBe(false)
    expect(parses({ ...KEPT, attachOnly: true, plainTerminal: true })).toBe(false)
    expect(parses({ ...KEPT, attachOnly: true, remoteAccountSignIn: true })).toBe(false)
    expect(parses({ ...KEPT, attachOnly: true, localAccountSignIn: true })).toBe(false)
    // The same tab without the flag is as it was.
    expect(parses({ ...KEPT, shellOnly: true })).toBe(true)
    expect(parses({ ...KEPT, remoteAccountSignIn: true })).toBe(true)
  })

  it('names its refusal in one issue, on the field', () => {
    const r = spawnOptionsSchema.safeParse({ ssh: SSH, attachOnly: true })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(r.error.issues.map((i) => i.path.join('.'))).toEqual(['attachOnly'])
    }
  })
})
