// The one line each group of the editor says of itself while it is shut
// (2.1.3-beta.39): a pure function of the draft, so every group reads one
// rule and the More line, closed, can name the groups that hold a set value.
// The lines are the approved mockup's ("Ask each time", "API token",
// "2 arguments · after connecting: source env.sh · 1 variable", "Multi spawn
// ×2 · logs indexed · Watchdog default · Quick Start pin", "Group: Maps"), the
// parts of them this build has. A group says "Default" or "None" while
// nothing in it is set. A row that only an assistant has, which these words do
// not know, is said by its own label or choice once it is changed.
//
// A line is parts, each part pieces: the app's words, and the user's own text
// ({ user }: a command, a group's name), which the window marks as data for
// the no-sentence rule. `summaries` is the line as one string.
import type { FormValues } from '../../providers/core'
import { getRendererProvider, permissionRow } from '../../providers/core'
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
  /** Group names, by id. */
  groupName: (id: string) => string | undefined
  /** This save writes a sudo password (draft.ts savesSudo): the Secrets line names it only then. Not given, a stored or typed one counts. */
  sudoSaved?: boolean
}

/** The names of the saved groups, read from the store. */
export function summaryNames(): SummaryInput {
  const s = useConfigStore.getState()
  return {
    groupName: (id) => s.groups.find((g) => g.id === id)?.name,
  }
}

/**
 * What a group says of the assistant's rows the app has no words of its own
 * for: each one drawn here whose value is not the one a new config starts on,
 * a switch by its label and "off", a list by its choice's label. Their values
 * are the draft's `more`, so a row with `holds` says nothing here.
 */
function ownRows(d: Draft, g: GroupId): LinePart[] {
  if (d.harness === 'terminal') return []
  const more = d.values[d.harness]?.more
  const drawn = rowsFor(d.harness, d.where)
  return (getRendererProvider(d.harness).configForm?.rows ?? []).flatMap((r): LinePart[] => {
    if (!('group' in r) || r.group !== g || !drawn.has(r.row)) return []
    const value = more?.[r.key]
    if (r.control === 'switch') return value === false ? [[`${r.label} off`]] : []
    return value === undefined || value === r.absent ? [] : [[r.choices.find((c) => c.value === value)?.label ?? String(value)]]
  })
}

function permissions(d: Draft): LinePart[] {
  if (d.harness === 'terminal') return [[d.termElevated ? 'Elevated' : 'Not elevated']]
  const v = valuesOf(d) as FormValues
  const list = permissionRow(getRendererProvider(d.harness).configForm)
  const own = ownRows(d, 'permissions')
  // An assistant with no permission list says its own rows alone.
  if (!list && own.length) return own
  return [[list?.choices.find((c) => c.value === v.permission)?.label ?? v.permission], ...own]
}

function secrets(d: Draft, sudoSaved?: boolean): LinePart[] {
  const out: LinePart[] = []
  if (d.harness === 'terminal' && d.where === 'local' && (d.storedSecret || d.secretArg)) out.push(['Secret'])
  if (d.where === 'machine' && (keepsPassword(d) || d.sshPassword)) out.push(['SSH password'])
  if (d.where === 'machine' && (sudoSaved ?? (keepsSudo(d) || d.sudoPassword))) out.push(['Sudo password'])
  out.push(...ownRows(d, 'secrets'))
  return out.length ? out : [['None']]
}

function startup(d: Draft): LinePart[] {
  const out: LinePart[] = []
  const v = valuesOf(d)
  const chips = argChips(d.harness === 'terminal' ? d.termArgs : v?.extraArgs ?? '')
  if (chips.length) out.push([count(chips.length, 'argument', 'arguments')])
  if (d.harness === 'terminal' && d.where === 'local' && d.termCommand.trim()) out.push(['command: ', { user: d.termCommand.trim() }])
  if (d.where === 'machine' && d.postCommand.trim()) out.push(['after connecting: ', { user: d.postCommand.trim() }])
  out.push(...ownRows(d, 'startup'))
  return out.length ? out : [['Default']]
}

function session(d: Draft): LinePart[] {
  const rows = rowsFor(d.harness, d.where)
  const v = valuesOf(d)
  const out: LinePart[] = []
  // Persistent is the default on a machine: the line says it only when it is off.
  if (rows.has('session-persistent') && !persistent(d).on) out.push(['Persistent off'])
  if (rows.has('session-new-conversation') && d.alwaysNew) out.push(['New conversation each time'])
  if (d.multi) out.push([`Multi spawn ×${copiesShown(d)}`])
  if (rows.has('session-logs') && v) out.push([v.logging ? 'transcripts indexed' : 'transcripts off'])
  if (rows.has('session-auto-memory') && v && !v.autoMemory) out.push(['auto memory off'])
  out.push(...ownRows(d, 'session'))
  if (d.pinned) out.push(['Quick Start pin'])
  return out.length ? out : [['Default']]
}

function organise(d: Draft, n: SummaryInput): LinePart[] {
  const out: LinePart[] = []
  if (d.groupId) out.push(['Group: ', n.groupName(d.groupId) !== undefined ? { user: n.groupName(d.groupId) as string } : 'removed'])
  out.push(...ownRows(d, 'organise'))
  return out.length ? out : [['None']]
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
  if (ownRows(d, g).length) return true
  const v = valuesOf(d)
  switch (g) {
    case 'permissions': {
      if (d.harness === 'terminal') return d.termElevated
      const list = permissionRow(getRendererProvider(d.harness).configForm)
      return !!v && !!list && v.permission !== list.absent
    }
    case 'secrets': return text(secrets(d, sudoSaved)) !== 'None'
    case 'startup': return text(startup(d)) !== 'Default'
    case 'session': return d.multi || d.pinned || (!!v && (d.alwaysNew || !v.logging || !v.autoMemory)) || (d.where === 'machine' && !persistent(d).on)
    case 'organise': return !!d.groupId
  }
}
