// HOST QUARANTINE: plants junctions and links in a temporary projects tree, to prove the copy never follows or writes through one. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * beta.33 lane V5: the link rules of the copy of a
 * carried conversation's `subagents/` folder (src/main/sessions/
 * carried-journals.ts), apart from carried-journals.test.ts because these
 * cases plant links (junctions on Windows): a destination folder that is a
 * link is refused, a link inside the destination is never written through,
 * and a link inside the source, or a companion or `subagents/` folder that is
 * itself a link, is never followed.
 *
 * The same temporary projects tree as carried-journals.test.ts (os.tmpdir()
 * is the test worker's own root, tests/helpers/test-tmp.ts), never a real
 * profile.
 *
 * Mutants this must catch: a link in the source followed; a link at the
 * destination written through; a destination folder that is a link taken.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { carrySubagents } from '../../../src/main/sessions/carried-journals'

const OLD = '7399b534-0d3c-4b55-9f2a-0123456789ab'
const NEW = '8043ebbf-1e2d-4c3b-8a79-ba9876543210'
const OTHER = '0f8fad5b-d9cb-469f-a165-70867728950e'
const FOLDER = 'C--work-proj'
const RUN = 'wf-run-0001'
const JOURNAL = '{"step":1,"result":"done"}\n{"step":2,"result":"done"}\n'

let base = ''
let projects = ''
let project = ''

/** Writes `text` at `rel` under the project folder, making its folders. */
function put(rel: string, text: string): void {
  const p = path.join(project, ...rel.split('/'))
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, text)
}
const there = (rel: string): boolean => fs.existsSync(path.join(project, ...rel.split('/')))
/** The tree as the switch leaves it: the old conversation with a finished run, the new one's transcript. */
function switched(): void {
  put(`${OLD}.jsonl`, '{"type":"user"}\n')
  put(`${OLD}/subagents/workflows/${RUN}/journal.jsonl`, JOURNAL)
  put(`${OLD}/subagents/agent-a1.jsonl`, '{"agent":1}\n')
  put(`${NEW}.jsonl`, '{"type":"user"}\n')
}
/** Every regular file under `dir`, relative, sorted (a link is neither walked nor listed). */
function filesUnder(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string, rel: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(path.join(d, e.name), r)
      else if (e.isFile()) out.push(r)
    }
  }
  if (fs.existsSync(dir)) walk(dir, '')
  return out.sort()
}

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-carried-journals-links-'))
  projects = path.join(base, 'profile', '.claude', 'projects')
  project = path.join(projects, FOLDER)
  fs.mkdirSync(project, { recursive: true })
})
afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true })
})

describe('the copy of a carried conversation\'s subagents folder, with links in the tree', () => {
  it('never writes outside the projects folder: a link where the new id\'s folder goes is refused, and nothing lands where it leads', async () => {
    switched()
    const outside = path.join(base, 'outside')
    fs.mkdirSync(outside)
    fs.symlinkSync(outside, path.join(project, NEW), 'junction')
    expect(await carrySubagents(projects, FOLDER, OLD, NEW)).toEqual({ done: 'refused', why: 'target-not-a-folder' })
    expect(filesUnder(outside)).toEqual([])
  })

  it('a link inside the destination is never written through, and a link inside the source is never followed', async () => {
    switched()
    const outside = path.join(base, 'outside')
    fs.mkdirSync(outside)
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'not the session\'s\n')
    // A link in the destination where the run's folder goes.
    fs.mkdirSync(path.join(project, NEW, 'subagents', 'workflows'), { recursive: true })
    const away = path.join(base, 'away')
    fs.mkdirSync(away)
    fs.symlinkSync(away, path.join(project, NEW, 'subagents', 'workflows', RUN), 'junction')
    // A link in the source to a folder outside the conversation's own.
    fs.symlinkSync(outside, path.join(project, OLD, 'subagents', 'elsewhere'), 'junction')
    const r = await carrySubagents(projects, FOLDER, OLD, NEW)
    expect(r).toEqual({ done: 'copied', files: 1, kept: 0, skipped: 2, failed: 0 })
    expect(filesUnder(away)).toEqual([])
    expect(there(`${NEW}/subagents/elsewhere`)).toBe(false)
    expect(filesUnder(path.join(project, NEW))).toEqual(['subagents/agent-a1.jsonl'])
  })

  it('a companion folder or subagents folder that is itself a link is not read', async () => {
    put(`${NEW}.jsonl`, '{}\n')
    const outside = path.join(base, 'outside')
    fs.mkdirSync(path.join(outside, 'subagents', 'workflows', RUN), { recursive: true })
    fs.writeFileSync(path.join(outside, 'subagents', 'workflows', RUN, 'journal.jsonl'), JOURNAL)
    fs.symlinkSync(outside, path.join(project, OLD), 'junction')
    expect(await carrySubagents(projects, FOLDER, OLD, NEW)).toEqual({ done: 'nothing', why: 'no-companion-folder' })
    fs.mkdirSync(path.join(project, OTHER))
    fs.symlinkSync(path.join(outside, 'subagents'), path.join(project, OTHER, 'subagents'), 'junction')
    expect(await carrySubagents(projects, FOLDER, OTHER, NEW)).toEqual({ done: 'nothing', why: 'no-subagents' })
    expect(there(NEW)).toBe(false)
  })
})
