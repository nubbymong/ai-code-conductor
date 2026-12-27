// The layers of the feature map (2.1.3-beta.42, lane FMAP): an id, the name a
// reader sees and a few words saying where on screen it is. The app's own code
// may import two files of the map and no other: this one (the tip card names a
// tip's layer) and writers.ts (the logger names the feature that wrote a line).
export const LAYERS = [
  { id: 'tab-strip', name: 'Tab strip', where: 'the strip of tabs above the terminal, with the page tab at its right end' },
  { id: 'settings', name: 'Settings', where: 'the Settings page, a group of switches under each tab' },
  { id: 'waiting', name: 'Waiting', where: 'a line with a light under or over whatever is working: a list or a page, a row, the window while it closes or updates' },
  { id: 'machines', name: 'Machines', where: 'the Machines page: a card for each machine, and the bar that opens on it' },
  { id: 'accounts', name: 'Accounts', where: 'the Accounts page: a card for each account, and the bar that opens on it' },
  { id: 'status-strip', name: 'Status strip', where: "the strip under a session's terminal: its account, mode, model and meters" },
  { id: 'terminal', name: 'Terminal', where: "a session's terminal, where its program's text is" },
  { id: 'services', name: 'Services', where: 'the overlay under the Services pill in the title bar' },
  { id: 'app', name: 'App', where: 'behind the screens; the app log, in Settings, General, App log' },
  { id: 'browser', name: 'Browser', where: "the built-in browser, in the place of a session's terminal" },
  { id: 'sidebar', name: 'Left panel', where: 'the panel at the left of the window: Saved and Running' },
  { id: 'guide', name: 'Feature Guide', where: 'the page the ? at the top of the left panel opens' },
  { id: 'canvas', name: 'Agent Canvas', where: "the canvas in the place of a session's terminal, and the notes beside it" },
  { id: 'command-row', name: 'Command row', where: "the row of command buttons and tools under a session's terminal" },
  { id: 'config-window', name: 'Config window', where: 'the window New and Edit open for a saved config' },
  { id: 'transcripts', name: 'Transcripts', where: 'the Transcripts page' },
  { id: 'setup', name: 'Setup', where: 'the pages a new install walks through once, over the whole window' },
  { id: 'agent-tools', name: 'Agent tools', where: 'the Agent tools page, and what stands beside it for agents: Sentinel and the orchestration preview' },
  { id: 'look-back', name: 'Look back', where: 'the Tokenomics, Insights and Memory pages' },
  { id: 'github-panel', name: 'GitHub panel', where: "the panel at the right of a session, the button that opens it, GitHub's part of Settings, and AI credits" },
] as const

export type LayerId = (typeof LAYERS)[number]['id']
