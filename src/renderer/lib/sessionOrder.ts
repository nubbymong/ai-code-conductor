import type { Session } from '../stores/sessionStore'
import type { ConfigGroup, TerminalConfig } from '../stores/configStore'

/**
 * The order the sidebar's Running list draws the sessions in, top to bottom
 * (2.1.3-beta.33, lane V3; the owner's direction of 2026-12-09: the tab bar
 * mirrors the sidebar, so top to bottom there is left to right here):
 *
 *   each group, in its order, with its sessions; then the loose sessions.
 *
 * Within a list the sessions keep the store's order, which a drag or a
 * Move up / Move down in the sidebar changes, so the tabs follow at once. A
 * session belongs to the group its config names; a group that is gone leaves
 * its sessions loose, as Sidebar.tsx draws them (the same partition: every
 * session lands in exactly one list). The Ask session is not in the sidebar's
 * list (its dock is at the sidebar's foot), so it comes last. Collapsed
 * groups are not left out: a tab stays a tab when its sidebar list is folded.
 */
export function sidebarSessionOrder<S extends Pick<Session, 'id' | 'configId' | 'kind'>>(
  sessions: readonly S[],
  { configs, groups }: {
    configs: readonly Pick<TerminalConfig, 'id' | 'groupId'>[]
    groups: readonly Pick<ConfigGroup, 'id'>[]
  },
): S[] {
  const configById = new Map(configs.map((c) => [c.id, c]))
  const groupIds = new Set(groups.map((g) => g.id))

  const listed = sessions.filter((s) => s.kind !== 'ask')
  const asks = sessions.filter((s) => s.kind === 'ask')

  // The list each session is drawn in: 'group:<id>' or 'loose'.
  const listOf = (s: S): string => {
    const groupId = s.configId ? configById.get(s.configId)?.groupId : undefined
    return groupId && groupIds.has(groupId) ? `group:${groupId}` : 'loose'
  }
  const byList = new Map<string, S[]>()
  for (const s of listed) {
    const key = listOf(s)
    const list = byList.get(key)
    if (list) list.push(s)
    else byList.set(key, [s])
  }
  const take = (key: string): S[] => byList.get(key) ?? []

  return [
    ...groups.flatMap((g) => take(`group:${g.id}`)),
    ...take('loose'),
    ...asks,
  ]
}
