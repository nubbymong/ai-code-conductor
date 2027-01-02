/**
 * The picker's rows (2.1.3-beta.39, containers under machines): each added
 * machine, then its containers under it, one row each, as
 * "<machine name> > <container name>" (the glyph is U+203A). A config names a
 * machine, or a machine and a container, and picks from these rows.
 *
 * One pure function over the machines answer. It reaches nothing and never
 * asks an engine: a container's running or stopped state is shown only where
 * the caller already knows it from the last list or start, and a container
 * whose state is not known has no state at all (never a guess).
 */
import type { ContainerEntryView } from './container-entries'
import type { RemoteMachineView } from './remote-machines'

/** The glyph between a machine's name and a container's, as its code (the sources hold ASCII). */
export const CONTAINER_SEPARATOR = String.fromCharCode(0x203a)

export type ContainerRunState = 'running' | 'stopped'

/** The machine names a row shows: the Machines page's one rule. The user's name for it, else its
 *  own host name, else the name it was added by; one line, at most 64 characters. */
export function machineShownName(v: Pick<RemoteMachineView, 'label' | 'hostName' | 'customName'>): string {
  const raw = v.customName ? v.label : (v.hostName ?? v.label)
  const one = String(raw ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim()
  return [...one].slice(0, 64).join('')
}

/** "<machine> > <container>". */
export function containerRowText(machine: string, container: string): string {
  return `${machine} ${CONTAINER_SEPARATOR} ${container}`
}

/** The key a known state is kept under: the machine and the container, so two machines' same-named containers differ. */
export function containerStateKey(did: string, name: string): string {
  return `${did}/${name}`
}

export type PickerRow =
  | { kind: 'machine'; did: string; text: string }
  | { kind: 'container'; did: string; machine: string; container: string; text: string; state?: ContainerRunState }

export type PickerMachine = Pick<RemoteMachineView, 'did' | 'label' | 'hostName' | 'customName'> & { containers?: readonly Pick<ContainerEntryView, 'name'>[] }

/** The rows: each machine in the order given, then its entries in the order saved. */
export function pickerRows(machines: readonly PickerMachine[], known?: ReadonlyMap<string, ContainerRunState>): PickerRow[] {
  const rows: PickerRow[] = []
  for (const m of machines) {
    const name = machineShownName(m)
    rows.push({ kind: 'machine', did: m.did, text: name })
    for (const e of m.containers ?? []) {
      const state = known?.get(containerStateKey(m.did, e.name))
      rows.push({
        kind: 'container', did: m.did, machine: name, container: e.name, text: containerRowText(name, e.name),
        ...(state === 'running' || state === 'stopped' ? { state } : {}),
      })
    }
  }
  return rows
}
