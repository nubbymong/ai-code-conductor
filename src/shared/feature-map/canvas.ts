// Layer: Agent Canvas (2.1.3-beta.45, GUIDE45 PR 8). The parts the Feature Guide's canvas walk uses; the rest of the
// canvas is counted in its own files.
import type { MapFeature } from './types'

const R = 'src/renderer/components/'

export const CANVAS_FEATURES = [
  {
    id: 'canvas.open',
    name: 'Canvas button',
    files: [R + 'AgentCanvasButton.tsx', R + 'CanvasQueuePopover.tsx'],
    knowledge: [],
    guide: ['canvas'],
    elements: [
      {
        id: 'canvas.open.button', name: 'Canvas', anchor: { testid: 'canvas-button' }, kinds: ['action', 'hover'],
        does: "Opens the canvas in the terminal's place, or goes back to it", hover: '[data]',
      },
    ],
  },
  {
    id: 'canvas.page',
    name: 'Canvas page',
    files: [R + 'AgentCanvasPane.tsx', R + 'CanvasCompleteButton.tsx', R + 'CanvasEmptyState.tsx', R + 'CanvasEvidenceRecall.tsx', R + 'CanvasExplainedPage.tsx', R + 'CanvasFiledStrip.tsx', R + 'CanvasHistoryControl.tsx', R + 'CanvasLibrary.tsx', R + 'CodexCanvasNotices.tsx', R + 'ExcalidrawPane.tsx'],
    knowledge: [{ section: 'canvas-review-model', starts: 'The Agent Canvas is where the agent shows you work to review', covers: 'a mockup, a plan, or the app to test' }],
    guide: ['canvas'],
    elements: [
      { id: 'canvas.page.frame', name: 'Canvas page', anchor: { testid: 'canvas-content-frame' }, kinds: ['status'], states: ['shown'], does: 'The page the agent made, marked up in place' },
    ],
  },
  {
    id: 'canvas.notes',
    name: 'Canvas notes',
    files: [R + 'CanvasNotesPanel.tsx', R + 'CanvasPauseShield.tsx', R + 'CanvasXrayReadout.tsx'],
    knowledge: [],
    guide: ['canvas'],
    elements: [
      { id: 'canvas.notes.text', name: 'Note', anchor: { testid: 'composer-textarea' }, kinds: ['input'] },
      { id: 'canvas.notes.clear-target', name: 'Clear the target', anchor: { testid: 'composer-clear-focus' }, kinds: ['action'], does: 'Takes the chosen part off the note' },
      { id: 'canvas.notes.add', name: '[data]', anchor: { testid: 'composer-add-note' }, kinds: ['action'], does: 'Keeps the note in the review' },
      { id: 'canvas.notes.reject', name: '[data]', anchor: { testid: 'decision-reject' }, kinds: ['action', 'hover'], does: 'Picks, or takes back, the decision to reject', hover: 'The move, where it is the only one' },
      { id: 'canvas.notes.send', name: '[data]', anchor: { testid: 'canvas-submit' }, kinds: ['action'], does: "Sends the review to the session's agent" },
    ],
  },
] as const satisfies readonly MapFeature[]
