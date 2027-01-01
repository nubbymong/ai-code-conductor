// A harness's part of the config editor (2.1.3-beta.39): the one optional
// member of the renderer descriptor (RendererProviderDescriptor.configForm),
// set in each harness's own package, that the editor (components/ConfigEditor.tsx)
// reads and nothing else. The rows of a harness's own options are data: which
// rows, in which order, their words, control and choices, and the option field
// each one reads and writes. The editor draws the control a row names; what is
// read from a config and what a save writes are worked out here from the same
// rows. The few answers that are rules (which effort a model runs, the extra
// arguments' refusals and warnings) are the harness's functions. Pure: no
// store, no bridge. The config and the record it works over are left open here
// (the core names no store).
import type { ModelRegistry } from '../../../shared/model-registry'
import { readOptions } from '../../../shared/providers/options'
import type { ProviderId } from '../../../shared/providers'
import type { OptionsPart } from './options'

/** Where a row applies: both places a session can run, this computer only, or a machine only. */
export type RowWhere = 'both' | 'local' | 'machine'

/** The groups under More that a harness's row can be drawn in. */
export type FormGroup = 'permissions' | 'secrets' | 'startup' | 'session' | 'organise'

/** What an accepted argument warns of: a word of one to three for the state, the whole warning for its hover. */
export interface ArgWarning {
  readonly word: string
  readonly title: string
}

/** One choice of a list row. */
export interface PermissionChoice {
  readonly value: string
  readonly label: string
  /** What it means, said on a rest of the pointer. */
  readonly hint?: string
  /** A choice that switches safety prompts off: a red state word, the whole consequence as its hover. */
  readonly tone?: 'danger'
}

interface RowAt {
  /** The row's ux id. */
  readonly row: string
  readonly where: RowWhere
}

interface FieldAt extends RowAt {
  /** The option field the row reads and writes. */
  readonly key: string
}

/** A row drawn under More, in its group, by its own words. */
interface GroupedAt extends FieldAt {
  readonly group: FormGroup
  readonly label: string
  readonly hint?: string
  readonly testId: string
}

/** One row of a harness's own options. The editor has a control for each `control` word. */
export type OptionRow =
  /** The model picker. `newConfig`: the model a new config starts on; `earlier`: a config field an earlier version wrote it in. */
  | (FieldAt & { readonly control: 'model'; readonly newConfig: string | ((registry: ModelRegistry) => string); readonly earlier?: string })
  /** The effort picker. */
  | (FieldAt & { readonly control: 'effort' })
  /**
   * A list. `absent`: the choice with no field, and what a new config starts on; `absentSaved`: what a saved config with no
   * field reads instead; `omitsAbsent`: choosing `absent` stores nothing. `holds`: its value is the permission the editor
   * says in the group's line and warns of.
   */
  | (GroupedAt & { readonly control: 'list'; readonly choices: readonly PermissionChoice[]; readonly absent: string; readonly absentSaved?: string; readonly omitsAbsent?: true; readonly holds?: 'permission' })
  /**
   * A switch, on unless the field says otherwise: only an off is stored, as false, or as true where the field says the
   * opposite (`inverted`). `holds`: the value the group's line names.
   */
  | (GroupedAt & { readonly control: 'switch'; readonly inverted?: true; readonly holds?: 'logging' | 'autoMemory' })
  /** The extra arguments, on the Arguments row. */
  | (FieldAt & { readonly control: 'arguments' })
  /** The account rows: the account the config names, and its confirmation. */
  | (RowAt & { readonly control: 'account' | 'account-confirm' })

type FieldRowOf<R> = R extends { readonly key: string } ? Omit<R, 'key'> : never
/** A row that sets a field, as a package lists it under the field's name. */
export type FieldRow = FieldRowOf<OptionRow>

/** The rows of a package's list by field name, in the order listed (a save writes the fields in it). */
export function rowsOfFields(fields: Readonly<Record<string, FieldRow>>): OptionRow[] {
  return Object.entries(fields).map(([key, row]) => ({ ...row, key }) as OptionRow)
}

/** The values of the harness's own options, as the editor holds them. */
export interface FormValues {
  /** The model by its id; '' is Default. */
  model: string
  /** The effort level; '' is Default. */
  effort: string
  /** The value of one of the harness's permission choices. */
  permission: string
  /** The extra CLI arguments as one string, joined by single spaces. */
  extraArgs: string
  /** Conversation logs are indexed. */
  logging: boolean
  /** The harness writes its own auto memory. */
  autoMemory: boolean
  /** The values of the harness's other rows, by field name. */
  more?: Record<string, string | boolean>
}

/** What the editor knows of the machine a config runs on, for the rule its arguments are held to. */
export interface FormHostInput {
  ssh: { remoteOs?: 'auto' | 'unix' | 'windows'; username: string; host: string; port: number } | null
  platform: string | null | undefined
  /** The added machines' systems (shared/remote-os.ts MachineSystem), or null while they are not read. */
  systems: readonly object[] | null
}

export interface ConfigForm {
  /** The rows of the harness's own options, in order. */
  readonly rows: readonly OptionRow[]
  /** Each field of the options that no row sets, with why: it round-trips. */
  readonly carried: Readonly<Record<string, string>>
  /** What a save of another harness's config does with these options: keeps what was saved, or drops them. */
  readonly notSaved: 'keep' | 'drop'
  /** A save keeps the saved fields that no row writes. */
  readonly keepsUnset?: true
  /** Can `model` run `effort`? '' (Default) always can; a model the registry does not place runs every level. */
  readonly effortRuns: (registry: ModelRegistry, model: string, effort: string) => boolean
  /** The words the harness's extra arguments are read on (a machine's system, or this computer's). */
  readonly launchHost: (input: FormHostInput) => unknown
  /** The rule the extra arguments are held to: why one is refused, or null. */
  readonly extraArgsProblem: (value: string, host: unknown) => string | null
  /** What an accepted argument warns of (a channel, Bypass in the cycle): one state each, in the order the rule gives them. */
  readonly extraArgsWarnings: (value: string, host: unknown) => readonly ArgWarning[]
}

/** The member as the core holds it. */
export type RendererConfigForm = ConfigForm

/** A harness as far as its options' values are concerned: its id, where its options are and its rows. */
export interface FormHarness {
  readonly id: ProviderId
  readonly options?: OptionsPart
  readonly configForm: ConfigForm
}

const newModel = (row: Extract<OptionRow, { control: 'model' }>, registry: ModelRegistry): string =>
  (typeof row.newConfig === 'string' ? row.newConfig : row.newConfig(registry))

/** The model a new config of the harness starts on; '' where it has no model row. */
export function newConfigModel(form: ConfigForm, registry: ModelRegistry): string {
  const row = form.rows.find((r) => r.control === 'model')
  return row?.control === 'model' ? newModel(row, registry) : ''
}

/** The list whose value is the harness's permission. */
export function permissionRow(form: ConfigForm | undefined): Extract<OptionRow, { control: 'list' }> | undefined {
  return form?.rows.find((r): r is Extract<OptionRow, { control: 'list' }> => r.control === 'list' && r.holds === 'permission')
}

/** The harness takes an account the config names. */
export const takesAccount = (form: ConfigForm | undefined): boolean => !!form?.rows.some((r) => r.control === 'account')

/** Each field of the harness's options by name: the ux id of the row that sets it, or `carried: <why>`. */
export function optionPlacesOf(form: ConfigForm): Readonly<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const r of form.rows) if ('key' in r) out[r.key] = r.row
  for (const [key, why] of Object.entries(form.carried)) out[key] = `carried: ${why}`
  return out
}

/**
 * The values of a config's options for the harness; no config (undefined) is a
 * new one. A stored value is taken as it is, and an edit reopens what is stored
 * ('' is Default), never what a new config starts on.
 */
export function readFormValues(harness: FormHarness, config: object | undefined, registry: ModelRegistry): FormValues {
  const form = harness.configForm
  const o = readOptions<Record<string, unknown>>(config, harness.id, harness.options?.field)
  const values: Record<string, unknown> = { model: '', effort: '', permission: '', extraArgs: '', logging: true, autoMemory: true }
  const more: Record<string, unknown> = {}
  let effortField: string | undefined
  for (const r of form.rows) {
    if (r.control === 'model') {
      values.model = config ? (o?.[r.key] ?? (r.earlier ? (config as Record<string, unknown>)[r.earlier] : undefined) ?? '') : newModel(r, registry)
    } else if (r.control === 'effort') {
      effortField = r.key
    } else if (r.control === 'arguments') {
      values.extraArgs = o?.[r.key] ?? ''
    } else if (r.control === 'list') {
      const value = o?.[r.key] ?? (config ? (r.absentSaved ?? r.absent) : r.absent)
      if (r.holds) values[r.holds] = value
      else more[r.key] = value
    } else if (r.control === 'switch') {
      const on = o?.[r.key] !== !!r.inverted
      if (r.holds) values[r.holds] = on
      else more[r.key] = on
    }
  }
  // Read once the model is: a level the model cannot run opens as Default.
  const saved = ((effortField ? o?.[effortField] : undefined) ?? '') as string
  values.effort = form.effortRuns(registry, values.model as string, saved) ? saved : ''
  if (Object.keys(more).length) values.more = more
  return values as unknown as FormValues
}

/** What a save of the harness's own config writes of its options, from the values and what the config held. */
export function writtenOptions(form: ConfigForm, v: FormValues, held: unknown): Record<string, unknown> {
  // Spread-then-set keeps the fields no row sets.
  const out: Record<string, unknown> = form.keepsUnset ? { ...(held as object | undefined) } : {}
  for (const r of form.rows) {
    if (r.control === 'model') out[r.key] = v.model || undefined
    else if (r.control === 'effort') out[r.key] = v.effort || undefined
    else if (r.control === 'arguments') out[r.key] = v.extraArgs.trim() || undefined
    else if (r.control === 'list') {
      const value = r.holds ? v[r.holds] : v.more?.[r.key]
      out[r.key] = r.omitsAbsent ? (value && value !== r.absent ? value : undefined) : value
    } else if (r.control === 'switch') {
      const on = r.holds ? v[r.holds] : v.more?.[r.key]
      out[r.key] = on ? undefined : !!r.inverted
    }
  }
  return out
}

/** The model and effort a start record of the harness reads (after a pick of the model control, saved for the next start). */
export function formValuesOfRecord(harness: FormHarness, record: object): { model: string; effort: string } {
  const kept = harness.options ? harness.options.toSaved(record, true) : readOptions(record, harness.id, undefined)
  const of = (control: 'model' | 'effort'): string => {
    const row = harness.configForm.rows.find((r): r is Extract<OptionRow, { control: 'model' | 'effort' }> => r.control === control)
    return ((row ? (kept as Record<string, unknown> | undefined)?.[row.key] : undefined) ?? '') as string
  }
  return { model: of('model'), effort: of('effort') }
}
