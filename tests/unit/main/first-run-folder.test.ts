// The move of the first run's data folder (src/main/first-run-folder.ts), with real files in folders this file makes.
// Links are first-run-folder-links.test.ts.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { moveFirstRunFolder, FIRST_RUN_MOVE_MARK, FIRST_RUN_MOVE_PENDING, type FirstRunMovePorts, type FirstRunMoveStep } from '../../../src/main/first-run-folder'
import { CODEX_THROWAWAY } from '../../../src/main/providers/codex/realm-paths'

// What was flushed to the disk, in order: the real calls, noted.
const flushed = vi.hoisted(() => [] as string[])
vi.mock('fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs/promises')>()
  const open: typeof real.open = async (...args) => {
    const handle = await real.open(...args)
    const sync = handle.sync.bind(handle)
    handle.sync = async () => { flushed.push(String(args[0])); await sync() }
    return handle
  }
  return { ...real, open, default: { ...real, open } }
})

const made: string[] = []
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const SIGN_IN = join('resources', 'account-profiles', 'p1', '.claude', '.credentials.json')
const FILES: Record<string, string> = {
  [join('config', 'settings.json')]: '{"a":1}',
  [join('sessions', 'one.json')]: 'x'.repeat(100_000),
  'transcripts.db': 'database',
  [join('resources', 'CONFIG', 'accounts.json')]: '[]',
  [SIGN_IN]: 'secret',
}

/** A default data folder of the test's own, and a place to move it to. */
function world(extra: Partial<FirstRunMovePorts> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ccc-move-'))
  made.push(root)
  const from = join(root, 'default')
  const to = join(root, 'chosen')
  for (const [rel, text] of Object.entries(FILES)) {
    mkdirSync(join(from, rel, '..'), { recursive: true })
    writeFileSync(join(from, rel), text)
  }
  mkdirSync(join(from, 'logs'))
  const seen = { recorded: '', relinked: [] as string[], madePrivate: [] as Array<{ dir: string; held: string[] }> }
  const ports: FirstRunMovePorts = {
    setupUnderWay: () => true,
    folderRefusal: () => null,
    makePrivate: async (dir) => {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      seen.madePrivate.push({ dir, held: readdirSync(dir) })
      return true
    },
    record: (dir) => { seen.recorded = dir; return true },
    isRecorded: (dir) => seen.recorded === dir,
    links: { realHome: join(root, 'home'), sharedRoot: join(root, 'home', '.claude'), sharedNames: ['projects'], mirrored: (n) => n.startsWith('.') && n !== '.claude' && n !== '.claude.json' },
    throwaway: [CODEX_THROWAWAY],
    relink: (name) => { seen.relinked.push(name) },
    ...extra,
  }
  return { root, from, to, ports, seen, move: () => moveFirstRunFolder(from, to, ports) }
}

/** Every entry below `dir`, with each file's text. */
function holdsOf(dir: string, rel = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of readdirSync(join(dir, rel))) {
    const at = join(rel, name)
    if (statSync(join(dir, at)).isDirectory()) Object.assign(out, { [at]: '<folder>' }, holdsOf(dir, at))
    else out[at] = readFileSync(join(dir, at), 'utf8')
  }
  return out
}

class Crash extends Error {}
const crashAt = (step: FirstRunMoveStep) => (at: FirstRunMoveStep) => { if (at === step) throw new Crash(step) }

describe('a move', () => {
  it('takes every file and folder to the new place, records it, then takes the old folder away', async () => {
    const w = world()
    const before = holdsOf(w.from)
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(holdsOf(w.to)).toEqual(before)
    expect(existsSync(w.from)).toBe(false)
    expect(w.seen.recorded).toBe(w.to)
    expect(w.seen.relinked).toEqual(['p1'])
    expect(existsSync(join(w.to, FIRST_RUN_MOVE_MARK))).toBe(false)
  })

  it('does not count the note of the chosen folder as left behind: its caller takes it away after the move', async () => {
    const w = world()
    const before = holdsOf(w.from)
    writeFileSync(join(w.from, FIRST_RUN_MOVE_PENDING), JSON.stringify({ to: w.to }))
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(holdsOf(w.to)).toEqual(before)
    expect(readdirSync(w.from)).toEqual([FIRST_RUN_MOVE_PENDING])
  })

  it.each(['win32', 'darwin', 'linux'] as const)('the same move with the system set to %s', async (platform) => {
    const w = world({ platform })
    const before = holdsOf(w.from)
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(holdsOf(w.to)).toEqual(before)
  })

  it('makes the new folder this user\'s alone before anything is in it, a sign-in\'s file included', async () => {
    const copied: string[] = []
    const w = world()
    w.ports.copy = async (a, b) => { copied.push(b); expect(w.seen.madePrivate).toHaveLength(1); await fsp.copyFile(a, b) }
    await w.move()
    expect(w.seen.madePrivate).toEqual([{ dir: w.to, held: [] }])
    expect(copied.some((p) => p.endsWith('.credentials.json'))).toBe(true)
  })

  it.skipIf(process.platform === 'win32')('keeps each folder\'s own rights, a folder that may not be written included', async () => {
    const w = world()
    chmodSync(join(w.from, 'logs'), 0o500)
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(statSync(join(w.to, 'logs')).mode & 0o777).toBe(0o500)
    chmodSync(join(w.to, 'logs'), 0o700)
  })

  it('has every copy and the note on the disk, and the folders where the system can, before the folder is recorded', async () => {
    const w = world()
    let atRecord: string[] = []
    w.ports.record = (dir) => { atRecord = [...flushed]; w.seen.recorded = dir; return true }
    flushed.length = 0
    await w.move()
    expect(Object.keys(FILES).map((rel) => join(w.to, rel)).filter((p) => !atRecord.includes(p))).toEqual([])
    expect(atRecord).toContain(join(w.to, `${FIRST_RUN_MOVE_MARK}.tmp`))
    // Windows flushes no folder for a program.
    if (process.platform !== 'win32') expect([w.to, join(w.to, 'resources'), join(w.to, 'logs')].filter((p) => !atRecord.includes(p))).toEqual([])
  })

  it('a file that may not be written is copied and flushed, and keeps its mark', async () => {
    const w = world()
    chmodSync(join(w.from, 'transcripts.db'), 0o400)
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(statSync(join(w.to, 'transcripts.db')).mode & 0o200).toBe(0)
    chmodSync(join(w.to, 'transcripts.db'), 0o600)
  })

  it('an empty folder of the person\'s choosing is taken, with the Finder\'s note in it or not', async () => {
    const w = world()
    mkdirSync(w.to)
    writeFileSync(join(w.to, '.DS_Store'), 'finder')
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(readFileSync(join(w.to, '.DS_Store'), 'utf8')).toBe('finder')
  })
})

describe('what an assistant makes in an account home for one run', () => {
  const HOME = join('resources', 'codex-realms', 'realm-1')
  const put = (root: string, rel: string, text: string): void => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text) }

  it('Codex declares tmp/arg0 and tmp/arg0-<system>, in the homes of its own accounts', () => {
    expect(CODEX_THROWAWAY).toEqual({ homesDir: 'codex-realms', folders: [['tmp', 'arg0'], ['tmp', 'arg0-linux'], ['tmp', 'arg0-macos'], ['tmp', 'arg0-windows']] })
  })

  it('is not copied, and the old one is taken away with the old folder', async () => {
    const w = world()
    for (const folder of ['arg0', 'arg0-linux', 'arg0-macos', 'arg0-windows']) put(w.from, join(HOME, 'tmp', folder, 'codex-arg0x1', '.lock'), '')
    put(w.from, join(HOME, 'tmp', 'arg0-windows', 'codex-arg0x1', 'apply_patch.bat'), 'run')
    put(w.from, join(HOME, 'auth.json'), 'the sign-in')
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(existsSync(w.from)).toBe(false)
    expect(readdirSync(join(w.to, HOME, 'tmp'))).toEqual([])
    expect(readFileSync(join(w.to, HOME, 'auth.json'), 'utf8')).toBe('the sign-in')
  })

  it('at those places only: the same names anywhere else are copied as any other folder', async () => {
    const w = world()
    const others = [join(HOME, 'tmp', 'other', 'f'), join(HOME, 'arg0', 'f'), join('resources', 'account-profiles', 'p1', 'tmp', 'arg0', 'f'), join('config', 'tmp', 'arg0', 'f')]
    for (const rel of others) put(w.from, rel, 'kept')
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(others.map((rel) => readFileSync(join(w.to, rel), 'utf8'))).toEqual(others.map(() => 'kept'))
  })

  it('a note names no other folder to empty', async () => {
    const w = world({ checkpoint: crashAt('recorded') })
    await expect(w.move()).rejects.toThrow(Crash)
    const note = JSON.parse(readFileSync(join(w.to, FIRST_RUN_MOVE_MARK), 'utf8'))
    writeFileSync(join(w.to, FIRST_RUN_MOVE_MARK), JSON.stringify({ ...note, throwaway: ['logs'] }))
    writeFileSync(join(w.from, 'logs', 'since.log'), 'since')
    delete w.ports.checkpoint
    const done = await w.move()
    expect(done.moved && done.left).toContain('logs')
    expect(readFileSync(join(w.from, 'logs', 'since.log'), 'utf8')).toBe('since')
  })
})

describe('what stays in the old folder by its name', () => {
  const STAYING = {
    helper: '<folder>',
    [join('helper', '1.0.0-abc')]: '<folder>',
    [join('helper', '1.0.0-abc', 'aicc-helper')]: 'a program',
  }
  function withHelper(extra: Partial<FirstRunMovePorts> = {}) {
    const w = world({ stays: ['helper'], ...extra })
    mkdirSync(join(w.from, 'helper', '1.0.0-abc'), { recursive: true })
    writeFileSync(join(w.from, 'helper', '1.0.0-abc', 'aicc-helper'), 'a program')
    return w
  }

  it.each(['win32', 'darwin', 'linux'] as const)('is neither copied nor taken away, and is not counted as left behind (%s)', async (platform) => {
    const w = withHelper({ platform })
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(existsSync(join(w.to, 'helper'))).toBe(false)
    expect(holdsOf(w.from)).toEqual(STAYING)
  })

  it('may be written to while the folder is moved', async () => {
    const w = withHelper()
    w.ports.checkpoint = (step) => { if (step === 'copied') writeFileSync(join(w.from, 'helper', 'late'), 'late') }
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(readFileSync(join(w.from, 'helper', 'late'), 'utf8')).toBe('late')
  })

  it('stays when a later start takes the old folder away', async () => {
    const w = withHelper({ checkpoint: crashAt('recorded') })
    await expect(w.move()).rejects.toThrow(Crash)
    delete w.ports.checkpoint
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(holdsOf(w.from)).toEqual(STAYING)
  })
})

describe('refused before anything is written', () => {
  const untouched = async (w: ReturnType<typeof world>, why: string): Promise<void> => {
    const before = holdsOf(w.from)
    expect(await w.move()).toMatchObject({ moved: false, why })
    expect(holdsOf(w.from)).toEqual(before)
    expect([w.seen.recorded, w.seen.madePrivate]).toEqual(['', []])
  }

  it('a folder the rule refuses, one holding something else, and a place that is a file', async () => {
    await untouched(world({ folderRefusal: () => 'on a network drive' }), 'folder-refused')
    const used = world()
    mkdirSync(used.to)
    writeFileSync(join(used.to, 'theirs.txt'), 'theirs')
    await untouched(used, 'not-empty')
    expect(readdirSync(used.to)).toEqual(['theirs.txt'])
    const file = world()
    writeFileSync(file.to, 'a file')
    await untouched(file, 'folder-refused')
    const below = world()
    writeFileSync(join(below.root, 'f'), 'a file')
    await untouched({ ...below, move: () => moveFirstRunFolder(below.from, join(below.root, 'f', 'in'), below.ports) }, 'folder-refused')
  })

  it('a folder inside the old one, or around it', async () => {
    for (const where of [(w: ReturnType<typeof world>) => join(w.from, 'inner'), (w: ReturnType<typeof world>) => w.root]) {
      const w = world()
      await untouched({ ...w, move: () => moveFirstRunFolder(w.from, where(w), w.ports) }, 'folder-refused')
    }
  })

  it('a setup that is not under way, and the same folder', async () => {
    await untouched(world({ setupUnderWay: () => false }), 'not-in-setup')
    const w = world()
    await untouched({ ...w, move: () => moveFirstRunFolder(w.from, w.from, w.ports) }, 'nothing-to-move')
  })

  it.each([['win32', 'nothing-to-move'], ['darwin', 'nothing-to-move']] as const)('on %s another spelling of the same folder is the same folder', async (platform, why) => {
    const w = world({ platform })
    await untouched({ ...w, move: () => moveFirstRunFolder(w.from, w.from.toUpperCase(), w.ports) }, why)
  })
})

describe('anything that fails leaves everything where it was', () => {
  const failed = async (w: ReturnType<typeof world>, why: string, before = holdsOf(w.from)): Promise<void> => {
    expect(await w.move()).toMatchObject({ moved: false, why })
    expect(holdsOf(w.from)).toEqual(before)
    expect(existsSync(w.to)).toBe(false)
    expect(w.seen.recorded).toBe('')
  }

  it('a new folder that cannot be made this user\'s alone', async () => {
    await failed(world({ makePrivate: async () => false }), 'not-private')
  })

  it('a copy that cannot be written', async () => {
    let n = 0
    const w = world({ copy: async (a, b) => { if (++n === 3) throw new Error('ENOSPC'); await fsp.copyFile(a, b) } })
    await failed(w, 'copy-failed')
  })

  it('a copy that is cut short', async () => {
    const w = world({ copy: async (a, b) => { await fsp.writeFile(b, (await fsp.readFile(a)).subarray(0, 2)) } })
    await failed(w, 'changed')
  })

  it('a copy of the right size and other bytes', async () => {
    const w = world({ copy: async (a, b) => { const bytes = await fsp.readFile(a); bytes[0] ^= 1; await fsp.writeFile(b, bytes) } })
    await failed(w, 'changed')
  })

  it('a file that changes while the folder is moved, and a file that appears', async () => {
    const changing = world()
    changing.ports.checkpoint = (step) => { if (step === 'copied') writeFileSync(join(changing.from, 'transcripts.db'), 'database, and more') }
    expect(await changing.move()).toMatchObject({ moved: false, why: 'changed' })
    expect(readFileSync(join(changing.from, 'transcripts.db'), 'utf8')).toBe('database, and more')
    expect(existsSync(changing.to)).toBe(false)
    const appearing = world()
    appearing.ports.checkpoint = (step) => { if (step === 'copied') writeFileSync(join(appearing.from, 'late.txt'), 'late') }
    expect(await appearing.move()).toMatchObject({ moved: false, why: 'changed' })
    expect(readFileSync(join(appearing.from, 'late.txt'), 'utf8')).toBe('late')
  })

  it('a file another program puts at a name of the move stays, and the rest of the copy goes', async () => {
    const w = world()
    w.ports.checkpoint = (step) => { if (step === 'marked') writeFileSync(join(w.to, 'transcripts.db'), 'theirs') }
    const before = holdsOf(w.from)
    expect(await w.move()).toMatchObject({ moved: false, why: 'copy-failed' })
    expect(holdsOf(w.from)).toEqual(before)
    expect(holdsOf(w.to)).toEqual({ 'transcripts.db': 'theirs' })
  })

  it('a copy that fails at a name another program took leaves that file, whatever the failure says', async () => {
    const w = world()
    w.ports.checkpoint = (step) => { if (step === 'marked') writeFileSync(join(w.to, 'transcripts.db'), 'theirs') }
    w.ports.copy = async (a, b) => {
      if (b.endsWith('transcripts.db')) throw Object.assign(new Error('the file is in use'), { code: 'EBUSY' })
      await fsp.copyFile(a, b)
    }
    expect(await w.move()).toMatchObject({ moved: false, why: 'copy-failed' })
    expect(holdsOf(w.to)).toEqual({ 'transcripts.db': 'theirs' })
  })

  it.each([['says no', () => false], ['throws', () => { throw new Error('no') }]])('a record that %s', async (_how, record) => {
    await failed(world({ record }), 'record-failed')
  })

  it('a record that says yes and saved nothing: what is recorded decides', async () => {
    await failed(world({ record: () => true }), 'record-failed')
  })

  it('a record that saved and then said no is taken as saved: a folder the app points at is never emptied', async () => {
    const w = world()
    w.ports.record = (dir) => { w.seen.recorded = dir; return false }
    const before = holdsOf(w.from)
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(holdsOf(w.to)).toEqual(before)
  })

  it('a folder the person chose stays, empty as it was', async () => {
    const w = world({ record: () => false })
    mkdirSync(w.to)
    expect(await w.move()).toMatchObject({ moved: false, why: 'record-failed' })
    expect(readdirSync(w.to)).toEqual([])
  })
})

describe('a start after a crash', () => {
  it.each(['marked', 'copied', 'recorded'] as const)('crashed after "%s": the next one finishes the move', async (step) => {
    const w = world()
    const before = holdsOf(w.from)
    w.ports.checkpoint = crashAt(step)
    await expect(w.move()).rejects.toThrow(Crash)
    expect(holdsOf(w.from)).toEqual(before)
    delete w.ports.checkpoint
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(holdsOf(w.to)).toEqual(before)
    expect(existsSync(w.from)).toBe(false)
  })

  it('an old file and its copy that grew by the same text stay: only the size tells them from the ones copied', async () => {
    const w = world({ checkpoint: crashAt('recorded') })
    await expect(w.move()).rejects.toThrow(Crash)
    for (const root of [w.from, w.to]) appendFileSync(join(root, 'transcripts.db'), ', and more')
    // The note is given the old file's new time, so that the time does not tell them apart.
    const noted = join(w.to, FIRST_RUN_MOVE_MARK)
    const note = JSON.parse(readFileSync(noted, 'utf8')) as { files: Array<{ rel: string; mtime: string }> }
    note.files.find((f) => f.rel === 'transcripts.db')!.mtime = String(statSync(join(w.from, 'transcripts.db'), { bigint: true }).mtimeNs)
    writeFileSync(noted, JSON.stringify(note))
    delete w.ports.checkpoint

    const out = await w.move()

    expect(out).toMatchObject({ moved: true })
    expect((out as { left: string[] }).left).toContain('transcripts.db')
    expect(readFileSync(join(w.from, 'transcripts.db'), 'utf8')).toBe('database, and more')
  })

  it('a start cut off while the note itself was being written leaves a folder that is still taken', async () => {
    const w = world()
    mkdirSync(w.to)
    writeFileSync(join(w.to, `${FIRST_RUN_MOVE_MARK}.tmp`), '{ half')
    const before = holdsOf(w.from)
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(holdsOf(w.to)).toEqual(before)
  })

  it('a copy left half made is made again', async () => {
    const w = world({ checkpoint: crashAt('copied') })
    await expect(w.move()).rejects.toThrow(Crash)
    writeFileSync(join(w.to, 'transcripts.db'), 'dat')
    delete w.ports.checkpoint
    expect(await w.move()).toEqual({ moved: true, left: [] })
    expect(readFileSync(join(w.to, 'transcripts.db'), 'utf8')).toBe('database')
  })

  it.each([['of the same size, other bytes', 'DATABASE'], ['longer than the file it copies', 'database, and more']])(
    'a listed file replaced by one %s is not the move\'s: nothing is touched', async (_how, text) => {
      const w = world({ checkpoint: crashAt('copied') })
      await expect(w.move()).rejects.toThrow(Crash)
      writeFileSync(join(w.to, 'transcripts.db'), text)
      const [from, to] = [holdsOf(w.from), holdsOf(w.to)]
      delete w.ports.checkpoint
      expect(await w.move()).toMatchObject({ moved: false, why: 'not-empty' })
      expect([holdsOf(w.from), holdsOf(w.to)]).toEqual([from, to])
    })

  it('a folder where the copy has a file, and a file whose original is gone, are not the move\'s', async () => {
    for (const change of [
      (w: ReturnType<typeof world>) => { rmSync(join(w.to, 'transcripts.db')); mkdirSync(join(w.to, 'transcripts.db')) },
      (w: ReturnType<typeof world>) => { rmSync(join(w.from, 'transcripts.db')) },
    ]) {
      const w = world({ checkpoint: crashAt('copied') })
      await expect(w.move()).rejects.toThrow(Crash)
      change(w)
      const [from, to] = [holdsOf(w.from), holdsOf(w.to)]
      delete w.ports.checkpoint
      expect(await w.move()).toMatchObject({ moved: false, why: 'not-empty' })
      expect([holdsOf(w.from), holdsOf(w.to)]).toEqual([from, to])
    }
  })

  it('a half made copy with something else beside it is left alone, whole', async () => {
    const w = world({ checkpoint: crashAt('copied') })
    await expect(w.move()).rejects.toThrow(Crash)
    writeFileSync(join(w.to, 'theirs.txt'), 'theirs')
    const [from, to] = [holdsOf(w.from), holdsOf(w.to)]
    delete w.ports.checkpoint
    expect(await w.move()).toMatchObject({ moved: false, why: 'not-empty' })
    expect([holdsOf(w.from), holdsOf(w.to)]).toEqual([from, to])
  })

  it('crashed while the old folder was being taken away: the next start takes the rest, and nothing that changed', async () => {
    const w = world({ checkpoint: crashAt('recorded') })
    await expect(w.move()).rejects.toThrow(Crash)
    rmSync(join(w.from, 'config'), { recursive: true })
    writeFileSync(join(w.from, 'transcripts.db'), 'database, written since')
    delete w.ports.checkpoint
    expect(await w.move()).toEqual({ moved: true, left: ['transcripts.db'] })
    expect(readFileSync(join(w.from, 'transcripts.db'), 'utf8')).toBe('database, written since')
    expect(readFileSync(join(w.to, 'transcripts.db'), 'utf8')).toBe('database')
    expect(readFileSync(join(w.to, 'config', 'settings.json'), 'utf8')).toBe('{"a":1}')
  })

  it('what has appeared in the old folder since is named, by its first level', async () => {
    const w = world()
    w.ports.checkpoint = (step) => {
      if (step !== 'recorded') return
      writeFileSync(join(w.from, 'late.txt'), 'late')
      writeFileSync(join(w.from, 'config', 'also-late.txt'), 'late')
    }
    expect(await w.move()).toEqual({ moved: true, left: ['config', 'late.txt'] })
    expect(holdsOf(w.from)).toMatchObject({ 'late.txt': 'late' })
  })

  it.each([['emptied', ''], ['altered at the same size', 'DATABASE']])('a new file %s after the record: the old one stays and is named', async (_how, text) => {
    const w = world({ checkpoint: crashAt('recorded') })
    await expect(w.move()).rejects.toThrow(Crash)
    writeFileSync(join(w.to, 'transcripts.db'), text)
    delete w.ports.checkpoint
    const done = await w.move()
    expect(done.moved && done.left[0]).toBe('transcripts.db')
    expect(readFileSync(join(w.from, 'transcripts.db'), 'utf8')).toBe('database')
    expect(existsSync(join(w.from, 'config'))).toBe(false)
  })

  it('a new file cut short as the record is made: the old one stays', async () => {
    const w = world()
    w.ports.checkpoint = (step) => { if (step === 'recorded') writeFileSync(join(w.to, 'transcripts.db'), 'data') }
    const done = await w.move()
    expect(done.moved && done.left[0]).toBe('transcripts.db')
    expect(readFileSync(join(w.from, 'transcripts.db'), 'utf8')).toBe('database')
  })

  it('noted as recorded and recorded no longer: nothing of either folder is touched', async () => {
    const w = world({ checkpoint: crashAt('recorded') })
    await expect(w.move()).rejects.toThrow(Crash)
    const note = JSON.parse(readFileSync(join(w.to, FIRST_RUN_MOVE_MARK), 'utf8'))
    writeFileSync(join(w.to, FIRST_RUN_MOVE_MARK), JSON.stringify({ ...note, state: 'recorded' }))
    w.seen.recorded = w.from
    const [from, to] = [holdsOf(w.from), holdsOf(w.to)]
    delete w.ports.checkpoint
    expect(await w.move()).toMatchObject({ moved: false, why: 'not-empty' })
    expect([holdsOf(w.from), holdsOf(w.to)]).toEqual([from, to])
  })

  it('a note that names a path out of the folder is no note', async () => {
    const w = world()
    mkdirSync(w.to)
    writeFileSync(join(w.root, 'outside.txt'), 'outside')
    writeFileSync(join(w.to, FIRST_RUN_MOVE_MARK), JSON.stringify({ v: 1, from: w.from, state: 'recorded', dirs: [], files: [{ rel: join('..', 'outside.txt'), size: '7', mtime: '0' }], links: [], throwaway: [] }))
    w.seen.recorded = w.to
    expect(await w.move()).toMatchObject({ moved: false, why: 'not-empty' })
    expect(readFileSync(join(w.root, 'outside.txt'), 'utf8')).toBe('outside')
  })
})
