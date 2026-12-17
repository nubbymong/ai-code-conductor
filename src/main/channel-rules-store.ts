// src/main/channel-rules-store.ts
import type { ChannelRule } from '../shared/channel-types'
import { readJsonFile, writeJsonFile } from './channel-storage'

const FILE = 'rules.json'
const SCHEMA_VERSION = 1

export const BUILTIN_RULES: ChannelRule[] = [
  { id: 'pr-cascade', name: 'PR Cascade', enabled: true, builtin: true, fireCount: 0,
    when: { event: 'pr:merged', branch: 'main' },
    then: { template: 'PR #{n} merged on main.\nYour branch ({branch}) depends on this change.\nRecommended: rebase, then run tsc.', target: 'dependent-branches' },
    cooldownMs: 30000 },
  { id: 'rate-limit-guard', name: 'Rate-Limit Guard', enabled: true, builtin: true, fireCount: 0,
    when: { event: 'tokenomics:anomaly', headroomBelow: 10 },
    then: { template: 'Rate-limit headroom is {headroom}%. Consider pausing this session.', target: 'anomaly-session' },
    cooldownMs: 300000 },
  { id: 'memory-broadcast', name: 'Memory Broadcast', enabled: true, builtin: true, fireCount: 0,
    when: { event: 'memory:added', scope: 'project' },
    then: { template: 'New project memory added: {entryTitle}\n{entryBody}', target: 'project-sessions' },
    cooldownMs: 300000 },
  { id: 'attention-pulse', name: 'Attention Pulse', enabled: true, builtin: true, fireCount: 0,
    when: { event: 'Notification', matcher: 'idle_prompt', minDurationMs: 120000 },
    then: { template: null, target: 'events-feed-only' } },
]

interface RulesFile {
  schemaVersion: number
  // user-created rules (full records)
  rules: ChannelRule[]
  // overrides applied on top of BUILTIN_RULES, keyed by builtin id
  overrides: Record<string, Partial<ChannelRule>>
}

function seed(): RulesFile {
  return { schemaVersion: SCHEMA_VERSION, rules: [], overrides: {} }
}
function read(): RulesFile {
  const f = readJsonFile<RulesFile>(FILE, seed)
  if (f.schemaVersion !== SCHEMA_VERSION) return seed()
  return { schemaVersion: SCHEMA_VERSION, rules: f.rules ?? [], overrides: f.overrides ?? {} }
}

// Built-ins this app shipped and no longer does, each with the cooldown it
// shipped with. Codex Routing sent a Codex review of a pull request to the
// session that wrote it, and nothing in the app ever made such a review, so it
// could never fire. CI Self-Heal put a note in a session's prompt when a
// workflow run failed; the app no longer does that.
const RETIRED_BUILTINS: { id: string; cooldownMs?: number }[] = [
  { id: 'codex-routing' },
  { id: 'ci-self-heal', cooldownMs: 60000 },
]

// The app's own save of a built-in (saveRule) holds only enabled, cooldownMs,
// fireCount and lastFiredAt; a built-in's trigger, text and target are never
// saved. A saved copy is untouched while it still says what the built-in
// shipped with (switched on, its own cooldown or none saved): its fire count
// and last-fired time are the engine's bookkeeping, not a choice anyone made.
// A copy switched off, given another cooldown or holding anything else was
// changed by someone, so it is kept as it is, and unused: it is never merged,
// listed or fired once its built-in is gone.
function isUntouchedCopy(o: unknown, shippedCooldownMs: number | undefined): boolean {
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return false
  const r = o as Record<string, unknown>
  if (!Object.keys(r).every(k => k === 'enabled' || k === 'cooldownMs' || k === 'fireCount' || k === 'lastFiredAt')) return false
  return (r.enabled === undefined || r.enabled === true) && (r.cooldownMs === undefined || r.cooldownMs === shippedCooldownMs)
}

// The saved overrides without an untouched copy of a retired built-in, or
// null when there is none to drop. User rules (`rules`) are never looked at:
// they hold their own ids, and a save of a built-in's id only ever went to
// `overrides`.
function withoutRetiredCopies(overrides: RulesFile['overrides']): RulesFile['overrides'] | null {
  if (typeof overrides !== 'object' || overrides === null || Array.isArray(overrides)) return null
  const drop = RETIRED_BUILTINS
    .filter(({ id, cooldownMs }) => Object.prototype.hasOwnProperty.call(overrides, id) && isUntouchedCopy(overrides[id], cooldownMs))
    .map(({ id }) => id)
  if (drop.length === 0) return null
  return Object.fromEntries(Object.entries(overrides).filter(([id]) => !drop.includes(id)))
}

// Effective rule list = built-ins (with overrides merged) + user rules.
export function loadRules(): ChannelRule[] {
  const f = read()
  // Once: the first load that finds an untouched copy of a retired built-in
  // writes the file without it, and after that there is none to find. A file
  // of another schema version, or one that could not be read, is never
  // written here: read() hands back an empty seed for it.
  const kept = withoutRetiredCopies(f.overrides)
  if (kept) { f.overrides = kept; writeJsonFile(FILE, f) }
  const merged = BUILTIN_RULES.map(b => ({ ...b, ...(f.overrides[b.id] ?? {}), id: b.id, builtin: true }))
  return [...merged, ...f.rules]
}

export function saveRule(rule: ChannelRule): void {
  const f = read()
  if (BUILTIN_RULES.some(b => b.id === rule.id)) {
    f.overrides[rule.id] = { enabled: rule.enabled, cooldownMs: rule.cooldownMs, fireCount: rule.fireCount, lastFiredAt: rule.lastFiredAt }
  } else {
    const idx = f.rules.findIndex(r => r.id === rule.id)
    if (idx >= 0) f.rules[idx] = rule
    else f.rules.push(rule)
  }
  writeJsonFile(FILE, f)
}

export function deleteRule(id: string): boolean {
  if (BUILTIN_RULES.some(b => b.id === id)) return false  // built-ins cannot be deleted, only disabled
  const f = read()
  f.rules = f.rules.filter(r => r.id !== id)
  writeJsonFile(FILE, f)
  return true
}
