// HOST QUARANTINE: gives temp folders to other accounts (icacls /setowner, sudo chown), makes and removes a test account of the computer, and starts processes. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// Whose a folder is (src/main/folder-owner.ts), asked of the real system: on
// Windows a folder handed to the built-in Guest, one to LOCAL SERVICE and one
// to an account that is then removed; on macOS and Linux a folder of root's
// and, where the runner may use sudo, one of another account and one of an id
// with no account. GitHub's runners have the rights these cases need, so there a
// right that cannot be used fails its case with what was said; elsewhere that
// case is skipped with a note. An account is made on GitHub's runners only.
import { describe, it, expect, afterAll, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { accountName, posixFolderPorts, whosePosixFolder, whoseWindowsFolders, windowsFolderPorts } from '../../../src/main/folder-owner'
import { fileOwner, settingsFileStop, type SettingsFilePorts } from '../../../src/main/folder-owner-start'
import { readFolderOwnersWindows, runWindowsPowerShell, nativeOwnerOnlyTools } from '../../../src/main/owner-only-folders'

const IS_WIN = process.platform === 'win32'
const PREFIX = 'ccc-folder-owner-real-'
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const ICACLS = path.join(SYSTEM32, 'icacls.exe')
const NET = path.join(SYSTEM32, 'net.exe')
/** Several real Windows PowerShell calls: the read bounds each at 30 s. */
const REAL_MS = 150_000
const ON_GITHUB = process.env.GITHUB_ACTIONS === 'true'
const made: string[] = []

/** Runs a program that needs a right: true where it ran. Elsewhere than on GitHub's runners, false where it did
 *  not; on them it throws, with what the program said. */
function ran(program: string, args: string[]): boolean {
  try {
    execFileSync(program, args, { stdio: 'pipe', windowsHide: true, timeout: 30_000 })
    return true
  } catch (err) {
    if (!ON_GITHUB) return false
    const out = err as Error & { stdout?: unknown }
    throw new Error(`${out.message} ${String(out.stdout ?? '')}`)
  }
}

function tempDir(): string {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)))
  made.push(d)
  return d
}

afterAll(() => {
  // TEST CLEANUP GUARD: only this suite's own folders, by their prefix and parent.
  const tmpReal = fs.realpathSync.native(os.tmpdir())
  for (const d of made.splice(0)) {
    if (!path.basename(d).startsWith(PREFIX) || path.dirname(d) !== tmpReal) continue
    try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }) } catch { /* a folder given away may need the runner to be cleared */ }
  }
})

describe.runIf(IS_WIN)('Windows: a real folder\'s owner', () => {
  const giveTo = (dir: string, sid: string): boolean => ran(ICACLS, [dir, '/setowner', `*${sid}`])
  const sidOf = async (account: string): Promise<string> => (await runWindowsPowerShell(`([Security.Principal.NTAccount]'${account}').Translate([Security.Principal.SecurityIdentifier]).Value`, {})).trim()
  const guestSid = (): Promise<string> => sidOf('Guest')

  const NEEDS_ELEVATION = 'giving a folder to another account needs an administrator\'s elevated process'

  it('this user\'s own folder is ours; the Guest\'s is another account\'s by name; LOCAL SERVICE\'s is not known', async (ctx) => {
    const mine = tempDir()
    const guests = tempDir()
    const service = tempDir()
    if (!giveTo(guests, await guestSid()) || !giveTo(service, 'S-1-5-19')) return ctx.skip(NEEDS_ELEVATION)
    const got = await whoseWindowsFolders([mine, guests, service], windowsFolderPorts())
    expect(got?.map((w) => w.kind)).toEqual(['ours', 'other', 'unknown'])
    expect(got?.[1]).toMatchObject({ kind: 'other', name: expect.stringMatching(/\\Guest$/i) })
  }, REAL_MS)

  it('a junction of this user to the Guest\'s folder is the Guest\'s', async (ctx) => {
    const guests = tempDir()
    const link = path.join(tempDir(), 'data')
    if (!giveTo(guests, await guestSid())) return ctx.skip(NEEDS_ELEVATION)
    fs.symlinkSync(guests, link, 'junction')
    try {
      const got = await whoseWindowsFolders([link], windowsFolderPorts())
      expect(got?.[0]).toMatchObject({ kind: 'other', name: expect.stringMatching(/\\Guest$/i) })
    } finally {
      // The link only, never what it leads to.
      fs.rmdirSync(link)
    }
  }, REAL_MS)

  // icacls gives a folder only to an id it can look up, so the account is there when the folder is given and gone
  // when it is read: the folder of a drive kept from an older Windows.
  it('a folder whose account the computer no longer has is not known', async (ctx) => {
    if (!ON_GITHUB) return ctx.skip('a test account is made on GitHub\'s runners only')
    const ACCOUNT = 'cccowner'
    const nobodys = tempDir()
    ran(NET, ['user', ACCOUNT, `Aa1!${randomBytes(5).toString('hex')}`, '/add'])
    try {
      const sid = await sidOf(ACCOUNT)
      expect(sid).toMatch(/^S-1-5-21-/)
      giveTo(nobodys, sid)
      expect((await whoseWindowsFolders([nobodys], windowsFolderPorts()))?.[0]).toMatchObject({ kind: 'other', owner: sid, name: expect.stringMatching(/\\cccowner$/i) })
    } finally {
      ran(NET, ['user', ACCOUNT, '/delete'])
    }
    expect((await whoseWindowsFolders([nobodys], windowsFolderPorts()))?.map((w) => w.kind)).toEqual(['unknown'])
  }, REAL_MS)

  it('a junction at the path itself is told from a folder and from nothing there', async () => {
    const data = tempDir()
    const link = path.join(tempDir(), 'link')
    fs.symlinkSync(data, link, 'junction')
    try {
      const { isLink } = windowsFolderPorts()
      expect([await isLink(link), await isLink(data), await isLink(link + 'x')]).toEqual([true, false, false])
    } finally {
      // The link only, never what it leads to.
      fs.rmdirSync(link)
    }
  })

  // An administrator's elevated process holds the right to back up files, which reads any folder: it is given the owner.
  // An ordinary one is refused, which the error's id tells. Both are another account's, in either language mode.
  it('a folder of another account that does not let this user read its rights is another account\'s', async (ctx) => {
    const theirs = tempDir()
    const me = (await runWindowsPowerShell('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value', {})).trim()
    if (!ran(ICACLS, [theirs, '/deny', `*${me}:(RC)`]) || !giveTo(theirs, await guestSid())) return ctx.skip(NEEDS_ELEVATION)
    for (const mode of ['FullLanguage', 'ConstrainedLanguage']) {
      const read = await readFolderOwnersWindows([theirs, tempDir()], nativeOwnerOnlyTools, (script, env) =>
        runWindowsPowerShell(`$ExecutionContext.SessionState.LanguageMode = '${mode}'\n` + script, env))
      const theirRead = read?.folders[0]
      if (theirRead?.error) expect(theirRead, mode).toEqual({ missing: false, error: true, refused: true, owner: '', name: '' })
      else expect(theirRead?.name, mode).toMatch(/\\Guest$/i)
      expect(read?.folders[1], mode).toMatchObject({ error: false, refused: false })
    }
    expect((await whoseWindowsFolders([theirs], windowsFolderPorts()))?.map((w) => w.kind)).toEqual(['other'])
  }, REAL_MS)

  it('the names come back under Constrained Language Mode as well', async () => {
    const read = await readFolderOwnersWindows([tempDir()], nativeOwnerOnlyTools, (script, env) =>
      runWindowsPowerShell("$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'\n" + script, env))
    expect(read?.folders[0]).toMatchObject({ error: false, missing: false })
    expect(read?.folders[0].name).toMatch(/\\/)
  }, REAL_MS)
})

describe.runIf(!IS_WIN)('macOS and Linux: a real folder\'s owner', () => {
  const sudo = (...args: string[]): boolean => ran('sudo', ['-n', ...args])
  const ACCOUNT = 'cccowner'
  const UID = process.platform === 'darwin' ? 777 : 3777
  const NO_ACCOUNT_UID = 3999
  let madeAccount = false
  /** A test account, made on GitHub's runners only, which are thrown away after the run. On macOS the record
   *  first, then each thing it needs, one command each. */
  const makeAccount = (): void => {
    if (process.platform !== 'darwin') {
      sudo('useradd', '--uid', String(UID), '--no-create-home', ACCOUNT)
      madeAccount = true
      return
    }
    const record = `/Users/${ACCOUNT}`
    sudo('dscl', '.', '-create', record)
    madeAccount = true
    for (const [key, value] of [['UniqueID', String(UID)], ['PrimaryGroupID', '20'], ['NFSHomeDirectory', record], ['UserShell', '/bin/zsh']]) {
      sudo('dscl', '.', '-create', record, key, value)
    }
    sudo('dscacheutil', '-flushcache')
  }
  afterAll(() => {
    if (!madeAccount) return
    if (process.platform === 'darwin') sudo('dscl', '.', '-delete', `/Users/${ACCOUNT}`)
    else sudo('userdel', ACCOUNT)
  })
  const whose = (dir: string) => whosePosixFolder(dir, posixFolderPorts())

  it('a folder of this user and a folder of root are ours', async () => {
    expect(await whose(tempDir())).toEqual({ kind: 'ours' })
    expect(await whose('/usr')).toEqual({ kind: 'ours' })
  })

  it('a folder of an id with no account is not known', async (ctx) => {
    const d = tempDir()
    if (!sudo('chown', String(NO_ACCOUNT_UID), d)) return ctx.skip('needs sudo without a password')
    expect((await whose(d)).kind).toBe('unknown')
    sudo('chown', String(process.getuid!()), d)
  })

  it('a folder and a settings file of another account are that account\'s, by name', async (ctx) => {
    if (!ON_GITHUB) return ctx.skip('a test account is made on GitHub\'s runners only, with sudo')
    makeAccount()
    expect(await accountName(UID)).toBe(ACCOUNT)
    const d = tempDir()
    const file = path.join(d, 'platform-config.json')
    fs.writeFileSync(file, '{}')
    expect(sudo('chown', String(UID), file)).toBe(true)
    const ports: SettingsFilePorts = {
      platform: process.platform, isDevRun: () => false, me: process.getuid!(), locations: () => [file],
      ownerOf: fileOwner, nameOf: accountName, holdLog: async () => {}, notTold: () => {},
    }
    expect(await settingsFileStop(() => {}, ports)).toContain(`belongs to the account ${ACCOUNT}: ${file}.`)
    expect(sudo('chown', String(UID), d)).toBe(true)
    expect(await whose(d)).toEqual({ kind: 'other', name: ACCOUNT, owner: String(UID) })
    sudo('chown', '-R', String(process.getuid!()), d)
  })
})
