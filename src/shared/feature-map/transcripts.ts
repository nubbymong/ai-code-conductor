// Layer: Transcripts (2.1.3-beta.45, GUIDE45 PR 8). The Transcripts page: its search, its list and the open
// conversation; the rest of the page is counted in its own files.
import type { MapFeature } from './types'

const R = 'src/renderer/components/'

export const TRANSCRIPTS_FEATURES = [
  {
    id: 'transcripts.search',
    name: 'Search',
    files: [R + 'GlobalLogsView.tsx'],
    knowledge: [],
    guide: ['transcripts'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Search finds text across the saved Claude Code conversations.' },
      { assistant: 'codex', kind: 'same', what: 'Search finds text across the saved Codex conversations.' },
    ],
    elements: [
      { id: 'transcripts.search.field', name: 'Search', anchor: { testid: 'logs-search' }, kinds: ['input'] },
      { id: 'transcripts.search.page', name: 'Transcripts', anchor: { page: 'logs' }, kinds: ['status'], states: ['shown'] },
    ],
  },
  {
    id: 'transcripts.list',
    name: 'Conversation list',
    files: [R + 'logs/ConversationList.tsx', R + 'LogsButton.tsx', R + 'logs/LogState.tsx', R + 'logs/DeleteDialog.tsx', R + 'logs/FlashWord.tsx'],
    knowledge: [],
    guide: ['transcripts'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Saved Claude Code conversations are listed, each open to read or resume.' },
      { assistant: 'codex', kind: 'same', what: 'Saved Codex conversations are listed, each open to read or resume.' },
    ],
    elements: [
      {
        id: 'transcripts.list.conversations', name: 'Conversations', anchor: { testid: 'logs-list' }, kinds: [],
        items: [
          { id: 'transcripts.list.conversations.conversation', name: '[data]', anchor: { testid: 'log-conversation' }, kinds: ['action'], does: 'Opens the conversation' },
          { id: 'transcripts.list.conversations.match', name: '[data]', anchor: { testid: 'log-hit' }, kinds: ['action'], does: 'Opens the conversation at the match' },
          { id: 'transcripts.list.conversations.match-count', name: '[data]', anchor: { testid: 'log-match-count' }, kinds: ['status'], states: ['shown'] },
        ],
      },
      { id: 'transcripts.list.from-session', name: 'Transcripts', anchor: { testid: 'logs-toggle' }, kinds: ['action', 'hover'], does: "Opens this session's transcripts", hover: 'What it opens' },
    ],
  },
  {
    id: 'transcripts.conversation',
    name: 'Open conversation',
    files: [R + 'logs/OpenConversation.tsx', R + 'logs/ConversationButtons.tsx', R + 'logs/ConversationParts.tsx', R + 'logs/ChatTranscriptView.tsx', R + 'logs/MarkdownMessage.tsx', R + 'logs/Outline.tsx', R + 'logs/ToolCallRow.tsx', R + 'logs/ViewSwitch.tsx', R + 'LogsPane.tsx'],
    knowledge: [],
    guide: ['transcripts'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'A conversation is read with its messages and tool calls, and its Files list holds what it edited.' },
      { assistant: 'codex', kind: 'gap', what: 'The Files list of a Codex conversation is empty.', issue: 1006 },
    ],
    elements: [
      {
        id: 'transcripts.conversation.open', name: '[data]', anchor: { testid: 'logs-conversation' }, kinds: [],
        items: [
          { id: 'transcripts.conversation.open.facts', name: '[data]', anchor: { testid: 'logs-meta' }, kinds: ['status'], states: ['shown'], does: 'Where and when it ran, and on which account' },
          { id: 'transcripts.conversation.open.resume', name: '[data]', anchor: { testid: 'logs-resume' }, kinds: ['action', 'hover'], does: 'Goes on with the conversation in a session', hover: 'Why it cannot' },
        ],
      },
    ],
  },
] as const satisfies readonly MapFeature[]
