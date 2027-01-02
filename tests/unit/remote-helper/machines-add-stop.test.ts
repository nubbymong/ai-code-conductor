/**
 * 2.1.3-beta.45: Stop while an Add runs. The ssh under way ends and no other is started, so the machine is left as by a
 * lost link; nothing is recorded, and the next Add of it goes on under the same id. Against a fake ssh (fake-ssh.ts).
 */
import { describe, it, expect } from 'vitest'
import { RemoteMachines, type MachineStore } from '../../../src/main/remote-helper/machines'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

const SHA = 'a'.repeat(64)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
const CONFIGS = [{ id: 'c1', label: 'API tests', sessionType: 'ssh', sshConfig: { host: 'build.lan', port: 22, username: 'dev', remotePath: '/w' } }]

const answerOf = (c: ExecCall): FakeAnswer => {
  const n = c.values[0]
  switch (c.script) {
    case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }) }
    case 'install': return { stdout: result(n, { hash: SHA }) }
    case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
    case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` }
    case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
    default: return { code: 1 }
  }
}

function world() {
  let stopAt: ExecCall['script'] | null = null
  let press: () => void = () => {}
  // The ssh that Stop ends prints nothing more.
  const ssh = new FakeSsh({ answer: (c) => { if (c.script === stopAt) { press(); return {} } return answerOf(c) } })
  let onWrite: () => void = () => {}
  const store = { value: null as unknown, read: () => store.value, write: (v: unknown) => { onWrite(); store.value = JSON.parse(JSON.stringify(v)) } }
  const logs: string[] = []
  const m = new RemoteMachines({
    runner: ssh, store: store as MachineStore, bundled: async () => ({ ok: true, helpers: [HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: (l) => { logs.push(l) },
  })
  const ask = async (): Promise<string> => {
    const q = await m.prepare(CONFIGS, 'c1')
    if (!q.ok) throw new Error(q.message)
    return q.token
  }
  /** An Add, with Stop pressed while the exec of `script` runs. */
  const addStoppedAt = async (script: ExecCall['script']) => {
    const token = await ask()
    let pressed: boolean | undefined
    stopAt = script
    press = () => { pressed = m.stopAdd(token) }
    const answer = await m.add(token)
    stopAt = null
    return { answer, pressed, token }
  }
  const ran = (): string[] => ssh.calls.map((c) => c.script)
  /** The id each probe was run for. */
  const ids = (): string[] => ssh.calls.filter((c) => c.script === 'probe').map((c) => c.values[1])
  const recorded = (): unknown[] => (store.value as { machines?: unknown[] } | null)?.machines ?? []
  const whileWriting = (fn: () => void): void => { onWrite = fn }
  return { m, ssh, ask, addStoppedAt, ran, ids, recorded, logs, whileWriting }
}

describe('Stop while an Add runs', () => {
  it.each([
    ['before the copy', 'probe', ['probe']],
    ['during the copy', 'install', ['probe', 'install']],
    ['after the copy', 'selftest', ['probe', 'install', 'commit', 'version', 'selftest']],
  ] as const)('%s: that ssh ends, no other starts, and nothing is recorded', async (_when, at, ran) => {
    const w = world()
    const { answer, pressed } = await w.addStoppedAt(at)
    expect(pressed).toBe(true)
    expect(answer).toEqual({ ok: false, message: 'The Add was stopped.' })
    expect(w.ran()).toEqual([...ran])
    expect(w.ssh.children[w.ssh.children.length - 1].killed).toBe(true)
    expect(w.recorded()).toEqual([])
  })

  it('once the machine is being recorded there is nothing left to stop', async () => {
    const w = world()
    const token = await w.ask()
    let pressed: boolean | undefined
    w.whileWriting(() => { pressed = w.m.stopAdd(token) })
    expect((await w.m.add(token)).ok).toBe(true)
    expect(pressed).toBe(false)
    expect(w.recorded()).toHaveLength(1)
  })

  it('the next Add goes on under the same id and finishes', async () => {
    const w = world()
    await w.addStoppedAt('install')
    const done = await w.m.add(await w.ask())
    expect(done.ok).toBe(true)
    const [first, second] = w.ids()
    expect(second).toBe(first)
    expect(done.did).toBe(first)
    expect(w.recorded()).toHaveLength(1)
  })

  it('an Add that was not stopped is not touched by a Stop of another, and there is nothing to stop after it', async () => {
    const w = world()
    const token = await w.ask()
    expect(w.m.stopAdd(token)).toBe(false)
    expect((await w.m.add(token)).ok).toBe(true)
    expect(w.m.stopAdd(token)).toBe(false)
    expect(w.m.stopAdd(undefined)).toBe(false)
  })
})
