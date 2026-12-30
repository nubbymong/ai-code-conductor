// Whose a file or a folder is (src/main/folder-owner.ts). Every answer here
// comes from recorded texts and values handed in; no program is started and no
// right is read from this computer.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as path from 'path'

const h = vi.hoisted(() => ({
  execFile: vi.fn(),
}))
vi.mock('child_process', () => ({ execFile: h.execFile, execFileSync: vi.fn() }))

import { ID_PROGRAM, NAME_LIMIT_MS, accountName, whosePosixFolder, whoseSid, whoseUid, whoseWindowsFolders } from '../../../src/main/folder-owner'
import { OWNER_ONLY_DIRS_ENV, OWNER_ONLY_NAMES_ENV, OWNER_ONLY_READ_SCRIPT, readFolderOwnersWindows } from '../../../src/main/owner-only-folders'

const ME = 1000
const names = new Map<number, string>([[1001, 'sam'], [501, 'alex'], [65534, 'nobody'], [99, '_unknown'], [33, 'www-data'], [4294967294, 'nobody']])
const ports = (platform: NodeJS.Platform, me = ME) => ({ platform, me, nameOf: vi.fn(async (uid: number) => names.get(uid) ?? null) })

describe('whose a file is, by the id that owns it (macOS, Linux)', () => {
  it.each(['linux', 'darwin'] as const)('%s: this user\'s and root\'s are ours, and no name is asked for', async (platform) => {
    const p = ports(platform)
    expect(await whoseUid(ME, p)).toEqual({ kind: 'ours' })
    expect(await whoseUid(0, p)).toEqual({ kind: 'ours' })
    expect(p.nameOf).not.toHaveBeenCalled()
  })

  it('linux: the account of a person is another account\'s, by name', async () => {
    expect(await whoseUid(1001, ports('linux'))).toEqual({ kind: 'other', name: 'sam', owner: '1001' })
  })

  it('macOS: the account of a person is another account\'s, from 501', async () => {
    expect(await whoseUid(501, ports('darwin', 502))).toEqual({ kind: 'other', name: 'alex', owner: '501' })
  })

  it.each([
    ['linux', 65534, 'nobody'],
    ['linux', 33, 'a service account'],
    ['linux', 70000, 'an id with no account'],
    ['darwin', 99, 'the unknown user'],
    ['darwin', 4294967294, 'nobody'],
    ['darwin', 33, 'a service account'],
  ] as const)('%s: %i (%s) is not known', async (platform, uid) => {
    expect((await whoseUid(uid, ports(platform))).kind).toBe('unknown')
  })

  // Mutation to prove this can fail: end a person's range at the computer's own accounts.
  it('linux: an account of a directory, far above the computer\'s own ids, is another account\'s, by name', async () => {
    const p = { platform: 'linux' as const, me: ME, nameOf: async () => 'CORP\\sam' }
    for (const uid of [70001, 1234601103, 1896200011]) expect(await whoseUid(uid, p)).toEqual({ kind: 'other', name: 'CORP\\sam', owner: String(uid) })
    for (const uid of [65534, 65535, 4294967294, 4294967295]) expect((await whoseUid(uid, p)).kind).toBe('unknown')
  })

  // Mutation to prove this can fail: read the ids outside a person's range as persons' and go by the name alone.
  it('the id of nobody is not a person\'s, whatever a system calls it', async () => {
    const p = { platform: 'linux' as const, me: ME, nameOf: async () => 'nfsnobody' }
    expect((await whoseUid(65534, p)).kind).toBe('unknown')
  })

  it('an id no account here has is not known', async () => {
    expect((await whoseUid(4000, ports('linux'))).kind).toBe('unknown')
  })

  it('a name that is nobody, or a system\'s own, is not a person', async () => {
    const p = { platform: 'linux' as const, me: ME, nameOf: async () => 'nobody' }
    expect((await whoseUid(1500, p)).kind).toBe('unknown')
    expect((await whoseUid(1500, { ...p, nameOf: async () => '_daemon' })).kind).toBe('unknown')
  })
})

describe('the name of an account', () => {
  const answer = (err: Error | null, out: string): void => {
    h.execFile.mockImplementation((_file: string, _args: string[], _opts: unknown, done: (e: Error | null, o: string) => void) => done(err, out))
  }
  beforeEach(() => { h.execFile.mockReset() })

  it('is asked of id, by its full path, with a limit', async () => {
    answer(null, 'sam\n')
    expect(await accountName(1001)).toBe('sam')
    expect(ID_PROGRAM).toBe('/usr/bin/id')
    expect(NAME_LIMIT_MS).toBe(2000)
    expect(h.execFile).toHaveBeenCalledTimes(1)
    expect(h.execFile.mock.calls[0].slice(0, 3)).toEqual(['/usr/bin/id', ['-un', '1001'], { timeout: 2000 }])
  })

  it.each([
    ['the program says there is no such account', new Error('no such user'), ''],
    ['the answer is the id itself', null, '1001\n'],
    ['the answer is empty', null, '\n'],
  ])('is null when %s', async (_what, err, out) => {
    answer(err, out)
    expect(await accountName(1001)).toBeNull()
  })

  it('is null when the program cannot be started', async () => {
    h.execFile.mockImplementation(() => { throw new Error('spawn EACCES') })
    expect(await accountName(1001)).toBeNull()
  })
})

// -- Windows -----------------------------------------------------------------

const USER = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
const OTHER = 'S-1-5-21-1111111111-2222222222-3333333333-1002'
const ELSEWHERE = 'S-1-5-21-4444444444-5555555555-6666666666-1004'
/** A folder as the read answers it: its owner and rights as SDDL, and the owner's name as the codes of its characters. */
const folder = (sddl: string, name: string, over: Record<string, unknown> = {}) => ({ missing: false, attributes: 16, sddl, error: false, name: [...name].map((c) => c.charCodeAt(0)), ...over })
/** The rights a second drive gives: signed-in users may change what is in the folder. */
const USERS_MAY_WRITE = 'D:AI(A;ID;FA;;;BA)(A;OICIIOID;GA;;;BA)(A;ID;FA;;;SY)(A;ID;0x1301bf;;;AU)(A;OICIIOID;SDGXGWGR;;;AU)(A;ID;0x1200a9;;;BU)'

const whoami = { run: vi.fn(async () => ({ code: 0, stdout: `"PC\\me","${USER}"\r\n` })) }
const answering = (folders: unknown[]) => vi.fn(async (_script: string, _env: Record<string, string>) => JSON.stringify(folders))
const refusedErr = (): Error => Object.assign(new Error('EPERM'), { code: 'EPERM' })
/** A drive of this computer: its root leads nowhere else, and each path on it leads where `leads` says. */
const onDisk = (leads: () => Promise<string>) => async (p: string): Promise<string> => (path.win32.parse(p).root === p ? p : leads())
/** Paths that lead where they are named in `at`; a function there fails or answers itself, and any other leads nowhere else. */
const leading = (at: Record<string, string | (() => Promise<string>)>) => async (p: string): Promise<string> => { const to = at[p] ?? p; return typeof to === 'string' ? to : to() }
/** Whose each of these folders is, with the read's answer recorded and a folder's real path as named. */
async function judge(dirs: string[], folders: unknown[], realpath: (p: string) => Promise<string> = async (p) => p, isLink = false) {
  const read = answering(folders)
  const out = await whoseWindowsFolders(dirs, { realpath, isLink: async () => isLink, read: (d) => readFolderOwnersWindows(d, whoami, read) })
  return { out, read }
}

describe('Windows: who owns a folder, read in one call', () => {
  it('asks the user by whoami, then one read of every folder, with the names asked for', async () => {
    const read = answering([folder(`O:${USER}G:DUD:PAI(A;OICI;FA;;;${USER})`, 'PC\\me'), folder(`O:${OTHER}G:DUD:AI`, 'PC\\sam')])
    const got = await readFolderOwnersWindows(['D:\\data', 'D:\\res'], whoami, read)
    expect(got).toEqual({
      user: USER,
      folders: [
        { missing: false, error: false, refused: false, owner: USER, name: 'PC\\me' },
        { missing: false, error: false, refused: false, owner: OTHER, name: 'PC\\sam' },
      ],
    })
    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0][0]).toBe(OWNER_ONLY_READ_SCRIPT)
    expect(read.mock.calls[0][1]).toMatchObject({ [OWNER_ONLY_NAMES_ENV]: '1' })
  })

  // Mutation to prove this can fail: take every read that failed for a refused one.
  it('only an error Windows gives for a refused read counts as refused', async () => {
    const failed = (over: Record<string, unknown>) => ({ missing: false, attributes: 16, sddl: null, error: true, ...over })
    const got = await readFolderOwnersWindows(['D:\\a', 'D:\\b', 'D:\\c', 'D:\\d'], whoami, answering([failed({ refused: true }), failed({ refused: false }), failed({}), { ...folder(`O:${USER}G:DUD:AI`, 'PC\\me'), refused: true }]))
    expect(got?.folders.map((f) => f.refused)).toEqual([true, false, false, false])
    expect(OWNER_ONLY_READ_SCRIPT).toContain('$r.refused = [string]$_.FullyQualifiedErrorId -like "*Unauthorized*"')
  })

  it('a name in any language comes back whole', async () => {
    const read = answering([folder(`O:${OTHER}G:DUD:AI`, 'PC\\Zoë Ünal')])
    expect((await readFolderOwnersWindows(['D:\\data'], whoami, read))?.folders[0].name).toBe('PC\\Zoë Ünal')
  })

  it.each([
    ['the user cannot be named', { run: async () => ({ code: 1, stdout: '' }) }, answering([])],
    ['the read gives nothing', whoami, vi.fn(async () => '')],
    ['the read throws', whoami, vi.fn(async () => { throw new Error('timed out') })],
    ['the read answers for another number of folders', whoami, answering([])],
  ])('is null when %s', async (_what, tools, read) => {
    expect(await readFolderOwnersWindows(['D:\\data'], tools as never, read as never)).toBeNull()
  })

  it.each([
    ['this user', USER],
    ['SYSTEM', 'S-1-5-18'],
    ['the Administrators group', 'S-1-5-32-544'],
  ])('%s: ours', (_who, owner) => {
    expect(whoseSid({ missing: false, error: false, refused: false, owner, name: 'x' }, USER)).toEqual({ kind: 'ours' })
  })

  it.each([
    ['an account of this computer', OTHER, 'PC\\sam'],
    ['an account signed in through a work or school directory', 'S-1-12-1-100-200-300-400', 'AzureAD\\sam'],
    ['the built-in Guest', 'LG', 'PC\\Guest'],
    ['the built-in Administrator, when the user is another', 'LA', 'PC\\Administrator'],
  ])('%s: another account, by name', (_who, owner, name) => {
    expect(whoseSid({ missing: false, error: false, refused: false, owner, name }, USER)).toEqual({ kind: 'other', name, owner })
  })

  // Mutation to prove this can fail: read a service account's id as a person's.
  it.each([
    ['LOCAL SERVICE', 'LS', 'NT AUTHORITY\\LOCAL SERVICE'],
    ['a service account', 'S-1-5-80-1-2-3-4-5', 'NT SERVICE\\TrustedInstaller'],
    ['Everyone, as a volume without rights answers', 'WD', '\\Everyone'],
    ['an owner no account here has, given as its id in SDDL, as Windows PowerShell gives it', ELSEWHERE, `O:${ELSEWHERE}`],
    ['an owner no account here has, given as its bare id', ELSEWHERE, ELSEWHERE],
    ['an owner with no name', ELSEWHERE, ''],
    ['no owner', '', ''],
  ])('%s: not known', (_who, owner, name) => {
    expect(whoseSid({ missing: false, error: false, refused: false, owner, name }, USER).kind).toBe('unknown')
  })

  it('a folder that could not be read, or is not there, is not known', () => {
    expect(whoseSid({ missing: false, error: true, refused: false, owner: '', name: '' }, USER).kind).toBe('unknown')
    expect(whoseSid({ missing: true, error: false, refused: false, owner: '', name: '' }, USER).kind).toBe('unknown')
  })

  // Mutation to prove this can fail: read a refused look as one that failed.
  it('a folder this user is not let see the owner of is another account\'s, with no name, also where its path cannot be followed', async () => {
    const refused = { missing: false, attributes: 22, sddl: null, error: true, refused: true }
    const NOT_LET_SEE = { kind: 'other', name: '', owner: '' }
    expect((await judge(['D:\\data'], [refused])).out).toEqual([NOT_LET_SEE])
    expect((await judge(['D:\\data'], [refused], onDisk(async () => { throw refusedErr() }))).out).toEqual([NOT_LET_SEE])
    // An answer that says it was refused and holds no error is no refusal.
    expect((await judge(['D:\\data'], [folder(`O:${USER}G:DUD:AI`, 'PC\\me', { refused: true })])).out).toEqual([{ kind: 'ours' }])
  })
})

// The installs that start as they did: no question, no wait, nothing new on screen.
describe('the folders of an ordinary install are never another account\'s', () => {
  it('a folder on a Dev Drive that lets signed-in users write, owned by this user', async () => {
    const { out } = await judge(['F:\\AI\\resources'], [folder(`O:${USER}G:DU${USERS_MAY_WRITE}`, 'PC\\me')])
    expect(out).toEqual([{ kind: 'ours' }])
  })

  it('a data folder on a second drive, owned by the Administrators group', async () => {
    const { out } = await judge(['D:\\app data'], [folder(`O:BAG:SY${USERS_MAY_WRITE}`, 'BUILTIN\\Administrators')])
    expect(out).toEqual([{ kind: 'ours' }])
  })

  // Mutation to prove this can fail: read the owner a share reports.
  it('a folder on a network drive: not known, and nothing is asked of it', async () => {
    const { out, read } = await judge(['Z:\\data'], [], async () => '\\\\server\\share\\data')
    expect(out?.map((w) => w.kind)).toEqual(['unknown'])
    expect(read).not.toHaveBeenCalled()
  })

  it('a stick formatted with exFAT, which keeps no owner: not known', async () => {
    const { out } = await judge(['E:\\data'], [folder('O:WDG:WDD:NO_ACCESS_CONTROL', '\\Everyone')])
    expect(out?.map((w) => w.kind)).toEqual(['unknown'])
  })

  it.each([
    ['its id in SDDL, as Windows PowerShell gives it', `O:${ELSEWHERE}`],
    ['its bare id', ELSEWHERE],
    ['nothing', ''],
  ])('a drive kept from an older Windows, whose owner is named by %s: not known', async (_how, name) => {
    const { out } = await judge(['D:\\old'], [folder(`O:${ELSEWHERE}G:DUD:AI(A;OICIID;FA;;;SY)`, name)])
    expect(out?.map((w) => w.kind)).toEqual(['unknown'])
  })

  it('a home folder on a server, which shows its files as owned by nobody: not known', async () => {
    const posix = { platform: 'linux' as const, me: ME, nameOf: async () => 'nobody', lstat: async () => ({ uid: 65534, isSymbolicLink: () => false }), stat: async () => ({ uid: 65534 }) }
    expect((await whosePosixFolder('/home/me/data', posix)).kind).toBe('unknown')
  })

  it('a path that cannot be followed is not known when it is this user\'s as named, and one that names a volume is read', async () => {
    const gone = await judge(['D:\\gone'], [folder(`O:${USER}G:DUD:AI`, 'PC\\me')], async () => { throw new Error('ENOENT') })
    expect(gone.out?.map((w) => w.kind)).toEqual(['unknown'])
    const share = await judge(['\\\\server\\share\\data'], [], async () => { throw new Error('ENOENT') })
    expect(share.out?.map((w) => w.kind)).toEqual(['unknown'])
    expect(share.read).not.toHaveBeenCalled()
    const volume = await judge(['D:\\data'], [folder(`O:${USER}G:DUD:AI`, 'PC\\me')], async () => '\\\\?\\Volume{1a2b}\\data')
    expect(volume.out).toEqual([{ kind: 'ours' }])
  })

  it('a read that gives no answer is no answer at all', async () => {
    const { out } = await judge(['D:\\data'], [])
    expect(out).toBeNull()
  })
})

// A junction or a link: it and the folder it leads to both count, as on macOS and Linux.
describe('Windows: a folder whose path leads elsewhere', () => {
  const mine = folder(`O:${USER}G:DUD:AI`, 'PC\\me')
  const sams = folder(`O:${OTHER}G:DUD:AI`, 'PC\\sam')
  const services = folder('O:LSG:LSD:AI', 'NT AUTHORITY\\LOCAL SERVICE')
  const to = async () => 'E:\\theirs\\data'
  const SAM = { kind: 'other', name: 'PC\\sam', owner: OTHER }
  /** As `judge`, with the read answering each path it is asked by what is recorded at that path. */
  async function judgeAt(dirs: string[], at: Record<string, unknown>, realpath: (p: string) => Promise<string> = to) {
    const read = vi.fn(async (_script: string, env: Record<string, string>) => JSON.stringify(env[OWNER_ONLY_DIRS_ENV].split('\n').map((d) => at[d])))
    const out = await whoseWindowsFolders(dirs, { realpath, isLink: async () => true, read: (d) => readFolderOwnersWindows(d, whoami, read) })
    return { out, read }
  }

  // Mutation to prove this can fail: leave a link unread where it leads to a share.
  it('a link of another account that leads to a share, or that cannot be followed, is that account\'s; one of this user is not known', async () => {
    for (const leads of [onDisk(async () => '\\\\server\\share\\data'), onDisk(async () => { throw new Error('ENOENT') })]) {
      const theirs = await judgeAt(['D:\\data'], { 'D:\\data': sams }, leads)
      expect(theirs.out).toEqual([SAM])
      expect(theirs.read.mock.calls[0][1]).toMatchObject({ [OWNER_ONLY_DIRS_ENV]: 'D:\\data' })
      expect((await judgeAt(['D:\\data'], { 'D:\\data': mine }, leads)).out?.map((w) => w.kind)).toEqual(['unknown'])
    }
  })

  // Mutation to prove this can fail: take what a link leads to for not known whatever the error is.
  it('a link of this user to a folder this user may not look at is one not let see; the link\'s owner comes first when it has a name', async () => {
    for (const code of ['EPERM', 'EACCES']) {
      const leads = leading({ 'D:\\data': async () => { throw Object.assign(new Error(code), { code }) } })
      expect((await judgeAt(['D:\\data'], { 'D:\\data': mine }, leads)).out, code).toEqual([{ kind: 'other', name: '', owner: '' }])
      expect((await judgeAt(['D:\\data'], { 'D:\\data': sams }, leads)).out, code).toEqual([SAM])
    }
  })

  // Mutation to prove this can fail: ask about every path that is refused, a link or not.
  it('a folder of this user whose path is refused and that is no link is not known, not another account\'s', async () => {
    const leads = leading({ 'D:\\data': async () => { throw refusedErr() } })
    expect((await judge(['D:\\data'], [mine], leads, false)).out?.map((w) => w.kind)).toEqual(['unknown'])
  })

  // Mutation to prove this can fail: judge a share by the text of the path alone.
  it.each([
    ['on a network drive', { 'Z:\\': '\\\\server\\share\\' }],
    ['on a network drive, in a folder this user may not look at', { 'Z:\\': '\\\\server\\share\\', 'Z:\\work': async () => { throw refusedErr() } }],
    ['in a folder that leads to a share', { 'Z:\\work': '\\\\server\\share\\w' }],
    ['on a drive that does not say where it leads', { 'Z:\\': async () => { throw refusedErr() }, 'Z:\\work': async () => { throw refusedErr() } }],
  ])('a link, or a path that cannot be followed, %s is not read and not known', async (_where, at) => {
    const all: Record<string, string | (() => Promise<string>)> = at
    const dir = 'Z:\\work\\data'
    const parent = all['Z:\\work'] ?? '\\\\server\\share\\work'
    for (const data of ['\\\\server\\share\\real', async () => { throw refusedErr() }]) {
      const got = await judgeAt([dir], { [dir]: sams }, leading({ ...all, 'Z:\\work': parent, [dir]: data }))
      expect(got.out?.map((w) => w.kind)).toEqual(['unknown'])
      expect(got.read).not.toHaveBeenCalled()
    }
  })

  it('a refused path in a folder that is refused too is read as named where its drive is of this computer', async () => {
    const no = async () => { throw refusedErr() }
    const got = await judgeAt(['D:\\work\\data'], { 'D:\\work\\data': sams }, leading({ 'D:\\work': no, 'D:\\work\\data': no }))
    expect(got.out).toEqual([SAM])
  })

  it('of two accounts, the one with a name is given', async () => {
    const refused = { missing: false, attributes: 16, sddl: null, error: true, refused: true }
    expect((await judgeAt(['D:\\data'], { 'D:\\data': refused, 'E:\\theirs\\data': sams })).out).toEqual([SAM])
    expect((await judgeAt(['D:\\data'], { 'D:\\data': mine, 'E:\\theirs\\data': refused })).out).toEqual([{ kind: 'other', name: '', owner: '' }])
  })

  // Mutation to prove this can fail: read only the path as named.
  it('a junction of this user to a folder of another account is that account\'s, by one read of both', async () => {
    const { out, read } = await judgeAt(['D:\\data'], { 'D:\\data': mine, 'E:\\theirs\\data': sams })
    expect(out).toEqual([SAM])
    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0][1]).toMatchObject({ [OWNER_ONLY_DIRS_ENV]: 'D:\\data\nE:\\theirs\\data' })
  })

  it('a junction of another account to a folder of this user is that account\'s', async () => {
    expect((await judgeAt(['D:\\data'], { 'D:\\data': sams, 'E:\\theirs\\data': mine })).out).toEqual([SAM])
  })

  it('a junction that leads to a folder that is not known is not known; both of this user are ours', async () => {
    expect((await judgeAt(['D:\\data'], { 'D:\\data': mine, 'E:\\theirs\\data': services })).out?.map((w) => w.kind)).toEqual(['unknown'])
    expect((await judgeAt(['D:\\data'], { 'D:\\data': mine, 'E:\\theirs\\data': mine })).out).toEqual([{ kind: 'ours' }])
  })

  it('the answers stay with their folders', async () => {
    const at = { 'C:\\a': mine, 'D:\\data': mine, 'E:\\theirs\\data': sams, 'C:\\b': mine }
    const { out } = await judgeAt(['C:\\a', 'D:\\data', 'C:\\b'], at, async (p) => (p === 'D:\\data' ? 'E:\\theirs\\data' : p))
    expect(out).toEqual([{ kind: 'ours' }, SAM, { kind: 'ours' }])
  })

  it('a path spelled in another case leads nowhere else, and is read once', async () => {
    const { out, read } = await judgeAt(['d:\\DATA'], { 'd:\\DATA': mine }, async () => 'D:\\data')
    expect(out).toEqual([{ kind: 'ours' }])
    expect(read.mock.calls[0][1]).toMatchObject({ [OWNER_ONLY_DIRS_ENV]: 'd:\\DATA' })
  })
})

// -- macOS and Linux, a folder -------------------------------------------------

describe('whose a folder is (macOS, Linux)', () => {
  const posix = (own: number, target = own, link = false) => ({
    platform: 'linux' as const,
    me: ME,
    nameOf: async (uid: number) => names.get(uid) ?? null,
    lstat: async () => ({ uid: own, isSymbolicLink: () => link }),
    stat: async () => ({ uid: target }),
  })

  it('this user\'s is ours, another person\'s is theirs', async () => {
    expect(await whosePosixFolder('/srv/d', posix(ME))).toEqual({ kind: 'ours' })
    expect(await whosePosixFolder('/srv/d', posix(1001))).toEqual({ kind: 'other', name: 'sam', owner: '1001' })
  })

  it('for a link, the link and the folder it leads to both count', async () => {
    expect((await whosePosixFolder('/srv/d', posix(1001, ME, true))).kind).toBe('other')
    expect((await whosePosixFolder('/srv/d', posix(ME, 1001, true))).kind).toBe('other')
    expect((await whosePosixFolder('/srv/d', posix(ME, 65534, true))).kind).toBe('unknown')
    expect((await whosePosixFolder('/srv/d', posix(ME, ME, true))).kind).toBe('ours')
  })

  // Mutation to prove this can fail: let a failed look at what the link leads to end the whole look.
  it('a link to a folder that may not be looked at: the link still counts', async () => {
    const stat = async () => { throw Object.assign(new Error('no'), { code: 'EACCES' }) }
    expect(await whosePosixFolder('/srv/d', { ...posix(1001, ME, true), stat })).toEqual({ kind: 'other', name: 'sam', owner: '1001' })
    expect((await whosePosixFolder('/srv/d', { ...posix(ME, ME, true), stat })).kind).toBe('unknown')
  })

  it('a folder that cannot be looked at, or does not answer in time, is not known', async () => {
    const no = { ...posix(ME), lstat: async () => { throw new Error('EACCES') } }
    expect((await whosePosixFolder('/srv/d', no)).kind).toBe('unknown')
    vi.useFakeTimers()
    try {
      const late = whosePosixFolder('/srv/d', { ...posix(ME), lstat: () => new Promise<never>(() => {}) })
      await vi.advanceTimersByTimeAsync(NAME_LIMIT_MS)
      expect((await late).kind).toBe('unknown')
    } finally {
      vi.useRealTimers()
    }
  })
})
