// The Windows folder-rights step (hardenDirAclWindows, and
// its off-thread twin hardenCredentialDirOffThread) read a folder's list from
// what icacls printed, decoded as UTF-8. icacls prints in the console's OEM
// code page. Measured on a Windows 11 VM (OEM code page 437), for a folder
// named with an e-acute, an L-stroke, a z-acute and two Japanese characters:
// the e-acute came out as byte 0x82 (U+FFFD once read as UTF-8), the L-stroke
// and the z-acute as a plain L and z, and the Japanese characters as `??`;
// the same after `chcp 65001`. So an account or a folder named with such a
// character never matched: not the user's own entry, not the path icacls
// echoes ahead of the first entry. A read now saves the list as SDDL
// (`icacls <folder> /save <file> /Q`, UTF-16, every account by SID), and the
// user's own entries are found by the SID whoami.exe gives.
//
// What these cases hold it to, on the main thread and off it alike:
//   - a user whose account name holds such characters, in a folder whose
//     path holds them: the folder ends with the user and SYSTEM alone, a
//     broad entry gone, no "not narrowed" line, and the next call reads once
//     and writes nothing;
//   - a broad entry listed first on a folder whose path holds them is
//     removed like any other, and stays removed;
//   - every read saves to a file of its own in this user's temp folder,
//     quietly, and the file is gone once the read has answered;
//   - the computer's built-in Administrator, whose entries a saved list
//     names LA and not by SID, is known as the user all the same;
//   - with no SID from whoami, nothing is written, one fixed line says so
//     once for the whole run, and the next call asks again;
//   - the SDDL reading itself (runs on every leg of the CI matrix).
//
// Host-safe: icacls and whoami are a simulation in memory
// (`node:child_process` is mocked; anything else that would start a process
// throws). Plain reads are answered as the VM measured them (OEM bytes), and
// `/save` reads by writing the UTF-16 file to the path given, as icacls does:
// every account by SID, or by SDDL's abbreviation (LA for the built-in
// Administrator). icacls takes `*LA` back as that account (measured with
// /findsid on the VM), and refuses the SID of an account that no longer
// exists (1332). `/grant:r` replaces only the principal's entries passed to
// what is inside, as measured: an entry for the folder alone stays beside it.
// No access list on this machine is read or written. The folders are temp
// folders of this test's own, named with the measured characters.
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const h = vi.hoisted(() => {
  /** The measured characters, by code, so this file stays plain ASCII. */
  const E_ACUTE = String.fromCharCode(0xe9)
  const L_STROKE = String.fromCharCode(0x141)
  const Z_ACUTE = String.fromCharCode(0x17a)
  const JAPAN = String.fromCharCode(0x65e5, 0x672c)
  /** What OEM code page 437 made of each, as measured: a byte, or a plain letter (best fit). */
  const OEM: Record<string, number> = { [E_ACUTE]: 0x82, [L_STROKE]: 0x4c, [Z_ACUTE]: 0x7a }
  /** Text as icacls and whoami print it here: OEM bytes, '?' for anything code page 437 has no room for. */
  const oemBytes = (text: string): Buffer => {
    const out: number[] = []
    for (const ch of text) {
      const c = ch.codePointAt(0) ?? 0x3f
      out.push(c < 0x80 ? c : OEM[ch] ?? 0x3f)
    }
    return Buffer.from(out)
  }
  interface Account { sid: string; abbreviation?: string; name: string }
  /** This computer's own accounts' SIDs start with this. */
  const MACHINE = 'S-1-5-21-1111111111-2222222222-3333333333'
  const ME_SID = `${MACHINE}-1001`
  /** The computer's built-in Administrator (relative id 500): a saved list names it LA. */
  const ADMIN_SID = `${MACHINE}-500`
  /** An account of this computer that is gone: a read names it by SID, and icacls refuses that SID (1332). */
  const GONE_SID = `${MACHINE}-1234`
  const FIXED: Account[] = [
    { sid: 'S-1-5-18', abbreviation: 'SY', name: 'NT AUTHORITY\\SYSTEM' },
    { sid: 'S-1-5-32-544', abbreviation: 'BA', name: 'BUILTIN\\Administrators' },
    { sid: 'S-1-5-11', abbreviation: 'AU', name: 'NT AUTHORITY\\Authenticated Users' },
    { sid: 'S-1-1-0', abbreviation: 'WD', name: 'Everyone' },
  ]
  return {
    E_ACUTE, L_STROKE, Z_ACUTE, JAPAN, oemBytes, MACHINE, ME_SID, ADMIN_SID, GONE_SID, FIXED,
    /** The account name of the user the process runs as, as Windows holds it. */
    user: 'dev',
    /** The SID of the account the process runs as: what whoami gives. */
    me: ME_SID,
    /** Each folder's entries, by its path as the step names it, in one letter case. `folderOnly`: for the folder alone (saved with no OICI). */
    folders: new Map<string, Array<{ who: string; deny?: boolean; inherited?: boolean; folderOnly?: boolean; rights: 'F' | 'M' | 'RX' }>>(),
    /** Every program run, in order: which, how it was started, and its arguments. */
    calls: [] as Array<{ program: string; how: 'main thread' | 'off thread'; argv: string[] }>,
    /** whoami gives no answer while this is set. */
    whoamiFails: false,
    warned: [] as string[],
  }
})

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const nodePath = await import('node:path')
  const nodeFs = await import('node:fs')
  type Ace = { who: string; deny?: boolean; inherited?: boolean; folderOnly?: boolean; rights: 'F' | 'M' | 'RX' }
  /** The fixed accounts, the built-in Administrator (the user, when whoami gives its SID), and the user. */
  const accounts = (): Array<{ sid: string; abbreviation?: string; name: string }> => [
    ...h.FIXED,
    { sid: h.ADMIN_SID, abbreviation: 'LA', name: h.me === h.ADMIN_SID ? `PC\\${h.user}` : 'PC\\Administrator' },
    ...(h.me === h.ADMIN_SID ? [] : [{ sid: h.me, name: `PC\\${h.user}` }]),
  ]
  /** What a name or `*SID` given to icacls stands for; null when it does not resolve (1332). */
  const resolve = (given: string): string | null => {
    if (given.startsWith('*')) {
      const token = given.slice(1)
      return accounts().find((a) => a.sid === token || a.abbreviation === token)?.sid ?? null
    }
    const up = given.toUpperCase()
    if (up === h.user.toUpperCase()) return h.me
    return accounts().find((a) => a.name.toUpperCase() === up)?.sid ?? null
  }
  const nameOf = (sid: string) => accounts().find((a) => a.sid === sid)?.name ?? sid
  const SDDL_RIGHTS = { F: 'FA', M: '0x1301bf', RX: '0x1200a9' } as const
  const keyOf = (p: string) => nodePath.win32.resolve(p).toLowerCase()
  /** One run: its exit code and what it printed, as bytes. */
  const run = (program: string, argv: string[]): { status: number; out: Buffer } => {
    if (program === 'whoami.exe') {
      if (h.whoamiFails || argv.join(' ') !== '/user /fo csv /nh') return { status: 1, out: Buffer.alloc(0) }
      return { status: 0, out: h.oemBytes(`"pc\\${h.user.toLowerCase()}","${h.me}"\r\n`) }
    }
    const target = String(argv[0])
    const aces = h.folders.get(keyOf(target))
    if (!aces) return { status: 2, out: Buffer.alloc(0) }
    const ops = argv.slice(1)
    if (ops.length === 0) {
      // The plain read, as measured: the path, then the first entry; the rest indented; LF between them.
      const print = (a: Ace) => `${nameOf(a.who)}:${a.deny ? '(DENY)' : ''}${a.inherited ? '(I)' : ''}${a.folderOnly ? '' : '(OI)(CI)'}(${a.rights})`
      const text = [`${target} ${aces[0] ? print(aces[0]) : ''}`, ...aces.slice(1).map((a) => `${' '.repeat(target.length + 1)}${print(a)}`)].join('\n')
      return { status: 0, out: h.oemBytes(`${text}\n\nSuccessfully processed 1 files; Failed processing 0 files\r\n`) }
    }
    if (ops[0] === '/save') {
      // The folder's name, then the list as SDDL, in UTF-16, to the file given.
      const sddl = 'D:' + aces.map((a) => {
        const abbreviation = accounts().find((f) => f.sid === a.who)?.abbreviation
        return `(${a.deny ? 'D' : 'A'};${a.folderOnly ? '' : 'OICI'}${a.inherited ? 'ID' : ''};${SDDL_RIGHTS[a.rights]};;;${abbreviation ?? a.who})`
      }).join('')
      nodeFs.writeFileSync(String(ops[1]), Buffer.from(`${nodePath.win32.basename(target)}\r\n${sddl}\r\n`, 'utf16le'))
      return { status: 0, out: h.oemBytes('Successfully processed 0 files; Failed processing 0 files\r\n') }
    }
    // A write: every name resolves first, or nothing changes (1332); then the options in order, written once.
    const plan: Array<{ op: string; who?: string }> = []
    for (let i = 0; i < ops.length; i++) {
      const o = ops[i]
      if (o === '/remove' || o === '/remove:g' || o === '/remove:d') {
        const who = resolve(ops[++i] ?? '')
        if (!who) return { status: 1332, out: Buffer.alloc(0) }
        plan.push({ op: o, who })
      } else if (o === '/inheritance:r') plan.push({ op: o })
      else if (o === '/grant:r') {
        while (i + 1 < ops.length && !ops[i + 1].startsWith('/')) {
          const m = /^(.*):\(OI\)\(CI\)F$/.exec(ops[++i])
          const who = m ? resolve(m[1]) : null
          if (!who) return { status: 1332, out: Buffer.alloc(0) }
          plan.push({ op: o, who })
        }
      } else if (o !== '/L' && o !== '/Q') return { status: 87, out: Buffer.alloc(0) }
    }
    let next = aces.map((a) => ({ ...a }))
    for (const p of plan) {
      if (p.op === '/remove') next = next.filter((a) => a.inherited || a.who !== p.who)
      else if (p.op === '/remove:g') next = next.filter((a) => a.inherited || a.deny || a.who !== p.who)
      else if (p.op === '/remove:d') next = next.filter((a) => a.inherited || !a.deny || a.who !== p.who)
      else if (p.op === '/inheritance:r') next = next.filter((a) => !a.inherited)
      else next = [...next.filter((a) => a.inherited || a.deny || a.folderOnly || a.who !== p.who), { who: p.who!, rights: 'F' }]
    }
    h.folders.set(keyOf(target), next)
    return { status: 0, out: Buffer.alloc(0) }
  }
  const programOf = (file: unknown, args: unknown): string | null => {
    if (typeof file !== 'string' || !Array.isArray(args)) return null
    const base = nodePath.win32.basename(file).toLowerCase()
    return base === 'icacls.exe' || base === 'whoami.exe' ? base : null
  }
  const no = (file: unknown) => { throw new Error(`no process in this test: ${String(file)}`) }
  const decode = (out: Buffer, opts: unknown) => {
    const enc = (opts as { encoding?: BufferEncoding | 'buffer' } | undefined)?.encoding
    return enc && enc !== 'buffer' ? out.toString(enc) : out
  }
  const execFileSync = vi.fn((file: unknown, args: unknown, opts?: unknown) => {
    const program = programOf(file, args)
    if (!program) return no(file)
    h.calls.push({ program, how: 'main thread', argv: [...(args as string[])] })
    const r = run(program, args as string[])
    if (r.status !== 0) throw Object.assign(new Error(`${program} exit ${r.status}`), { status: r.status })
    return decode(r.out, opts)
  })
  const execFile = vi.fn((file: unknown, args: unknown, opts: unknown, cb: unknown) => {
    const program = programOf(file, args)
    if (!program || typeof cb !== 'function') return no(file)
    h.calls.push({ program, how: 'off thread', argv: [...(args as string[])] })
    setImmediate(() => {
      const r = run(program, args as string[])
      ;(cb as (e: unknown, out: unknown, err: unknown) => void)(r.status === 0 ? null : Object.assign(new Error('Command failed'), { code: r.status }), decode(r.out, opts), '')
    })
    return {}
  })
  const stubs = { execFileSync, execFile, spawn: vi.fn(no), spawnSync: vi.fn(no), execSync: vi.fn(no), exec: vi.fn(no), fork: vi.fn(no) }
  return { ...real, ...stubs, default: { ...real, ...stubs } }
})

vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  return { ...real, logWarn: (...a: unknown[]) => { h.warned.push(a.map(String).join(' ')) }, logInfo: () => {}, logError: () => {} }
})

import {
  hardenDirAclWindows, hardenCredentialDirOffThread, _resetAclStateForTest, ACL_NO_USER_SID_LOG,
  aclEntriesFromSddl, windowsAclIsOwnerOnly, windowsAclRemovalArgs, aclRemovalProvesUnnameable,
} from '../../../src/main/account-profiles'

/** A name like the VM's folder: an e-acute, an L-stroke, a z-acute, two Japanese characters. */
const ODD = `Jos${h.E_ACUTE}-${h.L_STROKE}od${h.Z_ACUTE}-${h.JAPAN}`
const SYSTEM = 'S-1-5-18'
const ADMINS = 'S-1-5-32-544'
const AUTH_USERS = 'S-1-5-11'
const EVERYONE = 'S-1-1-0'
const ME = h.ME_SID
const ADMIN = h.ADMIN_SID
const GONE = h.GONE_SID

const made: string[] = []
/** A temp folder of this test's own whose name holds the measured characters. */
function oddFolder(aces: Array<{ who: string; deny?: boolean; inherited?: boolean; folderOnly?: boolean; rights: 'F' | 'M' | 'RX' }>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ccc-acl-${ODD}-`))
  made.push(dir)
  h.folders.set(path.win32.resolve(dir).toLowerCase(), aces)
  return dir
}
/** The folder's entries now, each as `who|allow or deny|explicit or inherited|rights`, sorted; `|folder alone` ends one for the folder alone. */
const listOf = (dir: string) => (h.folders.get(path.win32.resolve(dir).toLowerCase()) ?? [])
  .map((a) => `${a.who}|${a.deny ? 'deny' : 'allow'}|${a.inherited ? 'inherited' : 'explicit'}|${a.rights}${a.folderOnly ? '|folder alone' : ''}`).sort()
const OWNER_ONLY = [`${ME}|allow|explicit|F`, `${SYSTEM}|allow|explicit|F`].sort()
const isWrite = (c: { program: string; argv: string[] }) => c.program === 'icacls.exe' && c.argv.length > 1 && c.argv[1] !== '/save'

const DRIVERS = [
  ['on the main thread', (dir: string) => Promise.resolve(hardenDirAclWindows(dir))],
  ['off the main thread', (dir: string) => hardenCredentialDirOffThread(dir, { readBackAfterWrite: false })],
] as const

const savedDomain = process.env.USERDOMAIN
const savedComputer = process.env.COMPUTERNAME
beforeEach(() => {
  process.env.USERDOMAIN = 'PC'
  // whoami gives the domain PC, which is the computer's name here: a local user.
  process.env.COMPUTERNAME = 'PC'
  h.user = 'dev'
  h.me = h.ME_SID
  h.folders.clear()
  h.calls.length = 0
  h.whoamiFails = false
  h.warned.length = 0
  vi.spyOn(os, 'userInfo').mockImplementation(() => ({ username: h.user, uid: -1, gid: -1, shell: null, homedir: os.tmpdir() }))
  _resetAclStateForTest()
})
afterEach(() => {
  vi.restoreAllMocks()
  if (savedDomain === undefined) delete process.env.USERDOMAIN
  else process.env.USERDOMAIN = savedDomain
  if (savedComputer === undefined) delete process.env.COMPUTERNAME
  else process.env.COMPUTERNAME = savedComputer
})
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true })
})

describe.runIf(process.platform === 'win32')('the folder-rights read-back matches any account name and any folder path', () => {
  it.each(DRIVERS)('%s: a user named with characters outside plain English, in a folder whose path holds them, ends with the user and SYSTEM alone and settles', async (_how, harden) => {
    h.user = ODD
    const dir = oddFolder([
      { who: SYSTEM, inherited: true, rights: 'F' },
      { who: ADMINS, inherited: true, rights: 'F' },
      { who: ME, inherited: true, rights: 'F' },
      { who: AUTH_USERS, rights: 'M' },
    ])
    expect(await harden(dir), 'the folder was made owner-only').toBe(true)
    expect(listOf(dir), 'the user and SYSTEM alone, the broad entry gone').toEqual(OWNER_ONLY)
    expect(h.warned, 'no "not narrowed" line').toEqual([])
    // Settled: the next call reads once and writes nothing.
    const seen = h.calls.length
    expect(hardenDirAclWindows(dir)).toBe(true)
    expect(h.calls.slice(seen).filter(isWrite), 'nothing written again').toEqual([])
    expect(h.calls.slice(seen).filter((c) => c.program === 'icacls.exe'), 'one read').toHaveLength(1)
    expect(listOf(dir)).toEqual(OWNER_ONLY)
  })

  it.each(DRIVERS)('%s: a broad entry listed first, on a folder whose path holds such characters, is removed like any other and stays removed', async (_how, harden) => {
    h.user = 'dev'
    const dir = oddFolder([
      { who: EVERYONE, rights: 'F' },
      { who: SYSTEM, inherited: true, rights: 'F' },
      { who: ME, inherited: true, rights: 'F' },
    ])
    expect(await harden(dir)).toBe(true)
    expect(listOf(dir), 'the broad entry is gone').toEqual(OWNER_ONLY)
    // And it stays gone: the calls after it find nothing to change.
    for (let i = 0; i < 2; i++) {
      expect(hardenDirAclWindows(dir)).toBe(true)
      expect(listOf(dir)).toEqual(OWNER_ONLY)
    }
  })

  it.each(DRIVERS)('%s: every run of the step is on that thread, and every read saves to a file of its own in the temp folder, quietly, gone once it has answered', async (how, harden) => {
    h.user = ODD
    const dir = oddFolder([{ who: SYSTEM, inherited: true, rights: 'F' }, { who: ME, inherited: true, rights: 'F' }, { who: AUTH_USERS, rights: 'M' }])
    expect(await harden(dir)).toBe(true)
    const thread = how === 'on the main thread' ? 'main thread' : 'off thread'
    expect(h.calls.every((c) => c.how === thread), JSON.stringify(h.calls)).toBe(true)
    expect(h.calls.filter((c) => c.program === 'whoami.exe').map((c) => c.argv), 'the user\'s SID, asked once').toEqual([['/user', '/fo', 'csv', '/nh']])
    const reads = h.calls.filter((c) => c.program === 'icacls.exe' && !isWrite(c))
    expect(reads.length, 'a read before the write and one after it').toBe(2)
    const files = new Set<string>()
    for (const r of reads) {
      expect(r.argv[0]).toBe(dir)
      expect(r.argv[1]).toBe('/save')
      expect(r.argv[3]).toBe('/Q')
      expect(r.argv).toHaveLength(4)
      expect(path.dirname(r.argv[2]), 'in this user\'s temp folder').toBe(os.tmpdir())
      expect(fs.existsSync(r.argv[2]), 'the save file is gone').toBe(false)
      files.add(r.argv[2])
    }
    expect(files.size, 'a file of its own for each read').toBe(reads.length)
  })

  it.each(DRIVERS)('%s: the computer\'s built-in Administrator, whose entries a saved list names LA, is known as the user: never removed outright, its folder-alone entry taken in a write that grants it again, its grant read back, and the folder settles', async (_how, harden) => {
    // Renamed with the measured characters; whoami gives the SID with relative id 500.
    h.user = ODD
    h.me = ADMIN
    // A creator's default list (each entry for the folder alone), an entry
    // that cannot be named back (it sends the step to its fallback) and a broad one.
    const dir = oddFolder([
      { who: SYSTEM, folderOnly: true, rights: 'F' },
      { who: ADMIN, folderOnly: true, rights: 'F' },
      { who: GONE, rights: 'RX' },
      { who: AUTH_USERS, rights: 'M' },
    ])
    expect(await harden(dir), 'the folder was made owner-only').toBe(true)
    expect(h.warned, 'no "not narrowed" line').toEqual([])
    // The user and SYSTEM, each once as the grant writes it; only the entry that cannot be named back stays beside them.
    expect(listOf(dir).filter((e) => !e.startsWith(`${GONE}|`)), JSON.stringify(h.calls.map((c) => c.argv.slice(1)))).toEqual([`${ADMIN}|allow|explicit|F`, `${SYSTEM}|allow|explicit|F`].sort())
    // The fallback ran (the single replace was refused on the entry that cannot be named back).
    const writes = h.calls.filter(isWrite).map((c) => c.argv)
    expect(writes.some((a) => a.includes(`*${GONE}`)), 'the entry that cannot be named back was named').toBe(true)
    expect(writes.length, 'more than the single replace').toBeGreaterThan(1)
    // Every write that names the user's entries takes only their allow entries
    // (/remove:g) and grants the user again after it, in the same write.
    const namesUser = (x: string | undefined) => [`*LA`, `*${ADMIN}`, `PC\\${ODD}`.toUpperCase(), ODD.toUpperCase()].includes(String(x).toUpperCase())
    for (const argv of writes) {
      argv.forEach((x, i) => {
        if (!x.startsWith('/remove') || !namesUser(argv[i + 1])) return
        expect(x, argv.join(' ')).toBe('/remove:g')
        expect(argv.findIndex((y, j) => j > i && y === `*${ADMIN}:(OI)(CI)F`), argv.join(' ')).toBeGreaterThan(i)
      })
    }
    // Settled: the next call reads once and writes nothing.
    const seen = h.calls.length
    expect(hardenDirAclWindows(dir)).toBe(true)
    expect(h.calls.slice(seen).filter(isWrite), 'nothing written again').toEqual([])
    expect(h.calls.slice(seen).filter((c) => c.program === 'icacls.exe'), 'one read').toHaveLength(1)
  })

  it.each(DRIVERS)('%s: with no SID from whoami nothing is written and the answer is false, one fixed line says so for the whole run, and the next call asks again', async (_how, harden) => {
    h.user = ODD
    const dir = oddFolder([{ who: SYSTEM, inherited: true, rights: 'F' }, { who: ME, inherited: true, rights: 'F' }, { who: AUTH_USERS, rights: 'M' }])
    const other = oddFolder([{ who: SYSTEM, inherited: true, rights: 'F' }, { who: ME, inherited: true, rights: 'F' }])
    h.whoamiFails = true
    expect(await harden(dir)).toBe(false)
    expect(await harden(other)).toBe(false)
    expect(await harden(dir)).toBe(false)
    expect(h.calls.filter(isWrite)).toEqual([])
    // One line for the whole run, in fixed words: no path, no SID.
    expect(h.warned).toEqual([ACL_NO_USER_SID_LOG])
    expect(ACL_NO_USER_SID_LOG).not.toMatch(/[\\/]|S-1-/)
    h.whoamiFails = false
    expect(await harden(dir)).toBe(true)
    expect(h.calls.filter((c) => c.program === 'whoami.exe')).toHaveLength(4)
    expect(listOf(dir)).toEqual(OWNER_ONLY)
    expect(h.warned).toEqual([ACL_NO_USER_SID_LOG])
  })
})

describe('aclEntriesFromSddl: a saved access list as the step reads it (runs on every leg of the matrix)', () => {
  const ME_SDDL = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
  it('reads what icacls saved for the VM\'s folder: each entry by SID, as icacls marks its flags', () => {
    expect(aclEntriesFromSddl(`D:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;${ME_SDDL})`)).toEqual([
      'S-1-5-18:(I)(OI)(CI)(F)',
      'S-1-5-32-544:(I)(OI)(CI)(F)',
      `${ME_SDDL}:(I)(OI)(CI)(F)`,
    ])
  })
  it('reads the list the step writes as the owner-only list', () => {
    const entries = aclEntriesFromSddl(`D:PAI(A;OICI;FA;;;${ME_SDDL})(A;OICI;0x1f01ff;;;SY)`)
    expect(entries).toEqual([`${ME_SDDL}:(OI)(CI)(F)`, 'S-1-5-18:(OI)(CI)(F)'])
    expect(windowsAclIsOwnerOnly(entries, new Set([ME_SDDL, 'S-1-5-18']))).toBe(true)
  })
  it('marks a deny entry, one for the folder alone, and narrower rights, none of them the owner-only shape', () => {
    const entries = aclEntriesFromSddl('D:(D;OICI;0x116;;;WD)(A;;FA;;;SY)(A;OICIIO;GA;;;CO)(A;OICI;0x1200a9;;;BU)')
    expect(entries).toEqual(['S-1-1-0:(DENY)(OI)(CI)(0x116)', 'S-1-5-18:(F)', 'S-1-3-0:(OI)(CI)(IO)(GA)', 'S-1-5-32-545:(OI)(CI)(0x1200a9)'])
    expect(windowsAclIsOwnerOnly(entries.slice(0, 2), new Set(['S-1-1-0', 'S-1-5-18']))).toBe(false)
  })
  it('keeps an abbreviation relative to this machine\'s domain as written, named back with a star, and never memoises a broad one', () => {
    const entries = aclEntriesFromSddl('D:(A;OICI;0x1301bf;;;DU)')
    expect(entries).toEqual(['DU:(OI)(CI)(0x1301bf)'])
    expect(windowsAclRemovalArgs(entries)).toEqual(['/remove', '*DU'])
    expect(aclRemovalProvesUnnameable('DU', 1332, h.MACHINE)).toBe(false)
    expect(aclRemovalProvesUnnameable('DU', 1332, null)).toBe(false)
  })
  it('keeps a conditional entry with its account and its kind, so it is named back and never read as the owner-only shape', () => {
    const entries = aclEntriesFromSddl('D:(XA;OICI;FA;;;WD;((@User.Title == "a)b;c") && (Member_of {SID(BA)})))(A;OICI;FA;;;SY)')
    expect(entries).toEqual(['S-1-1-0:(XA)(OI)(CI)(F)', 'S-1-5-18:(OI)(CI)(F)'])
    expect(windowsAclIsOwnerOnly(entries, new Set(['S-1-1-0', 'S-1-5-18']))).toBe(false)
    expect(windowsAclRemovalArgs(entries)).toEqual(['/remove', '*S-1-1-0', '/remove', '*S-1-5-18'])
  })
  it('reads past a label part, and reads nothing from anything that is not a list', () => {
    expect(aclEntriesFromSddl('D:(A;OICI;FA;;;SY)S:(ML;OICI;NW;;;LW)')).toEqual(['S-1-5-18:(OI)(CI)(F)'])
    // Rights that are no SDDL right (one spelling a marker), or an entry kind of one letter other than A or D.
    for (const bad of ['', 'D:NO_ACCESS_CONTROL', 'D:(A;OICI;FA;;;SY', 'D:(A;OICI;FA;;;SY)x', 'O:SYD:(A;OICI;FA;;;SY)', 'D:(A;OICI;FA;;;not-a-sid)', 'D:(A;OICI;FA;;)', 'D:(A;oi;FA;;;SY)', 'D:(A;OICI;DENY;;;WD)', 'D:(I;OICI;FA;;;WD)']) {
      expect(aclEntriesFromSddl(bad), JSON.stringify(bad)).toEqual([])
    }
    expect(aclEntriesFromSddl('D:P')).toEqual([])
  })
})
