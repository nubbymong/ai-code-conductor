// 2.1.3-beta.25 plan phase 3 (aicc_planning#481): Compact and the model pill on
// a Codex session on another machine through the session helper have main
// type their command (pty:submitCommand), reading the holder's screen there
// with the stricter check, not this computer's copy of the screen
// (src/renderer/lib/codexComposer.ts):
//  - which sessions those are: an SSH Codex session (Codex reaches another
//    machine only through the session helper);
//  - main's answer in words: null when sent, why not otherwise;
//  - one command on its way per session at a time, and a door that fails or
//    throws says the prompt was not ready, never rejects.
import { describe, it, expect, vi } from 'vitest'
import {
  codexOnAnotherMachine, codexMachineCommandNote, typeCodexCommandOnMachine,
  NOT_AT_PROMPT, NOT_SHOWN_ON_MACHINE, SENDING_ALREADY,
} from '../../../src/renderer/lib/codexComposer'
import type { SubmitNotDeliveredReason } from '../../../src/shared/types'

describe('which Codex sessions run on another machine', () => {
  it('an SSH session with its connection is one; a session on this computer, or one with no connection, is not', () => {
    expect(codexOnAnotherMachine({ sessionType: 'ssh', sshConfig: { host: 'example.test' } })).toBe(true)
    expect(codexOnAnotherMachine({ sessionType: 'local' })).toBe(false)
    expect(codexOnAnotherMachine({ sessionType: 'ssh' })).toBe(false)
    expect(codexOnAnotherMachine({ sshConfig: { host: 'example.test' } })).toBe(false)
    expect(codexOnAnotherMachine(null)).toBe(false)
    expect(codexOnAnotherMachine(undefined)).toBe(false)
  })
})

describe("main's answer in words", () => {
  it('sent: nothing to say', () => {
    expect(codexMachineCommandNote({ delivered: true })).toBeNull()
  })

  it.each<[SubmitNotDeliveredReason, string]>([
    ['busy-timeout', NOT_AT_PROMPT],
    ['prompt-on-screen', NOT_AT_PROMPT],
    ['session-gone', NOT_AT_PROMPT],
    ['not-drawn', NOT_SHOWN_ON_MACHINE],
    ['too-tall', NOT_SHOWN_ON_MACHINE],
    ['refused-text', NOT_SHOWN_ON_MACHINE],
  ])('%s', (reason, said) => {
    expect(codexMachineCommandNote({ delivered: false, reason })).toBe(said)
  })
})

describe('a command on its way to main', () => {
  it('asks main once with the session and the command, and says what came of it', async () => {
    const submit = vi.fn(async () => ({ delivered: false as const, reason: 'busy-timeout' as const }))
    expect(await typeCodexCommandOnMachine('s1', '/compact', { submit, pending: new Set() })).toBe(NOT_AT_PROMPT)
    expect(submit.mock.calls).toEqual([[{ sessionId: 's1', command: '/compact' }]])
  })

  it('a second press for the session while one is on its way asks nothing more; another session is asked; the first answer frees it', async () => {
    let answer: (r: { delivered: true }) => void = () => {}
    // The first ask waits for its answer; every later one is answered at once.
    let asks = 0
    const submit = vi.fn(() => (asks++ === 0 ? new Promise<{ delivered: true }>((r) => { answer = r }) : Promise.resolve({ delivered: true as const })))
    const pending = new Set<string>()
    const first = typeCodexCommandOnMachine('s1', '/model', { submit, pending })
    expect(await typeCodexCommandOnMachine('s1', '/model', { submit, pending })).toBe(SENDING_ALREADY)
    expect(await typeCodexCommandOnMachine('s2', '/model', { submit, pending })).toBeNull()
    expect(submit).toHaveBeenCalledTimes(2)
    answer({ delivered: true })
    expect(await first).toBeNull()
    expect(pending.size).toBe(0)
    expect(await typeCodexCommandOnMachine('s1', '/compact', { submit, pending })).toBeNull()
  })

  it('a door that rejects or throws says the prompt was not ready, and frees the session', async () => {
    const pending = new Set<string>()
    expect(await typeCodexCommandOnMachine('s1', '/compact', { submit: () => Promise.reject(new Error('no bridge')), pending })).toBe(NOT_AT_PROMPT)
    expect(await typeCodexCommandOnMachine('s1', '/compact', { submit: () => { throw new Error('no bridge') }, pending })).toBe(NOT_AT_PROMPT)
    expect(pending.size).toBe(0)
  })
})
