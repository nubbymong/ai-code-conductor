import React from 'react'
import { ConfigGroup } from '../../stores/configStore'
import GroupHead, { GroupRenameInput } from './GroupHead'

interface GroupHeaderProps {
  group: ConfigGroup
  isRenaming: boolean
  renameValue: string
  renameRef: React.RefObject<HTMLInputElement | null>
  onRenameChange: (val: string) => void
  onRenameFinish: () => void
  onRenameCancel: () => void
  onToggleCollapse: () => void
  onStartRename: () => void
  onLaunchAll: () => void
  onDelete: () => void
  onContextMenu: (e: React.MouseEvent) => void
  /** 2.1.3-beta.37 lane DR37: drag the group by its header, or Alt+Up/Down
   *  on it, to a new place among the groups of its list (GroupHead). */
  drag?: GroupDrag
}

/** What a group's header needs to be dragged, or moved by the keys. */
export interface GroupDrag {
  draggable: boolean
  onDragStart: (e: React.DragEvent) => void
  onDragEnd: () => void
  onMove: (step: -1 | 1) => void
}

/** A group's header in Saved: the one header (GroupHead), and its actions
 *  under the pointer, Start all and Delete (mockup v8, its Saved groups). */
export default function GroupHeader({ group, isRenaming, renameValue, renameRef, onRenameChange, onRenameFinish, onRenameCancel, onToggleCollapse, onStartRename, onLaunchAll, onDelete, onContextMenu, drag }: GroupHeaderProps) {
  return (
    <GroupHead
      {...drag}
      name={group.name}
      collapsed={group.collapsed}
      onToggle={onToggleCollapse}
      onContextMenu={onContextMenu}
      nameTestId="group-header-name"
      nameTitle={group.name}
      onNameDoubleClick={onStartRename}
      onNameContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onStartRename() }}
      renaming={isRenaming ? (
        <GroupRenameInput value={renameValue} inputRef={renameRef} onChange={onRenameChange} onFinish={onRenameFinish} onCancel={onRenameCancel} />
      ) : undefined}
      actions={[
        { label: 'Start all', glyph: 'start', onPress: onLaunchAll, testId: 'group-header-start-all' },
        { label: 'Delete', ariaLabel: 'Delete group (configs kept)', glyph: 'delete', onPress: onDelete, testId: 'group-header-delete' },
      ]}
    />
  )
}
