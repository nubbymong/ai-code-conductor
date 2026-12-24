// The left panel has groups only (2.1.3-beta.44, lane SIDE44). A person's sections, from config-sections.json, are mapped
// into groups once at hydration, so that nothing is lost and no card or tab moves. The panel showed each section's groups,
// then its loose configs, then the groups of no section, then the loose configs; the mapping puts the groups in that order
// and makes each section's loose configs one group.
import type { ConfigGroup, TerminalConfig } from '../stores/configStore'

/** A section as it was saved. No screen draws one any more; only this mapping reads it. */
export interface SavedSection {
  id: string
  name: string
  collapsed?: boolean
}

/** The id of the group a section's loose configs go into: from the section's own, so the same input gives the same
 *  answer, two starts make one group and not two, and a mapping saved half is finished by the next start. */
const newGroupId = (sectionId: string): string => `section-${sectionId}`

export function foldSections(
  configs: readonly TerminalConfig[],
  groups: readonly ConfigGroup[],
  sections: readonly SavedSection[],
): { configs: TerminalConfig[]; groups: ConfigGroup[] } {
  const sectionById = new Map<string, SavedSection>()
  for (const s of sections) if (s && typeof s.id === 'string' && !sectionById.has(s.id)) sectionById.set(s.id, s)
  if (sectionById.size === 0) return { configs: [...configs], groups: [...groups] }

  const known = [...sectionById.values()]
  const newIds = new Set(known.map((s) => newGroupId(s.id)))
  const there = new Set(groups.map((g) => g.id))

  /** The section a config is loose in: its own, or the one whose new group it names while that group is missing. */
  const looseIn = (c: TerminalConfig): string | undefined => {
    if (!c.groupId) return c.sectionId !== undefined && sectionById.has(c.sectionId) ? c.sectionId : undefined
    if (there.has(c.groupId)) return undefined
    return known.find((s) => newGroupId(s.id) === c.groupId)?.id
  }

  let outConfigs = [...configs]
  const ordered: ConfigGroup[] = []
  /** Groups that came from inside a section with their own names: the ones a section's name may go in front of. */
  const carried = new Map<string, SavedSection>()

  for (const section of known) {
    const closed = (g: ConfigGroup): ConfigGroup => (section.collapsed ? { ...g, collapsed: true } : g)
    const own = groups.filter((g) => g.sectionId === section.id && !newIds.has(g.id))
    for (const g of own) {
      ordered.push(closed(g))
      if (g.name !== section.name) carried.set(g.id, section)
    }
    // The group a mapping saved half made already.
    let made = groups.find((g) => g.id === newGroupId(section.id))

    const loose = outConfigs.filter((c) => looseIn(c) === section.id)
    if (loose.length > 0) {
      // A group of the section's name, in that section, takes them, after its own; else they are a new group.
      const named = own.find((g) => g.name === section.name)
      const target = named?.id ?? newGroupId(section.id)
      const moved = new Set(loose.map((c) => c.id))
      const joined = loose.map((c) => (c.groupId === target ? c : { ...c, groupId: target }))
      if (named) {
        const rest = outConfigs.filter((c) => !moved.has(c.id))
        const last = rest.reduce((at, c, i) => (c.groupId === target ? i : at), -1)
        // With none of its own, they stay where they are.
        outConfigs = last < 0
          ? outConfigs.map((c) => joined.find((j) => j.id === c.id) ?? c)
          : [...rest.slice(0, last + 1), ...joined, ...rest.slice(last + 1)]
      } else {
        outConfigs = outConfigs.map((c) => joined.find((j) => j.id === c.id) ?? c)
        made = made ?? { id: target, name: section.name ?? '' }
      }
    }
    if (made) ordered.push(closed(made))
  }
  const placed = new Set(ordered.map((g) => g.id))
  ordered.push(...groups.filter((g) => !placed.has(g.id)))

  // Two groups on the panel with one name: the section's name goes in front of the ones that came from a section. A damaged
  // file can hold a group or a section with no name: such a group keeps none, and none is put in front of one.
  const onPanel = ordered.filter((g) => outConfigs.some((c) => c.groupId === g.id))
  const times = new Map<string, number>()
  for (const g of onPanel) times.set(g.name, (times.get(g.name) ?? 0) + 1)
  const meet = new Set(onPanel.filter((g) => times.get(g.name)! > 1).map((g) => g.id))
  const named = ordered.map((g) => {
    const from = carried.get(g.id)
    if (!from || !meet.has(g.id) || typeof g.name !== 'string' || !from.name || g.name.startsWith(`${from.name}: `)) return g
    return { ...g, name: `${from.name}: ${g.name}` }
  })
  return { configs: outConfigs, groups: named }
}
