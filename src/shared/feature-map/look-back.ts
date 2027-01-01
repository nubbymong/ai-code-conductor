// Layer: Look back: the Tokenomics, Insights and Memory pages.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const LOOK_BACK_FEATURES = [
  {
    id: 'look-back.tokenomics',
    name: 'Tokenomics',
    files: [R + 'components/TokenomicsPage.tsx', R + 'components/tokenomics/FilterBar.tsx', R + 'components/tokenomics/KpiRow.tsx', R + 'components/tokenomics/ModelCacheDonut.tsx', R + 'components/tokenomics/CostOverTimeChart.tsx', R + 'components/tokenomics/SessionsTable.tsx', R + 'components/tokenomics/SessionDetailDrawer.tsx', R + 'components/tokenomics/ActivityHeatmap.tsx', R + 'components/tokenomics/CostByConfig.tsx', R + 'components/tokenomics/GitHubCopilotCard.tsx'],
    knowledge: [],
    guide: ['tokenomics'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "Cost and tokens per account, model and session, read from Claude Code's conversations here and in tabs on machines." },
      { assistant: 'codex', kind: 'same', what: "Cost and tokens per account, model and session, read from Codex's conversations here and in tabs on machines." },
      { assistant: 'codex', kind: 'gap', what: 'Without a network, the default Codex model has no price and cached gpt-5.5 input is priced higher.', issue: 974 },
    ],
    elements: [
      { id: 'look-back.tokenomics.page', name: 'Tokenomics', anchor: { page: 'tokenomics' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.tokenomics.rescan', name: 'Rescan', anchor: { testid: 'tk-rescan' }, kinds: ['action', 'hover'], does: 'Reads the usage files again', hover: 'What a rescan reads' },
      { id: 'look-back.tokenomics.account', name: 'Account', anchor: { testid: 'tk-account-filter' }, kinds: ['choice'], states: ['chosen', 'not-chosen'] },
      { id: 'look-back.tokenomics.assistant', name: 'Assistant filter', anchor: { testid: 'tk-provider-filter' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.tokenomics.range', name: 'Range', anchor: { testid: 'tk-range-*' }, kinds: ['choice'], states: ['chosen', 'not-chosen'] },
      { id: 'look-back.tokenomics.life', name: 'Life-to-date', anchor: { testid: 'tk-kpi-life' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.tokenomics.week', name: 'Last 7 days', anchor: { testid: 'tk-kpi-week' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.tokenomics.week-tokens', name: 'Tokens, last 7 days', anchor: { testid: 'tk-kpi-tokens-7d' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.tokenomics.chart-title', name: 'Chart title', anchor: { testid: 'tk-chart-title' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.tokenomics.chart-metric', name: 'Chart measure', anchor: { testid: 'tk-chart-metric' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.tokenomics.model-cache', name: 'Models and cache', anchor: { testid: 'tk-model-cache' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.tokenomics.session', name: 'Session detail', anchor: { testid: 'tk-session-detail' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.tokenomics.session-account', name: 'Account of a session', anchor: { testid: 'tk-session-account' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    id: 'look-back.insights',
    name: 'Insights',
    files: [R + 'components/InsightsPage.tsx', R + 'components/insights/InsightsSections.tsx', R + 'components/KpiSidebar.tsx', R + 'components/insights/CodexRunConfirm.tsx', R + 'components/insights/CrossAccountReport.tsx'],
    knowledge: [],
    guide: ['insights'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "Runs Claude Code's own /insights per account, on a Mac the primary alone, and shows the report." },
      { assistant: 'codex', kind: 'differs', what: "Codex has no /insights: the app counts that account's own sessions and asks Codex to write the cards, read-only, without tools.", says: { words: 'Codex has no Insights command of its own', file: 'src/renderer/components/InsightsPage.tsx' } },
      { assistant: 'codex', kind: 'gap', what: 'Insights counts the sub-agents Codex starts as sessions of their own.', issue: 884 },
    ],
    elements: [
      { id: 'look-back.insights.page', name: 'Insights', anchor: { page: 'insights' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.insights.account', name: 'Account', anchor: { testid: 'insights-account-picker' }, kinds: ['choice', 'hover'], states: ['chosen', 'not-chosen'], hover: 'Whose report it is' },
      { id: 'look-back.insights.run', name: 'Report date', anchor: { testid: 'insights-run-picker' }, kinds: ['choice'], states: ['chosen', 'not-chosen'] },
      { id: 'look-back.insights.new-run', name: 'New run', anchor: { testid: 'insights-new-run' }, kinds: ['action', 'hover'], does: 'Makes a new report', hover: 'What a run does' },
      { id: 'look-back.insights.run-all', name: 'Run all', anchor: { testid: 'insights-run-all' }, kinds: ['action', 'hover'], does: 'Makes a report for each account', hover: 'What it runs' },
      { id: 'look-back.insights.summary', name: 'Summary', anchor: { testid: 'insights-summary' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.insights.glance', name: 'At a glance', anchor: { testid: 'insights-section-glance' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.insights.features', name: 'Features to try', anchor: { testid: 'insights-section-features' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    id: 'look-back.memory',
    name: 'Memory',
    files: [R + 'components/MemoryPage.tsx', R + 'components/memory/MemoryTree.tsx'],
    knowledge: [],
    guide: ['memory', 'tips'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "One tree of Claude Code's memory and rules, a card per machine; a machine you added sends only counts, sizes and folder paths." },
      { assistant: 'codex', kind: 'gap', what: "The Memory page shows only Claude Code's memory; no Codex memories or AGENTS.md files.", issue: 863 },
    ],
    elements: [
      { id: 'look-back.memory.page', name: 'Memory', anchor: { page: 'memory', testid: 'memory-page' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.memory.search', name: 'Search', anchor: { testid: 'memory-search-input' }, kinds: ['input'] },
      { id: 'look-back.memory.tree', name: 'Memory list', anchor: { testid: 'memory-tree' }, kinds: ['status'], states: ['shown'] },
      { id: 'look-back.memory.project', name: '[data]', anchor: { testid: 'memory-project-*' }, kinds: ['action'], does: "Opens the project's memory, or one of its notes" },
    ],
  },
] as const satisfies readonly MapFeature[]
