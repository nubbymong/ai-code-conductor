// Layer: Waiting (2.1.3-beta.42, #823). The one waiting part (components/ui/Waiting.tsx) draws every wait of the app,
// so the only thing a user can touch in it is the one action it can carry: the press that asks what does not answer
// to try again. Its line, its word, its number and its seconds are read, not used; the places that draw it are
// counted in their own files.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const WAITING_FEATURES = [
  {
    id: 'waiting.part',
    name: 'Waiting part',
    files: [R + 'components/ui/Waiting.tsx'],
    knowledge: [],
    guide: [],
    assistants: { none: "The loading line is a part of the app's screens and says nothing of an assistant." },
    elements: [
      { id: 'waiting.part.action', name: '[data]', anchor: { testid: 'wait-action' }, kinds: ['action'], does: 'Asks what does not answer to start again' },
    ],
  },
] as const satisfies readonly MapFeature[]
