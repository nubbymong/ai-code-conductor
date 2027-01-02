// The editor's help hints (2.1.3-beta.39): each one the old session dialog
// drew under a field after a "?" press, now the hover on its own field or row,
// never a line of the editor. The words are the old dialog's, shortened to
// what the hover holds; a field with no hint here had none.
export const HINTS = Object.freeze({
  name: 'Names and colours this config so you can tell its sessions apart in the sidebar and tab strip.',
  folderLocal: 'The folder every session starts in. An agent can read and edit files here, with your approval.',
  folderTerminal: 'The folder the terminal starts in. Leave it blank and the session starts in your home folder.',
  folderMachine: 'Where sessions land after connecting. Defaults to the home directory (~). This computer\u2019s folders are not visible there.',
  model: 'Which model sessions start on. Change it any time with /model. Latest always points at the newest model of a family.',
  effort: 'How hard the model thinks before answering. Change it any time with /effort. Higher is slower and uses more of your quota.',
  arguments: 'Added to the command after the app\u2019s own options. Start with an option. Shell characters are blocked.',
  argumentsTerminal: 'Appended to the command above. Saved as plain text in your config file: put tokens and keys in Secret instead.',
  afterConnecting: 'Optional prep run once the connection is up. To enter a container, set it on the machine, not here.',
  command: 'Runs once when the terminal opens. Leave empty for a plain shell.',
  group: 'A bundle that collapses into one sidebar row and can launch all its configs with one click.',
  containerDirectory: 'Working directory inside the container. Leave blank for the container\u2019s default.',
  elevatedWindows: 'Runs the terminal through gsudo, as administrator',
  elevatedUnix: 'Runs the terminal through sudo',
  secretArg: 'Kept in your OS keychain, never written to the config file. Type {secret} in Command or Arguments to use it.',
  secretArgWindows: ' A value longer than about 8,000 characters will not reach a tool launched through a .cmd wrapper, a limit of the Windows command line itself.',
  secretToken: 'Type {secret} in Command or Arguments where the value goes.',
  persistent: 'Keeps the session running when you disconnect',
  newConversation: 'Each start begins a new conversation; a switch of account keeps it',
  multiSpawn: 'Launch several copies of this config at once',
  logs: 'Turning it off stops indexing at once; turning it on applies to sessions started after it',
  autoMemory: 'Lets the assistant keep its own memory notes',
  quickStart: 'Pins this config to the Quick Start list',
})
