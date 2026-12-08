// This computer's sign-ins on the Machines page (2.1.3-beta.32, lane L6;
// planning #540, the owner's 8 Dec direction that a machine shows only the
// accounts signed in or in use there). A Claude Code profile's sign-in is
// read as the Accounts page reads it (accountProfiles.authInfo, quiet, so
// the read logs nothing twice): on open, each time the page comes back to
// the front, and on Refresh. A registry account's is the state the app's
// account snapshot keeps. No new call to main.
//
// An account whose sign-in is not read yet, or could not be read, is judged
// "not known" (null): the page keeps it rather than hide an account it cannot
// judge.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { describeAuthWindow, type ProfileAuthInfo } from '../../../shared/account-auth'
import type { ProviderId } from '../../../shared/providers'
import type { AccountsSnapshot } from '../../../shared/providers/accounts-view'

/** Is account `id` of `provider` signed in on this computer: true, false, or
 *  null while that is not known. */
export type SignedInHere = (provider: ProviderId, id: string) => boolean | null

/** A Claude Code profile's sign-in from its read: signed in unless the read
 *  says it is not (no credentials, no refresh token, or its refresh token has
 *  run out). Null with no read. */
export function profileSignedIn(info: ProfileAuthInfo | undefined, now: number): boolean | null {
  if (!info) return null
  return describeAuthWindow(info, now).tone !== 'expired'
}

/** A registry account's sign-in from the snapshot: signed in, signed out (or
 *  run out), or not known (not checked yet, an error, a system that cannot
 *  check it). Null for an account the snapshot does not hold. */
export function registrySignedIn(snapshot: AccountsSnapshot | null, provider: ProviderId, id: string): boolean | null {
  const a = snapshot?.accounts.find((x) => x.providerId === provider && x.id === id)
  if (!a) return null
  if (a.lastKnownAuthState === 'signed-in') return true
  if (a.lastKnownAuthState === 'signed-out' || a.lastKnownAuthState === 'expired') return false
  return null
}

export interface LocalSignIns {
  signedIn: SignedInHere
  /** Read the profiles' sign-ins again (the page's Refresh). */
  refresh: () => Promise<void>
}

export function useLocalSignIns(active: boolean, profileProvider: ProviderId, snapshot: AccountsSnapshot | null): LocalSignIns {
  const [auth, setAuth] = useState<ReadonlyMap<string, ProfileAuthInfo> | null>(null)
  const mounted = useRef(true)
  const seq = useRef(0)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const refresh = useCallback(async () => {
    const n = ++seq.current
    const door = window.electronAPI?.accountProfiles?.authInfo
    if (typeof door !== 'function') return
    try {
      const list = await door({ quiet: true })
      if (!mounted.current || n !== seq.current) return
      setAuth(new Map((Array.isArray(list) ? list : []).filter((a) => a && typeof a.profileId === 'string').map((a) => [a.profileId, a] as const)))
    } catch {
      // Not read: every profile stays "not known", and stays listed.
      if (mounted.current && n === seq.current) setAuth(null)
    }
  }, [])

  useEffect(() => { if (active) void refresh() }, [active, refresh])

  const signedIn = useMemo<SignedInHere>(() => {
    const now = Date.now()
    return (provider, id) => (provider === profileProvider ? profileSignedIn(auth?.get(id), now) : registrySignedIn(snapshot, provider, id))
  }, [auth, snapshot, profileProvider])

  return { signedIn, refresh }
}
