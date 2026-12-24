// Layer: Left panel (2.1.3-beta.44, lane SIDE44). It starts with the lists' two chevrons, which stand where a scrollbar
// stood, and the new group's field; the panel's rows, cards and heads are mapped as their lanes reach them.
import type { MapFeature } from './types'

const R = 'src/renderer/'
const SIDEBAR_PARAGRAPH = 'The sidebar. Saved and Running are one switch'

export const SIDEBAR_FEATURES = [
  {
    id: 'sidebar.lists',
    name: 'Saved and Running lists',
    files: [R + 'components/sidebar/ListEdges.tsx', R + 'components/Sidebar.tsx', R + 'components/sidebar/LeftRunningSection.tsx'],
    knowledge: [{ section: 'sessions', starts: SIDEBAR_PARAGRAPH, covers: 'while there is more above or below, a chevron shows at that edge' }],
    guide: [],
    tour: [],
    elements: [
      { id: 'sidebar.lists.scroll-up', name: 'Scroll up', anchor: { testid: 'list-edge-up' }, kinds: ['action'], does: 'Moves the list up a page less a card; holding it goes on' },
      { id: 'sidebar.lists.scroll-down', name: 'Scroll down', anchor: { testid: 'list-edge-down' }, kinds: ['action'], does: 'Moves the list down a page less a card; holding it goes on' },
      { id: 'sidebar.lists.group-name', name: 'Group name', anchor: { testid: 'new-group-name' }, kinds: ['input'] },
      { id: 'sidebar.lists.group-ok', name: 'OK', anchor: { testid: 'new-group-ok' }, kinds: ['action'], does: 'Makes the group' },
      {
        id: 'sidebar.lists.group-menu', name: 'Group menu', anchor: { menu: 48, testid: 'head-menu' }, kinds: [],
        items: [
          { id: 'sidebar.lists.group-menu.start-all', name: 'Start all', anchor: { menu: 48, item: 'start-all' }, kinds: ['action'], does: 'Starts the group\'s configs that are not running' },
          { id: 'sidebar.lists.group-menu.rename', name: 'Rename…', anchor: { menu: 48, item: 'rename' }, kinds: ['action'], does: 'Renames the group in place' },
          { id: 'sidebar.lists.group-menu.delete', name: 'Delete', anchor: { menu: 48, item: 'delete' }, kinds: ['action'], does: 'Deletes the group and keeps its configs' },
        ],
      },
    ],
  },
] as const satisfies readonly MapFeature[]
