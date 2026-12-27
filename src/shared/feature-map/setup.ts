// Layer: Setup (2.1.3-beta.45): the one short setup a new install walks through, page by page.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const SETUP_FEATURES = [
  {
    id: 'setup.frame',
    name: 'Back and Next',
    files: [R + 'setup/SetupPage.tsx'],
    knowledge: [{ section: 'first-run', starts: 'What happens on the first start of the app', covers: 'one short walk with one thing on each page and Back to return' }],
    guide: [],
    elements: [
      { id: 'setup.frame.back', name: 'Back', anchor: { testid: 'setup-back' }, kinds: ['action'], does: 'Goes to the page before' },
      { id: 'setup.frame.next', name: 'Next', anchor: { testid: 'setup-next' }, kinds: ['action'], does: 'Goes to the next page, or starts the first session; held until the page has what it needs' },
    ],
  },
  {
    id: 'setup.assistants',
    name: 'Your assistants',
    files: [R + 'setup/AssistantsPage.tsx', R + 'setup/AssistantRow.tsx'],
    knowledge: [],
    guide: [],
    elements: [
      { id: 'setup.assistants.action', name: 'Row button', anchor: { testid: 'assistant-action-*' }, kinds: ['action'], does: 'Installs, updates, adds to PATH or signs in, after saving that the assistant is used' },
      { id: 'setup.assistants.ready', name: 'Ready', anchor: { testid: 'assistant-ready-*' }, kinds: ['status'], states: ['ready'] },
      { id: 'setup.assistants.stop', name: 'Stop or Cancel', anchor: { testid: 'assistant-stop-*' }, kinds: ['action'], does: 'Stops the install, or gives the sign-in up' },
      { id: 'setup.assistants.other-way', name: 'Another way in', anchor: { testid: 'assistant-way-*' }, kinds: ['action'], does: 'Opens the add-account dialog with a device code or an API key' },
      { id: 'setup.assistants.note', name: 'Why or what next', anchor: { testid: 'assistant-note-*' }, kinds: ['status'], states: ['not-installed', 'not-signed-in', 'signing-in'] },
      { id: 'setup.assistants.skip', name: 'Skip for now', anchor: { testid: 'setup-skip' }, kinds: ['action'], does: 'Goes on without a first session; offered only when switched on' },
      { id: 'setup.assistants.problem', name: 'Why it did not save', anchor: { testid: 'setup-assistants-problem' }, kinds: ['notice'] },
    ],
  },
  {
    id: 'setup.sessions',
    name: 'Your sessions',
    files: [R + 'parts/SessionCardPart.tsx'],
    knowledge: [],
    guide: [],
    elements: [
      { id: 'setup.sessions.card', name: 'A session card', anchor: { testid: 'setup-card-part' }, kinds: ['status'], states: ['needs-you', 'working', 'idle', 'ended', 'disconnected'] },
    ],
  },
  {
    id: 'setup.keeps',
    name: 'What the app keeps',
    files: [R + 'setup/KeepsPage.tsx'],
    knowledge: [],
    guide: [],
    elements: [
      { id: 'setup.keeps.folder', name: 'App data folder', anchor: { testid: 'setup-folder-input' }, kinds: ['input'] },
      { id: 'setup.keeps.change', name: 'Change or Done', anchor: { testid: 'setup-folder-change' }, kinds: ['action'], does: 'Opens the data folder to change, then takes what was chosen; another folder restarts the app once' },
      { id: 'setup.keeps.browse', name: 'Browse', anchor: { testid: 'setup-folder-browse' }, kinds: ['action'], does: 'Picks a folder into the field' },
      { id: 'setup.keeps.problem', name: 'Why not this folder', anchor: { testid: 'setup-folder-error' }, kinds: ['notice'] },
    ],
  },
  {
    id: 'setup.help',
    name: 'Where to ask',
    files: [R + 'setup/HelpPage.tsx'],
    knowledge: [],
    guide: [],
    elements: [
      { id: 'setup.help.ask-card', name: 'Ask Conductor', anchor: { testid: 'setup-help-ask-card' }, kinds: ['action'], does: 'Puts the cursor in the question field' },
    ],
  },
  {
    id: 'setup.mac',
    name: 'Permissions on this Mac',
    files: [R + 'setup/MacPage.tsx'],
    knowledge: [],
    guide: [],
    elements: [
      { id: 'setup.mac.act', name: 'Screen recording', anchor: { testid: 'setup-perm-act' }, kinds: ['action'], does: 'Asks macOS, opens its pane of System Settings, then quits and reopens the app' },
    ],
  },
  {
    id: 'setup.name',
    name: 'Name this computer',
    files: [R + 'setup/NamePage.tsx'],
    knowledge: [],
    guide: [],
    elements: [
      { id: 'setup.name.field', name: 'This computer\'s name', anchor: { testid: 'setup-computer-name' }, kinds: ['input'] },
      { id: 'setup.name.why', name: 'Type a name', anchor: { testid: 'setup-name-why' }, kinds: ['notice'] },
    ],
  },
  {
    id: 'setup.first',
    name: 'Your first session',
    files: [R + 'setup/FirstSessionPage.tsx'],
    knowledge: [],
    guide: [],
    elements: [
      { id: 'setup.first.folder', name: 'Project folder', anchor: { testid: 'setup-project-folder' }, kinds: ['input'] },
      { id: 'setup.first.browse', name: 'Browse', anchor: { testid: 'setup-project-browse' }, kinds: ['action'], does: 'Picks the project folder' },
      { id: 'setup.first.assistant', name: 'Assistant', anchor: { testid: 'setup-pick-*' }, kinds: ['choice'], states: ['chosen', 'not-chosen'] },
      { id: 'setup.first.why', name: 'What Start waits for', anchor: { testid: 'setup-first-why' }, kinds: ['status', 'notice'], states: ['held'] },
      { id: 'setup.first.problem', name: 'Why it did not save', anchor: { testid: 'setup-first-problem' }, kinds: ['notice'] },
    ],
  },
] as const satisfies readonly MapFeature[]
