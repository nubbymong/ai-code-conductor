import React from 'react'
import { GroupFlagMarks, type GroupFlags } from './Badges'
import GroupHead, { GroupRenameInput } from './GroupHead'
import type { GroupDrag } from './GroupHeader'

interface SessionGroupHeaderProps {
  /** Heading text: the group's name, or "Ungrouped" for the loose tail (#363). */
  name: string
  collapsed?: boolean
  onToggleCollapse: () => void
  /** Close every session of the group (its action; none for a plain header). */
  onCloseAll?: () => void
  /** No actions of its own: "Ungrouped" is drawn plain (mockup v8). */
  plain?: boolean
  /** Wording overrides so the "Ungrouped" pseudo-group reads right to
   *  screen readers. Defaults are the group wording. */
  collapseLabel?: string
  expandLabel?: string
  closeAllTitle?: string
  testId?: string
  /** What its cards say while it is closed: how many need you, how many
   *  carry an alert (planning #567, mockup v7 .grp-flags). */
  flags?: GroupFlags
  /** A group (not "Ungrouped") can be renamed here, from its menu or by a
   *  double click: the same name Saved's header shows. */
  isRenaming?: boolean
  renameValue?: string
  renameRef?: React.RefObject<HTMLInputElement | null>
  onRenameChange?: (val: string) => void
  onRenameFinish?: () => void
  onRenameCancel?: () => void
  onStartRename?: () => void
  /** Right-click: its menu (Rename, Close, Compact view; mockup v8). */
  onContextMenu?: (e: React.MouseEvent) => void
  /** 2.1.3-beta.37 lane DR37: a group (not "Ungrouped") is dragged by its
   *  header, or moved by Alt+Up/Down on it, among the groups of its list. */
  drag?: GroupDrag
}

/** A group's header in Running: the one header (GroupHead), and its action
 *  under the pointer, Close (mockup v8, its Running groups). "Ungrouped" is
 *  the same header, plain. */
export default function SessionGroupHeader({
  name,
  collapsed,
  onToggleCollapse,
  onCloseAll,
  plain,
  collapseLabel = 'Collapse group',
  expandLabel = 'Expand group',
  closeAllTitle = 'Close all sessions in group',
  testId,
  flags,
  isRenaming,
  renameValue = '',
  renameRef,
  onRenameChange,
  onRenameFinish,
  onRenameCancel,
  onStartRename,
  onContextMenu,
  drag,
}: SessionGroupHeaderProps) {
  return (
    <GroupHead
      {...drag}
      name={name}
      collapsed={collapsed}
      onToggle={onToggleCollapse}
      foldLabel={collapsed ? expandLabel : collapseLabel}
      plain={plain}
      testId={testId}
      nameTestId={plain ? 'ungrouped-sessions-name' : 'group-header-name'}
      nameTitle={name}
      onContextMenu={onContextMenu}
      onNameDoubleClick={onStartRename}
      renaming={isRenaming && renameRef && onRenameChange && onRenameFinish && onRenameCancel ? (
        <GroupRenameInput value={renameValue} inputRef={renameRef} onChange={onRenameChange} onFinish={onRenameFinish} onCancel={onRenameCancel} />
      ) : undefined}
      after={collapsed && flags ? <GroupFlagMarks {...flags} /> : undefined}
      actions={onCloseAll ? [{ label: 'Close', ariaLabel: closeAllTitle, glyph: 'close', onPress: onCloseAll, testId: 'group-header-close' }] : []}
    />
  )
}
