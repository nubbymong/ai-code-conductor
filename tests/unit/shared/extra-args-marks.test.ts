// aicc_planning #544 part 2 (lane L16.3; plan section 8, S31 to S36): what a
// Claude Code session's accepted extra CLI arguments show, read against the
// launch's own rule (src/shared/extra-args-marks.ts). Pure.
import { describe, it, expect } from 'vitest'
import {
  BYPASS_IN_CYCLE_WARNING, CHANNEL_TOOLTIP, CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING, LEFT_OUT_LEAD,
  claudeExtraArgsMarks, extraArgsMark, extraArgsTitleLines,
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
    ['--restricted', 'Restricted: managed settings and the app\'s own still apply, and Bypass is refused.'],
    ['--setting-sources=user,project', 'Reads settings only from: user, project.'],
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

describe('S32: the warning lines, for a channel or Bypass in the Shift+Tab cycle', () => {
  it('a channel', () => expect(claudeExtraArgsMarks('--channels plugin:a@b').warnings).toEqual([CHANNEL_WARNING]))
  it('a development channel', () => {
    expect(claudeExtraArgsMarks('--dangerously-load-development-channels server:a').warnings).toEqual([CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING])
    expect(DEVELOPMENT_CHANNEL_WARNING).toMatch(/the app types nothing into it\.$/)
  })
  it('Bypass in the cycle', () => expect(claudeExtraArgsMarks('--allow-dangerously-skip-permissions').warnings).toEqual([BYPASS_IN_CYCLE_WARNING]))
  it('nothing for an option that widens neither', () => {
    expect(claudeExtraArgsMarks('--agent=x --restricted --strict-mcp-config').warnings).toEqual([])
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
      const m = claudeExtraArgsMarks(v, mode)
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
    expect(claudeExtraArgsMarks('--restricted', 'plan').leftOut).toBeNull()
  })
})
