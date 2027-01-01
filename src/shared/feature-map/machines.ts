// Layer: the Machines page (2.1.3-beta.42, lane MACP41 stage 8; the map starts here with the one part that stage adds). A remote
// machine's Setup section: what its last Check found missing, one row for each setting with its place on that machine, and the one
// count on its card that opens the bar there. The rest of the page is not mapped yet: its sites are counted in their own files.
// Its three presses (the count, Check again, Copy command) are drawn by the page's shared button parts, which the judge's scan does not
// read as sites of their own, so they are not elements here: machines-setup.test.tsx and machines-setup-copy.test.tsx hold them.
// Stage 9: a tab's notice Nobody signed in there leads here with its row lit once (lib/pictureToast.ts). Its button is the tab
// notice's one action, which every notice shares and which is not mapped yet: picture-toast-machines.test.tsx holds it.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const MACHINES_FEATURES = [
  {
    id: 'machines.setup',
    name: 'Machine setup',
    files: [R + 'components/machines/SetupParts.tsx', R + 'lib/pictureToast.ts', 'src/shared/machine-setup-rows.ts', 'src/shared/machine-reason-words.ts', R + 'components/RemoteSignInDialog.tsx'],
    knowledge: [
      { section: 'machines', starts: 'What a machine needs', covers: 'Setup has one row for each missing setting' },
      { section: 'machines', starts: 'What a machine needs', covers: 'has one button, Open Machines, which shows the Machines page' },
    ],
    guide: [],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Setup lists what a machine lacks; on Mac or Windows, status line and hooks count as working once Claude Code is found.' },
      { assistant: 'codex', kind: 'same', what: 'Setup lists what a machine lacks for Codex tabs too, such as staying awake and, on a Mac, image paste and Snap.' },
      { assistant: 'codex', kind: 'gap', what: 'On a Mac or Windows machine with Codex but no Claude Code, setup does not count Status line and hooks as working.', issue: 1004 },
    ],
    elements: [
      {
        id: 'machines.setup.name', name: 'Setup label', anchor: { testid: 'machines-bar-setup-name' }, kinds: ['hover'],
        when: { place: ['machine'] }, hover: 'The ability the setting is for, where the label is short (Image paste and Snap)',
      },
      {
        id: 'machines.setup.path', name: 'Setup place', anchor: { testid: 'machines-bar-setup-path' }, kinds: ['hover'],
        when: { place: ['machine'] }, hover: 'What limits that place, or the switch full name where the path stops before it',
      },
      {
        id: 'machines.setup.works-item', name: 'Works name', anchor: { testid: 'machines-bar-setup-works-item' }, kinds: ['hover'],
        when: { place: ['machine'] }, hover: 'The ability the name stands for (Keep the session after a disconnect), or which value was read (plugged in)',
      },
    ],
  },
  {
    // 2.1.3-beta.44: a machine left out of Transcripts and Tokenomics: the switch in its bar, and the same tick in the menu at the
    // bar's head. Its question's two buttons are the page's shared ones (BarParts Question), which are not mapped yet.
    id: 'machines.transcripts',
    name: 'Transcripts of a machine',
    files: [R + 'components/machines/Bars.tsx', R + 'components/machines/machineMenus.ts', R + 'components/MachinesPage.tsx', 'src/main/logging/machine-conversations.ts'],
    knowledge: [
      { section: 'machines', starts: 'Transcripts and Tokenomics of a machine', covers: 'turn off Transcripts and usage in its bar, or untick Read transcripts and usage in the menu at the head of the bar' },
    ],
    guide: ['machines'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "As each turn ends, the app's Claude Code tabs on a machine are copied here; with Index Claude Code off, only their usage figures." },
      { assistant: 'codex', kind: 'differs', what: "Copied the same way once Codex's hooks are trusted on that machine; until then only when the tab starts or reconnects. With Index Codex off, only the usage figures.", says: null },
    ],
    elements: [
      {
        id: 'machines.transcripts.read', name: 'Transcripts and usage', anchor: { testid: 'machines-bar-transcripts' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], when: { place: ['machine'] }, does: 'Reads this machine\'s conversations, or leaves it out (it asks first)',
      },
      {
        id: 'machines.transcripts.menu', name: 'Machine menu', anchor: { menu: 31, testid: 'machines-bar-menu-menu' }, kinds: [],
        items: [
          {
            id: 'machines.transcripts.menu.read', name: 'Read transcripts and usage', anchor: { menu: 31, item: 'transcripts' }, kinds: ['choice'],
            states: ['ticked', 'unticked'], does: 'The same as the switch in the bar',
          },
          { id: 'machines.transcripts.menu.remove', name: 'Remove…', anchor: { menu: 31, item: 'remove', testid: 'machines-bar-menu-remove' }, kinds: ['action'], does: 'Removes the machine, after asking' },
        ],
      },
      {
        id: 'machines.transcripts.saved', name: 'Machines left out', anchor: { setting: 'transcriptsMachinesOff' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], does: 'The machines left out, saved with the settings',
      },
    ],
  },
  {
    id: 'machines.page',
    name: 'Machines page',
    files: [R + 'components/MachinesPage.tsx', R + 'components/RemoteMachinesSection.tsx', R + 'components/machines/AddMachinePanel.tsx', R + 'components/machines/Bars.tsx', R + 'components/machines/BarParts.tsx', R + 'components/machines/Cards.tsx', R + 'components/MachineOutPart.tsx'],
    knowledge: [],
    guide: ['machines', 'remote-sessions'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: "A machine's bar shows the Claude Code version a Check found, its accounts there and its sessions." },
      { assistant: 'codex', kind: 'same', what: "A machine's bar shows the Codex version a Check found, its accounts there and its sessions." },
    ],
    elements: [
      { id: 'machines.page.page', name: 'Machines', anchor: { page: 'machines' }, kinds: ['status'], states: ['shown'] },
      { id: 'machines.page.list', name: 'Machine list', anchor: { testid: 'machines-list' }, kinds: ['status'], states: ['shown'] },
      { id: 'machines.page.bar', name: 'Machine bar', anchor: { testid: 'machines-bar' }, kinds: ['status'], states: ['shown'] },
      { id: 'machines.page.bar-menu', name: 'Machine menu', anchor: { testid: 'machines-bar-menu' }, kinds: ['action'], does: 'Opens the menu of the machine' },
      { id: 'machines.page.add', name: 'Add a machine', anchor: { testid: 'remote-add' }, kinds: ['choice'], states: ['chosen', 'not-chosen'] },
      { id: 'machines.page.name', name: 'Name', anchor: { testid: 'machines-add-name' }, kinds: ['input'] },
      { id: 'machines.page.host', name: 'Host', anchor: { testid: 'machines-add-host' }, kinds: ['input'] },
      { id: 'machines.page.user', name: 'User', anchor: { testid: 'machines-add-user' }, kinds: ['input'] },
      { id: 'machines.page.add-submit', name: 'Add', anchor: { testid: 'machines-add-submit' }, kinds: ['action'], does: 'Connects to the machine and checks it' },
      { id: 'machines.page.consent', name: 'What is installed', anchor: { testid: 'remote-consent' }, kinds: ['notice'] },
      { id: 'machines.page.install', name: 'Install', anchor: { testid: 'remote-consent-install' }, kinds: ['action'], does: 'Installs the session helper on the machine' },
      { id: 'machines.page.accounts', name: 'Machine accounts', anchor: { testid: 'machines-bar-accounts*' }, kinds: ['action'], does: 'Shows or hides the accounts on the machine' },
      { id: 'machines.page.remove-question', name: 'Remove machine', anchor: { testid: 'machines-remove-question*' }, kinds: ['action', 'notice'], does: 'Asks before the machine is removed' },
      { id: 'machines.page.check', name: 'Last check', anchor: { testid: 'machines-bar-check' }, kinds: ['status'], states: ['shown'] },
      { id: 'machines.page.software', name: 'Software', anchor: { testid: 'machines-bar-software' }, kinds: ['status'], states: ['shown'] },
      { id: 'machines.page.machine', name: '[data]', anchor: { testid: 'remote-machine' }, kinds: ['action'], does: "Opens the machine's bar" },
      { id: 'machines.page.machine-name', name: 'Machine name', anchor: { testid: 'remote-machine-name' }, kinds: ['hover'], hover: 'The address of the machine' },
      { id: 'machines.page.machine-state', name: 'State', anchor: { testid: 'remote-machine-state' }, kinds: ['status', 'hover'], states: ['shown'], hover: 'How the last check went' },
    ],
  },
  {
    // 2.2.1: what marks a session that runs on another machine, and the cards of those left running there.
    id: 'machines.sessions',
    name: 'Sessions on another machine',
    files: [R + 'components/sidebar/Badges.tsx', R + 'components/sidebar/SessionRow.tsx', R + 'components/SessionHeader.tsx', R + 'components/SessionStatusStrip.tsx', R + 'components/sidebar/LeftRunningSection.tsx'],
    knowledge: [{ section: 'remote-sessions', starts: 'A remote session runs Claude on another machine over SSH', covers: 'while the terminal, the status line and every button stay here' }],
    guide: ['remote-sessions'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Runs through the session helper there, returns after a dropped link, can be kept with Persistent, and its header says which kind.' },
      { assistant: 'codex', kind: 'differs', what: 'Runs through the session helper, but is only tried in part; on a Windows machine it uses the non-admin sandbox whatever is set up there.', says: { words: 'runs on the non-admin sandbox whatever is set up there', file: 'src/shared/app-knowledge.ts' } },
      { assistant: 'codex', kind: 'gap', what: "A Codex session on another machine can show a warning that -c is deprecated. On this computer, writing the same value in the account's config.toml avoids it; there it does not.", issue: 889 },
    ],
    elements: [
      { id: 'machines.sessions.ssh', name: 'SSH', anchor: { testid: 'ssh-badge' }, kinds: ['hover'], when: { place: ['machine'] }, hover: 'That it is a session over SSH' },
      { id: 'machines.sessions.persistent', name: 'Persistent', anchor: { testid: 'ssh-persistent-badge' }, kinds: ['hover'], when: { place: ['machine'] }, hover: 'What keeps the session there' },
      { id: 'machines.sessions.reattach', name: 'Left running', anchor: { testid: 'ssh-reattach-badge' }, kinds: ['hover'], when: { place: ['machine'] }, hover: 'How many sessions are left running on the host' },
      { id: 'machines.sessions.container', name: 'Container', anchor: { testid: 'ssh-container-badge' }, kinds: ['hover'], when: { place: ['container'] }, hover: 'The container it runs in' },
      { id: 'machines.sessions.connection', name: '[data]', anchor: { testid: 'ssh-connection-pill' }, kinds: ['status'], states: ['shown'], when: { place: ['machine', 'container'] } },
      { id: 'machines.sessions.usage-note', name: 'Model limits: not available', anchor: { testid: 'remote-usage-not-shown' }, kinds: ['hover'], when: { place: ['machine'] }, hover: 'Why the limits by model are not shown' },
      { id: 'machines.sessions.left-group', name: 'Left running', anchor: { testid: 'left-running-header' }, kinds: ['action', 'hover'], when: { place: ['machine'] }, does: 'Shows or hides the sessions left running', hover: 'What a press does' },
      { id: 'machines.sessions.left-card', name: '[data]', anchor: { testid: 'left-running-card' }, kinds: ['action', 'hover', 'context'], when: { place: ['machine'] }, does: 'Goes back to the session; a right-click opens its menu', hover: '[data]' },
      { id: 'machines.sessions.left-machine', name: '[data]', anchor: { testid: 'left-running-machine' }, kinds: ['hover'], when: { place: ['machine'] }, hover: '[data]' },
    ],
  },
] as const satisfies readonly MapFeature[]
