// The one line each group of the editor says of itself while it is shut
// (2.1.3-beta.39): a pure function of the draft, so every group reads one
// rule and the More line, closed, can name the groups that hold a set value.
// The lines are the approved mockup's ("Ask each time", "API token",
// "2 arguments · after connecting: source env.sh · 1 variable", "Multi spawn
// ×2 · logs indexed · Watchdog default · Quick Start pin", "Group: Maps"), the
// parts of them this build has. A group says "Default" or "None" while
// nothing in it is set.
//
// A line is parts, each part pieces: the app's words, and the user's own text
// ({ user }: a command, a group's name), which the window marks as data for
// the no-sentence rule. `summaries` is the line as one string.
import type { FormValues } from '../../providers/core'
import { getRendererProvider } from '../../providers/core'
import { useConfigStore } from '../../stores/configStore'
import { GROUP_IDS, rowsFor, type GroupId } from './places'
import { copiesShown, keepsPassword, keepsSudo, persistent, valuesOf, type Draft } from './draft'
import { argChips } from './args'

export const DOT = ' · '

/** One piece of a line: the app's words, or the user's own text. */
export type LinePiece = string | { user: string }
/** One item of a line, between two dots. */
export type LinePart = readonly LinePiece[]

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

export interface SummaryInput {
  /** Group and section names, by id. */
  groupName: (id: string) => string | undefined
  sectionName: (id: string) => string | undefined
  /** This save writes a sudo password (draft.ts savesSudo): the Secrets line names it only then. Not given, a stored or typed one counts. */
  sudoSaved?: boolean
}

/** The names of the saved groups and sections, read from the store. */
export function summaryNames(): SummaryInput {
  const s = useConfigStore.getState()
  return {
    groupName: (id) => s.groups.find((g) => g.id === id)?.name,
    sectionName: (id) => s.sections.find((x) => x.id === id)?.name,
  }
}

function permissions(d: Draft): LinePart[] {
  if (d.harness === 'terminal') return [[d.termElevated ? 'Elevated' : 'Not elevated']]
  const v = valuesOf(d) as FormValues
  const choices = getRendererProvider(d.harness).configForm?.permissions ?? []
  return [[choices.find((c) => c.value === v.permission)?.label ?? v.permission]]
}

function secrets(d: Draft, sudoSaved?: boolean): LinePart[] {
  const out: LinePart[] = []
  if (d.harness === 'terminal' && d.where === 'local' && (d.storedSecret || d.secretArg)) out.push(['Secret'])
  if (d.where === 'machine' && (keepsPassword(d) || d.sshPassword)) out.push(['SSH password'])
  if (d.where === 'machine' && (sudoSaved ?? (keepsSudo(d) || d.sudoPassword))) out.push(['Sudo password'])
  return out.length ? out : [['None']]
}

function startup(d: Draft): LinePart[] {
  const out: LinePart[] = []
  const v = valuesOf(d)
  const chips = argChips(d.harness === 'terminal' ? d.termArgs : v?.extraArgs ?? '')
  if (chips.length) out.push([count(chips.length, 'argument', 'arguments')])
  if (d.harness === 'terminal' && d.where === 'local' && d.termCommand.trim()) out.push(['command: ', { user: d.termCommand.trim() }])
  if (d.where === 'machine' && d.postCommand.trim()) out.push(['after connecting: ', { user: d.postCommand.trim() }])
  return out.length ? out : [['Default']]
}

function session(d: Draft): LinePart[] {
  const rows = rowsFor(d.harness, d.where)
  const v = valuesOf(d)
  const out: LinePart[] = []
  // Persistent is the default on a machine: the line says it only when it is off.
  if (rows.has('session-persistent') && !persistent(d).on) out.push(['Persistent off'])
  if (d.multi) out.push([`Multi spawn ×${copiesShown(d)}`])
  if (rows.has('session-logs') && v) out.push([v.logging ? 'transcripts indexed' : 'transcripts off'])
  if (rows.has('session-auto-memory') && v && !v.autoMemory) out.push(['auto memory off'])
  if (d.pinned) out.push(['Quick Start pin'])
  return out.length ? out : [['Default']]
}

function organise(d: Draft, n: SummaryInput): LinePart[] {
  if (d.groupId) return [['Group: ', n.groupName(d.groupId) !== undefined ? { user: n.groupName(d.groupId) as string } : 'removed']]
  if (d.sectionId) return [['Section: ', n.sectionName(d.sectionId) !== undefined ? { user: n.sectionName(d.sectionId) as string } : 'removed']]
  return [['None']]
}

const text = (parts: readonly LinePart[]): string => parts.map((p) => p.map((x) => (typeof x === 'string' ? x : x.user)).join('')).join(DOT)

/** Each group's line as parts, for the editor to draw. */
export function summaryParts(d: Draft, n: SummaryInput = summaryNames()): Record<GroupId, LinePart[]> {
  return {
    permissions: permissions(d),
    secrets: secrets(d, n.sudoSaved),
    startup: startup(d),
    session: session(d),
    organise: organise(d, n),
  }
}

/** Each group's one line. */
export function summaries(d: Draft, n: SummaryInput = summaryNames()): Record<GroupId, string> {
  const parts = summaryParts(d, n)
  return Object.fromEntries(GROUP_IDS.map((g) => [g, text(parts[g])])) as Record<GroupId, string>
}

/** Does the group hold a value that is not the default (the More line, shut, names it)? */
export function holdsValue(d: Draft, g: GroupId, sudoSaved?: boolean): boolean {
  const v = valuesOf(d)
  switch (g) {
    case 'permissions': return d.harness === 'terminal' ? d.termElevated : !!v && v.permission !== getRendererProvider(d.harness).configForm?.defaultPermission
    case 'secrets': return text(secrets(d, sudoSaved)) !== 'None'
    case 'startup': return text(startup(d)) !== 'Default'
    case 'session': return d.multi || d.pinned || (!!v && (!v.logging || !v.autoMemory)) || (d.where === 'machine' && !persistent(d).on)
    case 'organise': return !!d.groupId || !!d.sectionId
  }
}
