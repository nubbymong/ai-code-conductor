/**
 * Pure helpers over command records -- kept OUT of the store module so code
 * that mocks the store (every command-bar test) still gets them.
 */
import type { CustomCommand } from '../stores/commandStore'
import { configListOf, showsInConfig } from '../../shared/command-shows-in'

/** The two bands a user command can live in. The band IS the scope. */
export type CommandBand = 'global' | 'config'

export function bandOf(cmd: Pick<CustomCommand, 'scope'>): CommandBand {
  return cmd.scope === 'global' ? 'global' : 'config'
}

/** The commands of one band, in their ordinal order (array position breaks
 *  ties). A config's band holds its This config only buttons and the
 *  Selected configs buttons that list it, by the one show rule
 *  (shared/command-shows-in); a band of no config holds none. */
export function bandMembers(all: readonly CustomCommand[], band: CommandBand, configId?: string): CustomCommand[] {
  const members = all.filter((c) => band === 'global' ? c.scope === 'global' : (c.scope === 'config' && showsInConfig(c, configId)))
  return members
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (a.c.order ?? a.i) - (b.c.order ?? b.i) || a.i - b.i)
    .map((x) => x.c)
}

/** The buttons after saved config `configId` is deleted (2.1.3-beta.38). A
 *  button only in it goes (`removed`, so the caller deletes its secret with
 *  it); a Selected configs button that lists it loses it, configId moving to
 *  the next, and one left with a single config is This config only for it.
 *  Every other button is the same object, and `commands` is `all` itself
 *  when nothing names the config. */
export function afterConfigDelete(all: readonly CustomCommand[], configId: string): { commands: CustomCommand[]; removed: CustomCommand[] } {
  const removed: CustomCommand[] = []
  let changed = false
  const commands: CustomCommand[] = []
  for (const c of all) {
    if (c.scope !== 'config') { commands.push(c); continue }
    const list = configListOf(c)
    if (!list) {
      if (c.configId === configId) { removed.push(c); changed = true } else commands.push(c)
      continue
    }
    if (!list.includes(configId)) { commands.push(c); continue }
    changed = true
    const left = list.filter((id) => id !== configId)
    if (left.length === 0) removed.push(c)
    else commands.push({ ...c, configId: left[0], configIds: left.length > 1 ? left : undefined })
  }
  return { commands: changed ? commands : (all as CustomCommand[]), removed }
}
