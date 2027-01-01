// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the Ask
// Conductor mod's folder reaches Claude Code through the Ask session's own
// environment (CLAUDE_CODE_PLUGIN_DIRS), and through no other session's.
// pty:spawn marks the launch (ask-conductor/ask-sessions.ts); the spawn
// reads the mark.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { buildClaudeLocalSpawn, claudeTerminalTabEnv, PLUGIN_DIRS_ENV, withAskModPluginDir } from '../../../../src/main/providers/claude/spawn'
import { flatTerminalTab } from '../../../helpers/flat-launch'
import { _resetAskLaunchesForTest, forgetAskLaunch, markAskLaunch } from '../../../../src/main/ask-conductor/ask-sessions'

const MOD = '/resources/ask-mod'
const BASE = { cwd: '/work', cols: 80, rows: 24 }

beforeEach(() => {
  _resetAskLaunchesForTest()
  delete process.env[PLUGIN_DIRS_ENV]
})
afterEach(() => {
  _resetAskLaunchesForTest()
  delete process.env[PLUGIN_DIRS_ENV]
})

describe('the mod is handed to the Ask Conductor session alone', () => {
  it('an Ask launch with a mod gets the folder; every other session gets none', () => {
    markAskLaunch('ask-1', MOD)
    expect(buildClaudeLocalSpawn({ ...BASE, sessionId: 'ask-1' }).env[PLUGIN_DIRS_ENV]).toBe(MOD)
    expect(buildClaudeLocalSpawn({ ...BASE, sessionId: 'work-1' }).env[PLUGIN_DIRS_ENV]).toBeUndefined()
  })

  it('an Ask launch with no mod (an older Claude Code) gets none', () => {
    markAskLaunch('ask-old', null)
    expect(buildClaudeLocalSpawn({ ...BASE, sessionId: 'ask-old' }).env[PLUGIN_DIRS_ENV]).toBeUndefined()
  })

  it('a forgotten mark gives none: the same id launched again as another session', () => {
    markAskLaunch('ask-2', MOD)
    forgetAskLaunch('ask-2')
    expect(buildClaudeLocalSpawn({ ...BASE, sessionId: 'ask-2' }).env[PLUGIN_DIRS_ENV]).toBeUndefined()
  })

  it('a terminal tab of the same id gets none (its shell is not Claude Code)', () => {
    markAskLaunch('ask-3', MOD)
    expect(flatTerminalTab({ terminalTabEnv: claudeTerminalTabEnv }, { ...BASE, sessionId: 'ask-3', shellOnly: true }).env[PLUGIN_DIRS_ENV]).toBeUndefined()
  })

  it('the user\'s own list is kept, the mod\'s folder after it, in one spelling', () => {
    markAskLaunch('ask-4', MOD)
    const win = withAskModPluginDir({ claude_code_plugin_dirs: 'C:/mine', OTHER: 'x' }, 'ask-4', 'win32')
    expect(win).toEqual({ [PLUGIN_DIRS_ENV]: `C:/mine;${MOD}`, OTHER: 'x' })
    const posix = withAskModPluginDir({ [PLUGIN_DIRS_ENV]: '/mine' }, 'ask-4', 'linux')
    expect(posix).toEqual({ [PLUGIN_DIRS_ENV]: `/mine:${MOD}` })
    // Another session's own list is left exactly as it was.
    const other = { [PLUGIN_DIRS_ENV]: '/mine' }
    expect(withAskModPluginDir(other, 'work-2', 'linux')).toBe(other)
  })

  it('the environment the launch inherits is never changed', () => {
    markAskLaunch('ask-5', MOD)
    process.env[PLUGIN_DIRS_ENV] = '/inherited'
    const { env } = buildClaudeLocalSpawn({ ...BASE, sessionId: 'ask-5' })
    expect(env[PLUGIN_DIRS_ENV]?.endsWith(MOD)).toBe(true)
    expect(process.env[PLUGIN_DIRS_ENV]).toBe('/inherited')
  })
})
