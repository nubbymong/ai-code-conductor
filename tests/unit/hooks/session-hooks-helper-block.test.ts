// A Claude Code session held by the session helper sends its hooks through it
// (2.1.3-beta.8, plan section A4): the per-session settings file points the
// injected events at the helper's hook mode, quoted for the launcher Claude
// Code starts a command hook with (Git for Windows' bash on Windows, ADR-030
// probe P16 step 0; /bin/sh elsewhere). From 2.1.3-beta.14 (S16 step 2) that
// is all of them, PreToolUse included, so nothing of the hooks gateway's (its
// URL, its token) is left in the file: Claude Code reads it once (probe P20).
//
// The writer's own secure write (owner-only folder and file) is swapped here
// for a plain write, so this file touches no folder's permissions; the
// switch's real write is covered in tests/unit/hooks/session-hooks-writer.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const w = vi.hoisted(() => ({ failWrites: false }))
vi.mock('../../../src/main/account-profiles', () => ({
  mkdirSecure: (dir: string) => { fs.mkdirSync(dir, { recursive: true }) },
  hardenCredentialDir: () => {},
  atomicWriteSecure: (file: string, data: string) => {
    if (w.failWrites) throw new Error('EPERM: the stage could not be written')
    fs.writeFileSync(file, data)
  },
}))

import {
  MVP_EVENTS,
  buildHelperHooksBlock,
  buildHooksBlock,
  helperHookCommand,
  helperStatusCommand,
  switchHooksToHelper,
  type HelperHookTarget,
} from '../../../src/main/hooks/session-hooks-writer'
import { compareVersions } from '../../../src/shared/version-order'
import { CLAUDE_MIN_MANAGED_CLI_VERSION } from '../../../src/main/providers/claude/managed-launch'
import { HOOK_ARGS_MIN_CLAUDE, claudeHookKinds, claudeStartsHookWithArgs, helperHookCommandForPowerShell, helperHookCommandFromEnv, helperHookEntry, isClaudeVersion } from '../../../src/main/hooks/helper-hook-commands'

/** What a Claude Code of unknown version (or one before 2.1.335) is asked. */
const ASKED = MVP_EVENTS.filter((k) => k !== 'Interrupt')

const SID = 'ag0123456789abcdef0123456789abcd'
const APP_ID = 'abcdef0123456789abcdef01'
const PORT = 19334
const SECRET = '6f1c3d2a-1b2c-4d3e-8f90-a1b2c3d4e5f6'

// A user folder with a space, an apostrophe, $, %, &, ^ and letters outside ASCII.
const WIN_HOME = "C:\\Users\\Zoë O'Brien $x %y% & ^z"
const WIN_EXE = `${WIN_HOME}\\AppData\\Local\\AI Code Conductor\\helper\\2.1.3-beta.8-0123456789ab\\aicc-helper.exe`
const WIN_STORE = `${WIN_HOME}\\AppData\\Local\\AI Code Conductor\\helper\\store`
const NIX_HOME = "/home/zoë o'brien $x %y% & ^z"
const NIX_EXE = `${NIX_HOME}/.local/share/AI Code Conductor/helper/2.1.3-beta.8-0123456789ab/aicc-helper`
const NIX_STORE = `${NIX_HOME}/.local/share/AI Code Conductor/helper/store`

const win: HelperHookTarget = { helperPath: WIN_EXE, store: WIN_STORE, sid: SID, launcher: 'git-bash' }
const nix: HelperHookTarget = { helperPath: NIX_EXE, store: NIX_STORE, sid: SID, launcher: 'sh' }

// 2.1.3-beta.30, lane L7 part 2b's second fix round (fact F10, run
// 47622189604): Claude Code on Windows runs a hook and its status line in
// PowerShell when Git for Windows is not there (its hooks reference: the
// `shell` field defaults to powershell then), and PowerShell reads a word that
// starts with a quote as an expression, so `'<path>' hook ...` was a
// ParserError there. A Windows command is now one both shells read as the
// same words: each path from its drive letter, forward slashes, and only the
// characters outside letters, digits and `._/:-` in single quotes, which
// neither shell reads anything in. Claude Code runs a hook in no other shell
// on Windows (cmd.exe is not one of them).
const WIN2_HOME = 'C:\\Users\\Zoë Brien $x %y% & ^z (1) {2} @a #b `c ~d !e'
const win2: HelperHookTarget = {
  helperPath: `${WIN2_HOME}\\AppData\\Local\\AI Code Conductor\\helper\\2.1.3-beta.8-0123456789ab\\aicc-helper.exe`,
  store: `${WIN2_HOME}\\AppData\\Local\\AI Code Conductor\\helper\\store`,
  sid: SID,
  launcher: 'git-bash',
}
const WIN2_HOME_WORD = "C:/Users/Zo'ë 'Brien' $'x' %'y'% & ^'z' ('1') {'2'} @'a' #'b' `'c' ~'d' !'e"
// Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows account
// name works end to end): WIN_HOME, an apostrophe in it, as both shells read
// it: the apostrophe in double quotes, the other runs single-quoted.
const WIN_HOME_WORD = "C:/Users/Zo'ë 'O\"'\"Brien' $'x' %'y'% & ^'z"
const WIN_TAIL_WORD = "/AppData/Local/AI' 'Code' 'Conductor/helper/2.1.3-beta.8-0123456789ab/aicc-helper.exe"

describe('the hook mode command on Windows, read alike by Git Bash and PowerShell (fact F10)', () => {
  it('each path from its drive letter, only the characters outside letters, digits and ._/:- single-quoted', () => {
    expect(helperHookCommand(win2)).toBe(
      `${WIN2_HOME_WORD}/AppData/Local/AI' 'Code' 'Conductor/helper/2.1.3-beta.8-0123456789ab/aicc-helper.exe` +
      ` hook --store ${WIN2_HOME_WORD}/AppData/Local/AI' 'Code' 'Conductor/helper/store` +
      ` --session ${SID}`,
    )
    expect(helperStatusCommand(win2)).toBe(helperHookCommand(win2)!.replace(' hook --store ', ' status --store '))
  })

  it('a path of those characters alone is not quoted at all', () => {
    const plain: HelperHookTarget = { ...win2, helperPath: 'C:\\Users\\ops\\AppData\\Local\\aicc\\0123\\helper\\0.1.0-e80983397a94\\aicc-helper.exe', store: 'C:\\Users\\ops\\AppData\\Local\\aicc\\0123\\store' }
    expect(helperHookCommand(plain)).toBe(`C:/Users/ops/AppData/Local/aicc/0123/helper/0.1.0-e80983397a94/aicc-helper.exe hook --store C:/Users/ops/AppData/Local/aicc/0123/store --session ${SID}`)
  })

  it('no word starts with a quote, and there is no double quote and no backslash', () => {
    const cmd = helperHookCommand(win2)!
    // The command's words, split at each space outside single quotes (a
    // quoted run holds no quote mark, so each quote opens or closes one).
    const words: string[] = []
    let word = ''
    let inQuote = false
    for (const ch of cmd) {
      if (ch === "'") inQuote = !inQuote
      if (ch === ' ' && !inQuote) { words.push(word); word = '' } else word += ch
    }
    words.push(word)
    expect(inQuote).toBe(false)
    expect(words.length).toBe(6)
    expect(words.filter((w) => w.startsWith("'"))).toEqual([])
    expect([words[0].startsWith('C:/'), words[3].startsWith('C:/')]).toEqual([true, true])
    expect(cmd).not.toContain('"')
    expect(cmd).not.toContain('\\')
  })

  // Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows
  // account name works end to end): an apostrophe, and each of U+2018 to
  // U+201B (PowerShell reads each as one), is given in double quotes, which
  // Git Bash and PowerShell each read as that one character. Before, such a
  // path kept the Git Bash form alone, a ParserError in PowerShell (where
  // Claude Code runs a hook when Git for Windows is not there). A bracket
  // still keeps the Git Bash form: PowerShell reads one in a program's path
  // as a wildcard, and a Windows user name cannot hold one.
  it('a path with an apostrophe or a character PowerShell reads as one takes the form both shells read, the mark in double quotes; a bracket keeps the Git Bash form of before', () => {
    const storeWord = `${WIN2_HOME_WORD}/AppData/Local/AI' 'Code' 'Conductor/helper/store`
    for (const ch of ["'", '\u2018', '\u2019', '\u201a', '\u201b']) {
      const t: HelperHookTarget = { ...win2, helperPath: `C:\\Users\\a${ch}b\\aicc-helper.exe` }
      expect(helperHookCommand(t), JSON.stringify(ch)).toBe(`C:/Users/a"${ch}"b/aicc-helper.exe hook --store ${storeWord} --session ${SID}`)
    }
    for (const ch of ['[', ']']) {
      const t: HelperHookTarget = { ...win2, helperPath: `C:\\Users\\a${ch}b\\aicc-helper.exe` }
      expect(helperHookCommand(t), JSON.stringify(ch)).toBe(`'C:/Users/a${ch}b/aicc-helper.exe' hook --store '${win2.store.replace(/\\/g, '/')}' --session ${SID}`)
    }
  })

  it('the hook mode by the helper\'s path alone, too', () => {
    expect(helperHookCommandFromEnv(win2.helperPath, 'git-bash')).toBe(`${WIN2_HOME_WORD}/AppData/Local/AI' 'Code' 'Conductor/helper/2.1.3-beta.8-0123456789ab/aicc-helper.exe hook`)
    expect(helperHookCommandFromEnv(WIN_EXE, 'git-bash')).toBe(`${WIN_HOME_WORD}${WIN_TAIL_WORD} hook`)
  })

  // Lane L7 part 2f: the second CLI runs its hooks on Windows in PowerShell, and
  // carries the command on cmd.exe's line (which refuses a double quote) and
  // in a TOML file: the PowerShell form escapes the mark with a backtick.
  it('the hook mode for PowerShell alone (the second CLI): the mark escaped with a backtick, no double quote; any other path the git-bash form', () => {
    expect(helperHookCommandForPowerShell(WIN_EXE)).toBe("C:/Users/Zo'ë 'O`'Brien' $'x' %'y'% & ^'z" + `${WIN_TAIL_WORD} hook`)
    expect(helperHookCommandForPowerShell(WIN_EXE)).not.toContain('"')
    for (const ch of ['\u2018', '\u2019', '\u201a', '\u201b']) expect(helperHookCommandForPowerShell(`C:\\Users\\a${ch}b\\aicc-helper.exe`)).toBe(`C:/Users/a\`${ch}b/aicc-helper.exe hook`)
    expect(helperHookCommandForPowerShell(win2.helperPath)).toBe(helperHookCommandFromEnv(win2.helperPath, 'git-bash'))
    for (const p of ['C:\\Users\\a[1]\\aicc-helper.exe', 'C:\\Users\\a"b\\aicc-helper.exe', 'C:\\Users\\a\tb\\aicc-helper.exe', '\\\\server\\share\\aicc-helper.exe', '/home/dev/aicc-helper']) {
      expect(helperHookCommandForPowerShell(p), JSON.stringify(p)).toBeNull()
    }
  })
})

describe('the hook mode command, quoted for the launcher', () => {
  it('Git Bash and PowerShell (Windows), a profile folder with an apostrophe (lane L7 part 2f): forward slashes, each path from its drive letter, the apostrophe in double quotes, the other runs single-quoted', () => {
    expect(helperHookCommand(win)).toBe(
      `${WIN_HOME_WORD}${WIN_TAIL_WORD}` +
      ` hook --store ${WIN_HOME_WORD}/AppData/Local/AI' 'Code' 'Conductor/helper/store` +
      ` --session ${SID}`,
    )
  })

  it('/bin/sh (macOS and Linux): the same quoting, the paths as they are', () => {
    expect(helperHookCommand(nix)).toBe(
      "'/home/zoë o'\\''brien $x %y% & ^z/.local/share/AI Code Conductor/helper/2.1.3-beta.8-0123456789ab/aicc-helper'" +
      " hook --store '/home/zoë o'\\''brien $x %y% & ^z/.local/share/AI Code Conductor/helper/store'" +
      ` --session ${SID}`,
    )
  })

  // Lane L7 part 2f: a double quote now stands around a quote mark alone.
  // Claude Code starts Git Bash with the command as one argument, which Node
  // quotes for the Windows command line (a double quote as \", which bash.exe
  // reads back); the real-shell rows (windows-scripts-real-ps.test.ts) start
  // it so, and the live job's F10 runs run real Claude Code's hooks in this
  // form as an account whose profile folder holds an apostrophe, with Git
  // for Windows there (Git Bash) and hidden (PowerShell).
  it('on Windows no backslash, and a double quote only around a quote mark; none for a path without one', () => {
    const cmd = helperHookCommand(win)!
    expect(cmd).not.toContain('\\')
    expect(cmd.replace(/"'"/g, '')).not.toContain('"')
    expect(helperHookCommand(win2)!).not.toContain('"')
  })

  it('a path the launcher cannot take safely gives no command (the session keeps its gateway hooks)', () => {
    const bad: Array<[string, HelperHookTarget]> = [
      ['a double quote (Git Bash)', { ...win, store: 'C:\\Users\\a"b\\store' }],
      ['a line feed (Git Bash)', { ...win, helperPath: 'C:\\Users\\a\nb\\aicc-helper.exe' }],
      ['a tab (Git Bash)', { ...win, store: 'C:\\Users\\a\tb\\store' }],
      ['a C1 control character (Git Bash)', { ...win, store: 'C:\\Users\\a\u0085b\\store' }],
      ['a network path (Git Bash)', { ...win, helperPath: '\\\\server\\share\\aicc-helper.exe' }],
      ['a relative path (Git Bash)', { ...win, store: 'helper\\store' }],
      ['an empty path', { ...win, helperPath: '' }],
      ['a line feed (/bin/sh)', { ...nix, store: '/home/a\nb/store' }],
      ['a relative path (/bin/sh)', { ...nix, helperPath: 'helper/aicc-helper' }],
      ['a Windows path given to /bin/sh', { ...nix, helperPath: WIN_EXE }],
      ['a session id that breaks its pattern', { ...win, sid: 'ag 0123; rm -rf ~' }],
    ]
    for (const [what, t] of bad) {
      expect(helperHookCommand(t), what).toBeNull()
      expect(buildHelperHooksBlock(t), what).toBeNull()
    }
  })
})

/** What a kind's entry carries beside the hook mode's own fields: an agent's start alone runs in the background. */
const background = (kind: string): { async?: true } => (kind === 'SubagentStart' ? { async: true } : {})

describe('buildHelperHooksBlock', () => {
  it('the app\'s command entries, PreToolUse one of them (2.1.3-beta.14), and nothing of the gateway\'s', () => {
    const block = buildHelperHooksBlock(win)!
    expect(Object.keys(block)).toEqual(ASKED)
    expect([MVP_EVENTS.length, ASKED.length]).toEqual([15, 14])
    // PermissionDenied is older than the app's minimum (2.1.89), so no version of Claude Code the app takes is spared it.
    expect(claudeHookKinds(MVP_EVENTS, CLAUDE_MIN_MANAGED_CLI_VERSION)).toContain('PermissionDenied')
    expect(MVP_EVENTS).toContain('PreToolUse')
    const command = helperHookCommand(win)
    for (const kind of ASKED) {
      expect(block[kind], kind).toEqual([{ matcher: '', hooks: [{ type: 'command', command, timeout: 10, ...background(kind) }] }])
    }
    // The PreToolUse entry runs the hook mode, not an http hook.
    expect(block.PreToolUse).toEqual([{ matcher: '', hooks: [{ type: 'command', command, timeout: 10 }] }])
    expect(block.PreToolUse).not.toEqual(buildHooksBlock(APP_ID, PORT, SECRET).PreToolUse)
    // Nothing of the gateway's anywhere: no URL, no token.
    expect(JSON.stringify(block)).not.toContain('/hook/')
    expect(JSON.stringify(block)).not.toContain(SECRET)
    expect(JSON.stringify(block)).not.toContain('X-CCC-Hook-Token')
  })
})

describe('switchHooksToHelper: the per-session settings file, in place', () => {
  let dir: string
  let file: string
  const inherited = {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'user-guard.sh' }] }],
    Stop: [{ matcher: '', hooks: [{ type: 'command', command: 'project-notify.sh' }] }],
    PreCompact: [{ matcher: '', hooks: [{ type: 'command', command: 'compact.sh' }] }],
  }
  /** As injectHooks writes it: the inherited hooks first, then the gateway's. */
  function writeAsSpawned(): string {
    const gw = buildHooksBlock(APP_ID, PORT, SECRET)
    const hooks: Record<string, unknown[]> = {}
    for (const [k, v] of Object.entries(inherited)) hooks[k] = [...v]
    for (const [k, v] of Object.entries(gw)) hooks[k] = [...(hooks[k] ?? []), ...v]
    const text = JSON.stringify({ statusLine: { type: 'command', command: 'statusline.js' }, permissions: { allow: ['mcp__conductor__canvas_render'] }, hooks }, null, 2)
    fs.writeFileSync(file, text)
    return text
  }

  beforeEach(() => {
    w.failWrites = false
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-hooks-switch-'))
    file = path.join(dir, `settings-${APP_ID}.json`)
  })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('all of them go to the hook mode, PreToolUse included; every inherited hook stays as it was, and so does the rest of the file', () => {
    writeAsSpawned()
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win })).toBe('switched')
    const text = fs.readFileSync(file, 'utf8')
    const after = JSON.parse(text)
    // The inherited PreToolUse first; then the app's own, the hook mode.
    expect(after.hooks.PreToolUse).toEqual([...inherited.PreToolUse, { matcher: '', hooks: [{ type: 'command', command: helperHookCommand(win), timeout: 10 }] }])
    // No gateway URL or token is left anywhere in the file.
    expect(text).not.toContain('/hook/')
    expect(text).not.toContain(SECRET)
    expect(text).not.toContain('X-CCC-Hook-Token')
    expect(after.statusLine).toEqual({ type: 'command', command: 'statusline.js' })
    expect(after.permissions).toEqual({ allow: ['mcp__conductor__canvas_render'] })
    const block = buildHelperHooksBlock(win)!
    // Inherited first, in their order; the app's own last.
    expect(after.hooks.PreToolUse).toEqual([...inherited.PreToolUse, ...block.PreToolUse])
    expect(after.hooks.Stop).toEqual([...inherited.Stop, ...block.Stop])
    expect(after.hooks.PreCompact).toEqual(inherited.PreCompact)
    for (const kind of MVP_EVENTS) {
      if (kind === 'PreToolUse' || kind === 'Stop') continue
      expect(after.hooks[kind], kind).toEqual(block[kind])
    }
  })

  it('switching twice changes nothing more: the switched file holds no gateway hooks, so the second finds none and leaves it as it is', () => {
    writeAsSpawned()
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win })).toBe('switched')
    const once = fs.readFileSync(file, 'utf8')
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win })).toBe('no-gateway-hooks')
    expect(fs.readFileSync(file, 'utf8')).toBe(once)
  })

  it('a file with no gateway hooks of this session is left as it is', () => {
    const lookalikes: Array<[string, unknown]> = [
      ['no hooks', { statusLine: { type: 'command', command: 'statusline.js' } }],
      ['another session\'s', { hooks: buildHooksBlock('abcdef0123456789abcdef02', PORT, SECRET) }],
      ['an entry with a field of its own', { hooks: { PreToolUse: [{ matcher: '', hooks: [{ type: 'http', url: `http://localhost:${PORT}/hook/${APP_ID}`, headers: { 'X-CCC-Hook-Token': SECRET }, timeout: 5 }] }] } }],
      ['another host', { hooks: { PreToolUse: [{ matcher: '', hooks: [{ type: 'http', url: `http://example.test:${PORT}/hook/${APP_ID}`, headers: { 'X-CCC-Hook-Token': SECRET } }] }] } }],
    ]
    for (const [what, content] of lookalikes) {
      const text = JSON.stringify(content)
      fs.writeFileSync(file, text)
      expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win }), what).toBe('no-gateway-hooks')
      expect(fs.readFileSync(file, 'utf8'), what).toBe(text)
    }
    fs.rmSync(file)
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win })).toBe('no-gateway-hooks')
    expect(fs.existsSync(file)).toBe(false)
  })

  it('a path the launcher cannot take, or a write that fails, leaves the file as it was', () => {
    const text = writeAsSpawned()
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: { ...win, store: 'C:\\a"b' } })).toBe('unsafe-path')
    expect(fs.readFileSync(file, 'utf8')).toBe(text)
    w.failWrites = true
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win })).toBe('not-written')
    expect(fs.readFileSync(file, 'utf8')).toBe(text)
  })
})

// 2.1.3-beta.40 (OPT40 PR 8, lane HOOK40 PR 1): Claude Code 2.1.139 and later
// starts a command hook from a program and a list of arguments with no shell
// ("args"), so on Windows the helper's hook mode costs two processes (the
// helper and its console host) in place of four (Git's launcher, Git's bash,
// the helper and its console host). A Claude Code before that does not know
// "args" and would start the helper with no mode: a helper from before
// 2.1.3-beta.40 exits 2 there, which REFUSES
// every tool call: the new form is written only when the version this tab will
// run is known and at least the floor, and every other case keeps the shell
// form byte for byte. The floor is the larger of 2.1.139 and the oldest Claude
// Code the app has proved (CLAUDE_MIN_MANAGED_CLI_VERSION), so a version between
// them, which knows `args` and which the app has not proved, gets the shell form.
const SHELL_WORD_RE = /(^|\s)(bash|sh|cmd|powershell|pwsh)(\.exe)?(\s|$)|\s-c\s|\bhook --store\b/i

/** The entries as the program form writes them, for `exe` and `store`. */
function programEntries(exe: string, store: string, kinds: readonly string[] = ASKED): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {}
  for (const kind of kinds) out[kind] = [{ matcher: '', hooks: [{ type: 'command', command: exe, args: ['hook', '--store', store, '--session', SID], timeout: 10, ...background(kind) }] }]
  return out
}

describe('the hook mode as a program and its arguments (Claude Code at the floor and later)', () => {
  it('the floor is the larger of 2.1.139 and the minimum the app has proved, and nothing under it is taken for new enough', () => {
    // The constant is written out in helper-hook-commands.ts (WP1 R2 and R4 refuse an import of the Claude package there): this pins it.
    const larger = compareVersions(CLAUDE_MIN_MANAGED_CLI_VERSION, '2.1.139') >= 0 ? CLAUDE_MIN_MANAGED_CLI_VERSION : '2.1.139'
    expect(HOOK_ARGS_MIN_CLAUDE).toBe(larger)
    for (const v of [HOOK_ARGS_MIN_CLAUDE, '2.1.290', '2.2.0', '3.0.0', '2.1.1000', `${HOOK_ARGS_MIN_CLAUDE}+build.5`]) expect(claudeStartsHookWithArgs(v), v).toBe(true)
    for (const v of ['2.1.277', '2.1.0', '2.0.999', '1.9.9', `${HOOK_ARGS_MIN_CLAUDE}-rc.1`, `${HOOK_ARGS_MIN_CLAUDE}-beta.2`]) expect(claudeStartsHookWithArgs(v), v).toBe(false)
    for (const v of [null, undefined, '', '   ', 'not a version', '2.1', '2', 'v', `${HOOK_ARGS_MIN_CLAUDE} (Claude Code)`, '2.1.x', `${HOOK_ARGS_MIN_CLAUDE}; rm -rf ~`, 7 as unknown as string]) expect(claudeStartsHookWithArgs(v), String(v)).toBe(false)
  })

  it('a version between 2.1.139 and the minimum the app has proved gets the shell form: it knows `args`, and the app has not proved it', () => {
    const before = buildHelperHooksBlock(win)!
    for (const v of ['2.1.139', '2.1.140', '2.1.200', '2.1.277']) {
      expect(claudeStartsHookWithArgs(v), v).toBe(false)
      expect(JSON.stringify(helperHookEntry(win, v)), v).toBe(JSON.stringify({ type: 'command', command: helperHookCommand(win), timeout: 10 }))
      expect(JSON.stringify(buildHelperHooksBlock(win, v)), v).toBe(JSON.stringify(before))
      expect(JSON.stringify(buildHelperHooksBlock(nix, v)), v).toBe(JSON.stringify(buildHelperHooksBlock(nix)))
    }
  })

  it('a text is a version when it reads as one (an old one is a version; null and a text that is not one are not known)', () => {
    for (const v of ['2.1.139', '2.1.138', '2.0.0', '2.1.139-rc.1', '2.1.290', 'v2.1.139']) expect(isClaudeVersion(v), v).toBe(true)
    for (const v of [null, undefined, '', '   ', 'not a version', '2.1', '2.1.139 (Claude Code)', 7, {}]) expect(isClaudeVersion(v), String(v)).toBe(false)
  })

  it('at the floor the entries are the helper program with its arguments, a timeout of 10, and no shell word', () => {
    for (const [target, exe, store] of [[win, WIN_EXE, WIN_STORE], [nix, NIX_EXE, NIX_STORE]] as const) {
      const block = buildHelperHooksBlock(target, HOOK_ARGS_MIN_CLAUDE)!
      expect(Object.keys(block)).toEqual(ASKED)
      expect(block).toEqual(programEntries(exe, store))
      // The command is the program alone; every other word is an argument; no shell is named anywhere.
      for (const kind of ASKED) {
        const hook = (block[kind][0] as { hooks: Array<Record<string, unknown>> }).hooks[0]
        expect(Object.keys(hook), kind).toEqual(['type', 'command', 'args', 'timeout', ...Object.keys(background(kind))])
        expect(hook.command, kind).toBe(exe)
        expect(hook.args, kind).toEqual(['hook', '--store', store, '--session', SID])
      }
      expect(JSON.stringify(block)).not.toMatch(SHELL_WORD_RE)
      expect(JSON.stringify(block)).not.toContain('/hook/')
      expect(JSON.stringify(block)).not.toContain('X-CCC-Hook-Token')
    }
  })

  it('a newer Claude Code takes it too', () => {
    for (const v of ['2.1.279', '2.1.290', '2.2.0', '3.0.0']) expect(buildHelperHooksBlock(win, v), v).toEqual(programEntries(WIN_EXE, WIN_STORE, claudeHookKinds(MVP_EVENTS, v)))
  })

  it('with 2.1.277, with null, with nothing and with a text that is no version, the shell form byte for byte as before', () => {
    const before = buildHelperHooksBlock(win)!
    // As this build wrote it before the program form: entries of the command string and a timeout of 10.
    const command = helperHookCommand(win)
    for (const kind of ASKED) expect(JSON.stringify(before[kind]), kind).toBe(JSON.stringify([{ matcher: '', hooks: [{ type: 'command', command, timeout: 10, ...background(kind) }] }]))
    for (const v of ['2.1.277', '2.0.0', null, undefined, '', 'not a version', '2.1', `${HOOK_ARGS_MIN_CLAUDE}-rc.1`, `${HOOK_ARGS_MIN_CLAUDE} (Claude Code)`]) {
      expect(JSON.stringify(buildHelperHooksBlock(win, v)), String(v)).toBe(JSON.stringify(before))
      expect(JSON.stringify(buildHelperHooksBlock(nix, v)), String(v)).toBe(JSON.stringify(buildHelperHooksBlock(nix)))
    }
  })

  it('a path with a space, an accent, an apostrophe, a dollar sign and a percent sign goes in as it is: no quoting, no forward slashes made', () => {
    const hook = (helperHookEntry(win, HOOK_ARGS_MIN_CLAUDE) as { command: string; args: string[] })
    expect(hook.command).toBe(WIN_EXE)
    expect(hook.command).toContain("Zoë O'Brien $x %y%")
    expect(hook.args[2]).toBe(WIN_STORE)
    const nixHook = (helperHookEntry(nix, HOOK_ARGS_MIN_CLAUDE) as { command: string; args: string[] })
    expect(nixHook.command).toBe(NIX_EXE)
    expect(nixHook.args[2]).toBe(NIX_STORE)
    // The second Windows path (brackets aside, everything a shell cares about) the same.
    expect((helperHookEntry(win2, HOOK_ARGS_MIN_CLAUDE) as { command: string }).command).toBe(win2.helperPath)
    // A bracket needs no refusal here: no shell reads the path, so PowerShell's wildcard reading never meets it.
    const bracket: HelperHookTarget = { ...win2, helperPath: 'C:\\Users\\a[1]\\aicc-helper.exe' }
    expect((helperHookEntry(bracket, HOOK_ARGS_MIN_CLAUDE) as { command: string }).command).toBe('C:\\Users\\a[1]\\aicc-helper.exe')
  })

  it('a path the launcher cannot take safely, or a session id that breaks its pattern, still gives null, in both forms', () => {
    const bad: Array<[string, HelperHookTarget]> = [
      ['a double quote (Git Bash)', { ...win, store: 'C:\\Users\\a"b\\store' }],
      ['a line feed (Git Bash)', { ...win, helperPath: 'C:\\Users\\a\nb\\aicc-helper.exe' }],
      ['a control character (Git Bash)', { ...win, store: 'C:\\Users\\a\u0007b\\store' }],
      ['a C1 control character (Git Bash)', { ...win, store: 'C:\\Users\\a\u0085b\\store' }],
      ['a network path (Git Bash)', { ...win, helperPath: '\\\\server\\share\\aicc-helper.exe' }],
      ['a relative path (Git Bash)', { ...win, store: 'helper\\store' }],
      ['an empty path', { ...win, helperPath: '' }],
      ['a relative path (/bin/sh)', { ...nix, helperPath: 'helper/aicc-helper' }],
      ['a control character (/bin/sh)', { ...nix, store: '/home/a\nb/store' }],
      ['a Windows path given to /bin/sh', { ...nix, helperPath: WIN_EXE }],
      ['a session id that breaks its pattern', { ...win, sid: 'ag 0123; rm -rf ~' }],
    ]
    for (const [what, t] of bad) {
      for (const v of [HOOK_ARGS_MIN_CLAUDE, '2.1.277', null]) {
        expect(helperHookEntry(t, v), `${what} / ${String(v)}`).toBeNull()
        expect(buildHelperHooksBlock(t, v), `${what} / ${String(v)}`).toBeNull()
      }
    }
  })

  it('the entry a kind gets is the same for every kind (a later step gives two of them an address), but that an agent\'s start also runs in the background', () => {
    const entry = helperHookEntry(win, HOOK_ARGS_MIN_CLAUDE)!
    for (const kind of ASKED) expect(((buildHelperHooksBlock(win, HOOK_ARGS_MIN_CLAUDE)![kind][0]) as { hooks: unknown[] }).hooks[0], kind).toEqual({ ...entry, ...background(kind) })
  })

  // Claude Code waits for a hook and draws a row for it while it runs. In the
  // background it does not wait and the row is hardly ever there, and only a
  // command hook can run there. A
  // prompt's and a turn's end must be heard in order, so no other kind does.
  it('only an agent\'s start runs in the background, in either form, with the tool events posted or not', () => {
    const post = { port: 50123, token: 'ab'.repeat(32) }
    for (const v of [HOOK_ARGS_MIN_CLAUDE, '2.1.277', null]) {
      for (const target of [win, nix, { ...win, post }]) {
        const block = buildHelperHooksBlock(target, v)!
        const hooks = Object.entries(block).map(([kind, entries]) => [kind, (entries[0] as { hooks: Array<Record<string, unknown>> }).hooks[0]] as const)
        expect(hooks.filter(([, hook]) => 'async' in hook).map(([kind]) => kind), String(v)).toEqual(['SubagentStart'])
        expect(hooks.find(([kind]) => kind === 'SubagentStart')![1], String(v)).toMatchObject({ type: 'command', async: true })
      }
    }
  })
})

describe('2.1.3-beta.43 (ADR-061): the two tool events by http to the holder\'s port', () => {
  const post = { port: 50123, token: 'ab'.repeat(32) }
  const http = { type: 'http', url: 'http://127.0.0.1:50123/event', headers: { 'X-CCC-Hook-Token': post.token }, timeout: 5 }

  it('with the address, PreToolUse and PostToolUse post to the port and every other kind runs the command; without it all are commands', () => {
    const plain = buildHelperHooksBlock(win, HOOK_ARGS_MIN_CLAUDE)!
    const block = buildHelperHooksBlock({ ...win, post }, HOOK_ARGS_MIN_CLAUDE)!
    expect(Object.keys(block)).toEqual(Object.keys(plain))
    for (const kind of ['PreToolUse', 'PostToolUse']) expect(block[kind], kind).toEqual([{ matcher: '', hooks: [http] }])
    for (const kind of Object.keys(block).filter((k) => k !== 'PreToolUse' && k !== 'PostToolUse')) expect(block[kind], kind).toEqual(plain[kind])
    for (const kind of Object.keys(plain)) expect(JSON.stringify(plain[kind]), kind).toContain('"type":"command"')
    // By its number, never by a name, and on a path the clean-up of an older build takes for no gateway file.
    expect(JSON.stringify(block)).not.toContain('localhost')
    expect(JSON.stringify(block)).not.toContain('/hook/')
  })

  it('the switch writes it, and the way back after a refused launch leaves neither the token nor the port', () => {
    w.failWrites = false
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-hooks-post-'))
    try {
      const file = path.join(dir, `settings-${APP_ID}.json`)
      const spawned = JSON.stringify({ hooks: buildHooksBlock(APP_ID, PORT, SECRET) }, null, 2)
      fs.writeFileSync(file, spawned)
      let back: (() => boolean) | null = null
      expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: { ...win, post }, claudeVersion: HOOK_ARGS_MIN_CLAUDE, onSwitched: (b) => { back = b } })).toBe('switched')
      const after = JSON.parse(fs.readFileSync(file, 'utf8'))
      expect(after.hooks.PreToolUse).toEqual([{ matcher: '', hooks: [http] }])
      expect(back!()).toBe(true)
      const text = fs.readFileSync(file, 'utf8')
      expect(text).not.toContain(post.token)
      expect(text).not.toContain('50123')
      expect(JSON.parse(text).hooks).toEqual(JSON.parse(spawned).hooks)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('switchHooksToHelper with the program form', () => {
  let dir: string
  let file: string
  const inherited = {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'user-guard.sh' }] }],
    Stop: [{ matcher: '', hooks: [{ type: 'command', command: 'node', args: ['project-notify.js', '--quiet'] }] }],
    PreCompact: [{ matcher: '', hooks: [{ type: 'command', command: 'compact.sh' }] }],
  }
  function writeAsSpawned(): string {
    const gw = buildHooksBlock(APP_ID, PORT, SECRET)
    const hooks: Record<string, unknown[]> = {}
    for (const [k, v] of Object.entries(inherited)) hooks[k] = [...v]
    for (const [k, v] of Object.entries(gw)) hooks[k] = [...(hooks[k] ?? []), ...v]
    const text = JSON.stringify({ statusLine: { type: 'command', command: 'statusline.js' }, hooks }, null, 2)
    fs.writeFileSync(file, text)
    return text
  }
  beforeEach(() => {
    w.failWrites = false
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-hooks-args-'))
    file = path.join(dir, `settings-${APP_ID}.json`)
  })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('the file holds the program form for all of them, the user\'s own hooks stay in their order (one of them with args of its own), and nothing of the gateway is left', () => {
    writeAsSpawned()
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win, claudeVersion: HOOK_ARGS_MIN_CLAUDE })).toBe('switched')
    const text = fs.readFileSync(file, 'utf8')
    const after = JSON.parse(text)
    const block = programEntries(WIN_EXE, WIN_STORE)
    expect(after.hooks.PreToolUse).toEqual([...inherited.PreToolUse, ...block.PreToolUse])
    expect(after.hooks.Stop).toEqual([...inherited.Stop, ...block.Stop])
    expect(after.hooks.PreCompact).toEqual(inherited.PreCompact)
    for (const kind of ASKED) expect(after.hooks[kind].slice(-1), kind).toEqual(block[kind])
    expect(text).not.toContain('/hook/')
    expect(text).not.toContain(SECRET)
    expect(text).not.toContain('X-CCC-Hook-Token')
    expect(after.statusLine).toEqual({ type: 'command', command: 'statusline.js' })
  })

  it('without a version, or with an old one, the file is as before: the shell form', () => {
    writeAsSpawned()
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win })).toBe('switched')
    const unknown = fs.readFileSync(file, 'utf8')
    writeAsSpawned()
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win, claudeVersion: '2.1.277' })).toBe('switched')
    expect(fs.readFileSync(file, 'utf8')).toBe(unknown)
    writeAsSpawned()
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win, claudeVersion: null })).toBe('switched')
    expect(fs.readFileSync(file, 'utf8')).toBe(unknown)
    expect(unknown).toContain(' hook --store ')
    expect(unknown).not.toContain('"args": [\n              "hook"')
  })

  it('switching back after a launch the holder refused takes the program form out too, and the gateway\'s hooks return in the place the app put them', () => {
    writeAsSpawned()
    let back: (() => boolean) | undefined
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win, claudeVersion: HOOK_ARGS_MIN_CLAUDE, onSwitched: (b) => { back = b } })).toBe('switched')
    expect(back).toBeTypeOf('function')
    // Before it: the file held the program form.
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).hooks.PreToolUse.slice(-1)).toEqual(programEntries(WIN_EXE, WIN_STORE).PreToolUse)
    expect(back!()).toBe(true)
    const text = fs.readFileSync(file, 'utf8')
    const after = JSON.parse(text)
    const gateway = buildHooksBlock(APP_ID, PORT, SECRET)
    for (const kind of ASKED) expect(after.hooks[kind].slice(-1), kind).toEqual(gateway[kind])
    expect(after.hooks.PreToolUse).toEqual([...inherited.PreToolUse, ...gateway.PreToolUse])
    expect(after.hooks.Stop).toEqual([...inherited.Stop, ...gateway.Stop])
    expect(text).not.toContain(WIN_EXE.replace(/\\/g, '\\\\'))
    expect(text).not.toContain('aicc-helper')
    expect(text).not.toContain('"--store"')
    // The user's own hook with arguments of its own is still there, untouched.
    expect(after.hooks.Stop[0]).toEqual(inherited.Stop[0])
  })

  it('a second switch changes nothing: the file holds no gateway hooks any more', () => {
    writeAsSpawned()
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win, claudeVersion: HOOK_ARGS_MIN_CLAUDE })).toBe('switched')
    const once = fs.readFileSync(file, 'utf8')
    expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win, claudeVersion: HOOK_ARGS_MIN_CLAUDE })).toBe('no-gateway-hooks')
    expect(fs.readFileSync(file, 'utf8')).toBe(once)
  })
})

// #861: the events Needs you is read from. An older Claude Code opens every
// session with a warning about an event it does not know, so one newer than
// the app's minimum is asked only where the version is known to have it.
describe('the events asked for Needs you (#861)', () => {
  let dir: string
  let file: string
  beforeEach(() => {
    w.failWrites = false
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-hooks-events-'))
    file = path.join(dir, `settings-${APP_ID}.json`)
  })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('every Claude Code the app manages is asked when it asks permission, when a tool fails, and about an MCP server\'s question', () => {
    for (const v of [null, CLAUDE_MIN_MANAGED_CLI_VERSION, '2.1.335']) {
      const block = buildHooksBlock(APP_ID, PORT, SECRET, v)
      for (const kind of ['PermissionRequest', 'PostToolUseFailure', 'Elicitation', 'ElicitationResult']) expect(Object.keys(block), `${kind} ${v}`).toContain(kind)
    }
  })

  it('Interrupt is asked from 2.1.335 only, and never of a version not known', () => {
    for (const v of [null, undefined, '', 'not a version', '2.1.334', CLAUDE_MIN_MANAGED_CLI_VERSION, '2.1.335-rc.1']) {
      expect(Object.keys(buildHooksBlock(APP_ID, PORT, SECRET, v)), String(v)).not.toContain('Interrupt')
      expect(Object.keys(buildHelperHooksBlock(win, v)!), String(v)).not.toContain('Interrupt')
    }
    for (const v of ['2.1.335', '2.1.400', '3.0.0']) {
      expect(Object.keys(buildHooksBlock(APP_ID, PORT, SECRET, v)), v).toContain('Interrupt')
      expect(Object.keys(buildHelperHooksBlock(win, v)!), v).toContain('Interrupt')
    }
  })

  it('a switch takes out every gateway entry the file holds, whatever version it was written for', () => {
    for (const [written, switched] of [['2.1.351', null], [null, '2.1.351']] as const) {
      fs.writeFileSync(file, JSON.stringify({ hooks: buildHooksBlock(APP_ID, PORT, SECRET, written) }))
      let back: (() => boolean) | undefined
      expect(switchHooksToHelper({ settingsPath: file, sessionId: APP_ID, target: win, claudeVersion: switched, onSwitched: (b) => { back = b } })).toBe('switched')
      expect(fs.readFileSync(file, 'utf8'), String(written)).not.toContain('/hook/')
      // Back: the gateway's entries it held, and no event it did not.
      expect(back!()).toBe(true)
      const after = JSON.parse(fs.readFileSync(file, 'utf8')) as { hooks: Record<string, unknown[]> }
      const gateway = buildHooksBlock(APP_ID, PORT, SECRET, written)
      for (const [kind, entries] of Object.entries(after.hooks)) expect(entries, `${kind} ${written}`).toEqual(gateway[kind] ?? [])
    }
  })
})
