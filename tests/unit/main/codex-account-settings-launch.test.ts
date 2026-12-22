/**
 * The user's own Codex settings reach an account the app added when a program starts in it (ADR-068, #846): the REAL
 * accounts service with the shipped Codex package and a stand-in CLI (tests/wp1/accounts-harness.ts). The harness's
 * folders are made up and held in memory; each stands for a folder of its own under a temporary one, where the settings
 * are really read and written. Nothing of this computer's is read.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { harness, addCodexAccount, EXT_HOME, type Harness, type HarnessOpts } from '../../wp1/accounts-harness'
import { bringSettingsAtStart } from '../../../src/main/account-settings'
import { listManagedLaunchReports } from '../../../src/main/managed-launch-diagnostics'

let tmp = ''
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'codex-settings-launch-')) })
afterEach(() => { rmSync(tmp, { recursive: true, force: true }) })

const onDisk = (folder: string): string => join(tmp, folder.replace(/[^A-Za-z0-9-]+/g, '_'))
type Brought = Parameters<NonNullable<HarnessOpts['bringSettings']>>[0]

/** A harness whose service brings settings as the app's does, over the temporary folders. */
async function app(userText: string, fail = false): Promise<{ h: Harness; calls: Brought[] }> {
  const calls: Brought[] = []
  mkdirSync(onDisk(EXT_HOME), { recursive: true })
  writeFileSync(join(onDisk(EXT_HOME), 'config.toml'), userText)
  const h = await harness({
    bringSettings: (o) => {
      calls.push(o)
      if (fail) throw new Error('could not: SECRETVALUE')
      mkdirSync(onDisk(o.home), { recursive: true })
      bringSettingsAtStart({ ...o, userHome: onDisk(o.userHome), home: onDisk(o.home) })
    },
  })
  return { h, calls }
}

let owners = 0
async function launch(h: Harness, accountId: string, kind: 'session' | 'background' | 'review', over: Record<string, unknown> = {}) {
  const ownerId = `run-${++owners}`
  const r = await h.service.prepareLaunch({ kind, providerId: 'codex', providerAccountId: accountId, ownerId, sessionId: ownerId, ...over })
  if (!r.ok) throw new Error(`launch: ${r.code}`)
  return r
}
const accountFile = (home: string): string | null => {
  const file = join(onDisk(home), 'config.toml')
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

describe('a launch on an account the app added', () => {
  it('a value set once in the user\'s own file is in the account\'s file before a session starts', async () => {
    const { h, calls } = await app('project_doc_max_bytes = 65536\n')
    const id = await addCodexAccount(h)
    const r = await launch(h, id, 'session')
    expect(accountFile(r.env.CODEX_HOME)).toContain('project_doc_max_bytes = 65536')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ userHome: EXT_HOME, home: r.env.CODEX_HOME, providerAccountId: id, displayName: 'Codex', leftOut: [], settings: true })
    expect(calls[0].part).toBe(h.codex.settings)
  })

  it('and before an agent of its own starts', async () => {
    const { h } = await app('[sandbox_workspace_write]\nnetwork_access = true\n')
    const id = await addCodexAccount(h)
    const r = await launch(h, id, 'background')
    expect(accountFile(r.env.CODEX_HOME)).toContain('network_access = true')
  })

  it('never the settings for a review, and nothing for a session that runs on another machine', async () => {
    const { h, calls } = await app('project_doc_max_bytes = 65536\n')
    const id = await addCodexAccount(h)
    const review = await launch(h, id, 'review')
    // A Codex session on another machine prepares nothing on this computer.
    await expect(launch(h, id, 'session', { remote: true })).rejects.toThrow('unsupported')
    expect(calls.map((c) => c.settings)).toEqual([false])
    expect(accountFile(review.env.CODEX_HOME)).toBeNull()
  })

  it('never for the account that is the user\'s own sign-in', async () => {
    const { h, calls } = await app('project_doc_max_bytes = 65536\n')
    h.signedIn.set(EXT_HOME.toLowerCase(), 'chatgpt')
    const adopted = await h.service.adoptExternalDefault({ providerId: 'codex' })
    if (!adopted.ok) throw new Error(adopted.code)
    const r = await launch(h, adopted.accountId, 'session', { acknowledgeRealmOnly: true })
    expect(r.env.CODEX_HOME).toBe(EXT_HOME)
    expect(calls).toEqual([])
    expect(readFileSync(join(onDisk(EXT_HOME), 'config.toml'), 'utf8')).toBe('project_doc_max_bytes = 65536\n')
  })

  it('the user\'s own instructions are in the account\'s folder before every run: a session, an agent and a review (#866)', async () => {
    const { h } = await app('a = 1\n')
    const own = join(onDisk(EXT_HOME), 'AGENTS.md')
    writeFileSync(own, 'USERLINE-instructions\n')
    const before = readdirSync(onDisk(EXT_HOME)).sort()
    for (const kind of ['session', 'background', 'review'] as const) {
      const id = await addCodexAccount(h)
      const r = await launch(h, id, kind)
      expect(readFileSync(join(onDisk(r.env.CODEX_HOME), 'AGENTS.md'), 'utf8'), kind).toBe('USERLINE-instructions\n')
      // A review ignores the settings file, so it brings none.
      expect(accountFile(r.env.CODEX_HOME) === null, kind).toBe(kind === 'review')
    }
    // Never into the user's own sign-in: its folder holds what it held, with no record of a copy.
    expect(readdirSync(onDisk(EXT_HOME)).sort()).toEqual(before)
    expect(readFileSync(own, 'utf8')).toBe('USERLINE-instructions\n')
    expect(h.logs.join('\n')).not.toContain('USERLINE')
  })

  it('a review on an account that has had a session follows a change and a removal, and leaves its settings as they are (#866)', async () => {
    const { h } = await app('project_doc_max_bytes = 65536\n')
    const own = join(onDisk(EXT_HOME), 'AGENTS.md')
    writeFileSync(own, 'one\n')
    const id = await addCodexAccount(h)
    const home = (await launch(h, id, 'session')).env.CODEX_HOME
    const copy = join(onDisk(home), 'AGENTS.md')
    const settings = accountFile(home)
    writeFileSync(join(onDisk(EXT_HOME), 'config.toml'), 'project_doc_max_bytes = 1\n')
    writeFileSync(own, 'two\n')
    await launch(h, id, 'review')
    expect(readFileSync(copy, 'utf8')).toBe('two\n')
    expect(accountFile(home)).toBe(settings)
    unlinkSync(own)
    await launch(h, id, 'review')
    expect(existsSync(copy)).toBe(false)
  })

  it('a failure to bring them is one line of fixed words and the launch goes on', async () => {
    const { h } = await app('a = 1\n', true)
    const id = await addCodexAccount(h)
    const r = await launch(h, id, 'session')
    expect(r.env.CODEX_HOME).toBeTruthy()
    expect(h.logs.filter((l) => l.includes('own settings'))).toHaveLength(1)
    expect(h.logs.join('\n')).not.toContain('SECRETVALUE')
  })
})

describe('the switch of one account: the tools from your own settings', () => {
  const TOKEN = 'tok-standIn-91c7'
  const USER = `approval_policy = "never"\nnotify = ["n"]\n[mcp_servers.web]\nurl = "https://tools.example/mcp"\n[mcp_servers.web.http_headers]\nAuthorization = "${TOKEN}"\n`
  const choiceOf = (h: Harness, id: string) => h.service.snapshot().accounts.find((a) => a.id === id)!.settingsChoices

  it('is on by default, and shown with the words the program gives it', async () => {
    const { h } = await app(USER)
    const id = await addCodexAccount(h)
    expect(choiceOf(h, id)).toEqual([{ ...h.codex.settings!.choices[0], on: true }])
    const r = await launch(h, id, 'session')
    expect(accountFile(r.env.CODEX_HOME)).toContain(TOKEN)
    expect(h.logs.join('\n')).not.toContain(TOKEN)
  })

  it('off: the tools and notify are not brought, what was brought goes at the next start, and on again brings them back', async () => {
    const { h, calls } = await app(USER)
    const id = await addCodexAccount(h)
    const on = await launch(h, id, 'session')
    expect(accountFile(on.env.CODEX_HOME)).toContain('[mcp_servers.web]')
    expect(await h.service.setSettingsChoice({ accountId: id, choice: 'tools', on: false })).toEqual({ ok: true })
    expect(choiceOf(h, id)![0].on).toBe(false)
    await launch(h, id, 'session')
    expect(calls.at(-1)!.leftOut).toEqual(['tools'])
    const off = accountFile(on.env.CODEX_HOME)!
    expect(off).toContain('approval_policy = "never"')
    for (const gone of ['mcp_servers', 'notify', TOKEN]) expect(off).not.toContain(gone)
    expect(await h.service.setSettingsChoice({ accountId: id, choice: 'tools', on: true })).toEqual({ ok: true })
    await launch(h, id, 'session')
    expect(accountFile(on.env.CODEX_HOME)).toContain(TOKEN)
    expect(h.logs.join('\n')).not.toContain(TOKEN)
    expect(h.doc().accounts.find((a) => a.id === id)!.settingsLeftOut).toBeUndefined()
  })

  it('counts for that account alone', async () => {
    const { h } = await app(USER)
    const one = await addCodexAccount(h, 'One')
    const two = await addCodexAccount(h, 'Two')
    await h.service.setSettingsChoice({ accountId: one, choice: 'tools', on: false })
    expect(choiceOf(h, two)![0].on).toBe(true)
    const r = await launch(h, two, 'session')
    expect(accountFile(r.env.CODEX_HOME)).toContain(TOKEN)
  })

  it('is refused for a choice the program does not offer, an account there is not, and the user\'s own sign-in', async () => {
    const { h } = await app(USER)
    const id = await addCodexAccount(h)
    expect(await h.service.setSettingsChoice({ accountId: id, choice: 'other', on: false })).toMatchObject({ ok: false, code: 'unsupported' })
    expect(await h.service.setSettingsChoice({ accountId: 'acct-ffffffffffffffff', choice: 'tools', on: false })).toMatchObject({ ok: false, code: 'not-found' })
    h.signedIn.set(EXT_HOME.toLowerCase(), 'chatgpt')
    const adopted = await h.service.adoptExternalDefault({ providerId: 'codex' })
    if (!adopted.ok) throw new Error(adopted.code)
    expect(choiceOf(h, adopted.accountId)).toBeUndefined()
    expect(await h.service.setSettingsChoice({ accountId: adopted.accountId, choice: 'tools', on: false })).toMatchObject({ ok: false, code: 'unsupported' })
    expect(h.doc().accounts.find((a) => a.id === id)!.settingsLeftOut).toBeUndefined()
  })
})

describe('what a start could not bring is said on the account', () => {
  const findings = (id: string) => listManagedLaunchReports(id).flatMap((r) => r.preflight.findings)
  const userFile = (text: string) => writeFileSync(join(onDisk(EXT_HOME), 'config.toml'), text)

  it('a line of the user\'s own file that does not read: its number, never its text; a later good start takes it away', async () => {
    const { h } = await app('approval_policy = "never"\nbad = SECRETVALUE\n')
    const id = await addCodexAccount(h)
    const r = await launch(h, id, 'session')
    expect(listManagedLaunchReports(id)).toMatchObject([{ profileId: id, kind: 'launch' }])
    expect(findings(id)).toEqual([{
      id: 'settings-copy-refused', severity: 'warning', title: 'Your own settings were not added',
      detail: 'Line 2 of your own Codex settings on this computer could not be read, so nothing from them was added at this start.',
      action: 'Check that line, then restart the session.',
    }])
    expect(JSON.stringify(listManagedLaunchReports(id)) + h.logs.join('\n')).not.toContain('SECRETVALUE')
    expect(accountFile(r.env.CODEX_HOME)).toBeNull()
    userFile('approval_policy = "never"\n')
    await launch(h, id, 'session')
    expect(listManagedLaunchReports(id)).toEqual([])
  })

  it('a review speaks of the instructions only: the settings line of the last start stays (#866)', async () => {
    const { h } = await app('bad = SECRETVALUE\n')
    const own = join(onDisk(EXT_HOME), 'AGENTS.md')
    const id = await addCodexAccount(h)
    await launch(h, id, 'session')
    writeFileSync(own, 'x'.repeat(128 * 1024 + 1))
    await launch(h, id, 'review')
    expect(findings(id).map((f) => f.id)).toEqual(['settings-copy-refused', 'instructions-copy-refused'])
    writeFileSync(own, 'short\n')
    await launch(h, id, 'review')
    expect(findings(id).map((f) => f.id)).toEqual(['settings-copy-refused'])
  })

  it('a file over the bound, and the account\'s own file that does not read', async () => {
    const { h } = await app(`# ${'x'.repeat(128 * 1024)}\n`)
    const id = await addCodexAccount(h)
    const r = await launch(h, id, 'session')
    expect(findings(id)).toMatchObject([{ detail: 'Your own Codex settings on this computer are larger than 128 KB, so nothing from them was added at this start.', action: 'Make the file smaller, then restart the session.' }])
    userFile('approval_policy = "never"\n')
    mkdirSync(onDisk(r.env.CODEX_HOME), { recursive: true })
    writeFileSync(join(onDisk(r.env.CODEX_HOME), 'config.toml'), 'mine = SECRETVALUE\n')
    await launch(h, id, 'session')
    expect(findings(id)).toMatchObject([{ detail: 'Line 1 of this account\'s Codex settings on this computer could not be read, so your own settings were not added.' }])
    expect(accountFile(r.env.CODEX_HOME)).toBe('mine = SECRETVALUE\n')
    expect(JSON.stringify(listManagedLaunchReports(id)) + h.logs.join('\n')).not.toContain('SECRETVALUE')
  })

  it('a tool entry the program cannot load is named and left out, and nothing of it is shown', async () => {
    const { h } = await app('approval_policy = "never"\n[mcp_servers.old.tools.x]\napproval_mode = "approve"\n')
    const id = await addCodexAccount(h)
    const r = await launch(h, id, 'session')
    expect(findings(id)).toEqual([{
      id: 'settings-entry-left-out', severity: 'warning', title: 'A tool in your own settings was left out',
      detail: 'Codex cannot load the tool entry "old" in your own settings on this computer: a tool needs a command or an address, and not both.',
      action: 'Give it one of the two, or take the entry out, then restart the session.',
    }])
    expect(accountFile(r.env.CODEX_HOME)).not.toContain('mcp_servers')
  })
})
