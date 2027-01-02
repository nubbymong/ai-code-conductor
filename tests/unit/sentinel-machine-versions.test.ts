// 2.1.3-beta.44: the version the last Check of a machine read goes into the
// comparison the local one goes into (the package's own `setup.versionCheck`),
// with the machine's name in the finding. No read of its own: the finding goes
// when the next Check reads a version in range, or the machine leaves the list.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir(), getVersion: () => '0.0.0' }, BrowserWindow: { getAllWindows: () => [] } }))

import { initSentinel, setSentinelMachines, sentinelMachinesChanged } from '../../src/main/sentinel'
import { machineVersionFindings, type MachineVersions } from '../../src/main/sentinel/sentinel-machines'
import { versionCheckOf } from '../../src/main/sentinel/supported-range'
import { createClaudeVersionCheck } from '../../src/main/providers/claude/version-check'
import type { ProviderId } from '../../src/shared/providers'
import { createClaudePackage } from '../../src/main/providers/claude'
import { createCodexPackage } from '../../src/main/providers/codex'
import { registerProviderPackage, _resetProviderRegistryForTest } from '../../src/main/providers/core'
import type { SentinelState } from '../../src/main/sentinel/sentinel-state'

const OLD = '0.1.0'
const NEW = '99.0.0'
const box = (name: string, versions: MachineVersions['versions'], did = 'a'.repeat(32)): MachineVersions => ({ did, name, versions })

let dir = ''
let state: SentinelState
let machines: MachineVersions[] = []
const machineFindings = () => state.snapshot().findings.filter((f) => f.id.startsWith('machine:'))

beforeEach(() => {
  _resetProviderRegistryForTest()
  registerProviderPackage(createClaudePackage({ review: {} as never }))
  registerProviderPackage(createCodexPackage())
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-sentinel-machines-'))
  machines = []
  setSentinelMachines(() => machines)
  state = initSentinel(dir)
})
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

describe('a machine\'s versions in Sentinel', () => {
  it('a version under a floor raises the package\'s own finding, naming the machine, for each assistant alike', () => {
    // Claude Code's floors are the manifest's (none today): a floor of the test's own shows the same door serves it.
    const floor = createClaudeVersionCheck([{ id: 'f1', area: 'sessions', contract: 'a floor', files: [], failureMode: 'x', severity: 'high', configFixable: false, minCcVersion: '2.0.0' }])
    const checkOf = (id: ProviderId) => (id === 'claude' ? floor : versionCheckOf(id))
    for (const id of ['claude', 'codex'] as const) {
      const local = checkOf(id)!.raised(OLD)
      expect(local.length, `${id} raises nothing for ${OLD}`).toBeGreaterThan(0)
      const got = machineVersionFindings([box('Rocky', { [id]: OLD })], checkOf)
      expect(got.map((f) => f.id)).toEqual(local.map((f) => `machine:${'a'.repeat(32)}:${f.id}`))
      for (const [i, f] of got.entries()) {
        expect(f.title).toBe(`${local[i].title} on Rocky`)
        expect(f.badgeText).toBe(`${local[i].badgeText} on Rocky`)
        expect(f.evidence.startsWith('Rocky: ')).toBe(true)
        expect(f.evidence).not.toContain('Settings, Accounts')
        expect([f.provider, f.severity, f.status]).toEqual([id, local[i].severity, 'open'])
      }
    }
  })

  it('says nothing for a version in range, one that did not read, or an assistant with no check', () => {
    expect(machineVersionFindings([box('Rocky', { claude: NEW, codex: NEW })], versionCheckOf)).toEqual([])
    expect(machineVersionFindings([box('Rocky', { claude: 'not a version', codex: '' })], versionCheckOf)).toEqual([])
    expect(machineVersionFindings([box('Rocky', { codex: OLD })], () => null)).toEqual([])
  })

  it('is raised when the list changes, and goes when the next Check reads a version in range or the machine leaves the list', () => {
    machines = [box('Rocky', { codex: OLD }), box('Mac', { codex: OLD }, 'b'.repeat(32))]
    sentinelMachinesChanged()
    expect(machineFindings().map((f) => f.title.split(' on ').pop()).sort()).toEqual(['Mac', 'Rocky'])
    machines = [box('Rocky', { codex: NEW }), box('Mac', { codex: OLD }, 'b'.repeat(32))]
    sentinelMachinesChanged()
    expect(machineFindings().map((f) => f.title.split(' on ').pop())).toEqual(['Mac'])
    machines = []
    sentinelMachinesChanged()
    expect(machineFindings()).toEqual([])
  })

  it('a Check that read no version keeps the finding; a machine gone takes even a muted one', () => {
    machines = [box('Rocky', { codex: OLD })]
    sentinelMachinesChanged()
    machines = [box('Rocky', {})]
    sentinelMachinesChanged()
    expect(machineFindings()).toHaveLength(1)
    state.setStatus(machineFindings()[0].id, 'muted')
    machines = []
    sentinelMachinesChanged()
    expect(machineFindings()).toEqual([])
  })

  it('records that do not read change nothing', () => {
    machines = [box('Rocky', { codex: OLD })]
    sentinelMachinesChanged()
    setSentinelMachines(() => { throw new Error('not read') })
    expect(machineFindings()).toHaveLength(1)
  })

  it('a renamed machine is named by its new name, and a dismissed finding stays dismissed', () => {
    machines = [box('Rocky', { codex: OLD })]
    sentinelMachinesChanged()
    machines = [box('Builder', { codex: OLD })]
    sentinelMachinesChanged()
    expect(machineFindings().map((f) => f.title.endsWith(' on Builder'))).toEqual([true])
    state.setStatus(machineFindings()[0].id, 'dismissed')
    sentinelMachinesChanged()
    expect(machineFindings().map((f) => f.status)).toEqual(['dismissed'])
  })

  it('is there at the start, from the records alone', () => {
    machines = [box('Rocky', { codex: OLD })]
    fs.rmSync(dir, { recursive: true, force: true })
    state = initSentinel(dir)
    expect(machineFindings()).toHaveLength(1)
  })
})
