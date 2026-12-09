/**
 * aicc_planning#570 (beta.33 lane V5): a Switch Account that carries the
 * conversation keeps the conversation's workflow journals resumable on this
 * computer. Claude Code goes on under a new id after the switch, and a
 * workflow resume looks only under `<new id>/subagents/workflows/`, so the
 * old companion folder's `subagents/` is copied there once the new id is
 * reported (src/main/sessions/carried-journals.ts).
 *
 * Every case runs on a temporary projects tree (os.tmpdir() is the test
 * worker's own root, tests/helpers/test-tmp.ts), never a real profile.
 *
 * Mutants this must catch: a copy that replaces a file already there; a copy
 * before the new transcript is there; an id or a folder name of any shape
 * taken; a link in the source followed; a link at the destination written
 * through; a carry armed with no account change, or with no conversation
 * resumed; a report from another projects folder taken; a second report
 * copying again; a closed tab's carry kept; the wiring dropped from the
 * launch, the hook route or the close.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { carrySubagents, JournalCarries, transcriptNamed, CONVERSATION_ID_RE, PROJECT_FOLDER_RE, type CarryOutcome } from '../../../src/main/sessions/carried-journals'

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
})

describe('the wiring on this computer', () => {
  const src = (p: string): string => fs.readFileSync(path.join(__dirname, '..', '..', '..', p), 'utf8')
  it('every local launch tells the carry its account and resumed conversation (none for a launch that runs no Claude Code here)', () => {
    expect(src('src/main/sessions/launch-bindings.ts')).toContain("noteLocalClaudeLaunch(sessionId, claudeRunProvider ? { account: resolvedProfileId ?? '', resumes: resumeUuidForBind } : null)")
  })
  it('the hooks\' transcript reports for a Claude Code session reach it, beside the binder', () => {
    const index = src('src/main/index.ts')
    const at = index.indexOf('routeHookTranscriptPath(sessionId, path, {')
    expect(at).toBeGreaterThan(0)
    expect(index.slice(at, at + 400)).toContain('noteLocalClaudeTranscript(sid, p)')
  })
  it('a close (not a Restart) forgets the tab\'s carry', () => {
    expect(src('src/main/ipc/pty-handlers.ts')).toContain("if (reason !== 'restart' && typeof sessionId === 'string') forgetLocalClaudeCarry(sessionId)")
  })
})
