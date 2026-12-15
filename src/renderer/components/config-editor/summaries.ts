// The one line each group of the editor says of itself while it is shut
// (2.1.3-beta.39): a pure function of the draft, so every group reads one
// rule and the More line, closed, can name the groups that hold a set value.
// The lines are the approved mockup's ("Ask each time", "API token",
// "2 arguments · after connecting: source env.sh · 1 variable", "Multi spawn
// ×2 · logs indexed · Watchdog default · Quick Start pin", "Group: Maps"), the
// parts of them this build has. A group says "Default" or "None" while
// nothing in it is set.
import type { FormValues } from '../../providers/core'
import { getRendererProvider } from '../../providers/core'
import { useConfigStore } from '../../stores/configStore'
import { GROUP_IDS, rowsFor, type GroupId } from './places'
import { copiesShown, valuesOf, type Draft } from './draft'

const DOT = ' \u00b7 '

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
const words = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length

export interface SummaryInput {
  /** Group and section names, by id. */
  groupName: (id: string) => string | undefined
  sectionName: (id: string) => string | undefined
}

/** The names of the saved groups and sections, read from the store. */
export function summaryNames(): SummaryInput {
  const s = useConfigStore.getState()
  return {
    groupName: (id) => s.groups.find((g) => g.id === id)?.name,
    sectionName: (id) => s.sections.find((x) => x.id === id)?.name,
  }
}

function permissions(d: Draft): string {
  if (d.harness === 'terminal') return d.termElevated ? 'Elevated' : 'Not elevated'
  const v = valuesOf(d) as FormValues
  const choices = getRendererProvider(d.harness).configForm?.permissions ?? []
  return choices.find((c) => c.value === v.permission)?.label ?? v.permission
}

function secrets(d: Draft): string {
  const out: string[] = []
  if (d.harness === 'terminal' && d.where === 'local' && (d.storedSecret || d.secretArg)) out.push('Secret argument')
  if (d.where === 'machine' && (d.storedPassword || d.sshPassword)) out.push('SSH password')
  if (d.where === 'machine' && (d.storedSudo || d.sudoPassword)) out.push('Sudo password')
  return out.length ? out.join(DOT) : 'None'
}

function startup(d: Draft): string {
  const out: string[] = []
  const v = valuesOf(d)
  const args = d.harness === 'terminal' ? d.termArgs : v?.extraArgs ?? ''
  if (words(args)) out.push(count(words(args), 'argument', 'arguments'))
  if (d.harness === 'terminal' && d.where === 'local' && d.termCommand.trim()) out.push(`command: ${d.termCommand.trim()}`)
  if (d.where === 'machine' && d.postCommand.trim()) out.push(`after connecting: ${d.postCommand.trim()}`)
  return out.length ? out.join(DOT) : 'Default'
}

function session(d: Draft): string {
  const rows = rowsFor(d.harness, d.where)
  const v = valuesOf(d)
  const out: string[] = []
  if (rows.has('session-persistent') && d.detachable) out.push('Persistent')
  if (d.multi) out.push(`Multi spawn \u00d7${copiesShown(d)}`)
  if (rows.has('session-logs') && v) out.push(v.logging ? 'logs indexed' : 'logs off')
  if (rows.has('session-auto-memory') && v && !v.autoMemory) out.push('auto memory off')
  if (d.pinned) out.push('Quick Start pin')
  return out.length ? out.join(DOT) : 'Default'
}

function organise(d: Draft, n: SummaryInput): string {
  const out: string[] = []
  if (d.groupId) out.push(`Group: ${n.groupName(d.groupId) ?? 'removed'}`)
  else if (d.sectionId) out.push(`Section: ${n.sectionName(d.sectionId) ?? 'removed'}`)
  return out.length ? out.join(DOT) : 'None'
}

/** Each group's one line. */
export function summaries(d: Draft, n: SummaryInput = summaryNames()): Record<GroupId, string> {
  return {
    permissions: permissions(d),
    secrets: secrets(d),
    startup: startup(d),
    session: session(d),
    organise: organise(d, n),
  }
}

/** Does the group hold a value that is not the default (the More line, shut, names it)? */
export function holdsValue(d: Draft, g: GroupId): boolean {
  const v = valuesOf(d)
  switch (g) {
    case 'permissions': return d.harness === 'terminal' ? d.termElevated : !!v && v.permission !== getRendererProvider(d.harness).configForm?.defaultPermission
    case 'secrets': return secrets(d) !== 'None'
    case 'startup': return startup(d) !== 'Default'
    case 'session': return d.multi || d.pinned || (!!v && (!v.logging || !v.autoMemory)) || (d.where === 'machine' && !d.detachable)
    case 'organise': return !!d.groupId || !!d.sectionId
  }
}

export const GROUP_ORDER: readonly GroupId[] = GROUP_IDS
