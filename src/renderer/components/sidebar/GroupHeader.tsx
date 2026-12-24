import React from 'react'
import { ConfigGroup } from '../../stores/configStore'
import GroupHead, { GroupRenameInput, type GroupDrag } from './GroupHead'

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
  /** It holds no config: its count, 0, stands beside its name, and Start all is off. */
  empty?: boolean
  /** Right-click: its menu (Start all, Rename, Delete). */
  onContextMenu?: (e: React.MouseEvent) => void
  /** 2.1.3-beta.37 lane DR37: drag the group by its header, or Alt+Up/Down
   *  on it, to a new place among the groups of its list (GroupHead). */
  drag?: GroupDrag
}

/** A group's header in Saved: the one header (GroupHead), and its actions
 *  under the pointer, Start all and Delete (mockup v8, its Saved groups). */
export default function GroupHeader({ group, isRenaming, renameValue, renameRef, onRenameChange, onRenameFinish, onRenameCancel, onToggleCollapse, onStartRename, onLaunchAll, onDelete, empty, onContextMenu, drag }: GroupHeaderProps) {
  return (
    <GroupHead
      {...drag}
      name={group.name}
      collapsed={group.collapsed}
      onToggle={onToggleCollapse}
      nameTestId="group-header-name"
      nameTitle={group.name}
      onContextMenu={onContextMenu}
      after={empty ? <span className="q2-count">0</span> : undefined}
      onNameDoubleClick={onStartRename}
      onNameContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onStartRename() }}
      renaming={isRenaming ? (
        <GroupRenameInput value={renameValue} inputRef={renameRef} onChange={onRenameChange} onFinish={onRenameFinish} onCancel={onRenameCancel} />
      ) : undefined}
      actions={[
        { label: 'Start all', glyph: 'start', off: empty, onPress: onLaunchAll, testId: 'group-header-start-all' },
        { label: 'Delete', ariaLabel: 'Delete group (configs kept)', glyph: 'delete', onPress: onDelete, testId: 'group-header-delete' },
      ]}
    />
  )
}
