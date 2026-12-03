// What the Accounts page asks for, bound to the app (nubbymong/aicc_planning#499).
// Each action calls the bridge or store the Settings, Accounts rows and the
// Account usage page called before, with the same words on a refusal; none is
// new. A profile's actions (Claude Code's own account profiles) go through
// accountProfiles and accountWeb; a registry account's (Codex's) through the
// provider registry's actions and the codexWeb store. The two dialogs a
// registry account's actions open (Add account, Sign in again) are state
// here, drawn by AccountsRoute.
import { useCallback, useMemo, useRef, useState } from 'react'
import { canonicaliseEmail } from '../../../shared/account-chip-color'
import { isAuthBrowser, type AuthBrowser, type CliAuthMethod } from '../../../shared/account-web-session'
import type { AccountView, AccountsResult, PendingSetupView, ProviderId, SignInMethod } from '../../../shared/providers'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import type { UsageSignInProblem } from '../../../shared/usage-types'
import { useAddAccount } from '../../hooks/useAddAccount'
import { useReauthAccount } from '../../hooks/useReauthAccount'
import { paneHostSession, resolveSignInOpenTarget } from '../../lib/claude-web-targets'
import { goToSession } from '../../lib/goToSession'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useCodexWebStore } from '../../stores/codexWebStore'
import {
  accountFailureText, accountForLegacyId, blockerSessions, managedListProviders, providerAccountActions, sessionTitle, signInCheckText,
  unnamedHolders, useProviderAccountsStore,
} from '../../stores/providerAccountsStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { formatSpawnError } from '../../utils/sessionLaunch'
import type { UsageProviderFilter, UsageSortKey } from '../../utils/accountUsageGrid'
import type { AccountsPageSource } from './useAccountsPageData'
import { PROFILES_PROVIDER } from './ledger'
import type { AccountKey, AccountsPageActions, ActionResult, HoldingTab } from './model'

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

/** The tabs a refusal names, from the ids main gave: the ones this window
 *  has open, each with its title (for Go to), and how many more hold the
 *  account that this window cannot name (main's own count included). */
function holders(ids: readonly string[] | undefined, unnamed?: number): { sessions: HoldingTab[]; more: number } {
  const list = ids ? [...ids] : undefined
  const named = blockerSessions(useSessionStore.getState().sessions, list)
  return { sessions: named.map((s) => ({ id: s.id, title: sessionTitle(s) })), more: unnamedHolders(list, named, unnamed) }
}

/** A refusal that names the tabs holding the account, or main's words when
 *  none of them is open here. */
function refusedFor(message: string, held: { sessions: HoldingTab[]; more: number }, messageToo = false): ActionResult {
  if (!held.sessions.length) return failed(message)
  return { ok: false, message, sessions: held.sessions, ...(held.more ? { more: held.more } : {}), ...(messageToo ? { messageToo: true } : {}) }
}

/** A registry result as the page shows it. `verb` names a lifecycle change,
 *  refused for the tabs holding the account. */
function fromRegistry(r: AccountsResult, account?: AccountView, verb?: boolean): ActionResult {
  if (r.ok) return OK
  const message = accountFailureText(r, account)
  return verb && r.code === 'consumers' ? refusedFor(message, holders(r.sessions, r.unnamed)) : failed(message)
}

export function useAccountsPageActions(source: AccountsPageSource, nav: AccountsNavigation): { actions: AccountsPageActions; dialog: AccountsDialog | null; closeDialog: (which?: AccountsDialog) => void; openDialog: (d: AccountsDialog) => void } {
  const addProfile = useAddAccount()
  const reauth = useReauthAccount()
  const [dialog, setDialog] = useState<AccountsDialog | null>(null)
  // The page's data hook hands over a new source (and the route may hand a
  // new navigation) on every render: read through refs, so the actions stay
  // one object for the page's life and a quiet re-read gives no line new
  // callbacks.
  const sourceRef = useRef(source)
  sourceRef.current = source
  const navRef = useRef(nav)
  navRef.current = nav
  // Closing a dialog closes only that one: Sign in again that finds a
  // different account opens Add account to name it, then closes itself,
  // and that must not close Add account too.
  const closeDialog = useCallback((which?: AccountsDialog) => setDialog((cur) => (which === undefined || cur === which ? null : cur)), [])

  const actions = useMemo<AccountsPageActions>(() => {
    const snapshot = () => useProviderAccountsStore.getState().snapshot
    const src = () => sourceRef.current
    const refreshProfile = (profileId: string) => src().refreshProfile(profileId)
    const refreshWeb = (key: AccountKey) => src().refreshWeb(key)
    const reload = () => src().reload()
    const profileOf = (id: string) => (src().data.profiles.list ?? []).find((p) => p.id === id)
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
          navRef.current.toSessions()
        })()
      },

      signInAgain: (key, problem?: UsageSignInProblem | null) => {
        if (key.source === 'registry') { setDialog({ kind: 'sign-in-again', accountId: key.id }); return }
        const p = profileOf(key.id)
        const name = src().data.profiles.usage[key.id]?.name || p?.name || ''
        // The line's reason travels with the tab, so its banner names the
        // account to choose (#444).
        if (problem) reauth({ id: key.id, name }, () => void refreshProfile(key.id), problem)
        else reauth({ id: key.id, name }, () => void refreshProfile(key.id))
        navRef.current.toSessions()
      },

      setActive: (key, active) => guard(async () => {
        if (key.source === 'profile') {
          const res = await window.electronAPI.accountProfiles.setActive(key.id, active)
          if (res && res.ok === false) {
            const message = res.error || 'That did not work.'
            return res.code === 'in-use' ? refusedFor(message, holders(res.sessions)) : failed(message)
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
        return r.ok ? { ok: true, note: signInCheckText(r.state), checked: r.state } : fromRegistry(r, registryOf(key))
      }),

      // This computer's own sign-in is signed out (or archived) only with the
      // yes its line asked for; any other account never sends one.
      signOut: (key, acknowledgeExternal) => guard(async () => fromRegistry(
        await providerAccountActions.logout(acknowledgeExternal ? { accountId: key.id, acknowledgeExternal: true } : { accountId: key.id }),
        registryOf(key),
      )),

      remove: (key, acknowledgeExternal) => guard(async () => {
        if (key.source === 'profile') {
          const res = await window.electronAPI.accountProfiles.delete(key.id)
          if (!res?.ok) {
            const message = res?.error || 'Could not remove this account. Please try again.'
            // After its claude.ai sign-in was cleared, main's words say what
            // did happen, so they stay beside the tabs.
            return res?.code === 'in-use' || res?.code === 'in-use-cleared'
              ? refusedFor(message, holders(res.sessions, res.unnamed), res.code === 'in-use-cleared')
              : failed(message)
          }
          await listChanged()
          return OK
        }
        // An archive clears the chatgpt.com sign-in first, and may still be
        // refused after that: the web session is read afresh either way.
        const r = await providerAccountActions.setLifecycle(acknowledgeExternal
          ? { accountId: key.id, lifecycle: 'archived', acknowledgeExternal: true }
          : { accountId: key.id, lifecycle: 'archived' })
        void refreshWeb(key)
        return fromRegistry(r, registryOf(key), true)
      }),

      reconcileSignIn: (key) => guard(async () => fromRegistry(await providerAccountActions.reconcileSignIn(key.id), registryOf(key))),

      setAuthMethod: (profileId, method: CliAuthMethod) => guard(async () => {
        const r = await window.electronAPI.accountWeb.setAuthMethod({ profileId, method })
        await refreshWeb({ providerId: PROFILES_PROVIDER, id: profileId, source: 'profile' })
        return r.ok ? OK : failed(r.error)
      }),

      setAuthBrowser: (profileId, browser: AuthBrowser) => guard(async () => {
        const r = await window.electronAPI.accountWeb.setAuthBrowser({ profileId, browser })
        await refreshWeb({ providerId: PROFILES_PROVIDER, id: profileId, source: 'profile' })
        return r.ok ? OK : failed(r.error)
      }),

      // The status call is the one that knows which browsers are installed;
      // it is asked only when an SSO account's flow picker opens.
      detectBrowsers: async (profileId) => {
        try {
          const r = await window.electronAPI.accountWeb.status(profileId)
          return r.ok && Array.isArray(r.detectedBrowsers) ? r.detectedBrowsers.filter(isAuthBrowser) : []
        } catch { return [] }
      },

      webSignIn: (key) => guard(async () => {
        if (key.source === 'registry') {
          await useCodexWebStore.getState().signIn(key.id)
          const error = useCodexWebStore.getState().errors[key.id]
          return error ? failed(`chatgpt.com: ${error}`) : OK
        }
        // #439: an in-app pane, when Settings chose one (or, until it has, the
        // account's own choice from before that was one for every account)
        // and a session can host it; else the sign-in window.
        let note: string | undefined
        const legacyPane = src().data.profiles.webSignInMode?.[key.id] === 'internal-pane'
        if (resolveSignInOpenTarget(useSettingsStore.getState().settings, legacyPane) === 'pane') {
          const host = paneHostSession()
          if (host) {
            window.dispatchEvent(new CustomEvent('app:openAccountPane', { detail: { sessionId: host, profileId: key.id } }))
            return { ok: true, note: PANE_SIGN_IN_NOTE }
          }
          note = PANE_FALLBACK_NOTE
        }
        // Main runs the sign-in for as long as the person takes: the line
        // says what it is doing, with Cancel, until it ends. Main runs one
        // at a time; ending this one never stops following another's.
        src().trackWebSignIn(key.id)
        let r: Awaited<ReturnType<typeof window.electronAPI.accountWeb.signIn>>
        try { r = await window.electronAPI.accountWeb.signIn(key.id) } finally { src().clearWebSignIn(key.id) }
        await refreshWeb(key)
        if (!r.ok) return failed(r.error)
        if (r.state?.phase === 'failed') return failed(r.state.error ?? 'Sign-in failed.')
        const notice = typeof r.state?.notice === 'string' && r.state.notice ? r.state.notice : note
        return notice ? { ok: true, note: notice } : OK
      }),

      webCancel: (key) => {
        if (key.source === 'registry') { void useCodexWebStore.getState().cancel(key.id); return }
        void Promise.resolve().then(() => window.electronAPI.accountWeb.cancel(key.id)).catch(() => { /* the run ends on its own */ })
      },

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

      openTokenomics: () => navRef.current.toTokenomics(),
      openAccountsSettings: () => { window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab: 'accounts' } })) },
      goToSession: (sessionId) => { goToSession(sessionId) },
      resolveConflict: (c, keep) => guard(async () => {
        const r = await providerAccountActions.resolveConflict({ identityId: c.identityId, field: c.field, providerId: c.providerId, legacyId: c.legacyId, keep })
        return r.ok ? OK : failed(r.message)
      }),
      reload,
    }
  }, [addProfile, reauth])

  return { actions, dialog, closeDialog, openDialog: setDialog }
}
