// 2.1.3-beta.44: the version the last Check of a machine read goes into the
// comparison the local one goes into (each package's `setup.versionCheck`,
// asked through the registry), with the machine's name in the finding. Nothing
// is read here and nothing is timed: the caller gives the machines as their
// records hold them, when the list changes. A finding goes once a later Check
// reads a version that no longer raises it, or the machine leaves the list.
import type { SentinelFinding } from '../../shared/sentinel-types'
import type { ProviderId } from '../../shared/providers'
import type { ProviderVersionCheck } from '../providers/core'

/** One machine as its record holds it: its id, its name, and the version of each assistant its last Check read. */
export interface MachineVersions {
  did: string
  name: string
  versions: Readonly<Partial<Record<ProviderId, string>>>
}

const PREFIX = 'machine:'
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?$/
const idPrefix = (did: string): string => `${PREFIX}${did}:`

/** The assistants whose version a machine's last Check read. */
function readVersions(m: MachineVersions): Array<[ProviderId, string]> {
  return (Object.entries(m.versions) as Array<[ProviderId, string | undefined]>)
    .filter((e): e is [ProviderId, string] => typeof e[1] === 'string' && VERSION_RE.test(e[1]))
}

/** What the machines' versions raise: each assistant's own findings for that version, under an id and a title that
 *  name the machine. An assistant with no check, or a version that did not read, raises nothing. */
export function machineVersionFindings(machines: readonly MachineVersions[], checkOf: (id: ProviderId) => ProviderVersionCheck | null): SentinelFinding[] {
  const out: SentinelFinding[] = []
  for (const m of machines) {
    for (const [id, version] of readVersions(m)) {
      for (const f of checkOf(id)?.raised(version, { onMachine: true }) ?? []) {
        out.push({
          ...f,
          id: `${idPrefix(m.did)}${f.id}`,
          provider: id,
          title: `${f.title} on ${m.name}`,
          evidence: `${m.name}: ${f.evidence}`,
          ...(f.badgeText ? { badgeText: `${f.badgeText} on ${m.name}` } : {}),
        })
      }
    }
  }
  return out
}

/** Which stored machine findings go. `gone`: the machine left the list (they go whatever their status). `stale`:
 *  its last Check read that assistant's version and nothing raises the finding in these words now (a version in
 *  range, another version, or a new name); the open ones are closed, and `current` raises the fresh ones. A
 *  version a Check did not read keeps what was said, as the local check does. */
export function machineFindingsToGo(
  stored: readonly SentinelFinding[],
  machines: readonly MachineVersions[],
  current: readonly SentinelFinding[],
): { gone: string[]; stale: string[] } {
  const now = new Map(current.map((f) => [f.id, f.title]))
  const gone: string[] = []
  const stale: string[] = []
  for (const f of stored) {
    if (typeof f?.id !== 'string' || !f.id.startsWith(PREFIX)) continue
    const m = machines.find((x) => f.id.startsWith(idPrefix(x.did)))
    if (!m) gone.push(f.id)
    else if (readVersions(m).some(([id]) => id === f.provider) && now.get(f.id) !== f.title) stale.push(f.id)
  }
  return { gone, stale }
}
