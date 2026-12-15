// The spawn request's check, as the IPC door runs it: the shared schema
// (spawnOptionsSchema) and then each registered harness's check of the fields
// it owns (requestPartProblems, SessionProvider.spawnPart). A test of a field
// one harness owns goes through here, whichever harness it is; it names none.
import { spawnOptionsSchema } from '../../src/main/ipc/pty-handlers'
import { composeProviders } from '../../src/main/providers/compose'
import { requestPartProblems, tryGetProvider, _resetProviderRegistryForTest } from '../../src/main/providers/core'
import { windowPartOf } from '../../src/main/providers/spawn-part'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS } from '../../src/shared/providers/ids'

let composed = false
function registered(): void {
  if (composed) return
  _resetProviderRegistryForTest()
  composeProviders()
  composed = true
}

/** The request as the door took it, the harness fields each package checked included; throws as the door does. */
export function doorParse(request: unknown): Record<string, unknown> | undefined {
  registered()
  const shared = spawnOptionsSchema.parse(request) as Record<string, unknown> | undefined
  const provider = (request as { provider?: string } | undefined)?.provider ?? DEFAULT_PROVIDER_ID
  const problems = requestPartProblems(request, provider as never)
  if (problems.length) throw new Error(problems.join('; '))
  if (!shared) return shared
  const parts: Record<string, unknown> = {}
  for (const id of PROVIDER_IDS) {
    const contract = tryGetProvider(id)?.spawnPart
    const taken = contract?.parse(windowPartOf(contract, request), 'window')
    if (taken?.ok) Object.assign(parts, taken.part)
  }
  return { ...shared, ...parts }
}

/** doorParse that answers instead of throwing: `{ success, data }` or `{ success: false, error: { message } }`. */
export function doorSafeParse(request: unknown): { success: true; data: Record<string, unknown> | undefined } | { success: false; error: { message: string } } {
  try {
    return { success: true, data: doorParse(request) }
  } catch (err) {
    return { success: false, error: { message: err instanceof Error ? err.message : String(err) } }
  }
}
