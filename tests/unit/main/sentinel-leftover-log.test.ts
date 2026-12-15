/**
 * 2.1.3-beta.34 (TK, B1): Sentinel's start closes the leftover findings the
 * panel does not list (sentinel-state.ts, isUnlistedLeftover) and logs it
 * ONCE, with the count: the first start after the update closes them; every
 * later start finds none and logs nothing. Through the real Sentinel start on
 * a state folder of this suite's own; the logger is a spy and Electron a stub.
 *
 * 2.1.3-beta.39 (SENT39): the same for the open findings of a change the app
 * is proven to handle (sentinel-handled.ts), closed at the start with the
 * entries named: logged once, nothing at a second start. The ids are built
 * from SENTINEL_PROVIDERS, so this file names no assistant.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  app: { getPath: () => os.tmpdir() },
}))
const log = vi.hoisted(() => ({ info: [] as string[] }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (...a: unknown[]) => { log.info.push(a.map(String).join(' ')) },
  logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn(),
}))

import { initSentinel } from '../../../src/main/sentinel/index'
import { SENTINEL_PROVIDERS } from '../../../src/shared/sentinel-types'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-sen-left-'))
  log.info = []
})
// Only the folder this file made: its own prefix, directly in the temp folder.
afterEach(() => { if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith('ccc-sen-left-')) fs.rmSync(dir, { recursive: true, force: true }) })

const leftover = (id: string, feature: string) => ({
  id, kind: 'compat', severity: 'info', title: `Reviewed change ${id}`, evidence: `- A changelog line for ${id}`,
  affectedFeature: feature, badgeText: 'One user-facing sentence.', status: 'open', createdAt: 1,
})
const breaking = {
  id: 'cc:2.1.251:0a1b2c3d4e5f', kind: 'compat', severity: 'high', title: 'The --resume flag was renamed',
  evidence: '- Renamed --resume to --continue-session', badgeText: 'Sessions will not resume.', surface: 1, status: 'open', createdAt: 2,
}

describe('Sentinel start: the leftovers it closes are logged once, with the count (TK, B1)', () => {
  it('the first start logs the count; a later start logs nothing', () => {
    fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({
      lastSeenCcVersion: '2.1.251', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null,
      findings: [leftover('cc:2.1.177:4', 'tokenomics'), leftover('cc:2.1.195:2', 'logs'), leftover('cc:2.1.187:3', 'mcp'), breaking],
    }))
    const first = initSentinel(dir)
    expect(first.closedAtLoad).toBe(3)
    expect(log.info.filter((l) => l.startsWith('[sentinel] closed'))).toEqual(['[sentinel] closed 3 old findings the Sentinel panel does not list'])
    expect(first.snapshot().findings.filter((f) => f.status === 'open').map((f) => f.id)).toEqual([breaking.id])
    log.info = []
    const second = initSentinel(dir)
    expect(second.closedAtLoad).toBe(0)
    expect(log.info.filter((l) => l.includes('closed'))).toEqual([])
  })

  it('one finding is said in the singular; a file with none logs nothing', () => {
    fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({ lastSeenCcVersion: '2.1.251', findings: [leftover('cc:2.1.177:4', 'tokenomics')] }))
    initSentinel(dir)
    expect(log.info.filter((l) => l.startsWith('[sentinel] closed'))).toEqual(['[sentinel] closed 1 old finding the Sentinel panel does not list'])
    log.info = []
    fs.rmSync(path.join(dir, 'sentinel'), { recursive: true, force: true })
    initSentinel(dir)
    expect(log.info.filter((l) => l.includes('closed'))).toEqual([])
  })
})

describe('Sentinel start: the findings of a change the app handles it closes are logged once, with the entries (SENT39)', () => {
  const ENTRY = 'config-overrides-legacy-keys'
  const second = SENTINEL_PROVIDERS[1]
  const handled = (n: string, status = 'open') => ({
    id: `${second}-update:0.177.4:${n.repeat(12)}`, kind: 'compat', severity: 'high', title: 'CLI configuration overrides restrict the keys',
    evidence: '- Deprecated `-c` and `--config` and restricted them to legacy configuration keys. Use dedicated flags or `config.toml` for other settings. (#65357)',
    badgeText: 'Launches stop applying the Conductor settings.', surface: 1, provider: second, status, createdAt: 3,
  })
  const line = (l: string) => l.startsWith('[sentinel] closed') && l.includes('of a change the app handles')

  it('the first start logs the count and the entries; a later start logs nothing', () => {
    fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({ lastSeenCcVersion: '2.1.251', findings: [handled('a'), handled('b'), handled('c', 'muted'), breaking] }))
    const first = initSentinel(dir)
    expect(first.handledAtLoad).toBe(2)
    expect(log.info.filter(line)).toEqual([`[sentinel] closed 2 findings of a change the app handles (${ENTRY})`])
    expect(first.snapshot().findings.filter((f) => f.status === 'open').map((f) => f.id)).toEqual([breaking.id])
    log.info = []
    const again = initSentinel(dir)
    expect(again.handledAtLoad).toBe(0)
    expect(log.info.filter(line)).toEqual([])
  })

  it('one finding is said in the singular; a file with none logs nothing', () => {
    fs.mkdirSync(path.join(dir, 'sentinel'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'sentinel', 'sentinel-state.json'), JSON.stringify({ lastSeenCcVersion: '2.1.251', findings: [handled('a')] }))
    initSentinel(dir)
    expect(log.info.filter(line)).toEqual([`[sentinel] closed 1 finding of a change the app handles (${ENTRY})`])
    log.info = []
    fs.rmSync(path.join(dir, 'sentinel'), { recursive: true, force: true })
    initSentinel(dir)
    expect(log.info.filter(line)).toEqual([])
  })
})
