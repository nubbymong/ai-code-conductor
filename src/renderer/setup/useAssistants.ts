// What the setup's page of assistants knows and does, for every package of the snapshot (2.1.3-beta.45). It lives with
// the setup, not with the page, so an install or a sign-in goes on while another page shows. Everything that runs, runs
// through main's own doors (the first setup's channels and the provider accounts'), and nothing is told that main did
// not answer.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AccountsResult, InstallRecipeView, KnownAuthState, PathHintView, ProviderId, ProviderInstallationView, SignInMethod } from '../../shared/providers'
import type { AssistantRunOutcome, SignedInAs } from '../../shared/first-setup'
import {
  accountDisplayName, newerInstallation, providerAccountActions, providerView, selectProviderAccounts, useProviderAccountsStore,
} from '../stores/providerAccountsStore'
import { switchAssistant } from '../onboarding/save-provider-choice'
import { rowView, type AccountFact, type RowDo, type RowFacts, type RowView } from './assistant-row'
import { accountSignedIn, signedInAccount, takenBack, type SignedInHere } from './session-account'

/** The most output of one run that is kept. */
const LINES_KEPT = 40
/** The address a sign-in's program printed, for a computer whose browser did not open. */
const ADDRESS = /https:\/\/[^\s"'<>]+/g

interface Local {
  looked: boolean
  /** The last look did not answer at all. */
  lookFailed?: boolean
  answer?: ProviderInstallationView
  pathHint?: PathHintView
  recipes?: InstallRecipeView[]
  run: RowFacts['run']
  ran: RowFacts['ran']
  lines: string[]
  adding: boolean
  signing: boolean
  signInLines: string[]
  signInEnded: boolean
  /** The person pressed Sign in. */
  signAsked?: boolean
  signedIn?: SignedInHere
  /** The accounts whose state was asked of the program, once each. */
  asked: string[]
  asking: number
  problem?: string
}

const EMPTY: Local = { looked: false, run: null, ran: null, lines: [], adding: false, signing: false, signInLines: [], signInEnded: false, asked: [], asking: 0 }

export interface AssistantRowModel {
  id: ProviderId
  name: string
  /** Who makes it, from its own install recipes. */
  publisher?: string
  view: RowView
  /** Who is signed in, where the app knows it: the first page shows that alone. */
  signedInAs: string | null
  /** The account of the app's list that is named, and that a first session starts on. */
  accountId?: string
  /** Whether it is switched on. */
  on: boolean
  /** Its program is there and older than this app runs. */
  tooOld: boolean
  /** Its last look did not answer at all. */
  lookFailed?: boolean
}

export interface Assistants {
  rows: AssistantRowModel[]
  /** The assistants that are installed, supported and signed in. */
  ready: ProviderId[]
  /** Every assistant's look, and any check of its accounts, has answered. */
  answered: boolean
  /** An add-account dialog asked for by another way to sign in. */
  dialog: { provider: ProviderInstallationView; method: SignInMethod } | null
  closeDialog: () => void
  press: (id: ProviderId, what: RowDo) => void
  stop: (id: ProviderId) => void
  way: (id: ProviderId, method: SignInMethod) => void
}

const api = () => window.electronAPI.firstSetup

const DID_NOT_WORK = 'That did not work; try again.'
const runnable = (recipes: InstallRecipeView[] | undefined, purpose: 'install' | 'update') => recipes?.find((r) => r.purpose === purpose && r.runLine !== undefined && !r.needsNode)

/** The accounts of an assistant whose sign-in nobody has read: what is asked of its program, once each. */
const unreadAccounts = (snapshot: ReturnType<typeof useProviderAccountsStore.getState>['snapshot'], id: ProviderId) =>
  selectProviderAccounts(snapshot, id).filter((a) => a.lifecycle === 'active' && !a.external && !a.unverified && a.lastKnownAuthState === 'unknown')

/** Whether main will run a check of this assistant's accounts: only one that is switched on. */
const switchedOn = (snapshot: ReturnType<typeof useProviderAccountsStore.getState>['snapshot'], id: ProviderId) => providerView(snapshot, id)?.preference === 'on'

/** Whether this page's own look has answered that the assistant's program is there and one the app runs: only then is
 *  anything asked of it. */
function programThere(snapshot: ReturnType<typeof useProviderAccountsStore.getState>['snapshot'], id: ProviderId, local: Local): boolean {
  if (!local.looked) return false
  const v = newerInstallation(providerView(snapshot, id), local.answer)
  return v?.discoveryState === 'found' && (v.compatibility === 'supported' || v.compatibility === 'too-new')
}

function accountOf(snapshot: ReturnType<typeof useProviderAccountsStore.getState>['snapshot'], id: ProviderId, local: Local): { fact: AccountFact; accountId?: string } {
  const said = local.signedIn && !takenBack(snapshot, local.signedIn) ? local.signedIn : undefined
  const yes = signedInAccount(snapshot, id)
  if (yes) {
    // The one signed in here is named as its sign-in named it (an account that was not read stays not checked).
    const name = said && yes.id === said.accountId ? (said.who.checked ? said.who.name : yes.providerLabel?.trim() || null) : yes.providerLabel?.trim() || accountDisplayName(snapshot, yes)
    return { fact: { kind: 'signed-in', name }, accountId: yes.id }
  }
  if (said) return { fact: { kind: 'signed-in', name: said.who.checked ? said.who.name : null }, accountId: said.accountId }
  const mine = selectProviderAccounts(snapshot, id).filter((a) => a.lifecycle === 'active' && !a.external && !a.unverified && a.operationalState !== 'blocked')
  const unknown = mine.filter((a) => a.lastKnownAuthState === 'unknown')
  const unread = unknown.some((a) => !local.asked.includes(a.id))
  if (local.asking > 0 || (unread && switchedOn(snapshot, id))) return { fact: { kind: 'checking' } }
  return { fact: { kind: unread ? 'unread' : unknown.length > 0 ? 'untold' : 'none' } }
}

/** `prepare` runs once for each assistant before its first look: a look at one that is not switched on is refused. */
export function useAssistants(prepare?: (id: ProviderId) => Promise<void>): Assistants {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const ids = useMemo(() => (snapshot?.providers ?? []).map((p) => p.providerId), [snapshot])
  const [locals, setLocals] = useState<Partial<Record<ProviderId, Local>>>({})
  const [wanted, setWanted] = useState<{ id: ProviderId; method: SignInMethod } | null>(null)
  const localsRef = useRef(locals)
  localsRef.current = locals
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const patch = useCallback((id: ProviderId, change: Partial<Local> | ((l: Local) => Partial<Local>)) => {
    if (!mounted.current) return
    setLocals((prev) => {
      const now = prev[id] ?? EMPTY
      return { ...prev, [id]: { ...now, ...(typeof change === 'function' ? change(now) : change) } }
    })
  }, [])

  /** Looks for the program (main reads PATH again first) and for the lines the app may run. */
  const look = useCallback(async (id: ProviderId) => {
    const r = await providerAccountActions.discover(id)
    patch(id, r.ok ? { looked: true, lookFailed: false, answer: r.installation, pathHint: r.pathHint } : { looked: true, lookFailed: true, pathHint: undefined, problem: r.message })
    const recipes = await providerAccountActions.installRecipes(id)
    if (recipes) patch(id, { recipes })
  }, [patch])

  useEffect(() => { void useProviderAccountsStore.getState().hydrate() }, [])

  /** The checks of accounts that are under way or done: one for each account. */
  const askedRef = useRef(new Map<string, Promise<AccountsResult<{ state: KnownAuthState }>>>())
  /** Asks an account of its program, or answers the check already made of it. */
  const askAccount = useCallback((id: ProviderId, accountId: string) => {
    const known = askedRef.current.get(accountId)
    if (known) return known
    patch(id, (l) => ({ asked: [...l.asked, accountId], asking: l.asking + 1 }))
    // Main pushes the new state after it answers, so the list is read again before the row stops saying it is being
    // looked at: a signed-in account is never shown as signed out in between.
    const check = providerAccountActions.checkSignIn(accountId)
      .then(async (r) => { await useProviderAccountsStore.getState().hydrate(); return r })
      .finally(() => patch(id, (l) => ({ asking: Math.max(0, l.asking - 1) })))
    askedRef.current.set(accountId, check)
    return check
  }, [patch])
  /** An install, an update or a PATH change that worked: what the program could not be asked before is asked again. */
  const askAgain = useCallback((id: ProviderId) => {
    for (const a of selectProviderAccounts(useProviderAccountsStore.getState().snapshot, id)) askedRef.current.delete(a.id)
    patch(id, { asked: [] })
  }, [patch])

  const started = useRef(new Set<ProviderId>())
  const prepareRef = useRef(prepare)
  prepareRef.current = prepare
  useEffect(() => {
    for (const id of ids) {
      if (started.current.has(id)) continue
      started.current.add(id)
      void Promise.resolve(prepareRef.current?.(id)).catch(() => undefined).then(() => look(id))
    }
  }, [ids, look])

  useEffect(() => {
    const offLine = api().onRunLine(({ providerId, line }) => patch(providerId, (l) => ({ lines: [...l.lines, line].slice(-LINES_KEPT) })))
    const offEnded = api().onRunEnded(({ providerId, outcome }: { providerId: ProviderId; outcome: AssistantRunOutcome }) => {
      patch(providerId, (l) => ({ run: null, ran: outcome === 'stopped' || !l.run ? null : { purpose: l.run.purpose, outcome } }))
      if (outcome === 'installed') askAgain(providerId)
      void look(providerId)
    })
    const offSignIn = api().onSignInLine(({ providerId, line }) => {
      const found = line.match(ADDRESS)
      if (found) patch(providerId, (l) => ({ signInLines: [...new Set([...l.signInLines, ...found])].slice(-3) }))
    })
    return () => { offLine(); offEnded(); offSignIn() }
  }, [patch, look, askAgain])

  // An account the list holds and whose state nobody has read yet: asked once, so a signed-in one is shown as ready.
  // One of an assistant that is off is asked once it is switched on.
  useEffect(() => {
    for (const id of ids) {
      const local = locals[id] ?? EMPTY
      if (!switchedOn(snapshot, id) || !programThere(snapshot, id, local)) continue
      for (const a of unreadAccounts(snapshot, id)) {
        if (!local.asked.includes(a.id)) void askAccount(id, a.id)
      }
    }
  }, [ids, snapshot, locals, askAccount])

  const facts = (id: ProviderId): RowFacts => {
    const l = locals[id] ?? EMPTY
    const installation = newerInstallation(providerView(snapshot, id), l.answer)
    return {
      name: installation?.displayName ?? id,
      installation,
      looked: l.looked,
      pathHint: l.pathHint,
      recipe: runnable(l.recipes, 'install'),
      updateRecipe: runnable(l.recipes, 'update'),
      run: l.run,
      ran: l.ran,
      lines: l.lines,
      adding: l.adding,
      signAsked: l.signAsked,
      signing: l.signing,
      signInLines: l.signInLines,
      signInEnded: l.signInEnded,
      account: accountOf(snapshot, id, l).fact,
      problem: l.problem,
      windows: window.electronPlatform === 'win32',
    }
  }

  const rows: AssistantRowModel[] = ids.map((id) => {
    const f = facts(id)
    return { id, name: f.name, publisher: locals[id]?.recipes?.[0]?.publisher, view: rowView(f), signedInAs: f.account.kind === 'signed-in' ? f.account.name : null, accountId: accountOf(snapshot, id, locals[id] ?? EMPTY).accountId, on: switchedOn(snapshot, id), tooOld: f.installation?.compatibility === 'too-old', lookFailed: locals[id]?.lookFailed }
  })
  const factsRef = useRef(facts)
  factsRef.current = facts

  /** The package's yes, saved before anything of it runs. */
  const switchOn = useCallback(async (id: ProviderId) => {
    const r = await switchAssistant(id, true)
    if (!r.ok) patch(id, { problem: r.message })
    return r.ok
  }, [patch])

  /** The list as it is once a sign-in has ended, and the account it signed in; one whose state the list does not hold as
   *  signed in is asked once. */
  const readSignedIn = useCallback(async (id: ProviderId, who: SignedInAs): Promise<SignedInHere> => {
    const read = () => useProviderAccountsStore.getState()
    await read().hydrate()
    let account = accountSignedIn(read().snapshot, id, who)
    if (account && account.lastKnownAuthState !== 'signed-in') {
      await providerAccountActions.checkSignIn(account.id)
      await read().hydrate()
      account = accountSignedIn(read().snapshot, id, who) ?? account
    }
    return { who, accountId: account?.id, state: account?.lastKnownAuthState, revision: read().snapshot?.revision ?? 0 }
  }, [])

  const signIn = useCallback(async (id: ProviderId) => {
    // Accounts nobody has read (an assistant that is off is never asked) are read before anything is signed in.
    const never = unreadAccounts(useProviderAccountsStore.getState().snapshot, id).filter((a) => !askedRef.current.has(a.id))
    patch(id, { problem: undefined, signAsked: true })
    if (!(await switchOn(id))) return
    if (never.length > 0) {
      const answers = await Promise.all(never.map((a) => askAccount(id, a.id)))
      if (!mounted.current || signedInAccount(useProviderAccountsStore.getState().snapshot, id)) return
      // Only a check that says it is not signed in starts a sign-in: one that could not tell leaves the row, with why.
      const untold = answers.find((r) => !r.ok || (r.state !== 'signed-out' && r.state !== 'expired'))
      if (untold) { if (!untold.ok) patch(id, { problem: untold.message }); return }
    }
    patch(id, { signing: true, signInLines: [], signInEnded: false, problem: undefined })
    try {
      const r = await api().signIn(id)
      if (!r.ok) {
        // The app already holds an account of this assistant: it is signed in the way Settings adds one.
        if (r.code === 'already-signed-in') { patch(id, { signing: false }); setWanted({ id, method: 'browser' }); return }
        patch(id, { signing: false, signInEnded: true, problem: r.message })
        return
      }
      if (r.signIn.outcome !== 'signed-in') { patch(id, { signing: false, signInEnded: true }); return }
      const signedIn = await readSignedIn(id, r.signIn.who)
      patch(id, { signing: false, signedIn })
    } catch {
      patch(id, { signing: false, signInEnded: true, problem: DID_NOT_WORK })
    }
  }, [patch, switchOn, askAccount, readSignedIn])

  const run = useCallback(async (id: ProviderId, purpose: 'install' | 'update') => {
    const f = factsRef.current(id)
    const recipe = purpose === 'update' ? f.updateRecipe : f.recipe
    if (!recipe || !(await switchOn(id))) return
    patch(id, { run: { purpose }, ran: null, lines: [], problem: undefined })
    try {
      const r = await api().runInstaller({ providerId: id, recipeId: recipe.id, method: recipe.method })
      if (!r.started) patch(id, { run: null, problem: r.reason === 'busy' ? 'Another install is still running. Try again when it ends.' : 'That could not be started.' })
    } catch {
      patch(id, { run: null, problem: DID_NOT_WORK })
    }
  }, [patch, switchOn])

  const addPath = useCallback(async (id: ProviderId) => {
    if (!(await switchOn(id))) return
    patch(id, { adding: true, problem: undefined })
    const r = await providerAccountActions.addToPath(id)
    patch(id, r.ok ? { adding: false, looked: true, lookFailed: false, answer: r.installation, pathHint: r.pathHint } : { adding: false, problem: r.message })
    if (r.ok) { askAgain(id); void look(id) }
  }, [patch, look, switchOn, askAgain])

  /** The assistants whose press is being carried out, taken at the press itself: the row is busy before anything is
   *  awaited, so a second press starts nothing. */
  const pressed = useRef(new Set<ProviderId>())
  const press = useCallback((id: ProviderId, what: RowDo) => {
    if (what === 'look') { askAgain(id); patch(id, { looked: false, problem: undefined }); void look(id); return }
    if (pressed.current.has(id)) return
    pressed.current.add(id)
    const under = what === 'sign-in' ? signIn(id) : what === 'add-path' ? addPath(id) : run(id, what)
    void under.finally(() => pressed.current.delete(id))
  }, [signIn, addPath, run, look, patch, askAgain])

  const stop = useCallback((id: ProviderId) => {
    if (localsRef.current[id]?.signing) void api().cancelSignIn(id)
    else void api().stopRun()
  }, [])

  const way = useCallback((id: ProviderId, method: SignInMethod) => {
    void (async () => {
      if (localsRef.current[id]?.signing) await api().cancelSignIn(id)
      setWanted({ id, method })
    })()
  }, [])

  const wantedProvider = wanted ? providerView(snapshot, wanted.id) : undefined
  return {
    rows,
    ready: rows.filter((r) => r.view.state === 'ready').map((r) => r.id),
    answered: ids.length > 0 && rows.every((r) => locals[r.id]?.looked === true && (r.view.state !== 'looking' || locals[r.id]?.problem !== undefined)),
    dialog: wanted && wantedProvider ? { provider: wantedProvider, method: wanted.method } : null,
    closeDialog: useCallback(() => setWanted(null), []),
    press,
    stop,
    way,
  }
}
