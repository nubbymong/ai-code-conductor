import React from 'react'
import { ConfigGroup } from '../../stores/configStore'
import GroupHead from './GroupHead'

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
}

/** A group's header in Saved: the one header (GroupHead), and its actions
 *  under the pointer, Start all and Delete (mockup v8, its Saved groups). */
export default function GroupHeader({ group, isRenaming, renameValue, renameRef, onRenameChange, onRenameFinish, onRenameCancel, onToggleCollapse, onStartRename, onLaunchAll, onDelete, onContextMenu }: GroupHeaderProps) {
  return (
    <GroupHead
      name={group.name}
      collapsed={group.collapsed}
      onToggle={onToggleCollapse}
      onContextMenu={onContextMenu}
      nameTestId="group-header-name"
      nameTitle={group.name}
      onNameDoubleClick={onStartRename}
      onNameContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onStartRename() }}
      renaming={isRenaming ? (
        <input
          ref={renameRef}
          value={renameValue}
          onChange={(e) => onRenameChange(e.target.value)}
          onBlur={onRenameFinish}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onRenameFinish()
            if (e.key === 'Escape') onRenameCancel()
          }}
          className="grp-edit"
          aria-label="Name"
        />
      ) : undefined}
      actions={[
        { label: 'Start all', glyph: 'start', onPress: onLaunchAll, testId: 'group-header-start-all' },
        { label: 'Delete', ariaLabel: 'Delete group (configs kept)', glyph: 'delete', onPress: onDelete, testId: 'group-header-delete' },
      ]}
    />
  )
}
