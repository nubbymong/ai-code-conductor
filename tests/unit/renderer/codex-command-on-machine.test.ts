// 2.1.3-beta.25 plan phase 3, 2.1.3-beta.42 (#847, #853): the control lines
// main types for a Codex session (pty:submitCommand): Compact on another
// machine, and the Model and Effort picks and the picker on this computer and
// on another (src/renderer/lib/codexComposer.ts):
//  - which sessions run on another machine: an SSH Codex session (Codex
//    reaches another machine only through the session helper);
//  - main's answer in words: null when sent, what was in the way otherwise;
//  - the same line is on its way once per session; a later pick goes to main,
//    which puts it in the place of one still waiting; a door that fails or
//    throws says it was not sent, never rejects;
//  - a line that waits for the turn to end is told once, in words.
import { describe, it, expect, vi } from 'vitest'
import {
  codexOnAnotherMachine, codexCommandNote, sendCodexCommand,
  CODEX_COMMAND_WORDS, SENDING_ALREADY,
} from '../../../src/renderer/lib/codexComposer'
import type { SubmitNotDeliveredReason, SubmitNotSentWhy } from '../../../src/shared/types'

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
    expect(codexCommandNote({ delivered: true })).toBeNull()
  })

  it.each<[SubmitNotDeliveredReason, SubmitNotSentWhy | undefined, string]>([
    ['busy-timeout', 'working', 'Codex is working'],
    ['busy-timeout', 'text-at-prompt', 'Text at the prompt'],
    ['busy-timeout', 'starting', 'Starting'],
    ['busy-timeout', 'unreadable', 'Prompt not readable'],
    ['busy-timeout', undefined, 'Codex is working'],
    ['prompt-on-screen', undefined, 'Question on screen'],
    ['session-gone', undefined, 'Session ended'],
    ['not-drawn', undefined, 'Not shown'],
    ['too-tall', undefined, 'Not shown'],
    ['refused-text', undefined, 'Not sent'],
  ])('%s %s', (reason, why, said) => {
    expect(codexCommandNote({ delivered: false, reason, ...(why ? { why } : {}) })).toBe(said)
  })
})

describe('a command on its way to main', () => {
  it('asks main once with the session and the command, and says what came of it', async () => {
    const submit = vi.fn(async () => ({ delivered: false as const, reason: 'busy-timeout' as const }))
    expect(await sendCodexCommand('s1', '/compact', { submit, pending: new Set() })).toBe(CODEX_COMMAND_WORDS.working)
    expect(submit.mock.calls).toEqual([[{ sessionId: 's1', command: '/compact' }]])
  })

  it('a second press for the session while one is on its way asks nothing more; another session is asked; the first answer frees it', async () => {
    let answer: (r: { delivered: true }) => void = () => {}
    // The first ask waits for its answer; every later one is answered at once.
    let asks = 0
    const submit = vi.fn(() => (asks++ === 0 ? new Promise<{ delivered: true }>((r) => { answer = r }) : Promise.resolve({ delivered: true as const })))
    const pending = new Set<string>()
    const first = sendCodexCommand('s1', '/model', { submit, pending })
    expect(await sendCodexCommand('s1', '/model', { submit, pending })).toBe(SENDING_ALREADY)
    expect(await sendCodexCommand('s2', '/model', { submit, pending })).toBeNull()
    expect(submit).toHaveBeenCalledTimes(2)
    answer({ delivered: true })
    expect(await first).toBeNull()
    expect(pending.size).toBe(0)
    expect(await sendCodexCommand('s1', '/compact', { submit, pending })).toBeNull()
  })

  it('another pick goes to main while one is on its way; nothing does while Compact is typed', async () => {
    const submit = vi.fn(() => new Promise<{ delivered: true }>(() => {}))
    const pending = new Set<string>()
    void sendCodexCommand('s1', '/model --reasoning=low', { submit, pending })
    void sendCodexCommand('s1', '/model --reasoning=high', { submit, pending })
    expect(submit).toHaveBeenCalledTimes(2)
    void sendCodexCommand('s2', '/compact', { submit, pending })
    expect(await sendCodexCommand('s2', '/model', { submit, pending })).toBe(SENDING_ALREADY)
    expect(submit).toHaveBeenCalledTimes(3)
  })

  it('a line that waits for the turn says so, and then what came of it', async () => {
    const said: string[] = []
    let answer: (r: { delivered: true }) => void = () => {}
    const submit = vi.fn((_args: unknown, onWaiting?: () => void) => {
      onWaiting?.()
      return new Promise<{ delivered: true }>((r) => { answer = r })
    })
    const sent = sendCodexCommand('s1', '/model --reasoning=low', { submit, pending: new Set() }, (note) => said.push(note))
    expect(said).toEqual(['Waiting for Codex'])
    answer({ delivered: true })
    expect(await sent).toBeNull()
  })

  it('a door that rejects or throws says it was not sent, and frees the session', async () => {
    const pending = new Set<string>()
    expect(await sendCodexCommand('s1', '/compact', { submit: () => Promise.reject(new Error('no bridge')), pending })).toBe('Not sent')
    expect(await sendCodexCommand('s1', '/compact', { submit: () => { throw new Error('no bridge') }, pending })).toBe('Not sent')
    expect(pending.size).toBe(0)
  })
})
