// #878: the resume list of a Codex tab lists the user's own conversations. Codex
// writes a rollout for every thread, its sub-agents' and its own among them,
// and the first line says who started it; the list leaves those out before it
// counts its 20, and orders what is left by the time of each conversation's
// last record, not by the file's own time. Real files in temp folders, the
// real shape of the first line, made-up values; nothing is started.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'fs'
import { join, dirname, basename } from 'path'
import { tmpdir } from 'os'
import { parseSessionMetaLine } from '../../../src/main/providers/codex/rollout-lookup'

type Listed = { id: string; label: string; model: string; effort?: string; lastUsed: number }
// Helper module is plain Node.js (CommonJS); use require() to import.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const lib = require('../../../scripts/lib/codex-resume-picker-lib.js') as {
  startedByUser: (payload: unknown) => boolean
  walkRolloutsAsync: (home: string, maxDays: number, where: string, platform?: string) => Promise<Listed[]>
}

const CWD = '/srv/demo'
const idOf = (n: number): string => `019dd000-0001-7000-8000-${String(n).padStart(12, '0')}`
const homes: string[] = []
function newHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'ccc-878-picker-'))
  homes.push(home)
  return home
}
afterEach(() => {
  // Only a folder this file made (its own prefix, directly in the temp folder) is removed.
  for (const h of homes.splice(0)) if (dirname(h) === tmpdir() && /^ccc-878-picker-/.test(basename(h))) rmSync(h, { recursive: true, force: true })
})

/** The day folder `daysAgo` back, as Codex lays them out. */
function dayFolder(home: string, daysAgo = 0): string {
  const d = new Date(Date.now() - daysAgo * 24 * 3600 * 1000)
  const dir = join(home, 'sessions', String(d.getUTCFullYear()), String(d.getUTCMonth() + 1).padStart(2, '0'), String(d.getUTCDate()).padStart(2, '0'))
  mkdirSync(dir, { recursive: true })
  return dir
}

const PARENT = idOf(900)
/** Who Codex says started the thread, as it writes it in the first line. */
const STARTED = {
  user: { source: 'cli', thread_source: 'user' },
  exec: { source: 'exec', thread_source: 'user' },
  old: {},
  // A client that names its own source: Codex's own /resume lists these two.
  client: { source: { custom: 'atlas' }, thread_source: 'user' },
  clientOld: { source: { custom: 'chatgpt' } },
  subagent: { source: { subagent: { thread_spawn: { parent_thread_id: PARENT, depth: 1, agent_nickname: 'Ada', agent_role: 'explorer' } } }, thread_source: 'subagent', parent_thread_id: PARENT, agent_nickname: 'Ada' },
  review: { source: { subagent: 'review' }, thread_source: 'subagent' },
  codexItself: { source: 'cli', thread_source: 'memory_consolidation' },
  objectOnly: { source: { internal: 'memory_consolidation' } },
} as const

interface Put {
  home: string
  n: number
  who?: keyof typeof STARTED
  /** The time of the last record, seconds before now. */
  usedSec?: number
  /** The file's own time, seconds before now. */
  fileSec?: number
  daysAgo?: number
  cwd?: string
  /** Lines after the first prompt, before the last record. */
  extra?: string[]
}
function put({ home, n, who = 'user', usedSec = n, fileSec = usedSec, daysAgo = 0, cwd = CWD, extra = [] }: Put): string {
  const at = (sec: number) => new Date(Date.now() - sec * 1000).toISOString()
  const file = join(dayFolder(home, daysAgo), `rollout-x-${idOf(n)}.jsonl`)
  writeFileSync(file, [
    JSON.stringify({ timestamp: at(usedSec + 60), ordinal: 0, type: 'session_meta', payload: { session_id: idOf(n), id: idOf(n), timestamp: at(usedSec + 60), cwd, originator: 'codex_cli_rs', cli_version: '0.155.1', ...STARTED[who], model_provider: 'openai', base_instructions: { text: 'made up' } } }),
    JSON.stringify({ timestamp: at(usedSec + 59), type: 'turn_context', payload: { model: 'gpt-made-up', effort: 'low' } }),
    JSON.stringify({ timestamp: at(usedSec + 58), type: 'event_msg', payload: { type: 'user_message', message: `prompt ${n}` } }),
    ...extra,
    JSON.stringify({ timestamp: at(usedSec), type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: null } }),
  ].join('\n') + '\n')
  const t = new Date(Date.now() - fileSec * 1000)
  utimesSync(file, t, t)
  return file
}
const listed = async (home: string): Promise<string[]> => (await lib.walkRolloutsAsync(home, 30, CWD, 'linux')).map((c) => c.id)

describe('who started a conversation', () => {
  it('the user\'s own, a codex exec run, a client\'s own source and a record of an older Codex are listed; a sub-agent\'s and Codex\'s own are not', async () => {
    const home = newHome()
    const kinds = Object.keys(STARTED) as Array<keyof typeof STARTED>
    kinds.forEach((who, i) => put({ home, n: i + 1, who }))
    const want = kinds.map((who, i) => [who, idOf(i + 1)] as const).filter(([who]) => ['user', 'exec', 'old', 'client', 'clientOld'].includes(who)).map(([, id]) => id)
    expect(await listed(home)).toEqual(want)
  })

  it('leaves them out before the 20 are counted: the user\'s own behind 84 sub-agent records is listed', async () => {
    const home = newHome()
    for (let n = 1; n <= 84; n++) put({ home, n, who: 'subagent' })
    put({ home, n: 85, usedSec: 5000 })
    expect(await listed(home)).toEqual([idOf(85)])
  })

  it('the app\'s own rollout reader reads who started it by the same rule', () => {
    for (const [who, keys] of Object.entries(STARTED)) {
      const payload = { id: idOf(1), cwd: CWD, ...keys }
      const meta = parseSessionMetaLine(JSON.stringify({ type: 'session_meta', payload }))
      expect([who, meta?.byUser]).toEqual([who, lib.startedByUser(payload)])
    }
    // A thread_source written as null says nothing, as an absent one does.
    for (const payload of [{ thread_source: null }, { source: null, thread_source: 'user' }]) {
      expect(lib.startedByUser(payload)).toBe(true)
      expect(parseSessionMetaLine(JSON.stringify({ type: 'session_meta', payload }))?.byUser).toBe(true)
    }
  })
})

describe('the order: when each was last used', () => {
  it('is the time of the last record, not the file\'s own time', async () => {
    const home = newHome()
    // Used a minute ago, its file's time 21 hours behind.
    put({ home, n: 1, usedSec: 60, fileSec: 21 * 3600 })
    // Used an hour ago, its file written just now.
    put({ home, n: 2, usedSec: 3600, fileSec: 1 })
    const out = await lib.walkRolloutsAsync(home, 30, CWD, 'linux')
    expect(out.map((c) => c.id)).toEqual([idOf(1), idOf(2)])
    expect(Math.abs(Date.now() - 60_000 - out[0].lastUsed)).toBeLessThan(30_000)
  })

  it('compares every one before it keeps 20: one in the oldest day folder, used last, comes first', async () => {
    const home = newHome()
    for (let n = 1; n <= 25; n++) put({ home, n, usedSec: 1000 + n, daysAgo: n % 3 })
    put({ home, n: 26, usedSec: 5, fileSec: 90_000, daysAgo: 20 })
    const ids = await listed(home)
    expect(ids).toHaveLength(20)
    expect(ids.slice(0, 3)).toEqual([idOf(26), idOf(1), idOf(2)])
  })

  it('reads the last record however long it is, and passes over a line still being written', async () => {
    const home = newHome()
    const long = JSON.stringify({ timestamp: new Date(Date.now() - 100 * 1000).toISOString(), type: 'response_item', payload: { type: 'function_call_output', output: 'x'.repeat(700 * 1024) } })
    // The long record is the last whole one; the file's time says long ago.
    const file = put({ home, n: 1, usedSec: 4000, fileSec: 90_000 })
    writeFileSync(file, `${long}\n{"timestamp":"2099-01-01T00:00:00.000Z","type":"event_ms`, { flag: 'a' })
    utimesSync(file, new Date(Date.now() - 90_000 * 1000), new Date(Date.now() - 90_000 * 1000))
    put({ home, n: 2, usedSec: 200 })
    const out = await lib.walkRolloutsAsync(home, 30, CWD, 'linux')
    expect(out.map((c) => c.id)).toEqual([idOf(1), idOf(2)])
    expect(out[0].label).toBe('prompt 1')
  })

  it('a conversation whose records give no time is ordered by the file\'s time', async () => {
    const home = newHome()
    const file = join(dayFolder(home), `rollout-x-${idOf(1)}.jsonl`)
    writeFileSync(file, JSON.stringify({ type: 'session_meta', payload: { id: idOf(1), cwd: CWD } }) + '\n')
    utimesSync(file, new Date(Date.now() - 30_000), new Date(Date.now() - 30_000))
    put({ home, n: 2, usedSec: 3600 })
    expect(await listed(home)).toEqual([idOf(1), idOf(2)])
  })
})
