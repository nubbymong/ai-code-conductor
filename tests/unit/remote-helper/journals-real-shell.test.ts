// HOST QUARANTINE: starts real processes (/bin/sh running the journals script; on Windows powershell.exe running its loaded text) in temporary homes, makes links and junctions there, and makes a device folder in the account's local application data folder. [CI] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * beta.33 lane V5: the `journals` script on a real sh and
 * on the real powershell.exe, as a machine runs it after a Switch Account
 * that carried a conversation (remote-helper/journals.ts):
 *
 * - the old id's `subagents/` lands under `<new id>/subagents/`, the workflow
 *   journal at `workflows/<run>/journal.jsonl`;
 * - a file already there is kept, never replaced;
 * - each file is written under a temporary name and given its own only when
 *   whole: none is left after a copy, and one an earlier exec left (cut off
 *   mid-copy) is neither counted as kept nor removed;
 * - a destination folder that cannot be made is refused as unwritable (sh);
 * - nothing is written until `<new id>.jsonl` is there (`waiting`);
 * - a missing project folder, companion folder or `subagents/` copies nothing;
 * - a link (a junction on Windows) in the source is not followed, one in the
 *   destination is never written through, and a destination folder that is
 *   a link is refused: nothing is ever written outside the projects folder;
 * - a name with a space is not copied; values of another shape are refused
 *   by the script itself (the app refuses them before ssh starts).
 *
 * On a POSIX system each home is a new folder in the CI runner's own temp
 * folder (RUNNER_TEMP: the scripts refuse a home under a folder its group or
 * others may write, as sweep-earlier-helpers-sh.test.ts says), and the run
 * has only HOME and PATH. On Windows the script finds the profile folder by
 * .NET, so its text runs with that one call swapped for a throwaway folder
 * beside the local application data folder (as windows-scripts-real-ps.test.ts
 * runs the account scripts), and the loader's `J` is that text's hash; every
 * other line is the app's.
 *
 * Each system's block is registered on that system only (a plain `if` around
 * its describe, never a skip condition), as session-folder-real-shell.test.ts
 * does. A run then holds no skipped row, and scripts/ci/vitest-ran.mjs, which
 * fails unless every row passed, counts a skipped one as not passed: the
 * Linux and Mac legs of the remote helper e2e jobs run this file for the sh
 * block (ci.yml), and a leg that left the Windows block skipped would fail.
 * On a POSIX system a missing RUNNER_TEMP is an error at load, never a skip:
 * a run that made no home would otherwise say nothing about the script.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawn, spawnSync } from 'child_process'
import { randomBytes } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { windowsCommandOf, windowsLoadedHash, windowsLoadedText, windowsScriptSpec, windowsScriptText, windowsUploadLines } from '../../../src/main/remote-helper/scripts-windows'

const WIN = process.platform === 'win32'
const POSIX = !WIN && fs.existsSync('/bin/sh')
/** Where the POSIX test homes go: the CI runner's own temp folder. */
const BASE = process.env.RUNNER_TEMP || ''
if (POSIX && !BASE) throw new Error('RUNNER_TEMP is needed: the journals script\'s tests make their homes there, and a run with none would say nothing about the script')

const OLD = '7399b534-0d3c-4b55-9f2a-0123456789ab'
const NEW = '8043ebbf-1e2d-4c3b-8a79-ba9876543210'
const FOLDER = '-home-dev-work'
const RUN = 'wf_run-0001'
const DID = randomBytes(16).toString('hex')
const INSTALL = randomBytes(16).toString('hex')
const nonce = (): string => randomBytes(16).toString('hex')

/** The script's result lines, as `key value`, and its end. */
function answerOf(stdout: string, n: string): { values: Map<string, string>; end: string | undefined } {
  const values = new Map<string, string>()
  let end: string | undefined
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.startsWith(`AICC-RESULT ${n} `)) continue
    const rest = line.slice(`AICC-RESULT ${n} `.length)
    const at = rest.indexOf(' ')
    const k = at < 0 ? rest : rest.slice(0, at)
    const v = at < 0 ? '' : rest.slice(at + 1)
    if (k === 'end') { end = v; break }
    if (!values.has(k)) values.set(k, v)
  }
  return { values, end }
}

/** Every regular file under `dir`, relative with `/`, sorted; a link is neither walked nor listed. */
function filesUnder(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string, rel: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) walk(path.join(d, e.name), r)
      else if (e.isFile()) out.push(r)
    }
  }
  if (fs.existsSync(dir)) walk(dir, '')
  return out.sort()
}

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

/** A projects folder as Claude Code leaves it after the switch: the old id's
 *  companion folder with a workflow journal and an agent's transcript, the
 *  new id's transcript. */
function conversation(projects: string, opts: { transcript?: boolean; companion?: boolean; subagents?: boolean } = {}): string {
  const project = path.join(projects, FOLDER)
  fs.mkdirSync(project, { recursive: true })
  if (opts.transcript !== false) write(path.join(project, `${NEW}.jsonl`), '{"type":"user"}\n')
  write(path.join(project, `${OLD}.jsonl`), '{"type":"user"}\n')
  if (opts.companion !== false) {
    fs.mkdirSync(path.join(project, OLD), { recursive: true })
    if (opts.subagents !== false) {
      write(path.join(project, OLD, 'subagents', 'workflows', RUN, 'journal.jsonl'), '{"step":1}\n{"step":2}\n')
      write(path.join(project, OLD, 'subagents', 'agent-a1.jsonl'), '{"agent":"a1"}\n')
    }
  }
  return project
}

if (POSIX) describe('the journals script on a real sh', () => {
  let root = ''
  let k = 0
  beforeAll(() => { root = fs.mkdtempSync(path.join(BASE, 'aicc-journals-sh-')) })
  afterAll(() => { if (BASE && root.startsWith(path.join(BASE, 'aicc-journals-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  /** A home this install's device folder is in, and its projects folder. */
  function home(): { h: string; projects: string; away: string } {
    const h = path.join(root, `h${k++}`)
    const device = path.join(h, '.aicc', DID)
    for (const d of [h, path.join(h, '.aicc'), device]) { fs.mkdirSync(d, { recursive: true }); fs.chmodSync(d, 0o700) }
    fs.writeFileSync(path.join(device, 'owner'), `aicc-owner 1 ${DID} ${INSTALL}\n`)
    const projects = path.join(h, '.claude', 'projects')
    fs.mkdirSync(projects, { recursive: true })
    const away = path.join(root, `away${k}`)
    fs.mkdirSync(away)
    return { h, projects, away }
  }

  function run(h: string, values: { home?: string; folder?: string; from?: string; to?: string } = {}) {
    const n = nonce()
    // The working folder is the test home, never the checkout: the home guard (tests/helpers/home-guard-core.mjs)
    // resolves a relative value (`..`, `../<id>`: the refused shapes below) against it, and from the checkout
    // `..` is the runner's work folder, in a real home, so the spawn was refused. From a home in RUNNER_TEMP it
    // is that run's own folder, in a temp area. The script reads no relative path.
    const r = spawnSync('/bin/sh', ['-c', scriptText('journals'), 'aicc', n, DID, INSTALL, values.home ?? '.claude', values.folder ?? FOLDER, values.from ?? OLD, values.to ?? NEW], {
      cwd: h, env: { HOME: h, PATH: process.env.PATH || '/usr/bin:/bin' }, input: '', encoding: 'utf8', timeout: 30_000,
    })
    const said = `exit ${r.status}\n--- stdout\n${r.stdout}\n--- stderr\n${r.stderr}`
    return { ...answerOf(r.stdout ?? '', n), said, code: r.status }
  }

  it('copies the old id\'s subagents/ under the new id: the workflow journal lands at workflows/<run>/journal.jsonl, the user\'s own (umask 077)', () => {
    const { h, projects } = home()
    const project = conversation(projects)
    const r = run(h)
    expect(r.end, r.said).toBe('ok')
    expect(r.values.get('carried'), r.said).toBe('copied')
    expect([r.values.get('files'), r.values.get('kept'), r.values.get('skipped'), r.values.get('failed')], r.said).toEqual(['2', '0', '0', '0'])
    expect(filesUnder(path.join(project, NEW))).toEqual(['subagents/agent-a1.jsonl', `subagents/workflows/${RUN}/journal.jsonl`])
    const journal = path.join(project, NEW, 'subagents', 'workflows', RUN, 'journal.jsonl')
    expect(fs.readFileSync(journal, 'utf8')).toBe('{"step":1}\n{"step":2}\n')
    expect(fs.statSync(journal).mode & 0o077).toBe(0)
    expect(fs.statSync(path.join(project, NEW, 'subagents', 'workflows')).mode & 0o077).toBe(0)
    // The source is as it was.
    expect(filesUnder(path.join(project, OLD))).toEqual(['subagents/agent-a1.jsonl', `subagents/workflows/${RUN}/journal.jsonl`])
  })

  it('a file already there is kept, never replaced; a second run copies nothing new', () => {
    const { h, projects } = home()
    const project = conversation(projects)
    write(path.join(project, NEW, 'subagents', 'agent-a1.jsonl'), 'the new session\'s own\n')
    const r = run(h)
    expect(r.values.get('carried'), r.said).toBe('copied')
    expect([r.values.get('files'), r.values.get('kept')], r.said).toEqual(['1', '1'])
    expect(fs.readFileSync(path.join(project, NEW, 'subagents', 'agent-a1.jsonl'), 'utf8')).toBe('the new session\'s own\n')
    const again = run(h)
    expect([again.values.get('files'), again.values.get('kept')], again.said).toEqual(['0', '2'])
  })

  it('a temporary file an earlier exec left (cut off mid-copy) is not counted as kept: the file is copied whole beside it, which stays as it was', () => {
    const { h, projects } = home()
    const project = conversation(projects)
    const left = `agent-a1.jsonl.aicc-${'f'.repeat(32)}`
    write(path.join(project, NEW, 'subagents', left), '{"age')
    const r = run(h)
    expect(r.values.get('carried'), r.said).toBe('copied')
    expect([r.values.get('files'), r.values.get('kept'), r.values.get('failed')], r.said).toEqual(['2', '0', '0'])
    expect(fs.readFileSync(path.join(project, NEW, 'subagents', 'agent-a1.jsonl'), 'utf8')).toBe('{"agent":"a1"}\n')
    expect(fs.readFileSync(path.join(project, NEW, 'subagents', left), 'utf8')).toBe('{"age')
    // This exec left no temporary file of its own.
    expect(filesUnder(path.join(project, NEW))).toEqual(['subagents/agent-a1.jsonl', `subagents/${left}`, `subagents/workflows/${RUN}/journal.jsonl`])
  })

  it('a destination folder that cannot be made is refused as unwritable, and nothing is written', () => {
    // A folder the runner's user may not write to; root writes anywhere, so there is nothing to refuse.
    if (process.getuid?.() === 0) return
    const { h, projects } = home()
    const project = conversation(projects)
    fs.chmodSync(project, 0o500)
    try {
      const r = run(h)
      expect(r.end, r.said).toBe('refused target-unwritable')
      expect(fs.existsSync(path.join(project, NEW))).toBe(false)
    } finally {
      fs.chmodSync(project, 0o700)
    }
  })

  it('nothing is written until the new id\'s transcript is there; a missing project, companion or subagents/ folder copies nothing', () => {
    const a = home()
    const project = conversation(a.projects, { transcript: false })
    const w = run(a.h)
    expect([w.end, w.values.get('carried')], w.said).toEqual(['ok', 'waiting'])
    expect(fs.existsSync(path.join(project, NEW))).toBe(false)
    const b = home()
    const none = run(b.h)
    expect([none.values.get('carried'), none.values.get('why')], none.said).toEqual(['nothing', 'no-project-folder'])
    const c = home()
    const p2 = conversation(c.projects, { companion: false })
    const nc = run(c.h)
    expect([nc.values.get('carried'), nc.values.get('why')], nc.said).toEqual(['nothing', 'no-companion-folder'])
    expect(fs.existsSync(path.join(p2, NEW))).toBe(false)
    const d = home()
    conversation(d.projects, { subagents: false })
    const ns = run(d.h)
    expect([ns.values.get('carried'), ns.values.get('why')], ns.said).toEqual(['nothing', 'no-subagents'])
    const e = home()
    fs.rmSync(e.projects, { recursive: true })
    const np = run(e.h)
    expect([np.values.get('carried'), np.values.get('why')], np.said).toEqual(['nothing', 'no-projects-folder'])
  })

  it('a link in the source is not followed; a link in the destination is never written through; nothing lands outside', () => {
    const { h, projects, away } = home()
    const project = conversation(projects)
    write(path.join(away, 'secret.txt'), 'outside\n')
    fs.symlinkSync(path.join(away, 'secret.txt'), path.join(project, OLD, 'subagents', 'linked.jsonl'))
    fs.symlinkSync(away, path.join(project, OLD, 'subagents', 'linkdir'))
    // The destination's workflows/ is a link to a folder outside.
    fs.mkdirSync(path.join(project, NEW, 'subagents'), { recursive: true })
    const outside = path.join(away, 'out')
    fs.mkdirSync(outside)
    fs.symlinkSync(outside, path.join(project, NEW, 'subagents', 'workflows'))
    const r = run(h)
    expect(r.values.get('carried'), r.said).toBe('copied')
    expect(filesUnder(outside)).toEqual([])
    expect(filesUnder(path.join(project, NEW))).toEqual(['subagents/agent-a1.jsonl'])
    expect(fs.lstatSync(path.join(project, NEW, 'subagents', 'workflows')).isSymbolicLink()).toBe(true)
    expect(Number(r.values.get('skipped')), r.said).toBeGreaterThanOrEqual(3)
  })

  it('a destination folder that is a link is refused, and nothing is written there', () => {
    const { h, projects, away } = home()
    const project = conversation(projects)
    fs.symlinkSync(away, path.join(project, NEW))
    const r = run(h)
    expect(r.end, r.said).toBe('refused target-not-a-folder')
    expect(filesUnder(away)).toEqual([])
  })

  it('a name with a space is not copied; values of another shape are refused by the script itself', () => {
    const { h, projects } = home()
    const project = conversation(projects)
    write(path.join(project, OLD, 'subagents', 'odd name.jsonl'), 'x\n')
    const r = run(h)
    expect(filesUnder(path.join(project, NEW))).not.toContain('subagents/odd name.jsonl')
    expect(Number(r.values.get('skipped')), r.said).toBeGreaterThanOrEqual(1)
    for (const [values, word] of [
      [{ folder: '..' }, 'bad-folder'], [{ folder: '.claude' }, 'bad-folder'], [{ folder: 'a/b' }, 'bad-folder'],
      [{ from: `../${OLD.slice(3)}` }, 'bad-id'], [{ to: 'x' }, 'bad-id'], [{ to: OLD.toUpperCase() }, 'same-id'], [{ home: '..' }, 'bad-home-folder'],
    ] as const) {
      const bad = run(h, values)
      expect(bad.end, `${JSON.stringify(values)}\n${bad.said}`).toBe(`refused ${word}`)
    }
  })
})

if (WIN) describe('the journals script under the real powershell.exe', () => {
  const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const PROFILE_CALL = '[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)'
  let B = ''
  let A = ''
  let madeB = false
  let SBX = ''
  let k = 0
  const junctions: string[] = []

  beforeAll(() => {
    const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', '[Environment]::GetFolderPath(28)'], { encoding: 'utf8', windowsHide: true })
    const local = r.stdout.trim()
    if (!local) throw new Error(`the local application data folder did not read: ${r.stderr}`)
    B = path.join(local, 'aicc')
    madeB = !fs.existsSync(B)
    A = path.join(B, DID)
    fs.mkdirSync(A, { recursive: true })
    fs.writeFileSync(path.join(A, 'owner'), `aicc-owner 1 ${DID} ${INSTALL}`)
    SBX = path.join(local, `aicc-jr-${randomBytes(4).toString('hex')}`)
    fs.mkdirSync(SBX)
  })

  afterAll(() => {
    // Each junction first, as a link (never what it leads to), then the folders.
    for (const j of junctions) { try { fs.rmdirSync(j) } catch { /* gone */ } }
    for (const p of [A, SBX]) if (p) fs.rmSync(p, { recursive: true, force: true })
    if (madeB && B && fs.existsSync(B) && fs.readdirSync(B).length === 0) fs.rmdirSync(B)
  })

  const junction = (target: string, at: string): void => { fs.symlinkSync(target, at, 'junction'); junctions.push(at) }
  /** Whether a folder or one above it, up to its drive, is a link or a junction (the script's AiccLk). */
  const throughLink = (p: string): boolean => {
    for (let q = p; q.length > 3; q = path.dirname(q)) { try { if (fs.lstatSync(q).isSymbolicLink()) return true } catch { /* not there */ } }
    return false
  }

  /** A profile folder of its own in the sandbox, its projects folder, and a folder outside it. */
  function profile(): { h: string; projects: string; away: string } {
    const h = path.join(SBX, `p${k++}`)
    const projects = path.join(h, '.claude', 'projects')
    fs.mkdirSync(projects, { recursive: true })
    const away = path.join(SBX, `away${k}`)
    fs.mkdirSync(away)
    return { h, projects, away }
  }

  function run(h: string): Promise<{ values: Map<string, string>; end: string | undefined; said: string }> {
    const n = nonce()
    const values = [n, DID, INSTALL, '.claude', FOLDER, OLD, NEW]
    const text = windowsLoadedText('journals', windowsScriptSpec('journals'), values)
    expect(text).toContain(PROFILE_CALL)
    const swapped = text.split(PROFILE_CALL).join(`'${h}'`)
    const loader = windowsScriptText('journals', values).replace(/\$J = '[0-9a-f]{64}'/, `$J = '${windowsLoadedHash(swapped)}'`)
    const args = windowsCommandOf(loader).slice('powershell.exe '.length).split(' ')
    return new Promise((resolve, reject) => {
      const child = spawn(POWERSHELL, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
      const out: Buffer[] = []
      const err: Buffer[] = []
      child.stdout.on('data', (b: Buffer) => out.push(b))
      child.stderr.on('data', (b: Buffer) => err.push(b))
      child.on('error', reject)
      child.on('close', (code) => {
        const stdout = Buffer.concat(out).toString('utf8')
        resolve({ ...answerOf(stdout, n), said: `exit ${code}\n--- stdout\n${stdout}\n--- stderr\n${Buffer.concat(err).toString('utf8')}` })
      })
      child.stdin.on('error', () => {})
      child.stdin.end(windowsUploadLines(Buffer.from(swapped, 'ascii')))
    })
  }

  it('copies the old id\'s subagents\\ under the new id; a file already there is kept; a second run copies nothing new', async () => {
    const { h, projects } = profile()
    const project = conversation(projects)
    const r = await run(h)
    if (throughLink(project)) { expect(r.end, r.said).toBe('refused outside-projects'); return }
    expect(r.end, r.said).toBe('ok')
    expect([r.values.get('carried'), r.values.get('files'), r.values.get('kept'), r.values.get('failed')], r.said).toEqual(['copied', '2', '0', '0'])
    expect(filesUnder(path.join(project, NEW))).toEqual(['subagents/agent-a1.jsonl', `subagents/workflows/${RUN}/journal.jsonl`])
    expect(fs.readFileSync(path.join(project, NEW, 'subagents', 'workflows', RUN, 'journal.jsonl'), 'utf8')).toBe('{"step":1}\n{"step":2}\n')
    fs.writeFileSync(path.join(project, NEW, 'subagents', 'agent-a1.jsonl'), 'the new session\'s own\n')
    const again = await run(h)
    expect([again.values.get('files'), again.values.get('kept')], again.said).toEqual(['0', '2'])
    expect(fs.readFileSync(path.join(project, NEW, 'subagents', 'agent-a1.jsonl'), 'utf8')).toBe('the new session\'s own\n')
  }, 120_000)

  it('a temporary file an earlier exec left (cut off mid-copy) is not counted as kept: the file is copied whole beside it, which stays as it was', async () => {
    const { h, projects } = profile()
    const project = conversation(projects)
    const left = `agent-a1.jsonl.aicc-${'f'.repeat(32)}`
    write(path.join(project, NEW, 'subagents', left), '{"age')
    const r = await run(h)
    if (throughLink(project)) { expect(r.end, r.said).toBe('refused outside-projects'); return }
    expect([r.values.get('carried'), r.values.get('files'), r.values.get('kept'), r.values.get('failed')], r.said).toEqual(['copied', '2', '0', '0'])
    expect(fs.readFileSync(path.join(project, NEW, 'subagents', 'agent-a1.jsonl'), 'utf8')).toBe('{"agent":"a1"}\n')
    expect(fs.readFileSync(path.join(project, NEW, 'subagents', left), 'utf8')).toBe('{"age')
    expect(filesUnder(path.join(project, NEW))).toEqual(['subagents/agent-a1.jsonl', `subagents/${left}`, `subagents/workflows/${RUN}/journal.jsonl`])
  }, 120_000)

  it('nothing is written until the new id\'s transcript is there; a missing companion or subagents\\ folder copies nothing', async () => {
    const a = profile()
    const project = conversation(a.projects, { transcript: false })
    const w = await run(a.h)
    if (throughLink(project)) { expect(w.end, w.said).toBe('refused outside-projects'); return }
    expect([w.end, w.values.get('carried')], w.said).toEqual(['ok', 'waiting'])
    expect(fs.existsSync(path.join(project, NEW))).toBe(false)
    const c = profile()
    const p2 = conversation(c.projects, { companion: false })
    const nc = await run(c.h)
    expect([nc.values.get('carried'), nc.values.get('why')], nc.said).toEqual(['nothing', 'no-companion-folder'])
    expect(fs.existsSync(path.join(p2, NEW))).toBe(false)
    const d = profile()
    conversation(d.projects, { subagents: false })
    const ns = await run(d.h)
    expect([ns.values.get('carried'), ns.values.get('why')], ns.said).toEqual(['nothing', 'no-subagents'])
  }, 120_000)

  it('a junction in the source is not entered; one in the destination is never written through; a destination folder that is a junction is refused', async () => {
    const { h, projects, away } = profile()
    const project = conversation(projects)
    write(path.join(away, 'secret.txt'), 'outside\n')
    junction(away, path.join(project, OLD, 'subagents', 'linkdir'))
    fs.mkdirSync(path.join(project, NEW, 'subagents'), { recursive: true })
    const outside = path.join(away, 'out')
    fs.mkdirSync(outside)
    junction(outside, path.join(project, NEW, 'subagents', 'workflows'))
    const r = await run(h)
    if (throughLink(project)) { expect(r.end, r.said).toBe('refused outside-projects'); return }
    expect(r.values.get('carried'), r.said).toBe('copied')
    expect(filesUnder(outside)).toEqual([])
    expect(filesUnder(path.join(project, NEW))).toEqual(['subagents/agent-a1.jsonl'])
    expect(Number(r.values.get('skipped')), r.said).toBeGreaterThanOrEqual(2)
    const b = profile()
    const p2 = conversation(b.projects)
    junction(b.away, path.join(p2, NEW))
    const refused = await run(b.h)
    expect(refused.end, refused.said).toBe('refused target-not-a-folder')
    expect(filesUnder(b.away)).toEqual([])
  }, 120_000)
})
