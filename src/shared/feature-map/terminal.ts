// Layer: Terminal (2.1.3-beta.43, #848). A session's terminal itself. On the map so far: the row at the top of its
// earlier lines; the rest of the view is counted in its own files.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const TERMINAL_FEATURES = [
  {
    id: 'terminal.earlier-lines',
    name: 'Earlier lines',
    files: [R + 'components/TerminalView.tsx'],
    knowledge: [],
    guide: [],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "Lines the terminal no longer keeps are drawn again from memory, while Select and right-click to copy is on; Claude Code's full screen has none." },
      { assistant: 'codex', kind: 'differs', what: 'From 0.157.1 Codex draws its own whole screen and takes the wheel itself, so no earlier lines stand over it, unless its /tui is set to Scrollback.', says: { words: 'Codex draws its own screen and takes the wheel itself', file: 'src/shared/app-knowledge.ts' } },
    ],
    elements: [
      {
        id: 'terminal.earlier-lines.row', name: 'Open transcripts', anchor: { testid: 'earlier-row' }, kinds: ['action', 'hover'],
        does: 'Opens Transcripts, from the row above the earlier lines', hover: '[data]',
      },
    ],
  },
  {
    id: 'terminal.view',
    name: "A session's terminal",
    files: [R + 'components/TerminalView.tsx', R + 'components/StageEmptyState.tsx', R + 'components/terminal/ScrollToBottomButton.tsx'],
    knowledge: [],
    guide: [],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "Claude Code draws in the window's terminal; on Windows, its local tabs run on Windows' own console engine." },
      { assistant: 'codex', kind: 'differs', what: 'Codex draws in the same terminal; on Windows a local Codex session runs on the console engine the app ships.', says: { words: 'a local Codex session runs under the console host the app ships with', file: 'src/shared/app-knowledge.ts' } },
      { assistant: 'codex', kind: 'gap', what: "On Windows the window takes a Codex session to run on the app's own console engine, even when Codex fell back to Windows' engine.", issue: 892 },
    ],
    elements: [
      { id: 'terminal.view.page', name: 'Sessions', anchor: { page: 'sessions' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    // 2.2.1: copying out of a terminal and pasting into one.
    id: 'terminal.clipboard',
    name: 'Copy and paste',
    files: [R + 'components/TerminalView.tsx', R + 'components/TerminalContextMenu.tsx', R + 'components/ExcalidrawModal.tsx', R + 'components/SettingsPage.tsx'],
    knowledge: [
      { section: 'shortcuts', starts: 'Alt+V pastes a picture from the clipboard', covers: "It presses the assistant's own paste key" },
      { section: 'shortcuts', starts: 'Right-click in a terminal, with Select and right-click to copy', covers: 'select text and right-click to copy it' },
    ],
    guide: ['excalidraw'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "By default right-click copies; Alt+V presses Claude Code's paste key, first putting a copied picture file's picture on the clipboard in local tabs (not Linux)." },
      { assistant: 'codex', kind: 'differs', what: 'Takes the mouse unless /tui is Scrollback, so Select and right-click to copy does not reach it; its right press copies and may paste. In local tabs on Windows and macOS it reads a copied picture file itself.', says: { words: 'takes the mouse itself, unless its own /tui is set to Scrollback', file: 'src/renderer/providers/codex/index.ts' } },
    ],
    elements: [
      {
        id: 'terminal.clipboard.menu', name: 'Terminal menu', anchor: { menu: 13, testid: 'terminal-ctx-menu' }, kinds: [],
        items: [
          { id: 'terminal.clipboard.menu.copy-link', name: 'Copy link address', anchor: { menu: 13, item: 'copy-link' }, kinds: ['action'], does: 'Copies the address of the link pointed at' },
          { id: 'terminal.clipboard.menu.copy', name: 'Copy', anchor: { menu: 13, item: 'copy' }, kinds: ['action'], does: 'Copies the selected text' },
          { id: 'terminal.clipboard.menu.copy-one-line', name: 'Copy one line', anchor: { menu: 13, item: 'copy-one-line' }, kinds: ['action'], does: 'Copies the selection joined into one line' },
          { id: 'terminal.clipboard.menu.copy-as-shown', name: 'Copy as shown', anchor: { menu: 13, item: 'copy-as-shown' }, kinds: ['action'], does: 'Copies the selection with its lines as drawn' },
          { id: 'terminal.clipboard.menu.paste', name: 'Paste', anchor: { menu: 13, item: 'paste' }, kinds: ['action'], does: 'Pastes the clipboard into the session' },
          { id: 'terminal.clipboard.menu.repaint', name: 'Repaint terminal', anchor: { menu: 13, item: 'repaint' }, kinds: ['action'], does: 'Draws the terminal again' },
        ],
      },
      { id: 'terminal.clipboard.paste-image', name: 'Paste clipboard image', anchor: { shortcut: 'pasteImage' }, kinds: ['key'], does: 'Pastes a picture from the clipboard into the session' },
      {
        id: 'terminal.clipboard.classic', name: 'Select and right-click to copy', anchor: { setting: 'classicTerminalCopyPaste' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], does: 'Keeps the mouse for selecting and copying instead of the assistant taking it',
      },
    ],
  },
] as const satisfies readonly MapFeature[]
