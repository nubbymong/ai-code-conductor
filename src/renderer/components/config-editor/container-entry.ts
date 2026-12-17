/**
 * The session dialog's Runtime section and a container's entry (2.1.3-beta.39,
 * containers under machines). Where the config's machine keeps an entry for the
 * container the section names, the section shows the entry's engine, mode, sudo
 * and shell, and a save writes them to the entry, not to the config.
 *
 * A config with a command of its own beside a Runtime still starts on the usual
 * path from its own runtime (a later pull request lifts that hold), so a
 * setting the user changes reaches the entry AND the config's own runtime
 * (mirrorRuntime): what the user did not touch stays as the config had it. Where the machine is added and keeps no
 * entry for the name (a config made or renamed after the update), the save
 * makes the entry (entryMake): the door makes an absent one.
 *
 * Pure: the machines answer in, the form's values and the save request out.
 * The editor's "exec" is the entry's "join"; "start" is "start".
 */
import type { ContainerEngine, ContainerEntryView, ContainerMode, ContainerShell } from '../../../shared/container-entries'
import type { ContainerSave } from '../../../shared/container-save'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import type { SshRuntime } from '../../../shared/types'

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

/** The id of the machine the config's address names, or null where none is added there. */
export function machineAt(machines: readonly Pick<RemoteMachineView, 'did' | 'target'>[], host: string, port: number, user: string): string | null {
  const target = `${user}@${host}:${port}`
  return machines.find((x) => x.target === target)?.did ?? null
}

/** The editor's mode for an entry's, and back. */
export const entryMode = (m: 'exec' | 'start'): ContainerMode => (m === 'start' ? 'start' : 'join')

export function formOfEntry(e: ContainerEntryView): RuntimeForm {
  return { engine: e.engine, mode: e.mode === 'start' ? 'start' : 'exec', sudo: e.sudo, shell: e.shell }
}

/** The save request that makes the entry the form describes, for a machine that keeps none for `name`. */
export function entryMake(did: string, name: string, form: RuntimeForm): ContainerSave {
  return { did, name, engine: form.engine, mode: entryMode(form.mode), sudo: form.sudo, shell: form.shell }
}

/**
 * The config's own runtime with what the form changed of the entry's four applied, and the rest
 * as the config had it: the launch still reads this runtime, so a change must reach it. A setting
 * the form still shows as the entry has it was not touched and is not moved (the config may have
 * had its own, which the merge rule did not take).
 */
export function mirrorRuntime(kept: SshRuntime, found: EntryFound, form: RuntimeForm): SshRuntime {
  const shown = formOfEntry(found.entry)
  const out: SshRuntime = { ...kept }
  if (form.engine !== shown.engine) out.engine = form.engine
  if (form.mode !== shown.mode) out.mode = form.mode
  if (form.sudo !== shown.sudo) { if (form.sudo) out.sudo = true; else delete out.sudo }
  if (form.shell !== shown.shell) { if (form.shell === 'sh') out.shell = 'sh'; else delete out.shell }
  return out
}

/** The save request for what the form changed, or null where the form is the entry. */
export function entryChange(found: EntryFound, form: RuntimeForm): ContainerSave | null {
  const shown = formOfEntry(found.entry)
  if (shown.engine === form.engine && shown.mode === form.mode && shown.sudo === form.sudo && shown.shell === form.shell) return null
  return { did: found.did, name: found.entry.name, engine: form.engine, mode: entryMode(form.mode), sudo: form.sudo, shell: form.shell }
}
