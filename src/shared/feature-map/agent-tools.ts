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
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Claude Code sessions get the tools switched on here: browser, canvas, review and vision tools.' },
      { assistant: 'codex', kind: 'differs', what: 'On the Auto preset only the canvas snapshot, review and inbox tools run without asking; Codex is refused the others.', says: { words: "Most of the app's own tools are refused", file: 'src/renderer/providers/codex/index.ts' } },
    ],
    elements: [
      { id: 'agent-tools.page.page', name: 'Agent tools', anchor: { page: 'vision', testid: 'mcp-tools' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.page.head', name: 'Agent tools switch', anchor: { testid: 'tools-head' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.page.tool', name: '[data]', anchor: { testid: 'tool-*' }, kinds: ['hover', 'status'], states: ['shown'], hover: 'The machine, and how many sessions' },
    ],
  },
  {
    id: 'agent-tools.sentinel',
    name: 'Sentinel',
    files: [R + 'components/sentinel/SentinelDot.tsx', R + 'components/sentinel/SentinelPanel.tsx', R + 'components/sentinel/HarnessMark.tsx'],
    knowledge: [{ section: 'sentinel', starts: 'Sentinel is an optional watcher', covers: 'checks new releases of the assistants you use' }],
    guide: ['sentinel'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "Watches Claude Code's releases and models, and has an account analyse each update for changes that affect the app." },
      { assistant: 'codex', kind: 'differs', what: "Watches Codex's releases and has an account analyse each update, but gives no model notices while the installed Codex's own model list can be read.", says: null },
    ],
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
      { id: 'agent-tools.sentinel.menu', name: 'Menu', anchor: { testid: 'sentinel-menu' }, kinds: ['status'], states: ['open'] },
      { id: 'agent-tools.sentinel.rerun', name: 'Check again', anchor: { testid: 'sentinel-rerun' }, kinds: ['action'], does: 'Checks the release again' },
    ],
  },
  {
    id: 'agent-tools.orchestration',
    name: 'Orchestration preview',
    files: [R + 'components/CloudAgentsPage.tsx', R + 'components/orchestration-preview/OrchestrationPreview.tsx', R + 'components/EarlierAgents.tsx', R + 'components/orchestration-preview/Board.tsx', R + 'components/orchestration-preview/Inspector.tsx'],
    knowledge: [],
    guide: ['orchestration'],
    assistants: { none: 'A walkthrough with mock data, and the saved list of earlier cloud agents; it starts no assistant.' },
    elements: [
      { id: 'agent-tools.orchestration.page', name: 'Orchestration preview', anchor: { page: 'cloud-agents', testid: 'cloud-agents-page' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.orchestration.chapters', name: 'Walkthrough chapters', anchor: { testid: 'orchestration-chapters' }, kinds: ['status'], states: ['shown'] },
      { id: 'agent-tools.orchestration.chapter', name: '[data]', anchor: { testid: 'orchestration-chapter-*' }, kinds: ['action'], does: 'Shows that part of the walkthrough' },
    ],
  },
  {
    // 2.2.1: one assistant asking the other for a second opinion on the work.
    id: 'agent-tools.code-review',
    name: 'Code review',
    files: [R + 'components/settings/CodeReviewTools.tsx', R + 'components/AgentToolsPage.tsx', R + 'components/SessionStatusStrip.tsx', R + 'components/settings/accounts/AccountsSurface.tsx'],
    knowledge: [{ section: 'code-review', starts: 'Code review asks the other assistant for a second opinion', covers: 'From a Claude session, ask for a Codex review' }],
    guide: ['code-review'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Claude Code can ask Codex for a review and counts them on its status line; on another machine only on Linux x86-64, never a container.' },
      { assistant: 'codex', kind: 'differs', what: 'Asks Claude Code, which can read other files of the project; the Codex reviewer of a Claude Code session runs no commands and reads only what it is sent. On another machine only on Linux x86-64, never a container.', says: null },
      { assistant: 'codex', kind: 'gap', what: 'Its status line shows no count of the reviews it asked for.', issue: 1007 },
    ],
    elements: [
      {
        id: 'agent-tools.code-review.switches', name: 'Tool switches', anchor: { setting: 'conductorTools' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], does: 'The switches of the tools, Codex review and Claude review among them',
      },
    ],
  },
  {
    // 2.2.1: Claude Code's own scripts that run many agents at once.
    id: 'agent-tools.workflows',
    name: 'Dynamic Workflows',
    files: [R + 'components/SettingsPage.tsx', R + 'components/sidebar/Badges.tsx', R + 'components/sidebar/SessionRow.tsx'],
    knowledge: [{ section: 'sessions', starts: 'The sidebar. Saved and Running are one switch', covers: 'how many agents, shells or watchers the session runs' }],
    guide: ['dynamic-workflows'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "Cards show the agents a workflow runs, and a setting can switch Claude Code's dynamic workflows off." },
      { assistant: 'codex', kind: 'differs', what: 'The switch is for Claude Code only; Codex sessions start as before.', says: { words: 'Disable Claude Code dynamic workflows', file: 'src/renderer/components/SettingsPage.tsx' } },
    ],
    elements: [
      {
        id: 'agent-tools.workflows.off', name: 'Disable Claude Code dynamic workflows', anchor: { setting: 'disableClaudeWorkflows' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], when: { harness: ['claude'] }, does: 'Starts Claude Code sessions with dynamic workflows off',
      },
    ],
  },
] as const satisfies readonly MapFeature[]
