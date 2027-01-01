// Layer: Services (2.1.3-beta.43, #850). The overlay under the Services pill in the title bar; the map starts here with what
// that lane adds. The rest of the overlay is not mapped yet: its sites are counted in their own files. Its id is the one the
// log writers' table (writers.ts) already gives the lines of what the services say.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const SERVICES_FEATURES = [
  {
    id: 'services.state',
    name: 'Services overlay',
    files: [R + 'components/ConductorServicesPanel.tsx', R + 'components/services/ServicesParts.tsx', R + 'components/services/MachineCard.tsx', R + 'components/ConductorHealthPill.tsx', R + 'components/statuses/ProviderCap.tsx', R + 'components/statuses/StatusesButton.tsx', R + 'components/statuses/StatusFlyout.tsx', R + 'components/statuses/StatusPill.tsx', R + 'components/statuses/StatusPin.tsx'],
    knowledge: ['services'],
    guide: ['services'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "The title bar shows Claude's public service status while Claude Code is on." },
      { assistant: 'codex', kind: 'same', what: "The title bar shows OpenAI's public service status while Codex is on." },
    ],
    elements: [
      {
        id: 'services.state.open-logs', name: 'Open logs folder', anchor: { testid: 'services-open-logs' }, kinds: ['action'],
        does: 'Opens the folder the app log is in', calls: ['DEBUG_OPEN_FOLDER'],
      },
      {
        id: 'services.state.week-copy', name: 'Copy', anchor: { testid: 'services-week-copy' }, kinds: ['action'],
        does: "Copies the week's causes and today's freezes with their reports",
      },
      {
        id: 'services.state.card', name: 'Machine card', anchor: { testid: 'services-helper-*' }, kinds: ['context'],
        does: 'Opens its menu at the pointer',
      },
      { id: 'services.state.card-name', name: 'Machine name', anchor: { testid: 'services-card-name-*' }, kinds: ['hover'], hover: '[data]' },
      {
        id: 'services.state.card-menu', name: 'Actions', anchor: { testid: 'services-card-menu-*' }, kinds: ['action'],
        does: 'Opens the menu of this machine',
      },
      // What the Actions button and a right press on a card open.
      { id: 'services.state.menu', name: 'Menu', anchor: { testid: 'services-menu' }, kinds: ['status'], states: ['open'] },
      { id: 'services.state.card-system', name: 'System line', anchor: { testid: 'services-card-system-*' }, kinds: ['hover'], hover: '[data]' },
      { id: 'services.state.card-reason', name: 'Why it needs you', anchor: { testid: 'services-card-reason-*' }, kinds: ['hover'], hover: '[data]' },
      {
        id: 'services.state.card-action', name: 'Action', anchor: { testid: 'services-card-action-*' }, kinds: ['action'],
        does: 'Starts or reconnects what needs you on this machine',
      },
      { id: 'services.state.card-kept', name: 'Kept', anchor: { testid: 'services-card-kept-*' }, kinds: ['hover'], hover: '[data]' },
      { id: 'services.state.usage-read', name: 'Read', anchor: { testid: 'services-usage-read-*' }, kinds: ['hover'], hover: 'Read at' },
      { id: 'services.state.usage-name', name: 'Figure name', anchor: { testid: 'services-usage-name-*' }, kinds: ['hover'], hover: '[data]' },
      { id: 'services.state.card-cpu', name: 'CPU', anchor: { testid: 'services-card-cpu-*' }, kinds: ['hover'], hover: '[data]' },
      { id: 'services.state.usage-cpu', name: 'CPU figure', anchor: { testid: 'services-usage-cpu-*' }, kinds: ['hover'], hover: '[data]' },
      { id: 'services.state.history', name: 'Half hour', anchor: { testid: 'services-card-history-*' }, kinds: ['hover'], hover: 'The last 30 minutes' },
      { id: 'services.state.pill', name: 'Services', anchor: { testid: 'status-bar-services' }, kinds: ['action', 'hover'], does: 'Opens or closes Services', hover: 'What the pill reads' },
      { id: 'services.state.pill-folded', name: 'Services, folded', anchor: { testid: 'status-services' }, kinds: ['action', 'hover'], does: 'Opens or closes Services', hover: 'What the pill reads' },
      { id: 'services.state.panel', name: 'Services panel', anchor: { testid: 'services-panel' }, kinds: ['status'], states: ['shown'] },
      { id: 'services.state.counts', name: 'Counts', anchor: { testid: 'services-counts' }, kinds: ['status'], states: ['shown'] },
      { id: 'services.state.rows', name: 'Services list', anchor: { testid: 'services-rows' }, kinds: ['status'], states: ['shown'] },
      { id: 'services.state.simple', name: 'Simple', anchor: { testid: 'services-view-simple' }, kinds: ['action'], does: 'Shows the short view' },
      { id: 'services.state.advanced', name: 'Advanced', anchor: { testid: 'services-view-advanced' }, kinds: ['action'], does: 'Shows each process' },
      { id: 'services.state.week', name: 'This week', anchor: { testid: 'services-week' }, kinds: ['status'], states: ['shown'] },
      { id: 'services.state.helper-usage', name: 'Helper usage', anchor: { testid: 'svc-helper-*' }, kinds: ['status'], states: ['shown'] },
    ],
  },
] as const satisfies readonly MapFeature[]
