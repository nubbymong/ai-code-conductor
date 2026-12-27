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
    files: [R + 'components/TerminalView.tsx'],
    knowledge: [],
    guide: [],
    elements: [
      { id: 'terminal.view.page', name: 'Sessions', anchor: { page: 'sessions' }, kinds: ['status'], states: ['shown'] },
    ],
  },
] as const satisfies readonly MapFeature[]
