// What the Accounts page asks for, bound to the app.
// Each action calls the bridge or store the Settings, Accounts rows and the
// Account usage page called before, with the same words on a refusal; none is
// new. A profile's actions (Claude Code's own account profiles) go through
// accountProfiles and accountWeb; a registry account's (Codex's) through the
// provider registry's actions and the codexWeb store. The two dialogs a
// registry account's actions open (Add account, Sign in again) are state
// here, drawn by AccountsRoute.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ACCOUNT_VIEWS_MAX, type AccountView as SavedView } from '../../../shared/account-views'
import { canonicaliseEmail } from '../../../shared/account-chip-color'
import { isAuthBrowser, type AuthBrowser, type CliAuthMethod } from '../../../shared/account-web-session'
import { defaultAccountName, type AccountDashboardFields } from '../../../shared/account-types'
import type { AccountView, AccountsResult, AccountsSnapshot, IdentityView, PendingSetupView, ProviderId, SignInMethod } from '../../../shared/providers'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import type { UsageSignInProblem } from '../../../shared/usage-types'
import { useAddAccount } from '../../hooks/useAddAccount'
import { useReauthAccount } from '../../hooks/useReauthAccount'
import { paneHostForAccount, resolveSignInOpenTarget } from '../../lib/claude-web-targets'
import { goToSession } from '../../lib/goToSession'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useCodexWebStore } from '../../stores/codexWebStore'
import {
  accountFailureText, accountForLegacyId, blockerSessions, identityOf, managedListProviders, providerAccountActions, selectProviderAccounts,
  sessionTitle, signInCheckText, unnamedHolders, useProviderAccountsStore,
} from '../../stores/providerAccountsStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { useSessionStore } from '../../stores/sessionStore'
import { machineLabel } from '../../utils/hostAccounts'
import { openHostSignInTab } from '../../utils/hostSignIn'
import { useSettingsStore } from '../../stores/settingsStore'
import { formatSpawnError } from '../../utils/sessionLaunch'
import { accountsBridge } from './accountsApi'
import { firstUnusedColour } from './dashboard'
import type { AccountsPageSource } from './useAccountsPageData'
import { PROFILES_PROVIDER } from './ledger'
import type { AccountKey, AccountsPageActions, ActionResult, AddChoice, HoldingTab } from './model'
import {
  checkedWords, DID_NOT_WORK, maxViews, NOT_ADDED, NO_COLOUR_YET, NO_NAME_YET, NO_THROWAWAY_HERE, noSshConfigFor, notAddedBecause, NOT_REMOVED, PANE_OPENED, PANE_OPENED_TITLE,
  SIGN_IN_FAILED, VIEW_NOT_DELETED, VIEW_NOT_SAVED, WINDOW_OPENED, WINDOW_OPENED_TITLE,
  NOT_READ, REFRESH_PAUSED, REFRESH_TOO_SOON, SIGN_IN_LAPSED,
} from './words'
import type { UsageRefreshResult } from '../../../shared/usage-types'
import { askKeyStore } from '../../lib/key-store'
import { closedSentence } from '../../../shared/browser-store'

/** What the route draws over the page: a registry provider's Add account, or
 *  a registry account's Sign in again. */
export type AccountsDialog =
  | { kind: 'add'; providerId: ProviderId; resume?: PendingSetupView; initialMethod?: SignInMethod }
  | { kind: 'sign-in-again'; accountId: string }

export interface AccountsNavigation {
  /** Show the sessions view (a sign-in tab was opened there). */
  toSessions: () => void
  toTokenomics: () => void
  /** Show a machine on the Machines page (null: This computer). Absent
   *  where the app gives the page no way to: no machine's name is then a
   *  button (actions.openMachine is absent too). */
  toMachine?: (did: string | null) => void
}

/** What a profile's sign-in in an in-app pane says once it has opened
 *  there (review F3: a state, its sentence the hover). */
export const PANE_SIGN_IN_NOTE = PANE_OPENED
/** The window was used because no session could host the pane. */
export const PANE_FALLBACK_NOTE = WINDOW_OPENED

const OK: ActionResult = { ok: true }
const failed = (message: string): ActionResult => ({ ok: false, message })

/** What a Refresh came to, as the page says it: OK when there is a reading
 *  (or the account no longer needs one); else why not, in a few words. */
export function refreshAnswer(r: UsageRefreshResult | null): ActionResult {
  if (!r) return failed(DID_NOT_WORK)
  if (r.ok === false) return failed(r.error || DID_NOT_WORK)
  switch (r.outcome) {
    case 'read':
    case 'not-in-state': return OK
    case 'sign-in-lapsed': return failed(SIGN_IN_LAPSED)
    case 'too-soon': return failed(REFRESH_TOO_SOON)
    case 'paused': return failed(REFRESH_PAUSED)
    default: return failed(NOT_READ)
  }
}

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

/** A colour chosen in the bar's add mode for a new Claude Code account,
 *  kept until its sign-in gives it an email (its colour is keyed by it) or
 *  the registry mirrors it with an identity. Lost with the window: the bar
 *  names a colour the account then shows only once it is signed in. */
const pendingColours = new Map<string, IdentityColorKey>()

/** The bar's choices for an account a provider's own sign-in is adding
 *  (AddProviderAccountDialog, which asks for a name and a colour again, or
 *  links the account into an identity that is there): applied to the
 *  account it adds (the one of that provider not there before), and only
 *  where the dialog left its own defaults. `identities`: the identities there
 *  before, so an account linked into one of them is left as the dialog made
 *  it. `dialogColour`: the colour the dialog picks first (the same rule as
 *  the bar's: the first no identity uses). */
interface PendingAdd {
  providerId: ProviderId
  choice: AddChoice
  before: ReadonlySet<string>
  identities: ReadonlySet<string>
  dialogColour: IdentityColorKey
  /** The page's own step for an account that is there (AccountsPageActions.addWith). */
  onAdded?: () => void
}

/** Whether the dialog left the added account's name at its default: none,
 *  main's default for it (the provider's name and the next number, given
 *  when the name step was left empty), or marked as the default by main. */
function nameLeftDefault(snap: AccountsSnapshot, added: AccountView, identity: IdentityView): boolean {
  if ((added as AccountView & AccountDashboardFields).nameIsDefault === true) return true
  const name = identity.friendlyName?.trim() ?? ''
  if (!name) return true
  const provider = snap.providers.find((p) => p.providerId === added.providerId)
  if (!provider) return false
  const others = snap.accounts
    .filter((a) => a.providerId === added.providerId && a.id !== added.id)
    .map((a) => snap.identities.find((i) => i.id === a.identityId)?.friendlyName ?? '')
  return name === defaultAccountName(provider.displayName, others)
}

/** What the bar's choices change on the identity a provider's own sign-in
 *  made for the added account: the name, unless the bar's is its own default
 *  or the dialog was given one; the colour, unless the dialog was given one.
 *  Null when there is nothing to change, or when the account was linked into
 *  an identity that was there before (that identity is never renamed or
 *  recoloured by an add). */
export function addedIdentityPatch(
  snap: AccountsSnapshot,
  added: AccountView,
  pending: Pick<PendingAdd, 'choice' | 'identities' | 'dialogColour'>,
): { identityId: string; friendlyName?: string; colourKey?: IdentityColorKey } | null {
  const identity = identityOf(snap, added)
  if (!identity || pending.identities.has(identity.id)) return null
  const patch: { identityId: string; friendlyName?: string; colourKey?: IdentityColorKey } = { identityId: identity.id }
  const name = pending.choice.name.trim()
  if (name && !pending.choice.nameIsDefault && name !== identity.friendlyName && nameLeftDefault(snap, added, identity)) patch.friendlyName = name
  if (identity.colourKey === pending.dialogColour && pending.choice.colourKey !== identity.colourKey) patch.colourKey = pending.choice.colourKey
  return patch.friendlyName !== undefined || patch.colourKey !== undefined ? patch : null
}

/** How long the bar's choices wait for the added account once its sign-in closes. */
const PENDING_ADD_GRACE_MS = 10_000

/** Mirror an identity colour to the email-keyed setting the chips read. */
async function mirrorColour(email: string | null | undefined, colourKey: IdentityColorKey): Promise<void> {
  if (!email) return
  const overrides = useSettingsStore.getState().settings.accountColourOverrides
  const k = canonicaliseEmail(email)
  if (overrides?.[k] === colourKey) return
  await useSettingsStore.getState().updateSettings({ accountColourOverrides: { ...(overrides ?? {}), [k]: colourKey } })
}

/** An account's throwaway mark, written through main. Null, or its reason. */
async function writeThrowaway(key: Pick<AccountKey, 'source' | 'id'>, on: boolean, until?: string): Promise<string | null> {
  const api = accountsBridge()
  if (!api) return NO_THROWAWAY_HERE
  const r = await api.setThrowaway(on
    ? { source: key.source, id: key.id, throwaway: true, ...(until ? { throwawayUntil: until } : {}) }
    : { source: key.source, id: key.id, throwaway: false })
  return r.ok ? null : r.error
}

export function useAccountsPageActions(source: AccountsPageSource, nav: AccountsNavigation): { actions: AccountsPageActions; dialog: AccountsDialog | null; closeDialog: (which?: AccountsDialog) => void; openDialog: (d: AccountsDialog) => void } {
  const addProfile = useAddAccount()
  const reauth = useReauthAccount()
  const [dialog, setDialog] = useState<AccountsDialog | null>(null)
  const pendingAdd = useRef<PendingAdd | null>(null)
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
  // Whether the app can show a machine: decides whether the actions carry
  // openMachine at all, so the page never draws an Open that does nothing.
  const canOpenMachine = !!nav.toMachine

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
      try { return await op() } catch { return failed(DID_NOT_WORK) }
    }

    return {
      setContext: (context) => { void useSettingsStore.getState().updateSettings({ accountContext: context }) },

      saveView: async (view: SavedView) => {
        const views = src().data.views ?? []
        const at = views.findIndex((v) => v.id === view.id)
        if (at < 0 && views.length >= ACCOUNT_VIEWS_MAX) return maxViews(ACCOUNT_VIEWS_MAX)
        const next = at < 0 ? [...views, view] : views.map((v, i) => (i === at ? view : v))
        try { await useSettingsStore.getState().updateSettings({ accountViews: next }) } catch { return VIEW_NOT_SAVED }
        return null
      },

      deleteView: async (id) => {
        const views = src().data.views ?? []
        try { await useSettingsStore.getState().updateSettings({ accountViews: views.filter((v) => v.id !== id) }) } catch { return VIEW_NOT_DELETED }
        return null
      },

      setThrowaway: async (key, on, until) => {
        try {
          const why = await writeThrowaway(key, on, until)
          if (why) return why
          if (key.source === 'profile') await listChanged()
          else await useProviderAccountsStore.getState().hydrate()
          return null
        } catch { return DID_NOT_WORK }
      },

      addWith: async (providerId, choice, onAdded) => {
        if (managedListProviders(snapshot()).some((p) => p.providerId === providerId)) {
          // The provider's own sign-in, with its key-safe path
          // (AddProviderAccountDialog): the bar's throwaway mark goes to the
          // account it adds, and its name and colour where the dialog left
          // its own defaults (addedIdentityPatch).
          const snap = snapshot()
          pendingAdd.current = {
            providerId,
            choice,
            before: new Set(selectProviderAccounts(snap, providerId).map((a) => a.id)),
            identities: new Set((snap?.identities ?? []).map((i) => i.id)),
            dialogColour: firstUnusedColour(new Set((snap?.identities ?? []).map((i) => i.colourKey))),
            onAdded,
          }
          setDialog({ kind: 'add', providerId })
          return null
        }
        // A Claude Code profile: made with its name, then its sign-in tab.
        // The bar's own default is left to main, which gives the account
        // the default name and marks it as one (account-profiles.ts
        // withDefaultName), so the details bar can ask for a better name.
        let id: string
        try {
          id = (await addProfile(choice.nameIsDefault ? undefined : choice.name)).profile.id
        } catch (err) {
          // The reason the system gave, which the panel draws as data
          // after its own "Not added".
          return formatSpawnError(err) || NOT_ADDED
        }
        pendingColours.set(id, choice.colourKey)
        if (choice.throwaway) await writeThrowaway({ source: 'profile', id }, true, choice.until).catch(() => null)
        await listChanged().catch(() => {})
        onAdded?.()
        navRef.current.toSessions()
        return null
      },

      addAccount: (providerId) => {
        if (managedListProviders(snapshot()).some((p) => p.providerId === providerId)) { setDialog({ kind: 'add', providerId }); return }
        // A profile: a new one and its sign-in tab; main's refusal is said
        // as Settings said it, and the page stays where it is.
        void (async () => {
          try {
            await addProfile()
          } catch (err) {
            window.alert(notAddedBecause(formatSpawnError(err)))
            return
          }
          navRef.current.toSessions()
        })()
      },

      refreshUsage: (key) => guard(async () => refreshAnswer(await src().refreshUsage(key))),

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
            const message = res.error || DID_NOT_WORK
            return res.code === 'in-use' ? refusedFor(message, holders(res.sessions)) : failed(message)
          }
          await listChanged()
          return OK
        }
        const r = await providerAccountActions.setLifecycle({ accountId: key.id, lifecycle: active ? 'active' : 'inactive' })
        return fromRegistry(r, registryOf(key), !active)
      }),

      rename: async (key, name) => {
        // Through the identity when the account has one: the registry's
        // name, written through to a mirrored profile.
        const a = registryOf(key)
        const identity = a ? identityOf(snapshot(), a) : undefined
        if (identity) {
          const r = await providerAccountActions.updateIdentity({ identityId: identity.id, friendlyName: name || null })
          if (!r.ok) return r.message
          if (key.source === 'profile') await useAccountProfilesStore.getState().hydrate()
          return null
        }
        if (key.source === 'registry') return NO_NAME_YET
        const res = await window.electronAPI.accountProfiles.rename(key.id, name)
        // Nothing changed on a refusal: the editor shows main's reason.
        if (res && res.ok === false) return res.error || DID_NOT_WORK
        await listChanged()
        return null
      },

      recolour: async (key, colourKey: IdentityColorKey) => {
        const a = registryOf(key)
        const identity = a ? identityOf(snapshot(), a) : undefined
        if (identity) {
          const r = await providerAccountActions.updateIdentity({ identityId: identity.id, colourKey })
          if (!r.ok) return r.message
          // A mirrored profile's chips read the email-keyed setting too.
          if (key.source === 'profile') await mirrorColour(profileOf(key.id)?.accountEmail, colourKey)
          return null
        }
        if (key.source === 'registry') return NO_COLOUR_YET
        const email = profileOf(key.id)?.accountEmail
        // No email yet (its sign-in is not done): kept until it has one.
        if (!email) { pendingColours.set(key.id, colourKey); return null }
        await mirrorColour(email, colourKey)
        return null
      },

      makeReviewer: (key) => guard(async () => {
        const a = registryOf(key)
        if (!a) return OK
        return fromRegistry(await providerAccountActions.setReviewerDefault({ providerId: a.providerId, accountId: a.id }), a)
      }),

      setSettingsChoice: (key, choice, on) => guard(async () => {
        const a = registryOf(key)
        if (!a) return OK
        return fromRegistry(await providerAccountActions.setSettingsChoice({ accountId: a.id, choice, on }), a)
      }),

      makeDefault: (key) => guard(async () => fromRegistry(await providerAccountActions.setDefault(key.id), registryOf(key))),

      checkSignIn: (key) => guard(async () => {
        const r = await providerAccountActions.checkSignIn(key.id)
        // The answer in a word or two; the store's sentence
        // ("Checked just now: signed in.") is its hover.
        return r.ok ? { ok: true, note: checkedWords(r.state), title: signInCheckText(r.state), checked: r.state } : fromRegistry(r, registryOf(key))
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
            const message = res?.error || NOT_REMOVED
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
        // The account's store opens only once this computer's key store has answered.
        const stands = await askKeyStore(key.source === 'registry' ? { accountId: key.id } : { profileId: key.id })
        if (stands !== 'open') return { ok: true, note: closedSentence(stands) }
        if (key.source === 'registry') {
          await useCodexWebStore.getState().signIn(key.id)
          const error = useCodexWebStore.getState().errors[key.id]
          return error ? failed(`chatgpt.com: ${error}`) : OK
        }
        // #439: an in-app pane, when Settings chose one (or, until it has, the
        // account's own choice from before that was one for every account)
        // and a session on this account can host it; else the sign-in window.
        let note: string | undefined
        const legacyPane = src().data.profiles.webSignInMode?.[key.id] === 'internal-pane'
        if (resolveSignInOpenTarget(useSettingsStore.getState().settings, legacyPane) === 'pane') {
          const host = paneHostForAccount(key.id)
          if (host) {
            window.dispatchEvent(new CustomEvent('app:openAccountPane', { detail: { sessionId: host, profileId: key.id } }))
            return { ok: true, note: PANE_SIGN_IN_NOTE, title: PANE_OPENED_TITLE }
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
        if (r.state?.phase === 'failed') return failed(r.state.error ?? SIGN_IN_FAILED)
        // A sign-in makes an inactive account active (#910).
        if (profileOf(key.id)?.active === false) await listChanged()
        const notice = typeof r.state?.notice === 'string' && r.state.notice ? r.state.notice : note
        if (!notice) return OK
        return notice === PANE_FALLBACK_NOTE ? { ok: true, note: notice, title: WINDOW_OPENED_TITLE } : { ok: true, note: notice }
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
        const stands = await askKeyStore({ profileId: key.id })
        if (stands !== 'open') return { ok: true, note: closedSentence(stands) }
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
      // 2.1.3-beta.32 (#540, D37, D54): the Machines row's menu. Sign in opens
      // today's sign-in tab there; Adopt asks the store, and the app root's
      // host (HostSignInNotice) asks the question and runs it. Never a new
      // call to main.
      signInOnMachine: (key, did) => {
        const m = useHostAccountsStore.getState().machines.find((x) => x.did === did)
        if (!m) return null
        const r = key.source === 'profile' ? openHostSignInTab(m, key.id) : openHostSignInTab(m, key.id, key.providerId)
        // Its one refusal: no saved SSH config reaches the machine (D57: the
        // code's short line; the whole reason is its hover).
        return r.ok ? null : { text: noSshConfigFor(machineLabel(m)), title: r.why }
      },
      adoptOnMachine: (key, did) => {
        const m = useHostAccountsStore.getState().machines.find((x) => x.did === did)
        if (!m) return
        useHostAccountsStore.getState().askAdopt({ did: m.did, machineName: machineLabel(m), profileIds: [key.id] })
      },
      ...(canOpenMachine ? { openMachine: (did: string | null) => { navRef.current.toMachine?.(did) } } : {}),
    }
  }, [addProfile, reauth, canOpenMachine])

  // The bar's choices reach the account a provider's own sign-in added.
  const snap = useProviderAccountsStore((s) => s.snapshot)
  useEffect(() => {
    const p = pendingAdd.current
    if (!p || !snap) return
    const added = selectProviderAccounts(snap, p.providerId).find((a) => !p.before.has(a.id))
    if (!added) return
    pendingAdd.current = null
    p.onAdded?.()
    void (async () => {
      const patch = addedIdentityPatch(snap, added, p)
      if (patch) await providerAccountActions.updateIdentity(patch).catch(() => null)
      if (p.choice.throwaway) await writeThrowaway({ source: 'registry', id: added.id }, true, p.choice.until).catch(() => null)
      await useProviderAccountsStore.getState().hydrate().catch(() => {})
    })()
  }, [snap])
  // A sign-in left without adding an account: its choices are forgotten
  // (after a moment, for the list's answer to the account it did add).
  useEffect(() => {
    if (dialog || !pendingAdd.current) return
    const t = setTimeout(() => { pendingAdd.current = null }, PENDING_ADD_GRACE_MS)
    return () => clearTimeout(t)
  }, [dialog])
  // A new Claude Code account's colour, once its sign-in gives it an email.
  const profiles = source.data.profiles.list
  useEffect(() => {
    if (!profiles || pendingColours.size === 0) return
    for (const p of profiles) {
      const colour = pendingColours.get(p.id)
      if (!colour || !p.accountEmail) continue
      pendingColours.delete(p.id)
      void mirrorColour(p.accountEmail, colour).catch(() => {})
    }
  }, [profiles])

  return { actions, dialog, closeDialog, openDialog: setDialog }
}
