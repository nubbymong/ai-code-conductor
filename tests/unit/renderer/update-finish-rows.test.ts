// Which rows "Finish setting up" has, and what a machine's row says after a refused step. Pure.
import { beforeAll, describe, expect, it } from 'vitest'
import { assistantDue, assistantsSettled, firstUserOf, machineRows, offOnPurpose, sizeText, startingName } from '../../../src/renderer/setup/finish-rows'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { failedState } from '../../../src/renderer/setup/machine-setup'
import { unsupportedIssueUrl, unsupportedLine, unsupportedSystemOf } from '../../../src/shared/unsupported-machine'
import '../../helpers/window-providers'

const ssh = (id: string, host: string, over: Record<string, unknown> = {}) => ({
  id, label: `label ${id}`, sessionType: 'ssh', sshConfig: { host, port: 22, username: 'dev' }, ...over,
}) as never

describe('machines to set up', () => {
  const configs = [ssh('a', 'build.lan'), ssh('b', 'build.lan'), ssh('c', '192.168.1.20'), ssh('d', 'there.lan'), { id: 'l', label: 'local', sessionType: 'local' } as never]
  const sessions = [{ id: 's1', label: 'One', configId: 'a' }, { id: 's2', label: 'Two', configId: 'b' }, { id: 's3', label: 'Three', configId: 'c' }, { id: 's4', label: 'Four', configId: 'd' }, { id: 's5', label: 'Five', configId: 'l' }]

  it('one row for each machine that is not set up, with every session that waits for it', () => {
    const rows = machineRows(sessions, configs, new Set(['dev@there.lan:22']))
    expect(rows.map((r) => [r.target, r.name, r.sessions.map((s) => s.label)])).toEqual([
      ['dev@build.lan:22', 'build', ['One', 'Two']],
      ['dev@192.168.1.20:22', 'label c', ['Three']],
    ])
  })

  it('a machine that is set up is not asked about, also when another config names it', () => {
    expect(machineRows(sessions, configs, new Set(['dev@build.lan:22', 'dev@192.168.1.20:22', 'dev@there.lan:22']))).toEqual([])
  })

  it('a saved config with no port is the machine at port 22, set up or not', () => {
    const bare = [ssh('n', 'rack.lan', { sshConfig: { host: 'rack.lan', username: 'dev' } })]
    const waiting = [{ id: 's1', label: 'One', configId: 'n' }]
    expect(machineRows(waiting, bare, new Set()).map((r) => [r.target, r.port])).toEqual([['dev@rack.lan:22', 22]])
    expect(machineRows(waiting, bare, new Set(['dev@rack.lan:22']))).toEqual([])
  })

  it('a config with no session about to come back has no row', () => {
    expect(machineRows([], configs, new Set())).toEqual([])
  })

  it('a number address takes the config name, a name its first part, never longer than 40', () => {
    expect(startingName('build-server.example', 'x')).toBe('build-server')
    expect(startingName('fe80::1', 'the box')).toBe('the box')
    expect(startingName('10.0.0.2', 'y'.repeat(60))).toHaveLength(40)
  })
})

describe('assistant rows', () => {
  const codex = [{ id: 'x', label: 'Staging API', provider: 'codex' }] as never
  const row = (state: string) => ({ id: 'codex' as const, view: { state: state as never } })

  it('only when a saved config uses it and it is not ready', () => {
    expect(assistantDue(row('signin'), codex, {})).toBe(true)
    expect(assistantDue(row('signin'), [] as never, {})).toBe(false)
    expect(assistantDue(row('ready'), codex, {})).toBe(false)
    expect(assistantDue(row('looking'), codex, {})).toBe(false)
  })

  it('not when the person was asked and left it off', () => {
    expect(assistantDue(row('signin'), codex, { codexAnswered: true, codexEnabled: false })).toBe(false)
    expect(assistantDue(row('signin'), codex, { codexAnswered: true, codexEnabled: true })).toBe(true)
  })

  it('the page is not decided while a used assistant is still being looked at', () => {
    expect(assistantsSettled(false, [], codex)).toBe(false)
    expect(assistantsSettled(true, [row('looking')], codex)).toBe(false)
    expect(assistantsSettled(true, [row('looking')], [] as never)).toBe(true)
    expect(assistantsSettled(true, [row('signin')], codex)).toBe(true)
  })

  it('sizes as the row says them', () => {
    expect(sizeText(212 * 1024 * 1024)).toBe('212 MB')
    expect(sizeText(1.5 * 1024 ** 3)).toBe('1.5 GB')
    expect(sizeText(10)).toBe('1 MB')
  })
})

describe('only what this computer needs', () => {
  beforeAll(() => { composeRendererProviders() })
  const there = [{ id: 'x', label: 'Staging API', provider: 'codex', sessionType: 'ssh', sshConfig: { host: 'build.lan' } }] as never
  const here = [{ id: 'y', label: 'Local API', provider: 'codex', sessionType: 'local' }, { id: 'z', label: 'Docs', sessionType: 'local' }] as never

  it('an assistant only a config on another machine uses has no row here', () => {
    expect(firstUserOf('codex', there)).toBeNull()
    expect(assistantDue({ id: 'codex', view: { state: 'missing' } }, there, {})).toBe(false)
    expect(firstUserOf('codex', here)).toBe('Local API')
    expect(firstUserOf('claude', here)).toBe('Docs')
  })

  it('a program too old only for several accounts has no row for one account, and has one for two', () => {
    const claude = { id: 'claude' as const, view: { state: 'update' as const }, tooOld: true }
    expect(assistantDue(claude, here, {}, 1)).toBe(false)
    expect(assistantDue(claude, here, {}, 2)).toBe(true)
    expect(assistantDue({ id: 'codex', view: { state: 'update' }, tooOld: true }, here, {}, 0)).toBe(true)
  })

  it('a program that is not read, or not supported, still has its row', () => {
    expect(assistantDue({ id: 'claude', view: { state: 'update' }, tooOld: false }, here, {}, 1)).toBe(true)
  })

  it('left off on purpose, by the switch of any assistant, with no name in the rule', () => {
    expect(offOnPurpose('claude', { claudeEnabled: false })).toBe(true)
    expect(offOnPurpose('claude', {})).toBe(false)
    expect(offOnPurpose('codex', {})).toBe(false)
    expect(offOnPurpose('codex', { codexAnswered: true })).toBe(true)
    expect(offOnPurpose('codex', { codexAnswered: true, codexEnabled: true })).toBe(false)
  })
})

describe('what a refused step says next', () => {
  it.each(['name', 'silent', 'ping', 'lost', 'this-pc', 'refused'] as const)('%s: it does not answer', (reach) => {
    expect(failedState({ failure: { reach } }, false)).toEqual({ kind: 'silent' })
  })

  it('a sign-in that needs a password asks for it, one with no key taken asks for a key file', () => {
    expect(failedState({ failure: { reach: 'sign-in', missed: 'password' } }, false)).toEqual({ kind: 'password' })
    expect(failedState({ failure: { reach: 'sign-in' } }, false)).toEqual({ kind: 'key' })
    // A password that was tried and refused is asked for again, and says it was not taken.
    expect(failedState({ failure: { reach: 'sign-in' } }, true)).toEqual({ kind: 'password', again: true })
  })

  it('a system with no helper is a notice, and anything else keeps the app\'s reason whole, on one line', () => {
    const machine = { system: 'FreeBSD', processor: 'x86-64' }
    expect(failedState({ failure: { unsupported: machine } }, false)).toEqual({ kind: 'unsupported', machine })
    const long = failedState({ message: `first\n${'z'.repeat(400)}.` }, false)
    expect(long.kind).toBe('helper')
    expect((long as { reason: string }).reason).toBe(`first ${'z'.repeat(400)}`)
  })
})

describe('the issue a machine with no helper build opens', () => {
  it('holds only the system and the processor, from closed lists', () => {
    expect(unsupportedSystemOf('FreeBSD', 'amd64')).toEqual({ system: 'FreeBSD', processor: 'x86-64' })
    expect(unsupportedSystemOf('Linux', 'i686')).toEqual({ system: 'Linux', processor: '32-bit x86' })
    for (const bad of ['dev@build.lan', 'C:\\Users\\someone', '__proto__', 'constructor', 'x'.repeat(200), 12, null]) {
      expect(unsupportedSystemOf(bad, bad)).toEqual({ system: 'other', processor: 'other' })
    }
  })

  it('builds the address again from those words, whatever it is given', () => {
    const url = unsupportedIssueUrl({ system: 'dev@build.lan /home/dev', processor: '10.0.0.2' })
    expect(url.startsWith('https://github.com/nubbymong/ai-code-conductor/issues/new?')).toBe(true)
    expect(decodeURIComponent(url)).not.toMatch(/build\.lan|home|10\.0\.0\.2|dev@/)
    expect(new URL(url).searchParams.get('title')).toBe('Remote sessions on other (other)')
  })

  it('says it in the drawing words', () => {
    expect(unsupportedLine({ system: 'FreeBSD', processor: 'x86-64' })).toBe('Remote sessions need 64-bit Linux, a Mac or Windows. This machine runs FreeBSD on x86-64.')
  })
})
