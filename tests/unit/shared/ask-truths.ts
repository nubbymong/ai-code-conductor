// Forty questions a new person asks, each with a sentence the material picked for
// it must hold (src/shared/ask-material.ts; ask-material.test.ts). A truth that
// waits for words the app does not say yet names the topic it waits for in
// `waits`, and is not held until it has them: the count of those only goes down
// (ask-material.test.ts holds it exactly).

export interface AskTruth {
  q: string
  /** A sentence (or part of one) that must be in the material, as the guide writes it. */
  says: string
  /** Words that must not be in the material: names the app no longer uses. */
  not?: readonly string[]
  /** The topic whose words this truth waits for, while the app has no sentence for it. */
  waits?: string
}

export const ASK_TRUTHS: readonly AskTruth[] = [
  { q: 'How do I start another session?', says: 'Every session starts from a saved config' },
  { q: 'How do I use this app?', says: 'multiple sessions in one window, with saved configs' },
  { q: 'What does Needs you mean?', says: 'A bell means needs you: the session asked something and waits for your answer.' },
  // Answered by the walk Your other computers, which stands ahead of the Machines page's own paragraph.
  { q: 'How do I use another computer?', says: 'Add a machine: Give its address, your user name there and a name to know it by.' },
  { q: 'What does the green arrow mean?', says: 'A green arrow means working' },
  { q: 'What is the empty ring on a session?', says: 'An empty ring means idle' },
  { q: 'How do I go to the session that needs me?', says: 'Pressing a card goes to that session, with its question on the screen.' },
  { q: 'Can I use Claude Code and Codex at the same time?', says: 'Claude Code and Codex sessions sit in one list.' },
  { q: 'How do I turn Codex on?', says: 'Turn Codex on in Settings, Accounts' },
  { q: 'How do I add another account?', says: 'Add accounts on the Accounts page' },
  { q: 'What is a config?', says: 'A config is a saved way to start a session' },
  { q: 'Which model will my new session use?', says: 'Model sets which Claude model sessions of this config start on.' },
  { q: 'Can I change the model of a running session?', says: 'The model is a button on the strip.' },
  { q: 'What is effort?', says: 'Effort sets how much thinking the model does.' },
  { q: 'How full is my context?', says: 'how much of the model\'s context window the conversation has filled' },
  { q: 'Where do I see how much of my limits I have used?', says: 'How much of the account\'s five hour and weekly limits is used.' },
  { q: 'When does my limit reset?', says: 'Beside each limit is the time it resets.' },
  { q: 'How do I read an old conversation?', says: 'Transcripts keeps your sessions\' conversations', not: ['Logs page'] },
  { q: 'How do I search my past conversations?', says: 'Search looks through what was said, not only the titles.', not: ['Logs page'] },
  { q: 'How do I get my sessions back after closing the app?', says: 'the Resume sessions window lists every saved session as a chip' },
  { q: 'What happens to my sessions after a crash?', says: 'each Claude Code tab reopens on the newest conversation it was on' },
  { q: 'How do I connect GitHub?', says: 'Connect a GitHub account once' },
  { q: 'Where is the pull request for my branch?', says: 'Active PR shows the pull request for your branch.' },
  { q: 'How do I open a web page inside a session?', says: 'Press it for a web page of the session' },
  { q: 'How can I draw on a picture of a web page?', says: 'takes a picture of it and opens it in Excalidraw' },
  { q: 'What is a command button?', says: 'A command button holds words you send often.' },
  { q: 'Can one assistant review the work of the other?', says: 'findings come back into the same session' },
  { q: 'What is the Agent Canvas?', says: 'Claude can put a page on the session\'s canvas for you to look at.' },
  { q: 'How do I send my notes back from the canvas?', says: 'With Approve or Reject chosen, one press sends all your notes to the session as one review.' },
  { q: 'What does the app send over the network?', says: 'Network traffic happens only for the services you connect' },
  { q: 'What happens when I quit?', says: 'Quitting the app.' },
  { q: 'How do I restart a session?', says: 'A session card\'s right-click menu has Restart too' },
  { q: 'How do I rename a tab?', says: 'Rename the session with /rename in Claude Code' },
  { q: 'Can I start several sessions from one config?', says: 'Turn on Multi spawn' },
  { q: 'What is Insights?', says: 'Insights builds a qualitative digest' },
  { q: 'What does the Session Watchdog do?', says: 'keeps a stuck session moving' },
  { q: 'How do I paste a picture into a session on a remote machine?', says: 'Ctrl+V with only a picture on the clipboard' },
  { q: 'What is Sentinel?', says: 'Sentinel is an optional watcher' },
  { q: 'Can I run a plain terminal?', says: 'Claude Code, Codex or a plain terminal.' },
  { q: 'Where do I see my GitHub Copilot credits?', says: 'open your account and turn on AI credits usage' },
  { q: 'Which settings file wins?', says: 'the one nearest your project wins' },
  { q: 'What happens on the first start of the app?', says: 'short walk with one thing on each page' },
  { q: 'What happens to my sessions when the app updates?', says: 'keep running: each waits 30 minutes for the new version' },
  { q: 'What was this app called before?', says: 'Claude Command Center before that' },
  // Two facts a person asks about (GUIDE45): the time a review is given, and whose allowance an answer counts on.
  { q: 'How long can a code review take?', says: 'A review is stopped after 5 minutes' },
  { q: 'Does asking Ask Conductor use my allowance?', says: 'counts on its reviewer account\'s allowance' },
]
