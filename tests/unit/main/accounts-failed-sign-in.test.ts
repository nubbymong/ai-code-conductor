/**
 * An account whose sign-in failed says so in the accounts snapshot (FLT43), so
 * the Accounts page can offer Sign out for it: a failed sign-in reads as signed
 * out, and the tool's own sign-out is what clears a sign-in file it could not
 * write over. Failed means the tool's sign-in ran and did not sign the account
 * in: not a try refused before it started, and not one the user cancelled.
 *
 * The real accounts service on the real Codex package against a fake CLI and
 * in-memory everything (tests/wp1/accounts-harness.ts: no file is written, no
 * process is started).
 */
import { describe, it, expect, vi } from 'vitest'
import { harness, addCodexAccount, KEY, type Harness } from '../../wp1/accounts-harness'
import type { CodexRunResult } from '../../../src/main/providers/codex'

/** A browser sign-in that ends with the CLI's failure; a key sign-in succeeds. */
const failingBrowser = () => harness({ script: { 'login': () => ({ exitCode: 1, stderr: 'Error logging in: credentials could not be saved locally\n' }) } })

const viewOf = (h: Harness, id: string) => h.service.snapshot().accounts.find((a) => a.id === id)!

/** A signed-out account: added with a key, then signed out. */
async function signedOut(h: Harness, name: string): Promise<string> {
  const id = await addCodexAccount(h, name, 'apiKey')
  expect(await h.service.logout({ accountId: id })).toEqual({ ok: true, state: 'signed-out' })
  return id
}

async function signInWithKey(h: Harness, id: string) {
  const issued = h.service.issueSecretHandle({ accountId: id }, 1)
  if (!issued.ok) throw new Error(issued.code)
  h.service.depositSecret(issued.handle, 1, KEY)
  return h.service.signInAgain({ sameAccount: true, accountId: id, method: 'apiKey', secretHandle: issued.handle }, 1)
}

describe('an account whose sign-in failed', () => {
  it('says so while it reads signed out; one that never tried does not', async () => {
    const h = await failingBrowser()
    const failed = await signedOut(h, 'Failed')
    const never = await signedOut(h, 'Never')

    expect((await h.service.signInAgain({ sameAccount: true, accountId: failed, method: 'browser' }, 1)).ok).toBe(false)

    expect(viewOf(h, failed)).toMatchObject({ lastKnownAuthState: 'signed-out', signInFailed: true })
    expect(viewOf(h, never).signInFailed).toBeUndefined()
  })

  it.each<[string, Partial<CodexRunResult>]>([
    ['runs out of time', { timedOut: true }],
    ['ends cleanly and signs nothing in', { exitCode: 0 }],
  ])('says so after a sign-in that %s', async (_what, ends) => {
    const h = await harness({ script: { 'login': () => ends } })
    const id = await signedOut(h, 'Failed')
    expect((await h.service.signInAgain({ sameAccount: true, accountId: id, method: 'browser' }, 1)).ok).toBe(false)
    expect(viewOf(h, id).signInFailed).toBe(true)
  })

  it('does not say so after a try refused because another browser sign-in is running', async () => {
    let finish: () => void = () => {}
    const h = await harness({ script: { 'login': () => new Promise((resolve) => { finish = () => resolve({ exitCode: 1 }) }) } })
    const first = await signedOut(h, 'First')
    const second = await signedOut(h, 'Second')
    const running = h.service.signInAgain({ sameAccount: true, accountId: first, method: 'browser' }, 1)
    await vi.waitFor(() => expect(h.runs.some((r) => r.args === 'login')).toBe(true))

    expect(await h.service.signInAgain({ sameAccount: true, accountId: second, method: 'browser' }, 1)).toMatchObject({ ok: false, code: 'browser-busy' })

    expect(viewOf(h, second).signInFailed).toBeUndefined()
    finish()
    await running
  })

  it('does not say so after a key that is refused before the tool starts', async () => {
    const h = await failingBrowser()
    const id = await signedOut(h, 'Bad key')
    const issued = h.service.issueSecretHandle({ accountId: id }, 1)
    if (!issued.ok) throw new Error(issued.code)
    h.service.depositSecret(issued.handle, 1, 'two words')
    const ran = h.runs.length

    expect(await h.service.signInAgain({ sameAccount: true, accountId: id, method: 'apiKey', secretHandle: issued.handle }, 1)).toMatchObject({ ok: false, code: 'secret-invalid' })

    expect(h.runs.length).toBe(ran)
    expect(viewOf(h, id).signInFailed).toBeUndefined()
  })

  it('does not say so after a sign-in whose tool could not be started', async () => {
    const h = await harness({ script: { 'login': () => ({ spawnError: 'spawn ENOENT' }) } })
    const id = await signedOut(h, 'No tool')

    expect(await h.service.signInAgain({ sameAccount: true, accountId: id, method: 'browser' }, 1)).toMatchObject({ ok: false, code: 'not-started' })

    expect(viewOf(h, id).signInFailed).toBeUndefined()
  })

  it('does not say so after a sign-in the user cancelled', async () => {
    const h = await harness({
      script: { 'login': (r) => new Promise((resolve) => { r.opts.signal?.addEventListener('abort', () => resolve({ spawnError: 'cancelled' })) }) },
    })
    const id = await signedOut(h, 'Cancelled')
    const running = h.service.signInAgain({ sameAccount: true, accountId: id, method: 'browser' }, 1)
    await vi.waitFor(() => expect(h.runs.some((r) => r.args === 'login')).toBe(true))

    expect(h.service.cancelSignIn({ accountId: id }, 1)).toEqual({ ok: true })

    expect(await running).toMatchObject({ ok: false, code: 'cancelled' })
    expect(viewOf(h, id).signInFailed).toBeUndefined()
  })

  it('does not say so when Cancel is pressed as the tool ends with its own failure', async () => {
    let cancel: () => void = () => {}
    const h = await harness({ script: { 'login': () => { cancel(); return { exitCode: 1 } } } })
    const id = await signedOut(h, 'Both')
    cancel = () => { h.service.cancelSignIn({ accountId: id }, 1) }

    expect((await h.service.signInAgain({ sameAccount: true, accountId: id, method: 'browser' }, 1)).ok).toBe(false)

    expect(viewOf(h, id).signInFailed).toBeUndefined()
  })

  it('says so no longer once it is signed out', async () => {
    const h = await failingBrowser()
    const id = await signedOut(h, 'Failed')
    await h.service.signInAgain({ sameAccount: true, accountId: id, method: 'browser' }, 1)
    expect(viewOf(h, id).signInFailed).toBe(true)

    expect(await h.service.logout({ accountId: id })).toEqual({ ok: true, state: 'signed-out' })

    expect(viewOf(h, id).signInFailed).toBeUndefined()
  })

  it('says so no longer once a sign-in succeeds', async () => {
    const h = await failingBrowser()
    const id = await signedOut(h, 'Failed')
    await h.service.signInAgain({ sameAccount: true, accountId: id, method: 'browser' }, 1)
    expect(viewOf(h, id).signInFailed).toBe(true)

    expect(await signInWithKey(h, id)).toEqual({ ok: true, state: 'signed-in' })

    expect(viewOf(h, id).signInFailed).toBeUndefined()
  })
})
