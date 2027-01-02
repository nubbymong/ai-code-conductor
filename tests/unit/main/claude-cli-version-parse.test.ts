// The version is read only from Claude Code's own line of `claude --version`
// ("2.1.278 (Claude Code)"): it decides the form of a session's hook entries,
// so a version another program printed is not taken for it. Text only, no
// process. The probe around it: claude-cli-version.test.ts.
import { describe, it, expect } from 'vitest'
import { parseClaudeCliVersion, versionProbeCommand } from '../../../src/main/claude-cli-version'
import { claudeStartsHookWithArgs } from '../../../src/main/hooks/helper-hook-commands'

describe('parseClaudeCliVersion', () => {
  it('reads the CLI\'s own line, whatever its line end', () => {
    for (const end of ['', '\n', '\r\n']) expect(parseClaudeCliVersion(`2.1.278 (Claude Code)${end}`)).toBe('2.1.278')
    expect(parseClaudeCliVersion('2.1.300-beta.1 (Claude Code)\n')).toBe('2.1.300-beta.1')
  })

  it('reads it among lines another program printed', () => {
    for (const raw of ['Now using node v22.12.0\n2.1.100 (Claude Code)\n', 'WARNING: update 3.4.5 available\r\n2.1.100 (Claude Code)\r\n', '2.1.100 (Claude Code)\n3.4.5 available\n']) {
      expect(parseClaudeCliVersion(raw), raw).toBe('2.1.100')
      expect(claudeStartsHookWithArgs(parseClaudeCliVersion(raw)), raw).toBe(false)
    }
  })

  it('is not known with no such line, or with two that differ: the shell form', () => {
    for (const raw of ['', 'command not found', 'claude', '2.1.278', 'claude 2.1.300', 'v2.1.300 (Claude Code)', '3.4.5 available\n', 'a 2.1.300 (Claude Code)', '2.1.300 (Claude Code) b', '2.1.300\n(Claude Code)', '2.1.100 (Claude Code)\n2.1.300 (Claude Code)\n']) {
      expect(parseClaudeCliVersion(raw), raw).toBeNull()
      expect(claudeStartsHookWithArgs(parseClaudeCliVersion(raw)), raw).toBe(false)
    }
  })
})

// The version run is a run: off Windows its path is a shell's answer, so only a full path is started.
describe('the version run starts only a full path off Windows', () => {
  it('a bare name, a relative path, an alias line or a control character is refused on macOS and Linux', () => {
    for (const platform of ['darwin', 'linux'] as const) {
      for (const said of ['claude', './claude', "alias claude='/ccc-none/claude'", '/ccc-none/cl\u001baude']) {
        expect(versionProbeCommand(said, platform, {}), `${platform} ${JSON.stringify(said)}`).toHaveProperty('refused')
      }
      expect(versionProbeCommand('/ccc-none/bin/claude', platform, {})).toMatchObject({ file: '/ccc-none/bin/claude' })
    }
  })
})
