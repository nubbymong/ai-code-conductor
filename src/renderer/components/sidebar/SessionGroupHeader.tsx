import React from 'react'
import { GroupFlagMarks, type GroupFlags } from './Badges'
import GroupHead from './GroupHead'

interface SessionGroupHeaderProps {
  /** Heading text: the group's name, or "Ungrouped" for the loose tail (#363). */
  name: string
  collapsed?: boolean
  onToggleCollapse: () => void
  onCloseAll: () => void
  /** Wording overrides so the "Ungrouped" pseudo-group reads right to
   *  screen readers. Defaults are the group wording. */
  collapseLabel?: string
  expandLabel?: string
  closeAllTitle?: string
  testId?: string
  /** What its cards say while it is closed: how many need you, how many
   *  carry an alert (planning #567, mockup v7 .grp-flags). */
  flags?: GroupFlags
}

/** A group's header in Running: the one header (GroupHead), and its action
 *  under the pointer, Close (mockup v8, its Running groups). */
export default function SessionGroupHeader({
  name,
  collapsed,
  onToggleCollapse,
  onCloseAll,
  collapseLabel = 'Collapse group',
  expandLabel = 'Expand group',
  closeAllTitle = 'Close all sessions in group',
  testId,
  flags,
}: SessionGroupHeaderProps) {
  return (
    <GroupHead
      name={name}
      collapsed={collapsed}
      onToggle={onToggleCollapse}
      foldLabel={collapsed ? expandLabel : collapseLabel}
      testId={testId}
      nameTestId="group-header-name"
      nameTitle={name}
      after={collapsed && flags ? <GroupFlagMarks {...flags} /> : undefined}
      actions={[{ label: 'Close', ariaLabel: closeAllTitle, glyph: 'close', onPress: onCloseAll, testId: 'group-header-close' }]}
    />
  )
}
