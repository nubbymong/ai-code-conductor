// Layer: Config window (2.1.3-beta.45, GUIDE45 PR 8). The window New and Edit open for a saved config: its fields,
// its machine, its model and effort, and the four groups under them.
import type { MapFeature } from './types'

const R = 'src/renderer/components/'
const CHOSEN = ['chosen', 'not-chosen'] as const

export const CONFIG_WINDOW_FEATURES = [
  {
    id: 'config-window.window',
    name: 'Config editor',
    files: [R + 'ConfigEditor.tsx', R + 'config-editor/AccountField.tsx'],
    knowledge: [],
    guide: ['first-config', 'assistants'],
    elements: [
      {
        id: 'config-window.window.editor', name: '[data]', anchor: { testid: 'config-editor-window' }, kinds: [],
        items: [
          { id: 'config-window.window.editor.assistants', name: 'Assistant', anchor: { testid: 'config-editor-tabs' }, kinds: ['choice'], states: CHOSEN },
          { id: 'config-window.window.editor.assistant', name: '[data]', anchor: { testid: 'config-editor-tab-*' }, kinds: ['choice', 'hover'], states: CHOSEN, hover: 'Why it cannot be picked' },
          { id: 'config-window.window.editor.name', name: 'Name', anchor: { testid: 'config-editor-name' }, kinds: ['input'] },
          { id: 'config-window.window.editor.colours', name: 'Colour', anchor: { testid: 'config-editor-colour' }, kinds: ['choice'], states: CHOSEN },
          { id: 'config-window.window.editor.colour', name: '[data]', anchor: { testid: 'config-editor-colour-*' }, kinds: ['choice', 'hover'], states: CHOSEN, hover: '[data]' },
          { id: 'config-window.window.editor.folder', name: 'Folder', anchor: { testid: 'config-editor-folder' }, kinds: ['input'] },
          { id: 'config-window.window.editor.browse', name: 'Browse', anchor: { testid: 'config-editor-browse' }, kinds: ['action'], does: 'Picks the folder in a window of the system' },
          { id: 'config-window.window.editor.more', name: 'More', anchor: { testid: 'config-editor-more' }, kinds: ['action'], does: 'Shows the fields most configs leave alone' },
          { id: 'config-window.window.editor.save', name: '[data]', anchor: { testid: 'config-editor-submit' }, kinds: ['action', 'hover'], does: 'Makes the config, or saves it', hover: 'Why it cannot yet' },
        ],
      },
      { id: 'config-window.window.dialog', name: 'Config window', anchor: { testid: 'config-editor' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    id: 'config-window.groups',
    name: 'Config groups',
    files: [R + 'config-editor/groups.tsx'],
    knowledge: [],
    guide: ['first-config'],
    elements: [
      { id: 'config-window.groups.group', name: '[data]', anchor: { testid: 'config-group-*' }, kinds: ['action'], does: 'Opens or shuts Permissions, Startup, Session or Organise' },
      { id: 'config-window.groups.fresh', name: 'New conversation each time', anchor: { testid: 'session-new-conversation' }, kinds: ['choice', 'hover'], states: ['ticked', 'unticked'], hover: 'What a fresh start does' },
    ],
  },
  {
    id: 'config-window.machine',
    name: 'Machine of a config',
    files: [R + 'config-editor/MachineField.tsx'],
    knowledge: [{ section: 'remote-sessions', starts: 'A remote session runs Claude on another machine over SSH', covers: "Pick the machine in the config's Machine row" }],
    guide: ['first-config', 'remote-sessions'],
    elements: [
      {
        id: 'config-window.machine.field', name: 'Machine', anchor: { testid: 'config-machine' }, kinds: [],
        items: [
          { id: 'config-window.machine.field.this-computer', name: 'This computer', anchor: { testid: 'config-machine-this' }, kinds: ['choice'], states: CHOSEN },
          { id: 'config-window.machine.field.connection', name: 'SSH', anchor: { testid: 'config-machine-conn' }, kinds: ['hover'], hover: 'How a session on the machine is kept' },
        ],
      },
      { id: 'config-window.machine.container', name: 'Container', anchor: { testid: 'config-editor-container' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    id: 'config-window.model',
    name: 'Model and effort of a config',
    files: [R + 'config-editor/ModelEffortFields.tsx'],
    knowledge: [],
    guide: ['first-config'],
    elements: [
      { id: 'config-window.model.model', name: 'Model', anchor: { testid: 'model-control' }, kinds: ['action'], does: 'Opens the Model menu', opens: 'status-strip.effort.model-menu' },
      { id: 'config-window.model.effort', name: 'Effort', anchor: { testid: 'effort-control' }, kinds: ['action', 'hover'], does: 'Opens the Effort menu', hover: 'Why it cannot, on a model that runs none', opens: 'status-strip.effort.effort-menu' },
    ],
  },
] as const satisfies readonly MapFeature[]
