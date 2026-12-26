// What the account of the status line says of a switch (2.1.3-beta.44, the
// approved drawing "Switch account" v4): the address that tells it from
// another of the same name, where a switch that waits is going, that a
// sign-in the list started is under way, whether the list stands open above
// it, and that the account has just changed. It reads what the one switch and
// the one list already hold; nothing here is kept for a tab.
import { useEffect, useRef, useState } from 'react'
import { useSessionStore, type Session } from '../../stores/sessionStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { useSwitchChoiceStore } from '../../hooks/useSwitchAccount'
import { useProviderAccountChip } from '../../hooks/useAccountChip'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { chipColourKeyForProfile } from '../../utils/accountChip'
import { resolveIdentityColor } from '../../../shared/identity-colors'
import type { SwitchAccountItem } from '../../utils/switchAccountItems'
import { useSwitchMenuStore } from './switchMenuStore'

/** How long the account stands out after it changed. */
export const ACCOUNT_CHANGED_MS = 900

export interface SwitchNext {
  /** The address of the account the session runs on, where its name alone
   *  does not say which; else ''. */
  address: string
  /** The account the session goes to next, while it is another's (useNextAccountId). */
  to: { name: string; colour: string; address: string } | null
  /** A sign-in the list started for this session runs in its tab. */
  signingIn: boolean
  /** The list stands open at this account. */
  open: boolean
  /** The session's account has just changed. */
  changed: boolean
}

/** The address of `item`, only where another account has its name: what then
 *  says which one it is. */
export function addressWhereNamedAlike(items: ReadonlyArray<SwitchAccountItem>, item: SwitchAccountItem | undefined): string {
  return item?.detail && items.filter((i) => i.label === item.label).length > 1 ? item.title : ''
}

/** True for a moment after `value` changes for the same `scope`. */
function useJustChanged(scope: string, value: string): boolean {
  const [changed, setChanged] = useState(false)
  const seen = useRef({ scope, value })
  useEffect(() => {
    const before = seen.current
    seen.current = { scope, value }
    if (before.scope !== scope || before.value === value) { setChanged(false); return }
    setChanged(true)
    const timer = setTimeout(() => setChanged(false), ACCOUNT_CHANGED_MS)
    return () => clearTimeout(timer)
  }, [scope, value])
  return changed
}

/** The account a session goes to next: the one a switch that waits, a sign-in
 *  the list started, or the question asked after that sign-in is for. */
export function useNextAccountId(sessionId: string): string | undefined {
  const waits = useSwitchChoiceStore((s) => s.waiting[sessionId])
  const signsIn = useHostAccountsStore((s) => s.waiting.find((w) => w.sessionId === sessionId)?.profileId)
  const asked = useSwitchChoiceStore((s) => [s.work, s.request].find((q) => q?.sessionId === sessionId && q.afterSignIn)?.toId)
  return waits ?? signsIn ?? asked
}

export function useSwitchNext(session: Session | null | undefined, items: ReadonlyArray<SwitchAccountItem>): SwitchNext {
  const sessionId = session?.id ?? ''
  const theme = useResolvedTheme()
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const overrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  const toId = useNextAccountId(sessionId)
  const signInTab = useHostAccountsStore((s) => s.waiting.find((w) => w.sessionId === sessionId)?.signInTabId)
  const signingIn = useSessionStore((s) => !!signInTab && s.sessions.some((x) => x.id === signInTab && !x.ptyExited))
  const open = useSwitchMenuStore((s) => s.open?.sessionId === sessionId && s.open.from === 'strip')
  const changed = useJustChanged(sessionId, session?.providerAccountId ?? session?.profileId ?? '')

  // The target's colour: a registry account's chip, else its profile's.
  const chip = useProviderAccountChip(session && toId ? { provider: session.provider, providerAccountId: toId, sessionType: session.sessionType } : null)
  const profileColour = useProviderAccountsStore((s) => {
    const profile = profiles.find((p) => p.id === toId)
    return profile ? chipColourKeyForProfile(profile, { overrides, snapshot: s.snapshot }) : null
  })

  const addressOf = (item: SwitchAccountItem | undefined): string => addressWhereNamedAlike(items, item)
  const target = toId ? items.find((i) => i.value === toId && !i.active) : undefined
  const colourKey = chip?.colourKey ?? profileColour
  return {
    address: addressOf(items.find((i) => i.active)),
    to: target
      ? { name: target.label, colour: colourKey ? resolveIdentityColor(colourKey, theme) : 'var(--text-muted)', address: addressOf(target) }
      : null,
    signingIn,
    open,
    changed,
  }
}
