// S2.7.3, the harness contract: the one judge of a package's harness claim
// (src/shared/providers/harness.ts says what the checklist is). Pure: it reads
// the claim, the package's own members, and, for a member that names the
// harness's window part (`descriptor.<path>`), the window descriptor the caller
// hands it for the same id, and nothing else. Only the tests call it in 2.1.3;
// the registry does not refuse a package by it (whether a third harness is
// refused at registration is decided when one exists).
import { HARNESS_ITEMS, HARNESS_LEVELS, HARNESS_PLACES } from '../../../shared/providers/harness'
import type { HarnessCell, HarnessItemId, HarnessPlace } from '../../../shared/providers/harness'
/** What the judge reads of a package: its id, its claim, and its members by path. */
export interface HarnessJudged {
  readonly id: string
  readonly harness?: unknown
}

/** One cell of a claim, where it is: the item, and the place (null for an item with none). */
export interface HarnessClaimCell {
  readonly item: HarnessItemId
  readonly place: HarnessPlace | null
  readonly cell: HarnessCell
}

const PATH_RE = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/
const FILE_RE = /^src\/(?:[\w.-]+\/)*[\w.-]+\.tsx?$/
const EXPORT_RE = /^[A-Za-z_$][\w$]*$/
const GAP_RE = /^[a-z][A-Za-z0-9]{2,63}$/
/** Where a member is never looked for: what every object, function, list and string has. */
const NOT_OWN = new Set<unknown>([Object.prototype, Function.prototype, Array.prototype, String.prototype])
/** Names a class or an object has of its own that are never a member (a class's own `constructor`). */
const NEVER_MEMBERS: ReadonlySet<string> = new Set(['constructor', 'prototype', '__proto__'])
/** What every function has of its own, which is its name and its parameter count, never an operation of the package. */
const FUNCTION_OWN: ReadonlySet<string> = new Set(['name', 'length'])

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const levelIndex = (level: unknown): number => HARNESS_LEVELS.indexOf(level as (typeof HARNESS_LEVELS)[number])
const ITEM_IDS: ReadonlySet<string> = new Set(HARNESS_ITEMS.map((i) => i.id))
const PLACE_IDS: ReadonlySet<string> = new Set(HARNESS_PLACES)

/** `key` on `value` as its own field or its class's method, never one every object has. */
function memberOf(value: unknown, key: string): { found: boolean; value?: unknown } {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null || NEVER_MEMBERS.has(key)) return { found: false }
  if (typeof value === 'function' && FUNCTION_OWN.has(key)) return { found: false }
  for (let o: unknown = value; o !== null && !NOT_OWN.has(o); o = Object.getPrototypeOf(o)) {
    if (Object.hasOwn(o as object, key)) return { found: true, value: (value as Record<string, unknown>)[key] }
  }
  return { found: false }
}

/** Whether a record has any member: a field of its own, or a method its class gives it. */
function hasMembers(value: object): boolean {
  for (let o: unknown = value; o !== null && !NOT_OWN.has(o); o = Object.getPrototypeOf(o)) {
    if (Object.getOwnPropertyNames(o).some((name) => !NEVER_MEMBERS.has(name))) return true
  }
  return false
}

/** Why `at`, reached by `path`, does nothing, or null when it does something: a function, an operations group
 *  with at least one member, a non-empty list or string, or `true`. */
function doesNothing(at: unknown, path: string): string | null {
  if (typeof at === 'function' || at === true) return null
  if (typeof at === 'string' && at.length > 0) return null
  if (Array.isArray(at) && at.length > 0) return null
  if (isRecord(at)) return hasMembers(at) ? null : `member ${path} resolves to an empty record, which does nothing`
  return `member ${path} resolves to ${at === null ? 'null' : Array.isArray(at) ? 'an empty list' : typeof at === 'string' ? 'an empty string' : String(at)}, which does nothing`
}

/** Why `path` is not a member the package does an item with, or null when it is: a function, an operations
 *  group with at least one member, a non-empty list or string, or `true`, reached by own fields and class
 *  methods only (never a function's own name or parameter count). The package itself, its session object and
 *  its claim do no item. A path that starts with `descriptor` names the harness's window part, and is read on
 *  `descriptor`, the window descriptor the caller handed for the same id (a path of that kind with none handed is
 *  a problem, never a pass), by the same rules. */
export function memberProblem(pkg: HarnessJudged, path: string, descriptor?: unknown): string | null {
  if (typeof path !== 'string' || !PATH_RE.test(path)) return `member ${JSON.stringify(path)} is not a dotted path`
  const parts = path.split('.')
  if (parts[0] === 'harness') return `member ${path} names the claim itself`
  if (parts[0] === 'descriptor') {
    if (typeof descriptor !== 'object' || descriptor === null) return `member ${path} names the window descriptor, and none was handed`
    if (parts.length === 1) return 'member descriptor is the window descriptor as a whole'
    let at: unknown = descriptor
    for (const part of parts.slice(1)) {
      const next = memberOf(at, part)
      if (!next.found) return `member ${path} does not resolve on the window descriptor`
      at = next.value
    }
    return doesNothing(at, path)
  }
  let at: unknown = pkg
  for (const part of parts) {
    const next = memberOf(at, part)
    if (!next.found) return `member ${path} does not resolve on the package`
    at = next.value
  }
  const session = memberOf(pkg, 'session').value
  if (at === pkg || (at !== undefined && at === session)) return `member ${path} is the package or its session as a whole`
  return doesNothing(at, path)
}

/** Every cell of a claim, in the checklist's order and then its places' (cells of a shape the judge refuses are left out). */
export function claimCells(claim: unknown): HarnessClaimCell[] {
  const items = isRecord(claim) && isRecord(claim.items) ? claim.items : {}
  const out: HarnessClaimCell[] = []
  for (const item of HARNESS_ITEMS) {
    const entry = Object.hasOwn(items, item.id) ? items[item.id] : undefined
    if (!isRecord(entry)) continue
    if (!item.places) { out.push({ item: item.id, place: null, cell: entry as HarnessCell }); continue }
    for (const place of HARNESS_PLACES) {
      const cell = Object.hasOwn(entry, place) ? entry[place] : undefined
      if (isRecord(cell)) out.push({ item: item.id, place, cell: cell as HarnessCell })
    }
  }
  return out
}

function cellProblems(pkg: HarnessJudged, firstParty: boolean, where: string, cell: unknown, descriptor: unknown): string[] {
  if (!isRecord(cell)) return [`${where}: missing`]
  const kinds = (['members', 'builtIn', 'gap'] as const).filter((k) => Object.hasOwn(cell, k))
  const extra = Object.keys(cell).filter((k) => k !== 'members' && k !== 'builtIn' && k !== 'gap')
  if (kinds.length !== 1 || extra.length > 0) return [`${where}: a cell is exactly one of members, built in or a gap`]
  if (kinds[0] === 'members') {
    const members = cell.members
    if (!Array.isArray(members) || members.length === 0) return [`${where}: members name at least one member`]
    const problems: string[] = []
    if (new Set(members).size !== members.length) problems.push(`${where}: a member is named twice`)
    for (const m of members) {
      const problem = memberProblem(pkg, m as string, descriptor)
      if (problem) problems.push(`${where}: ${problem}`)
    }
    return problems
  }
  if (kinds[0] === 'builtIn') {
    const row = cell.builtIn
    const problems: string[] = []
    if (!firstParty) problems.push(`${where}: a built-in row, for ${pkg.id}, whose claim is not first-party`)
    if (!isRecord(row) || typeof row.file !== 'string' || !FILE_RE.test(row.file) || row.file.split('/').includes('..') || typeof row.export !== 'string' || !EXPORT_RE.test(row.export)) {
      problems.push(`${where}: a built-in row names a source file under src/ and the name it exports`)
    }
    return problems
  }
  return typeof cell.gap === 'string' && GAP_RE.test(cell.gap) ? [] : [`${where}: a gap with no name`]
}

/**
 * The problems of a package's harness claim, as plain strings; none when the
 * claim holds. A problem is: no claim; a level that is not one of the three;
 * a `firstParty` that is not `true`; an item of the claimed level or a lower one that is missing; an item that is
 * not on the checklist; a place missing from an item that has places (or one
 * that is not a place, or places on an item that has none); a cell that is not
 * exactly one of members, built in or a gap; a member path that does not
 * resolve on the package, or resolves to something that does nothing; a
 * built-in row in a claim that does not declare itself first-party (a fact of
 * the claim, which the conformance test pins, not a test of the package's id),
 * or one that names no source file and export; a gap with no name. `descriptor`: the harness's window descriptor,
 * handed by the caller (the test, which has the registered one): a member that names the window's part is
 * read on it, and a descriptor of another id, or one that names no id, is a problem, once, before any cell.
 */
export function harnessProblems(pkg: HarnessJudged, descriptor?: unknown): string[] {
  const claim = pkg.harness
  if (!isRecord(claim)) return [`${pkg.id}: no harness claim`]
  const level = levelIndex(claim.level)
  const problems: string[] = []
  if (descriptor !== undefined && descriptor !== null) {
    // Handed, so it must say whose it is: one that names no id is never taken as the package's own.
    if (!isRecord(descriptor) || typeof descriptor.id !== 'string' || descriptor.id === '') problems.push('the window descriptor handed names no id')
    else if (descriptor.id !== pkg.id) problems.push(`the window descriptor handed is for ${JSON.stringify(descriptor.id)}, not ${JSON.stringify(pkg.id)}`)
  }
  if (level < 0) problems.push(`level ${JSON.stringify(claim.level)} is not a harness level`)
  if (Object.hasOwn(claim, 'firstParty') && claim.firstParty !== true) problems.push('firstParty is true, or not in the claim')
  const firstParty = claim.firstParty === true
  if (!isRecord(claim.items)) return [...problems, 'the claim names no items']
  const items = claim.items
  for (const key of Object.keys(items)) if (!ITEM_IDS.has(key)) problems.push(`${key}: not on the checklist`)
  for (const item of HARNESS_ITEMS) {
    const entry = Object.hasOwn(items, item.id) ? items[item.id] : undefined
    if (entry === undefined) {
      if (level >= 0 && levelIndex(item.level) <= level) problems.push(`${item.id}: missing (a ${item.level} item)`)
      continue
    }
    if (!item.places) {
      if (isRecord(entry) && Object.keys(entry).some((k) => PLACE_IDS.has(k))) problems.push(`${item.id}: has no places`)
      else problems.push(...cellProblems(pkg, firstParty, item.id, entry, descriptor))
      continue
    }
    if (!isRecord(entry) || Object.keys(entry).some((k) => k === 'members' || k === 'builtIn' || k === 'gap')) {
      problems.push(`${item.id}: is owed at each place (${HARNESS_PLACES.join(', ')})`)
      continue
    }
    for (const key of Object.keys(entry)) if (!PLACE_IDS.has(key)) problems.push(`${item.id}: ${JSON.stringify(key)} is not a place`)
    for (const place of HARNESS_PLACES) problems.push(...cellProblems(pkg, firstParty, `${item.id} at ${place}`, Object.hasOwn(entry, place) ? entry[place] : undefined, descriptor))
  }
  return problems
}
