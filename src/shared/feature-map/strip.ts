// Layer: Status strip (2.1.3-beta.42, #847). The strip under a session's terminal. On the map so far: the mode pill
// (components/strip/ModeControl.tsx), what the session may do and a way to change it, and the effort pill
// (components/strip/ModelEffortControls.tsx); the rest of the strip is counted in its own files.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const STRIP_FEATURES = [
  {
    id: 'status-strip.mode',
    name: 'Mode',
    files: [R + 'components/strip/ModeControl.tsx'],
    knowledge: [],
    guide: [],
    tour: [],
    harnessItems: ['mode'],
    elements: [
      {
        id: 'status-strip.mode.pill', name: '[data]', anchor: { testid: 'strip-mode' }, kinds: ['action', 'hover'],
        does: 'Change mode', hover: '[data]',
      },
      {
        id: 'status-strip.mode.menu', name: 'Permissions menu', anchor: { menu: 47, testid: 'mode-menu' }, kinds: [],
        items: [
          { id: 'status-strip.mode.menu.mode', name: '[data]', anchor: { menu: 47, item: '*' }, kinds: ['action'], does: 'Set mode' },
        ],
      },
    ],
  },
  {
    id: 'status-strip.effort',
    name: 'Effort',
    files: [R + 'components/strip/ModelEffortControls.tsx'],
    knowledge: [],
    guide: [],
    tour: [],
    elements: [
      {
        id: 'status-strip.effort.pill', name: '[data]', anchor: { testid: 'strip-effort' }, kinds: ['action', 'hover'],
        does: 'Change effort', hover: '[data]',
      },
    ],
  },
] as const satisfies readonly MapFeature[]
