/**
 * The user's own Codex settings reach an account the app added when a program starts in it (ADR-068, #846): the REAL
 * accounts service with the shipped Codex package and a stand-in CLI (tests/wp1/accounts-harness.ts). The harness's
 * folders are made up and held in memory; each stands for a folder of its own under a temporary one, where the settings
 * are really read and written. Nothing of this computer's is read.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { harness, addCodexAccount, EXT_HOME, type Harness, type HarnessOpts } from '../../wp1/accounts-harness'
import { bringAccountSettings } from '../../../src/main/account-settings'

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
      bringAccountSettings(o.part, onDisk(o.userHome), onDisk(o.home), o.leftOut)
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
    expect(calls[0]).toMatchObject({ userHome: EXT_HOME, home: r.env.CODEX_HOME, providerAccountId: id, displayName: 'Codex', leftOut: [] })
    expect(calls[0].part).toBe(h.codex.settings)
  })

  it('and before an agent of its own starts', async () => {
    const { h } = await app('[sandbox_workspace_write]\nnetwork_access = true\n')
    const id = await addCodexAccount(h)
    const r = await launch(h, id, 'background')
    expect(accountFile(r.env.CODEX_HOME)).toContain('network_access = true')
  })

  it('never for a review, nor for a session that runs on another machine', async () => {
    const { h, calls } = await app('project_doc_max_bytes = 65536\n')
    const id = await addCodexAccount(h)
    const review = await launch(h, id, 'review')
    // A Codex session on another machine prepares nothing on this computer.
    await expect(launch(h, id, 'session', { remote: true })).rejects.toThrow('unsupported')
    expect(calls).toEqual([])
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

  it('a failure to bring them is one line of fixed words and the launch goes on', async () => {
    const { h } = await app('a = 1\n', true)
    const id = await addCodexAccount(h)
    const r = await launch(h, id, 'session')
    expect(r.env.CODEX_HOME).toBeTruthy()
    expect(h.logs.filter((l) => l.includes('own settings'))).toHaveLength(1)
    expect(h.logs.join('\n')).not.toContain('SECRETVALUE')
  })
})
