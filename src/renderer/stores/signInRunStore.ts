// Every sign-in of an account that the app shows, from the press to its end: a
// run. Nothing of it is on screen here: a view reads a run and calls an action,
// and the words are the view's. A failure is kept as main answered it.
//
// A run has an id made when it starts. Every step after a wait checks that the
// run with that id is still there, still on the same attempt and not being
// ended. Cancel is the only thing that stops a running sign-in: a panel closed,
// a page left or another card chosen changes nothing here. One sign-in of a
// provider runs at a time, whatever its way, and no new one starts while a run
// of that provider is busy. An account signed in already may still be added
// (finish) beside the sign-in that runs.
//
// An add follows main's own steps: beginSetup reserves the account and its
// folder, signIn runs the provider's own sign-in there, completeSetup names it.
// Cancel of an add undoes the setup whatever the sign-in answered; a sign in
// again is never undone.
//
// THE KEY is never here. `sendKey` takes the field itself, reads and empties it
// in one step, sends it one way and hands the handle straight to the sign-in.
// Neither the key nor the handle is written to a run, a store or a log.

import { create } from 'zustand'
import type {
  AccountView, AccountsFailure, AccountsSnapshot, PendingSetupView, ProviderId, SignInAgainResult, SignInMethod, SignInOutputEvent, SignInPhase,
} from '../../shared/providers'
import { SIGN_IN_METHODS } from '../../shared/providers'
import { accountsBridge } from '../components/accounts/accountsApi'
import { DID_NOT_WORK, answerYesIfUnanswered, providerAccountActions, useProviderAccountsStore } from './providerAccountsStore'
import { appendSignInOutput } from './signInOutput'

/** `add`: a new account. `again`: an existing account, signed in again. */
export type SignInKind = 'add' | 'again'

/**
 * starting  the yes, the setup and the start of the sign-in
 * key       the key field is asked for
 * waiting   the sign-in runs and waits for the user
 * checking  main is finishing: a key sign-in, or the account being added
 * stopping  Cancel or Discard under way
 * moving    a sign in again carries the earlier conversations over
 * failed    it did not sign in
 * named     signed in, to be named before it is added
 * left      signed in again; some conversation files stayed behind
 * done      finished
 */
export type SignInRunState = 'starting' | 'key' | 'waiting' | 'checking' | 'stopping' | 'moving' | 'failed' | 'named' | 'left' | 'done'

const BUSY_STATES: readonly SignInRunState[] = ['starting', 'key', 'waiting', 'checking', 'stopping', 'moving']

/** Main's refusals of the key itself: the key is asked for again, not the sign-in failed. */
const KEY_TURNED_DOWN: readonly AccountsFailure['code'][] = ['secret-invalid', 'secret-unavailable']

/** A run that stops a second sign-in of its provider. */
export const signInRunBusy = (state: SignInRunState): boolean => BUSY_STATES.includes(state)

/** What the form asked, kept until main has taken it, also when it refuses. */
export interface SignInChoice {
  name: string
  colourKey: string
  throwaway: boolean
  /** A throwaway's day, YYYY-MM-DD, when one was entered. */
  until?: string
}

export interface SignInRun {
  readonly id: string
  readonly providerId: ProviderId
  readonly kind: SignInKind
  /** Null until beginSetup answers. */
  readonly accountId: string | null
  readonly method: SignInMethod
  readonly state: SignInRunState
  /** What the sign-in printed, the newest lines. */
  readonly lines: readonly string[]
  /** A step of the sign-in with no output of its own, when main says one. */
  readonly phase: SignInPhase | null
  /** Why it failed or a call was refused, as main answered. Null: main gave no reason. */
  readonly why: AccountsFailure | null
  /** The key was read and did not reach the sign-in: it has to be typed again. */
  readonly keyGone: boolean
  /** Null where no name was asked: the run then ends in `named`. */
  readonly choice: SignInChoice | null
  /** `left`: how many earlier conversation files stayed behind. */
  readonly notCarriedOver: number
  /** A sign in again that main found to be another person: now an add. */
  readonly separate: boolean
  /** Then the account the sign in again asked for, which stays as it is. */
  readonly askedFor: string | null
  /** The account was added but its throwaway mark was not written: main's reason, when it gave one. */
  readonly markFailed: { why: string | null } | null
  /** Taken up from the list (the window was reloaded, or a setup left unfinished): no output of its own is coming. */
  readonly takenUp: boolean
  /** `checking` is the account being added, not a key being checked. */
  readonly adding: boolean
  /** Main would not remove the new account's setup, and `why` says so: the setup stays listed, and the run may be let go as it is. */
  readonly removeRefused?: boolean
  /** `named`: what is typed and picked in the naming step, not sent yet. */
  readonly naming?: { name?: string; colourKey?: string }
}

export type StartSignIn =
  | { kind: 'add'; providerId: ProviderId; method: SignInMethod; choice?: SignInChoice }
  /** `sameAccount` is the user's own answer that this is the same account as before. */
  | { kind: 'again'; providerId: ProviderId; accountId: string; method: SignInMethod; sameAccount: true }

/** Who is signing in, when a second sign-in of a provider is refused. */
export interface BusySignIn {
  /** Null when no run here holds it (main's snapshot says so). */
  runId: string | null
  accountId: string | null
}

export type StartAnswer = { ok: true; runId: string } | { ok: false; busy: BusySignIn }

interface SignInRunStore {
  runs: readonly SignInRun[]
  /** Starts a sign-in; refused while another of the same provider is busy. */
  start: (input: StartSignIn) => StartAnswer
  /** Takes up a setup, or a sign-in under way, that the snapshot shows and no
   *  run holds (after the window was reloaded, or a setup left unfinished).
   *  The run's id, or null when there is nothing to take up. */
  open: (accountId: string) => string | null
  /** The key step: the field itself, never its text. */
  sendKey: (runId: string, field: HTMLInputElement | null) => Promise<void>
  /** A key field shown for the run: emptied when the run leaves its key step or goes. */
  holdField: (runId: string, field: HTMLInputElement) => void
  /** A failed run again, the same way. False, with nothing done, when the run
   *  is not failed or is being ended; when another sign-in is busy; when the
   *  run's own sign-in has not ended (a Cancel main could not take); and for a
   *  sign in again taken up from the list, whose question is asked again by a
   *  new start. */
  retry: (runId: string) => boolean
  /** Keeps what is typed or picked in the naming step, so that the step shown again has it. */
  setNaming: (runId: string, part: { name?: string; colourKey?: string }) => void
  /** Adds the signed-in account of a `named` run. Taken once. */
  finish: (runId: string, choice?: SignInChoice) => Promise<void>
  /** Stops the run and undoes what it began. A second press joins the first. */
  cancel: (runId: string) => Promise<void>
  /** Removes a new account's setup that is not being signed in; kept, with main's reason, when that fails. */
  discard: (runId: string) => Promise<void>
  /** Forgets a finished run that holds nothing to lose. */
  dismiss: (runId: string) => void
}

/** What a run holds besides what a view reads: never in the store. */
interface Live {
  /** Bumped so that an earlier attempt's late answer changes nothing. */
  attempt: number
  /** A Cancel or Discard under way: the run's steps stop, and a second press joins it. */
  ending: Promise<void> | null
  /** The sign-in under way: Cancel waits for its answer. */
  op: Promise<unknown> | null
  /** The other calls Cancel waits for: a setup being made, a handle, the account being added. */
  pending: Set<Promise<unknown>>
  /** A key is being read: a second press does nothing. */
  keying: boolean
  /** Main took the new account: there is nothing to abandon. */
  completed: boolean
  /** Its account or setup has been in a snapshot: one gone after that is dropped. */
  seen: boolean
  /** Taken up from the snapshot: no answer of its own is coming. */
  adopted: boolean
  /** While beginSetup has not answered: the setups listed when it was asked. */
  listedBefore: Set<string> | null
  /** Signed in already: the run is only being added. */
  adding: boolean
  /** The setup main would not remove. */
  refused: string | null
  /** The key fields shown for this run, emptied when its key step ends: a page that is hidden does not hear that. */
  fields: Set<HTMLInputElement>
}

const live = new Map<string, Live>()
let sequence = 0
let armed = false
let stopOutput: (() => void) | null = null
let stopWatching: (() => void) | null = null

/** How long Cancel of a taken-up sign-in waits to hear that main has ended it. */
export const ADOPTED_STOP_MS = 30_000

const newLive = (over: Partial<Live> = {}): Live => ({
  attempt: 0, ending: null, op: null, pending: new Set(), keying: false, completed: false, seen: false, adopted: false,
  listedBefore: null, adding: false, refused: null, fields: new Set(), ...over,
})

const isSignInMethod = (m: string): m is SignInMethod => (SIGN_IN_METHODS as readonly string[]).includes(m)

// ---------------------------------------------------------------------------
// The snapshot, read
// ---------------------------------------------------------------------------

const snapshotNow = (): AccountsSnapshot | null => useProviderAccountsStore.getState().snapshot
const setupIn = (s: AccountsSnapshot | null, id: string): PendingSetupView | undefined => s?.pendingSetups.find((x) => x.accountId === id)
const accountIn = (s: AccountsSnapshot | null, id: string): AccountView | undefined => s?.accounts.find((a) => a.id === id && a.lifecycle !== 'archived')
const isIn = (s: AccountsSnapshot | null, id: string): boolean => !!(setupIn(s, id) || accountIn(s, id))
const signingInNow = (id: string): boolean => !!(setupIn(snapshotNow(), id)?.signingIn || accountIn(snapshotNow(), id)?.signingIn)
const setupState = (s: PendingSetupView): SignInRunState => (s.signingIn ? 'waiting' : s.state === 'credentials-written' ? 'named' : 'failed')

/** Who keeps a second sign-in of a provider out: a busy run here, or a sign-in
 *  main's snapshot shows. `own` is left out (a retry of that run). */
export function busySignIn(
  runs: readonly SignInRun[], snapshot: AccountsSnapshot | null, providerId: ProviderId, own?: Pick<SignInRun, 'id' | 'accountId'>,
): BusySignIn | null {
  const busy = runs.filter((r) => r.providerId === providerId && r.id !== own?.id && signInRunBusy(r.state))
  // The run that is signing in is named before one that is only being added.
  const run = busy.find((r) => !live.get(r.id)?.adding) ?? busy[0]
  if (run) return { runId: run.id, accountId: run.accountId }
  const mine = own?.accountId ?? null
  const account = snapshot?.accounts.find((a) => a.providerId === providerId && a.signingIn && a.id !== mine)
  if (account) return { runId: null, accountId: account.id }
  const setup = snapshot?.pendingSetups.find((s) => s.providerId === providerId && s.signingIn && s.accountId !== mine && (mine === null || s.replacesAccountId !== mine))
  return setup ? { runId: null, accountId: setup.replacesAccountId ?? setup.accountId } : null
}

// ---------------------------------------------------------------------------
// The runs, written
// ---------------------------------------------------------------------------

const runOf = (id: string): SignInRun | undefined => useSignInRunStore.getState().runs.find((r) => r.id === id)

/** Empties the run's key fields; the step that shows one hears it as it hears the user's own hand. */
function emptyFields(id: string): void {
  for (const field of live.get(id)?.fields ?? []) {
    if (!field.value) continue
    field.value = ''
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

function patch(id: string, over: Partial<SignInRun>): void {
  if (over.state !== undefined && over.state !== 'key') emptyFields(id)
  useSignInRunStore.setState((s) => ({ runs: s.runs.map((r) => (r.id === id ? { ...r, ...over } : r)) }))
}

function remove(id: string): void {
  emptyFields(id)
  live.delete(id)
  useSignInRunStore.setState((s) => ({ runs: s.runs.filter((r) => r.id !== id) }))
}

/** The run, when it is still there, on this attempt and not being ended. */
function going(id: string, attempt: number): SignInRun | null {
  const l = live.get(id)
  if (!l || l.attempt !== attempt || l.ending) return null
  return runOf(id) ?? null
}

/** A call Cancel waits for. */
function track<T>(id: string, op: Promise<T>): Promise<T> {
  const l = live.get(id)
  if (!l) return op
  l.pending.add(op)
  void op.finally(() => { l.pending.delete(op) }).catch(() => {})
  return op
}

function fail(id: string, why: AccountsFailure | null): void {
  patch(id, { state: 'failed', why, phase: null })
}

/** A new account's run that failed while its setup is signed in and idle (a time
 *  limit reached after the user had finished, a Cancel main could not take) goes
 *  on to be named, as a setup taken up from the list does. Not where main would
 *  not remove the setup: that reason stays to be read. */
function nameIfSignedIn(id: string, snapshot: AccountsSnapshot | null): void {
  const run = runOf(id)
  const l = live.get(id)
  if (!run?.accountId || run.kind !== 'add' || run.state !== 'failed' || run.removeRefused || !l || l.ending || l.op !== null) return
  const setup = setupIn(snapshot, run.accountId)
  if (setup && setupState(setup) === 'named') patch(id, { state: 'named', why: null })
}

/** A step that throws ends as failed: never left busy. */
function guard(id: string, attempt: number, step: Promise<void>): Promise<void> {
  return step.catch(() => { if (going(id, attempt)) fail(id, DID_NOT_WORK) })
}

function setAccount(id: string, accountId: string): void {
  const l = live.get(id)
  if (l) l.seen = isIn(snapshotNow(), accountId)
  patch(id, { accountId })
}

// ---------------------------------------------------------------------------
// The steps of a run
// ---------------------------------------------------------------------------

async function begin(id: string, attempt: number): Promise<void> {
  let run = going(id, attempt)
  if (!run) return
  if (run.kind === 'add') {
    // The user's yes first: main runs no sign-in of a provider they have not said they use.
    const yes = await track(id, answerYesIfUnanswered(run.providerId))
    run = going(id, attempt)
    if (!run) return
    if (!yes.ok) return fail(id, yes)
    const l = live.get(id)
    if (!run.accountId && l) {
      l.listedBefore = new Set(snapshotNow()?.pendingSetups.map((x) => x.accountId))
      const made = await track(id, providerAccountActions.beginSetup({ providerId: run.providerId, method: run.method }).then((r) => {
        l.listedBefore = null
        // Named at once, so that a Cancel pressed meanwhile finds the setup to abandon.
        if (r.ok) setAccount(id, r.accountId)
        return r
      }))
      if (!going(id, attempt)) return
      if (!made.ok) return fail(id, made)
    }
  }
  if (run.method === 'apiKey') return patch(id, { state: 'key' })
  return signIn(id, attempt)
}

async function signIn(id: string, attempt: number, secretHandle?: string): Promise<void> {
  const run = going(id, attempt)
  const l = live.get(id)
  if (!run?.accountId || !l) return
  const request = { accountId: run.accountId, method: run.method, ...(secretHandle !== undefined ? { secretHandle } : {}) }
  const call = run.kind === 'add'
    ? providerAccountActions.signIn(request)
    : providerAccountActions.signInAgain({ ...request, sameAccount: true })
  // Held before anything can react to the state below, so a Cancel finds it.
  l.op = call
  patch(id, { state: secretHandle !== undefined ? 'checking' : 'waiting', lines: [], phase: null, why: null, keyGone: false })
  const answer = await call
  if (l.op === call) l.op = null
  const now = going(id, attempt)
  // Left behind by a Cancel main could not take: the account may be signed in now.
  if (!now) return nameIfSignedIn(id, snapshotNow())
  if (!answer.ok) {
    // A key main would not take is asked again on the field; one the provider refuses is a failed sign-in.
    if (now.method === 'apiKey' && KEY_TURNED_DOWN.includes(answer.code)) return patch(id, { state: 'key', why: answer, keyGone: true })
    fail(id, answer)
    // The list may show the account signed in already; if not, `watch` hears it.
    return nameIfSignedIn(id, snapshotNow())
  }
  if (now.kind === 'add') {
    if (answer.state !== 'signed-in') return fail(id, null)
    if (!now.choice) return patch(id, { state: 'named' })
    patch(id, { state: 'checking' })
    return complete(id, attempt)
  }
  const again = answer as SignInAgainResult
  if (again.separateAccountId) {
    // Another person: never this account. Their sign-in waits as a new account's, to be named.
    setAccount(id, again.separateAccountId)
    return patch(id, { kind: 'add', separate: true, askedFor: now.accountId, state: 'named', phase: null })
  }
  if (again.state !== 'signed-in') return fail(id, null)
  const behind = again.notCarriedOver ?? 0
  patch(id, behind > 0 ? { state: 'left', notCarriedOver: behind, phase: null } : { state: 'done', phase: null })
}

/** The new account's throwaway mark, through main: null when written. */
async function markThrowaway(accountId: string, until: string | undefined): Promise<SignInRun['markFailed']> {
  try {
    const bridge = accountsBridge()
    if (!bridge) return { why: null }
    const r = await bridge.setThrowaway({ source: 'registry', id: accountId, throwaway: true, ...(until ? { throwawayUntil: until } : {}) })
    if (!r.ok) return { why: r.error }
    await useProviderAccountsStore.getState().hydrate().catch(() => {})
    return null
  } catch {
    return { why: null }
  }
}

/** Adds the signed-in account under what was asked, then its throwaway mark. */
async function complete(id: string, attempt: number): Promise<void> {
  let run = going(id, attempt)
  const l = live.get(id)
  if (!run?.accountId || !run.choice || !l) return
  l.adding = true
  // A setup taken up later chose no way and signed nothing in here: its yes is recorded now.
  const yes = await track(id, answerYesIfUnanswered(run.providerId))
  run = going(id, attempt)
  if (!run?.accountId || !run.choice) return
  if (!yes.ok) return patch(id, { state: 'named', why: yes })
  const { accountId, choice } = run
  const name = choice.name.trim()
  patch(id, { adding: true })
  const taken = await track(id, (async () => {
    const answer = await providerAccountActions.completeSetup({
      accountId, identity: { mode: 'new', colourKey: choice.colourKey, ...(name ? { friendlyName: name } : {}) },
    })
    if (!answer.ok) return { answer, markFailed: null }
    l.completed = true
    return { answer, markFailed: choice.throwaway ? await markThrowaway(accountId, choice.until) : null }
  })())
  // The account is added whatever was pressed meanwhile.
  if (taken.answer.ok) return patch(id, { state: 'done', why: null, markFailed: taken.markFailed })
  if (going(id, attempt)) patch(id, { state: 'named', why: taken.answer, adding: false })
}

// ---------------------------------------------------------------------------
// The end of a run by the user
// ---------------------------------------------------------------------------

/** The end did not happen: the run stands, not busy, and can be ended again. */
function endFailed(id: string, l: Live, why: AccountsFailure, state: SignInRunState = 'failed'): void {
  l.ending = null
  l.attempt++
  // A sign-in that has not answered is still held: a second Cancel asks main again.
  patch(id, { state, why, phase: null })
}

/** Removes a new account's setup and drops its run. Refused: the run stands with
 *  main's reason, in `state`, and can be ended again or let go. A setup gone already is done. */
async function abandonAndDrop(id: string, l: Live, accountId: string | null, state?: SignInRunState): Promise<void> {
  if (accountId) {
    const gone = await providerAccountActions.abandonSetup(accountId)
    if (!gone.ok && gone.code !== 'not-found') {
      l.refused = accountId
      patch(id, { removeRefused: true })
      return endFailed(id, l, gone, state)
    }
  }
  remove(id)
}

/** Resolves once main no longer shows a sign-in of the account, or after ADOPTED_STOP_MS. */
function untilNotSigningIn(accountId: string): Promise<void> {
  return new Promise((resolve) => {
    if (!signingInNow(accountId)) return resolve()
    const done = () => { clearTimeout(timer); off(); resolve() }
    const timer = setTimeout(done, ADOPTED_STOP_MS)
    const off = useProviderAccountsStore.subscribe(() => { if (!signingInNow(accountId)) done() })
  })
}

async function cancelRun(id: string, l: Live): Promise<void> {
  const run = runOf(id)
  if (!run) return
  if (run.state === 'done' || run.state === 'left') return remove(id)
  patch(id, { state: 'stopping', removeRefused: false })
  // Held here: it may answer, and be let go of, while main is asked.
  const op = l.op as Promise<Partial<SignInAgainResult> | undefined> | null
  let otherPerson: string | undefined
  if (run.accountId && (op !== null || (l.adopted && (run.state === 'waiting' || signingInNow(run.accountId))))) {
    const asked = await providerAccountActions.cancelSignIn(run.accountId)
    // Not found: main has ended it already. Anything else: the cancel did not
    // reach the sign-in, so it is not waited for.
    if (!asked.ok && asked.code !== 'not-found') {
      endFailed(id, l, asked)
      // The sign-in may have answered signed in while this call was out, and
      // was left behind then: it is heard here.
      return nameIfSignedIn(id, snapshotNow())
    }
    if (op) otherPerson = (await op.catch(() => undefined))?.separateAccountId
    else await untilNotSigningIn(run.accountId)
  }
  // Whatever else was being made answers first: a setup made meanwhile is named by then.
  await Promise.allSettled([...l.pending])
  const now = runOf(id)
  if (!now) return
  if (l.completed) return patch(id, { state: 'done' })
  // An add is abandoned whatever the sign-in answered. A sign in again never is,
  // but the setup it made for another person, who signed in as Cancel was pressed, goes.
  await abandonAndDrop(id, l, now.kind === 'add' ? now.accountId : otherPerson ?? null)
}

async function discardRun(id: string, l: Live): Promise<void> {
  const run = runOf(id)
  if (!run) return
  patch(id, { state: 'stopping', removeRefused: false })
  await Promise.allSettled([...l.pending])
  const now = runOf(id)
  if (!now) return
  await abandonAndDrop(id, l, now.accountId, run.state)
}

function end(id: string, how: 'cancel' | 'discard'): Promise<void> {
  const l = live.get(id)
  if (!l) return Promise.resolve()
  if (l.ending) return l.ending
  let ended!: () => void
  const joined = new Promise<void>((resolve) => { ended = resolve })
  l.ending = joined
  void (how === 'cancel' ? cancelRun(id, l) : discardRun(id, l)).catch(() => endFailed(id, l, DID_NOT_WORK)).finally(ended)
  return joined
}

// ---------------------------------------------------------------------------
// What arrives while a run lives: its output and the snapshot
// ---------------------------------------------------------------------------

/** Output for the account of a run is that run's; anything else is dropped. */
function onOutput(ev: SignInOutputEvent): void {
  const run = useSignInRunStore.getState().runs.find((r) => r.accountId === ev.accountId)
  if (!run) return
  if (ev.phase === 'carrying-history' && (run.state === 'waiting' || run.state === 'checking')) patch(run.id, { state: 'moving', phase: ev.phase })
  if (typeof ev.text === 'string' && ev.text) patch(run.id, { lines: appendSignInOutput(run.lines, ev.text) })
}

/** A run taken up from the snapshot goes by it: it has no answer of its own. */
function follow(run: SignInRun, setup: PendingSetupView | undefined, account: AccountView | undefined): void {
  if (run.state !== 'waiting' && run.state !== 'failed' && run.state !== 'moving') return
  const gone = run.kind === 'again' ? !account?.signingIn : !setup
  if (gone) return remove(run.id)
  // `moving` came from the output: the list says only that it still runs.
  if (run.state === 'moving') return
  const state = setup ? setupState(setup) : 'waiting'
  // A refusal to remove the setup stays to be read; a sign-in running again moves it.
  if (state === run.state || (state === 'named' && run.state === 'failed' && run.removeRefused)) return
  patch(run.id, { state, why: null, removeRefused: false })
}

/** A run whose account or setup left the list is dropped. */
function watch(snapshot: AccountsSnapshot | null): void {
  // A list main cannot read says nothing about what is gone.
  if (snapshot?.registry.mode !== 'ready') return
  for (const run of useSignInRunStore.getState().runs) {
    const l = live.get(run.id)
    if (!l || l.ending || !run.accountId) continue
    const setup = setupIn(snapshot, run.accountId)
    const account = accountIn(snapshot, run.accountId)
    if (!setup && !account) { if (l.seen) remove(run.id); continue }
    l.seen = true
    // A new account's setup that was finished elsewhere is a setup no longer.
    if (run.kind === 'add' && !setup && (run.state === 'named' || run.state === 'failed')) { remove(run.id); continue }
    if (l.adopted) follow(run, setup, account)
    else nameIfSignedIn(run.id, snapshot)
  }
}

/** The output and the snapshot are listened for once in a window's life. */
function arm(): void {
  if (armed) return
  try {
    stopOutput = window.electronAPI.providerAccounts.onSignInOutput(onOutput)
    stopWatching = useProviderAccountsStore.subscribe((s, before) => { if (s.snapshot !== before.snapshot) watch(s.snapshot) })
    armed = true
  } catch {
    // No door to main: every call of a run then fails, and says so.
  }
}

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

export const useSignInRunStore = create<SignInRunStore>((set, get) => ({
  runs: [],

  start: (input) => {
    arm()
    // The check and the write are one step, with no wait between them.
    const busy = busySignIn(get().runs, snapshotNow(), input.providerId)
    if (busy) return { ok: false, busy }
    const id = `sign-in-run-${++sequence}`
    const accountId = input.kind === 'again' ? input.accountId : null
    const toKey = input.kind === 'again' && input.method === 'apiKey'
    live.set(id, newLive({ seen: accountId !== null && isIn(snapshotNow(), accountId) }))
    const run: SignInRun = {
      id, providerId: input.providerId, kind: input.kind, accountId, method: input.method, state: toKey ? 'key' : 'starting',
      lines: [], phase: null, why: null, keyGone: false,
      choice: input.kind === 'add' && input.choice ? { ...input.choice } : null,
      notCarriedOver: 0, separate: false, askedFor: null, markFailed: null, takenUp: false, adding: false,
    }
    // A finished run of the same account is replaced by this one.
    const replaced = accountId === null ? [] : get().runs.filter((r) => r.accountId === accountId)
    for (const r of replaced) live.delete(r.id)
    set({ runs: [...get().runs.filter((r) => !replaced.includes(r)), run] })
    if (!toKey) void guard(id, 0, begin(id, 0))
    return { ok: true, runId: id }
  },

  open: (accountId) => {
    arm()
    const held = get().runs.find((r) => r.accountId === accountId)
    if (held) {
      // Gone back to: letting go of it again no longer removes its setup.
      const l = live.get(held.id)
      if (l) l.refused = null
      return held.id
    }
    const snapshot = snapshotNow()
    const setup = setupIn(snapshot, accountId)
    const account = setup ? undefined : accountIn(snapshot, accountId)
    let taken: Pick<SignInRun, 'kind' | 'providerId' | 'method' | 'state'> | null = null
    if (setup) {
      // A new account's own setup only: never this computer's sign-in, a sign in again's replacement or one being discarded.
      if (!setup.external && setup.replacesAccountId === undefined && setup.state !== 'discarding' && !setup.discardRunning && isSignInMethod(setup.method)) {
        taken = { kind: 'add', providerId: setup.providerId, method: setup.method, state: setupState(setup) }
      }
    } else if (account?.signingIn) {
      taken = { kind: 'again', providerId: account.providerId, method: isSignInMethod(account.authMethod) ? account.authMethod : 'browser', state: 'waiting' }
    }
    if (!taken) return null
    // Main lists a new setup before it answers beginSetup: one that was not
    // listed when a run asked for its own is that run's.
    const providerId = taken.providerId
    const making = taken.kind === 'add' ? get().runs.find((r) => {
      const before = live.get(r.id)?.listedBefore
      return r.providerId === providerId && !!before && !before.has(accountId)
    }) : undefined
    if (making) return making.id
    const id = `sign-in-run-${++sequence}`
    live.set(id, newLive({ seen: true, adopted: true }))
    const run: SignInRun = {
      id, ...taken, accountId, lines: [], phase: null, why: null, keyGone: false, choice: null, notCarriedOver: 0, separate: false, askedFor: null, markFailed: null,
      takenUp: true, adding: false,
    }
    set({ runs: [...get().runs, run] })
    return id
  },

  sendKey: async (runId, field) => {
    const run = runOf(runId)
    const l = live.get(runId)
    if (!field || !run || !l || run.state !== 'key' || l.ending || l.keying) return
    const attempt = l.attempt
    l.keying = true
    await guard(runId, attempt, (async () => {
      let secret = ''
      let accountId: string | null = null
      try {
        // The yes before the key is read: a refused one leaves the field as it is.
        if (run.kind === 'add') {
          const yes = await track(runId, answerYesIfUnanswered(run.providerId))
          if (!going(runId, attempt)) return
          if (!yes.ok) return patch(runId, { why: yes, keyGone: false })
        }
        accountId = going(runId, attempt)?.accountId ?? null
        if (!accountId) return
        // Read and emptied in one step: from here the key is in this function's hands only.
        secret = field.value
        field.value = ''
      } finally {
        l.keying = false
      }
      if (!secret) return
      patch(runId, { state: 'checking', why: null, keyGone: false })
      const issued = await track(runId, providerAccountActions.issueSecretHandle(accountId))
      // Ended meanwhile: the key is dropped, never sent.
      if (!going(runId, attempt)) return
      if (!issued.ok) return patch(runId, { state: 'key', why: issued, keyGone: true })
      window.electronAPI.providerAccounts.sendSecret({ handle: issued.handle, secret })
      secret = ''
      await signIn(runId, attempt, issued.handle)
    })())
  },

  holdField: (runId, field) => { live.get(runId)?.fields.add(field) },

  retry: (runId) => {
    const run = runOf(runId)
    const l = live.get(runId)
    if (!run || !l || run.state !== 'failed' || l.ending) return false
    // A sign in again taken up from the snapshot carries no answer given here:
    // whether it is the same account is asked again, by a new start.
    if (run.kind === 'again' && l.adopted) return false
    // A sign-in of this account that has not ended (a Cancel main could not
    // take) is never started beside: the next Cancel still has to reach it.
    if (l.op !== null || (run.accountId !== null && signingInNow(run.accountId))) return false
    // The check and the write are one step.
    if (busySignIn(get().runs, snapshotNow(), run.providerId, run)) return false
    const attempt = ++l.attempt
    l.adopted = false
    l.adding = false
    const toKey = run.method === 'apiKey' && run.accountId !== null
    patch(runId, { state: toKey ? 'key' : 'starting', why: null, keyGone: false, lines: [], phase: null, takenUp: false, adding: false, removeRefused: false })
    if (!toKey) void guard(runId, attempt, begin(runId, attempt))
    return true
  },

  finish: async (runId, choice) => {
    const run = runOf(runId)
    const l = live.get(runId)
    if (!run?.accountId || !l || run.state !== 'named' || l.ending) return
    const used = choice ?? run.choice
    if (!used) return
    l.adopted = false
    // Taken once: the state is no longer `named` before anything is waited for.
    patch(runId, { state: 'checking', why: null, removeRefused: false, choice: { ...used } })
    await guard(runId, l.attempt, complete(runId, l.attempt))
  },

  setNaming: (runId, part) => {
    const run = runOf(runId)
    // Named after all: a refused Discard is over with, and shutting the panel keeps the setup.
    if (run?.state === 'named') patch(runId, { naming: { ...run.naming, ...part }, removeRefused: false })
  },

  cancel: (runId) => end(runId, 'cancel'),

  discard: (runId) => {
    const run = runOf(runId)
    const l = live.get(runId)
    if (!run || !l) return Promise.resolve()
    if (l.ending) return l.ending
    if (run.kind !== 'add' || (run.state !== 'named' && run.state !== 'failed')) return Promise.resolve()
    return end(runId, 'discard')
  },

  dismiss: (runId) => {
    const run = runOf(runId)
    if (!run || signInRunBusy(run.state)) return
    // A new account's setup that is still there keeps its run, and with it what the form asked, unless main would not remove it.
    if (run.kind === 'add' && run.accountId && !run.removeRefused && (run.state === 'named' || run.state === 'failed')) return
    const setup = run.removeRefused ? live.get(runId)?.refused : null
    remove(runId)
    // What held its files may be gone by now: main is asked once more, and nobody waits for it. Refused again, it stays listed.
    // One that another run has taken up is that run's.
    if (setup && !get().runs.some((r) => r.accountId === setup)) void providerAccountActions.abandonSetup(setup).catch(() => {})
  },
}))

/** Which attempt a run is on: an answer to an earlier one says nothing of this one. */
export const signInAttempt = (runId: string): number => live.get(runId)?.attempt ?? 0

/** A test's way back to a window that has started nothing. */
export function _resetSignInRunStoreForTest(): void {
  stopOutput?.()
  stopWatching?.()
  stopOutput = null
  stopWatching = null
  armed = false
  sequence = 0
  live.clear()
  useSignInRunStore.setState({ runs: [] })
}
