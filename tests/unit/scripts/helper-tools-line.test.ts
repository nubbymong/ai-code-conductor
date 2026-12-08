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

/**
 * The review round's fixes (lane L4, Podman's wrapper and remote connections,
 * Hyper-V's two readings, the mode's true bound): each rule is held in the
 * helper's code, in its protocol section and, for the recorded cases, by name
 * in its tests, so one changed without the others is red here. The Rust
 * tests themselves run in the Helper jobs.
 */
const DOC = readFileSync(resolve(ROOT, 'docs/remote/helper-protocol.md'), 'utf-8').replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
/** The mode's live tests, run on each runner by the Helper jobs. */
const LIVE = readFileSync(resolve(ROOT, 'helper/tests/tools.rs'), 'utf-8').replace(/\r\n/g, '\n')

/** A function's text in the module's code: from its `fn name(` to its closing brace at a line's start. */
function body(name: string): string {
  const at = CODE.indexOf(`fn ${name}(`)
  if (at < 0) throw new Error(`fn ${name} is not in tools.rs`)
  return CODE.slice(at, CODE.indexOf('\n}\n', at))
}

/** A `const NAME: Duration = Duration::from_secs(n)` or `from_millis(n)`, in seconds. */
function seconds(name: string): number {
  const m = new RegExp(`const ${name}: Duration = Duration::from_(secs|millis)\\((\\d+)\\);`).exec(CODE)
  if (!m) throw new Error(`${name} is not in tools.rs`)
  return m[1] === 'secs' ? Number(m[2]) : Number(m[2]) / 1000
}

describe('the helper\'s tools mode: the rules of the review round, held alike in code, protocol and tests', () => {
  it('Podman is listed with --remote=false before the command, never by the plain list', () => {
    expect(CODE).toContain('pub const PODMAN_ARGS: [&str; 5] = ["--remote=false", LIST_STATES[0], LIST_STATES[1], LIST_STATES[2], LIST_STATES[3]];')
    const podman = body('podman')
    expect(podman).toContain('&PODMAN_ARGS')
    expect(podman).not.toContain('LIST_STATES')
    expect(DOC).toContain('podman --remote=false ps --all --format {{.State}}')
    expect(DOC).toContain('`containers.conf` (`[engine] remote = true`')
    expect(RS).toContain('fn podman_is_listed_with_remote_off_so_no_connection_is_followed()')
    expect(RS).toContain('const WANTED: [&str; 5] = ["--remote=false", "ps", "--all", "--format", "{{.State}}"];')
    expect(LIVE).toContain('fn podman_takes_remote_off_and_lists_here_where_the_runner_holds_it()')
    expect(LIVE).toContain('&tools::PODMAN_ARGS')
  })

  it('on Linux a docker that is Podman\'s script is passed over, read by its first bytes only', () => {
    expect(CODE).toContain('const MAX_WRAPPER_BYTES: usize = 4096;')
    expect(CODE).toContain('const PODMAN_NAME: &[u8] = b"podman";')
    const wrapper = body('podman_wrapper')
    expect(wrapper).toContain('machine.read_file(path, MAX_WRAPPER_BYTES)')
    expect(wrapper).toContain('text.starts_with(b"#!")')
    expect(wrapper).toContain('PODMAN_NAME')
    const program = body('unix_program')
    expect(program).toContain('let docker_on_linux = system == System::Linux && name == "docker";')
    expect(program).toContain('!(docker_on_linux && podman_wrapper(machine, p))')
    expect(DOC).toContain('Podman\'s wrapper: a `docker` that is the podman-docker package\'s script (what it holds, read up to 4096 bytes, starts with `#!` and names `podman`')
    expect(DOC).toContain('with none, there is no Docker entry, Podman having its own')
    expect(RS).toContain('fn a_docker_that_is_podmans_wrapper_is_not_docker()')
    expect(LIVE).toContain('fn podmans_wrapper_is_told_from_another_script_text_and_a_program_on_this_machine()')
    expect(LIVE).toContain('tools::podman_wrapper(&ThisMachine, &wrapper)')
  })

  it('the mode\'s stated bound is its constants\' own: the limit, the drain and two polls', () => {
    const drain = seconds('DRAIN_AT_LEAST')
    const poll = seconds('POLL')
    const extra = drain + 2 * poll
    const bound = seconds('MODE_LIMIT') + extra
    expect(bound).toBeCloseTo(8.27, 5)
    const rounded = (Math.ceil(bound * 10 - 1e-9) / 10).toString()
    expect(DOC).toContain(`and the mode within ${rounded} seconds`)
    expect(DOC).toContain(`two looks (${extra.toFixed(2)} seconds)`)
    expect(DOC).not.toContain('8.25 seconds')
    expect(CODE).toContain(`${bound.toFixed(2)}\n//! seconds, about ${rounded}.`)
    expect(CODE).not.toContain('within `MODE_LIMIT` and `DRAIN_AT_LEAST`')
    expect(body('run_bounded') + CODE.slice(CODE.indexOf('/// `MAX_OUTPUT_BYTES` is read and dropped'), CODE.indexOf('pub fn run_bounded'))).toContain('`DRAIN_AT_LEAST` and two')
  })

  it('the bound is of the programs the mode starts, not of its file checks', () => {
    expect(DOC).toContain('That is the bound of the programs the mode starts, not of its file checks')
    expect(DOC).toContain('hard-mounted network home that stops answering can hold the mode past it')
    expect(CODE).toContain('//! file checks (the stat of each `PATH` entry and of the home folder, the')
    expect(CODE).toContain('hard-mounted network home that stops answering can hold the')
  })

  it('Hyper-V: a stopped read after sc.exe\'s running wins; absent or none leaves running, not counted', () => {
    const entry = body('hyper_v_entry')
    expect(entry).toContain('(Service::Stopped, _) | (Service::Running | Service::Unread, HyperVRead::Stopped) => entry(false, None),')
    expect(entry).toContain('(Service::Running, _) | (Service::Unread, HyperVRead::NotCounted) => entry(true, None),')
    expect(CODE).toContain('exception is a read that says `stopped`: it was taken after sc.exe\'s')
    expect(DOC).toContain('Where sc.exe says running, the read, taken after it, can still say `stopped` (the service stopped between the two): then not running, not counted. The read\'s `absent`, or no answer, leaves sc.exe\'s running as it is: running, not counted.')
    expect(RS).toContain('fn hyper_v_takes_the_reads_state_where_sc_exe_gives_none_and_a_stopped_read_over_its_running()')
    expect(RS).toContain('"running by sc.exe, stopped by the read"')
    expect(RS).toContain('"running by sc.exe, absent by the read"')
  })
})
