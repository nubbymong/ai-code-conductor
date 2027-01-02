// A harness's own options in the window (the optional `options` member of the
// renderer descriptor): where they are on a config and a saved tab
// (shared/providers/options.ts), what they give a tab's record, and what a
// saved tab keeps of that record. A harness without the member keeps its
// options in `harnessOptions`, and a tab's record carries that slot as it is.
// Pure: no store, no bridge.
import { DEFAULT_PROVIDER_ID, isProviderId, type ProviderId } from '../../../shared/providers'
import { ownEntry, readOptions, writeOptions, type HarnessOptions } from '../../../shared/providers/options'
import { listRendererProviders, tryGetRendererProvider } from './registry'

export interface OptionsPart {
  /** The field of a config and of a saved tab that holds them. */
  readonly field: string
  /** What they give a tab's record, at a launch from a config and at a restore of a saved tab. */
  readonly toRecord: (options: unknown) => object
  /** What a saved tab keeps of them, from the tab's record; `own`: the tab is this harness's. */
  readonly toSaved: (record: object, own: boolean) => unknown
}

/**
 * What the options on `source` (a config or a saved tab) give a tab's record:
 * every harness's, as a record may hold another's too (a config whose harness
 * was changed keeps them), and the tab's own last, so that for a field two of
 * them give, the tab's own answers, with nothing too.
 */
export function recordOptions(provider: ProviderId | undefined, source: object): object {
  const own = provider ?? DEFAULT_PROVIDER_ID
  const out: Record<string, unknown> = {}
  const ordered = [...listRendererProviders()].sort((a, b) => Number(a.id === own) - Number(b.id === own))
  for (const { id, options } of ordered) {
    if (options) Object.assign(out, options.toRecord(readOptions<unknown>(source, id, options.field)))
  }
  return out
}

/** What a saved tab keeps of a record's options: each harness's field, in the registry's order, and the slot for a tab whose harness keeps them there. */
export function savedOptions(provider: ProviderId | undefined, record: object): object {
  const own = provider ?? DEFAULT_PROVIDER_ID
  const out: Record<string, unknown> = {}
  for (const { id, options } of listRendererProviders()) {
    if (options) Object.assign(out, writeOptions(record, id, options.field, options.toSaved(record, id === own)))
  }
  return { ...out, ...carriedOptions(provider, record) }
}

/** The fields of a config or a saved tab that harnesses keep their options in, the slot aside. */
export function optionFields(): readonly string[] {
  return listRendererProviders().flatMap((d) => (d.options ? [d.options.field] : []))
}

/**
 * What the options of a tab's own harness say of indexing its conversations:
 * false is the opt-out, anything else is on. An entry that names a harness the
 * app does not have (a Terminal only one still starts) is read by the default
 * harness's options.
 */
export function loggingOption(provider: ProviderId | undefined, source: object): boolean | undefined {
  const harness = tryGetRendererProvider(isProviderId(provider) ? provider : DEFAULT_PROVIDER_ID)
  return harness ? readOptions<{ loggingEnabled?: boolean }>(source, harness.id, harness.options?.field)?.loggingEnabled : undefined
}

/**
 * The `harnessOptions` a tab takes from `source` (its config at a launch, its
 * saved entry at a restore, its record at a save): the whole slot, for a tab
 * whose harness keeps its options there; nothing for any other. A value that is
 * not a set of entries is not taken.
 */
export function carriedOptions(provider: ProviderId | undefined, source: { harnessOptions?: unknown }): { harnessOptions?: HarnessOptions } {
  const harness = tryGetRendererProvider(provider ?? DEFAULT_PROVIDER_ID)
  const slot = source.harnessOptions
  return harness && !harness.options && slot && typeof slot === 'object' && !Array.isArray(slot) ? { harnessOptions: slot as HarnessOptions } : {}
}

/**
 * What a tab's start carries of its record's slot: its own harness's entry
 * alone, for a harness that keeps its options there; nothing for any other,
 * and nothing where the record holds none.
 */
export function sentOptions(provider: ProviderId | undefined, record: { harnessOptions?: unknown } | undefined): { harnessOptions?: HarnessOptions } {
  return ownEntry(carriedOptions(provider, record ?? {}), provider ?? DEFAULT_PROVIDER_ID)
}
