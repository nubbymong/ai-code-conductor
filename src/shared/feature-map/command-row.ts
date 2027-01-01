// Layer: Command row (2.1.3-beta.45, GUIDE45 PR 8). The row of command buttons under a session's terminal: a button,
// the dialog that makes one, and the Partner terminal's tool; the rest of the row is counted in its own files.
import type { MapFeature } from './types'

const R = 'src/renderer/components/'

export const COMMAND_ROW_FEATURES = [
  {
    id: 'command-row.buttons',
    name: 'Command buttons',
    files: [R + 'CommandBar.tsx', R + 'command-bar/chips.tsx', R + 'settings/CustomCommandsTab.tsx', R + 'command-bar/ArgsPopover.tsx', R + 'command-bar/BandOverflow.tsx', R + 'command-bar/SectionNameInput.tsx', R + 'GuiExeDialog.tsx', R + 'CapturedRunModal.tsx'],
    knowledge: [],
    guide: ['command-buttons'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'A prompt button sends its text, then Enter, to Claude Code by one rule, here and over SSH.' },
      { assistant: 'claude', kind: 'gap', what: 'On a heavily loaded Windows computer a prompt button can leave its text unsent in Claude Code and say it was sent.', issue: 903 },
      { assistant: 'codex', kind: 'differs', what: 'A prompt goes in at the empty prompt or into the running turn; on Windows an older Codex makes some wait for the turn to end.', says: { words: 'Waiting for Codex', file: 'src/renderer/providers/codex/composer.ts' } },
    ],
    elements: [
      { id: 'command-row.buttons.add', name: 'Add', anchor: { testid: 'command-add-button' }, kinds: ['action', 'hover'], does: 'Opens the dialog for a new button', hover: 'What a press does' },
      {
        id: 'command-row.buttons.button', name: '[data]', anchor: { testid: 'command-chip' }, kinds: ['action', 'hover', 'context', 'drag'],
        does: 'Sends its prompt or command to the session, or opens its page', hover: '[data]',
      },
    ],
  },
  {
    id: 'command-row.broadcast',
    name: 'Send to many sessions',
    files: [R + 'command-bar/chips.tsx', R + 'command-bar/BroadcastChooser.tsx', R + 'command-bar/AnnounceBox.tsx'],
    knowledge: [],
    guide: ['command-buttons'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Announce, or a broadcast button, sends one message to every open Claude Code session on the side you pick.' },
      { assistant: 'codex', kind: 'same', what: 'Announce, or a broadcast button, sends one message to every open Codex session on the side you pick.' },
    ],
    elements: [
      { id: 'command-row.broadcast.announce', name: 'Announce', anchor: { testid: 'command-announce' }, kinds: ['action', 'hover', 'context'], does: 'Opens a box for one message to the open sessions', hover: 'What the button does' },
      { id: 'command-row.broadcast.mark', name: '[data]', anchor: { testid: 'command-broadcast-pill' }, kinds: ['hover'], hover: 'The side a broadcast button sends to' },
      { id: 'command-row.broadcast.tick', name: '[data]', anchor: { testid: 'broadcast-choice-tick' }, kinds: ['choice'], states: ['ticked', 'unticked'] },
      { id: 'command-row.broadcast.machine', name: '[data]', anchor: { testid: 'broadcast-choice-machine' }, kinds: ['hover'], hover: 'The machine the session runs on' },
      { id: 'command-row.broadcast.text', name: 'Announcement', anchor: { testid: 'announce-text' }, kinds: ['input'] },
      { id: 'command-row.broadcast.send', name: 'Send', anchor: { testid: 'announce-send' }, kinds: ['action'], does: 'Sends the message to the sessions on the side picked' },
      { id: 'command-row.broadcast.cancel', name: 'Cancel', anchor: { testid: 'announce-cancel' }, kinds: ['action'], does: 'Puts the box away and keeps what is written' },
    ],
  },
  {
    id: 'command-row.dialog',
    name: 'Button dialog',
    files: [R + 'CommandDialog.tsx'],
    knowledge: [],
    guide: ['command-buttons'],
    assistants: { none: 'The dialog writes a button; what it sends is the same whatever assistant the tab runs.' },
    elements: [
      { id: 'command-row.dialog.backdrop', name: 'Behind the window', anchor: { testid: 'command-dialog' }, kinds: ['status'], states: ['shown'] },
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
    files: [R + 'CommandBar.tsx', R + 'command-bar/menus.tsx', R + 'PartnerTerminalPane.tsx'],
    knowledge: [],
    guide: ['remote-sessions', 'web-page'],
    assistants: { none: 'A partner is a plain shell beside a session, whatever assistant the session runs.' },
    elements: [
      { id: 'command-row.partner.tool', name: '[data]', anchor: { testid: 'partner-toggle' }, kinds: ['action', 'hover'], does: 'Opens the partner terminal, or goes back', hover: '[data]' },
      {
        id: 'command-row.partner.menu', name: 'Partner menu', anchor: { menu: 18, testid: 'partner-menu' }, kinds: [],
        items: [
          { id: 'command-row.partner.menu.machine', name: '[data]', anchor: { menu: 18, item: 'machine', testid: 'partner-menu-machine' }, kinds: ['action'], does: "Opens the terminal on the session's machine" },
          { id: 'command-row.partner.menu.here', name: 'This computer', anchor: { menu: 18, item: 'here', testid: 'partner-menu-this-computer' }, kinds: ['action'], does: 'Opens the terminal on this computer' },
        ],
      },
      { id: 'command-row.partner.header', name: 'Partner header', anchor: { testid: 'partner-header' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    id: 'command-row.tools',
    name: 'Tools under a session',
    files: [R + 'CommandBar.tsx'],
    knowledge: [],
    guide: ['web-page'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Snap, Transcripts, Browser, Artifacts, Partner and Notes sit under the session.' },
      { assistant: 'codex', kind: 'differs', what: 'The same tools without Artifacts, which are claude.ai pages.', says: null },
    ],
    elements: [
      { id: 'command-row.tools.tool', name: '[data]', anchor: { testid: 'core-tool-*' }, kinds: ['context'] },
    ],
  },
  {
    id: 'command-row.snap',
    name: 'Snap',
    files: [R + 'ScreenshotButton.tsx', R + 'CommandBar.tsx', R + 'WindowPickerModal.tsx'],
    knowledge: [{ section: 'known-issues', starts: 'On a Mac, Snap can say it has no Screen Recording permission', covers: 'until the app is quit and opened again' }, { section: 'draw', starts: 'In a session you can swap the terminal for a browser pane', covers: 'take a Snap screenshot that lands in the conversation' }],
    guide: ['snap'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Takes a picture of a window or a region and hands it to the session.' },
      { assistant: 'codex', kind: 'same', what: 'Takes a picture of a window or a region and hands it to the session.' },
    ],
    elements: [
      { id: 'command-row.snap.button', name: 'Snap', anchor: { testid: 'snap-button' }, kinds: ['action', 'hover'], does: 'Takes a picture of part of the screen', hover: 'What Snap does' },
    ],
  },
  {
    id: 'command-row.notes',
    name: 'Notes',
    files: [R + 'command-bar/NotesTool.tsx', R + 'NoteDialog.tsx'],
    knowledge: [],
    guide: ['saved-configs'],
    assistants: { none: 'A note is your own text kept with a config; no assistant reads it.' },
    elements: [
      { id: 'command-row.notes.button', name: 'Notes', anchor: { testid: 'notes-tool' }, kinds: ['action', 'hover'], does: "Opens this config's notes and the shared ones", hover: 'What the notes are' },
      { id: 'command-row.notes.list', name: 'Notes list', anchor: { testid: 'notes-popover' }, kinds: ['action'], does: 'Holds the notes of this place' },
      { id: 'command-row.notes.row', name: '[data]', anchor: { testid: 'notes-row' }, kinds: ['status'], states: ['shown'] },
      { id: 'command-row.notes.add', name: 'Add note', anchor: { testid: 'notes-add' }, kinds: ['action'], does: 'Opens a new note' },
      { id: 'command-row.notes.label', name: 'Label', anchor: { testid: 'note-label' }, kinds: ['input'] },
      { id: 'command-row.notes.text', name: 'Note', anchor: { testid: 'note-content' }, kinds: ['input'] },
      { id: 'command-row.notes.scope', name: 'This config', anchor: { testid: 'note-scope-config' }, kinds: ['choice', 'hover'], states: ['chosen', 'not-chosen'], hover: 'Where the note shows' },
      { id: 'command-row.notes.save', name: 'Save', anchor: { testid: 'note-save' }, kinds: ['action'], does: 'Keeps the note, encrypted' },
    ],
  },
  {
    id: 'command-row.artifacts',
    name: 'Artifacts',
    files: [R + 'CommandBar.tsx'],
    knowledge: [],
    guide: [],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "Opens the claude.ai artifacts of the session's account, or on another machine of the account mapped to it." },
      { assistant: 'codex', kind: 'differs', what: 'A Codex session has no Artifacts button: artifacts are claude.ai pages.', says: null },
    ],
    elements: [
      { id: 'command-row.artifacts.button', name: 'Artifacts', anchor: { testid: 'artifacts-open' }, kinds: ['action', 'hover'], does: 'Opens your artifacts on claude.ai', hover: 'What opens' },
    ],
  },
] as const satisfies readonly MapFeature[]
