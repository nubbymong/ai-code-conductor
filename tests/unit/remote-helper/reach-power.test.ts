/// <reference types="vite/client" />
/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): the one owner of trying a machine again follows the PC's sleep. A suspend aborts the
 * tries in flight (its timer stays), a resume starts the quick tries afresh (reach.ts `suspend` and `resume`, tested on a
 * fake clock in reach.test.ts). Two powerMonitor hooks of its own in main (src/main/index.ts), each in its own guard and
 * AFTER the freeze record's block, so a freeze record that does not start (its try is entered and throws) leaves them
 * armed; and one that throws does not stop the PC's own suspend or resume.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import indexSource from '../../../src/main/index.ts?raw'
import { resumeMachineReach, setRemoteHelperDeps, suspendMachineReach } from '../../../src/main/remote-helper'
import type { Reach } from '../../../src/main/remote-helper/reach'
import type { RemoteMachines } from '../../../src/main/remote-helper/machines'
import { FakeSsh } from './fake-ssh'

const made: Reach[] = []
vi.mock('../../../src/main/remote-helper/reach', async (orig) => {
  const m = await orig<typeof import('../../../src/main/remote-helper/reach')>()
  return { ...m, createReach: (deps: Parameters<typeof m.createReach>[0]) => { const r = m.createReach(deps); made.push(r); return r } }
})

afterEach(() => { setRemoteHelperDeps(null); made.length = 0 })

describe('the owner follows the PC\'s sleep', () => {
  it('the hooks tell the owner, and say nothing before the app\'s machines are plugged in', () => {
    expect(() => { suspendMachineReach(); resumeMachineReach() }).not.toThrow()
    setRemoteHelperDeps({
      platform: 'win32', settings: () => ({}), machines: { get: () => undefined, list: () => [], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
      runner: new FakeSsh({ answer: () => ({ code: 1 }) }), bundledSha256: () => null, systemPrefersDark: () => true, log: () => {},
      signals: { toolsServed: () => true, status: () => {}, event: () => {}, serve: () => true, ended: () => {}, account: () => {}, started: () => {} },
    })
    const told: string[] = []
    const r = made[0]
    const suspend = r.suspend.bind(r)
    const resume = r.resume.bind(r)
    r.suspend = () => { told.push('suspend'); suspend() }
    r.resume = () => { told.push('resume'); resume() }
    suspendMachineReach()
    resumeMachineReach()
    expect(told).toEqual(['suspend', 'resume'])
  })

  it('main arms both hooks outside the freeze record\'s block, each in a guard of its own', () => {
    const src = indexSource.replace(/\r\n/g, '\n')
    const freezeEnds = src.indexOf("logWarn('[freeze] the freeze record did not start:'")
    expect(freezeEnds).toBeGreaterThan(0)
    const suspendAt = src.indexOf("powerMonitor.on('suspend', () => { try { suspendMachineReach()")
    const resumeAt = src.indexOf("powerMonitor.on('resume', () => { try { resumeMachineReach()")
    expect(suspendAt, 'the suspend hook is armed after the freeze record\'s block').toBeGreaterThan(freezeEnds)
    expect(resumeAt, 'the resume hook is armed after the freeze record\'s block').toBeGreaterThan(freezeEnds)
    // Their own try, which logs and goes on, so the start-up after them is not stopped by them.
    const guard = src.slice(freezeEnds, resumeAt + 200)
    expect(guard).toMatch(/try \{\n\s+powerMonitor\.on\('suspend'/)
    expect(src.slice(resumeAt, resumeAt + 600)).toMatch(/\} catch \(err\) \{ logWarn\('\[remote-helper\] the owner of the tries does not follow the PC/)
    // Each hook is called once in main, and the freeze record's own two are untouched.
    expect(src.match(/suspendMachineReach\(\)/g)).toHaveLength(1)
    expect(src.match(/resumeMachineReach\(\)/g)).toHaveLength(1)
    expect(src).toContain("powerMonitor.on('suspend', () => { try { noteSystemSleep() }")
    expect(src).toContain("powerMonitor.on('resume', () => { try { noteSystemSleep() }")
  })
})
