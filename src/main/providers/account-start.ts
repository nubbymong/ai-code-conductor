// The one way the app composes a start in an account's home: the registered package that keeps the home composes it
// (ProviderPackage.accountHome). A caller names the home, never an assistant. This file imports no provider's package.
import { listProviderPackages } from './core'
import type { AccountStartContext, ProviderAccountHomeOperations } from './core'
import { MANAGED_LAUNCH_REFUSAL } from '../launch-refusal'
import { errorKind } from '../log-marks'

const refusal = (why: string): Error => new Error(`${MANAGED_LAUNCH_REFUSAL}: ${why}`)

/** A refusal in the app's own words stays as it is; anything else thrown becomes one, naming only the error's kind. */
function asRefusal(thrown: unknown, why: string): Error {
  return thrown instanceof Error && thrown.message.startsWith(`${MANAGED_LAUNCH_REFUSAL}: `) ? thrown : refusal(`${why} (${errorKind(thrown)})`)
}

/** The one package that keeps `home`. None, more than one, or a package that does not say yes or no: nothing starts. */
function keeperOf(home: string): ProviderAccountHomeOperations {
  const keepers: ProviderAccountHomeOperations[] = []
  for (const { accountHome } of listProviderPackages()) {
    if (!accountHome) continue
    let kept: unknown
    try {
      kept = accountHome.keeps(home)
    } catch (e) {
      throw asRefusal(e, 'this app could not ask which assistant keeps this account, so it did not start')
    }
    if (typeof kept !== 'boolean') throw refusal('this app could not ask which assistant keeps this account, so it did not start.')
    if (kept) keepers.push(accountHome)
  }
  if (keepers.length === 0) throw refusal('no assistant in this app keeps this account, so it did not start.')
  if (keepers.length > 1) throw refusal('more than one assistant says it keeps this account, so it did not start.')
  return keepers[0]
}

/**
 * The package's answer, copied once into a plain object and judged on the copy, which is what goes on: a value worked
 * out as it is read is read once. Null unless the answer is an object made for this start (not the one it was composed
 * from) whose values are all text, one of them `home` as the caller named it.
 */
function startEnvironmentOf(answer: unknown, from: object, home: string): Record<string, string> | null {
  if (typeof answer !== 'object' || answer === null || answer === from) return null
  const proto: unknown = Object.getPrototypeOf(answer)
  if (proto !== Object.prototype && proto !== null) return null
  // With no prototype, so nothing but these names reaches the program.
  const copy = Object.create(null) as Record<string, unknown>
  for (const [name, value] of Object.entries(answer)) copy[name] = value
  const values = Object.values(copy)
  if (!values.every((v): v is string => typeof v === 'string') || !values.includes(home)) return null
  return copy as Record<string, string>
}

/**
 * The environment of a start in an account's home, composed from `env` by the package that keeps that home. With no
 * home there is no account to keep: `env` comes back as it came and no package is asked. Throws the refusal, in words,
 * when nothing may start.
 */
export function withAccountHome(env: Record<string, string>, home: string | null, context: AccountStartContext): Record<string, string> {
  if (!home) return env
  const keeper = keeperOf(home)
  let started: unknown
  let answered: Record<string, string> | null
  try {
    started = keeper.startEnv(env, home, context)
    answered = startEnvironmentOf(started, env, home)
  } catch (e) {
    throw asRefusal(e, 'the start of this account could not be prepared, so it did not start')
  }
  if (!answered) throw refusal('the start of this account was given no environment of its own, so it did not start.')
  return answered
}
