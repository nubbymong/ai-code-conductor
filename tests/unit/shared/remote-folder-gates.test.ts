/**
 * Lane L7 part 2g (item C): one table, every gate a session's remote folder
 * meets, the shared rule behind all of them (src/shared/remote-names.ts
 * remoteFolderProblem). A folder of letters of any script with their marks,
 * digits, spaces, an apostrophe and `. _ - ~ /` passes each gate; on a
 * Windows machine also a backslash and a drive with its colon at the start.
 * Every other character is refused by each gate, in a sentence that names
 * the character and its code point.
 *
 * The gates:
 *   - the spawn's IPC door (ipc/pty-handlers.ts spawnOptionsSchema), by the
 *     system the config names;
 *   - the session helper's mirror (remote-helper/session.ts sessionFolderOn,
 *     through remoteLaunchSpec), by the machine record's system;
 *   - the usual SSH path's mirror (remote-helper/index.ts usualPathRefusal),
 *     by the system the config names;
 *   - the usual path's setup line (providers/claude/ssh-shim.ts
 *     assertSafeRemotePath, a POSIX machine's: the Windows setup takes no
 *     folder);
 *   - its partner shell's folder line (ssh-partner-folder.ts
 *     partnerFolderLine, POSIX only, null for a folder it does not type).
 * The New Session dialog asks remoteFolderRefusal itself
 * (SessionDialog.tsx remotePathProblem); its own table is in
 * tests/unit/renderer/session-dialog-credentials.test.tsx.
 */
import { describe, it, expect } from 'vitest'
import { spawnOptionsSchema } from '../../../src/main/ipc/pty-handlers'
import { remoteLaunchSpec } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { usualPathRefusal } from '../../../src/main/remote-helper/index'
import { assertSafeRemotePath } from '../../../src/main/providers/claude/ssh-shim'
import { partnerFolderLine } from '../../../src/main/ssh-partner-folder'

const SHA = 'a'.repeat(64)
const POSIX_MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const WINDOWS_MACHINE: RemoteMachineRecord = {
  ...POSIX_MACHINE, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', logind: undefined,
  path: '', lang: null, helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
}
const CLI = { program: '/home/dev/.local/bin/claude', args: [], env: {} }
const WINDOWS_CLI = { program: 'C:\\Users\\ops\\.local\\bin\\claude.exe', args: [], env: {} }

const TAKES = 'letters, digits, spaces, an apostrophe and . _ - ~ / only'
const WINDOWS_TAKES = 'letters, digits, spaces, an apostrophe, . _ - ~ / \\ and a drive such as C:\\ at its start only'

type System = 'posix' | 'windows'
/** What every gate says of `folder` on `system`: null when it passes, else the shared sentence (lower case, no stop). */
function gates(folder: string, system: System): Record<string, string | null> {
  const windows = system === 'windows'
  const parsed = spawnOptionsSchema.safeParse({ ssh: { host: 'h.lan', port: 22, username: 'dev', remotePath: folder, ...(windows ? { remoteOs: 'windows' } : {}) } })
  const door = parsed.success ? null : parsed.error.issues.map((i) => i.message).join(' | ')
  let helper: string | null = null
  try {
    remoteLaunchSpec(windows ? WINDOWS_MACHINE : POSIX_MACHINE, windows ? WINDOWS_CLI : CLI, {}, folder, 100, 30)
  } catch (err) {
    helper = (err as Error).message
  }
  const out: Record<string, string | null> = {
    door: door === null ? null : door.replace(/^The /, 'the ').replace(/\.$/, ''),
    helper: helper === null ? null : helper.replace(/^the session's folder on [^ ]+ cannot be started in through the session helper: /, ''),
    usual: usualPathRefusal({ remotePath: folder, ...(windows ? { remoteOs: 'windows' as const } : {}) }),
  }
  if (!windows) {
    let shim: string | null = null
    try { assertSafeRemotePath(folder) } catch (err) { shim = (err as Error).message.replace(/^Refusing to build SSH setup command: /, '') }
    out.shim = shim
    out.partner = partnerFolderLine('s1-partner', { shellOnly: true }, { remotePath: folder }) === null ? 'no line' : null
  }
  return out
}

/** Every gate passes `folder` on each of `systems`. */
function passes(folder: string, systems: readonly System[]): void {
  for (const system of systems) {
    // The partner's line types nothing for the home, where the partner already is.
    for (const [gate, said] of Object.entries(gates(folder, system))) expect(said, `${system} ${gate}: ${JSON.stringify(folder)}`).toBe(gate === 'partner' && folder === '~' ? 'no line' : null)
  }
}

/** Every gate refuses `folder` on `system`, each in `sentence` (the partner line types nothing). */
function refuses(folder: string, system: System, sentence: string): void {
  for (const [gate, said] of Object.entries(gates(folder, system))) {
    expect(said, `${system} ${gate}: ${JSON.stringify(folder)}`).toBe(gate === 'partner' ? 'no line' : sentence)
  }
}

describe('every gate a session\'s remote folder meets takes the rule\'s set (lane L7 part 2g, item C)', () => {
  it.each([
    ['accented letters', '~/caf\u00e9/\u00e9l\u00e8ve'],
    ['a letter and its combining mark', '~/a\u0301'],
    ['letters of a script outside Latin', '~/\u65e5\u672c\u8a9e/\u0645\u062c\u0644\u062f/\u0434\u043e\u043a'],
    ['digits outside ASCII', '~/\u0663\u0664'],
    ['a space', '~/My Work'],
    ['an apostrophe', "~/Sean's work"],
    ['. _ - ~ and a dash first', '-a_b.c~d'],
    ['a whole path', '/srv/app'],
    ['the home', '~'],
  ])('%s: %j passes every gate, on a POSIX and a Windows machine', (_what, folder) => {
    passes(folder, ['posix', 'windows'])
  })

  it.each([
    ['a drive path with backslashes', 'C:\\Users\\aicc sp\\My Work'],
    ['a drive path with slashes', 'C:/Users/O\'Brien/\u65e5\u672c'],
    ['a backslash', '~\\work'],
  ])('%s: %j passes every gate on a Windows machine only', (_what, folder) => {
    passes(folder, ['windows'])
    const c = folder.includes(':') ? ':' : '\\'
    refuses(folder, 'posix', `the remote directory cannot hold ${c} (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}): it takes ${TAKES}`)
  })
})

describe('every gate refuses each other character, in one sentence that names it (lane L7 part 2g, item C)', () => {
  const PRINTABLE = '&$`;|"<>*?%!^(){}[]#@+=,'
  const named: Array<[string, string]> = [
    ...[...PRINTABLE].map((c): [string, string] => [c, `${c} (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`]),
    ['\u2019', '\u2019 (U+2019)'],
    ['\u00a0', 'an invisible character (U+00A0)'],
    ['\u200b', 'an invisible character (U+200B)'],
    ['\t', 'a tab (U+0009)'],
    ['\n', 'a line end (U+000A)'],
    ['\u0000', 'NUL (U+0000)'],
  ]
  it.each(named)('%j: refused on a POSIX and a Windows machine, each gate naming %s', (c, words) => {
    refuses(`~/a${c}b`, 'posix', `the remote directory cannot hold ${words}: it takes ${TAKES}`)
    refuses(`~/a${c}b`, 'windows', `the remote directory cannot hold ${words}: it takes ${WINDOWS_TAKES}`)
  })

  it.each([
    [' ~/a', 'the remote directory cannot start or end with a space'],
    ['~/a ', 'the remote directory cannot start or end with a space'],
    ['..', 'the remote directory cannot be made of dots alone'],
    ['.', 'the remote directory cannot be made of dots alone'],
  ])('%j: refused by every gate (%s)', (folder, sentence) => {
    refuses(folder, 'posix', sentence)
    refuses(folder, 'windows', sentence)
  })
})
