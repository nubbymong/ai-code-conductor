import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  HELPER_TOOL_ENTRY_FIELDS,
  HELPER_TOOLS_LINE_FIELDS,
  MACHINE_TOOL_COUNT_MAX,
  MACHINE_TOOL_IDS,
  MACHINE_TOOLS_BY_SYSTEM,
  MACHINE_TOOLS_LINE_MAX,
} from '../../../src/shared/machine-tools'

/**
 * 2.1.3-beta.32 (plan v3.3 lane L4, planning #535): the helper's tools mode
 * (helper/src/tools.rs) prints the line the app reads (src/shared/machine-tools.ts,
 * lane L0's contract, which lane L5 reads by). The Rust side is read here as
 * text, so a field, a tool id, a system's set or a bound changed on one side
 * only is red in the app's own tests, not first in a Check.
 */

const ROOT = resolve(__dirname, '../../..')
const RS = readFileSync(resolve(ROOT, 'helper/src/tools.rs'), 'utf-8').replace(/\r\n/g, '\n')
/** The module's own code, its tests left out. */
const CODE = RS.slice(0, RS.indexOf('#[cfg(test)]\nmod tests'))

/** The strings of a `pub const NAME: [&str; n] = [...];` list. */
function strList(name: string): string[] {
  const m = new RegExp(`pub const ${name}: \\[&str; (\\d+)\\] = \\[([^\\]]*)\\];`).exec(CODE)
  if (!m) throw new Error(`${name} is not in tools.rs`)
  const items = [...m[2].matchAll(/"([^"]*)"/g)].map((x) => x[1])
  expect(items.length, name).toBe(Number(m[1]))
  return items
}

/** A `pub const NAME: <type> = <number>;`, its underscores dropped. */
function num(name: string): number {
  const m = new RegExp(`pub const ${name}: \\w+ = ([0-9_]+);`).exec(CODE)
  if (!m) throw new Error(`${name} is not in tools.rs`)
  return Number(m[1].replace(/_/g, ''))
}

/** Each tool's id, from `Tool::id`, by its Rust name. */
function ids(): Record<string, string> {
  const body = CODE.slice(CODE.indexOf('pub fn id(self)'), CODE.indexOf('/// The system a machine runs'))
  return Object.fromEntries([...body.matchAll(/Tool::(\w+) => "([^"]+)"/g)].map((m) => [m[1], m[2]]))
}

/** Each system's set, from `System::tools`, as ids in its order. */
function sets(): Record<string, string[]> {
  const body = CODE.slice(CODE.indexOf('pub fn tools(self)'), CODE.indexOf('/// How many VMs'))
  const byName = ids()
  return Object.fromEntries([...body.matchAll(/System::(\w+) => &\[([^\]]*)\]/g)].map((m) => [m[1], [...m[2].matchAll(/Tool::(\w+)/g)].map((t) => byName[t[1]])]))
}

describe('the helper\'s tools line and the app\'s contract name the same things', () => {
  it('the line\'s fields and each entry\'s, in the order the helper writes them', () => {
    expect(CODE.length).toBeGreaterThan(1000)
    expect(strList('LINE_FIELDS')).toEqual([...HELPER_TOOLS_LINE_FIELDS])
    expect(strList('ENTRY_FIELDS')).toEqual([...HELPER_TOOL_ENTRY_FIELDS])
  })

  it('the tool ids, and the bounds on a count and on the line', () => {
    expect(Object.values(ids())).toEqual([...MACHINE_TOOL_IDS])
    expect(num('LINE_VERSION')).toBe(1)
    expect(num('MAX_COUNT')).toBe(MACHINE_TOOL_COUNT_MAX)
    expect(num('MAX_LINE_BYTES')).toBe(MACHINE_TOOLS_LINE_MAX)
  })

  it('each system\'s set, in its order (D31); another system looks for nothing', () => {
    const s = sets()
    expect(s.Windows).toEqual([...MACHINE_TOOLS_BY_SYSTEM.windows])
    expect(s.Linux).toEqual([...MACHINE_TOOLS_BY_SYSTEM.linux])
    expect(s.Macos).toEqual([...MACHINE_TOOLS_BY_SYSTEM.macos])
    expect(s.Other).toEqual([])
  })

  it('the line the helper\'s own test pins reads by the contract: known fields in order, a known tool, counts only where counted', () => {
    const at = RS.indexOf('r#"{"v":1,"tools":[{')
    expect(at).toBeGreaterThan(0)
    const pinned = RS.slice(at + 3, RS.indexOf('"#', at))
    const line = JSON.parse(pinned) as { v: number; tools: Array<Record<string, unknown>> }
    expect(Object.keys(line)).toEqual([...HELPER_TOOLS_LINE_FIELDS])
    expect(line.tools.length).toBeGreaterThan(1)
    for (const e of line.tools) {
      expect(Object.keys(e)).toEqual(e.counted ? [...HELPER_TOOL_ENTRY_FIELDS] : HELPER_TOOL_ENTRY_FIELDS.slice(0, 4))
      expect(MACHINE_TOOL_IDS).toContain(e.tool)
    }
    expect(new TextEncoder().encode(pinned).length).toBeLessThan(MACHINE_TOOLS_LINE_MAX)
  })
})
