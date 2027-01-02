// A sign-in tab on this computer starts Claude Code itself.
//
// Adding a Claude account (or signing one in again) opens a shell-only tab
// under that account. It used to open a bare shell and tell the user to "Run
// claude". On Windows the shell is Windows PowerShell 5.1, and with Claude
// Code installed by npm the folder holds claude.ps1 beside claude.cmd:
// PowerShell reads `claude` as claude.ps1, the default script policy refuses
// it, and the account was never signed in. Now the tab types the line a
// Claude tab types (buildClaudeLaunchCommand, through buildClaudeSignInLine),
// for the Claude Code a Claude tab would start (resolveClaudeForPty: on
// Windows the full path of claude.exe, claude.cmd or claude.bat), so the user
// only signs in, when it asks or with /login.
//
// It does so only under the account the tab was opened for, as a Claude tab
// runs only on its own account: a sign-in tab whose account is not set up
// here, or that names none, starts nothing. Otherwise Claude Code would run
// on this computer's own Claude sign-in, and a /login there would replace it.
//
// The real spawnPty, the real line builder and, on a Windows host, the real
// resolveClaudeBinary over a PATH folder holding npm's claude.cmd and
// claude.ps1. A sign-in tab is opened as the app opens it: with the account's
// id, whose folder is under this test's own root, so it is held behind the
// project-settings check and starts when that answers. The account's folder
// steps (links, folder checks, the launch environment) are stood in, so no
// folder's permissions are changed. node-pty records; nothing is started.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { AccountProfile } from '../../../src/shared/account-types'

type Refusal = { code: string; providerId: string; message: string }
const h = vi.hoisted(() => ({
  root: '',
  /** What each shell build was asked: a session's builder and a terminal tab's (terminal-tab.ts). */
  built: [] as Array<Record<string, unknown>>,
  /** What each terminal tab's shell was handed as the variables every tab carries. */
  tabEnv: [] as unknown[],
  writes: [] as string[],
  spawned: 0,
  asked: 0,
  bin: '',
  notFound: false,
  /** The home each launch environment was composed for (withAccountHome). */
  homes: [] as Array<string | null>,
  /** What the launch rule answers when a held launch's wait ends (null: it may start). */
  refusal: null as Refusal | null,
  /** Every provider the launch rule was asked about. */
  ruleAsked: [] as string[],
}))

vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { getPath: () => process.env.TEMP },
}))
vi.mock('node-pty', () => ({ spawn: (file: string) => {
  h.spawned++
  return {
    pid: 4848, cols: 80, rows: 24, process: file,
    onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }),
    write: (d: string) => { h.writes.push(String(d)) }, resize() {}, kill() {}, pause() {}, resume() {}, clear() {},
  }
} }))
vi.mock('../../../src/main/login-shell', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/login-shell')>()),
  localSessionShell: () => '/bin/bash',
}))
// A terminal or sign-in tab's shell: what the start asks of it is recorded and a fixed shell answered.
vi.mock('../../../src/main/terminal-tab', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/terminal-tab')>()),
  buildTerminalShell: (opts: Record<string, unknown>, parts: { env: unknown }) => {
    h.built.push(opts)
    h.tabEnv.push(parts.env)
    return process.platform === 'win32' ? { cmd: 'powershell.exe', args: [], env: {} } : { cmd: '/bin/bash', args: ['-l'], env: {} }
  },
}))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => h.root,
}))
// The project's settings are clean: these cases are about what the tab
// starts once the check has answered, not the check.
vi.mock('../../../src/main/managed-launch-diagnostics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/managed-launch-diagnostics')>()),
  gateManagedLaunchDirs: async () => ({ status: 'clean' }),
}))
// An account is a folder under the test's root, named by an id of the real
// shape; nothing of a real account is read or changed. The launch
// environment records the home it was given and sets USERPROFILE to it.
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/account-profiles')>()
  const nodePath = require('path') as typeof import('path')
  return {
    ...real,
    getProfileConfigDir: (id: string) => {
      if (!real.isValidProfileId(id)) throw new Error('invalid profile id')
      return nodePath.join(h.root, 'profiles', id)
    },
    getPrimaryProfileId: () => null,
    setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
    checkProfileCredentialFolders: () => Promise.resolve(),
  }
})
vi.mock('../../../src/main/providers/account-start', () => ({
  withAccountHome: (env: Record<string, string>, home: string | null) => {
    h.homes.push(home)
    return home ? { ...env, USERPROFILE: home } : { ...env }
  },
}))
// Main's launch rule, asked again when a held launch's wait ends: scripted.
vi.mock('../../../src/main/provider-launch-gate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/provider-launch-gate')>()),
  providerLaunchRefusal: (id: string) => { h.ruleAsked.push(id); return h.refusal },
}))

const consumers = await import('../../../src/main/profile-consumers')
const { spawnPty, killPty } = await import('../../../src/main/pty-manager')
const { REMOVED_ACCOUNT_REFUSAL } = await import('../../../src/main/providers/claude/prepare')
const { SIGN_IN_NO_ACCOUNT_REFUSAL, SIGN_IN_REMOVED_ACCOUNT_REFUSAL, localSignInProvider, signInTabInactiveRefusal } = await import('../../../src/main/local-sign-in-tab')
const { _setRootsForTest, upsertProfile, inactiveAccountRefusal } = await import('../../../src/main/account-profiles')
const { APP_KNOWLEDGE_SECTIONS } = await import('../../../src/shared/app-knowledge')
const { registerFakeClaudePackage } = await import('../../helpers/claude-package')
const { createClaudePackage } = await import('../../../src/main/providers/claude')
const { _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { resolveClaudeBinary } = await import('../../../src/main/providers/claude/spawn')
const { buildClaudeLaunchCommand, buildClaudeSignInLine, LAUNCHER_PROGRAM_LOOKUP, CLAUDE_BIN_BRACKETS_REFUSAL } = await import('../../../src/main/providers/claude/launch-command')
const { PS_SET_LOCATION } = await import('../../../src/main/terminal-launch-line')
const { providerOffMessage } = await import('../../../src/shared/providers')

const WIN = process.platform === 'win32'
const payloads: Array<[string, unknown]> = []
const win = { webContents: { send: (channel: string, payload?: unknown) => { payloads.push([channel, payload]) } }, isDestroyed: () => false } as never
const sent = (channel: string): unknown[] => payloads.filter(([c]) => c === channel).map(([, p]) => p)
const terminal = (): string => sent(`pty:data:${SID}`).map(String).join('')
const NOT_FOUND = 'Claude Code was not found in a folder PATH names'
const OFF: Refusal = { code: 'provider-off', providerId: 'claude', message: providerOffMessage('Claude Code') }
let folder = ''
let seq = 0
let SID = ''

/** Wait, in real time and bounded, for something the held launch does. */
const until = async (cond: () => boolean, why: string): Promise<void> => {
  const deadline = Date.now() + 8000
  while (!cond() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5))
  if (!cond()) throw new Error(`timed out waiting: ${why}`)
}
/** Let the 300 ms launch write of a tab that started at once run. */
const launchWrite = (): Promise<void> => new Promise((r) => setTimeout(r, 450))

beforeEach(() => {
  SID = `signintab${String(++seq).padStart(15, '0')}`
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-signin-tab-')))
  folder = path.join(h.root, 'project')
  fs.mkdirSync(folder)
  // npm's install of Claude Code on Windows: the batch launcher and the
  // PowerShell script side by side, and nothing else named claude.
  h.bin = path.join(h.root, 'npm')
  fs.mkdirSync(h.bin)
  fs.writeFileSync(path.join(h.bin, 'claude.cmd'), '@ECHO off\r\n')
  fs.writeFileSync(path.join(h.bin, 'claude.ps1'), '#!/usr/bin/env pwsh\r\n')
  consumers._resetProfileConsumersForTest()
  h.built = []
  h.tabEnv = []
  h.writes = []
  h.spawned = 0
  h.asked = 0
  h.notFound = false
  h.homes = []
  h.refusal = null
  h.ruleAsked = []
  payloads.length = 0
  registerFakeClaudePackage({
    id: 'claude', displayName: 'Claude',
    // On Windows the real lookup, over a PATH that names only npm's folder;
    // elsewhere `claude`, which is what resolveClaudeBinary answers for a
    // sh-family login shell.
    resolveBinary: () => {
      h.asked++
      if (h.notFound) throw new Error(NOT_FOUND)
      return WIN ? resolveClaudeBinary(undefined, { PATH: h.bin }) : { cmd: 'claude', args: [] }
    },
    buildSpawnCommand: (opts: Record<string, unknown>) => { h.built.push(opts); return { cmd: WIN ? 'powershell.exe' : '/bin/bash', args: WIN ? [] : ['-l'], env: {} } },
    detectUiRunning: () => false,
    ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
    resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  } as never)
})
afterEach(() => {
  try { killPty(SID) } catch { /* not started */ }
  consumers._resetProfileConsumersForTest()
  // TEST CLEANUP GUARD: only this test's own folder under the temp folder.
  if (h.root && path.dirname(h.root) === fs.realpathSync.native(os.tmpdir()) && /^ccc-signin-tab-/.test(path.basename(h.root))) fs.rmSync(h.root, { recursive: true, force: true })
})

/** An account set up here: its folder exists under the test's root. */
const account = (): string => {
  const id = `profile-signin${String(seq).padStart(4, '0')}-abcdef`
  fs.mkdirSync(path.join(h.root, 'profiles', id), { recursive: true })
  return id
}
/** A sign-in tab's options, as TerminalView sends them for useAddAccount's tab. */
const signIn = (profileId: string): Record<string, unknown> => ({ shellOnly: true, provider: 'claude', localAccountSignIn: true, profileId })
const spawn = (options: Record<string, unknown>): void => { spawnPty(win, SID, { cwd: folder, ...options } as never) }

describe('a sign-in tab starts the Claude Code a Claude tab would start, so the user only signs in there', () => {
  it('under its account, once the project check answers: the Claude tab\'s own line for the resolved Claude Code', async () => {
    const id = account()
    spawn(signIn(id))
    // Held behind the project-settings check, as any launch on an account is.
    expect(h.spawned).toBe(0)
    await until(() => h.writes.length > 0, 'the sign-in tab to type its line')
    const claudeBin = WIN ? path.join(h.bin, 'claude.cmd') : 'claude'
    // A sign-in tab is on an account: its line clears, after the shell's own files ran, what decides who signs in.
    const line = buildClaudeSignInLine({ platform: WIN ? 'win32' : 'posix', cwd: folder, claudeBin, leftOutFromEnv: true })
    // Mutation to prove this can fail: drop the sign-in branch of the
    // shell-only launch write; the tab then types only its cd line.
    expect(h.writes).toEqual([`${line}\r`])
    // Looked up once, as a Claude tab looks it up.
    expect(h.asked).toBe(1)
    // The tab's shell, and the Claude Code it starts, run in the account's home.
    expect(h.homes).toEqual([path.join(h.root, 'profiles', id)])
    if (WIN) {
      // npm's batch launcher by its full path, after the program lookup a
      // Claude tab applies before one; never the script PowerShell refuses.
      expect(line).toContain(`& '${claudeBin}'; exit`)
      expect(line).toContain(LAUNCHER_PROGRAM_LOOKUP)
      expect(line).not.toMatch(/claude\.ps1/i)
    } else {
      expect(line).toBe(`cd '${folder}' && eval "unset CCC_LEFT_OUT $CCC_LEFT_OUT" && 'claude'; exit`)
    }
  })

  it('its shell is built as a sign-in tab\'s (the shell is told it is one)', async () => {
    spawn(signIn(account()))
    await until(() => h.writes.length > 0, 'the sign-in tab to start')
    // Built on the first pass and again when the held launch starts.
    expect(h.built.length).toBeGreaterThan(0)
    for (const b of h.built) expect(b).toMatchObject({ signIn: true })
  })

  it('a terminal tab is as it was: its own folder line only, and Claude Code is not looked for', async () => {
    spawn({ shellOnly: true, provider: 'claude' })
    await launchWrite()
    expect(h.asked).toBe(0)
    expect(h.built[0].signIn).toBeFalsy()
    expect(h.writes).toHaveLength(1)
    expect(h.writes[0]).toMatch(WIN ? new RegExp(`^${PS_SET_LOCATION.replace(/[.\\]/g, '\\$&')} -LiteralPath `) : /^cd '/)
  })

  it('a terminal tab whose account folder is gone still opens, without an account, as before', async () => {
    spawn({ shellOnly: true, provider: 'claude', profileId: 'profile-gone0000-abcdef' })
    await launchWrite()
    expect(h.spawned).toBe(1)
    expect(h.asked).toBe(0)
    expect(h.homes).toEqual([null])
  })

  it('the mark does nothing on an elevated terminal: Claude Code is never started elevated', async () => {
    spawn({ shellOnly: true, provider: 'claude', localAccountSignIn: true, elevated: true })
    await launchWrite()
    expect(h.asked).toBe(0)
    expect(h.built[0].signIn).toBeFalsy()
    // No line names Claude Code (the folder's own name may hold "claude").
    expect(h.writes.some((w) => /claude\.(cmd|exe|bat)'|'claude'/i.test(w))).toBe(false)
  })

  it('a Claude Code that is not found starts nothing, and the tab is told why', async () => {
    h.notFound = true
    spawn(signIn(account()))
    await until(() => sent(`pty:exit:${SID}`).length > 0, 'the held sign-in tab to say it did not start')
    expect(h.spawned).toBe(0)
    expect(terminal()).toContain(NOT_FOUND)
    expect(h.writes).toEqual([])
  })
})

// A shell tab, and a sign-in tab above all, carries the protective variables a
// hand-run Claude Code needs (the mouse and the alternate screen stay xterm's,
// so a right-click copies and does not paste, at a PowerShell prompt EXECUTING
// the clipboard; no background-task keystroke strands the conversation). The
// builder does not stamp them on a shell itself: pty-manager asks every
// registered package what a terminal tab carries (terminalTabEnvOf) and hands
// the builder the answer, and these cases read what it was handed. The settings
// file here is empty, so each variable is at its default, whatever this
// computer's own environment says.
describe('a shell tab is handed the variables a terminal tab carries', () => {
  const CARRIED = {
    CLAUDE_CODE_DISABLE_MOUSE: '1',
    CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN: '1',
    CLAUDE_CODE_DISABLE_MOUSE_CLICKS: '1',
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    // Where a tab's terminal is not a Windows console, Claude Code's redraws are drawn whole. This file runs as the
    // computer it is on; both kinds are in providers/claude/session-launch-env.test.ts.
    ...(WIN ? {} : { CLAUDE_CODE_FORCE_SYNC_OUTPUT: '1' }),
  }

  // Mutation to prove this can fail: hand the tab's shell an empty env in
  // pty-manager in place of terminalTabEnvOf's answer.
  it('a sign-in tab: every build of it is handed them all', async () => {
    spawn(signIn(account()))
    await until(() => h.writes.length > 0, 'the sign-in tab to start')
    expect(h.tabEnv.length).toBeGreaterThan(0)
    for (const env of h.tabEnv) expect(env).toEqual(CARRIED)
  })

  it('a terminal tab the user opens: handed them all', async () => {
    spawn({ shellOnly: true, provider: 'claude' })
    await launchWrite()
    expect(h.tabEnv).toEqual([CARRIED])
  })

  it('a terminal tab that is elevated: handed them all too (sudo keeps them from the builder\'s side)', async () => {
    spawn({ shellOnly: true, provider: 'claude', elevated: true })
    await launchWrite()
    expect(h.tabEnv).toEqual([CARRIED])
  })

  it('a session that starts Claude Code is handed none (it stamps them from its own part)', async () => {
    spawn({ provider: 'claude' })
    await launchWrite()
    expect(h.built.length).toBeGreaterThan(0)
    expect(h.tabEnv).toEqual([])
  })
})

// A Claude tab never runs on this computer's own Claude sign-in: it runs on
// the account it names, or the primary when it names none, or not at all. A
// sign-in tab is held to that rule, and is never given the primary in its
// place: it was opened to sign one account in.
describe('a sign-in tab with no account set up here starts nothing', () => {
  // Mutation to prove this can fail: keep a sign-in tab out of the
  // missing-account refusal (`!shellOnly` alone); the tab then types Claude
  // Code's line on the real home, or is stopped only by the second guard
  // with the other sentence. Or give it the Claude tab's sentence again
  // (REMOVED_ACCOUNT_REFUSAL), which tells the user to choose an account a
  // sign-in tab has no way to choose.
  it('its account\'s folder is gone (the account was removed): refused with the sign-in tab\'s own sentence, and Claude Code is not looked for', () => {
    expect(() => spawn(signIn('profile-gone0000-abcdef'))).toThrow(SIGN_IN_REMOVED_ACCOUNT_REFUSAL)
    expect(SIGN_IN_REMOVED_ACCOUNT_REFUSAL).not.toBe(REMOVED_ACCOUNT_REFUSAL)
    expect(SIGN_IN_REMOVED_ACCOUNT_REFUSAL).not.toMatch(/Choose an account/)
    expect(h.spawned).toBe(0)
    expect(h.asked).toBe(0)
    expect(h.writes).toEqual([])
  })

  it('an id that is not an account\'s: refused the same way', () => {
    expect(() => spawn(signIn('../profile-x'))).toThrow(SIGN_IN_REMOVED_ACCOUNT_REFUSAL)
    expect(h.spawned).toBe(0)
  })

  // Mutation to prove this can fail: drop both the no-account refusal and
  // the second guard before the line; the tab then opens on the real home
  // and types Claude Code's line.
  it('it names no account: refused, with a sentence that says so', () => {
    expect(() => spawn({ shellOnly: true, provider: 'claude', localAccountSignIn: true })).toThrow(SIGN_IN_NO_ACCOUNT_REFUSAL)
    expect(h.spawned).toBe(0)
    expect(h.asked).toBe(0)
    expect(h.homes).toEqual([])
  })
})

// Inactive means the account is not used. A
// sign-in tab starts Claude Code under its account, and after /login that is
// a full Claude Code session on it, so a sign-in tab on an inactive account
// starts nothing, as a Claude tab on it starts nothing. It says to make the
// account active first: it was opened for this one account, so it cannot be
// told to choose another, as a Claude tab is. A plain terminal tab of the
// account is not a launch the app starts, and opens as before.
//
// The saved account list is this test's own (profiles.json under the test's
// root), so the account is made inactive as Settings, Accounts makes it.
describe('a sign-in tab on an inactive account starts nothing, and says to make the account active first', () => {
  beforeEach(() => {
    _setRootsForTest({ resourcesDir: path.join(h.root, 'resources'), sharedRoot: path.join(h.root, 'shared') })
  })
  afterEach(() => { _setRootsForTest(null) })

  /** The account's entry in the saved list, active or made inactive. */
  const save = (id: string, active: boolean): void => {
    upsertProfile({ id, name: 'Side work', accountEmail: 'side@example.test', createdAt: 0, active })
  }

  // Mutation to prove this can fail: keep a sign-in tab out of the inactive
  // check again (`if (!shellOnly) assertAccountActive(...)` alone); the tab
  // then starts Claude Code under the inactive account and types its line.
  // Or give it the Claude tab's check (`!shellOnly || signInTab`): it is then
  // refused with the Claude tab's sentence, which says to choose another
  // account a sign-in tab has no way to choose.
  it('refused before anything starts, with the sign-in tab\'s own sentence: Claude Code is not looked for and no shell opens', () => {
    const id = account()
    save(id, false)
    const why = signInTabInactiveRefusal(id)!
    expect(why).toBe('The Claude account "Side work" is inactive, so this sign-in tab did not start Claude Code. Make the account active first: use Make active on "Side work" on the Accounts page, then sign it in again.')
    expect(() => spawn(signIn(id))).toThrow(why)
    expect(h.spawned).toBe(0)
    expect(h.asked).toBe(0)
    expect(h.writes).toEqual([])
    // No launch environment was made for it either.
    expect(h.homes).toEqual([])
  })

  it('an active account\'s sign-in tab still starts Claude Code under it', async () => {
    const id = account()
    save(id, true)
    spawn(signIn(id))
    await until(() => h.writes.length > 0, 'the sign-in tab to type its line')
    const claudeBin = WIN ? path.join(h.bin, 'claude.cmd') : 'claude'
    expect(h.writes).toEqual([`${buildClaudeSignInLine({ platform: WIN ? 'win32' : 'posix', cwd: folder, claudeBin, leftOutFromEnv: true })}\r`])
    expect(h.homes).toEqual([path.join(h.root, 'profiles', id)])
  })

  // Mutation to prove this can fail: drop the re-check on the held start
  // (ask the account only on the first pass); the tab then starts Claude
  // Code on the account made inactive while it waited.
  it('made inactive while it waits for the project check: nothing starts, and the tab says why', async () => {
    const id = account()
    save(id, true)
    spawn(signIn(id))
    expect(h.spawned).toBe(0)
    save(id, false)
    // Either way the held start ends: it says it did not start, or it types its line.
    await until(() => sent(`pty:exit:${SID}`).length > 0 || h.writes.length > 0, 'the held sign-in tab to end its wait')
    expect(h.spawned).toBe(0)
    expect(h.asked).toBe(0)
    expect(h.writes).toEqual([])
    expect(terminal()).toContain(signInTabInactiveRefusal(id)!)
  })

  // Mutation to prove this can fail: ask the check of every shell-only
  // spawn (`if (shellOnly)`); a terminal tab of the account is then refused.
  it('a plain terminal tab of the inactive account opens as before: it starts no provider', async () => {
    const id = account()
    save(id, false)
    spawn({ shellOnly: true, provider: 'claude', profileId: id })
    await until(() => h.writes.length > 0, 'the terminal tab to start')
    expect(h.spawned).toBe(1)
    expect(h.asked).toBe(0)
    expect(h.homes).toEqual([path.join(h.root, 'profiles', id)])
  })

  it('the sentence follows the Claude tab\'s rule for which account is inactive, and differs from its sentence', () => {
    const list = (over: Partial<AccountProfile>) => (): AccountProfile[] => [{ id: 'p2', name: 'Side work', accountEmail: 'side@example.test', createdAt: 0, ...over }]
    expect(signInTabInactiveRefusal('p2', list({ active: false }))).toMatch(/^The Claude account "Side work" is inactive, so this sign-in tab did not start Claude Code\./)
    expect(signInTabInactiveRefusal('p2', list({ active: true }))).toBeNull()
    expect(signInTabInactiveRefusal('p2', list({}))).toBeNull()
    // The primary account is always active, whatever the file says.
    expect(signInTabInactiveRefusal('p2', list({ isPrimary: true, active: false }))).toBeNull()
    // An account not in the list is the missing-account refusal's.
    expect(signInTabInactiveRefusal('p9', list({ active: false }))).toBeNull()
    const sentence = signInTabInactiveRefusal('p2', list({ active: false }))!
    expect(sentence).not.toBe(inactiveAccountRefusal('p2', list({ active: false })))
    expect(sentence).not.toMatch(/Choose another account/)
    expect(sentence).toContain('Make the account active first')
    expect(sentence).toContain('on the Accounts page')
  })

  // A new account has no name until one is set (account-profiles
  // makeProfileHome), so this is the usual case, not a rare one.
  // Mutation to prove this can fail: drop the email step from
  // inactiveAccountWords (an account with no name is "this account" again),
  // or open the sentence with "The Claude account" whatever the account is
  // called; the sentences below are then not what is said.
  it('an account with no name is called by its email, as its row in Settings, Accounts is, and one with neither still reads as plain English', () => {
    const list = (over: Partial<AccountProfile>) => (): AccountProfile[] => [{ id: 'p2', name: '', accountEmail: 'side@example.test', createdAt: 0, active: false, ...over }]
    const byEmail = 'The Claude account "side@example.test" is inactive, so this sign-in tab did not start Claude Code. Make the account active first: use Make active on "side@example.test" on the Accounts page, then sign it in again.'
    expect(signInTabInactiveRefusal('p2', list({}))).toBe(byEmail)
    expect(signInTabInactiveRefusal('p2', list({ name: '  ' }))).toBe(byEmail)
    // Not signed in yet: no name and no email.
    const neither = 'This Claude account is inactive, so this sign-in tab did not start Claude Code. Make the account active first: use Make active on this account on the Accounts page, then sign it in again.'
    expect(signInTabInactiveRefusal('p2', list({ accountEmail: '' }))).toBe(neither)
    expect(signInTabInactiveRefusal('p2', list({ name: ' ', accountEmail: ' ' }))).toBe(neither)
    // A name, when there is one, comes before the email.
    expect(signInTabInactiveRefusal('p2', list({ name: 'Side work' }))).toMatch(/^The Claude account "Side work" is inactive/)
  })

  it('the Feature Guide, and so Ask Conductor, quotes the sentence word for word, with the account name as NAME', () => {
    const accounts = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'accounts')!.body
    expect(accounts).toContain(signInTabInactiveRefusal('p2', () => [{ id: 'p2', name: 'NAME', accountEmail: '', createdAt: 0, active: false }])!)
  })
})

describe('a held sign-in tab is a Claude launch when its wait ends', () => {
  // Mutation to prove this can fail: hold a sign-in tab with no provider
  // (deferSpawnUntil's agent null, as a terminal tab); the rule is then not
  // asked and Claude Code starts while it is switched off.
  it('Claude Code switched off while the project was checked: nothing starts, and the tab says why', async () => {
    spawn(signIn(account()))
    h.refusal = OFF
    await until(() => sent(`pty:exit:${SID}`).length > 0, 'the held sign-in tab to say it did not start')
    expect(h.ruleAsked).toEqual(['claude'])
    expect(h.spawned).toBe(0)
    expect(h.asked).toBe(0)
    expect(terminal()).toContain(OFF.message)
  })

  it('a terminal tab of an account is not asked: it starts no provider', async () => {
    spawn({ shellOnly: true, provider: 'claude', profileId: account() })
    h.refusal = OFF
    await until(() => h.writes.length > 0, 'the held terminal tab to start')
    expect(h.ruleAsked).toEqual([])
    expect(h.spawned).toBe(1)
  })
})

// The one rule pty:spawn and pty-manager both ask (local-sign-in-tab.ts), so
// the provider-off check and the secrets left out in pty:spawn always match
// what pty-manager starts.
describe('localSignInProvider', () => {
  const tab = { shellOnly: true, localAccountSignIn: true as const, provider: 'claude' }

  it('the add-account and re-auth tabs, with or without the provider named, start Claude Code', () => {
    expect(localSignInProvider(tab)).toBe('claude')
    expect(localSignInProvider({ ...tab, provider: undefined })).toBe('claude')
  })

  // Mutation to prove this can fail: drop any one clause of the rule.
  it('never an unmarked tab, a Claude tab, an SSH tab, an elevated tab or another provider\'s', () => {
    expect(localSignInProvider({ ...tab, localAccountSignIn: undefined })).toBeNull()
    expect(localSignInProvider({ ...tab, shellOnly: false })).toBeNull()
    expect(localSignInProvider({ ...tab, ssh: { host: 'h' } })).toBeNull()
    expect(localSignInProvider({ ...tab, elevated: true })).toBeNull()
    expect(localSignInProvider({ ...tab, terminalOptions: { elevated: true } })).toBeNull()
    expect(localSignInProvider({ ...tab, provider: 'codex' })).toBeNull()
    expect(localSignInProvider({ ...tab, provider: 'not-a-provider' })).toBeNull()
    expect(localSignInProvider(undefined)).toBeNull()
    expect(localSignInProvider(null)).toBeNull()
  })

  // Whose tab it can be is the provider registry's answer, not a name in the
  // rule: the provider's package says its accounts sign in in such a tab
  // (SessionProvider.localSignInTab). Mutation to prove this can fail: write
  // the rule as a test of the tab's provider against Claude Code's id again;
  // a Claude Code package that does not say so then still gets a sign-in tab.
  it('the provider registry decides: the Claude Code package says so, the other does not, and an empty registry starts nothing', async () => {
    expect(localSignInProvider(tab)).toBe('claude')
    expect(localSignInProvider({ ...tab, provider: undefined })).toBe('claude')
    expect(createClaudePackage().session.localSignInTab).toBe(true)
    const { createCodexPackage } = await import('../../../src/main/providers/codex')
    expect(createCodexPackage().session.localSignInTab).toBeUndefined()
    registerFakeClaudePackage({ localSignInTab: undefined })
    expect(localSignInProvider(tab)).toBeNull()
    expect(localSignInProvider({ ...tab, provider: undefined })).toBeNull()
    _resetProviderRegistryForTest()
    expect(localSignInProvider(tab)).toBeNull()
  })
})

describe('the sign-in line is the Claude tab\'s line with no options', () => {
  const NPM_CLAUDE = 'C:\\Users\\Jo Smith\\AppData\\Roaming\\npm\\claude.cmd'

  it('on Windows: npm\'s claude.cmd by its full path, in the tab\'s folder, after the program lookup', () => {
    const line = buildClaudeSignInLine({ platform: 'win32', cwd: 'C:\\Users\\Jo Smith', claudeBin: NPM_CLAUDE })
    expect(line).toBe(`${PS_SET_LOCATION} -LiteralPath 'C:\\Users\\Jo Smith'; ${LAUNCHER_PROGRAM_LOOKUP}& '${NPM_CLAUDE}'; exit`)
    expect(line).toBe(buildClaudeLaunchCommand({ platform: 'win32', cwd: 'C:\\Users\\Jo Smith', claudeBin: NPM_CLAUDE, extraFlags: '', agentsFlag: '', useResumePicker: false, pickerScript: null }))
  })

  it('on Windows: a claude.exe needs no program lookup, as in a Claude tab', () => {
    const exe = 'C:\\Users\\Jo Smith\\.local\\bin\\claude.exe'
    expect(buildClaudeSignInLine({ platform: 'win32', cwd: 'C:\\w', claudeBin: exe })).toBe(`${PS_SET_LOCATION} -LiteralPath 'C:\\w'; & '${exe}'; exit`)
  })

  it('keeps the Claude tab\'s refusals: a path a launch line cannot start a program from is refused', () => {
    expect(() => buildClaudeSignInLine({ platform: 'win32', cwd: 'C:\\w', claudeBin: 'C:\\tools[1]\\claude.exe' })).toThrow(CLAUDE_BIN_BRACKETS_REFUSAL)
  })

  it('on macOS and Linux: Claude Code as the session\'s sh-family shell finds it', () => {
    expect(buildClaudeSignInLine({ platform: 'posix', cwd: '/home/jo', claudeBin: 'claude' })).toBe("cd '/home/jo' && 'claude'; exit")
  })
})

describe.runIf(WIN)('on Windows, the Claude Code found beside npm\'s claude.ps1 is claude.cmd', () => {
  it('the lookup a Claude tab uses names claude.cmd by its full path, never claude.ps1 or the bare name', () => {
    expect(resolveClaudeBinary(undefined, { PATH: h.bin }).cmd).toBe(path.join(h.bin, 'claude.cmd'))
  })
})
