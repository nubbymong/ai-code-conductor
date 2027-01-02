// LEFT44 (c): each of the app's three skills follows its own switch, for Claude Code and Codex, on this computer and on another machine:
// agent-canvas and canvas-plan go along while Agent tools is on (the Agent Canvas has no switch of its own), conductor-vision while
// Vision is on too. A session that runs keeps what it started with. Temporary folders only: no folder's access list is changed, and
// nothing reads this computer's own Claude Code or Codex folders.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({ res: '', data: '', settings: {} as Record<string, unknown> }))

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => h.res, getDataDirectory: () => h.data }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfigChecked: () => ({ outcome: 'ok', value: h.settings }),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  hardenCredentialDir: () => true,
  hardenCredentialDirOffThread: async () => true,
  hardenCredentialDirProven: () => true,
  hardenCredentialDirProvenOffThread: async () => true,
}))

const { ensureCanvasPlugin, canvasPluginMaterialized, _resetCanvasPluginForTest } = await import('../../../src/main/canvas/canvas-plugin')
const { prepareCodexCanvasLaunch } = await import('../../../src/main/canvas/codex-canvas-launch')
const { _resetCodexGuidanceForTest } = await import('../../../src/main/canvas/codex-guidance')
const { conductorToolsMasterOn, skillsSwitchedOff } = await import('../../../src/main/conductor-tools-switch')
const { claudeRemoteLaunch } = await import('../../../src/main/providers/claude/remote-launch')
const { codexRemoteLaunch } = await import('../../../src/main/providers/codex/remote-launch')
const { remoteHelperCommands } = await import('../../../src/main/remote-helper/session')

import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { RemoteLaunchOptions } from '../../../src/main/providers/types'

const ALL = ['agent-canvas', 'canvas-plan', 'conductor-vision']
const CANVAS = ['agent-canvas', 'canvas-plan']
const FLAT: Record<string, string> = { 'sk-canvas.md': 'agent-canvas', 'sk-plan.md': 'canvas-plan', 'sk-vision.md': 'conductor-vision' }
const SHA = 'a'.repeat(64)
const MACHINE = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  codex: { path: '/home/dev/.local/bin/codex', version: '0.180.0' },
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
} as RemoteMachineRecord
const SID = `rm${'1'.repeat(30)}`
let tmp = ''

beforeEach(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-skills-')))
  h.res = path.join(tmp, 'res')
  h.data = path.join(tmp, 'data')
  fs.mkdirSync(h.data, { recursive: true })
  _resetCanvasPluginForTest()
  _resetCodexGuidanceForTest()
})
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

const switches = (canvas: boolean, vision: boolean): void => {
  h.settings = { conductorToolsEnabled: canvas, conductorTools: { vision } }
}
const skillsUnder = (root: string): string[] => {
  const dir = path.join(root, 'skills')
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => fs.existsSync(path.join(dir, n, 'SKILL.md'))).sort() : []
}
/** What core hands a launch on another machine: the tools served (the app's server listening) and the skills the switches keep back. */
const onMachine = (): Partial<RemoteLaunchOptions> => ({ tools: conductorToolsMasterOn(), skillsOff: skillsSwitchedOff() })
function launchOn(via: typeof claudeRemoteLaunch, over: Partial<RemoteLaunchOptions>) {
  const o: RemoteLaunchOptions = { reconnect: false, cwd: '/home/dev/work', settings: null, tools: true, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' }, ...over }
  return via.launch(o, MACHINE, remoteHelperCommands(MACHINE, SID), [])
}

/** What a start gets, by assistant and place. */
const startsWith: Record<string, () => string[]> = {
  // Claude Code here: --plugin-dir is passed only while Agent tools is on (providers/claude/local-launch.ts).
  'Claude Code here': () => (conductorToolsMasterOn() ? skillsUnder(ensureCanvasPlugin()!) : []),
  'Codex here': () => {
    const home = fs.mkdtempSync(path.join(tmp, 'codex-home-'))
    prepareCodexCanvasLaunch({ sessionId: 's1', configuredCwd: tmp, home, managedSkillsDirFor: () => null, toolsOn: conductorToolsMasterOn(), ownership: 'external-default' })
    return skillsUnder(home)
  },
  'Claude Code on another machine': () => launchOn(claudeRemoteLaunch, onMachine()).files.flatMap((f) => FLAT[f.name] ?? []).sort(),
  'Codex on another machine': () => {
    const launch = launchOn(codexRemoteLaunch as typeof claudeRemoteLaunch, onMachine())
    const names = launch.homeSkills?.names ?? []
    expect(launch.files.map((f) => f.name), 'each placed skill goes with the session files').toEqual(expect.arrayContaining([...names]))
    return names.map((n) => FLAT[n]).sort()
  },
}

describe('the skills a start takes, by the two switches', () => {
  const rows: Array<[canvas: boolean, vision: boolean, expected: string[]]> = [[true, true, ALL], [true, false, CANVAS], [false, true, []], [false, false, []]]
  for (const [canvas, vision, expected] of rows) {
    for (const where of Object.keys(startsWith)) {
      it(`Canvas ${canvas ? 'on' : 'off'}, Vision ${vision ? 'on' : 'off'}: ${where} takes ${expected.length ? expected.join(', ') : 'none'}`, () => {
        switches(canvas, vision)
        expect(startsWith[where]()).toEqual(expected)
      })
    }
  }
})

describe('a session that runs keeps what it started with', () => {
  it('Claude Code here: a switch never changes the folder a session was started with', () => {
    switches(true, true)
    const before = ensureCanvasPlugin()!
    const files = skillsUnder(before)
    const vision = path.join(before, 'skills', 'conductor-vision', 'SKILL.md')
    const inode = fs.lstatSync(vision, { bigint: true }).ino
    switches(true, false)
    const after = ensureCanvasPlugin()!
    expect(after).not.toBe(before)
    expect(skillsUnder(after)).toEqual(CANVAS)
    expect(skillsUnder(before)).toEqual(files)
    switches(true, true)
    expect(ensureCanvasPlugin()).toBe(before)
    expect(fs.lstatSync(vision, { bigint: true }).ino, 'not wiped and made again').toBe(inode)
  })

  it('the made-ready answer is for the folder the switches now ask for', () => {
    switches(true, true)
    ensureCanvasPlugin()
    expect(canvasPluginMaterialized()).toBe(true)
    switches(true, false)
    expect(canvasPluginMaterialized()).toBe(false)
  })

  it('Codex here: Vision off takes the app\'s own copy away at the next start, and leaves a skill of the user\'s', () => {
    const home = fs.mkdtempSync(path.join(tmp, 'codex-home-'))
    const start = () => prepareCodexCanvasLaunch({ sessionId: 's1', configuredCwd: tmp, home, managedSkillsDirFor: () => null, toolsOn: true, ownership: 'external-default' })
    switches(true, true)
    start()
    expect(skillsUnder(home)).toEqual(ALL)
    switches(true, false)
    expect(start().guidance).toEqual({ guidance: 'full' })
    expect(skillsUnder(home)).toEqual(CANVAS)
    fs.mkdirSync(path.join(home, 'skills', 'conductor-vision'))
    fs.writeFileSync(path.join(home, 'skills', 'conductor-vision', 'SKILL.md'), 'mine')
    start()
    expect(fs.readFileSync(path.join(home, 'skills', 'conductor-vision', 'SKILL.md'), 'utf8')).toBe('mine')
  })

  it('Codex on another machine: the server not listening leaves the machine\'s skills as they are', () => {
    switches(true, true)
    expect(launchOn(codexRemoteLaunch as typeof claudeRemoteLaunch, { tools: false }).homeSkills).toBeUndefined()
  })

  it('Codex on another machine: nothing is placed for a sign-in tab', () => {
    switches(true, true)
    const launch = launchOn(codexRemoteLaunch as typeof claudeRemoteLaunch, { configDir: '/home/dev/.aicc/accounts/p1', signIn: { email: 'a@example.com', method: 'chatgpt' } as never })
    expect(launch.homeSkills).toBeUndefined()
    expect(launch.files).toEqual([])
  })
})
