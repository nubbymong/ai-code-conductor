/**
 * An assistant's first sign-in on this computer, on the accounts service (2.1.3-beta.45): one door for every
 * assistant. A package with a way of its own signs in on this computer, in a terminal the app owns; without one the
 * app makes an account of its own and signs it in as Settings does. Either way the answer names the account that signed
 * in, read after the sign-in, or says that it was not read.
 *
 * The real service on the real packages against a fake CLI and in-memory everything (tests/wp1/accounts-harness.ts).
 * The package with a way of its own is a stand-in: a real package's declarations, its way replaced by the test's.
 */
import { describe, it, expect, vi } from 'vitest'
import { MemoryPort, addCodexAccount, harness, nextHex, type CliRun, type Harness } from '../../wp1/accounts-harness'
import { AccountsService } from '../../../src/main/providers/core'
import type { AccountsServiceDeps, FirstSignInCommand, FirstSignInResult, FirstSignInRun, ProviderPackage } from '../../../src/main/providers/core'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'
import type { ProviderId, ProviderPreference } from '../../../src/shared/providers'

const COMMAND: FirstSignInCommand = { file: 'C:\\Tools\\tool.exe', args: ['auth', 'login'], env: { SystemRoot: 'C:\\Windows' } }

/** A service over the harness's store whose one package signs in its own way. */
function standIn(h: Harness, way: (run: FirstSignInRun) => Promise<FirstSignInResult>, over: Partial<AccountsServiceDeps> = {}) {
  const pkg: ProviderPackage = { ...h.claude, setup: { ...h.claude.setup!, firstSignIn: way } }
  const reconciled: ProviderId[] = []
  const pref = { value: 'on' as ProviderPreference }
  const service = new AccountsService({
    store: () => h.store, leases: h.leases, secrets: h.secrets,
    packages: () => [pkg],
    preference: () => pref.value,
    platform: 'win32',
    randomHex: nextHex,
    reconcileLegacy: async (id) => { reconciled.push(id) },
    log: (m) => h.logs.push(m),
    ...over,
  })
  return { service, reconciled, pref, id: pkg.id }
}

const signedIn = (account?: string): FirstSignInResult => ({ outcome: 'signed-in', ...(account !== undefined ? { account } : {}) })

describe('a package with a way of its own', () => {
  it('answers signed in with the account the package read after it, and the app reads its accounts again', async () => {
    const h = await harness()
    const s = standIn(h, async () => signedIn('person@example.test'))

    expect(await s.service.firstSignIn({ providerId: s.id }, 1)).toEqual({ ok: true, signIn: { outcome: 'signed-in', who: { checked: true, name: 'person@example.test' } } })

    expect(s.reconciled).toEqual([s.id])
    expect(h.runs, 'no sign-in of an account of the app was run').toEqual([])
    expect(h.doc().journals).toEqual([])
  })

  it('says it was not checked where the package read no account', async () => {
    const h = await harness()
    const s = standIn(h, async () => signedIn())

    expect(await s.service.firstSignIn({ providerId: s.id }, 1)).toEqual({ ok: true, signIn: { outcome: 'signed-in', who: { checked: false } } })
  })

  it.each(['given-up', 'failed'] as const)('passes %s on, and reads no accounts again', async (outcome) => {
    const h = await harness()
    const s = standIn(h, async () => ({ outcome }))

    expect(await s.service.firstSignIn({ providerId: s.id }, 1)).toEqual({ ok: true, signIn: { outcome } })

    expect(s.reconciled).toEqual([])
  })

  it('answers failed for a way that throws', async () => {
    const h = await harness()
    const s = standIn(h, async () => { throw new Error('no answer') })

    expect(await s.service.firstSignIn({ providerId: s.id }, 1)).toEqual({ ok: true, signIn: { outcome: 'failed' } })
  })

  it('hands the package a terminal of the app, whose lines go to the asking window and to no log', async () => {
    const h = await harness()
    const opened: unknown[] = []
    const s = standIn(h, async (run) => ((await run.terminal(COMMAND)) === 'ended' ? signedIn() : { outcome: 'failed' }), {
      signInTerminal: async (providerId, command, opts) => { opened.push([providerId, command]); opts.onLine('Open https://example.test/a/code'); return 'ended' },
    })
    const lines: string[] = []

    expect(await s.service.firstSignIn({ providerId: s.id }, 1, (t) => lines.push(t))).toMatchObject({ ok: true, signIn: { outcome: 'signed-in' } })

    expect(opened).toEqual([[s.id, COMMAND]])
    expect(lines).toEqual(['Open https://example.test/a/code'])
    expect(h.logs.join('\n')).not.toContain('example.test')
  })

  it('answers not-started to the package where the app has no terminal for it', async () => {
    const h = await harness()
    const heard: string[] = []
    const s = standIn(h, async (run) => { heard.push(await run.terminal(COMMAND)); return { outcome: 'failed' } })

    await s.service.firstSignIn({ providerId: s.id }, 1)

    expect(heard).toEqual(['not-started'])
  })

  /** A way whose terminal waits until the sign-in is given up. */
  const waiting = () => {
    const signals: AbortSignal[] = []
    const terminal: NonNullable<AccountsServiceDeps['signInTerminal']> = (_p, _c, opts) => new Promise((resolve) => {
      signals.push(opts.signal)
      opts.signal.addEventListener('abort', () => resolve('stopped'))
    })
    const way = async (run: FirstSignInRun): Promise<FirstSignInResult> => ((await run.terminal(COMMAND)) === 'stopped' ? { outcome: 'given-up' } : signedIn())
    return { signals, terminal, way }
  }

  it('is given up by the window that asked, and by no other', async () => {
    const h = await harness()
    const w = waiting()
    const s = standIn(h, w.way, { signInTerminal: w.terminal })
    const running = s.service.firstSignIn({ providerId: s.id }, 1)
    await vi.waitFor(() => expect(w.signals).toHaveLength(1))

    expect(s.service.cancelFirstSignIn({ providerId: s.id }, 2)).toMatchObject({ ok: false, code: 'not-found' })
    expect(w.signals[0].aborted).toBe(false)
    expect(s.service.cancelFirstSignIn({ providerId: s.id }, 1)).toEqual({ ok: true })

    expect(await running).toEqual({ ok: true, signIn: { outcome: 'given-up' } })
    expect(s.service.cancelFirstSignIn({ providerId: s.id }, 1)).toMatchObject({ ok: false, code: 'not-found' })
  })

  it('counts as the assistant in use while it runs: a second one is busy, and the assistant cannot be switched off', async () => {
    const h = await harness()
    const w = waiting()
    const s = standIn(h, w.way, { signInTerminal: w.terminal })
    const running = s.service.firstSignIn({ providerId: s.id }, 1)
    await vi.waitFor(() => expect(w.signals).toHaveLength(1))

    expect(await s.service.firstSignIn({ providerId: s.id }, 1)).toMatchObject({ ok: false, code: 'busy' })
    expect(await s.service.setProviderEnabled(s.id, false)).toMatchObject({ ok: false, code: 'consumers' })

    s.service.releaseRenderer(1)
    expect(await running).toEqual({ ok: true, signIn: { outcome: 'given-up' } })
  })

  it('is ended with the window that asked, and by a quit', async () => {
    const h = await harness()
    const w = waiting()
    const s = standIn(h, w.way, { signInTerminal: w.terminal })
    const running = s.service.firstSignIn({ providerId: s.id }, 3)
    await vi.waitFor(() => expect(w.signals).toHaveLength(1))
    s.service.releaseRenderer(4)
    expect(w.signals[0].aborted).toBe(false)

    s.service.stopSignIns()

    expect(await running).toEqual({ ok: true, signIn: { outcome: 'given-up' } })
  })

  it('is refused where the assistant may not start anything, and nothing of it runs', async () => {
    const h = await harness()
    const way = vi.fn(async () => signedIn())
    const s = standIn(h, way)
    s.pref.value = 'off'

    expect(await s.service.firstSignIn({ providerId: s.id }, 1)).toMatchObject({ ok: false, code: 'provider-disabled' })
    expect(way).not.toHaveBeenCalled()
  })
})

const viewOf = (h: Harness) => h.service.snapshot().accounts.filter((a) => a.providerId === 'codex')

describe('a package with no way of its own', () => {
  const identity = async () => ({ subject: 'sub-1', authority: 'auth-1', email: 'person@example.test' })

  it('makes an account of the app, signs it in as Settings does, and names the account read after it', async () => {
    const h = await harness({ signInIdentity: identity })

    const out = await h.service.firstSignIn({ providerId: 'codex' }, 1)

    expect(out).toEqual({ ok: true, signIn: { outcome: 'signed-in', who: { checked: true, name: 'person@example.test' } } })
    expect(viewOf(h)).toHaveLength(1)
    expect(viewOf(h)[0]).toMatchObject({ lifecycle: 'active' })
    expect(h.doc().journals).toEqual([])
    const [own] = h.doc().identities.filter((i) => i.id === h.doc().accounts.find((a) => a.providerId === 'codex')!.identityId)
    expect(IDENTITY_COLOR_KEYS).toContain(own.colourKey)
    expect(h.args()).toContain('login')
  })

  it('says it was not checked where the program names no account', async () => {
    const h = await harness()

    expect(await h.service.firstSignIn({ providerId: 'codex' }, 1)).toEqual({ ok: true, signIn: { outcome: 'signed-in', who: { checked: false } } })
  })

  it('takes a colour no identity has yet', async () => {
    const h = await harness({ claude: [{ legacyId: 'one', friendlyName: 'One', colourKey: IDENTITY_COLOR_KEYS[0], lifecycle: 'active', isDefault: true, realm: { kind: 'claude-config-home', ownership: 'conductor-managed', pathRef: 'claude-profile:one' }, authMethod: 'browser', identityAssurance: 'user-asserted' }] })

    await h.service.firstSignIn({ providerId: 'codex' }, 1)

    const made = h.doc().identities.find((i) => i.id === h.doc().accounts.find((a) => a.providerId === 'codex')!.identityId)!
    expect(made.colourKey).toBe(IDENTITY_COLOR_KEYS[1])
  })

  it('leaves no half account after a sign-in that did not sign in', async () => {
    const h = await harness({ script: { 'login': () => ({ exitCode: 1, stderr: 'Error logging in\n' }) } })

    expect(await h.service.firstSignIn({ providerId: 'codex' }, 1)).toEqual({ ok: true, signIn: { outcome: 'failed' } })

    expect(viewOf(h)).toEqual([])
    expect(h.doc().journals).toEqual([])
  })

  it('is given up while the program waits for the browser, and leaves no half account', async () => {
    const h = await harness({
      script: { 'login': (r) => new Promise((resolve) => { r.opts.signal?.addEventListener('abort', () => resolve({ spawnError: 'cancelled' })) }) },
    })
    const running = h.service.firstSignIn({ providerId: 'codex' }, 1)
    await vi.waitFor(() => expect(h.args()).toContain('login'))

    expect(h.service.cancelFirstSignIn({ providerId: 'codex' }, 1)).toEqual({ ok: true })

    expect(await running).toEqual({ ok: true, signIn: { outcome: 'given-up' } })
    expect(viewOf(h)).toEqual([])
    expect(h.doc().journals).toEqual([])
  })

  it('is ended at its program by the call a quit and a hard end make', async () => {
    let program: AbortSignal | undefined
    const h = await harness({
      script: { 'login': (r) => new Promise((resolve) => { program = r.opts.signal; r.opts.signal?.addEventListener('abort', () => resolve({ spawnError: 'cancelled' })) }) },
    })
    const running = h.service.firstSignIn({ providerId: 'codex' }, 1)
    await vi.waitFor(() => expect(program).toBeDefined())

    h.service.stopSignIns()

    // At once, not when the sign-in's own wait ends: a hard end does not wait.
    expect(program!.aborted).toBe(true)
    expect(await running).toEqual({ ok: true, signIn: { outcome: 'given-up' } })
  })

  it('is given up before its sign-in has started, and starts none', async () => {
    const h = await harness()
    const running = h.service.firstSignIn({ providerId: 'codex' }, 1)
    h.service.releaseRenderer(1)

    expect(await running).toEqual({ ok: true, signIn: { outcome: 'given-up' } })
    expect(h.args()).not.toContain('login')
    expect(viewOf(h)).toEqual([])
    expect(h.doc().journals).toEqual([])
  })

  it('is refused where the app already holds an account of this assistant', async () => {
    const h = await harness()
    await h.service.firstSignIn({ providerId: 'codex' }, 1)

    expect(await h.service.firstSignIn({ providerId: 'codex' }, 1)).toMatchObject({ ok: false, code: 'already-signed-in' })
    expect(viewOf(h)).toHaveLength(1)
  })

  it('is refused where the browser sign-in is not one the package offers', async () => {
    const h = await harness()
    h.setCapabilities({ 'auth.browser': { state: 'unsupported' } } as never)

    expect(await h.service.firstSignIn({ providerId: 'codex' }, 1)).toMatchObject({ ok: false, code: 'capability-disabled' })
    expect(h.args()).toEqual([])
  })
})

describe('the call a quit and an update install make', () => {
  it('ends a new account\'s sign-in and a sign in again at their programs, at once, and leaves what each had begun', async () => {
    const programs: AbortSignal[] = []
    const waits = (r: CliRun) => new Promise<{ spawnError: 'cancelled' }>((resolve) => {
      programs.push(r.opts.signal!)
      r.opts.signal?.addEventListener('abort', () => resolve({ spawnError: 'cancelled' }))
    })
    // Device sign-in, which runs beside another one, is experimental: enabled here.
    const h = await harness({ script: { 'login --device-auth': waits }, experimental: ['codex:auth.device'] })
    const existing = await addCodexAccount(h)
    const again = h.service.signInAgain({ accountId: existing, method: 'device', sameAccount: true }, 1)
    const begun = await h.service.beginSetup({ providerId: 'codex', method: 'device' })
    if (!begun.ok) throw new Error(begun.code)
    const added = h.service.signIn({ accountId: begun.accountId, method: 'device' }, 1)
    await vi.waitFor(() => expect(programs).toHaveLength(2))

    h.service.stopSignIns()
    // The process ends here: what the next start reads is what is written now.
    const atExit = h.port.file

    expect(programs.map((p) => p.aborted)).toEqual([true, true])
    await Promise.all([added, again])

    const port = new MemoryPort()
    port.file = atExit
    const next = await harness({ port, folders: h.folders, experimental: ['codex:auth.device'] })
    const setups = next.service.snapshot().pendingSetups
    expect(setups.find((s) => s.accountId === begun.accountId)).toMatchObject({ state: 'pending', signingIn: false })
    expect(setups.filter((s) => s.replacesAccountId === existing)).toHaveLength(1)
  })
})
