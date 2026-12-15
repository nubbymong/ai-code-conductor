/**
 * beta.33 lane V5: a Switch Account that carries the
 * conversation keeps the conversation's workflow journals resumable on this
 * computer. Claude Code goes on under a new id after the switch, and a
 * workflow resume looks only under `<new id>/subagents/workflows/`, so the
 * old companion folder's `subagents/` is copied there once the new id is
 * reported (src/main/sessions/carried-journals.ts; this computer's doors and
 * their log: src/main/providers/claude/journal-carries.ts).
 *
 * Every case runs on a temporary projects tree (os.tmpdir() is the test
 * worker's own root, tests/helpers/test-tmp.ts), never a real profile. None
 * plants a link: the link rules (a link in the source never followed, one in
 * the destination never written through, a destination folder that is a link
 * refused) are in carried-journals-links.test.ts, which runs in CI only.
 *
 * Mutants this must catch: a copy that replaces a file already there; a copy
 * before the new transcript is there; an id or a folder name of any shape
 * taken; a carry armed with no account change, or with no conversation
 * resumed; a report from another projects folder taken; a second report
 * copying again; a closed tab's carry kept; the wiring dropped from the
 * launch, the hook route, the prompt or the close. And (the review round):
 * a Switch back after Claude Code's question was answered with Exit arming
 * the carry (a /clear then took the old journals); a session that stayed on
 * the carried id kept armed; a Restart on the new account before its new id
 * dropping the carry; a waiting carry checked with no bound, or a refused
 * projects folder checked again; this computer's carries built with no log,
 * or logging every waiting check; a folder that could not be made named as
 * a file there; a run cut off at the switch not copied as it is.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { carrySubagents, JournalCarries, transcriptNamed, nodeCarryFs, CARRY_CHECKS, CONVERSATION_ID_RE, PROJECT_FOLDER_RE, type CarryFs, type CarryOutcome } from '../../../src/main/sessions/carried-journals'
import { makeLocalJournalCarries, CLAUDE_SWITCH_CARRY, claudeCarryPrompted, _setLocalJournalCarriesForTest } from '../../../src/main/providers/claude/journal-carries'

/** What this computer's carries wrote to the main log (debug-logger's logInfo; vi.mock is hoisted above the imports). */
const logged = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (...a: unknown[]) => { logged.push(a.map(String).join(' ')) } }))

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
function put(rel: string, text: string): string {
  const p = path.join(project, ...rel.split('/'))
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, text)
  return p
}
const read = (rel: string): string => fs.readFileSync(path.join(project, ...rel.split('/')), 'utf8')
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
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-carried-journals-'))
  projects = path.join(base, 'profile', '.claude', 'projects')
  project = path.join(projects, FOLDER)
  fs.mkdirSync(project, { recursive: true })
})
afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true })
})

describe('the copy of a carried conversation\'s subagents folder', () => {
  it('a workflow run whose journal has finished results lands at <new id>/subagents/workflows/<run>/journal.jsonl', async () => {
    switched()
    const r = await carrySubagents(projects, FOLDER, OLD, NEW)
    expect(r).toEqual({ done: 'copied', files: 2, kept: 0, skipped: 0, failed: 0 })
    expect(read(`${NEW}/subagents/workflows/${RUN}/journal.jsonl`)).toBe(JOURNAL)
    expect(read(`${NEW}/subagents/agent-a1.jsonl`)).toBe('{"agent":1}\n')
    // A copy, not a move or a link: the old folder is as it was.
    expect(read(`${OLD}/subagents/workflows/${RUN}/journal.jsonl`)).toBe(JOURNAL)
    expect(fs.lstatSync(path.join(project, NEW, 'subagents')).isSymbolicLink()).toBe(false)
  })

  it('a file the new process already wrote there is not overwritten; the rest is copied beside it', async () => {
    switched()
    put(`${NEW}/subagents/workflows/${RUN}/journal.jsonl`, 'the new process\'s own\n')
    const r = await carrySubagents(projects, FOLDER, OLD, NEW)
    expect(r).toEqual({ done: 'copied', files: 1, kept: 1, skipped: 0, failed: 0 })
    expect(read(`${NEW}/subagents/workflows/${RUN}/journal.jsonl`)).toBe('the new process\'s own\n')
    expect(read(`${NEW}/subagents/agent-a1.jsonl`)).toBe('{"agent":1}\n')
  })

  it('an empty companion folder the app made for the new id (subagents and workflows) is filled', async () => {
    switched()
    fs.mkdirSync(path.join(project, NEW, 'subagents'), { recursive: true })
    fs.mkdirSync(path.join(project, NEW, 'workflows'), { recursive: true })
    const r = await carrySubagents(projects, FOLDER, OLD, NEW)
    expect(r.done).toBe('copied')
    expect(read(`${NEW}/subagents/workflows/${RUN}/journal.jsonl`)).toBe(JOURNAL)
  })

  it('a missing companion folder, a companion folder with no subagents folder, a missing project or projects folder: nothing copied, nothing made', async () => {
    put(`${NEW}.jsonl`, '{}\n')
    expect(await carrySubagents(projects, FOLDER, OLD, NEW)).toEqual({ done: 'nothing', why: 'no-companion-folder' })
    // An earlier build's layout: a companion folder with only `workflows/`, or nothing in it.
    fs.mkdirSync(path.join(project, OLD, 'workflows'), { recursive: true })
    expect(await carrySubagents(projects, FOLDER, OLD, NEW)).toEqual({ done: 'nothing', why: 'no-subagents' })
    expect(there(NEW)).toBe(false)
    expect(await carrySubagents(projects, 'another-folder', OLD, NEW)).toEqual({ done: 'nothing', why: 'no-project-folder' })
    expect(await carrySubagents(path.join(base, 'no-such-projects'), FOLDER, OLD, NEW)).toEqual({ done: 'nothing', why: 'no-projects-folder' })
    expect(filesUnder(project)).toEqual([`${NEW}.jsonl`])
  })

  it('waits for the new conversation\'s transcript: before it is there nothing is made', async () => {
    switched()
    fs.rmSync(path.join(project, `${NEW}.jsonl`))
    expect(await carrySubagents(projects, FOLDER, OLD, NEW)).toEqual({ done: 'waiting', why: 'no-transcript' })
    expect(there(NEW)).toBe(false)
    put(`${NEW}.jsonl`, '{}\n')
    expect((await carrySubagents(projects, FOLDER, OLD, NEW)).done).toBe('copied')
  })

  it('an id with a path separator, "..", or not a conversation id, and a folder name that is not plain, are refused before any file step', async () => {
    switched()
    for (const bad of [`..${path.sep}${OLD}`, `${OLD}/..`, '..', `../${FOLDER}/${OLD}`, `${OLD}\\x`, 'not-a-conversation', '', `${OLD} `, `${OLD}\n`]) {
      expect(await carrySubagents(projects, FOLDER, bad, NEW), `from ${JSON.stringify(bad)}`).toEqual({ done: 'refused', why: 'bad-id' })
      expect(await carrySubagents(projects, FOLDER, OLD, bad), `to ${JSON.stringify(bad)}`).toEqual({ done: 'refused', why: 'bad-id' })
    }
    expect(await carrySubagents(projects, FOLDER, OLD, OLD.toUpperCase())).toEqual({ done: 'refused', why: 'same-id' })
    for (const bad of ['..', '.', '.hidden', `${FOLDER}/../x`, `a${path.sep}b`, 'a\\b', '', 'a b', 'x'.repeat(256)]) {
      expect(await carrySubagents(projects, bad, OLD, NEW), `folder ${JSON.stringify(bad)}`).toEqual({ done: 'refused', why: 'bad-folder' })
    }
    expect(there(NEW)).toBe(false)
  })

  it('never writes outside the projects folder: a file where the new id\'s folder or its subagents folder goes is refused, and nothing is written', async () => {
    switched()
    put(NEW, 'a file, not a folder\n')
    expect(await carrySubagents(projects, FOLDER, OLD, NEW)).toEqual({ done: 'refused', why: 'target-not-a-folder' })
    expect(read(NEW)).toBe('a file, not a folder\n')
    fs.rmSync(path.join(project, NEW))
    put(`${NEW}/subagents`, 'a file, not a folder\n')
    expect(await carrySubagents(projects, FOLDER, OLD, NEW)).toEqual({ done: 'refused', why: 'target-not-a-folder' })
    expect(filesUnder(path.join(project, NEW))).toEqual(['subagents'])
  })

  it('a destination folder that cannot be made (no write access there) is refused as unwritable, not as a file there, and nothing is written', async () => {
    switched()
    // The folder above refuses the new id's folder, as a read-only one would (EACCES); no ACL is changed here.
    const denying: CarryFs = { ...nodeCarryFs, mkdir: async (p) => { if (path.basename(p) === NEW) throw Object.assign(new Error('denied'), { code: 'EACCES' }); await nodeCarryFs.mkdir(p) } }
    expect(await carrySubagents(projects, FOLDER, OLD, NEW, denying)).toEqual({ done: 'refused', why: 'target-unwritable' })
    expect(there(NEW)).toBe(false)
    // The same for its subagents folder.
    const denyingSub: CarryFs = { ...nodeCarryFs, mkdir: async (p) => { if (path.basename(p) === 'subagents') throw Object.assign(new Error('denied'), { code: 'EPERM' }); await nodeCarryFs.mkdir(p) } }
    expect(await carrySubagents(projects, FOLDER, OLD, NEW, denyingSub)).toEqual({ done: 'refused', why: 'target-unwritable' })
    expect(filesUnder(path.join(project, NEW))).toEqual([])
  })

  it('a run still going at the switch is copied as it is: a journal whose last line is cut short, and a run folder holding only a state file', async () => {
    switched()
    const cut = '{"step":1,"result":"done"}\n{"step":2,"res'
    put(`${OLD}/subagents/workflows/wf-run-0002/journal.jsonl`, cut)
    put(`${OLD}/subagents/workflows/wf-run-0003/state.json`, '{"started":true}')
    const r = await carrySubagents(projects, FOLDER, OLD, NEW)
    expect(r).toEqual({ done: 'copied', files: 4, kept: 0, skipped: 0, failed: 0 })
    expect(read(`${NEW}/subagents/workflows/wf-run-0002/journal.jsonl`)).toBe(cut)
    expect(read(`${NEW}/subagents/workflows/wf-run-0003/state.json`)).toBe('{"started":true}')
    expect(read(`${NEW}/subagents/workflows/${RUN}/journal.jsonl`)).toBe(JOURNAL)
  })

  it('stops at its entry and byte bounds; what it copied stays', async () => {
    switched()
    for (let i = 0; i < 5; i++) put(`${OLD}/subagents/many/f${i}.jsonl`, 'x'.repeat(10))
    const byEntries = await carrySubagents(projects, FOLDER, OLD, NEW, undefined, { entries: 3, bytes: 1 << 20, depth: 16 })
    expect(byEntries).toMatchObject({ done: 'copied', stopped: 'entries' })
    fs.rmSync(path.join(project, NEW), { recursive: true, force: true })
    const byBytes = await carrySubagents(projects, FOLDER, OLD, NEW, undefined, { entries: 100, bytes: 25, depth: 16 })
    expect(byBytes).toMatchObject({ done: 'copied', stopped: 'bytes' })
    expect((byBytes as Extract<CarryOutcome, { done: 'copied' }>).files).toBeGreaterThan(0)
  })
})

describe('the names a report carries', () => {
  it('reads <projects>/<folder>/<id>.jsonl at either separator', () => {
    expect(transcriptNamed(`C:\\Users\\dev\\.claude\\projects\\${FOLDER}\\${NEW}.jsonl`)).toEqual({ projects: 'C:\\Users\\dev\\.claude\\projects', folder: FOLDER, id: NEW })
    expect(transcriptNamed(`/home/dev/.aicc/accounts/p1/projects/-home-dev-work/${NEW}.jsonl`)).toEqual({ projects: '/home/dev/.aicc/accounts/p1/projects', folder: '-home-dev-work', id: NEW })
  })
  it('anything else names nothing', () => {
    for (const odd of [undefined, 42, '', `${NEW}.jsonl`, `/p/${FOLDER}/${NEW}.json`, `/p/${FOLDER}/not-an-id.jsonl`, `/p/../${NEW}.jsonl`, `/p/.x/${NEW}.jsonl`, `/p/a b/${NEW}.jsonl`, `/p/${FOLDER}/${NEW}.jsonl${'x'.repeat(5000)}`]) {
      expect(transcriptNamed(odd), String(odd).slice(0, 60)).toBeNull()
    }
    expect(CONVERSATION_ID_RE.test(NEW) && PROJECT_FOLDER_RE.test(FOLDER)).toBe(true)
  })
})

describe('a tab\'s carry: armed by a switch that carried its conversation, run once at its new id', () => {
  const logs: string[] = []
  const carries = (): JournalCarries => new JournalCarries({ projectsRoot: () => projects, log: (m) => logs.push(m) })
  const report = (id: string, root = projects): string => path.join(root, FOLDER, `${id}.jsonl`)
  beforeEach(() => { logs.length = 0 })

  it('a switch with Carry conversation: the new id\'s report copies the journals, once', async () => {
    switched()
    const c = carries()
    c.launched('tab', { account: 'profile-a', resumes: OLD })
    expect(c.isArmed('tab')).toBe(false)
    c.launched('tab', { account: 'profile-b', resumes: OLD })
    expect(c.isArmed('tab')).toBe(true)
    // The carried id itself (its start's report) is not the new one: still armed.
    expect(c.reported('tab', report(OLD))).toBeNull()
    expect(c.isArmed('tab')).toBe(true)
    const r = await c.reported('tab', report(NEW))
    expect(r?.done).toBe('copied')
    expect(read(`${NEW}/subagents/workflows/${RUN}/journal.jsonl`)).toBe(JOURNAL)
    expect(c.isArmed('tab')).toBe(false)
    // A later /clear names another id: nothing more is copied.
    put(`${OTHER}.jsonl`, '{}\n')
    expect(c.reported('tab', report(OTHER))).toBeNull()
    expect(there(OTHER)).toBe(false)
    expect(logs.some((l) => l.includes(`${OLD} -> ${NEW}: copied 2 file(s)`))).toBe(true)
  })

  it('a first launch, a Restart on the same account, a switch that started a new conversation, and a launch that runs no Claude Code here arm nothing', async () => {
    switched()
    const c = carries()
    c.launched('tab', { account: 'profile-a', resumes: OLD })
    c.launched('tab', { account: 'profile-a', resumes: OLD })
    expect(c.isArmed('tab')).toBe(false)
    c.launched('tab', { account: 'profile-b', resumes: null })
    expect(c.isArmed('tab')).toBe(false)
    c.launched('tab', { account: '', resumes: 'not-a-conversation' })
    expect(c.isArmed('tab')).toBe(false)
    c.launched('tab', null)
    c.launched('tab', { account: 'profile-c', resumes: OLD })
    expect(c.isArmed('tab')).toBe(false)
    expect(c.reported('tab', report(NEW))).toBeNull()
    expect(there(NEW)).toBe(false)
  })

  it('this computer\'s own sign-in counts as an account: a switch to or from it arms the carry', () => {
    const c = carries()
    c.launched('tab', { account: '', resumes: OLD })
    c.launched('tab', { account: 'profile-b', resumes: OLD })
    expect(c.isArmed('tab')).toBe(true)
    c.launched('tab', { account: '', resumes: OLD })
    expect(c.isArmed('tab')).toBe(true)
  })

  it('a report from another projects folder copies nothing and keeps the carry for the real one', async () => {
    switched()
    const elsewhere = path.join(base, 'elsewhere', '.claude', 'projects')
    fs.mkdirSync(path.join(elsewhere, FOLDER, OLD, 'subagents'), { recursive: true })
    fs.writeFileSync(path.join(elsewhere, FOLDER, `${NEW}.jsonl`), '{}\n')
    const c = carries()
    c.launched('tab', { account: 'profile-a', resumes: OLD })
    c.launched('tab', { account: 'profile-b', resumes: OLD })
    expect(await c.reported('tab', report(NEW, elsewhere))).toEqual({ done: 'refused', why: 'outside-projects' })
    expect(filesUnder(path.join(elsewhere, FOLDER))).toEqual([`${NEW}.jsonl`])
    expect(c.isArmed('tab')).toBe(true)
    expect((await c.reported('tab', report(NEW)))?.done).toBe('copied')
  })

  it('a report before the new transcript is there keeps the carry; the next report copies', async () => {
    switched()
    fs.rmSync(path.join(project, `${NEW}.jsonl`))
    const c = carries()
    c.launched('tab', { account: 'profile-a', resumes: OLD })
    c.launched('tab', { account: 'profile-b', resumes: OLD })
    expect(await c.reported('tab', report(NEW))).toEqual({ done: 'waiting', why: 'no-transcript' })
    expect(c.isArmed('tab')).toBe(true)
    put(`${NEW}.jsonl`, '{}\n')
    expect((await c.reported('tab', report(NEW)))?.done).toBe('copied')
  })

  it('a session whose companion folder has nothing to carry is disarmed after its first report', async () => {
    put(`${NEW}.jsonl`, '{}\n')
    const c = carries()
    c.launched('tab', { account: 'profile-a', resumes: OLD })
    c.launched('tab', { account: 'profile-b', resumes: OLD })
    expect(await c.reported('tab', report(NEW))).toEqual({ done: 'nothing', why: 'no-companion-folder' })
    expect(c.isArmed('tab')).toBe(false)
  })

  it('one report at a time: a burst while the copy runs starts no second copy', async () => {
    switched()
    const c = carries()
    c.launched('tab', { account: 'profile-a', resumes: OLD })
    c.launched('tab', { account: 'profile-b', resumes: OLD })
    const first = c.reported('tab', report(NEW))
    expect(first).not.toBeNull()
    expect(c.reported('tab', report(NEW))).toBeNull()
    expect((await first)?.done).toBe('copied')
  })

  it('a closed tab forgets its carry and its account; a later launch is a first launch', () => {
    const c = carries()
    c.launched('tab', { account: 'profile-a', resumes: OLD })
    c.launched('tab', { account: 'profile-b', resumes: OLD })
    c.forget('tab')
    expect(c.isArmed('tab')).toBe(false)
    c.launched('tab', { account: 'profile-c', resumes: OLD })
    expect(c.isArmed('tab')).toBe(false)
  })

  /** The tab on account A with conversation OLD, reported, then switched to B carrying it. */
  function switchedTab(c: JournalCarries): void {
    c.launched('tab', { account: 'profile-a', resumes: null })
    expect(c.reported('tab', report(OLD))).toBeNull()
    c.launched('tab', { account: 'profile-b', resumes: OLD })
    expect(c.isArmed('tab')).toBe(true)
  }

  it('Switch back after Claude Code\'s question was answered with Exit arms nothing: a /clear after it copies nothing', () => {
    switched()
    put(`${OTHER}.jsonl`, '{}\n')
    const c = carries()
    switchedTab(c)
    // Its start on B may name the carried id before the question; the answer is Exit, so no new id comes.
    expect(c.reported('tab', report(OLD))).toBeNull()
    // Switch back: a launch on the account the conversation last ran on, resuming it.
    c.launched('tab', { account: 'profile-a', resumes: OLD })
    expect(c.isArmed('tab')).toBe(false)
    expect(c.reported('tab', report(OLD))).toBeNull()
    // A /clear: another id, with its transcript there.
    expect(c.reported('tab', report(OTHER))).toBeNull()
    expect(there(OTHER)).toBe(false)
  })

  it('a session that stayed on the carried id (a prompt while it is on it) is disarmed: a /clear after it copies nothing, and it runs on the new account now', () => {
    switched()
    put(`${OTHER}.jsonl`, '{}\n')
    const c = carries()
    switchedTab(c)
    expect(c.reported('tab', report(OLD))).toBeNull()
    c.prompted('tab')
    expect(c.isArmed('tab')).toBe(false)
    expect(logs.some((l) => l.includes(`[journals] tab: stayed on conversation ${OLD} after the switch; nothing to carry`))).toBe(true)
    expect(c.reported('tab', report(OTHER))).toBeNull()
    expect(there(OTHER)).toBe(false)
    // It ran on B: a Restart there arms nothing.
    c.launched('tab', { account: 'profile-b', resumes: OTHER })
    expect(c.isArmed('tab')).toBe(false)
  })

  it('a prompt before the switched session reported anything, or on its new id, disarms nothing', async () => {
    switched()
    fs.rmSync(path.join(project, `${NEW}.jsonl`))
    const c = carries()
    switchedTab(c)
    c.prompted('tab')
    expect(c.isArmed('tab')).toBe(true)
    expect(await c.reported('tab', report(NEW))).toEqual({ done: 'waiting', why: 'no-transcript' })
    c.prompted('tab')
    expect(c.isArmed('tab')).toBe(true)
    put(`${NEW}.jsonl`, '{}\n')
    expect((await c.reported('tab', report(NEW)))?.done).toBe('copied')
  })

  it('a Restart on the new account before its new id arrives keeps the carry: the conversation has not run there yet', async () => {
    switched()
    const c = carries()
    switchedTab(c)
    c.launched('tab', { account: 'profile-b', resumes: OLD })
    expect(c.isArmed('tab')).toBe(true)
    expect((await c.reported('tab', report(NEW)))?.done).toBe('copied')
  })

  it('a carry that waits is checked at most CARRY_CHECKS times, then gives up; the wait is logged once, the giving up once', async () => {
    switched()
    fs.rmSync(path.join(project, `${NEW}.jsonl`))
    const c = carries()
    switchedTab(c)
    for (let i = 0; i < CARRY_CHECKS; i++) expect(await c.reported('tab', report(NEW)), `check ${i + 1}`).toEqual({ done: 'waiting', why: 'no-transcript' })
    expect(c.isArmed('tab')).toBe(false)
    expect(c.reported('tab', report(NEW))).toBeNull()
    const waits = logs.filter((l) => l.includes(`${OLD} -> ${NEW}: waiting (no-transcript)`))
    expect(waits).toHaveLength(2)
    expect(waits[1]).toContain(`gave up after ${CARRY_CHECKS} checks`)
  })

  it('a projects folder a report was refused from is not checked again; the refusal is logged once', async () => {
    switched()
    const elsewhere = path.join(base, 'elsewhere', '.claude', 'projects')
    fs.mkdirSync(path.join(elsewhere, FOLDER), { recursive: true })
    let reads = 0
    const counting: CarryFs = { ...nodeCarryFs, realpath: (p) => { reads++; return nodeCarryFs.realpath(p) } }
    const c = new JournalCarries({ projectsRoot: () => projects, fs: counting, log: (m) => logs.push(m) })
    switchedTab(c)
    expect(await c.reported('tab', report(NEW, elsewhere))).toEqual({ done: 'refused', why: 'outside-projects' })
    const after = reads
    expect(after).toBeGreaterThan(0)
    expect(c.reported('tab', report(NEW, elsewhere))).toBeNull()
    expect(reads).toBe(after)
    expect(logs.filter((l) => l.includes('refused (outside-projects)'))).toHaveLength(1)
    expect((await c.reported('tab', report(NEW)))?.done).toBe('copied')
  })
})

describe('this computer\'s carries, through its doors, write to the main log', () => {
  const report = (id: string): string => path.join(projects, FOLDER, `${id}.jsonl`)
  /** Waits for a log line (the doors do not hand back the copy's promise). */
  async function line(part: string): Promise<void> {
    const start = Date.now()
    while (!logged.some((l) => l.includes(part))) {
      if (Date.now() - start > 5000) throw new Error(`no log line with ${part}: ${logged.join(' | ')}`)
      await new Promise((r) => setTimeout(r, 10))
    }
  }
  beforeEach(() => { logged.length = 0 })
  afterEach(() => { _setLocalJournalCarriesForTest(null) })

  it('the arm, a first wait, the copy and a close, by makeLocalJournalCarries', async () => {
    switched()
    fs.rmSync(path.join(project, `${NEW}.jsonl`))
    _setLocalJournalCarriesForTest(makeLocalJournalCarries(() => projects))
    CLAUDE_SWITCH_CARRY.launched('tab', { account: 'profile-a', resumes: null })
    CLAUDE_SWITCH_CARRY.reported('tab', report(OLD))
    CLAUDE_SWITCH_CARRY.launched('tab', { account: 'profile-b', resumes: OLD })
    expect(logged).toContain(`[journals] tab: switched account on conversation ${OLD}; its workflow journals go under the new id it reports`)
    CLAUDE_SWITCH_CARRY.reported('tab', report(NEW))
    await line(`[journals] tab: ${OLD} -> ${NEW}: waiting (no-transcript)`)
    put(`${NEW}.jsonl`, '{}\n')
    CLAUDE_SWITCH_CARRY.reported('tab', report(NEW))
    await line(`[journals] tab: ${OLD} -> ${NEW}: copied 2 file(s), kept 0 already there`)
    expect(read(`${NEW}/subagents/workflows/${RUN}/journal.jsonl`)).toBe(JOURNAL)
    // A close forgets the tab: launched again on another account it arms nothing.
    CLAUDE_SWITCH_CARRY.forget('tab')
    logged.length = 0
    CLAUDE_SWITCH_CARRY.launched('tab', { account: 'profile-c', resumes: NEW })
    expect(logged).toEqual([])
  })

  it('a prompt on the carried id, by its door', () => {
    _setLocalJournalCarriesForTest(makeLocalJournalCarries(() => projects))
    CLAUDE_SWITCH_CARRY.launched('tab', { account: 'profile-a', resumes: null })
    CLAUDE_SWITCH_CARRY.reported('tab', report(OLD))
    CLAUDE_SWITCH_CARRY.launched('tab', { account: 'profile-b', resumes: OLD })
    CLAUDE_SWITCH_CARRY.reported('tab', report(OLD))
    claudeCarryPrompted('tab')
    expect(logged).toContain(`[journals] tab: stayed on conversation ${OLD} after the switch; nothing to carry`)
  })

  it('a prompt reaches the carries\' prompt once, and until it does a switched session is still armed (the lifecycle\'s hook door that hears it is pinned in switch-carry.test.ts)', () => {
    const c = makeLocalJournalCarries(() => projects)
    const heard = vi.spyOn(c, 'prompted')
    _setLocalJournalCarriesForTest(c)
    CLAUDE_SWITCH_CARRY.launched('tab', { account: 'profile-a', resumes: null })
    CLAUDE_SWITCH_CARRY.reported('tab', report(OLD))
    CLAUDE_SWITCH_CARRY.launched('tab', { account: 'profile-b', resumes: OLD })
    CLAUDE_SWITCH_CARRY.reported('tab', report(OLD))
    expect(logged.filter((l) => l.includes('stayed on conversation'))).toEqual([])
    expect(heard).not.toHaveBeenCalled()
    claudeCarryPrompted('tab')
    expect(heard).toHaveBeenCalledTimes(1)
    expect(logged.filter((l) => l.includes('stayed on conversation'))).toEqual([`[journals] tab: stayed on conversation ${OLD} after the switch; nothing to carry`])
  })
})

describe('the wiring on this computer', () => {
  const src = (p: string): string => fs.readFileSync(path.join(__dirname, '..', '..', '..', p), 'utf8')
  it('every local launch tells the carry its account and resumed conversation (none for a launch that runs no Claude Code here)', () => {
    expect(src('src/main/sessions/launch-bindings.ts')).toContain("carryLaunched(sessionId, claudeRunProvider ? { provider: runProvider, account: resolvedProfileId ?? '', resumes: resumeUuidForBind } : null)")
  })
  it('the hooks\' transcript reports for a Claude Code session reach it, beside the binder', () => {
    const index = src('src/main/index.ts')
    const at = index.indexOf('routeHookTranscriptPath(sessionId, path, {')
    expect(at).toBeGreaterThan(0)
    expect(index.slice(at, at + 400)).toContain('carryTranscriptReported(sid, p)')
  })
  it('a close (not a Restart) forgets the tab\'s carry', () => {
    expect(src('src/main/ipc/pty-handlers.ts')).toContain("if (reason !== 'restart' && typeof sessionId === 'string') carryForgotten(sessionId)")
  })
  it('the hooks\' prompts reach it (a session that stayed on the carried id): the package\'s lifecycle hears them, and main subscribes to the hooks no more for it', () => {
    expect(src('src/main/providers/claude/lifecycle.ts')).toMatch(/switchCarry: CLAUDE_SWITCH_CARRY,\s*(?:\/\/[^\n]*\n\s*)*hookEvent: \(e\) => \{ if \(e\.event === 'UserPromptSubmit' && typeof e\.sessionId === 'string'\) claudeCarryPrompted\(e\.sessionId\) \},/)
    expect(src('src/main/index.ts')).not.toMatch(/JournalCarries/)
  })
  it('the doors\' carries are built with the main log (makeLocalJournalCarries, tested above), on the shared projects folder; the rules\' module imports no logger', () => {
    expect(src('src/main/sessions/carried-journals.ts')).not.toMatch(/from '\.\.\/debug-logger'|logInfo/)
    const code = src('src/main/providers/claude/journal-carries.ts')
    expect(code).toContain('local ??= makeLocalJournalCarries()')
    expect(code).toMatch(/export function makeLocalJournalCarries\(projectsRoot: \(\) => string = \(\) => path\.join\(os\.homedir\(\), '\.claude', 'projects'\)\): JournalCarries \{\s*return new JournalCarries\(\{ projectsRoot, log: \(m\) => logInfo\(m\) \}\)/)
    expect(code).toContain("import { logInfo } from '../../debug-logger'")
    expect(code).not.toMatch(/session-signals/)
  })
})
