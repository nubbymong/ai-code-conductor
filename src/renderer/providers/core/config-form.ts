// A harness's part of the config editor (2.1.3-beta.39): the one optional
// member of the renderer descriptor (RendererProviderDescriptor.configForm),
// set in each harness's own package, that the editor (components/ConfigEditor.tsx)
// reads and nothing else. The values of a harness's own options, what its
// permission list is, the rule its extra arguments are held to, the rows it
// draws beyond the shared ones and where each of its option fields is set all
// stay in its package, so the editor names no harness. Pure: no store, no
// bridge. The config and the record it works over are left open here (the
// core names no store): a member is written over the saved config
// (`ConfigForm<TerminalConfig>`) and registered as it is, as the model
// control's is; the editor is its only reader.
import type { ModelRegistry } from '../../../shared/model-registry'

/** Where a row applies: both places a session can run, this computer only, or a machine only. */
export type RowWhere = 'both' | 'local' | 'machine'

/** What an accepted argument warns of: a word of one to three for the state, the whole warning for its hover. */
export interface ArgWarning {
  readonly word: string
  readonly title: string
}

/** One choice of a harness's permission list. */
export interface PermissionChoice {
  readonly value: string
  readonly label: string
  /** What it means, said on a rest of the pointer. */
  readonly hint?: string
  /** A choice that switches safety prompts off: a red state word, the whole consequence as its hover. */
  readonly tone?: 'danger'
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
}

/** What the editor knows of the machine a config runs on, for the rule its arguments are held to. */
export interface FormHostInput {
  ssh: { remoteOs?: 'auto' | 'unix' | 'windows'; username: string; host: string; port: number } | null
  platform: string | null | undefined
  /** The added machines' systems (shared/remote-os.ts MachineSystem), or null while they are not read. */
  systems: readonly object[] | null
}

export interface ConfigForm<Cfg> {
  /** The rows this harness draws beyond the shared ones of an agent tab,
   *  keyed by ux id, and where; a row a harness names here replaces the
   *  shared answer for it. */
  readonly rows: Readonly<Record<string, RowWhere>>
  /** Each field of the harness's own options, by name: the ux id of the row
   *  that sets it, or `carried: <where it is written>` for a field no row
   *  sets (the retired ones round-trip). A closed table: the editor's own
   *  table of every config field reads it. */
  readonly optionPlaces: Readonly<Record<string, string>>
  readonly permissions: readonly PermissionChoice[]
  /** The permission a config that never chose has (the value, one of `permissions`). */
  readonly defaultPermission: string
  /** The harness takes an account the config names (a row, "Account"). */
  readonly hasAccount: boolean
  /** The values of the config's options for this harness; none (undefined) is a new config. */
  readonly read: (config: Partial<Cfg> | undefined, registry: ModelRegistry) => FormValues
  /** Can `model` run `effort`? '' (Default) always can; a model the registry does not place runs every level. */
  readonly effortRuns: (registry: ModelRegistry, model: string, effort: string) => boolean
  /** What a save writes of this harness's own options: the options when it is the tab saved, what is kept (or nothing) when it is not. */
  readonly write: (active: boolean, values: FormValues, initial: Partial<Cfg> | undefined) => Partial<Cfg>
  /** The model and effort a start record of this harness reads (after a pick of the model control, saved for the next start). */
  readonly fromRecord: (record: object) => { model: string; effort: string }
  /** The words the harness's extra arguments are read on (a machine's system, or this computer's). */
  readonly launchHost: (input: FormHostInput) => unknown
  /** The rule the extra arguments are held to: why one is refused, or null. */
  readonly extraArgsProblem: (value: string, host: unknown) => string | null
  /** What an accepted argument warns of (a channel, Bypass in the cycle): one state each, in the order the rule gives them. */
  readonly extraArgsWarnings: (value: string, host: unknown) => readonly ArgWarning[]
}

/** The member as the core holds it: the config left open (the contract of
 *  the one cast, as the model control's: a member is written over the saved
 *  config and registered as it is; the editor is its only reader). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RendererConfigForm = ConfigForm<any>
