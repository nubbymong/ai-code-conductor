// aicc_planning #544 part 2 (lane L16.3; plan section 8, S31 to S36): what a
// Claude Code session's accepted extra CLI arguments show, read against the
// launch's own rule (src/shared/extra-args-marks.ts). Pure.
import { describe, it, expect } from 'vitest'
import {
  BYPASS_IN_CYCLE_WARNING, CHANNEL_TOOLTIP, CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING, LEFT_OUT_LEAD, RESTRICTED_LINE, SETTINGS_CARRIED_WARNING,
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
    ['--setting-sources=user,project,local', 'Reads settings only from: user, project, local.'],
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

// Review fix round (MAJOR): --restricted and --setting-sources do less in the
// app than their names say. Claude Code reads the session's --settings file
// under both, and the app's own one carries the user's settings and the hooks
// of the user, project and local settings files; the tab says what still
// applies, never that the narrowing holds.
describe('S36: --restricted and --setting-sources say what the app still carries', () => {
  it('--restricted: what Claude Code 2.1.332 says the mode does, then what still applies', () => {
    const m = claudeExtraArgsMarks('--restricted')
    expect(m.lines).toEqual([
      RESTRICTED_LINE,
      'Your user settings and the hooks of your user, project and local settings files still apply: the app copies them into the settings file it gives the session, which Claude Code still reads.',
    ])
    expect(RESTRICTED_LINE).toBe('Restricted: no tools that run commands or code and no web fetch unless --tools names them, file tools kept to the working folders, and Bypass refused.')
    // Never the old line, which said only managed settings and the app's own apply.
    expect(m.lines.join(' ')).not.toMatch(/managed settings and the app's own still apply/)
    expect(extraArgsMark(m)).toBeNull()
  })
  const sources: Array<[string, string | null]> = [
    ['user,project', 'The hooks of your local settings file still apply: the app copies them into the settings file it gives the session, which Claude Code still reads.'],
    ['user', 'The hooks of your project and local settings files still apply: the app copies them into the settings file it gives the session, which Claude Code still reads.'],
    ['project', 'Your user settings and the hooks of your user and local settings files still apply: the app copies them into the settings file it gives the session, which Claude Code still reads.'],
    ['local,project', 'Your user settings and the hooks of your user settings file still apply: the app copies them into the settings file it gives the session, which Claude Code still reads.'],
    ['local,user,project', null],
  ]
  for (const [read, carried] of sources) {
    it(`--setting-sources=${read}`, () => {
      const m = claudeExtraArgsMarks(`--setting-sources=${read}`)
      expect(m.lines).toEqual([`Reads settings only from: ${read.split(',').join(', ')}.`, ...(carried ? [carried] : [])])
      expect(m.warnings).toEqual(carried ? [SETTINGS_CARRIED_WARNING] : [])
    })
  }
  it('both together: one line for what still applies', () => {
    const m = claudeExtraArgsMarks('--restricted --setting-sources=user')
    expect(m.lines).toEqual([RESTRICTED_LINE, 'Reads settings only from: user.', 'Your user settings and the hooks of your user, project and local settings files still apply: the app copies them into the settings file it gives the session, which Claude Code still reads.'])
    expect(m.warnings).toEqual([SETTINGS_CARRIED_WARNING])
  })
})

describe('S32: the warning lines, for a channel, Bypass in the Shift+Tab cycle, or settings the app still carries', () => {
  it('a channel', () => expect(claudeExtraArgsMarks('--channels plugin:a@b').warnings).toEqual([CHANNEL_WARNING]))
  it('a development channel', () => {
    expect(claudeExtraArgsMarks('--dangerously-load-development-channels server:a').warnings).toEqual([CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING])
    expect(DEVELOPMENT_CHANNEL_WARNING).toMatch(/the app types nothing into it\.$/)
  })
  it('Bypass in the cycle, with the plan\'s words for plan mode', () => {
    expect(claudeExtraArgsMarks('--allow-dangerously-skip-permissions').warnings).toEqual([BYPASS_IN_CYCLE_WARNING])
    expect(BYPASS_IN_CYCLE_WARNING).toMatch(/can also run most edits and commands in plan mode before a plan is approved/)
  })
  it('--restricted: the settings and hooks the app still carries', () => {
    expect(claudeExtraArgsMarks('--agent=x --restricted --strict-mcp-config').warnings).toEqual([SETTINGS_CARRIED_WARNING])
    expect(SETTINGS_CARRIED_WARNING).toMatch(/Claude Code still reads that file under --restricted and --setting-sources: those settings and hooks still apply in this session\.$/)
  })
  it('nothing for an option that widens nothing and narrows nothing', () => {
    expect(claudeExtraArgsMarks('--agent=x --strict-mcp-config --plugin-dir=/p').warnings).toEqual([])
  })
})

describe('S34: saved arguments the rule refuses are shown as left out, with the rule\'s own reason, and nothing else', () => {
  const cases: Array<[string, string | undefined]> = [
    ['--model=x', undefined],
    ['--channels plugin:a@b --resume', undefined],
    ['notes.md --verbose', undefined],
    ['--restricted', 'bypassPermissions'],
    ['--add-dir a;b', undefined],
  ]
  for (const [v, mode] of cases) {
    it(`${JSON.stringify(v)}${mode ? ` with ${mode}` : ''}`, () => {
      const m = claudeExtraArgsMarks(v, { permissionMode: mode })
      expect(m.leftOut).toBe(`${LEFT_OUT_LEAD} ${claudeExtraArgsProblem(v, { permissionMode: mode })}`)
      expect(m.channels).toEqual([])
      expect(m.lines).toEqual([])
      expect(m.warnings).toEqual([])
      expect(extraArgsMark(m)).toEqual({ kind: 'left-out', label: m.leftOut })
      expect(extraArgsTitleLines(m)).toEqual([m.leftOut])
    })
  }
  it('the lead says what happened', () => expect(LEFT_OUT_LEAD).toBe('The saved extra CLI arguments were left out at start:'))
  it('--restricted with another mode is taken and shown', () => {
    expect(claudeExtraArgsMarks('--restricted', { permissionMode: 'plan' }).leftOut).toBeNull()
  })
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
  it('its permission mode too', () => {
    expect(claudeTabArgMarks({ extraArgs: '--restricted', permissionMode: 'bypassPermissions', sessionType: 'local' }, 'linux')!.leftOut).toMatch(/refuses Permission mode Bypass/)
  })
})
