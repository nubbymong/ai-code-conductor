/**
 * Where a command button shows, as ONE rule (2.1.3-beta.38, Selected
 * configs). The renderer reads it to draw the bar (its bands, the store's
 * list for a session) and main reads it to decide which button secrets
 * enter a shell's environment (command-secrets.ts), so the two cannot
 * disagree on any record.
 *
 * A button shows in every config (scope 'global', All configs) or in the
 * saved configs it was given by a pick (scope 'config'): one, in configId,
 * as every build has stored it (This config only), or two or more, in
 * configIds, with configId their first (Selected configs). A build that
 * does not know the list shows such a button in its first config only, and
 * its main gives the secret to that config's shells only: it fails closed.
 *
 * That build also writes: it spreads a record on every move and edit, so it
 * can leave a list behind while it sets configId to the user's new pick (a
 * drag into another config's band). A list therefore counts only while its
 * first entry is configId, as every record this build writes has it; any
 * other list is stale, and configId alone says where the button shows. The
 * one case no marker can tell is a stale list whose first entry the older
 * build happened to set again; the list is then read as the user's pick.
 *
 * Nothing here trusts the record. In main it is the commands file as read
 * from disk, any shape. A list is read only on a 'config' button, only when
 * it is an array of two or more strings starting at configId, only its
 * string entries count and only its first SHOWS_IN_LIST_MAX entries are
 * read. It can only name configs, so it never reaches wider than the
 * configs a record already names, and never wider than All configs, which a
 * record could already say.
 */

/** The most entries of a list that are read. */
export const SHOWS_IN_LIST_MAX = 256

/** The fields the rule reads, of a record of any shape. */
export interface ShowsInFields {
  scope?: unknown
  configId?: unknown
  configIds?: unknown
}

/** A button's list as read: its string entries among the first
 *  SHOWS_IN_LIST_MAX, when it is an array of two or more of them whose
 *  first is the button's configId; otherwise null (the button has no list,
 *  and its configId says where it shows). A list of one is its configId, a
 *  list that starts anywhere else is stale (see the header), and a record
 *  with no string configId has none. */
export function configListOf(cmd: ShowsInFields): string[] | null {
  const list = cmd.configIds
  if (!Array.isArray(list) || typeof cmd.configId !== 'string') return null
  const out: string[] = []
  const n = Math.min(list.length, SHOWS_IN_LIST_MAX)
  for (let i = 0; i < n; i++) {
    const id: unknown = list[i]
    if (typeof id === 'string') out.push(id)
  }
  return out.length >= 2 && out[0] === cmd.configId ? out : null
}

/** Whether a button shows on a tab of saved config `configId` (undefined: a
 *  tab with no saved config, where only All configs buttons show). */
export function showsInConfig(cmd: ShowsInFields | null | undefined, configId: string | undefined): boolean {
  if (!cmd || typeof cmd !== 'object') return false
  if (cmd.scope === 'global') return true
  if (cmd.scope !== 'config' || typeof configId !== 'string') return false
  const list = configListOf(cmd)
  return list ? list.includes(configId) : cmd.configId === configId
}

/** The saved configs a button shows in by a pick: its list, or its one
 *  config. None for an All configs button. */
export function configsShownIn(cmd: ShowsInFields): string[] {
  if (cmd.scope !== 'config') return []
  const list = configListOf(cmd)
  if (list) return list
  return typeof cmd.configId === 'string' ? [cmd.configId] : []
}
