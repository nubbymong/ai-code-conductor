// Layer: Command row (2.1.3-beta.45, GUIDE45 PR 8). The row of command buttons under a session's terminal: a button,
// the dialog that makes one, and the Partner terminal's tool; the rest of the row is counted in its own files.
import type { MapFeature } from './types'

const R = 'src/renderer/components/'

export const COMMAND_ROW_FEATURES = [
  {
    id: 'command-row.buttons',
    name: 'Command buttons',
    files: [R + 'CommandBar.tsx', R + 'command-bar/chips.tsx'],
    knowledge: [],
    guide: ['command-buttons'],
    tour: [],
    elements: [
      { id: 'command-row.buttons.add', name: 'Add', anchor: { testid: 'command-add-button' }, kinds: ['action', 'hover'], does: 'Opens the dialog for a new button', hover: 'What a press does' },
      {
        id: 'command-row.buttons.button', name: '[data]', anchor: { testid: 'command-chip' }, kinds: ['action', 'hover', 'context', 'drag'],
        does: 'Sends its prompt or command to the session, or opens its page', hover: '[data]',
      },
    ],
  },
  {
    id: 'command-row.dialog',
    name: 'Button dialog',
    files: [R + 'CommandDialog.tsx'],
    knowledge: [],
    guide: ['command-buttons'],
    tour: [],
    elements: [
      {
        id: 'command-row.dialog.window', name: '[data]', anchor: { testid: 'command-dialog-window' }, kinds: [],
        items: [
          { id: 'command-row.dialog.window.name', name: 'Label', anchor: { testid: 'command-label' }, kinds: ['input'] },
          { id: 'command-row.dialog.window.preview', name: 'Preview', anchor: { testid: 'command-preview' }, kinds: ['status'], states: ['shown'], does: 'What a press of the button will send' },
          { id: 'command-row.dialog.window.text', name: '[data]', anchor: { testid: 'command-text' }, kinds: ['input'] },
          { id: 'command-row.dialog.window.save', name: '[data]', anchor: { testid: 'command-submit' }, kinds: ['action'], does: 'Makes the button, or saves it' },
        ],
      },
    ],
  },
  {
    id: 'command-row.partner',
    name: 'Partner terminal tool',
    files: [R + 'CommandBar.tsx', R + 'command-bar/menus.tsx'],
    knowledge: [],
    guide: ['remote-sessions'],
    tour: [],
    elements: [
      { id: 'command-row.partner.tool', name: '[data]', anchor: { testid: 'partner-toggle' }, kinds: ['action', 'hover'], does: 'Opens the partner terminal, or goes back', hover: '[data]' },
      {
        id: 'command-row.partner.menu', name: 'Partner menu', anchor: { menu: 18, testid: 'partner-menu' }, kinds: [],
        items: [
          { id: 'command-row.partner.menu.machine', name: '[data]', anchor: { menu: 18, item: 'machine', testid: 'partner-menu-machine' }, kinds: ['action'], does: "Opens the terminal on the session's machine" },
          { id: 'command-row.partner.menu.here', name: 'This computer', anchor: { menu: 18, item: 'here', testid: 'partner-menu-this-computer' }, kinds: ['action'], does: 'Opens the terminal on this computer' },
        ],
      },
    ],
  },
] as const satisfies readonly MapFeature[]
