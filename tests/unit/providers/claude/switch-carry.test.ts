// @vitest-environment node
//
// HDEF39 PR 2 (the harness definition's switchCarry item): the carry of a
// switched conversation's workflow journals (carried-journals.ts holds its
// rules) is the Claude package's now: the module that made it (it was
// sessions/local-journal-carries.ts) lives in the package, its four doors are
// the package's lifecycle (`switchCarry`: a launch, a reported transcript, a
// close; and the lifecycle's `hookEvent` for the prompt), and the app calls
// them through the registry's lifecycle doors, never by name.
//
// The carries themselves are a stand-in that records the calls: what the rules
// do with them is carried-journals.test.ts's. A stand-in that throws is a door
// that never throws.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createClaudePackage } from '../../../../src/main/providers/claude'
import { CLAUDE_LIFECYCLE } from '../../../../src/main/providers/claude/lifecycle'
import { _setLocalJournalCarriesForTest } from '../../../../src/main/providers/claude/journal-carries'
import { registerProviderPackage, _resetProviderRegistryForTest } from '../../../../src/main/providers/core'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../../src/shared/providers'
import type { ProviderPackage } from '../../../../src/main/providers/core'
import { hookEventHeard, setLaunchBindingPorts } from '../../../../src/main/sessions/launch-bindings'
import { carryForgotten, carryLaunched, carryTranscriptReported } from '../../../../src/main/sessions/carry-doors'
import type { JournalCarries } from '../../../../src/main/sessions/carried-journals'

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const Cap = SECOND.charAt(0).toUpperCase() + SECOND.slice(1)
/** The second harness's package, as its own entry point makes it (named by its id, never by its word). */
const secondPackage = async (): Promise<ProviderPackage> => {
  const mod = (await import(/* @vite-ignore */ `../../../../src/main/providers/${SECOND}`)) as Record<string, () => ProviderPackage>
  return mod[`create${Cap}Package`]()
}

type Call = [string, ...unknown[]]
let calls: Call[] = []
let failing = false
const standIn = {
  launched: (...a: unknown[]) => { calls.push(['launched', ...a]); if (failing) throw new Error('boom') },
  reported: (...a: unknown[]) => { calls.push(['reported', ...a]); if (failing) throw new Error('boom'); return Promise.resolve({}) },
  prompted: (...a: unknown[]) => { calls.push(['prompted', ...a]); if (failing) throw new Error('boom') },
  forget: (...a: unknown[]) => { calls.push(['forget', ...a]); if (failing) throw new Error('boom') },
} as unknown as JournalCarries

beforeEach(() => {
  calls = []
  failing = false
  _setLocalJournalCarriesForTest(standIn)
  _resetProviderRegistryForTest()
})
afterEach(() => {
  _setLocalJournalCarriesForTest(null)
  _resetProviderRegistryForTest()
})

describe('the package\'s lifecycle holds the carry\'s doors', () => {
  it('a launch, a reported transcript and a close reach the carries', () => {
    const carry = CLAUDE_LIFECYCLE.switchCarry!
    carry.launched('tab-1', { account: 'profile-a', resumes: 'conv-1' })
    carry.launched('tab-2', null)
    carry.reported('tab-1', '/projects/p/conv-2.jsonl')
    carry.forget('tab-1')
    expect(calls).toEqual([
      ['launched', 'tab-1', { account: 'profile-a', resumes: 'conv-1' }],
      ['launched', 'tab-2', null],
      ['reported', 'tab-1', '/projects/p/conv-2.jsonl'],
      ['forget', 'tab-1'],
    ])
  })

  it('a prompt the hooks report (UserPromptSubmit, a text session id) is the carries\' prompt, and nothing else is', () => {
    const heard = CLAUDE_LIFECYCLE.hookEvent!
    const core = {} as never
    heard({ sessionId: 'tab-1', event: 'UserPromptSubmit' }, core)
    heard({ sessionId: 'tab-1', event: 'Stop' }, core)
    heard({ sessionId: 7, event: 'UserPromptSubmit' }, core)
    heard({ event: 'UserPromptSubmit' }, core)
    expect(calls).toEqual([['prompted', 'tab-1']])
  })

  it('a door never throws, whatever the carries do', () => {
    failing = true
    const carry = CLAUDE_LIFECYCLE.switchCarry!
    expect(() => carry.launched('t', null)).not.toThrow()
    expect(() => carry.reported('t', '/x.jsonl')).not.toThrow()
    expect(() => carry.forget('t')).not.toThrow()
    expect(() => CLAUDE_LIFECYCLE.hookEvent!({ sessionId: 't', event: 'UserPromptSubmit' }, {} as never)).not.toThrow()
  })
})

describe('the app reaches the doors through the registry\'s lifecycles', () => {
  it('every registered lifecycle that holds a carry is told, and one that holds none is left alone', async () => {
    registerProviderPackage(createClaudePackage())
    registerProviderPackage(await secondPackage())
    carryLaunched('tab-1', { provider: DEFAULT_PROVIDER_ID, account: 'profile-a', resumes: null })
    carryLaunched('tab-2', null)
    carryTranscriptReported('tab-1', '/projects/p/conv-9.jsonl')
    carryForgotten('tab-1')
    expect(calls).toEqual([
      ['launched', 'tab-1', { account: 'profile-a', resumes: null }],
      ['launched', 'tab-2', null],
      ['reported', 'tab-1', '/projects/p/conv-9.jsonl'],
      ['forget', 'tab-1'],
    ])
  })

  it('a launch reaches the launching harness\'s own carry with its payload; every other harness\'s is told none, so it arms nothing', async () => {
    const other: Call[] = []
    const theirs = {
      launched: (...a: unknown[]) => { other.push(['launched', ...a]) },
      reported: () => {},
      forget: () => {},
    }
    const pkg = await secondPackage()
    registerProviderPackage(createClaudePackage())
    registerProviderPackage({ ...pkg, session: Object.create(pkg.session, { lifecycle: { value: { switchCarry: theirs } } }) })
    carryLaunched('tab-1', { provider: DEFAULT_PROVIDER_ID, account: 'profile-a', resumes: 'conv-1' })
    expect(calls).toEqual([['launched', 'tab-1', { account: 'profile-a', resumes: 'conv-1' }]])
    expect(other).toEqual([['launched', 'tab-1', null]])
    calls = []
    other.length = 0
    carryLaunched('tab-2', { provider: SECOND, account: 'profile-b', resumes: null })
    expect(calls).toEqual([['launched', 'tab-2', null]])
    expect(other).toEqual([['launched', 'tab-2', { account: 'profile-b', resumes: null }]])
  })

  it('a hook\'s prompt reaches the carries through the lifecycles\' hook door, once', () => {
    registerProviderPackage(createClaudePackage())
    // The hook door hands each lifecycle the core (the PTY manager's ports); the carry's own hearing reads none of it.
    setLaunchBindingPorts({} as never)
    hookEventHeard({ sessionId: 'tab-1', event: 'UserPromptSubmit' })
    expect(calls).toEqual([['prompted', 'tab-1']])
  })

  it('with no package registered no door does anything', () => {
    expect(() => { carryLaunched('t', null); carryTranscriptReported('t', '/x'); carryForgotten('t') }).not.toThrow()
    expect(calls).toEqual([])
  })
})

describe('the carry has left the app\'s own code', () => {
  const root = path.resolve(__dirname, '../../../..')
  const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')

  it('the module is in the package, not among the sessions, and nothing imports it by its old place or its old names', () => {
    expect(fs.existsSync(path.join(root, 'src/main/providers/claude/journal-carries.ts'))).toBe(true)
    expect(fs.existsSync(path.join(root, 'src/main/sessions/local-journal-carries.ts'))).toBe(false)
    for (const file of ['src/main/index.ts', 'src/main/ipc/pty-handlers.ts', 'src/main/sessions/launch-bindings.ts']) {
      const text = read(file)
      expect(text, file).not.toMatch(/local-journal-carries/)
      expect(text, file).not.toMatch(/noteLocalClaude(Launch|Transcript|Prompt)|forgetLocalClaudeCarry|startLocalJournalCarries/)
    }
  })

  it('the three call sites use the registry\'s doors', () => {
    expect(read('src/main/index.ts')).toMatch(/carryTranscriptReported\(sid, p\)/)
    expect(read('src/main/ipc/pty-handlers.ts')).toMatch(/carryForgotten\(sessionId\)/)
    expect(read('src/main/sessions/launch-bindings.ts')).toMatch(/carryLaunched\(sessionId, /)
    // Light: the doors import the registry and nothing of the launch bindings, so the close handler and boot take no more.
    expect(read('src/main/sessions/carry-doors.ts')).not.toMatch(/launch-bindings/)
  })
})
