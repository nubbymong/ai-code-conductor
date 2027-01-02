// What the start does about whose its files are (src/main/folder-owner-start.ts).
// Every look is handed in: no file, program or window of this computer is used.
import { describe, it, expect, vi } from 'vitest'
import * as path from 'path'
import { readFileSync } from 'fs'

vi.mock('child_process', () => ({ execFile: vi.fn(), execFileSync: vi.fn() }))

import { APP_NAME } from '../../../src/shared/app-name'
import {
  askUseFolder, fileOwner, folderIdentity, folderNotAskedLine, folderOfAnotherQuestion, folderOwnerStep, readKeptFolders, settingsFileStop, writeKeptFolders,
  type FolderIdentity, type FolderOwnerPorts, type KeptFolders, type SettingsFilePorts,
} from '../../../src/main/folder-owner-start'
import { dataFoldersUnreadable } from '../../../src/main/data-paths'
import type { Whose } from '../../../src/main/folder-owner'

const ME = 1000
const BRAND = '/home/me/.ai-code-conductor/platform-config.json'
const LEGACY = '/home/me/.claude-conductor/platform-config.json'
const NAMES = new Map<number, string>([[1001, 'sam']])

function ports(owners: Record<string, number | 'none' | null>, over: Partial<SettingsFilePorts> = {}) {
  const said: string[] = []
  const order: string[] = []
  const p: SettingsFilePorts = {
    platform: 'linux',
    isDevRun: () => false,
    me: ME,
    locations: () => [BRAND, LEGACY],
    ownerOf: vi.fn(async (file: string) => { order.push('look'); return file in owners ? owners[file] : 'none' }),
    nameOf: vi.fn(async (uid: number) => { order.push('name'); return NAMES.get(uid) ?? null }),
    holdLog: vi.fn(async () => { order.push('holdLog') }),
    notTold: (why) => { said.push(why) },
    ...over,
  }
  const hold = vi.fn(() => { order.push('hold') })
  return { p, hold, said, order, run: () => settingsFileStop(hold, p) }
}

describe('the file that says where the data is, when it belongs to another account', () => {
  // Mutation to prove this can fail: take the owner check out.
  // Mutation to prove this can fail: hold the windows only once the look has answered.
  it('stops the start, naming the account and the file, and holds the windows before it looks and the log before it answers', async () => {
    const t = ports({ [BRAND]: 1001 })
    expect(await t.run()).toBe(`The file that says where your data is belongs to the account sam: ${BRAND}. Nothing was changed. Make it yours, then start the app again.`)
    expect(t.order).toEqual(['hold', 'look', 'name', 'holdLog'])
  })

  it('is the file in use: the older location when the current one is not there', async () => {
    const t = ports({ [LEGACY]: 1001 })
    expect(await t.run()).toContain(LEGACY)
  })

  it('the first file there ends the look', async () => {
    const t = ports({ [BRAND]: ME, [LEGACY]: 1001 })
    expect(await t.run()).toBeNull()
    expect(t.p.ownerOf).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['this user\'s', ME],
    ['root\'s', 0],
    ['one that cannot be looked at', null],
  ])('%s: the start goes on, with no name asked for and the log not held', async (_what, owner) => {
    const t = ports({ [BRAND]: owner })
    expect(await t.run()).toBeNull()
    expect(t.order).toEqual(['hold', 'look'])
    expect(t.said).toEqual([])
  })

  it('no file at all: the start goes on', async () => {
    const t = ports({})
    expect(await t.run()).toBeNull()
    expect(t.order).toEqual(['hold', 'look', 'look'])
  })

  it('an owner no account here has goes on, with one log line', async () => {
    const t = ports({ [BRAND]: 4000 })
    expect(await t.run()).toBeNull()
    expect(t.p.holdLog).not.toHaveBeenCalled()
    expect(t.said).toEqual(['no account of a person here has that id'])
  })

  it('Windows and a dev or end-to-end run are not looked at', async () => {
    for (const over of [{ platform: 'win32' as const }, { isDevRun: () => true }]) {
      const t = ports({ [BRAND]: 1001 }, over)
      expect(await t.run()).toBeNull()
      expect(t.p.ownerOf).not.toHaveBeenCalled()
      expect(t.hold).not.toHaveBeenCalled()
    }
  })
})

describe('who owns a file', () => {
  const err = (code: string) => Object.assign(new Error(code), { code })
  const io = (lstat: () => Promise<unknown>, stat: () => Promise<unknown>) => ({ lstat: vi.fn(lstat), stat: vi.fn(stat) }) as never

  it('is read from the file a link leads to', async () => {
    const fsp = io(async () => ({ uid: ME }), async () => ({ uid: 1001 }))
    expect(await fileOwner(BRAND, fsp)).toBe(1001)
  })

  it.each(['ENOENT', 'ENOTDIR'])('%s at the path: no file is there', async (code) => {
    expect(await fileOwner(BRAND, io(async () => { throw err(code) }, async () => ({ uid: ME })))).toBe('none')
  })

  it('a path that cannot be looked at, or a link that leads nowhere, is null', async () => {
    expect(await fileOwner(BRAND, io(async () => { throw err('EACCES') }, async () => ({ uid: ME })))).toBeNull()
    expect(await fileOwner(BRAND, io(async () => ({ uid: ME }), async () => { throw err('ENOENT') }))).toBeNull()
  })
})

// -- The data and resources folders ------------------------------------------

const DATA = '/srv/aidc/data'
const RES = '/srv/aidc/data/resources'
const CONFIG = '/srv/aidc/data/resources/CONFIG'
const ELSEWHERE = '/srv/shared/resources'
const id = (ino: string, born = 't1'): FolderIdentity => ({ dev: '7', ino, born })
const OURS: Whose = { kind: 'ours' }
const SAM: Whose = { kind: 'other', name: 'sam', owner: 'S-1-5-21-1-2-3-1002' }
const ALEX: Whose = { kind: 'other', name: 'alex', owner: 'S-1-5-21-1-2-3-1003' }
const UNKNOWN: Whose = { kind: 'unknown', why: 'it is on a network share' }
/** A folder Windows does not let this user see the owner of. */
const NOT_LET_SEE: Whose = { kind: 'other', name: '', owner: '' }

/** One computer's folders over several starts: what each folder is, who owns it, and what the app kept. */
function computer(platform: NodeJS.Platform = 'win32') {
  const owner = new Map<string, Whose>([[DATA, OURS], [RES, OURS], [CONFIG, OURS]])
  const ids = new Map<string, FolderIdentity>([[DATA, id('1')], [RES, id('2')], [CONFIG, id('3')]])
  let kept: KeptFolders = {}
  const answers: boolean[] = []
  const world = {
    owner,
    ids,
    answers,
    resources: RES,
    version: '2.2.0',
    /** While set, the read of the owners (Windows) does not answer until released. */
    held: null as null | Array<() => void>,
    silent: false,
    kept: () => kept,
    start(over: Partial<FolderOwnerPorts> = {}, onHold: () => void = () => {}) {
      const asked: string[] = []
      const order: string[] = []
      const notTold: string[] = []
      /** What happens to the log file, among what could write to it. */
      const log: string[] = []
      const windows = vi.fn(async (dirs: readonly string[]) => {
        if (world.held) await new Promise<void>((r) => world.held!.push(r))
        order.push('answer')
        return world.silent ? null : dirs.map((d) => owner.get(d.replace(/\\/g, '/')) ?? UNKNOWN)
      })
      const posix = vi.fn(async (dir: string) => owner.get(dir.replace(/\\/g, '/')) ?? UNKNOWN)
      let writes = 0
      const quit = vi.fn()
      const hold = vi.fn(onHold)
      const ports: FolderOwnerPorts = {
        platform,
        version: world.version,
        isDevRun: () => false,
        ready: async () => {},
        holdLog: async () => { log.push('held') },
        releaseLog: () => { log.push('released') },
        unreadable: () => { log.push('folders asked for'); return null },
        folders: () => ({ data: DATA, resources: world.resources }),
        identity: async (dir) => ids.get(dir.replace(/\\/g, '/')) ?? null,
        posix,
        windows,
        readKept: async () => structuredClone(kept),
        writeKept: async (next) => { writes++; kept = structuredClone(next) },
        ask: vi.fn(async (message: string) => { asked.push(message); order.push('ask'); return answers.shift() ?? true }),
        quit,
        notTold: (role, why) => { notTold.push(`${role}: ${why}`) },
        ...over,
      }
      let done = false
      const step = folderOwnerStep(null, hold, ports).then((stop) => { done = true; order.push('goes on'); return stop })
      return { step, asked, order, log, notTold, windows, posix, quit, hold, ports, done: () => done, writes: () => writes }
    },
  }
  return world
}
/** Lets every pending step of a start run. */
const settle = async (): Promise<void> => { for (let i = 0; i < 50; i++) await Promise.resolve() }
/** A start run to its end, with what it left running beside it. */
async function run(world: ReturnType<typeof computer>, over: Partial<FolderOwnerPorts> = {}) {
  const t = world.start(over)
  await t.step
  await settle()
  return t
}

describe('Windows: the folders are asked about beside the start', () => {
  // Mutation to prove this can fail: wait where no record is kept.
  it('with no record nothing waits and nothing is asked; the answer is kept when it comes', async () => {
    const pc = computer()
    pc.held = []
    const t = pc.start()
    await settle()
    expect(t.done()).toBe(true)
    expect(pc.kept()).toEqual({})
    pc.held.shift()!()
    await settle()
    expect(Object.values(pc.kept()).map((r) => r.kind)).toEqual(['ours', 'ours', 'ours'])
    expect(t.asked).toEqual([])
  })

  it('a folder kept as this user\'s is not asked about again', async () => {
    const pc = computer()
    await run(pc)
    const t = await run(pc)
    expect(t.windows).not.toHaveBeenCalled()
    expect(t.asked).toEqual([])
    expect(t.writes()).toBe(0)
  })

  // Mutation to prove this can fail: keep an answer by the path alone, or do not wait for a folder put in its place.
  it('a folder put in the place of one kept as ours: the start waits for the answer before anything is read', async () => {
    const pc = computer()
    await run(pc)
    pc.ids.set(DATA, id('99', 't2'))
    pc.owner.set(DATA, SAM)
    pc.held = []
    const t = pc.start()
    await settle()
    expect(t.done()).toBe(false)
    expect(t.hold).toHaveBeenCalled()
    pc.held.shift()!()
    await t.step
    expect(t.order).toEqual(['answer', 'ask', 'goes on'])
    expect(t.asked).toEqual([folderOfAnotherQuestion('data', DATA, 'sam')])
    expect(t.windows).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['another file id', id('99')],
    ['the same file id made at another time', id('1', 't2')],
    ['another volume', { dev: '8', ino: '1', born: 't1' }],
  ])('%s at the path is another folder', async (_what, now) => {
    const pc = computer()
    await run(pc)
    pc.ids.set(DATA, now)
    const t = await run(pc)
    expect(t.order).toEqual(['answer', 'goes on'])
  })

  it('another account\'s folder is asked about at the next start, once', async () => {
    const pc = computer()
    pc.owner.set(DATA, SAM)
    const first = await run(pc)
    expect(first.asked).toEqual([])
    const second = await run(pc)
    expect(second.asked).toEqual([folderOfAnotherQuestion('data', DATA, 'sam')])
    expect(second.order).toEqual(['answer', 'ask', 'goes on'])
    // Mutation to prove this can fail: ask at every start.
    pc.held = []
    const third = pc.start()
    await settle()
    expect(third.done()).toBe(true)
    expect(third.asked).toEqual([])
    pc.held.shift()!()
    await settle()
  })

  // Mutation to prove this can fail: wait only for a folder kept as this user's.
  it('a question not yet answered is asked at the next start, also where another folder stands there by then', async () => {
    const pc = computer()
    pc.owner.set(DATA, SAM)
    await run(pc)
    pc.ids.set(DATA, id('99', 't2'))
    const second = await run(pc)
    expect(second.asked).toEqual([folderOfAnotherQuestion('data', DATA, 'sam')])
    expect(second.order).toEqual(['answer', 'ask', 'goes on'])
  })

  it('a folder put in the place of one chosen to be used: the start waits, and asks about it', async () => {
    const pc = computer()
    pc.owner.set(DATA, SAM)
    await run(pc)
    await run(pc)
    pc.ids.set(DATA, id('99', 't2'))
    pc.owner.set(DATA, ALEX)
    const t = await run(pc)
    expect(t.asked).toEqual([folderOfAnotherQuestion('data', DATA, 'alex')])
    expect((await run(pc)).asked).toEqual([])
  })

  // Mutation to prove this can fail: read a refused look as one that cannot tell.
  it('a folder this user is not let see the owner of is asked about, once, in its own words', async () => {
    const pc = computer()
    pc.owner.set(DATA, NOT_LET_SEE)
    expect((await run(pc)).asked).toEqual([])
    const second = await run(pc)
    expect(second.asked).toEqual([`Windows does not let your account see whose your data folder ${DATA} is. Another account may be able to change what is in it. Do you want to use it?`])
    expect(second.notTold).toEqual([])
    expect((await run(pc)).asked).toEqual([])
    pc.version = '2.3.0'
    expect((await run(pc)).asked).toEqual([])
  })

  it('one put in the place of a folder kept as ours is asked about at that start', async () => {
    const pc = computer()
    await run(pc)
    pc.ids.set(DATA, id('99', 't2'))
    pc.owner.set(DATA, NOT_LET_SEE)
    expect((await run(pc)).order).toEqual(['answer', 'ask', 'goes on'])
  })

  it('a folder chosen to be used whose owner is not shown any more stays chosen; one still to be asked about keeps its name', async () => {
    const pc = computer()
    pc.owner.set(DATA, SAM)
    await run(pc)
    pc.owner.set(DATA, NOT_LET_SEE)
    expect((await run(pc)).asked).toEqual([folderOfAnotherQuestion('data', DATA, 'sam')])
    await run(pc)
    expect((await run(pc)).asked).toEqual([])
    expect(Object.values(pc.kept())[0]).toMatchObject({ kind: 'other', name: 'sam', accepted: true })
  })

  it('a folder that became this user\'s since is not asked about', async () => {
    const pc = computer()
    pc.owner.set(DATA, SAM)
    await run(pc)
    pc.owner.set(DATA, OURS)
    const t = await run(pc)
    expect(t.asked).toEqual([])
    expect(Object.values(pc.kept()).map((r) => r.kind)).toEqual(['ours', 'ours', 'ours'])
  })

  it('a question that is pending is asked even when no answer comes', async () => {
    const pc = computer()
    pc.owner.set(DATA, SAM)
    await run(pc)
    pc.silent = true
    const t = await run(pc)
    expect(t.asked).toEqual([folderOfAnotherQuestion('data', DATA, 'sam')])
  })

  it('a question that is pending is asked even when the look cannot tell whose the folder is', async () => {
    const pc = computer()
    pc.owner.set(DATA, SAM)
    await run(pc)
    pc.owner.set(DATA, UNKNOWN)
    const t = await run(pc)
    expect(t.asked).toEqual([folderOfAnotherQuestion('data', DATA, 'sam')])
    // The answer is kept: the next start does not ask.
    expect((await run(pc)).asked).toEqual([])
  })

  it('a change of the owner of a folder chosen to be used asks again', async () => {
    const pc = computer()
    pc.owner.set(DATA, SAM)
    await run(pc)
    await run(pc)
    pc.owner.set(DATA, ALEX)
    const beside = await run(pc)
    expect(beside.asked).toEqual([])
    const next = await run(pc)
    expect(next.asked).toEqual([folderOfAnotherQuestion('data', DATA, 'alex')])
  })

  it('a folder not known is asked about again with a new version only, and never waited for', async () => {
    const pc = computer()
    pc.owner.set(DATA, UNKNOWN)
    const first = await run(pc)
    expect(first.notTold).toEqual(['data: it is on a network share'])
    const same = await run(pc)
    expect(same.windows).not.toHaveBeenCalled()
    pc.version = '2.3.0'
    pc.held = []
    const later = pc.start()
    await settle()
    expect(later.done()).toBe(true)
    pc.held.shift()!()
    await settle()
    expect(later.windows.mock.calls[0][0]).toHaveLength(1)
  })

  it('a read that gives no answer keeps nothing', async () => {
    const pc = computer()
    pc.silent = true
    const t = await run(pc)
    expect(t.asked).toEqual([])
    expect(pc.kept()).toEqual({})
  })

  it('a folder that is not there is neither asked about nor kept', async () => {
    const pc = computer()
    pc.ids.delete(CONFIG)
    await run(pc)
    expect(Object.keys(pc.kept())).toHaveLength(2)
  })
})

describe('macOS and Linux: each start looks before the folders are read', () => {
  it('this user\'s folders: nothing asked, nothing kept', async () => {
    const pc = computer('linux')
    const t = await run(pc)
    expect(t.posix).toHaveBeenCalledTimes(3)
    expect(t.windows).not.toHaveBeenCalled()
    expect(t.asked).toEqual([])
    expect(t.writes()).toBe(0)
  })

  it('another account\'s data folder is asked about at this start, and the answer is kept', async () => {
    const pc = computer('linux')
    pc.owner.set(DATA, SAM)
    const first = await run(pc)
    expect(first.asked).toEqual([folderOfAnotherQuestion('data', DATA, 'sam')])
    expect(first.order).toEqual(['ask', 'goes on'])
    const second = await run(pc)
    expect(second.asked).toEqual([])
    pc.owner.set(DATA, ALEX)
    expect((await run(pc)).asked).toEqual([folderOfAnotherQuestion('data', DATA, 'alex')])
  })

  it('a folder put in the place of one chosen to be used asks again', async () => {
    const pc = computer('linux')
    pc.owner.set(DATA, SAM)
    await run(pc)
    pc.ids.set(DATA, id('99'))
    expect((await run(pc)).asked).toHaveLength(1)
  })

  it('a folder not known: the start goes on, with one log line', async () => {
    const pc = computer('linux')
    pc.owner.set(DATA, UNKNOWN)
    const t = await run(pc)
    expect(t.asked).toEqual([])
    expect(t.notTold).toEqual(['data: it is on a network share'])
  })
})

describe('what tells one folder from another at the same path', () => {
  /** `stat` of a folder on a volume with this number; its file id is the length of its path. */
  const stat = (dev: () => bigint) => ({ stat: async (p: string) => ({ isDirectory: () => true, dev: dev(), ino: BigInt(p.length), birthtimeNs: 9n }) }) as never

  // Mutation to prove this can fail: keep the volume's number on macOS and Linux, where it is given at mount.
  it.each(['linux', 'darwin'] as const)('%s: the volume\'s number is no part of it', async (platform) => {
    expect(await folderIdentity('/d', platform, stat(() => 66306n))).toEqual(await folderIdentity('/d', platform, stat(() => 66305n)))
  })

  // Mutation to prove this can fail: read any failure as no folder.
  it('a folder this user may not look at is there, and is no folder looked at before; a path that leads nowhere holds none', async () => {
    const fails = (code: string) => ({ stat: async () => { throw Object.assign(new Error(code), { code }) } }) as never
    for (const code of ['EPERM', 'EACCES']) expect(await folderIdentity('D:\\d', 'win32', fails(code))).toEqual({ dev: '', ino: '', born: '' })
    for (const code of ['ENOENT', 'ENOTDIR']) expect(await folderIdentity('D:\\d', 'win32', fails(code))).toBeNull()
  })

  it('Windows: another volume is another folder', async () => {
    expect(await folderIdentity('D:\\d', 'win32', stat(() => 8n))).not.toEqual(await folderIdentity('D:\\d', 'win32', stat(() => 7n)))
  })

  it('a folder chosen to be used is not asked about again when its drive has another number', async () => {
    const pc = computer('linux')
    pc.owner.set(DATA, SAM)
    let dev = 66305n
    const identity = (dir: string) => folderIdentity(dir, 'linux', stat(() => dev))
    expect((await run(pc, { identity })).asked).toHaveLength(1)
    dev = 66306n
    expect((await run(pc, { identity })).asked).toEqual([])
  })
})

describe('the question', () => {
  it('is worded with the folder and the account', () => {
    expect(folderOfAnotherQuestion('data', '/d', 'sam')).toBe('Your data folder /d belongs to the account sam of this computer, and that account can change what is in it. Do you want to use it?')
    for (const role of ['resources', 'config'] as const) {
      expect(folderOfAnotherQuestion(role, '/r', 'sam')).toBe('Your resources folder /r belongs to the account sam of this computer, and that account can change what is in it. Do you want to use it?')
    }
  })

  // Mutation to prove this can fail: ask for each of the three folders.
  it('is asked once for a data folder and what is inside it of the same account', async () => {
    const pc = computer('linux')
    for (const d of [DATA, RES, CONFIG]) pc.owner.set(d, SAM)
    const t = await run(pc)
    expect(t.asked).toEqual([folderOfAnotherQuestion('data', DATA, 'sam')])
    expect(Object.values(pc.kept()).map((r) => r.kind === 'other' && r.accepted)).toEqual([true, true, true])
    expect((await run(pc)).asked).toEqual([])
  })

  it('is asked for a resources folder of its own, and for one of another account inside', async () => {
    const pc = computer('linux')
    pc.resources = ELSEWHERE
    pc.ids.set(ELSEWHERE, id('5'))
    pc.ids.set(`${ELSEWHERE}/CONFIG`, id('6'))
    pc.owner.set(DATA, SAM)
    pc.owner.set(ELSEWHERE, SAM)
    pc.owner.set(`${ELSEWHERE}/CONFIG`, ALEX)
    const t = await run(pc)
    expect(t.asked.map((m) => m.split(' ').slice(1, 5).join(' '))).toEqual([
      `data folder ${DATA} belongs`,
      `resources folder ${ELSEWHERE} belongs`,
      `resources folder ${path.posix.join(ELSEWHERE, 'CONFIG')} belongs`,
    ])
  })

  // Mutation to prove this can fail: go on after Quit, or write an answer at Quit.
  it('Quit ends the app there: the start goes no further and nothing is written', async () => {
    const pc = computer('linux')
    pc.resources = ELSEWHERE
    pc.ids.set(ELSEWHERE, id('5'))
    pc.owner.set(DATA, SAM)
    pc.owner.set(ELSEWHERE, ALEX)
    pc.answers.push(true, false)
    const t = pc.start()
    await settle()
    expect(t.quit).toHaveBeenCalledTimes(1)
    expect(t.done()).toBe(false)
    expect(t.asked).toHaveLength(2)
    expect(t.writes()).toBe(0)
  })
})

describe('the message box', () => {
  it('has the app\'s name, the two buttons, and Quit where nothing is chosen', async () => {
    const { dialog } = await import('electron')
    const show = vi.fn(async () => ({ response: 0 }))
    ;(dialog as unknown as { showMessageBox: typeof show }).showMessageBox = show
    expect(await askUseFolder('the question')).toBe(true)
    expect(show).toHaveBeenCalledWith({ type: 'question', title: APP_NAME, message: 'the question', buttons: ['Use this folder', 'Quit'], defaultId: 1, cancelId: 1, noLink: true })
    show.mockResolvedValue({ response: 1 })
    expect(await askUseFolder('the question')).toBe(false)
  })
})

describe('the step stays out of the way', () => {
  it('with the app\'s own looks, a dev or end-to-end run is not looked at', async () => {
    const hold = vi.fn()
    expect(await folderOwnerStep(null, hold)).toBeNull()
    expect(hold).not.toHaveBeenCalled()
  })

  it('a start that already stops, a dev or end-to-end run, and folders that cannot be read are not looked at', async () => {
    const pc = computer('linux')
    pc.owner.set(DATA, SAM)
    for (const over of [{ isDevRun: () => true }, { unreadable: () => 'cannot read' }]) {
      const t = await run(pc, over)
      expect(t.posix).not.toHaveBeenCalled()
      expect(t.asked).toEqual([])
      expect(await t.step).toBeNull()
    }
    const ports = pc.start().ports
    const hold = vi.fn()
    expect(await folderOwnerStep('the move stopped', hold, ports)).toBe('the move stopped')
    expect(hold).not.toHaveBeenCalled()
  })

  // Mutation to prove this can fail: keep the record of the folder that was there before.
  it('Windows: another folder in the place of this user\'s, whose owner cannot be told, is kept as not known and not looked at again', async () => {
    const pc = computer()
    await run(pc)
    pc.ids.set(DATA, id('9'))
    pc.owner.set(DATA, UNKNOWN)
    expect((await run(pc)).asked).toEqual([])
    expect(Object.values(pc.kept()).filter((r) => r.kind === 'unknown')).toEqual([{ kind: 'unknown', version: '2.2.0' }])
    expect((await run(pc)).windows).not.toHaveBeenCalled()
  })

  // Mutation to prove this can fail: keep a folder as this user's by the identity of one that may not be looked at.
  it('Windows: a folder of this user whose identity cannot be read this once is not kept by it', async () => {
    const pc = computer()
    const none = { dev: '', ino: '', born: '' }
    await run(pc, { identity: async () => none })
    expect(pc.kept()).toEqual({})
    await run(pc)
    const before = pc.kept()
    await run(pc, { identity: async () => none })
    expect(pc.kept()).toEqual(before)
    // One kept as not let see, which turns out to be this user's, is not asked about.
    const other = computer()
    other.owner.set(DATA, NOT_LET_SEE)
    await run(other, { identity: async () => none })
    other.owner.set(DATA, OURS)
    expect((await run(other, { identity: async () => none })).asked).toEqual([])
    expect(other.kept()).toEqual({})
  })

  // Mutation to prove this can fail: hold after the wait for the app to be ready.
  it('holds the windows back before it waits for anything', async () => {
    const pc = computer('linux')
    const order: string[] = []
    const t = pc.start({ ready: async () => { order.push('ready') } }, () => { order.push('hold') })
    await t.step
    expect(order).toEqual(['hold', 'ready'])
  })

  // Mutation to prove this can fail: ask where the folders are with the log file open.
  it('nothing goes to the log file from before the folders are asked for until the step is done', async () => {
    const pc = computer('linux')
    pc.owner.set(DATA, SAM)
    const t = pc.start()
    await t.step
    expect(t.log).toEqual(['held', 'folders asked for', 'released'])
    for (const over of [{ unreadable: () => 'cannot read' }, { identity: async () => { throw new Error('gone') } }]) {
      expect((await run(pc, over)).log.at(-1)).toBe('released')
    }
  })

  it('at Quit the log file stays closed', async () => {
    const pc = computer('linux')
    pc.owner.set(DATA, SAM)
    pc.answers.push(false)
    const t = pc.start()
    await settle()
    expect(t.log).toEqual(['held', 'folders asked for'])
  })

  // Mutation to prove this can fail: let the start go on when the question fails.
  it.each(['linux', 'win32'] as const)('%s: a question that cannot be shown stops the start, with the log file still closed', async (platform) => {
    const pc = computer(platform)
    pc.owner.set(DATA, SAM)
    if (platform === 'win32') await run(pc)
    const before = structuredClone(pc.kept())
    const t = await run(pc, { ask: async () => { throw new Error('no display') } })
    expect(await t.step).toBe(folderNotAskedLine('data', DATA))
    expect(folderNotAskedLine('data', DATA)).toBe(`The app could not ask you whether to use your data folder ${DATA}, which may belong to another account. Nothing was changed. Start the app again.`)
    expect(t.log).not.toContain('released')
    expect(pc.kept()).toEqual(before)
    expect(dataFoldersUnreadable()).toBe(folderNotAskedLine('data', DATA))
  })

  it('a look that fails lets the start go on', async () => {
    const pc = computer('linux')
    const t = await run(pc, { identity: async () => { throw new Error('gone') } })
    expect(await t.step).toBeNull()
  })
})

describe('what is kept', () => {
  it('is written to a file of the app\'s own and read back; a file that does not read holds nothing', async () => {
    const kept: KeptFolders = {
      '/a': { kind: 'ours', id: id('1') },
      '/b': { kind: 'other', id: id('2'), owner: '1001', name: 'sam', accepted: true },
      '/c': { kind: 'unknown', version: '2.2.0' },
    }
    await writeKeptFolders(kept)
    expect(await readKeptFolders()).toEqual(kept)
    const { app } = await import('electron')
    const file = path.join(app.getPath('userData'), 'folder-owners.json')
    const fs = await import('node:fs')
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).v).toBe(1)
    fs.writeFileSync(file, JSON.stringify({ v: 1, folders: { '/a': { kind: 'ours' }, '/d': 'x', '/c': kept['/c'] } }))
    expect(await readKeptFolders()).toEqual({ '/c': kept['/c'] })
    fs.writeFileSync(file, '{ damaged')
    expect(await readKeptFolders()).toEqual({})
  })
})

// Mutation to prove these can fail: ask after recoverFirstRunConfig, or before the settings file and the move.
describe('the start of the app', () => {
  const index = readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'main', 'index.ts'), 'utf8').replace(/\r\n/g, '\n')

  it('asks after the settings file and a waiting move, and before the start reads or writes a folder', () => {
    expect(index).toMatch(/const folderMoved = settingsFileStop\(\(\) => \{ movingFolder = true \}\)\s+\.then\(\(stop\) => stop \?\? \(movingFolder \? finishWaitingFolderMove\(\) : null\)\)\s+\.catch\([^\n]*\)\s+(?:\/\/[^\n]*\s+)*\.then\(\(stop\) => folderOwnerStep\(stop, \(\) => \{ movingFolder = true \}\)\)/)
    expect(index.indexOf('folderOwnerStep(stop,')).toBeLessThan(index.indexOf('void folderMoved.then('))
    expect(index.indexOf('void folderMoved.then(')).toBeLessThan(index.indexOf('recoverFirstRunConfig()'))
  })
})
