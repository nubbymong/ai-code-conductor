/**
 * The Windows host live file's proof of a session's plugin tree
 * (2.1.3-beta.42, PARI42 PR 6, D45): tests/live/plugin-proof.ts, the reads
 * the live file sends to a machine to see the plugin's folders, files and
 * rights there. The live file runs on the Windows runners of ci.yml only;
 * what can be checked without a host is checked here.
 *
 * Why: run 50785054840 (windows-x64 and windows-arm64). The proof sent all
 * three tools in one ssh call, 25,488 characters of command line, and
 * cmd.exe, which two of the rounds use as the ssh shell, reads 8191 at most:
 * E8 failed under cmd.exe on both legs and under Git Bash on windows-x64
 * ("The command line is too long."), and for the apostrophe-profile account
 * its line was cut ("-EncodedCommand ... is not properly encoded"). The
 * PowerShell rounds, which take 32,767, passed. The same precedent:
 * live-host-tools-tree.test.ts, killTree at MOST_ENDED.
 *
 * Red before the fix: every read was sent with all its paths, so the exists
 * read (14 paths) and the owner read (7 paths) each ran over 8191 even when
 * sent one to a call. Mutants this must catch: a read that holds more paths
 * than a command line takes; a read that leaves a path out; a split that
 * keeps a path in two reads, loses the order, or leaves a batch shorter than
 * it need be (each call is an ssh round trip of a second or more, in each of
 * nine rounds); a path too long for a line sent anyway; the live file
 * building its reads itself again, or not sending one of them.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { COMMAND_LINE_BUDGET, COMMAND_LINE_MOST, fitToCommandLine, windowsCommand, windowsTools } from '../../live/host-tools'
import { accountSidOf, notPrivateFolders, pluginProofReads } from '../../live/plugin-proof'
import { WINDOWS_PRIVATE_DROP, WINDOWS_PRIVATE_LEFT } from '../../../src/main/remote-helper/scripts-windows'
import { PLUGIN_FLAT_NAMES, PLUGIN_TREE } from '../../../src/main/canvas/canvas-plugin-text'

/** What cmd.exe reads of a command line. */
const CMD_EXE_LINE = 8191

/** A session's folder on a Windows machine, `<local>\aicc\<did>\sessions\<sid>` (remoteHelperCommands), by the profile it is under. */
const sessionOf = (profile: string): string => `${profile}\\AppData\\Local\\aicc\\0123456789abcdef\\sessions\\rm0123456789abcdef0123456789abcd`

/** The folders a round's account can have: a plain profile, the apostrophe profile of lane L7 part 2f, and one long by its name. */
const SESSIONS: ReadonlyArray<readonly [string, string]> = [
  ['a plain profile', sessionOf('C:\\Users\\runneradmin')],
  ['the apostrophe profile', sessionOf("C:\\Users\\aicc D'Arcy")],
  ['a long profile folder', sessionOf(`C:\\Users\\${'x'.repeat(64)}`)],
]

const TOOLS = windowsTools()

describe.each(SESSIONS)('the plugin proof on %s', (_name, session) => {
  const proof = pluginProofReads(TOOLS, session)

  it('sends each read in a command line cmd.exe takes', () => {
    expect(proof.reads.length).toBeGreaterThan(0)
    for (const part of proof.reads) expect(windowsCommand(part.body).command.length, `${part.tool} of ${part.paths.length} paths`).toBeLessThanOrEqual(CMD_EXE_LINE)
  })

  it('splits a tool\'s paths only where the next path would not fit the budget', () => {
    for (const tool of ['text', 'exists', 'ownerAndAccess'] as const) {
      const parts = proof.reads.filter((p) => p.tool === tool)
      for (let i = 0; i + 1 < parts.length; i++) {
        const next = parts[i + 1].paths[0]
        expect(windowsCommand(TOOLS[tool]([...parts[i].paths, next])).command.length, `${tool} read ${i} could have held ${next}`).toBeGreaterThan(COMMAND_LINE_BUDGET)
      }
    }
  })

  it('reads every file as text, and every folder, file and flat name for its kind, and the session and every folder for its owner, each once', () => {
    const pathsOf = (tool: string): string[] => proof.reads.filter((p) => p.tool === tool).flatMap((p) => [...p.paths])
    expect(pathsOf('text')).toEqual([...proof.files])
    expect(pathsOf('exists').sort()).toEqual([...proof.folders, ...proof.files, ...proof.flat].sort())
    expect(pathsOf('ownerAndAccess').sort()).toEqual([session, ...proof.folders].sort())
  })

  it('names the tree as the plugin step makes it: the plugin folder first, a folder for each of the files, four files, four flat names', () => {
    expect(proof.plugin).toBe(`${session}\\plugin`)
    expect(proof.folders[0]).toBe(proof.plugin)
    expect(proof.files).toHaveLength(PLUGIN_TREE.length)
    expect(proof.flat).toEqual(PLUGIN_FLAT_NAMES.map((n) => `${session}\\${n}`))
    for (const f of proof.files) expect(proof.folders.some((d) => f.startsWith(`${d}\\`)), f).toBe(true)
  })
})

describe.each(SESSIONS)('the account\'s own id, read once beside the access lists, on %s', (_name, session) => {
  const proof = pluginProofReads(TOOLS, session)

  it('is one more read of the proof, in a command line cmd.exe takes, that reads the signed-in account\'s id and no path', () => {
    const own = proof.reads.filter((p) => p.tool === 'account')
    expect(own).toHaveLength(1)
    expect(own[0].paths).toEqual([])
    const line = windowsCommand(own[0].body).command
    expect(line.length).toBeLessThanOrEqual(CMD_EXE_LINE)
    expect(own[0].body.join('\n')).toMatch(/WindowsIdentity\]::GetCurrent\(\)\.User\.Value/)
    expect(own[0].body.join('\n')).toContain('AICC-SID')
  })
})

describe('accountSidOf: the id the account\'s read printed', () => {
  const SID = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
  it('reads the id from its line among the lines of other reads, from text or bytes', () => {
    expect(accountSidOf(`AICC-ACL 00 00 00\r\nAICC-SID ${SID}\r\nAICC-TEXT 01 02\r\n`)).toBe(SID)
    expect(accountSidOf(Buffer.from(`AICC-SID ${SID}\n`, 'utf8'))).toBe(SID)
  })
  it('refuses an answer with no id, with two, or with a word that is not an id', () => {
    expect(() => accountSidOf('AICC-ACL 00 00 00\n')).toThrow(/no account id/)
    expect(() => accountSidOf(`AICC-SID ${SID}\nAICC-SID S-1-5-18\n`)).toThrow(/more than one/)
    expect(() => accountSidOf('AICC-SID runneradmin\n')).toThrow(/not an id/)
    expect(() => accountSidOf('AICC-SID \n')).toThrow(/not an id|no account id/)
  })
})

describe('notPrivateFolders: the script\'s own two patterns over the access lists the live file read', () => {
  const SID = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
  const OTHER = 'S-1-5-21-1111111111-2222222222-3333333333-1002'
  const read = (rows: Record<string, string>): ReadonlyMap<string, { readonly owner: string; readonly sddl: string }> => new Map(Object.entries(rows).map(([p, sddl]) => [p, { owner: 'who', sddl }]))
  const PRIVATE = {
    'the account\'s own, system and administrators': `O:${SID}D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;${SID})`,
    'owned by administrators, the account in the list': `O:BAD:P(A;OICI;FA;;;BA)(A;OICI;FA;;;${SID})(A;OICI;FA;;;SY)`,
    'a creator-owner entry and a deny entry for another': `O:${SID}D:PAI(A;OICI;FA;;;CO)(A;OICI;FA;;;${SID})(D;;FA;;;BU)`,
    'owned by the local administrator, alone': `O:LAD:P(A;OICI;FA;;;LA)`,
  }
  const NOT = {
    'users may read': `O:${SID}D:PAI(A;OICI;FA;;;${SID})(A;OICI;0x1200a9;;;BU)`,
    'everyone may read': `O:${SID}D:PAI(A;OICI;FA;;;${SID})(A;;FR;;;WD)`,
    'authenticated users may write': `O:BAD:P(A;OICI;FA;;;BA)(A;OICI;0x1301bf;;;AU)`,
    'another account may enter': `O:${SID}D:PAI(A;OICI;FA;;;${SID})(A;OICI;FA;;;${OTHER})`,
    'owned by another account': `O:${OTHER}D:PAI(A;OICI;FA;;;${SID})`,
    'owned by users': `O:BUD:P(A;OICI;FA;;;${SID})`,
    'a folder whose list is not written': '',
  }

  it('passes each private list, and says nothing', () => {
    expect(notPrivateFolders(SID, read(PRIVATE), Object.keys(PRIVATE))).toEqual([])
  })

  it('names each folder whose list lets another in, or whose owner is another, or whose list was not read', () => {
    const names = Object.keys(NOT)
    expect(notPrivateFolders(SID, read(NOT), names)).toEqual(names)
    const missing = notPrivateFolders(SID, read(PRIVATE), ['never read'])
    expect(missing).toEqual(['never read'])
  })

  it('names the folders it is asked about, in order, and only those', () => {
    const rows = { ...PRIVATE, ...NOT }
    expect(notPrivateFolders(SID, read(rows), ['users may read', Object.keys(PRIVATE)[0], 'owned by users'])).toEqual(['users may read', 'owned by users'])
  })

  it('is the script\'s own check: the same patterns, and the account\'s id taken as LA before them', () => {
    // The account's own entry stays only as LA, which the first pattern drops; were the id not taken as LA, the list below would not be left private.
    const one = `O:${SID}D:PAI(A;OICI;FA;;;${SID})`
    expect(one.split(SID).join('LA').replace(new RegExp(WINDOWS_PRIVATE_DROP, 'g'), '')).toMatch(new RegExp(WINDOWS_PRIVATE_LEFT))
    expect(notPrivateFolders(SID, read({ one }), ['one'])).toEqual([])
    // An id that is not the account's is not taken for it: the same list with another id asked about is not private.
    expect(notPrivateFolders(OTHER, read({ one }), ['one'])).toEqual(['one'])
  })
})

describe('fitToCommandLine', () => {
  const paths = Array.from({ length: 30 }, (_, i) => `C:\\Users\\someone\\AppData\\Local\\aicc\\folder\\${String(i).padStart(2, '0')}\\file.txt`)

  it('is cmd.exe\'s line, and its budget leaves some in hand', () => {
    expect(COMMAND_LINE_MOST).toBe(CMD_EXE_LINE)
    expect(COMMAND_LINE_BUDGET).toBeLessThan(COMMAND_LINE_MOST)
    expect(COMMAND_LINE_BUDGET).toBeGreaterThan(COMMAND_LINE_MOST - 500)
  })

  it('keeps every path once and in order, in batches none of which is empty or over the budget', () => {
    const batches = fitToCommandLine(TOOLS.exists, paths)
    expect(batches.length).toBeGreaterThan(1)
    expect(batches.flat()).toEqual(paths)
    for (const b of batches) {
      expect(b.length).toBeGreaterThan(0)
      expect(windowsCommand(TOOLS.exists(b)).command.length).toBeLessThanOrEqual(COMMAND_LINE_BUDGET)
    }
  })

  it('holds a list that fits in one batch, and an empty list in none', () => {
    expect(fitToCommandLine(TOOLS.exists, paths.slice(0, 2))).toEqual([paths.slice(0, 2)])
    expect(fitToCommandLine(TOOLS.exists, [])).toEqual([])
  })

  it('takes a budget of the caller\'s: a smaller one gives more batches', () => {
    const wide = fitToCommandLine(TOOLS.text, paths, COMMAND_LINE_BUDGET)
    const narrow = fitToCommandLine(TOOLS.text, paths, 4000)
    expect(narrow.length).toBeGreaterThan(wide.length)
    expect(narrow.flat()).toEqual(paths)
  })

  it('refuses a path that does not fit alone, by name, whether first or later', () => {
    const huge = `C:\\${'a'.repeat(4000)}`
    expect(() => fitToCommandLine(TOOLS.exists, [huge])).toThrow(/does not hold even this one path: C:\\a+/)
    expect(() => fitToCommandLine(TOOLS.exists, [paths[0], huge])).toThrow(/does not hold even this one path/)
  })
})

describe('the live file sends the proof as it is made', () => {
  const live = readFileSync(join(__dirname, '..', '..', 'live', 'remote-windows-host.live.ts'), 'utf8').split('\r\n').join('\n')

  it('makes its reads with pluginProofReads and sends each of them, none composed in the file', () => {
    expect(live.match(/pluginProofReads\(/g)).toHaveLength(1)
    expect(live).toContain('const proof = pluginProofReads(TOOLS, plan.helper.folder)\n')
    expect(live).toContain('for (const part of proof.reads) {\n        const read = onHost(r.a, part.body)\n')
    expect(live).not.toMatch(/TOOLS\.(text|exists|ownerAndAccess)\([^)]*(treeFiles|treeFolders|flat)\b/)
  })

  it('holds each folder of the tree to the script\'s own access-list patterns, with the account\'s id read in the same loop, not only to its owner', () => {
    expect(live.match(/notPrivateFolders\(/g)).toHaveLength(1)
    expect(live).toContain('if (part.tool === \'account\') accountSid = accountSidOf(read.out)')
    expect(live).toMatch(/expect\(notPrivateFolders\(accountSid, owners, treeFolders\)[^\n]*\)\.toEqual\(\[\]\)/)
  })

  it('waits for the session\'s folder to go after the holder has ended, at the end of E8', () => {
    expect(live).toContain(`  await untilHost(\`\${id}'s holder to end\`, () => processesWith(plan.helper.sid), (v) => v.length === 0)
  await untilHost(\`\${id}'s folder to go\`, () => existsThere(r.a, plan.helper.folder), (v) => v === 'none')
  ran('E8', r.name)`)
  })
})
