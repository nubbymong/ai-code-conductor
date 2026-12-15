// The Codex model picker's own list (aicc_planning#362): the models the
// installed Codex lists in its own picker, read from it (`codex debug models
// --bundled`, the Codex package's model-catalogue.ts, through the accounts
// service's readModelCatalogue, which applies main's launch rule and runs
// only the executable discovery proved, in no account's folder), handed to
// the model registry as its last layer (model-registry-service.ts,
// setInstalledCodexModels). Every reader of the registry then sees those
// models with their own reasoning levels: the Codex pickers in the renderer,
// the Codex launch's effort check in main (pty-handlers.ts) and Sentinel. So
// a model a Codex release adds is offered with no app release. No list
// (Codex off or not found, a version the app cannot use, a read that failed):
// the registry alone, as before.
//
// When it is read: each time what the accounts service found of Codex
// changes (its look at start, Check again, Codex switched on, another version
// found; followInstalledCodexModels), and when Sentinel's Codex check asks
// (Sentinel reads through here, so a start runs one read, not two). A read
// counts as Codex in use from the step that starts it to its end
// (provider-in-use.ts), so a switch-off either sees it or refuses it.
//
// CXF38 (2.1.3-beta.38, ADR-052): the official live list. The bundled list is
// what the installed binary carries; a model OpenAI adds for an account
// before the binary has it is only in the ACCOUNT's own list (`codex debug
// models` without --bundled, which the accounts service reads in a closed
// account's own folder with its usage read, at most once per account in six
// hours, and on Sentinel's Re-run and Check again). Each list read is kept
// here (keepAccountModelList): its models, the Codex version that printed it
// and when, never an account, for seven days, in the app's CONFIG folder, so
// a start with every account in use still has it. What the picker is handed
// is the bundled list overlaid with the kept lists (withAccountModelLists:
// union by id, an account list's name and levels winning). A failed or
// unreadable account read changes nothing. An account that always has a tab
// open is never read: its pickers show the bundled list and what other
// accounts' reads added.
import * as fs from 'fs'
import * as path from 'path'
import type { AccountsService } from './providers/core'
import { isCodexModelId, type InstalledCodexModels } from '../shared/model-registry'
import type { ProviderId } from '../shared/providers'
import { stripSpoofableText } from '../shared/safe-text'
import { setInstalledCodexModels, accountModelListFile } from './model-registry-service'
import { atomicWriteFileSync } from './atomic-write'
import { logInfo } from './debug-logger'

/** The provider whose list this is, as the accounts service names it. */
const CODEX_PROVIDER: ProviderId = 'codex'

/** CXF38: how long a kept account list counts, from its read. */
export const ACCOUNT_MODEL_LIST_KEEP_MS = 7 * 24 * 60 * 60_000
/** The most kept models; more are dropped, the oldest read's first. */
export const ACCOUNT_MODEL_LIST_MAX = 256
/** The kept file read at most (its whole text). */
const KEPT_FILE_MAX_BYTES = 512 * 1024
/** A read time this far ahead of the clock is still taken (two clocks). */
const KEPT_CLOCK_SKEW_MS = 5 * 60_000
/** As the account list's reader limits them (the package's model-catalogue.ts). */
const KEPT_LABEL_MAX = 64
const KEPT_LEVELS_MAX = 16
const KEPT_LEVEL_RE = /^[a-z][a-z0-9_-]{0,31}$/
const KEPT_VERSION_RE = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.]{1,32})?$/

/** One model as an account's own list gave it, the Codex version that
 *  printed the list, and when it was read. Nothing about the account. */
export interface KeptAccountModel {
  id: string
  label: string
  efforts?: string[]
  cliVersion: string
  readAt: number
}

/** The picker's list: the installed Codex's own, overlaid with the kept
 *  account lists; `accountReadAt` is the newest read among those that added
 *  or changed anything, null when none did. */
export type CodexPickerList = InstalledCodexModels & { accountReadAt: number | null }

/** One kept model, held to the reader's own limits, or null (dropped, never
 *  repaired): an id a launch takes, a label of at most 64 characters that
 *  safe text leaves as it is, at most 16 level names, a version, and a read
 *  time within the last seven days. */
function keptModel(v: unknown, now: number): KeptAccountModel | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const own = (k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined)
  const id = own('id')
  const label = own('label')
  const efforts = own('efforts')
  const cliVersion = own('cliVersion')
  const readAt = own('readAt')
  if (!isCodexModelId(id)) return null
  if (typeof label !== 'string' || label.length === 0 || label.length > KEPT_LABEL_MAX || stripSpoofableText(label, KEPT_LABEL_MAX).trim() !== label) return null
  if (typeof cliVersion !== 'string' || !KEPT_VERSION_RE.test(cliVersion)) return null
  if (typeof readAt !== 'number' || !Number.isFinite(readAt) || readAt > now + KEPT_CLOCK_SKEW_MS || now - readAt > ACCOUNT_MODEL_LIST_KEEP_MS) return null
  if (efforts !== undefined && (!Array.isArray(efforts) || efforts.length > KEPT_LEVELS_MAX || !efforts.every((e) => typeof e === 'string' && KEPT_LEVEL_RE.test(e)))) return null
  return { id, label, ...(efforts !== undefined ? { efforts: [...(efforts as string[])] } : {}), cliVersion, readAt }
}

/** The kept models still within seven days, each id once (the first, the
 *  newest read's), at most ACCOUNT_MODEL_LIST_MAX. */
function keptWithin(list: readonly unknown[], now: number): KeptAccountModel[] {
  const out: KeptAccountModel[] = []
  const seen = new Set<string>()
  for (const v of list) {
    const m = keptModel(v, now)
    if (!m || seen.has(m.id)) continue
    seen.add(m.id)
    out.push(m)
    if (out.length >= ACCOUNT_MODEL_LIST_MAX) break
  }
  return out
}

/**
 * CXF38: the list the picker is handed. The installed Codex's own bundled
 * list (the offline fallback, always read) overlaid with the kept account
 * lists of the last seven days: union by id; for an id in both, the account
 * list's name and levels win (its levels only when it lists them); the kept
 * models first, newest read first and each read in its own order, then the
 * bundled ones no account list has. The version is the installed Codex's.
 * Null with no bundled list (no Codex the app may use): kept lists alone are
 * never offered. Pure.
 */
export function withAccountModelLists(bundled: InstalledCodexModels | null, kept: readonly KeptAccountModel[], now: number): CodexPickerList | null {
  if (!bundled) return null
  const live = keptWithin(kept, now)
  const byId = new Map(bundled.models.map((m) => [m.id, m]))
  let accountReadAt: number | null = null
  const models: Array<{ id: string; label: string; efforts?: readonly string[] }> = []
  for (const k of live) {
    const b = byId.get(k.id)
    const efforts = k.efforts ?? b?.efforts
    const same = !!b && b.label === k.label && JSON.stringify(b.efforts ?? null) === JSON.stringify(efforts ?? null)
    if (!same && (accountReadAt === null || k.readAt > accountReadAt)) accountReadAt = k.readAt
    models.push({ id: k.id, label: k.label, ...(efforts ? { efforts } : {}) })
  }
  const taken = new Set(models.map((m) => m.id))
  for (const m of bundled.models) if (!taken.has(m.id)) models.push(m)
  return { version: bundled.version, models, accountReadAt }
}

/** The kept account lists: read from the file once, then held; read again
 *  when the CONFIG folder in use is another one (keptFrom). */
let kept: KeptAccountModel[] | null = null
let keptFrom: string | null = null

/** The kept models now (read from the CONFIG folder in use the first time,
 *  and again when that folder changes). What is dropped (past its seven
 *  days, or not a kept model) leaves the file too, not only memory: at the
 *  read, and whenever a later use finds a model past its days (PRIVACY.md
 *  says each is dropped seven days after its read). A file that is not one
 *  is left as it is. Never throws: an unreadable file is none. */
export function keptAccountModels(now: number = Date.now()): KeptAccountModel[] {
  const file = accountModelListFile()
  if (!file) return []
  if (kept === null || keptFrom !== file) {
    keptFrom = file
    kept = []
    let onDisk: unknown[] | null = null
    try {
      if (fs.existsSync(file) && fs.statSync(file).size <= KEPT_FILE_MAX_BYTES) {
        const doc: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'))
        const models = doc && typeof doc === 'object' && !Array.isArray(doc) && Object.hasOwn(doc, 'models') ? (doc as { models: unknown }).models : null
        if (Array.isArray(models)) { onDisk = models; kept = keptWithin(models, now) }
      }
    } catch {
      kept = []
      onDisk = null
      logInfo('[registry] the Codex model lists kept from the accounts could not be read; none is used')
    }
    if (onDisk && JSON.stringify(onDisk) !== JSON.stringify(kept)) saveKept(kept)
  }
  const live = keptWithin(kept, now)
  if (live.length !== kept.length) {
    kept = live
    if (fs.existsSync(file)) saveKept(live)
  }
  return live
}

/** Write the kept models (only into the CONFIG folder config-manager made;
 *  it is never made here). */
function saveKept(models: readonly KeptAccountModel[]): void {
  const file = accountModelListFile()
  if (!file) return
  try {
    if (!fs.statSync(path.dirname(file)).isDirectory()) throw new Error('no config folder')
    atomicWriteFileSync(file, JSON.stringify({ format: 1, models }, null, 2))
  } catch {
    logInfo('[registry] the Codex model list read from an account could not be kept; it is in use for this run')
  }
}

/**
 * CXF38: an account's own list, read (the accounts service's keeper for
 * Codex): its models are kept with the version that printed them and the
 * time of the read, ahead of what was kept, each id once, and the picker's
 * list is handed on again. A list that is not one (no models, no version)
 * changes nothing. Never throws.
 */
export function keepAccountModelList(list: { version: string; models: ReadonlyArray<{ id: string; label: string; efforts?: readonly string[] }> } | null | undefined, now: number = Date.now()): void {
  try {
    if (!list || typeof list.version !== 'string' || !Array.isArray(list.models) || list.models.length === 0) return
    const fresh = keptWithin(list.models.map((m) => ({ id: m.id, label: m.label, ...(m.efforts ? { efforts: [...m.efforts] } : {}), cliVersion: list.version, readAt: now })), now)
    if (fresh.length === 0) return
    const next = keptWithin([...fresh, ...keptAccountModels(now)], now)
    kept = next
    saveKept(next)
    if (publishedBundled) publish(publishedBundled, 'ok')
  } catch {
    /* a list that cannot be kept changes nothing */
  }
}

/** The bundled list handed on last, so a kept list can be laid over it again. */
let publishedBundled: InstalledCodexModels | null = null

/** For tests: forget what is kept and handed on in memory. */
export function _resetAccountModelListsForTest(): void {
  kept = null
  keptFrom = null
  publishedBundled = null
}

/** The picker's list for an answer of the bundled read: Sentinel's. */
export function codexPickerListOf(answer: CodexModelListAnswer | null | undefined, now: number = Date.now()): CodexPickerList | null {
  return withAccountModelLists(installedCodexModelsOf(answer), keptAccountModels(now), now)
}

/** What a read answers: the accounts service's own result. */
export type CodexModelListAnswer = Awaited<ReturnType<AccountsService['readModelCatalogue']>>

type Reader = Pick<AccountsService, 'readModelCatalogue'>
type Followed = Reader & Pick<AccountsService, 'snapshot' | 'subscribe'> & Partial<Pick<AccountsService, 'onAccountModelList'>>

/** Said in place of a read that threw (readModelCatalogue never throws). */
const READ_FAILED: CodexModelListAnswer = { ok: true, catalogue: { ok: false, code: 'failed', detail: 'the model list could not be read' } }

/** Per accounts service: the read in flight, the last answer, and which
 *  follower decision a read belongs to (a later decision drops its answer). */
interface ReadState { inFlight: Promise<CodexModelListAnswer> | null; last: CodexModelListAnswer | null; decision: number }
const states = new WeakMap<object, ReadState>()
let reading = 0

function stateOf(svc: object): ReadState {
  let st = states.get(svc)
  if (!st) { st = { inFlight: null, last: null, decision: 0 }; states.set(svc, st) }
  return st
}

/** Reads of the installed Codex's model list in flight: Codex in use for the
 *  switch-off rule (provider-in-use.ts). */
export function installedCodexModelReadsInFlight(): number {
  return reading
}

/** The list an answer gives the picker, or null when it gives none. */
export function installedCodexModelsOf(answer: CodexModelListAnswer | null | undefined): InstalledCodexModels | null {
  if (!answer || !answer.ok || !answer.catalogue || !answer.catalogue.ok) return null
  return { version: answer.catalogue.version, models: answer.catalogue.models }
}

/** Why an answer gives no list, as one short word for the log. */
function noListReason(answer: CodexModelListAnswer | null): string {
  if (!answer) return 'Codex is off or was not found'
  return answer.ok ? (answer.catalogue.ok ? 'ok' : answer.catalogue.code) : answer.code
}

/** Hand a list (or none) to the registry, and say so once when it changes.
 *  CXF38: the bundled list is handed on overlaid with the kept account lists
 *  (withAccountModelLists); none, none (kept lists alone are never offered). */
function publish(list: InstalledCodexModels | null, why: string): void {
  publishedBundled = list
  let picker: CodexPickerList | null = null
  try { picker = withAccountModelLists(list, keptAccountModels(), Date.now()) } catch { picker = null }
  const handed: InstalledCodexModels | null = picker ? { version: picker.version, models: picker.models } : list
  if (!setInstalledCodexModels(handed)) return
  const added = picker && picker.accountReadAt !== null ? ", with what the accounts' own lists add" : ''
  logInfo(handed
    ? `[registry] the Codex model picker offers the ${handed.models.length} models Codex ${handed.version} lists${added}`
    : `[registry] the Codex model picker offers the model registry's Codex models (no list from the installed Codex: ${why})`)
}

/**
 * Read the installed Codex's model list and hand it to the registry; the
 * answer is returned as the accounts service gave it (Sentinel's check
 * reads it). A read already in flight is joined. `fresh: false` (Sentinel's
 * start-up check) takes the last answer when there is one: the follower read
 * it when Codex was found. Never rejects.
 */
export function readInstalledCodexModels(svc: Reader, opts: { fresh: boolean }): Promise<CodexModelListAnswer> {
  const st = stateOf(svc)
  if (st.inFlight) return st.inFlight
  if (!opts.fresh && st.last) return Promise.resolve(st.last)
  const decision = st.decision
  // Counted before the call, whose first step is the launch rule: a
  // switch-off made before this line is refused there, one made after it
  // sees the read in use.
  reading++
  let call: Promise<CodexModelListAnswer>
  try { call = Promise.resolve(svc.readModelCatalogue(CODEX_PROVIDER)) } catch { call = Promise.resolve(READ_FAILED) }
  const done: Promise<CodexModelListAnswer> = call
    .then((answer) => answer ?? READ_FAILED, () => READ_FAILED)
    .then((answer) => {
      // A later decision (Codex switched off, or another version found)
      // has overtaken this read: its answer is not this Codex's now.
      if (st.decision === decision) {
        st.last = answer
        publish(installedCodexModelsOf(answer), noListReason(answer))
      }
      return answer
    })
    .finally(() => {
      reading--
      if (st.inFlight === done) st.inFlight = null
    })
  st.inFlight = done
  return done
}

/**
 * Keep the registry's Codex list in step with what the accounts service
 * finds of Codex: read it when Codex is on and found (again when its version,
 * or its standing, changes), and drop it when Codex is switched off or no
 * longer found. Changes are taken once per turn, as the window's own copy of
 * the snapshot is. Returns the unsubscribe.
 */
export function followInstalledCodexModels(svc: Followed | null): () => void {
  if (!svc) return () => {}
  const st = stateOf(svc)
  let seen: string | null = null
  let queued = false
  const check = (): void => {
    queued = false
    let codex: ReturnType<Followed['snapshot']>['providers'][number] | null
    try {
      codex = new Map(svc.snapshot().providers.map((p) => [p.providerId, p])).get(CODEX_PROVIDER) ?? null
    } catch {
      return
    }
    const key = codex ? `${codex.enabled}|${codex.discoveryState}|${codex.version ?? ''}|${codex.compatibility}` : 'none'
    if (key === seen) return
    seen = key
    // Not looked for yet: its look will come, and the list with it.
    if (codex && codex.enabled && codex.discoveryState === 'unchecked') return
    st.decision++
    st.last = null
    if (codex && codex.enabled && codex.discoveryState === 'found') {
      const pending = st.inFlight
      if (!pending) { void readInstalledCodexModels(svc, { fresh: true }); return }
      // A read in flight began before this decision (Sentinel's start-up
      // check can ask before the look for Codex ends; its read then waits
      // for that look). An answer for the version now found is this Codex's
      // list and is taken as this decision's read, so a start runs one read;
      // any other answer is read again.
      const mine = st.decision
      const version = codex.version
      void pending.then((answer) => {
        if (st.decision !== mine) return
        const list = installedCodexModelsOf(answer)
        if (list && list.version === version) { st.last = answer; publish(list, 'ok') }
        else void readInstalledCodexModels(svc, { fresh: true })
      })
      return
    }
    publish(null, codex && !codex.enabled ? 'Codex is off' : 'Codex was not found')
  }
  const changed = (): void => {
    if (queued) return
    queued = true
    setImmediate(check)
  }
  let unsubscribe: () => void = () => {}
  try { unsubscribe = svc.subscribe(changed) } catch { /* nothing to follow */ }
  // CXF38 (ADR-052): the lists the closed Codex accounts give are kept here.
  let unkeep: () => void = () => {}
  try { unkeep = svc.onAccountModelList?.(CODEX_PROVIDER, (list) => keepAccountModelList(list)) ?? unkeep } catch { /* no account lists */ }
  changed()
  return () => { unsubscribe(); unkeep() }
}
