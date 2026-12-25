// 2.1.3-beta.42 (#852): the resume list's mark of a pick says when the
// conversation picked may have had full access, so the tab keeps that. The
// script is run in a context of its own with stand-ins for what it would start
// (nothing is started) and the real library on files of the test's own.
import { describe, it, expect, afterEach } from 'vitest'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'fs'
import { basename, dirname, join } from 'path'
import { tmpdir } from 'os'
import vm from 'vm'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const lib = require('../../../scripts/lib/codex-resume-picker-lib.js') as Record<string, unknown> & { folderIdOf: (dir: string) => string }
const source = readFileSync(join(__dirname, '../../../scripts/codex-resume-picker.js'), 'utf8').replace(/^#!.*/, '')
const ID = '019dd000-0001-7000-8000-0000000000e1'
const WORDS = ['--sandbox', 'workspace-write']
const FULL = { sandbox_policy: { type: 'danger-full-access' } }
const BOXED = { sandbox_policy: { type: 'workspace-write' } }

const temps: string[] = []
afterEach(() => {
  // Only a folder this file made (its own prefix, directly in the temp folder).
  for (const t of temps.splice(0)) if (dirname(t) === tmpdir() && /^ccc-picker-pick-/.test(basename(t))) rmSync(t, { recursive: true, force: true })
})

/** One run of the list: the line typed, the listed conversation's last turn, the words in the environment, and how each start ends. Answers what the pick file said at each start, and the arguments. */
async function run(o: { typed: string; turn: object; words?: string[]; lead?: string[]; ends?: number[] }): Promise<{ marks: unknown[]; args: string[][]; envs: Array<Record<string, string>> }> {
  const dir = mkdtempSync(join(tmpdir(), 'ccc-picker-pick-'))
  temps.push(dir)
  const rollout = join(dir, 'rollout.jsonl')
  writeFileSync(rollout, JSON.stringify({ type: 'turn_context', payload: o.turn }) + '\n')
  const pick = join(dir, 'pick.json')
  const marks: unknown[] = []
  const args: string[][] = []
  const envs: Array<Record<string, string>> = []
  let done: () => void = () => {}
  const ended = new Promise<void>((resolve) => { done = resolve })
  const stand = {
    ...lib,
    listWorktrees: () => [],
    walkRolloutsAsync: async () => [{ id: ID, cwd: dir, sourceCwd: dir, file: rollout, label: 'a task', model: 'm', lastUsed: Date.now(), worktreeLabel: null }],
  }
  const spawnSync = (_file: string, given: string[], opts: { env: Record<string, string> }) => {
    envs.push(opts.env)
    marks.push(JSON.parse(readFileSync(pick, 'utf8')))
    args.push([...given])
    return { status: o.ends?.[marks.length - 1] ?? 0 }
  }
  const stands: Record<string, unknown> = {
    './lib/codex-resume-picker-lib.js': stand,
    child_process: { spawnSync },
    readline: { createInterface: () => ({ on: (_e: string, line: (s: string) => void) => { setImmediate(() => line(o.typed)) }, close: () => {} }) },
  }
  vm.runInNewContext(source, {
    require: (id: string) => stands[id] ?? require(id),
    process: {
      argv: ['node', 'picker'], cwd: () => dir, exit: () => done(), stdin: {}, stdout: { columns: 80, write: () => true },
      env: {
        CCC_CODEX_EXECUTABLE: join(dir, 'codex'), CCC_CODEX_PICK_FILE: pick, CCC_CODEX_PICK_DIR_ID: lib.folderIdOf(dir),
        ...(o.words ? { CCC_CODEX_RESUME_WORDS: JSON.stringify(o.words) } : {}),
        ...(o.lead ? { CCC_CODEX_EXECUTABLE_ARGS: JSON.stringify(o.lead) } : {}),
      },
    },
    console: { log: () => {}, error: () => {} },
    setImmediate,
  })
  await ended
  return { marks, args, envs }
}

describe('the mark of a pick says when the conversation picked may have had full access last', () => {
  it('[host] a conversation that last had full access takes the words, and the mark says so', async () => {
    const r = await run({ typed: '1', turn: FULL, words: WORDS })
    expect(r.args[0].slice(0, 4)).toEqual(['resume', ID, ...WORDS])
    expect(r.marks).toEqual([{ id: ID, full: true }])
  })

  it('[host] a start that ends early still says it, on the new conversation that follows too', async () => {
    const r = await run({ typed: '1', turn: FULL, words: WORDS, ends: [1, 0] })
    expect(r.marks).toEqual([{ id: ID, full: true }, { fresh: true, full: true }])
  })

  it('[host] a start with no words for it says it too, and adds nothing to the line', async () => {
    const r = await run({ typed: '1', turn: FULL })
    expect(r.marks).toEqual([{ id: ID, full: true }])
    expect(r.args[0]).toEqual(['resume', ID])
  })

  it('[host] a sandboxed conversation and a new one say nothing of it', async () => {
    expect((await run({ typed: '1', turn: BOXED, words: WORDS })).marks).toEqual([{ id: ID }])
    expect((await run({ typed: '1', turn: BOXED })).marks).toEqual([{ id: ID }])
    expect((await run({ typed: 'n', turn: FULL, words: WORDS })).marks).toEqual([{ fresh: true }])
  })
})

// #876: an npm install's Codex is node with the package's entry, which the app
// names before Codex's own arguments.
describe('what goes before every argument of the Codex the list starts', () => {
  const SCRIPT = 'C:\\npm\\node_modules\\@openai\\codex\\bin\\codex.js'

  it('[host] a resume, its retry as a new conversation and a new one each start with it, and Codex\'s environment does not name it', async () => {
    const resumed = await run({ typed: '1', turn: BOXED, lead: [SCRIPT], ends: [1, 0] })
    expect(resumed.args.map((a) => a.slice(0, 2))).toEqual([[SCRIPT, 'resume'], [SCRIPT]])
    const fresh = await run({ typed: 'n', turn: BOXED, lead: [SCRIPT] })
    expect(fresh.args).toEqual([[SCRIPT]])
    for (const env of [...resumed.envs, ...fresh.envs]) expect(env.CCC_CODEX_EXECUTABLE_ARGS).toBeUndefined()
    expect((await run({ typed: 'n', turn: BOXED })).args).toEqual([[]])
  })
})
