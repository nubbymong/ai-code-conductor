// P3.9 round 3 (L5): every feature Sentinel's analysis run disables is one
// both supported CLIs know (their `codex features list`, captured as
// fixtures), since an unknown name fails the run; the two it leaves out are
// listed as removed (off) in both. 2.1.3-beta.8: the review, analysis and
// Insights runs turn off more agent features (multi_agent_v2, sleep_tool, and
// agents.enabled=false in the config), and the review names no model.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { codexCommandLine, codexReviewArgs } from '../../../../src/main/providers/codex'
import registryJson from '../../../../resources/model-registry.json'

const features = (version: string) => {
  const text = readFileSync(join(__dirname, `../../../fixtures/codex/cli/${version}/help/features-list.txt`), 'utf8')
  const out = new Map<string, { stage: string; on: boolean }>()
  for (const line of text.split(/\r?\n/)) {
    const m = /^([a-z0-9_]+)\s+(.+?)\s+(true|false)\s*$/.exec(line)
    if (m) out.set(m[1], { stage: m[2], on: m[3] === 'true' })
  }
  return out
}

const VERSIONS = ['0.153.4', '0.155.1']
const argvOf = (op: 'review' | 'analysis' | 'insights'): readonly string[] => {
  const cmd = codexCommandLine('/usr/bin/codex', op, 'linux', {})
  return 'refused' in cmd ? [] : cmd.args
}
const disabledIn = (a: readonly string[]) => a.flatMap((x, i) => (a[i - 1] === '--disable' ? [x] : []))
const overridesIn = (a: readonly string[]) => a.flatMap((x, i) => (a[i - 1] === '-c' ? [x] : []))

describe("the analysis run's disabled features (P3.9 round 3)", () => {
  const disabled = disabledIn(argvOf('analysis'))

  for (const version of VERSIONS) {
    it(`every name is one Codex ${version} lists; code_mode_host (on by default) is among them`, () => {
      const list = features(version)
      expect(list.size).toBeGreaterThan(20)
      for (const name of disabled) expect(list.has(name), name).toBe(true)
      expect(disabled).toEqual(expect.arrayContaining(['code_mode', 'code_mode_host']))
      expect(list.get('code_mode_host')).toEqual({ stage: 'stable', on: true })
      // Left out: removed, and off, in this version.
      for (const name of ['js_repl', 'apply_patch_freeform']) {
        expect(disabled).not.toContain(name)
        expect(list.get(name)).toEqual({ stage: 'removed', on: false })
      }
    })
  }
})

// The reviewer runs no tool either: its change is in its request. An unknown
// feature name fails the run, so every name it turns off is one both
// supported CLIs list, and the set is the analysis run's own.
describe("the review run's disabled features", () => {
  const args = argvOf('review')
  const disabled = disabledIn(args)
  const analysisArgs = argvOf('analysis')
  const analysisDisabled = disabledIn(analysisArgs)

  for (const version of VERSIONS) {
    it(`every name is one Codex ${version} lists, and the set is the analysis run's`, () => {
      const list = features(version)
      expect(disabled.length).toBeGreaterThan(10)
      for (const name of disabled) expect(list.has(name), name).toBe(true)
      expect([...disabled].sort()).toEqual([...analysisDisabled].sort())
      // Each tool a reviewer could run a command with is on by default (stable), so it must be named.
      for (const name of ['shell_tool', 'unified_exec', 'code_mode_host']) {
        expect(disabled).toContain(name)
        expect(list.get(name)?.on, name).toBe(true)
      }
    })
  }

  it("its config overrides are exactly web search off, medium reasoning effort and agents off; web search and agents as the analysis run passes them", () => {
    expect([...overridesIn(args)].sort()).toEqual(['agents.enabled=false', 'model_reasoning_effort=medium', 'web_search=disabled'])
    for (const o of ['web_search=disabled', 'agents.enabled=false']) expect(overridesIn(analysisArgs)).toContain(o)
  })
})

// 2.1.3-beta.8: a review runs on the reviewer account's default Codex model.
// That is still the constant, and still the
// review with no model chosen; a model is added (codexReviewArgs, below) only
// when the caller chose one.
describe('the review run names no model (2.1.3-beta.8)', () => {
  it('its argv has no -m or --model, and no override picks a model', () => {
    const args = argvOf('review')
    expect(args.length).toBeGreaterThan(10)
    expect(args).not.toContain('-m')
    expect(args).not.toContain('--model')
    expect(args.some((a) => /^--model=/.test(a))).toBe(false)
    expect(overridesIn(args).filter((o) => /^model=/.test(o))).toEqual([])
    expect(args.join(' ')).not.toMatch(/gpt/i)
  })
})

// ADR-031: a review with a model and an effort
// chosen adds `-m <id>` and sets the level; its config overrides are still
// exactly the constant's three (the spelling Codex would otherwise ignore),
// and every feature it turns off is the constant's.
describe('a review with a chosen model and effort', () => {
  it("keeps exactly its three config overrides, the level chosen, and the constant's disabled features", () => {
    for (const effort of ['low', 'high', 'ultra']) {
      const args = codexReviewArgs({ model: 'gpt-6.1-sol', effort }) as string[]
      expect([...overridesIn(args)].sort()).toEqual(['agents.enabled=false', `model_reasoning_effort=${effort}`, 'web_search=disabled'])
      expect(disabledIn(args)).toEqual(disabledIn(argvOf('review')))
      expect(args.filter((a) => a === '-m')).toHaveLength(1)
      expect(args[args.indexOf('-m') + 1]).toBe('gpt-6.1-sol')
      expect(args.at(-1)).toBe('-')
    }
  })
})

// 2.1.3-beta.8: more agent features off in the three background runs.
describe('more agent features off in the review, analysis and Insights runs (2.1.3-beta.8)', () => {
  for (const op of ['review', 'analysis', 'insights'] as const) {
    for (const version of VERSIONS) {
      it(`the ${op} run turns off multi_agent_v2 and sleep_tool, and every name it turns off is one Codex ${version} lists`, () => {
        const list = features(version)
        const disabled = disabledIn(argvOf(op))
        expect(disabled.length).toBeGreaterThan(10)
        for (const name of disabled) expect(list.has(name), `${op}: ${name}`).toBe(true)
        expect(disabled).toEqual(expect.arrayContaining(['multi_agent', 'multi_agent_v2', 'sleep_tool']))
      })
    }

    it(`the ${op} run carries agents.enabled=false`, () => {
      expect(overridesIn(argvOf(op))).toContain('agents.enabled=false')
    })
  }
})

// The config keys' spelling is pinned here: Codex ignores an unknown
// top-level -c key rather than refusing it, so a misspelt key would quietly
// fall back to Codex's default. The review's are pinned above.
describe('the analysis and Insights runs pass exactly their config overrides', () => {
  for (const op of ['analysis', 'insights'] as const) {
    it(`the ${op} run`, () => {
      expect([...overridesIn(argvOf(op))].sort()).toEqual(['agents.enabled=false', 'project_doc_max_bytes=0', 'project_root_markers=[]', 'web_search=disabled'])
    })
  }
})

// 2.1.3-beta.45: from the release this was proven on, the analysis also leaves
// out of its request what Codex would add about this computer: the environment
// block (the working folder, a path under the user's folder), the list of the
// account folder's skills (paths too), and the ask-the-user tool. Sentinel's
// check and Ask Conductor's answer in place both run on it. The keys' spelling
// is pinned here, as above.
describe('what the analysis also leaves out of its request (beta.45)', () => {
  const QUIET = ['include_environment_context=false', 'skills.include_instructions=false', 'tools.experimental_request_user_input.enabled=false']
  const at = (op: 'review' | 'analysis' | 'insights', version?: string): readonly string[] => {
    const cmd = codexCommandLine('/usr/bin/codex', op, 'linux', {}, version)
    if ('refused' in cmd) throw new Error(cmd.refused)
    return cmd.args
  }

  it('names the three just before the prompt, from 0.179.0 on', () => {
    for (const version of ['0.179.0', '0.180.0', '1.0.0']) {
      const args = at('analysis', version)
      expect(args.at(-1), version).toBe('-')
      expect(overridesIn(args).slice(-3), version).toEqual(QUIET)
    }
  })

  it('an older or unread version keeps its argv, and no other run takes them', () => {
    for (const version of [undefined, '0.153.4', '0.178.9']) for (const key of QUIET) expect(at('analysis', version), `${version}`).not.toContain(key)
    for (const op of ['review', 'insights'] as const) for (const key of QUIET) expect(at(op, '0.180.0'), op).not.toContain(key)
  })
})

// 2.1.3-beta.8: the review runs on the account's default Codex model, so its
// reasoning effort must be one that every model it can land on offers: each
// model the recorded CLI list shows (0.153.4, visibility "list"), and each
// Codex model in the app's registry.
describe("the review's reasoning effort is one every listed Codex model offers (2.1.3-beta.8)", () => {
  const effort = overridesIn(argvOf('review')).find((o) => o.startsWith('model_reasoning_effort='))?.slice('model_reasoning_effort='.length)

  it('the review sets medium', () => {
    expect(effort).toBe('medium')
  })

  it('every model the recorded CLI list shows offers it', () => {
    const cat = JSON.parse(readFileSync(join(__dirname, '../../../fixtures/codex/cli/0.153.4/debug-models-bundled.trimmed.json'), 'utf8')) as {
      models: { slug: string; visibility: string; supported_reasoning_levels?: { effort: string }[] }[]
    }
    const listed = cat.models.filter((m) => m.visibility === 'list')
    expect(listed.length).toBeGreaterThan(3)
    for (const m of listed) expect((m.supported_reasoning_levels ?? []).map((l) => l.effort), m.slug).toContain(effort)
  })

  it("every Codex model in the app's registry offers it", () => {
    // The Codex models: those in the family of the registry's Codex catch-all
    // entry, less that entry itself.
    const all = (registryJson as { models: { id: string; family?: string; efforts?: string[] }[] }).models
    const family = all.find((m) => m.id === 'codex-family')?.family
    expect(family).toBeTruthy()
    const models = all.filter((m) => m.family === family && m.id !== 'codex-family')
    expect(models.length).toBeGreaterThan(3)
    for (const m of models) expect(m.efforts ?? [], m.id).toContain(effort)
  })
})

// CXSB (2.1.3-beta.35, Part 5.2): the three runs that run no command (their
// shell tools are off) carry the non-admin Windows sandbox on Windows, so no
// Codex can start its administrator setup from a background run; no deny
// entry and no permission profile; and nothing changes off Windows.
describe('CXSB: the no-command runs\' Windows sandbox', async () => {
  const { codexReviewCommandLine, CODEX_NO_COMMAND_RUN_SANDBOX } = await import('../../../../src/main/providers/codex/cli-runner')
  const WIN_EXE = 'C:\\Tools\\codex.exe'
  const winArgs = (op: 'review' | 'analysis' | 'insights'): readonly string[] => {
    const cmd = codexCommandLine(WIN_EXE, op, 'win32', { SystemRoot: 'C:\\Windows' })
    if ('refused' in cmd) throw new Error(cmd.refused)
    return cmd.args
  }

  for (const op of ['review', 'analysis', 'insights'] as const) {
    it(`${op}: on Windows its constant with the entry just before the prompt's -, and nothing else changed`, () => {
      const args = winArgs(op)
      expect(CODEX_NO_COMMAND_RUN_SANDBOX).toBe('windows.sandbox=unelevated')
      expect(args.slice(-3)).toEqual(['-c', 'windows.sandbox=unelevated', '-'])
      expect([...args.slice(0, -3), '-']).toEqual([...argvOf(op)])
      expect(args.some((a) => a.startsWith('default_permissions') || a.startsWith('permissions.'))).toBe(false)
    })
    it(`${op}: off Windows, no entry`, () => {
      expect(argvOf(op).some((a) => a.startsWith('windows.'))).toBe(false)
    })
  }

  it('a review with a chosen model and effort carries it too', () => {
    const cmd = codexReviewCommandLine(WIN_EXE, { model: 'gpt-5.5', effort: 'high' }, 'win32', { SystemRoot: 'C:\\Windows' })
    if ('refused' in cmd) throw new Error(cmd.refused)
    expect(cmd.args.slice(-3)).toEqual(['-c', 'windows.sandbox=unelevated', '-'])
    expect(cmd.args).toContain('model_reasoning_effort=high')
  })
})
