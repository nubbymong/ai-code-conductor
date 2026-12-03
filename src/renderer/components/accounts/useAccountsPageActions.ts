// What the Accounts page asks for, bound to the app (nubbymong/aicc_planning#499).
// Each action calls the bridge or store the Settings, Accounts rows and the
// Account usage page called before, with the same words on a refusal; none is
// new. A profile's actions (Claude Code's own account profiles) go through
// accountProfiles and accountWeb; a registry account's (Codex's) through the
// provider registry's actions and the codexWeb store. The two dialogs a
// registry account's actions open (Add account, Sign in again) are state
// here, drawn by AccountsRoute.
import { useCallback, useMemo, useState } from 'react'
import { canonicaliseEmail } from '../../../shared/account-chip-color'
import type { CliAuthMethod } from '../../../shared/account-web-session'
import type { AccountView, AccountsResult, PendingSetupView, ProviderId, SignInMethod } from '../../../shared/providers'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import type { UsageSignInProblem } from '../../../shared/usage-types'
import { useAddAccount } from '../../hooks/useAddAccount'
import { useReauthAccount } from '../../hooks/useReauthAccount'
import { paneHostSession, resolveSignInOpenTarget } from '../../lib/claude-web-targets'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useCodexWebStore } from '../../stores/codexWebStore'
import {
  accountFailureText, accountForLegacyId, blockerSessions, managedListProviders, providerAccountActions, sessionTitle, signInCheckText,
  useProviderAccountsStore,
} from '../../stores/providerAccountsStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { formatSpawnError } from '../../utils/sessionLaunch'
import type { UsageProviderFilter, UsageSortKey } from '../../utils/accountUsageGrid'
import type { AccountsPageSource } from './useAccountsPageData'
import { PROFILES_PROVIDER } from './ledger'
import type { AccountKey, AccountsPageActions, ActionResult } from './model'

/** What the route draws over the page: a registry provider's Add account, or
 *  a registry account's Sign in again. */
export type AccountsDialog =
  | { kind: 'add'; providerId: ProviderId; resume?: PendingSetupView; initialMethod?: SignInMethod }
  | { kind: 'sign-in-again'; accountId: string }

export interface AccountsNavigation {
  /** Show the sessions view (a sign-in tab was opened there). */
  toSessions: () => void
  toTokenomics: () => void
}

/** What a profile's sign-in in an in-app pane says once it has opened there. */
export const PANE_SIGN_IN_NOTE = 'The sign-in opened in that session’s browser pane: sign in there once, and this line updates itself.'
/** The window was used because no session could host the pane. */
export const PANE_FALLBACK_NOTE = 'No session is open to host the browser pane, so the sign-in window was used instead.'

const OK: ActionResult = { ok: true }
const failed = (message: string): ActionResult => ({ ok: false, message })

/** The titles of the tabs a refusal names, from the ids main gave. */
function holders(ids: readonly string[] | undefined): string[] {
  return blockerSessions(useSessionStore.getState().sessions, ids ? [...ids] : undefined).map(sessionTitle)
}

/** A registry result as the page shows it. `verb` names a lifecycle change,
 *  refused for the tabs holding the account. */
function fromRegistry(r: AccountsResult, account?: AccountView, verb?: boolean): ActionResult {
  if (r.ok) return OK
  const sessions = verb && r.code === 'consumers' ? holders(r.sessions) : []
  return sessions.length ? { ok: false, message: accountFailureText(r, account), sessions } : failed(accountFailureText(r, account))
}

export function useAccountsPageActions(source: AccountsPageSource, nav: AccountsNavigation): { actions: AccountsPageActions; dialog: AccountsDialog | null; closeDialog: () => void; openDialog: (d: AccountsDialog) => void } {
  const addProfile = useAddAccount()
  const reauth = useReauthAccount()
  const [dialog, setDialog] = useState<AccountsDialog | null>(null)
  const { refreshProfile, refreshWeb, reload } = source
  const closeDialog = useCallback(() => setDialog(null), [])

  const actions = useMemo<AccountsPageActions>(() => {
    const snapshot = () => useProviderAccountsStore.getState().snapshot
    const profileOf = (id: string) => (source.data.profiles.list ?? []).find((p) => p.id === id)
    /** The registry account an action is on: a profile's mirror, or itself. */
    const registryOf = (key: AccountKey): AccountView | undefined => key.source === 'profile'
      ? accountForLegacyId(snapshot(), key.providerId, key.id)
      : snapshot()?.accounts.find((a) => a.id === key.id)
    /** A change to the profiles' list: the store and the page read again. */
    const listChanged = async () => {
      await useAccountProfilesStore.getState().hydrate()
      reload()
    }
    const guard = async (op: () => Promise<ActionResult>): Promise<ActionResult> => {
      try { return await op() } catch { return failed('That did not work; try again.') }
    }

    return {
      setSort: (sort: UsageSortKey) => { void useSettingsStore.getState().updateSettings({ accountUsageSort: sort }) },
      setProvider: (filter: UsageProviderFilter) => { void useSettingsStore.getState().updateSettings({ accountUsageProvider: filter }) },

      addAccount: (providerId) => {
        if (managedListProviders(snapshot()).some((p) => p.providerId === providerId)) { setDialog({ kind: 'add', providerId }); return }
        // A profile: a new one and its sign-in tab; main's refusal is said
        // as Settings said it, and the page stays where it is.
        void (async () => {
          try {
            await addProfile()
          } catch (err) {
            window.alert(`The account was not added. ${formatSpawnError(err)}`)
            return
          }
          nav.toSessions()
        })()
      },

      signInAgain: (key, problem?: UsageSignInProblem | null) => {
        if (key.source === 'registry') { setDialog({ kind: 'sign-in-again', accountId: key.id }); return }
        const p = profileOf(key.id)
        const name = source.data.profiles.usage[key.id]?.name || p?.name || ''
        // The line's reason travels with the tab, so its banner names the
        // account to choose (#444).
        if (problem) reauth({ id: key.id, name }, () => void refreshProfile(key.id), problem)
        else reauth({ id: key.id, name }, () => void refreshProfile(key.id))
        nav.toSessions()
      },

      setActive: (key, active) => guard(async () => {
        if (key.source === 'profile') {
          const res = await window.electronAPI.accountProfiles.setActive(key.id, active)
          if (res && res.ok === false) {
            const sessions = res.code === 'in-use' ? holders(res.sessions) : []
            return sessions.length ? { ok: false, message: res.error || 'That did not work.', sessions } : failed(res.error || 'That did not work.')
          }
          await listChanged()
          return OK
        }
        const r = await providerAccountActions.setLifecycle({ accountId: key.id, lifecycle: active ? 'active' : 'inactive' })
        return fromRegistry(r, registryOf(key), !active)
      }),

      rename: async (key, name) => {
        const res = await window.electronAPI.accountProfiles.rename(key.id, name)
        // Nothing changed on a refusal: the editor shows main's reason.
        if (res && res.ok === false) return res.error || 'That did not work.'
        await listChanged()
        return null
      },

      recolour: async (key, colourKey: IdentityColorKey) => {
        const email = profileOf(key.id)?.accountEmail
        if (!email) return null
        const overrides = useSettingsStore.getState().settings.accountColourOverrides
        await useSettingsStore.getState().updateSettings({ accountColourOverrides: { ...(overrides ?? {}), [canonicaliseEmail(email)]: colourKey } })
        return null
      },

      makeReviewer: (key) => guard(async () => {
        const a = registryOf(key)
        if (!a) return OK
        return fromRegistry(await providerAccountActions.setReviewerDefault({ providerId: a.providerId, accountId: a.id }), a)
      }),

      makeDefault: (key) => guard(async () => fromRegistry(await providerAccountActions.setDefault(key.id), registryOf(key))),

      checkSignIn: (key) => guard(async () => {
        const r = await providerAccountActions.checkSignIn(key.id)
        return r.ok ? { ok: true, note: signInCheckText(r.state) } : fromRegistry(r, registryOf(key))
      }),

      signOut: (key) => guard(async () => fromRegistry(await providerAccountActions.logout({ accountId: key.id }), registryOf(key))),

      remove: (key) => guard(async () => {
        if (key.source === 'profile') {
          const res = await window.electronAPI.accountProfiles.delete(key.id)
          if (!res?.ok) {
            const sessions = res?.code === 'in-use' || res?.code === 'in-use-cleared' ? holders(res.sessions) : []
            const message = res?.error || 'Could not remove this account. Please try again.'
            return sessions.length ? { ok: false, message, sessions } : failed(message)
          }
          await listChanged()
          return OK
        }
        // An archive clears the chatgpt.com sign-in first, and may still be
        // refused after that: the web session is read afresh either way.
        const r = await providerAccountActions.setLifecycle({ accountId: key.id, lifecycle: 'archived' })
        void refreshWeb(key)
        return fromRegistry(r, registryOf(key), true)
      }),

      setAuthMethod: (profileId, method: CliAuthMethod) => guard(async () => {
        const r = await window.electronAPI.accountWeb.setAuthMethod({ profileId, method })
        await refreshWeb({ providerId: PROFILES_PROVIDER, id: profileId, source: 'profile' })
        return r.ok ? OK : failed(r.error)
      }),

      webSignIn: (key) => guard(async () => {
        if (key.source === 'registry') {
          await useCodexWebStore.getState().signIn(key.id)
          const error = useCodexWebStore.getState().errors[key.id]
          return error ? failed(`chatgpt.com: ${error}`) : OK
        }
        // #439: an in-app pane, when Settings chose one and a session can host
        // it; else the sign-in window.
        let note: string | undefined
        if (resolveSignInOpenTarget(useSettingsStore.getState().settings, false) === 'pane') {
          const host = paneHostSession()
          if (host) {
            window.dispatchEvent(new CustomEvent('app:openAccountPane', { detail: { sessionId: host, profileId: key.id } }))
            return { ok: true, note: PANE_SIGN_IN_NOTE }
          }
          note = PANE_FALLBACK_NOTE
        }
        const r = await window.electronAPI.accountWeb.signIn(key.id)
        await refreshWeb(key)
        if (!r.ok) return failed(r.error)
        if (r.state?.phase === 'failed') return failed(r.state.error ?? 'Sign-in failed.')
        const notice = typeof r.state?.notice === 'string' && r.state.notice ? r.state.notice : note
        return notice ? { ok: true, note: notice } : OK
      }),

      webSignOut: (key) => guard(async () => {
        if (key.source === 'registry') {
          await useCodexWebStore.getState().signOut(key.id)
          const error = useCodexWebStore.getState().errors[key.id]
          return error ? failed(`chatgpt.com: ${error}`) : OK
        }
        const r = await window.electronAPI.accountWeb.signOut(key.id)
        await refreshWeb(key)
        return r.ok ? OK : failed(r.error)
      }),

      openArtifacts: (key) => guard(async () => {
        const r = await window.electronAPI.accountWeb.openArtifacts(key.id)
        return r.ok ? OK : failed(r.error)
      }),

      openTokenomics: nav.toTokenomics,
      openAccountsSettings: () => { window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab: 'accounts' } })) },
      reload,
    }
  }, [addProfile, reauth, source, nav, refreshProfile, refreshWeb, reload])

  return { actions, dialog, closeDialog, openDialog: setDialog }
}
