// Layer: Agent tools: the Agent tools page, and what stands beside it for agents: Sentinel and the orchestration preview.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const AGENT_TOOLS_FEATURES = [
  {
    id: 'agent-tools.page',
    name: 'Agent tools page',
    files: [R + 'components/AgentToolsPage.tsx'],
    knowledge: [{ section: 'tools', starts: 'The app can hand every session a small set of ready-made tools', covers: 'a small set of ready-made tools with no setup' }, { section: 'code-review', starts: 'Each direction has its own switch on the Agent tools page', covers: 'Codex review (Claude sessions can ask Codex to review)' }],
    guide: ['agent-tools', 'code-review'],
    elements: [
      { id: 'agent-tools.page.page', name: 'Agent tools', anchor: { page: 'vision', testid: 'mcp-tools' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.page.head', name: 'Agent tools switch', anchor: { testid: 'tools-head' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.page.tool', name: '[data]', anchor: { testid: 'tool-*' }, kinds: ['hover', 'status'], states: ['shown'], hover: 'The machine, and how many sessions' },
    ],
  },
  {
    id: 'agent-tools.sentinel',
    name: 'Sentinel',
    files: [R + 'components/sentinel/SentinelDot.tsx', R + 'components/sentinel/SentinelPanel.tsx'],
    knowledge: [{ section: 'sentinel', starts: 'Sentinel is an optional watcher', covers: 'checks new releases of the assistants you use' }],
    guide: ['sentinel'],
    elements: [
      { id: 'agent-tools.sentinel.pill', name: 'Sentinel', anchor: { testid: 'sentinel-cap' }, kinds: ['hover', 'action'], does: 'Opens the findings', hover: 'What Sentinel last found' },
      { id: 'agent-tools.sentinel.pill-folded', name: 'Sentinel, folded', anchor: { testid: 'status-sentinel' }, kinds: ['hover', 'action'], does: 'Opens the findings', hover: 'What Sentinel last found' },
      { id: 'agent-tools.sentinel.panel', name: 'Sentinel panel', anchor: { testid: 'sentinel-panel' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.sentinel.row', name: '[data]', anchor: { testid: 'sentinel-row-*' }, kinds: ['action', 'hover'], does: "Opens that assistant's findings", hover: 'The release that was checked' },
      { id: 'agent-tools.sentinel.finding', name: 'Finding', anchor: { testid: 'sentinel-finding' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.sentinel.evidence', name: 'Release note', anchor: { testid: 'sentinel-finding-evidence' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.sentinel.open', name: 'Open finding', anchor: { testid: 'sentinel-finding-open' }, kinds: ['action', 'hover'], does: 'Shows the finding whole', hover: 'What the button opens' },
      { id: 'agent-tools.sentinel.note', name: 'Note', anchor: { testid: 'sentinel-note' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.sentinel.more', name: 'Sentinel menu', anchor: { testid: 'sentinel-panel-menu' }, kinds: ['action'], does: 'Opens the menu of the panel' },
      { id: 'agent-tools.sentinel.menu', name: 'Menu', anchor: { testid: 'services-menu' }, kinds: ['status'], states: ['open'] },
      { id: 'agent-tools.sentinel.rerun', name: 'Check again', anchor: { testid: 'sentinel-rerun' }, kinds: ['action'], does: 'Checks the release again' },
    ],
  },
  {
    id: 'agent-tools.orchestration',
    name: 'Orchestration preview',
    files: [R + 'components/CloudAgentsPage.tsx', R + 'components/orchestration-preview/OrchestrationPreview.tsx'],
    knowledge: [],
    guide: ['orchestration'],
    elements: [
      { id: 'agent-tools.orchestration.page', name: 'Orchestration preview', anchor: { page: 'cloud-agents', testid: 'cloud-agents-page' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.orchestration.chapters', name: 'Walkthrough chapters', anchor: { testid: 'orchestration-chapters' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.orchestration.chapter', name: '[data]', anchor: { testid: 'orchestration-chapter-*' }, kinds: ['action'], does: 'Shows that part of the walkthrough' },
    ],
  },
] as const satisfies readonly MapFeature[]
