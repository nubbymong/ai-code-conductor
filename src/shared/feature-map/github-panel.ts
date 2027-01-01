// Layer: GitHub panel: the panel at the right of a session, the button that opens it, GitHub's part of Settings, and AI credits.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const GITHUB_PANEL_FEATURES = [
  {
    id: 'github-panel.button',
    name: 'GitHub on the session header',
    files: [R + 'components/SessionHeader.tsx'],
    knowledge: [],
    guide: ['github'],
    assistants: { none: "The button belongs to the repository of the session's folder, whatever runs there." },
    elements: [
      { id: 'github-panel.button.header', name: 'Session header', anchor: { testid: 'session-header' }, kinds: ['status'], states: ['shown'] },
      { id: 'github-panel.button.group', name: 'GitHub group', anchor: { testid: 'session-group-github' }, kinds: ['status'], states: ['shown'] },
      { id: 'github-panel.button.pill', name: 'GitHub', anchor: { testid: 'session-pill-github' }, kinds: ['status', 'hover'], states: ['shown'], hover: 'What the link says' },
    ],
  },
  {
    id: 'github-panel.panel',
    name: 'GitHub panel',
    files: [R + 'components/github/GitHubPanel.tsx', R + 'components/github/PanelHeader.tsx', R + 'components/github/SectionFrame.tsx', R + 'components/github/sections/ActivePRSection.tsx', R + 'components/github/RateLimitBanner.tsx', R + 'components/github/sections/CISection.tsx', R + 'components/github/sections/IssuesSection.tsx', R + 'components/github/sections/LocalGitSection.tsx', R + 'components/github/sections/NotificationsSection.tsx', R + 'components/github/sections/ReviewsSection.tsx', R + 'components/github/sections/SessionContextSection.tsx'],
    knowledge: [{ section: 'github', starts: 'Connect a GitHub account once', covers: 'every project session can show a live GitHub panel' }],
    guide: ['github'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'For a session on this computer, Session Context reads the Claude Code conversation for recent files and, if allowed, issue references.' },
      { assistant: 'codex', kind: 'same', what: 'For a session on this computer, Session Context reads the Codex conversation for recent files and, if allowed, issue references.' },
    ],
    elements: [
      { id: 'github-panel.panel.panel', name: 'GitHub panel', anchor: { testid: 'github-panel' }, kinds: ['status'], states: ['shown'] },
      { id: 'github-panel.panel.hide', name: 'Hide', anchor: { testid: 'github-panel-hide' }, kinds: ['action', 'hover'], does: 'Hides the panel', hover: 'What the button does' },
      { id: 'github-panel.panel.section', name: '[data]', anchor: { testid: 'github-section-*' }, kinds: ['status'], states: ['shown'] },
      { id: 'github-panel.panel.toggle', name: '[data]', anchor: { testid: 'github-toggle-*' }, kinds: ['action'], does: 'Opens or closes the section' },
      { id: 'github-panel.panel.open-pr', name: 'Open in GitHub', anchor: { testid: 'github-open-pr' }, kinds: ['action'], does: 'Opens the pull request in your browser' },
    ],
  },
  {
    id: 'github-panel.setup',
    name: 'GitHub for a session',
    files: [R + 'components/session/SessionGitHubConfig.tsx', R + 'components/github/GitHubSetupDialog.tsx', R + 'components/github/AutoDetectBanner.tsx'],
    knowledge: [],
    guide: ['github'],
    assistants: { none: 'Connecting GitHub to a session is about the repository in its folder, not about the assistant.' },
    elements: [
      { id: 'github-panel.setup.use', name: 'Use this', anchor: { testid: 'github-session-use' }, kinds: ['action'], does: 'Takes the repository found in the folder' },
      { id: 'github-panel.setup.save', name: 'Save', anchor: { testid: 'github-session-save' }, kinds: ['action'], does: 'Connects the session to the repository' },
      { id: 'github-panel.setup.close', name: 'Close', anchor: { testid: 'github-config-close' }, kinds: ['action'], does: 'Closes the window' },
    ],
  },
  {
    id: 'github-panel.accounts',
    name: 'GitHub accounts',
    files: [R + 'components/github/config/AccountsSection.tsx', R + 'components/github/config/AddProfileModal.tsx', R + 'components/github/config/AccountPanel.tsx', R + 'components/github/ExpiryBanner.tsx', R + 'components/github/config/AppWideFeatures.tsx', R + 'components/github/config/GitHubConfigTab.tsx', R + 'components/github/config/OAuthDeviceFlow.tsx', R + 'components/github/config/PermissionsSummary.tsx', R + 'components/github/config/PrivacySettings.tsx', R + 'components/github/config/SyncSettings.tsx'],
    knowledge: [],
    guide: ['github', 'credits'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Connect GitHub accounts and choose what is synced; the conversation scan, off by default, reads messages for issue references.' },
      { assistant: 'codex', kind: 'same', what: "Connect GitHub accounts and choose what is synced for a Codex session's panel too." },
      { assistant: 'codex', kind: 'gap', what: "The setting that scans a conversation for issue references says Claude conversation, though it scans a Codex session's too.", issue: 1008 },
    ],
    elements: [
      { id: 'github-panel.accounts.add', name: 'Add account', anchor: { testid: 'github-add-account' }, kinds: ['action'], does: 'Opens the ways to add a GitHub account' },
      { id: 'github-panel.accounts.sign-in', name: 'Sign in', anchor: { testid: 'github-add-sign-in' }, kinds: ['action'], does: 'Signs in to GitHub in your browser' },
      { id: 'github-panel.accounts.token', name: 'Save PAT', anchor: { testid: 'github-add-pat-save' }, kinds: ['action'], does: 'Checks the token and keeps it' },
      { id: 'github-panel.accounts.avatar', name: '[data]', anchor: { testid: 'github-account-avatar' }, kinds: ['hover'], hover: 'The account' },
      { id: 'github-panel.accounts.feature', name: '[data]', anchor: { testid: 'github-account-feature-*' }, kinds: ['choice'], states: ['ticked', 'unticked'] },
    ],
  },
  {
    id: 'github-panel.credits',
    name: 'AI credits',
    files: [R + 'components/github/AiUsageChip.tsx', R + 'components/AiUsagePopover.tsx', R + 'components/settings/CopilotMeterSettings.tsx'],
    knowledge: [],
    guide: ['credits'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "The usage popover shows Claude Code's 5-hour and weekly windows beside GitHub's figures." },
      { assistant: 'codex', kind: 'same', what: "The usage popover shows Codex's 5-hour and weekly windows beside GitHub's figures." },
    ],
    elements: [
      { id: 'github-panel.credits.chip', name: 'AI credits', anchor: { testid: 'ai-usage-chip' }, kinds: ['action', 'hover'], does: "Opens the month's usage", hover: 'Credits used of the month' },
      { id: 'github-panel.credits.popover', name: 'AI usage', anchor: { testid: 'ai-usage-popover' }, kinds: ['status'], states: ['shown'] },
    ],
  },
] as const satisfies readonly MapFeature[]
