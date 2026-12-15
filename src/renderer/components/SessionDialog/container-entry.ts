/**
 * The session dialog's Runtime section and a container's entry (2.1.3-beta.39,
 * containers under machines). Where the config's machine keeps an entry for the
 * container the section names, the section shows the entry's engine, mode, sudo
 * and shell, and a save writes them to the entry, not to the config.
 *
 * Pure: the machines answer in, the form's values and the save request out.
 * The editor's "exec" is the entry's "join"; "start" is "start".
 */
import type { ContainerEngine, ContainerEntryView, ContainerMode, ContainerShell } from '../../../shared/container-entries'
import type { ContainerSave } from '../../../shared/container-save'
import type { RemoteMachineView } from '../../../shared/remote-machines'

export interface EntryFound {
  did: string
  entry: ContainerEntryView
}

/** The four values the Runtime section holds for a container. */
export interface RuntimeForm {
  engine: ContainerEngine
  mode: 'exec' | 'start'
  sudo: boolean
  shell: ContainerShell
}

/** The entry the machine at this address keeps for `name`, or null (another machine, another name, none). */
export function entryOnMachine(
  machines: readonly Pick<RemoteMachineView, 'did' | 'target' | 'containers'>[],
  host: string, port: number, user: string, name: string,
): EntryFound | null {
  const n = name.trim()
  if (!n) return null
  const target = `${user}@${host}:${port}`
  const m = machines.find((x) => x.target === target)
  const entry = m?.containers?.find((c) => c.name === n)
  return m && entry ? { did: m.did, entry } : null
}

/** The editor's mode for an entry's, and back. */
export const entryMode = (m: 'exec' | 'start'): ContainerMode => (m === 'start' ? 'start' : 'join')

export function formOfEntry(e: ContainerEntryView): RuntimeForm {
  return { engine: e.engine, mode: e.mode === 'start' ? 'start' : 'exec', sudo: e.sudo, shell: e.shell }
}

/** The save request for what the form changed, or null where the form is the entry. */
export function entryChange(found: EntryFound, form: RuntimeForm): ContainerSave | null {
  const shown = formOfEntry(found.entry)
  if (shown.engine === form.engine && shown.mode === form.mode && shown.sudo === form.sudo && shown.shell === form.shell) return null
  return { did: found.did, name: found.entry.name, engine: form.engine, mode: entryMode(form.mode), sudo: form.sudo, shell: form.shell }
}
