// 2.1.3-beta.32 (plan v3.2 D31, D32, lane L0; planning #535): the tools
// contract between the helper's tools mode (lane L4, Rust) and the app's
// reader (lane L5). D31's tool set per system, and the field names of the
// version 1 tools line, are pinned here, so a drift on either side is red in
// L0's own test, not first in L5.
import { describe, it, expect } from 'vitest'
import {
  HELPER_TOOL_ENTRY_FIELDS,
  HELPER_TOOLS_LINE_FIELDS,
  MACHINE_TOOL_COUNT_MAX,
  MACHINE_TOOL_IDS,
  MACHINE_TOOL_NAMES,
  MACHINE_TOOLS_BY_SYSTEM,
  MACHINE_TOOLS_LINE_MAX,
} from '../../../src/shared/machine-tools'

/** D31, as the plan writes it. */
const D31 = {
  windows: ['hyper-v', 'wsl', 'docker-desktop'],
  linux: ['docker', 'podman'],
  macos: ['utm', 'docker'],
}

/** A version 1 tools line, as lane L4 prints it (one line of JSON). */
const SAMPLE_V1 = '{"v":1,"tools":[{"tool":"docker","installed":true,"running":true,"counted":true,"count":3,"running_count":1},{"tool":"podman","installed":true,"running":false,"counted":false}]}'

describe('D31: the first tool set', () => {
  it('each system looks for the plan\'s tools, and no others', () => {
    expect(MACHINE_TOOLS_BY_SYSTEM).toEqual(D31)
    expect([...new Set(Object.values(D31).flat())].sort()).toEqual([...MACHINE_TOOL_IDS].sort())
  })

  it('each tool has its name on its stamp', () => {
    expect(MACHINE_TOOL_NAMES).toEqual({ 'hyper-v': 'Hyper-V', wsl: 'WSL', 'docker-desktop': 'Docker Desktop', docker: 'Docker', podman: 'Podman', utm: 'UTM' })
  })

  it('the lists cannot be changed by a reader', () => {
    for (const t of [MACHINE_TOOL_IDS, MACHINE_TOOLS_BY_SYSTEM, MACHINE_TOOL_NAMES, ...Object.values(MACHINE_TOOLS_BY_SYSTEM)]) expect(Object.isFrozen(t)).toBe(true)
  })
})

describe('the helper\'s tools line, version 1', () => {
  it('names its fields as lane L4 prints them, the counts in snake case', () => {
    expect(HELPER_TOOLS_LINE_FIELDS).toEqual(['v', 'tools'])
    expect(HELPER_TOOL_ENTRY_FIELDS).toEqual(['tool', 'installed', 'running', 'counted', 'count', 'running_count'])
  })

  it('a sample line carries only those fields, known tools and bounded counts, within the line bound', () => {
    const line = JSON.parse(SAMPLE_V1) as { v: number; tools: Array<Record<string, unknown>> }
    expect(Object.keys(line).sort()).toEqual([...HELPER_TOOLS_LINE_FIELDS].sort())
    expect(line.v).toBe(1)
    for (const e of line.tools) {
      for (const k of Object.keys(e)) expect(HELPER_TOOL_ENTRY_FIELDS, k).toContain(k)
      expect(MACHINE_TOOL_IDS).toContain(e.tool)
      for (const k of ['count', 'running_count']) if (k in e) expect(e[k] as number).toBeLessThanOrEqual(MACHINE_TOOL_COUNT_MAX)
    }
    expect(new TextEncoder().encode(SAMPLE_V1).length).toBeLessThanOrEqual(MACHINE_TOOLS_LINE_MAX)
  })
})
