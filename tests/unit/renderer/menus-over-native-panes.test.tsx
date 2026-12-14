// @vitest-environment jsdom
/**
 * Every menu and popover holds the menu flag over the native panes for exactly
 * as long as it is open (aicc_planning#501).
 *
 * The browser pane and the claude.ai account pane (artifacts) are native views
 * that main paints above all HTML. The 2026-12-02 report: with the artifacts
 * pane open, the sidebar's session menu (Switch Account, Open artifacts, Close
 * Session) was cut off at the pane's edge. A menu now registers with
 * `useMenuOccludesNativePanes`, and the pane steps aside while the count is up.
 * These are the real components, mounted and opened the way the app does: the
 * count rises when each one opens and falls when it closes. The architecture
 * guard (menus-register-over-native-panes) covers every other menu by source.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { usePaneOcclusionStore, nativePaneCover } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { default: SessionContextMenu } = await import('../../../src/renderer/components/sidebar/SessionContextMenu')
const { configMenu, dockRowMenu, groupMenu } = await import('../../../src/renderer/components/sidebar/sidebarMenus')
const { default: MultiSpawnPopover } = await import('../../../src/renderer/components/sidebar/MultiSpawnPopover')
const { default: TerminalContextMenu } = await import('../../../src/renderer/components/TerminalContextMenu')
const { default: ArgsPopover } = await import('../../../src/renderer/components/command-bar/ArgsPopover')
const { default: SectionNameInput } = await import('../../../src/renderer/components/command-bar/SectionNameInput')
const { barMenu } = await import('../../../src/renderer/components/command-bar/menus')
const { DotsButton, ItemMenu } = await import('../../../src/renderer/components/ui/ItemMenu')

const store = usePaneOcclusionStore
const menus = () => store.getState().menus
const noop = () => {}
/** A row's "..." and its menu, on the one menu part. */
function Row() {
  const [at, setAt] = React.useState<HTMLElement | null>(null)
  return (
    <>
      <DotsButton label="Row actions" expanded={at !== null} onOpen={(el) => setAt((x) => (x ? null : el))} testId="row" />
      {at && <ItemMenu label="Row actions" items={[{ id: 'x', label: 'Do it', run: noop }]} at={at} onClose={() => setAt(null)} testId="row-menu" />}
    </>
  )
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  store.setState({ activeView: 'sessions', overlays: 0, menus: 0 })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const mount = (el: React.ReactElement) => act(() => { root.render(el) })
const unmount = () => act(() => { root.render(<></>) })

const session: any = { id: 's1', label: 'App Dev', sessionType: 'local', provider: 'claude' }
/** A dock row's menu as the dock mounts it, on the one menu part. */
const DockMenu = () => <ItemMenu label="Tips" items={dockRowMenu({ name: 'tips', onHide: noop })} at={{ x: 0, y: 0, from: document.body }} onClose={noop} />

/** Each menu as its owner mounts it: present while open, gone when closed. */
const MOUNTED_WHILE_OPEN: Array<[string, () => React.ReactElement]> = [
  ['the sidebar session menu (Switch Account, Open artifacts, Close Session)', () => (
    <SessionContextMenu
      x={10} y={10} session={session} hasGroup={false}
      onRename={noop} onRemoveFromGroup={noop} onClose={noop} onDismiss={noop}
      canSwitchAccount switchItems={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] as any} onSwitchAccount={noop}
      onOpenArtifacts={noop}
    />
  )],
  ['the sidebar config menu, on the one menu part', () => (
    <ItemMenu
      label="Config"
      items={configMenu({ running: false, groups: [], sections: [], ...Object.fromEntries(['onStart', 'onOpen', 'onStartAnother', 'onSelect', 'onPin', 'onEdit', 'onDuplicate', 'onDelete', 'onMoveToGroup', 'onNameGroup', 'onCreateGroup', 'onMoveToSection', 'onNameSection', 'onCreateSection', 'onStopNaming'].map((k) => [k, noop])) } as any)}
      at={{ x: 0, y: 0, from: document.body }}
      onClose={noop}
    />
  )],
  ['the sidebar group menu, on the one menu part', () => (
    <ItemMenu label="Group" items={groupMenu({ sections: [], naming: false, onMoveToSection: noop, onNameSection: noop, onCreateSection: noop, onStopNaming: noop })} at={{ x: 0, y: 0, from: document.body }} onClose={noop} />
  )],
  ['the dock row menu, on the one menu part', () => <DockMenu />],
  ['the needs-Multi-Spawn popover', () => (
    <MultiSpawnPopover anchor={{ top: 10, right: 100, bottom: 30 }} headline="h" body="b" actionLabel="Enable" onAction={noop} onClose={noop} />
  )],
  ['the terminal right-click menu', () => (
    <TerminalContextMenu x={5} y={5} hasSelection={false} onCopy={noop} onPaste={noop} onRepaint={noop} onClose={noop} />
  )],
  ['the command bar arguments popover', () => (
    <ArgsPopover cmd={{ id: 'c1', label: 'Run', command: 'run' } as any} rect={{ left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 } as DOMRect} onRun={noop} onSetDefault={noop} onClose={noop} />
  )],
  ['the command bar section name popover', () => (
    <SectionNameInput x={0} y={0} onConfirm={noop} onCancel={noop} />
  )],
  // 2.1.3-beta.38: the command bar's menus are the one menu part.
  ['the command bar\'s own menu, on the one menu part', () => (
    <ItemMenu label="Command bar menu" at={{ x: 0, y: 0, from: document.body }} onClose={noop} items={barMenu({ hiddenTools: [], compact: false }, { onShowTool: noop, onManage: noop, onHideBar: noop })} />
  )],
]

describe('a menu holds the flag for exactly as long as it is open', () => {
  for (const [name, make] of MOUNTED_WHILE_OPEN) {
    it(`${name}: the count rises when it opens and falls when it closes`, () => {
      expect(menus()).toBe(0)
      mount(make())
      expect(menus()).toBe(1)
      expect(nativePaneCover(store.getState())).toBe('menu')
      unmount()
      expect(menus()).toBe(0)
      expect(nativePaneCover(store.getState())).toBe('none')
    })
  }

  it('a "..." menu on the one menu part: closed holds nothing; opening holds one; Escape releases it', () => {
    mount(<Row />)
    expect(menus()).toBe(0)
    const trigger = container.querySelector('[data-testid="row"]') as HTMLButtonElement
    act(() => { trigger.click() })
    expect(document.querySelector('[data-testid="row-menu"]')).toBeTruthy()
    expect(menus()).toBe(1)
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(document.querySelector('[data-testid="row-menu"]')).toBeNull()
    expect(menus()).toBe(0)
    // Open again, then the row goes away with its menu open: still released.
    act(() => { trigger.click() })
    expect(menus()).toBe(1)
    unmount()
    expect(menus()).toBe(0)
  })

  it('two menus at once nest: the pane stays aside until the last one closes', () => {
    mount(
      <>
        <DockMenu />
        <TerminalContextMenu x={5} y={5} hasSelection={false} onCopy={noop} onPaste={noop} onRepaint={noop} onClose={noop} />
      </>,
    )
    expect(menus()).toBe(2)
    mount(<DockMenu />)
    expect(menus()).toBe(1)
    expect(nativePaneCover(store.getState())).toBe('menu')
    unmount()
    expect(menus()).toBe(0)
  })

  it('a menu is not a dialog: it never raises the overlay count (dialogs keep their own plain hide)', () => {
    mount(MOUNTED_WHILE_OPEN[0][1]())
    expect(store.getState().overlays).toBe(0)
  })
})
