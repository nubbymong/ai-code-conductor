// aicc_planning #544 part 2 (lane L16.3; plan section 8, S31 to S36): what a
// Claude Code session's accepted extra CLI arguments show, read against the
// launch's own rule (src/shared/extra-args-marks.ts). Pure.
import { describe, it, expect } from 'vitest'
import {
  BYPASS_IN_CYCLE_WARNING, CHANNEL_TOOLTIP, CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING, LEFT_OUT_LEAD,
  claudeExtraArgsMarks, claudeLaunchHostOf, claudeTabArgMarks, extraArgsMark, extraArgsTitleLines,
} from '../../../src/shared/extra-args-marks'
import { claudeExtraArgsProblem } from '../../../src/shared/extra-args'

describe('none, blank or not text: nothing shown', () => {
  for (const v of [undefined, null, '', '   ', 7]) {
    it(JSON.stringify(v), () => {
      const m = claudeExtraArgsMarks(v)
      expect(m).toEqual({ channels: [], lines: [], warnings: [], leftOut: null })
      expect(extraArgsMark(m)).toBeNull()
      expect(extraArgsTitleLines(m)).toEqual([])
    })
  }
})

describe('S31: a channel is shown on the tab, with what it can do', () => {
  it('the owner\'s form, a development channel', () => {
    const m = claudeExtraArgsMarks('--dangerously-load-development-channels server:agent-orchestration')
    expect(m.channels).toEqual([{ channel: 'server:agent-orchestration', development: true }])
    expect(m.lines).toEqual(['Channels: server:agent-orchestration (development)', CHANNEL_TOOLTIP])
    expect(extraArgsMark(m)).toEqual({ kind: 'channel', label: `Channels: server:agent-orchestration (development) ${CHANNEL_TOOLTIP}` })
    expect(CHANNEL_TOOLTIP).toBe('Messages can arrive in this session that nobody typed. A channel that relays permission prompts can answer them.')
  })
  it('several, by either option and either form, in order', () => {
    const m = claudeExtraArgsMarks('--verbose --channels plugin:telegram@claude-plugins-official plugin:discord@claude-plugins-official --dangerously-load-development-channels=server:mine -d')
    expect(m.channels).toEqual([
      { channel: 'plugin:telegram@claude-plugins-official', development: false },
      { channel: 'plugin:discord@claude-plugins-official', development: false },
      { channel: 'server:mine', development: true },
    ])
    expect(m.lines[0]).toBe('Channels: plugin:telegram@claude-plugins-official, plugin:discord@claude-plugins-official, server:mine (development)')
  })
  it('an option without a channel is shown as none', () => {
    expect(claudeExtraArgsMarks('--verbose --add-dir=docs').channels).toEqual([])
    expect(extraArgsMark(claudeExtraArgsMarks('--verbose'))).toBeNull()
  })
})

describe('S36: the other accepted options each add a tooltip line', () => {
  const cases: Array<[string, string]> = [
    ['--agent=reviewer', 'Runs as the agent reviewer, whose definition can set its own tools, model and permission mode.'],
    ['--strict-mcp-config', 'Strict MCP: only the app\'s MCP servers and any extra MCP config file load; the project\'s and your own do not.'],
    ['--plugin-dir=/home/me/p', 'Plugin folder: /home/me/p'],
    ['--plugin-dir-no-mcp=C:\\plugins\\p', 'Plugin folder, without its MCP servers: C:\\plugins\\p'],
    ['--mcp-config=/home/me/mcp.json', 'Extra MCP config file: /home/me/mcp.json'],
    ['--allow-dangerously-skip-permissions', 'Bypass is in the Shift+Tab cycle.'],
  ]
  for (const [v, line] of cases) {
    it(v, () => {
      const m = claudeExtraArgsMarks(v)
      expect(m.lines).toEqual([line])
      expect(extraArgsTitleLines(m)).toEqual([line])
      // Not a channel: the tab wears no mark, the tooltip says it.
      expect(extraArgsMark(m)).toBeNull()
    })
  }
  it('a user\'s own option adds nothing', () => {
    expect(claudeExtraArgsMarks('--verbose --teammate-mode=in-process --add-dir=docs').lines).toEqual([])
  })
})

// Review fix round 2: --restricted and --setting-sources are refused again
// (the app's settings file would still carry what they name), so a saved one
// is shown as left out, with its row's reason, never as a narrowing.
describe('S34: --restricted and --setting-sources are shown as left out, with their own reason', () => {
  for (const v of ['--restricted', '--setting-sources=project', '--agent=x --restricted --strict-mcp-config']) {
    it(v, () => {
      const m = claudeExtraArgsMarks(v)
      expect(m.leftOut).toBe(`${LEFT_OUT_LEAD} ${claudeExtraArgsProblem(v)}`)
      expect(m.leftOut).toMatch(/carries your user settings and the hooks of all three/)
      expect(m.lines).toEqual([])
      expect(m.warnings).toEqual([])
      expect(extraArgsMark(m)).toEqual({ kind: 'left-out', label: m.leftOut })
    })
  }
})

describe('S32: the warning lines, for a channel or Bypass in the Shift+Tab cycle', () => {
  it('a channel', () => expect(claudeExtraArgsMarks('--channels plugin:a@b').warnings).toEqual([CHANNEL_WARNING]))
  it('a development channel', () => {
    expect(claudeExtraArgsMarks('--dangerously-load-development-channels server:a').warnings).toEqual([CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING])
    expect(DEVELOPMENT_CHANNEL_WARNING).toMatch(/the app types nothing into it\.$/)
  })
  it('Bypass in the cycle, with the plan\'s words for plan mode', () => {
    expect(claudeExtraArgsMarks('--allow-dangerously-skip-permissions').warnings).toEqual([BYPASS_IN_CYCLE_WARNING])
    expect(BYPASS_IN_CYCLE_WARNING).toMatch(/can also run most edits and commands in plan mode before a plan is approved/)
  })
  it('nothing for an option that widens nothing and narrows nothing', () => {
    expect(claudeExtraArgsMarks('--agent=x --strict-mcp-config --plugin-dir=/p').warnings).toEqual([])
  })
})

describe('S34: saved arguments the rule refuses are shown as left out, with the rule\'s own reason, and nothing else', () => {
  const cases: string[] = ['--model=x', '--channels plugin:a@b --resume', 'notes.md --verbose', '--restricted', '--add-dir a;b']
  for (const v of cases) {
    it(JSON.stringify(v), () => {
      const m = claudeExtraArgsMarks(v)
      expect(m.leftOut).toBe(`${LEFT_OUT_LEAD} ${claudeExtraArgsProblem(v)}`)
      expect(m.channels).toEqual([])
      expect(m.lines).toEqual([])
      expect(m.warnings).toEqual([])
      expect(extraArgsMark(m)).toEqual({ kind: 'left-out', label: m.leftOut })
      expect(extraArgsTitleLines(m)).toEqual([m.leftOut])
    })
  }
  it('the lead says what happened', () => expect(LEFT_OUT_LEAD).toBe('The saved extra CLI arguments were left out at start:'))
  it('a drive path for a Mac or Linux machine is left out, with its reason; taken for Windows', () => {
    const v = '--mcp-config=C:\\m.json'
    expect(claudeExtraArgsMarks(v, { host: 'posix' }).leftOut).toMatch(/^The saved extra CLI arguments were left out at start: "C:\\m\.json" after --mcp-config= is a Windows drive path/)
    expect(claudeExtraArgsMarks(v, { host: 'windows' }).leftOut).toBeNull()
  })
})

// Review fix round (MINOR): the kind of machine a launch reads its words on,
// as the door decides it (resolveRemoteOs: the config's own Windows, or an
// added Windows machine at the same user@host:port).
describe('claudeLaunchHostOf: the machine the words are read on', () => {
  const target = { username: 'u', host: 'h', port: 22 }
  it('this computer: its own platform', () => {
    expect(claudeLaunchHostOf(null, 'win32', null)).toBe('windows')
    expect(claudeLaunchHostOf(undefined, 'linux', [])).toBe('posix')
    expect(claudeLaunchHostOf(null, 'darwin', null)).toBe('posix')
    expect(claudeLaunchHostOf(null, undefined, null)).toBeUndefined()
  })
  it('an SSH session whose config says Windows: Windows, read or not', () => {
    expect(claudeLaunchHostOf({ ...target, remoteOs: 'windows' }, 'linux', null)).toBe('windows')
    expect(claudeLaunchHostOf({ ...target, remoteOs: 'windows' }, 'win32', [])).toBe('windows')
  })
  it('an SSH session added as a Windows machine: Windows', () => {
    expect(claudeLaunchHostOf(target, 'win32', [{ target: 'u@h:22', windows: true }])).toBe('windows')
    expect(claudeLaunchHostOf({ ...target, remoteOs: 'auto' }, 'win32', [{ target: 'u@h:22', windows: true }])).toBe('windows')
  })
  it('any other SSH session: a Mac or Linux machine once the machines are read, never this computer\'s', () => {
    expect(claudeLaunchHostOf(target, 'win32', [])).toBe('posix')
    expect(claudeLaunchHostOf({ ...target, remoteOs: 'unix' }, 'win32', [{ target: 'u@h:22', windows: false }])).toBe('posix')
    expect(claudeLaunchHostOf(target, 'win32', null)).toBeUndefined()
  })
})

describe('claudeTabArgMarks: a tab\'s marks from its own record', () => {
  const v = '--mcp-config=C:\\m.json'
  it('none without saved arguments', () => {
    expect(claudeTabArgMarks({}, 'win32')).toBeNull()
    expect(claudeTabArgMarks({ extraArgs: '' }, 'win32')).toBeNull()
  })
  it('a local tab reads its words on this computer', () => {
    expect(claudeTabArgMarks({ extraArgs: v, sessionType: 'local' }, 'win32')!.leftOut).toBeNull()
    expect(claudeTabArgMarks({ extraArgs: v }, 'darwin')!.leftOut).toMatch(/is a Windows drive path/)
  })
  it('an SSH tab: Windows when its config says so; otherwise not known, so the drive path is not called left out', () => {
    expect(claudeTabArgMarks({ extraArgs: v, sessionType: 'ssh', sshConfig: { username: 'u', host: 'h', remoteOs: 'windows' } }, 'darwin')!.leftOut).toBeNull()
    expect(claudeTabArgMarks({ extraArgs: v, sessionType: 'ssh', sshConfig: { username: 'u', host: 'h' } }, 'win32')!.leftOut).toBeNull()
    expect(claudeTabArgMarks({ extraArgs: v, sessionType: 'ssh' }, 'win32')!.leftOut).toBeNull()
  })
  it('a refused option, on any machine', () => {
    expect(claudeTabArgMarks({ extraArgs: '--restricted', sessionType: 'local' }, 'linux')!.leftOut).toMatch(/^The saved extra CLI arguments were left out at start: "--restricted" locks the session down/)
  })
})
