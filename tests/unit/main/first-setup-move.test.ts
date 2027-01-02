// The move the setup asked for, at the next start (src/main/first-setup-move.ts): when it runs, what it records, and
// what a start that was cut off leaves for the next one. Real files in folders this file makes; the saved settings are
// a map, and no folder's rights are touched.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {}, holdLogFile: async () => {}, releaseLogFile: () => {} }))

const { finishWaitingFolderMove, folderMoveWaiting, savedFoldersStopLine, helperInside, realMovePorts } = await import('../../../src/main/first-setup-move')
const { helperRootDir } = await import('../../../src/main/session-helper/install')
const { getDefaultDataDir } = await import('../../../src/main/data-paths')
const { firstSetupFolder, chooseSetupFolder, realFolderPorts, noteFolderNotMoved } = await import('../../../src/main/first-setup-folder')
const { folderUnusable } = await import('../../../src/main/data-paths')
const { FIRST_RUN_MOVE_PENDING, FIRST_RUN_MOVE_MARK } = await import('../../../src/main/first-run-folder')
type Ports = import('../../../src/main/first-setup-move').WaitingMovePorts

const made: string[] = []
afterEach(() => {
  noteFolderNotMoved(undefined)
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function holdsOf(root: string, dir = root): Record<string, string> {
  const out: Record<string, string> = {}
  if (!existsSync(dir)) return out
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name)
    if (e.isDirectory()) Object.assign(out, holdsOf(root, full))
    else out[relative(root, full).replace(/\\/g, '/')] = readFileSync(full, 'utf8')
  }
  return out
}

class Crash extends Error {}

/** The short errors a start stops with. */
const NO_REGISTRY_ANSWER = 'The Windows registry did not answer when asked where your data is. Nothing was changed. Start the app again.'
const NOT_READ = 'The app cannot read its data folder. Nothing was changed. Start the app again.'
/** The one for saved folders that cannot be told, on the system these files are on. */
const SAVED_STOP = process.platform === 'win32' ? NO_REGISTRY_ANSWER : NOT_READ
/** The default folder of a start that stopped: what it had, with the note. */
const asChosen = (w: { files: Record<string, string>; to: string }): Record<string, string> => ({ ...w.files, [FIRST_RUN_MOVE_PENDING]: JSON.stringify({ to: w.to }) })

/** A saved setting as each system's store answers it: the settings file of macOS and Linux gives an empty text back as
 *  it was written (platform-config-store.ts), the Windows registry reads one as not there (registry.ts). */
type Answers = (stored: string | undefined) => string | null
const STORES: ReadonlyArray<readonly [string, Answers]> = [
  ['macOS and Linux', (stored) => stored ?? null],
  ['Windows', (stored) => stored || null],
]

/** A first run's default folder with a note of the folder chosen, the saved settings, and the ports over them. */
function worldOf(answers: Answers, o: { note?: string | null; settings?: (w: { from: string; to: string }) => Record<string, string> } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ccc-setup-move-'))
  made.push(root)
  const [from, to] = [join(root, 'default'), join(root, 'chosen')]
  const files: Record<string, string> = {
    'resources/CONFIG/app-meta.json': JSON.stringify({ setupPage: 'folder' }),
    'debug/app.log': 'a line',
    'transcripts.db': 'database',
  }
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(from, rel)), { recursive: true })
    writeFileSync(join(from, rel), text)
  }
  const note = join(from, FIRST_RUN_MOVE_PENDING)
  if (o.note !== null) writeFileSync(note, o.note ?? JSON.stringify({ to }))
  const settings = new Map<string, string>(Object.entries(o.settings?.({ from, to }) ?? {}))
  const seen = { order: [] as string[], writes: [] as Array<[string, string]> }
  const ports: Ports = {
    platform: process.platform,
    devRun: () => false,
    defaultDataDirectory: () => from,
    pathProblem: (dir) => folderUnusable(dir),
    read: (name) => answers(settings.get(name)),
    write: (name, value) => { seen.writes.push([name, value]); seen.order.push('write'); settings.set(name, value); return true },
    makePrivate: async (dir) => { mkdirSync(dir, { recursive: true }); return true },
    links: { realHome: join(root, 'home'), sharedRoot: join(root, 'home', '.claude'), sharedNames: [], mirrored: () => false },
    stays: (dir) => helperInside(dir, join(dir, 'helper'), process.platform),
    throwaway: () => [],
    relink: () => { seen.order.push('relink') },
    holdLog: async () => { seen.order.push('hold') },
    releaseLog: () => { seen.order.push('release') },
    forgetFolders: () => { seen.order.push('forget') },
    copy: async (a, b) => { seen.order.push('copy'); await fsp.copyFile(a, b) },
  }
  // What is saved, an empty value being none.
  const saved = (): [string | null, string | null] => [ports.read('DataDirectory') || null, ports.read('ResourcesDirectory') || null]
  const notMoved = async (): Promise<string | undefined> => (await firstSetupFolder({
    ...realFolderPorts, devRun: () => false, defaultDataDirectory: () => from, dataDirectory: () => from, resourcesDirectory: () => join(from, 'resources'),
  })).notMoved
  return { root, from, to, note, files, settings, seen, ports, saved, notMoved, run: () => finishWaitingFolderMove(ports) }
}

describe.each(STORES)('with the saved settings as %s answers them', (_system, answers) => {
  const world = (o?: Parameters<typeof worldOf>[1]) => worldOf(answers, o)

  describe('a start with no folder chosen', () => {
    it('does nothing at all', async () => {
      const w = world({ note: null })
      expect(folderMoveWaiting(w.ports)).toBe(false)
      await w.run()
      expect(w.seen).toEqual({ order: [], writes: [] })
      expect(holdsOf(w.from)).toEqual(w.files)
    })

    it('is what a dev run is, whatever its folder holds', () => {
      const w = world()
      expect(folderMoveWaiting(w.ports)).toBe(true)
      expect(folderMoveWaiting({ ...w.ports, devRun: () => true })).toBe(false)
    })
  })

  describe('a start with a folder chosen', () => {
    it('moves the folder, records both folders, and takes the note away', async () => {
      const w = world()
      await w.run()
      expect(holdsOf(w.to)).toEqual(w.files)
      expect(existsSync(w.from)).toBe(false)
      expect(w.saved()).toEqual([w.to, join(w.to, 'resources')])
      expect(await w.notMoved()).toBeUndefined()
    })

    it('holds the log file from before the first copy until the move is over', async () => {
      const w = world()
      await w.run()
      expect(w.seen.order[0]).toBe('hold')
      expect(w.seen.order.at(-1)).toBe('release')
      expect(w.seen.order.indexOf('copy')).toBeLessThan(w.seen.order.indexOf('write'))
    })

    it('moves a default folder that is saved by name too', async () => {
      const w = world({ settings: ({ from }) => ({ DataDirectory: from, ResourcesDirectory: join(from, 'resources') }) })
      await w.run()
      expect(w.saved()).toEqual([w.to, join(w.to, 'resources')])
    })

    it('leaves everything where folders were saved as something else since', async () => {
      const elsewhere = join(tmpdir(), 'ccc-somewhere-else')
      const w = world({ settings: () => ({ ResourcesDirectory: elsewhere }) })
      await w.run()
      expect(w.seen.writes).toEqual([])
      expect(holdsOf(w.from)).toEqual(w.files)
      expect(existsSync(w.to)).toBe(false)
      // Said, never silent: the page that shows the folder has why the choice was not carried out.
      expect(existsSync(w.note)).toBe(false)
      expect(await w.notMoved()).toBe('changed')
    })

    it('takes away a note that names no folder, moves nothing, and says the choice was not carried out', async () => {
      for (const note of ['{ not json', '{}', '{"to":5}']) {
        noteFolderNotMoved(undefined)
        const w = world({ note })
        await w.run()
        expect(existsSync(w.note), note).toBe(false)
        expect(holdsOf(w.from)).toEqual(w.files)
        expect(w.seen.writes).toEqual([])
        expect(await w.notMoved(), note).toBe('folder-refused')
      }
    })

    it('keeps a note that is there and cannot be read just now, stops, and takes it up once it reads', async () => {
      const w = world({ note: null })
      // A folder where the note belongs: something is there, and reading it fails.
      mkdirSync(w.note)

      expect(await w.run()).toBe(NOT_READ)

      expect(existsSync(w.note)).toBe(true)
      expect(existsSync(w.to)).toBe(false)
      expect(w.seen.writes).toEqual([])
      expect(w.seen.order).not.toContain('release')

      rmSync(w.note, { recursive: true })
      writeFileSync(w.note, JSON.stringify({ to: w.to }))
      expect(await w.run()).toBeNull()
      expect(holdsOf(w.to)).toEqual(w.files)
    })

    it('moves nothing after a choice was taken back by choosing the folder already in use', async () => {
      const w = world({ note: null })
      const folderPorts = { ...realFolderPorts, devRun: () => false, defaultDataDirectory: () => w.from, dataDirectory: () => w.from, resourcesDirectory: () => join(w.from, 'resources') }
      expect(await chooseSetupFolder(w.to, folderPorts)).toEqual({ ok: true, restart: true })
      expect(await chooseSetupFolder(w.from, folderPorts)).toEqual({ ok: true, restart: false })

      expect(folderMoveWaiting(w.ports)).toBe(false)
      await w.run()

      expect(holdsOf(w.from)).toEqual(w.files)
      expect(existsSync(w.to)).toBe(false)
      expect(w.seen.writes).toEqual([])
    })

    it('keeps the note for the next start while the saved settings do not read, and goes no further', async () => {
      const w = world()
      w.ports.read = () => { throw new Error('no answer') }
      expect(await w.run()).toBe(SAVED_STOP)
      expect(existsSync(w.note)).toBe(true)
      expect(existsSync(w.to)).toBe(false)
    })

    it('leaves everything where it was on a full disk, and says why', async () => {
      const w = world()
      w.ports.copy = async () => { throw Object.assign(new Error('no space'), { code: 'ENOSPC' }) }
      await w.run()
      expect(holdsOf(w.from)).toEqual(w.files)
      expect(existsSync(w.to)).toBe(false)
      expect(w.seen.writes).toEqual([])
      expect(await w.notMoved()).toBe('copy-failed')
    })

    it('puts both settings back when only one could be saved, and says why', async () => {
      const w = world()
      const write = w.ports.write
      w.ports.write = (name, value) => (name === 'ResourcesDirectory' && value.startsWith(w.to) ? false : write(name, value))
      await w.run()
      expect(w.saved()).toEqual([null, null])
      expect(holdsOf(w.from)).toEqual(w.files)
      expect(existsSync(w.to)).toBe(false)
      expect(await w.notMoved()).toBe('record-failed')
    })

    it('puts both settings back when the second write answers no although it saved', async () => {
      const w = world()
      const write = w.ports.write
      // As a store that does not answer in time may: the value is saved, and the answer is no.
      w.ports.write = (name, value) => {
        const saved = write(name, value)
        return name === 'ResourcesDirectory' && value.startsWith(w.to) ? false : saved
      }
      await w.run()
      expect(w.saved()).toEqual([null, null])
      expect(holdsOf(w.from)).toEqual(w.files)
      expect(existsSync(w.to)).toBe(false)
      expect(await w.notMoved()).toBe('record-failed')
    })

    it('a record that was put back leaves the same choice able to be made again, and it is carried out', async () => {
      const w = world()
      const write = w.ports.write
      w.ports.write = (name, value) => (name === 'ResourcesDirectory' && value.startsWith(w.to) ? false : write(name, value))
      await w.run()
      w.ports.write = write
      writeFileSync(w.note, JSON.stringify({ to: w.to }))

      await w.run()

      expect(holdsOf(w.to)).toEqual(w.files)
      expect(existsSync(w.from)).toBe(false)
      expect(w.saved()).toEqual([w.to, join(w.to, 'resources')])
    })
  })

  describe('a start that cannot tell where the data is', () => {
    it.each<[string, () => boolean]>([
      ['is refused', () => false],
      ['fails', () => { throw new Error('the store failed') }],
    ])('does not go on where a record is saved in half and putting it back %s', async (_how, refuse) => {
      const w = world()
      const write = w.ports.write
      let writes = 0
      w.ports.write = (name, value) => (writes++ === 0 ? write(name, value) : refuse())

      expect(await w.run()).toBe(SAVED_STOP)

      expect(holdsOf(w.from)).toEqual(asChosen(w))
      expect(existsSync(w.to)).toBe(false)
      // The log stays held: nothing is written in a folder the settings name by half.
      expect(w.seen.order).not.toContain('release')

      // The next start, with a store that answers: the settings are put back first, then the move is made.
      w.ports.write = write
      let asPutBack: unknown
      w.ports.checkpoint = (at) => { if (at === 'marked') asPutBack = { saved: w.saved(), from: holdsOf(w.from) } }
      expect(await w.run()).toBeNull()
      expect(asPutBack).toEqual({ saved: [null, null], from: asChosen(w) })
      expect(holdsOf(w.to)).toEqual(w.files)
      expect(w.saved()).toEqual([w.to, join(w.to, 'resources')])
    })

    it('does not go on where a setting left by a start that was cut off cannot be put back, until it can', async () => {
      const w = world({ settings: ({ to }) => ({ DataDirectory: to }) })
      const write = w.ports.write
      w.ports.write = () => false

      expect(await w.run()).toBe(SAVED_STOP)

      expect(holdsOf(w.from)).toEqual(asChosen(w))
      expect(existsSync(w.to)).toBe(false)

      // Put back, and then a disk that is full: the first folder is the one used, with everything it had.
      w.ports.write = write
      w.ports.copy = async () => { throw Object.assign(new Error('no space'), { code: 'ENOSPC' }) }
      expect(await w.run()).toBeNull()
      expect(w.saved()).toEqual([null, null])
      expect(holdsOf(w.from)).toEqual(w.files)
      expect(await w.notMoved()).toBe('copy-failed')
    })

    it('does not go on where the settings stop reading while a record is put back', async () => {
      const w = world()
      const { read, write } = w.ports
      let broken = false
      w.ports.write = (name, value) => { if (name === 'ResourcesDirectory') { broken = true; return false } return write(name, value) }
      w.ports.read = (name) => { if (broken) throw new Error('no answer'); return read(name) }

      expect(await w.run()).toBe(SAVED_STOP)

      expect(w.seen.order).not.toContain('release')
      expect(holdsOf(w.from)).toEqual(asChosen(w))
      // Both folders stay as they are while it cannot be told what is saved.
      expect(existsSync(join(w.to, FIRST_RUN_MOVE_MARK))).toBe(true)

      broken = false
      w.ports.write = write
      expect(await w.run()).toBeNull()
      expect(holdsOf(w.to)).toEqual(w.files)
      expect(existsSync(w.from)).toBe(false)
      expect(w.saved()).toEqual([w.to, join(w.to, 'resources')])
    })
  })

  describe('a start with the chosen folder recorded and away', () => {
    it.each<[string, (disk: string) => void]>([
      ['its drive is not there', () => {}],
      ['an empty folder is where its drive was', (disk) => mkdirSync(disk)],
      ['a file is where its drive was', (disk) => writeFileSync(disk, 'x')],
      ['an empty folder is at the chosen place itself', (disk) => mkdirSync(join(disk, 'chosen'), { recursive: true })],
      ['a folder with only Finder\'s own file is at the chosen place', (disk) => {
        mkdirSync(join(disk, 'chosen'), { recursive: true })
        writeFileSync(join(disk, 'chosen', '.DS_Store'), 'x')
      }],
    ])('when %s, stops, keeps the note and makes nothing there, and finishes once the folder is back', async (_how, leave) => {
      const w = world({ note: null })
      const disk = join(w.root, 'disk')
      mkdirSync(disk)
      const to = join(disk, 'chosen')
      writeFileSync(w.note, JSON.stringify({ to }))
      w.ports.checkpoint = (at) => { if (at === 'recorded') throw new Crash() }
      await w.run()
      delete w.ports.checkpoint
      renameSync(disk, `${disk}-away`)
      leave(disk)
      w.seen.order.length = 0
      /** What is at the chosen place: null where nothing is. */
      const there = (): string[] | null => (existsSync(to) ? readdirSync(to) : null)
      const left = there()

      expect(await w.run()).toBe(NOT_READ)

      expect(there()).toEqual(left)
      expect(holdsOf(w.from)).toEqual(asChosen({ files: w.files, to }))
      expect(w.saved()).toEqual([to, join(to, 'resources')])
      expect(w.seen.order).not.toContain('release')

      rmSync(disk, { recursive: true, force: true })
      renameSync(`${disk}-away`, disk)
      expect(await w.run()).toBeNull()
      expect(existsSync(w.from)).toBe(false)
      expect(holdsOf(to)).toEqual(w.files)
    })

    it('stops at an empty folder there also when the old folder no longer has the setup\'s mark', async () => {
      const w = world()
      w.ports.checkpoint = (at) => { if (at === 'recorded') throw new Crash() }
      await w.run()
      delete w.ports.checkpoint
      rmSync(join(w.from, 'resources'), { recursive: true })
      renameSync(w.to, `${w.to}-away`)
      mkdirSync(w.to)

      expect(await w.run()).toBe(NOT_READ)

      expect(existsSync(w.note)).toBe(true)
      expect(readdirSync(w.to)).toEqual([])
    })

    it('keeps the note while the chosen folder still holds a note of the move', async () => {
      const w = world()
      w.ports.checkpoint = (at) => { if (at === 'recorded') throw new Crash() }
      await w.run()
      delete w.ports.checkpoint
      // One that does not read: what of the old folder is left to take cannot be told.
      writeFileSync(join(w.to, FIRST_RUN_MOVE_MARK), '{ not json')

      expect(await w.run()).toBeNull()

      expect(holdsOf(w.from)).toEqual(asChosen(w))
    })
  })

  describe('a start after one that was cut off', () => {
    it.each(['marked', 'copied', 'recorded'] as const)('cut off after "%s": the next one finishes the move', async (step) => {
      const w = world()
      w.ports.checkpoint = (at) => { if (at === step) throw new Crash() }
      await w.run()
      delete w.ports.checkpoint
      await w.run()
      expect(holdsOf(w.to)).toEqual(w.files)
      expect(existsSync(w.from)).toBe(false)
      expect(w.saved()).toEqual([w.to, join(w.to, 'resources')])
    })

    it.each(['DataDirectory', 'ResourcesDirectory'])('cut off with only %s saved: it is put back, and the move is made', async (only) => {
      const w = world()
      // The process ends between the two writes: the copy is made, one setting is saved and the other is not.
      w.ports.checkpoint = (at) => {
        if (at !== 'copied') return
        w.settings.set(only, only === 'DataDirectory' ? w.to : join(w.to, 'resources'))
        throw new Crash()
      }
      await w.run()
      expect(w.saved().filter(Boolean)).toHaveLength(1)

      delete w.ports.checkpoint
      await w.run()

      expect(holdsOf(w.to)).toEqual(w.files)
      expect(existsSync(w.from)).toBe(false)
      expect(w.saved()).toEqual([w.to, join(w.to, 'resources')])
    })

    it('cut off between the two writes and then while it copies: a later start makes the move', async () => {
      const w = world()
      w.ports.checkpoint = (at) => {
        if (at !== 'copied') return
        w.settings.set('DataDirectory', w.to)
        throw new Crash()
      }
      await w.run()
      w.ports.checkpoint = (at) => { if (at === 'marked') throw new Crash() }
      await w.run()
      delete w.ports.checkpoint

      await w.run()

      expect(holdsOf(w.to)).toEqual(w.files)
      expect(existsSync(w.from)).toBe(false)
      expect(w.saved()).toEqual([w.to, join(w.to, 'resources')])
      expect(await w.notMoved()).toBeUndefined()
    })

    it('takes away quietly a note left after a finished move', async () => {
      const w = world()
      await w.run()
      mkdirSync(w.from, { recursive: true })
      writeFileSync(w.note, JSON.stringify({ to: w.to }))
      await w.run()
      expect(existsSync(w.from)).toBe(false)
      expect(holdsOf(w.to)).toEqual(w.files)
      expect(await w.notMoved()).toBeUndefined()
    })
  })
})

describe('the line a start stops with where the saved folders cannot be told', () => {
  it.each<[NodeJS.Platform, string]>([['win32', NO_REGISTRY_ANSWER], ['darwin', NOT_READ], ['linux', NOT_READ]])('on %s', (platform, line) => {
    expect(savedFoldersStopLine(platform)).toBe(line)
  })
})

describe('the start of the app', () => {
  const index = readFileSync(join(__dirname, '..', '..', '..', 'src', 'main', 'index.ts'), 'utf8')

  it('makes a waiting move before the app is ready for anything that opens a file', () => {
    expect(index).toMatch(/let movingFolder = folderMoveWaiting\(\)\s+const folderMoved = settingsFileStop\(\(\) => \{ movingFolder = true \}\)\s+\.then\(\(stop\) => stop \?\? \(movingFolder \? finishWaitingFolderMove\(\) : null\)\)/)
    expect(index.indexOf('folderMoved')).toBeLessThan(index.indexOf('app.whenReady().then(() => {'))
    expect(index).toMatch(/folderMoved[\s\S]{0,400}app\.whenReady\(\)\.then\(\(\) => \{/)
  })

  it('ends there with the line the move answers, before anything reads the folders', () => {
    expect(index).toMatch(/void folderMoved\.then\(\(folderStop\) => app\.whenReady\(\)\.then\(\(\) => \{/)
    expect(index).toMatch(/const foldersUnreadable = dataFoldersUnreadable\(\) \?\? folderStop\s+if \(foldersUnreadable\) \{[\s\S]{0,300}app\.exit\(1\)/)
    // And makes no window of its own on the way there.
    expect(index).toMatch(/\.then\(\(stop\) => \{ movingFolder = stop !== null; return stop \}\)/)
  })

  it('makes no window of its own while the move is under way', () => {
    expect(index).toMatch(/app\.on\('activate', \(\) => \{\s*if \(!movingFolder && BrowserWindow\.getAllWindows\(\)\.length === 0\)/)
  })
})

describe("the session helper's own folder", () => {
  it.each<[NodeJS.Platform, string, string, string[]]>([
    ['win32', 'C:\\Users\\u', 'C:\\Users\\u\\AppData\\Local\\AI Code Conductor', ['helper']],
    ['darwin', '/Users/u', '/Users/u/Library/Application Support/AI Code Conductor', ['helper']],
    ['linux', '/home/u', '/home/u/.ai-code-conductor/data', []],
  ])('is left where it is when it lies in the default data folder (%s)', (platform, home, data, stays) => {
    const root = helperRootDir({ platform, env: { LOCALAPPDATA: `${home}\\AppData\\Local` }, home, isPackaged: true })
    expect(helperInside(data, root, platform)).toEqual(stays)
  })

  it('is what the app names to the move for its own default folder', () => {
    vi.stubEnv('CCC_E2E_DATA_DIR', '')
    try {
      expect(realMovePorts.stays(getDefaultDataDir())).toEqual(process.platform === 'linux' ? [] : ['helper'])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('is neither copied nor taken away by a start that moves the folder', async () => {
    const w = worldOf(STORES[0][1])
    const program = join(w.from, 'helper', '1.0.0-abc', 'aicc-helper')
    mkdirSync(dirname(program), { recursive: true })
    writeFileSync(program, 'a program')

    await w.run()

    expect(holdsOf(w.to)).toEqual(w.files)
    expect(holdsOf(w.from)).toEqual({ 'helper/1.0.0-abc/aicc-helper': 'a program' })
    expect(w.saved()).toEqual([w.to, join(w.to, 'resources')])
  })
})

describe("what the move takes from the assistants' packages", () => {
  it('is the folders each says its program makes for one run, and each installer folder is declared with them', async () => {
    const { installFolderOf } = await import('../../../src/main/assistant-install-folder')
    const { CODEX_THROWAWAY } = await import('../../../src/main/providers/codex/realm-paths')
    const { CODEX_INSTALL_FOLDER } = await import('../../../src/main/providers/codex/spawn')

    expect(realMovePorts.throwaway()).toEqual([CODEX_THROWAWAY])
    expect(installFolderOf(CODEX_INSTALL_FOLDER.program)).toEqual(CODEX_INSTALL_FOLDER)
  })
})
