// src/main/throwaway-expiry.ts
//
// A throwaway account's day (owner, 12 Dec 2026). A throwaway account has a
// day on which it drops to the free plan. After that day it becomes inactive,
// through the existing inactive state, and stays so until the user makes it
// active in Accounts. That sticks: the account keeps the day its expiry
// applied (`throwawayExpiredOn`), and only a later day re-arms the rule
// (shared/account-types.ts throwawayExpiryDue). An account already past its
// day when a build that has this starts becomes inactive once, the same way.
//
//  - never the primary, and never the last active account of its store (the
//    app's profiles; a provider's registry accounts);
//  - a running session is left alone: the account is made inactive at once
//    and the session runs on (nothing is signed out or ended);
//  - an app profile: active false and the day in one write of profiles.json,
//    which is read strictly first (a list that cannot be read changes
//    nothing);
//  - a registry account: read afresh just before it is acted on; through the
//    accounts service's setLifecycle, then the day beside its other fields; a
//    refusal (in use, held) is tried again at the next turn.
//
// The user's own Make inactive is marked (`inactiveByHand`, #910). An expiry
// that takes an active account leaves no mark on it.
//
// Runs at start, and at a background checker turn when this computer's day
// has changed since the last run, or a refusal is waiting. Ids only in the
// log. Electron-free: every store is the caller's.
import { isAccountActive, throwawayExpiryDue, type AccountProfile } from '../shared/account-types'

/** A registry account as the expiry reads it (the snapshot's view, with its
 *  dashboard fields laid over). */
export interface ThrowawayRegistryAccount {
  id: string
  providerId: string
  lifecycle: 'active' | 'inactive' | 'archived'
  /** The user's own Make inactive (#910). */
  inactiveByHand?: boolean
  /** A registry account that mirrors an app profile: its fields are the
   *  profile's, which the profiles' pass handles. */
  legacyLinked?: boolean
  throwaway?: boolean
  throwawayUntil?: string
  throwawayExpiredOn?: string
}

export interface ThrowawayExpiryDeps {
  /** This computer's day, YYYY-MM-DD (shared/account-types.ts localDay). */
  today(): string
  /** profiles.json read strictly and edited in one write (account-profiles.ts
   *  updateProfilesStrict): false when it could not be read. */
  editProfiles(edit: (profiles: AccountProfile[]) => boolean): boolean
  /** The registry's accounts, or null while it is not ready. */
  registryAccounts?(): readonly ThrowawayRegistryAccount[] | null
  /** Make a registry account inactive; false when the service refused. */
  setRegistryInactive?(accountId: string): Promise<boolean>
  /** Keep the day a registry account's expiry was applied. `byHand` (#910):
   *  true, it was inactive before its day, by the user's own hand; false, the
   *  expiry took it, so no such mark stays; absent, the mark is as it was. */
  markRegistry?(accountId: string, day: string, byHand?: boolean): boolean
  log?(m: string): void
}

/** What one pass did: the accounts made inactive (or marked, already
 *  inactive), the registry accounts whose change was refused, and whether a
 *  store could not be looked at (the profiles' list did not read, or the
 *  registry was not ready): the next turn looks again. */
export interface ThrowawayExpiryPass {
  expired: string[]
  refused: string[]
  waiting: boolean
}

/** The profiles whose expiry is due `today`, made inactive with their day,
 *  in `profiles` (edited in place). Never the primary, never the last active
 *  one. One that was inactive already, and not from an earlier day, was made
 *  so by the user: its record says it (#910). Answers their ids. */
export function expireProfiles(profiles: AccountProfile[], today: string): string[] {
  const out: string[] = []
  for (const p of profiles) {
    if (!throwawayExpiryDue(p, today) || p.isPrimary) continue
    const wasActive = isAccountActive(p)
    if (wasActive && !profiles.some((x) => x !== p && isAccountActive(x))) continue
    if (wasActive) delete p.inactiveByHand
    else if (!p.throwawayExpiredOn) p.inactiveByHand = true
    p.active = false
    p.throwawayExpiredOn = today
    out.push(p.id)
  }
  return out
}

/** Registry accounts a pass made inactive whose day is not written yet: they
 *  are not taken for the user's own, however long the write takes, unless the
 *  user has since put one away by hand. An id leaves once its account is seen
 *  active or no longer due. */
const takenUnwritten = new Set<string>()

const registryDue = (a: ThrowawayRegistryAccount, today: string): boolean =>
  !a.legacyLinked && a.lifecycle !== 'archived' && !!a.throwawayUntil && throwawayExpiryDue(a, today)

/** One pass over both stores for `today`. Never rejects. */
export async function applyThrowawayExpiry(deps: ThrowawayExpiryDeps, today: string = deps.today()): Promise<ThrowawayExpiryPass> {
  const log = deps.log ?? (() => {})
  const pass: ThrowawayExpiryPass = { expired: [], refused: [], waiting: false }
  try {
    let done: string[] = []
    const read = deps.editProfiles((profiles) => {
      done = expireProfiles(profiles, today)
      return done.length > 0
    })
    if (read) pass.expired.push(...done)
    else pass.waiting = true
  } catch (err) {
    pass.waiting = true
    log(`[throwaway] the profiles were not checked: ${err instanceof Error ? err.message : String(err)}`)
  }
  const listed = (): readonly ThrowawayRegistryAccount[] | null => {
    try {
      const all = deps.registryAccounts?.() ?? null
      if (all) {
        for (const id of takenUnwritten) {
          if (!all.some((a) => a.id === id && a.lifecycle !== 'active' && registryDue(a, today))) takenUnwritten.delete(id)
        }
      }
      return all
    } catch { return null }
  }
  const accounts = listed()
  if (deps.registryAccounts && accounts === null) pass.waiting = true
  for (const { id } of (accounts ?? []).filter((x) => registryDue(x, today))) {
    // Read afresh: the pass waits on the service between accounts, and the user can change one meanwhile.
    const now = listed()
    if (!now) { pass.waiting = true; continue }
    const a = now.find((x) => x.id === id)
    if (!a || !registryDue(a, today)) continue
    try {
      let byHand: boolean | undefined
      if (a.lifecycle === 'active') {
        const others = now.some((x) => x.id !== a.id && x.providerId === a.providerId && x.lifecycle === 'active')
        if (!others) continue
        if (!(await deps.setRegistryInactive?.(a.id))) { pass.refused.push(a.id); continue }
        takenUnwritten.add(a.id)
        byHand = false
      } else if (takenUnwritten.has(a.id) && !a.inactiveByHand) byHand = false
      else if (!a.throwawayExpiredOn) byHand = true
      if (deps.markRegistry?.(a.id, today, byHand)) {
        takenUnwritten.delete(a.id)
        pass.expired.push(a.id)
      } else pass.refused.push(a.id)
    } catch (err) {
      pass.refused.push(a.id)
      log(`[throwaway] ${a.id} was not made inactive: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (pass.expired.length) log(`[throwaway] past their day, now inactive: ${pass.expired.join(', ')}`)
  if (pass.refused.length) log(`[throwaway] refused, tried again at the next turn: ${pass.refused.join(', ')}`)
  return pass
}

let lastDay: string | null = null
let retry = false
let running = false

/**
 * A turn (start, or a background checker turn): one pass when this
 * computer's day has changed since the last one, or a refusal is waiting.
 * One pass at a time. Never rejects.
 */
export async function throwawayExpiryTurn(deps: ThrowawayExpiryDeps): Promise<void> {
  if (running) return
  let today: string
  try { today = deps.today() } catch { return }
  if (today === lastDay && !retry) return
  running = true
  try {
    const pass = await applyThrowawayExpiry(deps, today)
    lastDay = today
    retry = pass.refused.length > 0 || pass.waiting
  } finally {
    running = false
  }
}

/** Test seam: forget the last pass. */
export function _resetThrowawayExpiryForTest(): void {
  lastDay = null
  retry = false
  running = false
  takenUnwritten.clear()
}
