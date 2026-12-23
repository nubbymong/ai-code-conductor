// Layer: Services (2.1.3-beta.43, #850). The overlay under the Services pill in the title bar; the map starts here with what
// that lane adds. The rest of the overlay is not mapped yet: its sites are counted in their own files. Its id is the one the
// log writers' table (writers.ts) already gives the lines of what the services say.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const SERVICES_FEATURES = [
  {
    id: 'services.state',
    name: 'Services overlay',
    files: [R + 'components/ConductorServicesPanel.tsx', R + 'components/services/ServicesParts.tsx'],
    knowledge: ['services'],
    guide: [],
    tour: [],
    elements: [
      {
        id: 'services.state.open-logs', name: 'Open logs folder', anchor: { testid: 'services-open-logs' }, kinds: ['action'],
        does: 'Opens the folder the app log is in', calls: ['DEBUG_OPEN_FOLDER'],
      },
      {
        id: 'services.state.week-copy', name: 'Copy', anchor: { testid: 'services-week-copy' }, kinds: ['action'],
        does: "Copies the week's causes and today's freezes with their reports",
      },
    ],
  },
] as const satisfies readonly MapFeature[]
