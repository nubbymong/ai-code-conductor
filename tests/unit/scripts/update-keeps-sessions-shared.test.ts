/**
 * The specs that start a real CLI take one set of its readings (#871, the review
 * of the update test): the first screens of Claude Code, the Codex stand-in's
 * config, the run of a Codex outside the app, Codex at rest, and the order of
 * two versions.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { CLAUDE_FIRST_SCREENS } from '../../e2e/helpers/claude-ready'
import { codexAtRest, codexStandInConfig } from '../../e2e/helpers/codex-first-screens'

const ROOT = resolve(__dirname, '../../..')
const read = (file: string): string => readFileSync(resolve(ROOT, file), 'utf8').replace(/\r\n/g, '\n')

describe('one set of readings of the real CLIs', () => {
  for (const spec of ['snap-windows.spec.ts', 'paste-unix.spec.ts', 'update-keeps-sessions.spec.ts']) {
    it(`${spec} holds no table, config, run or rest reading of its own`, () => {
      const src = read(`tests/e2e/${spec}`)
      expect(src).not.toMatch(/const CLAUDE_FIRST(_SCREENS)?\b/)
      expect(src).not.toContain('[model_providers.')
      expect(src).not.toContain("'/d', '/s', '/c'")
      expect(src).not.toMatch(/function codexAtRest\b/)
      for (const shared of ['CLAUDE_FIRST_SCREENS', 'codexStandInConfig(', 'runCodexOnce(', 'codexAtRest(']) expect(src, shared).toContain(shared)
    })
  }

  it('reads Codex at rest by its footer, the composer right above it and no turn running', () => {
    const footer = '  GPT-5.5 default · D:\\work\\project'
    const rest = `• done\n\n› Ask Codex to do anything\n${footer}\n  ? for shortcuts`
    expect(codexAtRest(rest)).toBe(true)
    expect(codexAtRest(`• Working (3s • esc to interrupt)\n\n› Ask Codex to do anything\n${footer}`)).toBe(false)
    expect(codexAtRest('› Ask Codex to do anything\n  ? for shortcuts'), 'no footer').toBe(false)
    expect(codexAtRest(`› Ask Codex to do anything\n  Loading\n${footer}`), 'the composer is not right above the footer').toBe(false)
    expect(codexAtRest('')).toBe(false)
  })

  it('writes one stand-in config: the provider on loopback, no retries, the projects trusted, the tables asked for after them', () => {
    expect(codexStandInConfig({ comment: '# c', model: 'gpt-5.5', provider: 'uks', name: 'n', port: 7, noUpdateCheck: true, windowsSandbox: 'unelevated', projects: ['D:\\a', 'D:\\b'], tables: ['[analytics]', 'enabled = false', ''] })).toBe([
      '# c', 'model = "gpt-5.5"', 'model_provider = "uks"', 'check_for_update_on_startup = false', '',
      '[model_providers.uks]', 'name = "n"', 'base_url = "http://127.0.0.1:7/v1"', 'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
      '[windows]', 'sandbox = "unelevated"', '',
      "[projects.'D:\\a']", 'trust_level = "trusted"', '', "[projects.'D:\\b']", 'trust_level = "trusted"', '',
      '[analytics]', 'enabled = false', '',
    ].join('\n'))
    expect(codexStandInConfig({ comment: '# c', provider: 'p', name: 'n', port: 7, projects: ['/w'] })).toBe([
      '# c', 'model_provider = "p"', '',
      '[model_providers.p]', 'name = "n"', 'base_url = "http://127.0.0.1:7/v1"', 'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
      "[projects.'/w']", 'trust_level = "trusted"', '',
    ].join('\n'))
  })

  it('has one table of Claude Code\'s first screens, the folder trust first', () => {
    const answer = (screen: string) => CLAUDE_FIRST_SCREENS.find((s) => s.re.test(screen))?.keys
    expect(CLAUDE_FIRST_SCREENS).toHaveLength(6)
    expect(answer('  1. No, exit\n  2. Yes, I trust this folder')).toEqual(['\u001b[B', '\r'])
    expect(answer('Do you want to use this API key?')).toEqual(['\u001b[A', '\r'])
    expect(answer('Press Enter to continue')).toEqual(['\r'])
    expect(answer('Enter to select')).toEqual(['\r'])
    expect(answer('› hello')).toBeUndefined()
  })

  it('orders two versions by the release scripts\' own reading of a tag, not one more copy of it', () => {
    const script = read('scripts/ci/update-target.cjs')
    expect(script).toContain("require('../release-discord-notify.mjs')")
    expect(script).not.toMatch(/const TAG =/)
    expect(read('tests/e2e/update-keeps-sessions.spec.ts'), 'the test runner does not load the script: a plain node is asked').not.toMatch(/require\([^)]*update-target/)
  })
})
