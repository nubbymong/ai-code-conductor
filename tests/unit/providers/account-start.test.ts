// @vitest-environment node
//
// The one door to a start in an account's home (providers/account-start.ts): the package that keeps the home composes
// the start, and anything else starts nothing. Made-up homes; no file or folder is read or written.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createCodexPackage } from '../../../src/main/providers/codex'
import { registerProviderPackage, _resetProviderRegistryForTest } from '../../../src/main/providers/core'
import type { ProviderAccountHomeOperations, ProviderPackage } from '../../../src/main/providers/core'
import { withAccountHome } from '../../../src/main/providers/account-start'
import { MANAGED_LAUNCH_REFUSAL } from '../../../src/main/launch-refusal'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

beforeEach(() => { _resetProviderRegistryForTest() })
afterEach(() => { _resetProviderRegistryForTest() })

const HOME = '/made-up/homes/one'
const CONTEXT = { launchId: 'session-1', cwd: '/made-up/project', probe: false, projectGate: null }
const NOBODY = `${MANAGED_LAUNCH_REFUSAL}: no assistant in this app keeps this account, so it did not start.`
const TWO = `${MANAGED_LAUNCH_REFUSAL}: more than one assistant says it keeps this account, so it did not start.`
const NOT_ASKED = `${MANAGED_LAUNCH_REFUSAL}: this app could not ask which assistant keeps this account, so it did not start`
const NOT_PREPARED = `${MANAGED_LAUNCH_REFUSAL}: the start of this account could not be prepared, so it did not start`
const NO_ENVIRONMENT = `${MANAGED_LAUNCH_REFUSAL}: the start of this account was given no environment of its own, so it did not start.`

type Start = ProviderAccountHomeOperations['startEnv']

/** The two registrable ids, each registered here with a stand-in package that keeps homes. */
type Id = 'claude' | 'codex'

/** A registered package under `id` that keeps homes as `keeps` says and composes with `startEnv`. */
function keeper(id: Id, keeps: (home: string) => unknown, startEnv: Start = (env, home) => ({ ...env, ACCOUNT_FOLDER: home })) {
  const operations = { keeps: vi.fn(keeps) as unknown as ProviderAccountHomeOperations['keeps'], startEnv: vi.fn(startEnv) }
  const { pricing: _pricing, ...base } = createCodexPackage()
  registerProviderPackage({ ...base, id, session: Object.assign(Object.create(base.session) as object, { id }), accountsManagedBy: 'package', accountHome: operations } as unknown as ProviderPackage)
  return operations
}

const thrownBy = (run: () => unknown): Error => {
  try { run() } catch (e) { return e as Error }
  throw new Error('nothing was thrown')
}

describe('a start with no home', () => {
  // Mutation to prove this can fail: ask for a keeper before looking at the home.
  it.each([['null', null], ['empty', '']])('gives the environment back as it came, and asks no package (%s)', (_name, home) => {
    const asked = keeper('claude', () => true)
    const env = { PATH: '/bin' }
    expect(withAccountHome(env, home, CONTEXT)).toBe(env)
    expect(asked.keeps).not.toHaveBeenCalled()
    expect(asked.startEnv).not.toHaveBeenCalled()
  })
})

describe('a start in a home one package keeps', () => {
  // Mutation to prove this can fail: drop an argument on the way to the package, or compose with the first package
  // that has the member rather than the one that keeps the home.
  it('is what that package composes, from the environment, the home and the context as they came', () => {
    const other = keeper('claude', () => false)
    const owner = keeper('codex', (home) => home === HOME)
    const env = { PATH: '/bin' }
    expect(withAccountHome(env, HOME, CONTEXT)).toEqual({ PATH: '/bin', ACCOUNT_FOLDER: HOME })
    expect(owner.startEnv).toHaveBeenCalledTimes(1)
    expect(vi.mocked(owner.startEnv).mock.calls[0][0]).toBe(env)
    expect(vi.mocked(owner.startEnv).mock.calls[0][1]).toBe(HOME)
    expect(vi.mocked(owner.startEnv).mock.calls[0][2]).toBe(CONTEXT)
    expect(other.startEnv).not.toHaveBeenCalled()
  })
})

describe('a start nothing may compose', () => {
  // Mutation to prove this can fail: hand the environment back when no package keeps the home.
  it('refuses when no package has accounts\' homes, and when none keeps this one', () => {
    registerProviderPackage(createCodexPackage())
    expect(thrownBy(() => withAccountHome({}, HOME, CONTEXT)).message).toBe(NOBODY)
    const no = keeper('claude', () => false)
    expect(thrownBy(() => withAccountHome({}, HOME, CONTEXT)).message).toBe(NOBODY)
    expect(no.startEnv).not.toHaveBeenCalled()
  })

  // Mutation to prove this can fail: take the first package that says it keeps the home.
  it('refuses when two packages say they keep the home, and neither composes', () => {
    const one = keeper('claude', () => true)
    const two = keeper('codex', () => true)
    expect(thrownBy(() => withAccountHome({}, HOME, CONTEXT)).message).toBe(TWO)
    expect(one.startEnv).not.toHaveBeenCalled()
    expect(two.startEnv).not.toHaveBeenCalled()
  })

  // Mutation to prove this can fail: read any answer of keeps as a yes or a no by its truth.
  it.each([
    ['a word', 'yes'], ['nothing', undefined], ['null', null], ['a number', 0], ['a promise', Promise.resolve(true)],
  ])('refuses when a package answers %s to whether it keeps the home, though another says yes', (_name, answer) => {
    const yes = keeper('claude', () => true)
    keeper('codex', () => answer)
    expect(thrownBy(() => withAccountHome({}, HOME, CONTEXT)).message).toBe(`${NOT_ASKED}.`)
    expect(yes.startEnv).not.toHaveBeenCalled()
  })

  // Mutation to prove this can fail: skip a package whose question throws.
  it('refuses when a package throws while asked, naming the kind of fault and nothing of its text', () => {
    const yes = keeper('claude', () => true)
    keeper('codex', () => { throw new TypeError('/made-up/private/folder') })
    const thrown = thrownBy(() => withAccountHome({}, HOME, CONTEXT))
    expect(thrown.message.startsWith(`${NOT_ASKED} (`)).toBe(true)
    expect(thrown.message).toContain('TypeError')
    expect(thrown.message).not.toContain('private')
    expect(yes.startEnv).not.toHaveBeenCalled()
  })

  // Mutation to prove this can fail: wrap every fault of a composition, its own refusals too.
  it('passes on the package\'s own refusal as it is', () => {
    const own = new Error(`${MANAGED_LAUNCH_REFUSAL}: this account's folders were not checked.`)
    keeper('claude', () => true, () => { throw own })
    expect(thrownBy(() => withAccountHome({}, HOME, CONTEXT))).toBe(own)
  })

  // Mutation to prove this can fail: let any fault of a composition through as it is, or put its text in the refusal.
  it.each([
    ['an error', new RangeError('/made-up/private/folder'), 'RangeError'],
    ['a word', '/made-up/private/folder', ''],
    ['nothing', undefined, ''],
  ])('turns %s thrown by a composition into a refusal that names only the kind of fault', (_name, fault, kind) => {
    keeper('claude', () => true, () => { throw fault })
    const thrown = thrownBy(() => withAccountHome({}, HOME, CONTEXT))
    expect(thrown.message.startsWith(`${NOT_PREPARED} (`)).toBe(true)
    expect(thrown.message).toContain(kind)
    expect(thrown.message).not.toContain('private')
  })

  // Mutation to prove this can fail: drop one of the tests of startEnvironmentOf. The environment handed in holds the
  // home already, and so does each answer that has a value, so no row is refused for the want of it alone.
  it.each<[string, (env: Record<string, string>) => unknown]>([
    ['nothing', () => undefined],
    ['null', () => null],
    ['a word', () => HOME],
    ['a list', () => [HOME]],
    ['a promise', (env) => Promise.resolve({ ...env })],
    ['the environment it was handed', (env) => env],
    ['an empty object', () => ({})],
    ['a value that is no text', () => ({ ACCOUNT_FOLDER: HOME, COUNT: 1 })],
    ['a value that is missing', () => ({ ACCOUNT_FOLDER: HOME, PATH: undefined })],
    ['an object of a class', () => new (class Composed { ACCOUNT_FOLDER = HOME })()],
    ['an object that inherits some of its names', () => Object.assign(Object.create({ PATH: '/bin' }) as object, { ACCOUNT_FOLDER: HOME })],
  ])('refuses when a composition answers %s', (_name, answer) => {
    keeper('claude', () => true, ((env: Record<string, string>) => answer(env)) as unknown as Start)
    expect(thrownBy(() => withAccountHome({ PATH: '/bin', ACCOUNT_FOLDER: HOME }, HOME, CONTEXT)).message).toBe(NO_ENVIRONMENT)
  })
})

describe('the home in what a composition answers', () => {
  // Mutation to prove this can fail: take an answer with no value that is the home, or one that only holds it.
  it.each<[string, (env: Record<string, string>) => Record<string, string>]>([
    ['an unchanged copy of the environment it was handed', (env) => ({ ...env })],
    ['the home in a variable\'s name alone', (env) => ({ ...env, [HOME]: 'kept' })],
    ['the home spelled another way', (env) => ({ ...env, ACCOUNT_FOLDER: HOME.toUpperCase() })],
    ['the home inside a longer text alone', (env) => ({ ...env, PATH: `/bin:${HOME}/.local/bin` })],
    ['a folder whose name begins with the home', (env) => ({ ...env, ACCOUNT_FOLDER: `${HOME}-two` })],
    ['a folder inside the home alone', (env) => ({ ...env, ACCOUNT_FOLDER: `${HOME}/sub` })],
  ])('refuses %s', (_name, startEnv) => {
    keeper('claude', () => true, startEnv)
    expect(thrownBy(() => withAccountHome({ PATH: '/bin' }, HOME, CONTEXT)).message).toBe(NO_ENVIRONMENT)
  })
})

describe('what goes on from a composition', () => {
  // Mutations to prove this can fail: hand the package's own object on once it was judged, or copy it into an object
  // with a prototype.
  it('is a copy with no prototype, its names in order, each value read once', () => {
    let reads = 0
    const answer = {
      Z_LAST_ASKED_FIRST: 'z',
      get ACCOUNT_FOLDER(): string | undefined { reads += 1; return reads === 1 ? HOME : undefined },
      PATH: '/bin',
    }
    keeper('claude', () => true, (() => answer) as unknown as Start)
    const started = withAccountHome({ PATH: '/bin' }, HOME, CONTEXT)
    // Counted before anything compares the two objects: a comparison reads the answer too.
    expect(reads).toBe(1)
    expect(started === (answer as unknown)).toBe(false)
    expect(Object.getPrototypeOf(started)).toBeNull()
    expect(Object.keys(started)).toEqual(['Z_LAST_ASKED_FIRST', 'ACCOUNT_FOLDER', 'PATH'])
    expect([started.ACCOUNT_FOLDER, started.ACCOUNT_FOLDER]).toEqual([HOME, HOME])
  })

  // Mutation to prove this can fail: read the answer outside the try that makes a fault a refusal.
  it('is nothing, with a refusal, when the answer cannot be read', () => {
    keeper('claude', () => true, (() => ({ get ACCOUNT_FOLDER(): string { throw new RangeError('/made-up/private/folder') } })) as unknown as Start)
    const thrown = thrownBy(() => withAccountHome({ PATH: '/bin' }, HOME, CONTEXT))
    expect(thrown.message.startsWith(`${NOT_PREPARED} (`)).toBe(true)
    expect(thrown.message).toContain('RangeError')
    expect(thrown.message).not.toContain('private')
  })
})
