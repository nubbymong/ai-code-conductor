/**
 * Tips Library -- seed set of intelligent tips.
 *
 * Each tip has a primary variant (for users who haven't done the thing)
 * and optionally a postUse variant (for users who have).
 *
 * Priority: higher = shown sooner (0-100).
 * Platform-specific body copy: use `bodyMac` / `bodyWin` to override `body`,
 * which is then the Linux text (resolveBody).
 * Focus hints describe WHERE in the UI to look.
 *
 * Categories:
 *   - discovery -- non-obvious features users should know about
 *   - power-user -- shortcuts and advanced uses
 *   - transparency -- what the app does behind the scenes (privacy-relevant)
 */

export type TipCategory =
  | 'sessions'
  | 'commands'
  | 'agents'
  | 'vision'
  | 'memory'
  | 'tokenomics'
  | 'security'
  | 'productivity'
  | 'ui-navigation'
  | 'advanced'
  | 'transparency'
  | 'github'

export type TipComplexity = 'simple' | 'intermediate' | 'advanced'

/** An assistant a tip can be about on its own. */
export type TipProvider = 'claude' | 'codex'

/** How the tip card names each assistant beside its mark (the app's own
 *  provider names, as Settings, Accounts shows them). */
export const TIP_PROVIDER_NAMES: Readonly<Record<TipProvider, string>> = { claude: 'Claude Code', codex: 'Codex' }

/** An operating system, as Electron names it. */
export type TipPlatform = 'win32' | 'darwin' | 'linux'

export interface TipContent {
  /** Short text shown in the header pill (keep under 60 chars) */
  shortText: string
  /** Full modal title */
  title: string
  /** Full modal body -- plain text with **bold** and `code` segments */
  body: string
  /** Optional platform-specific body overrides */
  bodyMac?: string
  bodyWin?: string
  /** Optional call-to-action button label */
  actionLabel?: string
  /** Where the action navigates (matches a ViewType or custom handler key) */
  actionTarget?: string
  /** Optional highlight region hint -- shown in a callout at bottom of modal */
  focusHint?: string
  focusHintMac?: string
  focusHintWin?: string
}

export interface Tip {
  id: string
  /** The feature map node the tip explains (a feature or an element id: src/shared/feature-map). Its layer is the id's first word. */
  map?: string
  category: TipCategory
  complexity: TipComplexity
  /** Higher = more important, shown sooner */
  priority: number
  /** Feature IDs that must be used before this tip is relevant */
  requires?: string[]
  /** Feature IDs that if used, make the primary variant irrelevant */
  excludes?: string[]
  /** The one assistant the tip is about, when only that assistant has what
   *  it describes (as the code has it): the card shows that assistant's mark.
   *  A mark, not a filter (the owner's 2026-10-04 answer): the tip is offered
   *  whichever assistants are on. None: a tip about both, or about the app. */
  provider?: TipProvider
  /** The operating systems the tip is about; offered only there (none: everywhere) */
  platforms?: TipPlatform[]
  variants: {
    primary: TipContent
    postUse?: TipContent
  }
}

// The platform is Electron's name for the system the app runs on
// (window.electronPlatform). The Windows text is shown only on Windows and the
// Mac text only on a Mac; Linux, and a platform that is not known, read the
// plain `body` and `focusHint`. Before that split every system that was
// not a Mac read the Windows text, so Linux was told about DPAPI and
// %LOCALAPPDATA%.

/** Resolve content body for the platform the app runs on */
export function resolveBody(content: TipContent, platform: string | undefined): string {
  if (platform === 'darwin' && content.bodyMac) return content.bodyMac
  if (platform === 'win32' && content.bodyWin) return content.bodyWin
  return content.body
}

/** Resolve focus hint for the platform the app runs on */
export function resolveFocusHint(content: TipContent, platform: string | undefined): string | undefined {
  if (platform === 'darwin' && content.focusHintMac) return content.focusHintMac
  if (platform === 'win32' && content.focusHintWin) return content.focusHintWin
  return content.focusHint
}

export const TIPS_LIBRARY: Tip[] = [
  {
    id: 'tip.watchdog-per-session',
    category: 'sessions',
    complexity: 'simple',
    priority: 70,
    variants: {
      primary: {
        shortText: 'Silence the watchdog on one session',
        title: 'Per-session watchdog',
        body: 'The Session Watchdog types a retry for you when a session hits a usage limit, an API overload, or a safeguard message. On a session you are driving by hand, you may not want that.\n\n**Right-click the session** and use the **Watchdog auto-retry** block to switch any of the three checks off. It applies to that session immediately and to nothing else -- a check you switch off stops watching and never types, and a retry it was already waiting on is dropped.\n\nIt lasts for that run only: relaunching the session restores whatever Settings says. The **Watchdog pill** in the session header, just right of the account, always shows what is live for that session.',
        actionLabel: 'Got it',
        focusHint: 'Right-click a running session -- Watchdog auto-retry',
      },
    },
  },

  // ── Discovery: low-barrier, high-value features ────────────────────────

  {
    id: 'tip.notes',
    category: 'security',
    complexity: 'simple',
    priority: 85,
    excludes: ['security.encrypted-notes'],
    variants: {
      primary: {
        shortText: 'Stash secrets alongside your session',
        title: 'Encrypted Notes',
        body: 'Every session can hold **encrypted notes** -- API keys, SQL snippets, DB connection strings, URLs, anything you want one-click access to without committing it to the repo.\n\nClick the small **lock** on the command bar, then **Add note**, to add a note. You can create multiple notes per config with different colors to tell them apart at a glance.\n\nContent is encrypted at rest using your OS credential store -- DPAPI on Windows, Keychain on macOS, and on Linux your desktop\'s keyring (libsecret or KWallet) when it finds one. Decryption happens in the main process, and a note\'s text reaches the app window only while you have that note open.',
        actionLabel: 'Got it',
        focusHint: 'Command bar -- the small lock',
      },
      postUse: {
        shortText: 'Edit or delete a note on its row',
        title: 'Organize Your Notes',
        body: 'Nice -- you already use notes. A few things you might not know:\n\n• Click the **lock** on the command bar to open the list: each note has **Edit** and **Delete** on its row (change its colour inside the edit dialog)\n• A note shows in **All configs** or **This config only**, picked in its dialog; the list says which over each group, and folds your other configs\' notes under one line\n• The list shows only each note\'s name, colour and when it was added: its text is decrypted only while you have that note open',
      },
    },
  },

  {
    id: 'tip.memory-visualiser',
    category: 'memory',
    complexity: 'simple',
    priority: 80,
    excludes: ['memory.memory-page'],
    variants: {
      primary: {
        shortText: 'See what Claude Code remembers, on every machine',
        title: 'Memory',
        body: 'Claude Code keeps **rules** (CLAUDE.md files) and **auto-memory** (notes it writes to remember things across sessions) for each project.\n\nClick the **Memory icon** in the sidebar for one tree of it: a card for **This computer** and one for each machine you added, read through its session helper. Each card has the **global rules**, shared by all your accounts, and a row for each project: its rules files, its notes, its memory index, the sessions running there now and the accounts they are on.\n\nOpen a project for its files: which notes the index names, and **Open**, **Reveal** or **Copy path** for each. **Search** finds any file by name.',
        actionLabel: 'Open Memory',
        actionTarget: 'memory',
        focusHint: 'Sidebar -- Memory icon (between Agent tools and Transcripts)',
      },
    },
  },

  {
    id: 'tip.memory-index-meter',
    category: 'memory',
    complexity: 'intermediate',
    priority: 60,
    requires: ['memory.memory-page'],
    variants: {
      primary: {
        shortText: 'The pie beside MEMORY.md is how full its loaded part is',
        title: 'The memory index meter',
        body: 'Claude Code loads only the first **200 lines** or **25 KB** of a project\'s **MEMORY.md** into each session. Anything past that is not read.\n\nOn the Memory page the small pie beside each project shows how much of that part is used: green, then yellow from 50%, then red from 90%, where it also says **Near limit**, or **Over limit** once it is past.\n\nNotes marked **Not in index** are files MEMORY.md does not name, so Claude Code finds them only by looking. Ask your session to tidy the index when the pie turns red.',
        actionLabel: 'Open Memory',
        actionTarget: 'memory',
        focusHint: 'Memory page -- the pie in the MEMORY.md column',
      },
    },
  },

  // ── Commands ────────────────────────────────────────────────────────────

  {
    id: 'tip.command-args-ctrl-click',
    category: 'commands',
    complexity: 'intermediate',
    priority: 75,
    requires: ['commands.create-command'],
    excludes: ['commands.ctrl-click-args'],
    variants: {
      primary: {
        shortText: 'Ctrl+click a command button to customize args',
        title: 'Customize Command Arguments',
        body: 'You\'ve got commands set up -- here\'s a power move: **Ctrl+click** any command button to pop open an arguments editor. Override the defaults for one run without changing the command itself.\n\nThe last custom args are remembered, so next time you Ctrl+click the same button they pre-fill.\n\nPerfect for a `run tests` command where sometimes you want `--watch`, sometimes `--filter foo`, sometimes nothing.',
        bodyMac: 'You\'ve got commands set up -- here\'s a power move: **Ctrl+click** any command button to pop open an arguments editor (on Mac this is still Ctrl, not Cmd -- the app uses the same binding on both platforms). Override the defaults for one run without changing the command itself.\n\nThe last custom args are remembered, so next time you Ctrl+click the same button they pre-fill.\n\nPerfect for a `run tests` command where sometimes you want `--watch`, sometimes `--filter foo`, sometimes nothing.',
      },
    },
  },

  {
    id: 'tip.command-broadcast-shift-click',
    category: 'commands',
    complexity: 'intermediate',
    priority: 70,
    requires: ['commands.create-command'],
    excludes: ['commands.broadcast'],
    variants: {
      primary: {
        shortText: 'Shift+click an All configs prompt for many sessions',
        title: 'Send One Prompt to Many Sessions',
        body: '**Shift+click** a prompt button that shows in **All configs** and the app asks where to send that one press: **Send** sends it to every open Claude Code and Codex session, SSH and background tabs included; **Choose sessions** lists them with every one ticked, so you untick the ones to skip and press **Send**. The switch above picks the side, **All**, **Local** (this computer) or **Remote** (another machine). Enter presses Send, and **Cancel** or Escape sends nothing.\n\nWant a button that asks this on a plain click? Edit it and turn on **Broadcast**, under **More**, and pick its side beside it; it then carries a small pill that says **all**, **local** or **remote**.\n\nOnly a prompt with no arguments can do this. Terminal-only tabs and Ask Conductor are never listed, and each session takes the prompt by its own rule, so the tab you pressed in tells you how many it reached.',
        focusHint: 'Command bar -- your prompt buttons for All configs',
      },
    },
  },

  {
    id: 'tip.command-send-to-all',
    category: 'commands',
    complexity: 'intermediate',
    priority: 68,
    requires: ['commands.create-command'],
    variants: {
      primary: {
        shortText: 'Right-click a prompt button to send it to all sessions',
        title: 'Send One Press to All Sessions',
        body: 'Right-click a **prompt button** that is not set to send to every session and choose **Broadcast**: the app asks where to send that one press, on the **All**, **Local**, **Remote** switch and **Choose sessions**, as a Shift+click does, opening on All. It works for a prompt button that shows in All configs or in This config only, and the button itself does not change.\n\nOnly a prompt with no arguments can go, and only from a Claude Code or Codex session. Where it cannot send, the item is greyed out, with the reason under it. Each session takes the prompt by its own rule, so the tab you pressed in tells you how many it reached.',
        focusHint: 'Command bar -- right-click a prompt button',
      },
    },
  },

  {
    id: 'tip.command-selected-configs',
    category: 'commands',
    complexity: 'intermediate',
    priority: 58,
    requires: ['commands.create-command'],
    variants: {
      primary: {
        shortText: 'Show a button in some configs, not all',
        title: 'Selected Configs',
        body: 'A button can show in a few of your configs without showing in all of them. Edit it, open **More**, and pick **Selected configs** under **Shows in**, then tick the configs it belongs to.\n\n• It sits in each ticked config\'s part of the bar, and its secret reaches only those configs\' shells\n• It runs where an **All configs** button runs, and it cannot **Broadcast**\n• Delete a config and the button only leaves that config\n\nIt needs two saved configs or more.',
        focusHint: 'Button dialog -- More, then Shows in',
      },
    },
  },

  {
    id: 'tip.command-sections',
    category: 'commands',
    complexity: 'simple',
    priority: 60,
    requires: ['commands.create-command'],
    excludes: ['commands.command-sections'],
    variants: {
      primary: {
        shortText: 'Group command buttons into named sections',
        title: 'Command Sections',
        body: 'Once you have more than 4-5 command buttons they start to get cluttered. Organize them into **named sections** inside the one-row bar:\n\n• **Right-click** the command bar and choose **Add section…** (or use the **Add ▾** menu)\n• **Right-click a command** and use **Move to section** to assign it\n• **Right-click a section** to rename it, recolour it, **Collapse** it, **Move** it to All configs or This config only, or delete it\n\nSections live per band -- your commands for **All configs** and those for **This config only** each keep their own.\n\nExamples: "Testing", "Deploy", "DB Ops", "Claude prompts".',
      },
      postUse: {
        shortText: 'Collapse sections to keep the one-row bar short',
        title: 'Section Power Tips',
        body: 'You\'re using sections -- here are some extras:\n\n• **Right-click a section** to rename it or change its **colour** -- great for visual grouping\n• **Collapse** (same menu) folds a whole section into one chip -- the fastest way to stop the one-row bar overflowing\n• **Right-click a command** > **Move to section** to quickly reassign it\n• Anything that will not fit the row folds into its band\'s **"N more" pill** -- collapsed or not, nothing is lost',
      },
    },
  },

  {
    id: 'tip.command-target',
    category: 'commands',
    complexity: 'intermediate',
    priority: 55,
    requires: ['commands.create-command'],
    variants: {
      primary: {
        shortText: 'Run a command here or on the machine',
        title: 'Where a Command Runs',
        body: 'You use partner terminals -- **a Command button runs in a partner**. Its dialog asks **Where it runs** only where there is a choice:\n• On a session on another machine: **the machine**, by its own name, or **This computer** -- a partner of its own here, opened and brought into view when you press the button\n• A button that shows in **All configs**: **Session\'s machine** or **This computer**, so it follows the tab it is pressed on\n• On a terminal-only tab: **This terminal**, or a partner\n\nWhere there is no choice -- a **Prompt**, which runs in the **Agent**, or a **This config only** button on an agent session on this computer, which runs in **This computer**\'s partner -- the row is not drawn; when arguments or a secret change what it types, the line under the field shows it, ending in where the button runs.\n\nA button that runs here from a remote tab ends in a small computer mark, and hovering a button there shows where it runs. A secret reaches a shell on this computer only.',
      },
    },
  },

  {
    // 2.1.3-beta.38: a Command button's secret, under More in its dialog.
    id: 'tip.command-secret',
    category: 'commands',
    complexity: 'intermediate',
    priority: 54,
    requires: ['commands.create-command'],
    variants: {
      primary: {
        shortText: 'A Command button can hold a secret',
        title: 'A Secret in a Command Button',
        body: 'A **Command** button can carry a secret, such as a token, that is never on the screen: in its dialog open **More**, turn on **Secret**, type the value, and write `{secret}` where it goes in the command or an argument. The value is stored encrypted by your system\'s keychain, not in the button; the button types a reference to it that the shell reads (PowerShell on Windows, bash or zsh elsewhere), and the line under the field shows that reference, never the value.\n\nA secret reaches a shell when the shell starts, so a new or changed value says **Next shell start**: **Restart** the partner to use it there. A secret works in a shell on this computer: on a session on another machine, set the button to **This computer**.',
        focusHint: 'The button dialog -- More, then Secret',
      },
    },
  },

  {
    id: 'tip.command-named-secrets',
    category: 'commands',
    complexity: 'intermediate',
    priority: 55,
    requires: ['commands.create-command'],
    variants: {
      primary: {
        shortText: 'A Command button can hold several secrets',
        title: 'Named Secrets in a Command Button',
        body: 'A **Command** button can hold more than one secret, each by name. Write `{secret:NAME}` where its value goes in the command or an argument, then in its dialog open **More** and turn on **Secret**: it starts on that secret, by its name, for you to give its value. **Add** lists one more, and a name is letters, digits and _.\n\n• A button holds up to 8 named secrets, each name once\n• **No token** means the command does not hold that secret\'s `{secret:NAME}` yet\n• Each value is stored by your system\'s keychain, never in the button or the line it types, and a new one says **Next shell start**',
        focusHint: 'The button dialog -- More, then Secret',
      },
    },
  },

  // ── Sessions & Configs ──────────────────────────────────────────────────

  {
    id: 'tip.pin-config',
    category: 'sessions',
    complexity: 'simple',
    priority: 70,
    requires: ['sessions.create-config'],
    excludes: ['sessions.pin-config'],
    variants: {
      primary: {
        shortText: 'Pin your most-used configs to Quick Start',
        title: 'Quick Start',
        body: 'Right-click any config — or any running session — and choose **Pin to Quick Start**. Pinned configs appear in the Quick Start strip at the top of the **Running** tab, and a click on one starts it, so your daily drivers are always one click away.\n\nA pinned config **stays** in the strip while its session runs, wearing a count pill -- a config is a template, not the session it started -- and a click on it then opens its session. **Start another**, in its menu, is the config\'s call: one with **Multi spawn** on starts its copy count, and any other one tells you it is already running rather than quietly starting a duplicate. Collapse the strip from its header if you want it out of the way.',
      },
    },
  },

  {
    id: 'tip.partner-terminal',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 65,
    requires: ['sessions.create-config'],
    
    variants: {
      primary: {
        shortText: 'Add a partner shell next to Claude or Codex',
        title: 'Partner Terminal',
        body: 'A **partner terminal** is a second shell that runs in the same session tab, alongside Claude or Codex. The Partner button in the command bar opens it and takes you back — every session has one, no setup needed.\n\nUse it to:\n• Run `npm run dev` while the assistant edits code\n• Keep a test watcher running\n• Run git commands without the assistant\'s interference\n• Tail a log file\n\nOn a local session it opens in the session\'s working directory on This computer. On an SSH session it is a plain shell on the host, in the config\'s folder there (your home folder if that folder is not there), and a second one on **This computer** sits beside it: Partner opens a menu of the two, and the header above a partner names where it runs and switches between them.',
      },
      postUse: {
        shortText: 'Run command buttons in a partner',
        title: 'Commands in the Partner',
        body: 'Now that you use partner terminals: a **Command** button types its line into a partner. On a session on another machine, choose in **Where it runs** whether it runs on the machine or on **This computer**; a press opens that partner first.\n\nGreat for `git status`, `npm test`, `docker ps` -- anything you want in the shell instead of sent to Claude or Codex as a prompt.',
      },
    },
  },

  {
    id: 'tip.effort-level',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 60,
    provider: 'claude',
    requires: ['sessions.create-config'],
    excludes: ['sessions.effort-level'],
    variants: {
      primary: {
        shortText: 'Dial Claude\'s thinking depth with /effort',
        title: 'Effort Level',
        body: '**Effort** controls how hard Claude thinks before responding. Set **Effort** on the saved config, and change it live with **Effort** on the session\'s status line, which types `/effort` for you.\n\nLevels, lightest to heaviest: **low**, **medium**, **high**, **xhigh**, **max**, **ultracode** (ultracode also turns on dynamic workflows). Higher effort means deeper thinking, slower replies, and more cost.\n\nThe Conductor shows the current level as a colour-coded pill on the session card, tinted green through red as effort rises, so you can read it at a glance without opening the session, and by name on Effort.',
      },
    },
  },

  {
    id: 'tip.ssh-config',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 55,
    provider: 'claude',
    excludes: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Run Claude on a remote machine over SSH',
        title: 'SSH Sessions',
        body: 'Add the machine once, on the **Machines** page: its address, user and port, with a key or a saved password. Then, in **New config**, pick it in the **Machine** row and type the **Folder** there. Claude Code or Codex runs on that machine, with full file access, and your terminal stays here.\n\nThe **session helper** on the machine starts the session, so nothing is typed into its shell. A tab that cannot start says why, with the one action that mends it.\n\nPasswords are kept in your system\'s credential store and never shown.',
      },
      postUse: {
        shortText: 'A remote session shows its account and usage too',
        title: 'What a Remote Session Reports Back',
        body: 'A remote session is not a second-class one. It reports its status back to the app, so it fills in the same places a local session does: the **account line** on the session card, the **account pill** in the header, and its own bars in the **multi-account strip** along the bottom -- 5-hour, weekly and the per-model ones. All of it is there the moment the session connects, not after a restart, and the header names the connection with a single **SSH** or **SSH-Persistent** pill carrying the host address.\n\nTo run it as another account, sign that account in on the machine (the **Accounts** page, the account\'s **Machines** row), then use **Switch Account** on the tab.\n\nAll of this comes through the **session helper** on the machine. If a remote status line is the only one missing, press **Check** for its machine on the **Machines** page, then **Restart** the tab.',
      },
    },
  },

  {
    id: 'tip.ssh-account-tools',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 54,
    provider: 'claude',
    requires: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'A remote session gets your local account\'s tools',
        title: 'Account Tools on a Remote Session',
        body: 'A session running on another machine over SSH can still reach the account tools that live **here** on yours. When the remote is signed in as one of the accounts you also use locally, the session header grows the same **claude.ai** and **Claude Code** pills a local session has -- each with a refresh -- and its **right-click menu** grows **Open artifacts** and the sign-in items.\n\nThey work because those checks and actions run on your own machine for that account identity, not on the remote. So the tools appear only when the remote account matches a local one; with no match the header just names the account, as before.\n\nTo move the session itself to another account, use **Switch Account** in the same right-click menu: it lists the accounts signed in on that machine.',
        focusHint: 'A remote session\'s header pills, and its right-click menu in the sidebar',
      },
    },
  },

  {
    id: 'tip.duplicate-config',
    category: 'sessions',
    complexity: 'simple',
    priority: 45,
    requires: ['sessions.create-config'],
    excludes: ['sessions.duplicate-config'],
    variants: {
      primary: {
        shortText: 'Duplicate a config instead of recreating it',
        title: 'Duplicate Config',
        body: 'Right-click any config in the sidebar and choose **Duplicate** to create a copy with its settings, but not its saved passwords or secret. Useful for:\n\n• Creating a "Quick" + "Deep" pair of the same project\n• Testing a config change without losing the original\n• Making dev/staging/prod variants\n\nThe duplicate gets `(copy)` appended to the label -- rename it from the context menu.',
      },
    },
  },

  // ── Vision ──────────────────────────────────────────────────────────────

  {
    id: 'tip.vision-system',
    category: 'vision',
    complexity: 'intermediate',
    priority: 50,
    excludes: ['vision.toggle-vision'],
    variants: {
      primary: {
        shortText: 'Give your agent a browser to drive',
        title: 'Agent tools',
        body: '**Vision** gives your Claude and Codex sessions a real browser they can control: screenshot, navigate, click, type, scroll, evaluate JS. Perfect for testing web apps, scraping docs, or just showing your agent what\'s on screen. The app starts its headless Chrome/Edge at the first vision call, not when it starts, ends it 15 minutes after the last one once no session holding a page in it is working, and stops it when **Vision** or **Agent tools** goes off (the **MCP server** row in **Services** reads Idle until then); **Start browser** and **Stop browser** are in the **MCP server** row\'s menu in **Services**, and Start browser says why while a switch is off.\n\nClick the **spanner** in the sidebar for **Agent tools**: a master switch at the top, then one row each for Vision, the Agent Canvas, Codex review and Claude review. Each row shows the machines whose sessions are using it now, its state and its switch (the Agent Canvas is always on and has none).\n\nEach Claude session the Conductor starts gets its own `~/.claude/mcp-<sid>.json`, passed via `--mcp-config`, and each local Codex session reaches the same server through its own launch setting. Your global `~/.claude.json` is never modified (an entry written there by older versions is cleaned up at startup).',
        actionLabel: 'Open Agent tools',
        actionTarget: 'vision',
        focusHint: 'Sidebar -- Agent tools (the spanner)',
      },
    },
  },

  // ── Tokenomics ──────────────────────────────────────────────────────────

  {
    id: 'tip.tokenomics',
    category: 'tokenomics',
    complexity: 'simple',
    priority: 50,
    excludes: ['tokenomics.dashboard'],
    variants: {
      primary: {
        shortText: 'See where your Claude and Codex money is going',
        title: 'Tokenomics',
        body: 'The **Tokenomics** page is a spend dashboard for the Claude and Codex sessions on this computer: today, this week, all time. Its header says so: **This computer**. A session on another machine, over SSH or through the session helper, is not counted.\n\nAn indexer reads all of your transcripts on this computer (including subagent and sidechain files), dedups globally, and computes cost at query time from live pricing, so the page opens instantly (it works only while this page is open and stops a minute after you leave it; you can switch it off in Settings, General, Tokenomics). You get:\n\n• A **KPI row** with Life-to-date, Last 7 days and Cache efficiency, each split between Claude Code and Codex when both have usage and no filter narrows the view\n• **Charts** for daily spend, with a line per provider when both have spend in the range, and a per-model breakdown\n• A **sessions table** with cost, model, account and config attribution\n• **Filters** for provider, account, config, date range (7d / 30d / all) and a free-text search over model and project\n\nA model with no price yet reads **no price** instead of costing $0, and a notice names it. Model pricing is fetched from BerriAI\'s LiteLLM repo on GitHub (cached for 24h) so costs stay accurate.',
        actionLabel: 'Open Tokenomics',
        actionTarget: 'tokenomics',
      },
    },
  },

  {
    id: 'tip.tokenomics-service',
    category: 'tokenomics',
    complexity: 'intermediate',
    priority: 32,
    variants: {
      primary: {
        shortText: 'Tokenomics can be switched off, and rescanned',
        title: 'Tokenomics Is a Service You Control',
        body: '**Settings, General, Tokenomics** has a switch for the usage index behind the Tokenomics page. It is on by default. Switch it **off** and nothing is read and its background worker does not run; what was recorded stays, and the page says **Tokenomics is off** with a **Turn on** button. Switch it on again and it catches up from where it stopped.\n\nTwo more controls. **Rescan** on the Tokenomics page reads every transcript again from the start, after you confirm; nothing is removed and the totals do not double, so it can only fill in what was missed. And in the same Settings section you can **leave accounts out** of the figures. That hides their usage from the totals, charts and session list, but it saves no disk work, because their transcripts are still read.\n\nThe **Services** overlay (the Services part of the title bar, or **Services** in the **Statuses** list while the bar is folded) lists Tokenomics beside the other services. It reads **asleep** while the page is closed, and its Restart says **Wakes on open**.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Settings -- General, Tokenomics',
      },
    },
  },

  {
    id: 'tip.tokenomics-tokens',
    category: 'tokenomics',
    complexity: 'simple',
    priority: 34,
    variants: {
      primary: {
        shortText: 'Tokenomics shows tokens as well as cost',
        title: 'Cost or Tokens',
        body: 'The Tokenomics page shows **token counts** beside the costs, and its chart switches between **Cost** and **Tokens**. Pick **Tokens** when you want to see how much was used rather than what it cost. Usage on a model with no price yet shows there too, where the Cost view reads **no price**.',
        actionLabel: 'Open Tokenomics',
        actionTarget: 'tokenomics',
        focusHint: 'Tokenomics page -- the Cost / Tokens switch above the chart',
      },
    },
  },

  // ── Productivity ────────────────────────────────────────────────────────

  {
    id: 'tip.cycle-sessions',
    map: 'tab-strip.tab-keys',
    category: 'productivity',
    complexity: 'simple',
    priority: 50,
    requires: ['sessions.create-config'],
    variants: {
      primary: {
        shortText: 'Ctrl+Tab to flip between sessions',
        title: 'Session Shortcuts',
        body: 'Fast switching between sessions:\n\n• **Ctrl+Tab** -- next session\n• **Ctrl+Shift+Tab** -- previous session\n• **Ctrl+1** through **Ctrl+9** -- jump directly to session N\n• **Ctrl+T** -- new config\n• **Ctrl+W** -- close current session\n• **Ctrl+B** -- toggle sidebar\n\nAll customizable in Settings > Shortcuts. Learn Ctrl+Tab and Ctrl+1-9 and you\'ll rarely touch the mouse.',
        bodyMac: 'Fast switching between sessions (note: on Mac, these still use **Ctrl**, not Cmd -- the app keeps the same bindings on both platforms):\n\n• **Ctrl+Tab** -- next session\n• **Ctrl+Shift+Tab** -- previous session\n• **Ctrl+1** through **Ctrl+9** -- jump directly to session N\n• **Ctrl+T** -- new config\n• **Ctrl+W** -- close current session\n• **Ctrl+B** -- toggle sidebar\n\nAll customizable in Settings > Shortcuts.',
      },
    },
  },

  {
    id: 'tip.paste-image',
    category: 'productivity',
    complexity: 'simple',
    priority: 45,
    variants: {
      primary: {
        shortText: 'Paste clipboard images with Alt+V',
        title: 'Paste Image from Clipboard',
        body: 'Image on your clipboard? Press **Alt+V** in a Claude Code or Codex session, with the focus in the session or anywhere else in the app (**Option+V** on a Mac). The app never types the image\'s path: it presses the assistant\'s own paste key, and the assistant reads the clipboard itself, so the image shows as [Image #1] in its prompt.\n\nClick into the session first and only [Image #1] appears, so you can go on writing. With focus elsewhere in the app, the app also sends a short sentence and presses Enter. A Claude Code tab or a Codex session through the session helper on a Linux machine or a Windows machine you added (a preview) works the same way: the image goes to the machine first, over the tab\'s own connection, and the key is pressed once it is there. A Mac you added is taken too, from 2.1.3-beta.42: the image goes to that Mac\'s clipboard, where it stays until something else is copied there. **Snap** does the same, and leaves its picture on your clipboard.\n\nWorks with screenshots, images copied from a browser, diagrams from Excalidraw, or an image file you copied in File Explorer or Finder. In a plain terminal, or a session\'s partner shell, **Alt+V** goes to the program there as a key and no path is typed. No more "let me save this to disk first and drag it in".',
      },
    },
  },

  {
    id: 'tip.paste-picture-ctrl-v',
    category: 'productivity',
    complexity: 'simple',
    priority: 44,
    variants: {
      primary: {
        shortText: 'Ctrl+V pastes a picture too',
        title: 'Ctrl+V Pastes a Picture Too',
        body: 'With only a picture on the clipboard, press **Ctrl+V** (**Cmd+V** on a Mac) in a Claude Code or Codex session and it pastes as a picture, as **Alt+V** does. With text on the clipboard, **Ctrl+V** pastes the text, as before.\n\nIn a plain terminal and in a session\'s partner shell, **Ctrl+V** with only a picture says there is nothing to paste.',
        focusHint: 'Copy a picture, then press Ctrl+V in a session',
      },
    },
  },

  {
    id: 'tip.snap-windows-choice',
    category: 'productivity',
    complexity: 'simple',
    priority: 55,
    requires: ['sessions.create-config'],
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'Snap on Windows: new overlay, or the earlier Snap',
        title: 'Snap on Windows',
        body: 'On Windows, **Snap > Rectangle** now uses the app\'s own overlay: drag an area and press **Enter**, or pick **Whole screen**; **Esc** cancels. Prefer the earlier Snap with its drawing tools? **Settings > Custom Commands > Snap**, **Snap on Windows: Previous**. If the new one ever cannot take a picture, the earlier one opens for that press by itself.',
        focusHint: 'Session toolbar -- the Snap button',
      },
    },
  },

  // tip.excalidraw-scratchpad removed at the 2.1.0-rc.10 canvas sweep: the
  // rewritten canvas front page has no "open the sketchpad instead" door, so the
  // tip told users to click something that is no longer there. The browser
  // pane's Freeze -> Excalidraw flow is untouched and is covered by
  // tip.webview-freeze.

  {
    id: 'tip.command-webview',
    category: 'commands',
    complexity: 'intermediate',
    priority: 55,
    variants: {
      primary: {
        shortText: 'A browser pane beside every session',
        title: 'The Browser Pane',
        body: 'Every session has a **Browser** button next to Snap, Canvas and Transcripts. It opens a real Chrome view in place of the terminal, with an address bar, back/forward, a home page, saved **favourites** (the star) and **open in your real browser** for anything that needs more than a sandbox.\n\nA command button can point it at a page too:\n• Turn on **Page watch** (under **More** in the button\'s dialog) on a command that starts a server and give it the URL. The poll starts the moment the command is sent and runs for up to 30 s -- the Browser button pulses **blue** while waiting, turns **green** the moment the page answers, **red** on timeout. Any other command press re-checks the URL, so a stopped server goes red without background polling.\n• Make a **Page** button -- the one kind that types nothing. Click it and the browser goes there.\n\nPages load in a sandbox with every permission off (no camera, microphone, location or notifications). The **Freeze** button snapshots the page into Excalidraw for annotation.',
      },
    },
  },

  {
    id: 'tip.terminal-links',
    category: 'productivity',
    complexity: 'simple',
    priority: 44,
    variants: {
      primary: {
        shortText: 'Links in the terminal are clickable',
        title: 'Terminal Links',
        body: 'Any URL printed in a session is a real link. **Click an http or https link** to open it in your default browser -- Claude pastes a PR, a preview, a docs page, a dev server\'s http://localhost address, and one click gets you there.\n\n**Right-click any link** (http or https) for **Copy link address** -- handy when the URL wraps across lines and selecting it by hand is fiddly.\n\nA link a program marks in its output, such as Claude Code\'s sign-in address, opens the same way. A Claude sign-in link for an account this computer holds opens in that account\'s own window in the app.\n\nWorks in local sessions and in sessions on another machine alike. A localhost link printed on another machine is that machine\'s own, so it opens nothing (the tab says **On the other machine**); forward its port to this computer, then open the address in your browser (right-click the link, **Copy link address**). Only http and https addresses open.',
      },
    },
  },

  {
    // 2.1.3-beta.25: a right-click pastes on the input line only.
    id: 'tip.right-click-paste',
    category: 'productivity',
    complexity: 'simple',
    priority: 43,
    variants: {
      primary: {
        shortText: 'Right-click pastes on the input line',
        title: 'Right-Click to Paste',
        body: 'With **Select and right-click to copy, instead of the assistant taking the mouse** on (**Settings, General**, under Terminal; it is on by default), select text and **right-click** to copy it. With nothing selected, a **right-click on the input line** pastes the clipboard\'s text straight in: the row your cursor is on, or, for a program that draws a box around its prompt, such as Claude Code, the rows of that box.\n\nA right-click anywhere else in the terminal -- the output above, a blank row, the edge of the pane -- never pastes. It opens the terminal menu, with **Copy**, **Paste** and **Repaint terminal**, so a paste there is one more click, and a stray click cannot put text in your prompt. A **Codex** session is the exception: Codex 0.158.0 and later on Windows and Linux can paste on a plain right-click anywhere, and **Shift+right-click** opens the menu there.',
        focusHint: 'Any terminal -- right-click on the prompt line',
      },
    },
  },

  {
    id: 'tip.ask-conductor-skill',
    category: 'productivity',
    complexity: 'simple',
    priority: 47,
    variants: {
      primary: {
        shortText: 'Teach every session about this app',
        title: 'The Ask Conductor Helper Skill',
        body: 'Your ordinary sessions can\'t answer questions about this app -- why a setting didn\'t apply, which settings file wins, how accounts share settings. **Ask Conductor** can fix that: open it and say **"install the helper skill"**.\n\nIt copies one ready-made skill file into your Claude configuration, or on Codex into the skills folder of the Codex account it runs as (you approve the write), and from then on **your sessions of that assistant on this machine** (on Codex, those of that account) can answer Conductor questions themselves -- no need to switch to the Ask tab.\n\n• Always current: the skill reads the app\'s own regenerated docs.\n• Working over SSH? Ask about the **portable copy** for the remote machine.\n• Say "remove the helper skill" to uninstall it.',
        actionLabel: 'Open Ask Conductor',
        actionTarget: 'ask-conductor',
      },
    },
  },

  {
    id: 'tip.agent-browser-push',
    category: 'vision',
    complexity: 'simple',
    priority: 48,
    variants: {
      primary: {
        shortText: 'Your agent can hand you a page to look at',
        title: 'Agent Pushes to Your Browser',
        body: 'Your agent can send you a link worth seeing -- a dev-server preview, a PR, a built site -- straight to the session\'s **Browser** pane. A small pill appears on the **Browser** button; nothing loads until you act.\n\n• Button closed? Click it and the pane opens straight onto the waiting page.\n• Pane already open on your own page? The pushed page waits behind the pill -- it never yanks what you\'re viewing.\n\nThis is your visible browser, not the Vision browser only the agent sees. Try: "show me the preview in my browser". Needs **Agent tools** on (the Agent tools page, the spanner on the rail).',
      },
    },
  },

  {
    id: 'tip.artifacts-button',
    category: 'productivity',
    complexity: 'simple',
    priority: 45,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'Open your account artifacts from the command bar',
        title: 'The Artifacts Button',
        body: 'Next to **Browser** in the command bar, the **Artifacts** button opens this account\'s artifacts on claude.ai in one click -- no digging through the sidebar menu.\n\n• Shows for a local session signed into an account; a terminal-only session hides it.\n• Uses the session\'s account (or your primary), so each account opens its own artifacts.\n• Right-click it to open artifacts or hide the button, like the other core tools.\n\nCodex has no artifacts of its own: in a Codex session, Codex\'s `/export` saves the conversation as Markdown.',
      },
    },
  },

  {
    id: 'tip.webview-freeze',
    category: 'productivity',
    complexity: 'intermediate',
    priority: 40,
    requires: ['webview.opened'],
    variants: {
      primary: {
        shortText: 'Freeze + annotate a browser page for screenshots',
        title: 'Freeze the Browser + Annotate',
        body: 'Inside the browser pane, the **Freeze** button captures the current page as an image and opens it in Excalidraw. Draw arrows, circle bugs, redact PII -- then **Copy to clipboard** and paste into Claude with **Alt+V**.\n\nFaster than a separate screenshot tool because the snapshot bypasses the OS clipboard until you\'re ready.',
      },
    },
  },

  {
    id: 'tip.statusline-customize',
    category: 'productivity',
    complexity: 'intermediate',
    priority: 40,
    excludes: ['productivity.statusline-config'],
    variants: {
      primary: {
        shortText: 'Customize which metrics show in the status line',
        title: 'Status Line Customization',
        body: 'The status line at the bottom of the screen shows session metrics -- model, context %, tokens, cost, lines changed, duration, and rate limits. You can toggle each one individually.\n\nGo to **Settings > Status Line** and enable just the metrics you care about. Minimalists can hide everything but model + cost. Power users can show all seven fields.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
      },
    },
  },

  // ── Advanced ────────────────────────────────────────────────────────────

  {
    id: 'tip.insights',
    category: 'advanced',
    complexity: 'advanced',
    priority: 25,
    variants: {
      primary: {
        shortText: 'AI-powered analysis of your sessions',
        title: 'Insights',
        body: '**Insights** analyses your session history, Claude Code\'s or Codex\'s, one account at a time, to find big wins, friction points, and regressions over time.\n\nClick the **pulse icon** in the sidebar and pick the account. You\'ll get KPI trends plus qualitative analysis of what\'s working and what\'s not. With two or more accounts, **Run all** compares every account of both assistants in one report.\n\nReports are saved to `resources/insights/` so you can look back at past runs.',
        actionLabel: 'Open Insights',
        actionTarget: 'insights',
      },
    },
  },

  // ── Transparency: what the app does behind the scenes ──────────────────

  {
    id: 'tip.transparency.statusline-injection',
    category: 'transparency',
    complexity: 'intermediate',
    priority: 20,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'How we power the statusline metrics',
        title: 'Statusline Script Injection',
        body: 'Heads up, you should know how the rich statusline (tokens, cost, rate limits, context %) actually works:\n\n1. The app keeps a small Node.js statusline script in its own resources folder\n2. Each session the Conductor launches gets a `statusLine` entry in its per-session Claude settings pointing at that script. Your global `~/.claude/settings.json` is never modified (an entry written there by older versions is cleaned up at startup)\n3. Claude Code runs the script and displays its output beneath the session\n4. The script reads your Claude OAuth token from `~/.claude/.credentials.json` to fetch rate limits from `api.anthropic.com/api/oauth/usage`\n\n**What the app does NOT do**: store your token, send data anywhere else, or modify anything in the Claude CLI itself. Turn the status line off in Settings → Status Line and new sessions launch without it.',
      },
    },
  },

  {
    id: 'tip.transparency.vision-mcp',
    category: 'transparency',
    complexity: 'intermediate',
    priority: 18,
    requires: ['vision.toggle-vision'],
    variants: {
      primary: {
        shortText: 'How the Conductor MCP server injects into Claude settings',
        title: 'Conductor MCP Registration',
        body: 'The Conductor MCP server hosts the Agent tools (Vision, the Agent Canvas, Codex review and Claude review) on a single local endpoint:\n\n1. Server is bound to `127.0.0.1` (**localhost only** -- not exposed to the network) and auto-starts at app boot\n2. Registration is per session only: each Conductor-spawned session gets `~/.claude/mcp-<sid>.json` passed via `--mcp-config`. Your global `~/.claude.json` is never modified (an entry written there by older versions is cleaned up at startup)\n3. Claude Code picks up the tool list automatically (18 browser-vision tools plus `codex_review` and the `canvas_*` tools)\n\nA local Codex session reaches the same server through its own per-session setting, and is offered the same vision, browser push and canvas tools, with `claude_review` in place of `codex_review`, so each assistant can ask the other for a review.\n\nA tab on another machine reaches the same server through its session helper, with the tools the app serves to remote tabs.',
      },
    },
  },

  {
    id: 'tip.transparency.session-logs',
    category: 'transparency',
    complexity: 'intermediate',
    priority: 17,
    variants: {
      primary: {
        shortText: 'Your conversations are indexed locally',
        title: 'Transcript indexing',
        body: 'The Transcripts page is powered by an index of **Claude\'s own conversation transcripts** (the files Claude Code already writes under `~/.claude/projects`), and by **Codex\'s** too (the files Codex writes in each Codex account\'s sessions folder). Tokenomics reads transcripts through an index of its own, which the Indexing setting does not change. The Conductor does not record terminal output itself.\n\n• The index is a local SQLite database in the app\'s data folder\n• The page lists **conversations**, not sessions: one that was resumed into a new file is one conversation, and Delete and Delete all remove the app\'s index of it only\n• It stays **100% local** -- never uploaded or transmitted\n• Turning off **Indexing** (Settings → General → Transcripts; **Index** rows there leave one assistant out) only stops the index (at once, sessions already running too; turning it on applies to sessions started after, and needs a restart of the app when it was started with Indexing off); your conversations stay in their own files either way\n• **Keep for** in that group removes index rows older than 1 year, 90 days or 30 days, after a dialog that offers **Export first**; Forever, the default, removes none\n\nTo clean up: Settings → General → Transcripts → Delete all, or the Transcripts page → More → Delete all (removes the app\'s index only, never your conversations). In the group Size and Delete all work with Indexing on, turned off, or off since the app started.',
      },
    },
  },

  {
    id: 'tip.transparency.credential-storage',
    category: 'transparency',
    complexity: 'advanced',
    priority: 16,
    variants: {
      primary: {
        shortText: 'How your SSH passwords are encrypted',
        title: 'Credential Storage',
        // `body` is the Linux text: bodyMac and bodyWin cover the other two.
        body: 'Your SSH and sudo passwords, the secret arguments you give a terminal session or a command button, and your GitHub tokens are encrypted using **Electron\'s safeStorage API**, which on Linux uses your desktop\'s keyring when it finds one: **libsecret** (GNOME Keyring and other Secret Service keyrings) or **KWallet** on KDE.\n\nThe encrypted values are kept in the `CONFIG` folder under your resources folder (`~/.ai-code-conductor/data/resources/CONFIG/` on a new install, `~/.claude-conductor/data/...` if you upgraded): the passwords and secret arguments in `ssh-credentials.json`, the GitHub tokens in `github-config.json`. Once saved, they are **never** handed back to the renderer process -- decryption happens only in the main process.\n\nIf you move the app to a new machine, expect to re-enter them there: credentials kept in a keyring stay with that keyring.',
        bodyMac: 'Your SSH and sudo passwords, the secret arguments you give a terminal session or a command button, and your GitHub tokens are encrypted using **Electron\'s safeStorage API** which wraps macOS **Keychain**.\n\nThe encrypted values are kept in the `CONFIG` folder under your resources folder (`~/Library/Application Support/AI Code Conductor/resources/CONFIG/` on a new install, `.../Claude Conductor/...` if you upgraded): the passwords and secret arguments in `ssh-credentials.json`, the GitHub tokens in `github-config.json`. Once saved, they are **never** handed back to the renderer process -- decryption happens only in the main process.\n\nIf you move the app to a new machine, encrypted credentials won\'t work there -- you\'ll need to re-enter them (they\'re tied to the old Keychain).',
        bodyWin: 'Your SSH and sudo passwords, the secret arguments you give a terminal session or a command button, and your GitHub tokens are encrypted using **Electron\'s safeStorage API** which wraps **Windows DPAPI** (Data Protection API), tied to your Windows user account.\n\nThe encrypted values are kept in the `CONFIG` folder under your resources folder (`%LOCALAPPDATA%\\AI Code Conductor\\resources\\CONFIG\\` on a new install, `...\\Claude Command Center\\...` if you upgraded from an older version): the passwords and secret arguments in `ssh-credentials.json`, the GitHub tokens in `github-config.json`. Once saved, they are **never** handed back to the renderer process -- decryption happens only in the main process.\n\nIf you move the app to a new Windows machine or reinstall the OS, encrypted credentials won\'t decrypt there -- you\'ll need to re-enter them.',
      },
    },
  },

  {
    id: 'tip.transparency.resources-folder',
    category: 'transparency',
    complexity: 'intermediate',
    priority: 15,
    variants: {
      primary: {
        shortText: 'Where the app keeps its files',
        title: 'Resources Folder',
        // `body` is the Linux text: bodyMac and bodyWin cover the other two.
        body: 'The app keeps its settings and most of its files under your resources folder -- `~/.ai-code-conductor/data/resources/` on a new install, `~/.claude-conductor/data/resources/` if you upgraded, or the folder you chose at first-run setup. Inside it, among others:\n\n• `CONFIG/` -- JSON files for configs, commands, settings, encrypted credentials, tokenomics, usage tracking\n• `secret_notes/` -- your notes; each note\'s text is encrypted, its label is not\n• `screenshots/` -- pictures earlier versions kept, until you press **Clear** in Settings, Custom Commands, Snap\n• `insights/` -- AI usage reports\n• `status/` -- real-time session metrics (from statusline script)\n• `scripts/` -- deployed helper scripts\n• `claude-versions/` -- Claude Code versions installed by older releases; no longer used, safe to delete\n• `providers/` -- your Claude and Codex account list: names, colours, the default and reviewer accounts\n• `codex-realms/` -- one sign-in folder per Codex account you add; Codex writes its own sign-in there; the app decodes from it only who a ChatGPT sign-in\'s ID token names, and keeps and sends no token\n\nThe Transcripts page\'s index of your conversations is kept outside it, in `transcripts.db` in the app\'s data folder (the folder `resources/` sits in by default). Settings → General → Transcripts shows its size, with Reclaim space.\n\nBack up the whole `resources/` folder to move to a new machine (saved passwords may need re-entering there -- see the credential tip).',
        bodyMac: 'The app keeps its settings and most of its files under your resources folder -- `~/Library/Application Support/AI Code Conductor/resources/` on a new install, `.../Claude Conductor/...` if you upgraded. Inside it, among others:\n\n• `CONFIG/` -- JSON files for configs, commands, settings, encrypted credentials, tokenomics, usage tracking\n• `secret_notes/` -- your notes; each note\'s text is encrypted, its label is not\n• `screenshots/` -- pictures earlier versions kept, until you press **Clear** in Settings, Custom Commands, Snap\n• `insights/` -- AI usage reports\n• `status/` -- real-time session metrics (from statusline script)\n• `scripts/` -- deployed helper scripts\n• `claude-versions/` -- Claude Code versions installed by older releases; no longer used, safe to delete\n• `providers/` -- your Claude and Codex account list: names, colours, the default and reviewer accounts\n• `codex-realms/` -- one sign-in folder per Codex account you add; Codex writes its own sign-in there; the app decodes from it only who a ChatGPT sign-in\'s ID token names, and keeps and sends no token\n\nThe Transcripts page\'s index of your conversations is kept outside it, in `transcripts.db` in the app\'s data folder (the folder `resources/` sits in by default). Settings → General → Transcripts shows its size, with Reclaim space.\n\nBack up the whole `resources/` folder to move to a new machine (encrypted credentials won\'t transfer since they\'re tied to Keychain).',
        bodyWin: 'The app keeps its settings and most of its files under your resources folder -- `%LOCALAPPDATA%\\AI Code Conductor\\resources\\` on a new install, `...\\Claude Command Center\\...` if you upgraded. Inside it, among others:\n\n• `CONFIG\\` -- JSON files for configs, commands, settings, encrypted credentials, tokenomics, usage tracking\n• `secret_notes\\` -- your notes; each note\'s text is encrypted, its label is not\n• `screenshots\\` -- pictures earlier versions kept, until you press **Clear** in Settings, Custom Commands, Snap\n• `insights\\` -- AI usage reports\n• `status\\` -- real-time session metrics (from statusline script)\n• `scripts\\` -- deployed helper scripts\n• `claude-versions\\` -- Claude Code versions installed by older releases; no longer used, safe to delete\n• `providers\\` -- your Claude and Codex account list: names, colours, the default and reviewer accounts\n• `codex-realms\\` -- one sign-in folder per Codex account you add; Codex writes its own sign-in there; the app decodes from it only who a ChatGPT sign-in\'s ID token names, and keeps and sends no token\n\nThe Transcripts page\'s index of your conversations is kept outside it, in `transcripts.db` in the app\'s data folder (the folder `resources\\` sits in by default). Settings → General → Transcripts shows its size, with Reclaim space.\n\nBack up the whole `resources\\` folder to move to a new machine (encrypted credentials won\'t transfer since they\'re tied to DPAPI).',
      },
    },
  },

  // ── GitHub ──────────────────────────────────────────────────────────────

  {
    id: 'tip.github.signin',
    category: 'github',
    complexity: 'simple',
    priority: 72,
    excludes: ['github.signed-in'],
    variants: {
      primary: {
        shortText: 'Sign in with GitHub to light up the sidebar',
        title: 'Sign in with GitHub',
        body: 'The GitHub sidebar shows the PR, CI runs, reviews, linked issues, and local git state for your current session. Sign in to unlock it.\n\nYou can use **OAuth device flow** (recommended), **paste a fine-grained PAT** if your org requires it, or let the app auto-detect a **gh CLI** login.\n\nFind it in **Settings > GitHub**. Nothing runs until you opt in per session.',
        actionLabel: 'Open Status Line settings',
        actionTarget: 'settings',
        focusHint: 'Settings page > GitHub tab',
      },
    },
  },

  {
    id: 'tip.github.panel-shortcut',
    category: 'github',
    complexity: 'simple',
    priority: 50,
    requires: ['github.signed-in'],
    excludes: ['github.panel-toggled'],
    variants: {
      primary: {
        shortText: 'Ctrl+/ toggles the GitHub panel',
        title: 'Toggle the GitHub panel',
        body: 'Press **Ctrl+/** to show or hide the GitHub panel from anywhere in the app.',
        bodyMac: 'Press **⌘+/** to show or hide the GitHub panel from anywhere in the app.',
      },
    },
  },

  {
    id: 'tip.github.session-enable',
    category: 'github',
    complexity: 'simple',
    priority: 55,
    requires: ['github.signed-in'],
    excludes: ['github.session-enabled'],
    variants: {
      primary: {
        shortText: 'Enable GitHub on a session to start syncing',
        title: 'Enable GitHub per session',
        body: 'Integration is **off by default per session** so nothing hits your API budget until you opt in.\n\nFor a session with a detected GitHub repo, the **GitHub** group in its tab header says **detected**: press **Configure** there and switch it on. The panel will start populating PR, CI, reviews, and issues automatically.',
      },
    },
  },

  {
    id: 'tip.github.rate-limit',
    category: 'github',
    complexity: 'intermediate',
    priority: 40,
    excludes: ['github.rate-limit-seen'],
    variants: {
      primary: {
        shortText: 'How the sidebar respects your GitHub rate limit',
        title: 'GitHub Rate-Limit Handling',
        body: 'The sidebar polls conservatively and falls back gracefully when you hit a rate limit:\n\n• **Tiered intervals** -- active session polls faster, background sessions slower\n• **304-aware** -- unchanged responses cost 0 against your quota\n• **Per-bucket shields** -- REST vs GraphQL counted separately\n• **Automatic pause + resume** -- when a bucket is exhausted, sync pauses until the reset time, then auto-resumes\n\nYou can lengthen intervals further in **Settings > GitHub > Sync**.',
        actionLabel: 'Open sync settings',
        actionTarget: 'settings',
      },
    },
  },

  {
    id: 'tip.github.ai-usage-meter',
    category: 'github',
    complexity: 'simple',
    priority: 42,
    excludes: ['github.ai-usage-enabled'],
    variants: {
      primary: {
        shortText: 'Track your GitHub Copilot AI-credit spend in the repo strip',
        title: 'AI Usage Meter',
        body: 'Turn on the **AI usage meter** to watch your GitHub Copilot AI-credit spend without leaving the terminal.\n\nA compact chip sits in the **session status strip**. It shows credits used (and your cap, once you set one). The instant GitHub bills you past your included credits the chip turns **amber** and shows the billed amount, for example +$11.69.\n\nClick the chip for a read-only popover: a **per-model GitHub breakdown** (credits, covered, billed) plus the **Claude and Codex** 5h / 7d rate-limit windows, side by side when both are on.\n\nEnable it under **Settings, GitHub**; set your included-credit cap under **Settings, Status Line**. It is best-effort and never changes anything.',
        actionLabel: 'Open Status Line settings',
        actionTarget: 'settings',
        focusHint: 'Session status strip -- the AI chip',
      },
    },
  },

  {
    id: 'tip.github.session-context',
    category: 'github',
    complexity: 'intermediate',
    priority: 45,
    requires: ['github.signed-in'],
    excludes: ['github.session-context-seen'],
    variants: {
      primary: {
        shortText: 'The panel figures out which issue you are on',
        title: 'Session Context',
        body: 'The **Session Context** section infers which issue your current session is actually working on.\n\nIt checks (in priority order): issue numbers in your current **branch name**, most-recent issue referenced in your **session\'s transcript** (a Codex session\'s own conversation, for a Codex session), first issue referenced in the active **PR body**. Recent file edits show alongside as additional signal.\n\nYou can opt in to transcript scanning under **Settings > GitHub > Privacy** -- it stays entirely local; the transcript never leaves your machine.',
      },
    },
  },

  {
    id: 'tip.dynamic-workflows',
    category: 'productivity',
    complexity: 'advanced',
    priority: 55,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'Opus 4.8 can orchestrate hundreds of subagents',
        title: 'Dynamic Workflows',
        body: 'Opus 4.8 ships **dynamic workflows** -- Claude writes a JavaScript orchestration script on the fly and fans out up to 1,000 parallel subagents in the background while your session stays free.\n\n**Three ways to invoke:**\n- Include the word **workflow** in your prompt\n- Set effort to **Ultracode** in Session Config (auto-orchestrates every task)\n- Run **/deep-research <question>** -- the bundled example\n\nWatch with **/workflows**. Save a run with **s** -- it becomes /<name> in future sessions.\n\nConductor: if you want it off globally, toggle **Disable Claude Code dynamic workflows** in Settings > General > Security.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
      },
    },
  },

  // ── 2.1: the surfaces the library had nothing for ───────────────────────
  // Everything below covers work that shipped after the last content refresh
  // (2026-06-12): the Agent Canvas and its plan mode, Ask Conductor, the sidebar
  // dock, pages-as-tabs, detachable SSH sessions, Codex, multi-account and the
  // Feature Guide. A tip here gates only on ids this build can actually record
  // (see DIRECT_FEATURE_IDS) -- a gate nothing writes is a tip nobody sees.

  {
    id: 'tip.agent-canvas',
    category: 'agents',
    complexity: 'simple',
    priority: 86,
    excludes: ['canvas.opened'],
    variants: {
      primary: {
        shortText: 'Have your agent SHOW you the work',
        title: 'Agent Canvas',
        body: 'The **Canvas** button in the session toolbar -- next to Snap -- opens a pane your agent can draw into. Ask for a mockup, a design, a plan or a look at the site it just built and it arrives as something you can see, instead of a wall of markdown describing it.\n\nIt is a two-way surface. Click anywhere on the render to leave a **note** -- **Ctrl+V** adds pasted screenshots to it, and anything you draw over the page rides it automatically -- then **approve or reject** the version and send the round. The agent reads the notes, changes the work and renders the next version.\n\nWhen a round is waiting on you, the button turns **amber and says "Review needed"**, with the number of rounds owed beside it -- click the count, or right-click the button, for the list. The session tab carries a dot for the same thing, so a hand-back is visible from any tab.',
        focusHint: 'Session toolbar -- the Canvas button, beside Snap',
      },
      postUse: {
        shortText: 'Every canvas version is kept -- walk back through them',
        title: 'Canvas: Versions, Reviews and the Library',
        body: 'You already use the canvas. A few things it does that are easy to miss:\n\n• **A review is one decision.** You approve or reject the version in front of you, and Submit says exactly what it will do. Notes sent with an **approve** are kept as observations rather than work, and when nothing else is open the artifact signs itself off. Nothing the agent does can re-open a settled round -- reopening a note, or a whole round, is yours alone.\n• **Nothing is overwritten.** **History**, folded at the top of the review panel, picks the artifact (a plan, a mockup, an older test build under Archived), and a per-artifact stepper walks its versions. A History row can also **Archive** an artifact (reversible) or **Delete** it permanently.\n• **Agents draft in private.** While an agent is still checking its own work it renders invisible drafts; you are only shown versions it deliberately marks ready, and those are what the "Review needed" queue counts.\n• **A note can carry alternatives.** When a fix has more than one defensible answer the agent builds them all and labels them **A**, **B**, **C** on the note. Name your pick in chat and it records the winner, then builds only that one.\n• **The Library** searches every artifact in the project by title and note text, filters by kind and state, expands a test pack to page through its evidence, and archives or deletes in bulk.\n• The pane **replaces the terminal** while it is open -- its mode (PLAN / MOCKUP / TESTING) is the pane title, so you always know what you are looking at.',
      },
    },
  },

  {
    id: 'tip.canvas-plan-mode',
    category: 'agents',
    complexity: 'intermediate',
    priority: 76,
    requires: ['canvas.opened'],
    variants: {
      primary: {
        shortText: 'Ask for the plan as a flow, not a document',
        title: 'Plan Mode on the Canvas',
        body: 'Nobody reads a long markdown plan. Ask your agent to **put the plan on the canvas** and it comes back as a visual flow with a summary: the steps, what each one touches, and what has to happen before what.\n\nA plan is reviewed as a plan, not as a mockup. The two buttons are **Approve** and **Submit Revisions** -- there is no Reject, because a plan is meant to go round again. Click a step to leave a **note**, and send the round.\n\n**Approve is deliberately hard to reach.** It stays unavailable while the plan carries an **open question**, or while you have a note you have not sent, and the panel names which: *"Approve is unavailable: 2 open questions -- answer them in a note and submit revisions"*. Answer them, submit revisions, and the next version is the one you can approve -- so an approval never arrives carrying work the agent has not seen. A round you sent back reads **REVISIONS** in History.\n\nApproving signs the plan off, and the canvas front page keeps a **View plan** jump to it. Use it before a big change: correcting a step on the canvas costs a click, correcting it in the code costs an afternoon.',
        focusHint: 'Session toolbar -- the Canvas button, once your agent has rendered a plan',
      },
    },
  },

  {
    id: 'tip.canvas-testing-evidence',
    category: 'agents',
    complexity: 'intermediate',
    priority: 74,
    requires: ['canvas.opened'],
    variants: {
      primary: {
        shortText: 'Test a live build and save what you actually saw',
        title: 'Testing Mode: Evidence Notes',
        body: 'Ask your agent to serve the build it just made on the canvas and you can click through the real thing, instead of describing what went wrong from memory.\n\nThe moment you start writing a note the screen **pauses** and locks the evidence together: a **screenshot** with your drawings over it, the **page state** (the route, an open dialog, where the focus is, which fields are filled, changed or invalid) and a **timed trail** of what you did to get there. It never records a character of what you typed into a field, only that you typed into it.\n\n**Ctrl+V** adds screenshots of your own, as many as a note needs, and drops **Image 1**, **Image 2** markers where your cursor is -- so your words can point at a specific picture.\n\nNotes collect into a **test pack** you can name, and the build takes one **pass or fail**. After the verdict the pack is a record: the pane shows the saved evidence rather than the live site, and the Library keeps it.',
        focusHint: 'Canvas pane -- TESTING MODE in the title, then just use the page',
      },
    },
  },

  {
    id: 'tip.canvas-explained',
    category: 'agents',
    complexity: 'simple',
    priority: 70,
    requires: ['canvas.opened'],
    variants: {
      primary: {
        shortText: 'One page that draws how canvas reviews work',
        title: 'Canvas Explained',
        body: 'Versions, notes, verdicts, observations, packs -- the canvas has its own vocabulary, and **Canvas Explained** draws all of it on one page instead of describing it.\n\nIt covers what an artifact and its versions are, what a single note actually stores (the element you pointed at, your drawings, pasted images, your words), and the three shapes the loop takes: a **mockup** (versions until you approve), a **plan** (the same machine, where the versions are drafts of the plan) and a **test run** (one build, one verdict, one pack).\n\nTwo doors: the **Canvas Explained** card at the foot of the canvas front page, or the **Feature Guide**, which shows the same page inline.',
        actionLabel: 'Open the Feature Guide',
        actionTarget: 'help',
        focusHint: 'Canvas front page -- the Canvas Explained card at the bottom',
      },
    },
  },

  {
    id: 'tip.canvas-resume',
    category: 'agents',
    complexity: 'simple',
    priority: 66,
    requires: ['canvas.opened'],
    variants: {
      primary: {
        shortText: 'Unfinished canvas work survives its session',
        title: 'Resume Unfinished Canvas Work',
        body: 'A canvas belongs to the session that made it, and while that session is live nobody else sees it. When the session goes away, the work does not.\n\nOpen the canvas in any session on the same project and the front page lists what can be picked up. **Resume** takes a canvas over with its versions, notes and evidence -- the first press wins, and if another session got there first you are told so rather than left guessing. **Dismiss** throws it away, and says how many notes and how much evidence go with it before you confirm.\n\nA small **mauve dot** on the Canvas button is how you know there is something to pick up. It is deliberately quiet: the loud amber "Review needed" state is what YOU owe an answer on, while the dot is work nobody currently holds.\n\nAnything that was signed off is shared with every session on the project as read-only history.',
        focusHint: 'Session toolbar -- the small dot on the Canvas button, then the front page',
      },
    },
  },

  {
    id: 'tip.ask-conductor',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 84,
    variants: {
      primary: {
        shortText: 'Ask the Conductor how this app works',
        title: 'Ask Conductor',
        body: '**Ask Conductor** sits at the foot of the sidebar. It opens a real session -- its own tab, its own history, resumable like any other -- whose subject is this app rather than your code.\n\nIt is the right place for "how do I...", "what does this button do" and "why did that happen". It is not a saved config and it does not clutter your project list: it is docked below the divider, apart from your work.\n\nThe same session is what **Discuss** opens from any tip, and what the Feature Guide links to -- one conversation, not three.',
        focusHint: 'Bottom of the sidebar -- the Ask Conductor card, under the session list',
      },
    },
  },

  // WP2 PR 4, P4.3 (OD27 M4, option B): which assistant Ask Conductor runs
  // on while both are on.
  {
    id: 'tip.ask-conductor-runs-on',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 46,
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Choose which assistant answers Ask Conductor',
        title: 'Ask Conductor on Codex',
        body: 'Ask Conductor runs on the assistant you use. With Claude Code and Codex both on, **Settings > General** has **Ask Conductor runs on**: Claude Code (the default) or Codex. It decides which assistant answers your Ask Conductor questions, and so whose allowance they use; turning an assistant off never changes it.\n\nWhile both are on, the **Ask Conductor** card at the foot of the sidebar wears the mark of the assistant it runs on. A tab that is already open keeps its assistant; the choice applies the next time Ask Conductor starts.',
        focusHint: 'Settings > General -- under Show Ask Conductor',
      },
    },
  },

  {
    id: 'tip.sentinel',
    category: 'transparency',
    complexity: 'intermediate',
    priority: 43,
    variants: {
      primary: {
        shortText: 'Let Sentinel check each new Claude Code or Codex version',
        title: 'Sentinel',
        body: '**Sentinel** checks a new version of the assistants you use, Claude Code, Codex or both, for changes that could affect your setup; nothing changes on its own.\n\nIt is **off by default**, because each assistant is checked on its own account and spends that assistant\'s usage. Turn it on in **Settings > General**, under **Sentinel**, which takes effect after a restart; each assistant has an **Account** there, **Auto** by default. At start it analyses only a version newer than the newest one it has checked. A newer version raises no warning by itself: the analysis of its release notes says whether it breaks anything.\n\nPress **Sentinel** in the title bar, or in the **Statuses** list while the bar is folded, to open it beside Services: one row for each assistant, with its result. When the bar is folded, Sentinel slides out only for a new breaking finding or a check that could not run, and goes back once you have opened it.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Title bar -- Sentinel; Settings > General -- under Sentinel',
      },
    },
  },

  {
    id: 'tip.sentinel-mark',
    category: 'transparency',
    complexity: 'intermediate',
    priority: 42,
    variants: {
      primary: {
        shortText: 'A count on an assistant\'s logo is Sentinel\'s',
        title: 'Sentinel\'s count',
        body: 'With **Sentinel** on, an assistant\'s group in the title bar carries a small count (in its row of the **Statuses** list while that group is folded) when Sentinel found something for that assistant: **red** for breaking findings (the app\'s own checks, such as a version too old to run), **amber** for warnings. Info findings and the ones you muted or dismissed raise none.\n\nPoint at it for the result; press it to open Sentinel at that assistant\'s row, with its findings.',
        focusHint: 'Title bar -- the count on an assistant\'s logo',
      },
    },
  },

  {
    id: 'tip.dock-right-click',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 44,
    variants: {
      primary: {
        shortText: 'Right-click the dock to hide tips or Ask Conductor',
        title: 'Hiding a Dock Row',
        body: 'The two cards at the foot of the sidebar -- **Ask Conductor** and the **tip of the day** -- can each be sent away. Right-click either one and choose **Hide Ask Conductor…** or **Hide tips…**.\n\nIt is worth knowing what that does: it switches the FEATURE off, not just its row. With tips hidden nothing is picked at launch and no tip is raised anywhere; with Ask Conductor hidden there is no way to start one. A dialog asks first, with **Hide** and **Cancel**.\n\nBoth come back in **Settings > General** -- "Show intelligent tips" and "Show Ask Conductor".',
        focusHint: 'Bottom of the sidebar -- right-click either card',
      },
    },
  },

  {
    id: 'tip.pages-as-tabs',
    map: 'tab-strip.page-tab',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 66,
    variants: {
      primary: {
        shortText: 'Pages open in one page tab; pin the ones you keep',
        title: 'One Page Tab',
        body: 'Opening Tokenomics, Transcripts, Memory or Settings does not take the window away from your sessions -- the page opens in the **page tab**, at the right end of the tab strip. Open another page and it takes the page tab\'s place, so the strip never fills up with pages.\n\nA page the next one replaces is closed, so to keep one, right-click its tab and choose **Pin tab**: it becomes a tab of its own and the page tab is free for the next one. A page with a form half filled or a sign-in running is kept for you as a pinned tab, so opening another page never loses it; close it with its **x** when you are done.\n\n**Ctrl+Tab** cycles the whole strip -- sessions and pages together -- and **Ctrl+W** closes whichever tab is in front: a page goes back to your sessions, and a session tab routes through the usual close question first.',
      },
    },
  },

  {
    id: 'tip.ssh-persistence',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 74,
    provider: 'claude',
    requires: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Keep a remote session alive when the link drops',
        title: 'SSH Persistent Sessions',
        body: 'You run sessions over SSH -- so you have met the failure: the laptop sleeps, the VPN blinks, and the work on the other end dies with the connection.\n\nWhere a config runs is the **Machine** you pick, and **Persistent**, in the config\'s **Session behaviour** group, is a switch, not a separate kind. Turn it on and the session helper on that machine keeps the session until you end it, so the link dropping no longer kills it -- reconnect and you are back where you were. (A machine whose logind ends your processes when you log out keeps none; its bar on the **Machines** page says so.)\n\nClosing a persistent session asks what you actually meant: **Leave running**, in which case it waits for you in the **Left running** section at the foot of the Running tab and on the Machines page, or **End session**.\n\nThe sidebar tells the three kinds of remote session apart wherever they appear: a blue **SSH** mark for one that ends with its tab, a green **SSH** mark with a chain link for a persistent one, and a teal container mark for a session running inside a container.',
        focusHint: 'Edit config -- More, Session behaviour, Persistent (on a machine)',
      },
    },
  },

  {
    id: 'tip.remote-resumable',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 76,
    provider: 'claude',
    requires: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Pick up a remote session you left running',
        title: 'Left running',
        body: 'Close a persistent SSH session, choose **Leave running**, and it does not disappear on you: it parks in the **Left running** section docked at the foot of the **Running** tab.\n\nEach card is a session card with its name, the machine it is on and one status that reads **Ready**, **Checking**, **Unreachable**, **Needs Check** or **Ended** (point at it for how far the last try got, and **Address changed** when this computer\'s address towards the machine is not the one it had when the machine last answered; an **Unreachable** card says **Next try 4 min**). Click a **Ready** card (its button says **Open**) and you are back in the same Claude, in the same conversation, with the work it was doing; where the machine is not answering, a click tries it now, and on an **Ended** card (its button says **Continue**) it carries on the conversation in a new session.\n\n**Right-click** a card, or press **Shift+F10**, for its menu: **Open**, **Continue** or **Try now**, and **Remove**. That ends the session on the host as well as forgetting the card, so a machine is never left quietly holding a Claude you have finished with.\n\nLaunching the config from **Saved** always starts something new -- resuming only ever happens from this section. The small amber counter with a refresh arrow on a saved config is the hint: it counts sessions of that config the machine listed as there at its last look. And the cards outlive the app, so what you left running today is still listed tomorrow.',
        focusHint: 'The Running tab -- the Left running section docked at the bottom',
      },
    },
  },

  // 2.1.3-beta.39 (lane CFG39): the config editor replaces the session dialog.
  {
    id: 'tip.config-editor-more',
    category: 'sessions',
    complexity: 'simple',
    priority: 72,
    variants: {
      primary: {
        shortText: 'More in a config holds everything else',
        title: 'The Config Editor',
        body: 'A config\'s first screen is what you set every time: the **tab** (Claude Code, Codex or Terminal), the **name** and its colour, the **Machine**, the **Folder**, and **Model** and **Effort**.\n\nEverything else is under **More**, in five groups: **Permissions**, **Secrets**, **Startup**, **Session behaviour** and **Organise**. A group that is shut says what is set in it (for example `2 arguments`, `Multi spawn x3 · transcripts indexed`, `SSH password`), and the More line names the groups that hold a value, so nothing is hidden.\n\nTo run on another machine, pick it in the **Machine** row: its address, port and user come from the machine you added, so none of them is typed. A machine you have not added yet has **Add machine** beside the row. **Browse** picks a folder on this computer only; on a machine, type the folder.',
        focusHint: 'New config -- the More line',
      },
    },
  },
  {
    id: 'tip.multi-spawn',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 71,
    requires: ['sessions.create-config'],
    variants: {
      primary: {
        shortText: 'Run several copies of one config at once',
        title: 'Multi spawn',
        body: 'A saved config runs **one session at a time** unless you say otherwise, so a stray second click cannot start another Claude or Codex session on the same project by accident.\n\nTurn on **Multi spawn** in the config\'s **Session behaviour** group, and its row gains a **copy count**: set it to 3, click the row once, and three sessions start together. It remembers the number for next time.\n\nWithout it, a click on a config that is already running opens its session, and **Start another** in its menu does not launch a second one. A small note says exactly that, and offers **Enable Multi Spawn & launch** if that is what you meant.\n\nAfter an update the app turns Multi Spawn on by itself for any config it already finds several copies of -- sessions left running on a remote host included -- and shows a one-time page so you can change any of it. A config you switch off stays off.',
        focusHint: 'Edit config -- More, Session behaviour, Multi spawn',
      },
    },
  },

  {
    id: 'tip.new-conversation-each-time',
    map: 'sidebar.lists',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 24,
    requires: ['sessions.create-config'],
    variants: {
      primary: {
        shortText: 'Start a config on a new conversation each time',
        title: 'New conversation each time',
        body: 'For work that should not carry on from last time, turn on **New conversation each time** in the config\'s **Session behaviour** group. Every start of its sessions then begins a new conversation: a start, a **Restart**, and a session brought back when the app opens, for Claude Code and Codex alike.\n\nThe earlier conversations are not deleted. A **Switch account** keeps the one you are on, **Pick a conversation** in the Restart warning still lists them where it is offered, and you can resume one from the **Transcripts** page. A session the app only attaches to again goes on as it was.',
        focusHint: 'Edit config -- More, Session behaviour, New conversation each time',
      },
    },
  },

  {
    id: 'tip.select-launch',
    category: 'sessions',
    complexity: 'simple',
    priority: 57,
    requires: ['sessions.create-config'],
    variants: {
      primary: {
        shortText: 'Start several configs in one go with Select',
        title: 'Select and Launch',
        body: 'Press **Select**, in the row under **Saved** and **Running**, and each row\'s logo becomes a tick box. Choose what you want: **Select** counts your selection (**Start 3**, for example) and launches the lot in one press.\n\nIt is the quickest way back to a working set after a restart: the repo you are mid-change on, the one you are reviewing, the log tailer beside them.\n\nA config that is already running and is **not** a Multi Spawn one shows a padlock instead of a tick box. Click it and it says why, and offers to enable Multi Spawn. **Escape** puts every row back the way it was.',
        focusHint: 'The sidebar -- Select, in the row under Saved and Running',
      },
    },
  },

  {
    id: 'tip.container-runtime',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 72,
    provider: 'claude',
    requires: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Run a remote session inside a container',
        title: 'Runs on: Run Claude in a Container',
        body: 'A config on a machine has a **Runs on** row, under the Machine, that decides where the session lands once it has connected: **Host**, or **Container**.\n\nPick the container option and you fill in fields instead of maintaining a shell one-liner: the **Engine** (docker or podman), the **Name**, the **Mode**, **Exec into running** or **Start stopped**, an optional **Directory** inside the container, and **Needs sudo** if the engine needs it (that password goes to your OS credential store, like an SSH password). The app finds the container on its machine by name and starts it first if you picked **Start stopped**.\n\nOn a Linux machine, a Mac or a Windows machine, the session helper is placed in the container for the session and removed when the last session there ends, so nothing of the app stays in the container. The program (Claude Code or Codex) has to be installed in the container: the app installs nothing there. Claude runs *inside* the container, and ending the session ends that session\'s program in there -- another session sharing the container is left alone.\n\nAlready doing this with a hand-written command? The editor spots a docker-shaped one and offers a one-click **Convert**. It never rewrites it silently, and **After connecting** stays in **Startup**, under **More**: a config that runs in a container and has a command of its own there runs it on the machine first, as a step of its own, and the container opens only when the command ends with exit status 0.',
        focusHint: 'Edit config -- Machine, then Runs on: Container (machines only)',
      },
    },
  },

  {
    id: 'tip.codex-sessions',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 64,
    provider: 'codex',
    excludes: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Run OpenAI Codex sessions beside Claude',
        title: 'Codex Sessions',
        body: 'A saved config does not have to run Claude Code. Turn Codex on in **Settings, Accounts** and add a Codex account on the **Accounts** page, and the config editor lets a config pick the **Codex** tab instead of **Claude Code**, with the Codex account it runs under and that account\'s own sign-in.\n\nA Codex session opens as a tab and sits in the sidebar next to a Claude one, with the same notes and command buttons. **Tokenomics counts Codex too**, so the spend comparison is in one place rather than two, and the Transcripts page indexes Codex conversations as it does Claude\'s. The Agent Canvas, Vision and the push to the Browser pane work in Codex sessions too. On another machine, a Codex config runs through the session helper only (a preview), on a Linux or Windows machine you added (on a Mac it is taken but has not been tried), on its Codex account signed in on that machine (the Accounts page, the account\'s **Machines** row), or on that machine\'s own Codex sign-in for a config with no account.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
      },
    },
  },

  {
    id: 'tip.provider-switch',
    category: 'sessions',
    complexity: 'simple',
    priority: 58,
    variants: {
      primary: {
        shortText: 'Turn off an assistant you do not use',
        title: 'Claude Code and Codex, On or Off',
        body: 'The **Providers** card at the top of **Settings, Accounts** has a switch for Claude Code and one for Codex, and says whether each is installed and which version. When Claude Code or Codex is missing, or Codex is too old, its row lists the install or update commands, the publisher\'s own installer first, each with **Run it for me** and **Copy**. Run it for me checks again when the command ends; after a command you copied, press **Check again**.\n\nA provider that is off starts nowhere: its configs say why instead of launching, and a tab restored for it reads **Not started** until you turn it back on and **Restart** the tab. The tab and its conversation are kept.\n\nAt least one provider always stays on, and a provider cannot be turned off while anything of it is still running -- the row says how many things are using it.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Settings, Accounts -- the Providers card',
      },
    },
  },

  {
    // 2.1.3-beta.25: a Codex session on a Linux machine.
    id: 'tip.codex-on-machine',
    category: 'sessions',
    complexity: 'advanced',
    priority: 23,
    provider: 'codex',
    variants: {
      primary: {
        shortText: 'Run Codex on a Linux machine',
        title: 'Codex on a Linux Machine',
        body: 'A preview: add the Linux machine on the **Machines** page, install Codex there, and press **Check**. Sign a Codex account in there from the **Accounts** page: open the account, choose **Sign in on** the machine in its **Machines** row\'s menu, and approve the code in your browser. The sign-in stays on that machine.\n\nThen, in a saved config, pick the **Codex** tab, the **Machine** and the **Account** (or none, to use the machine\'s own Codex sign-in). Codex runs through the session helper, with its terminal, the Conductor\'s tools, its status line and account name, the Watchdog, and **Alt+V** and **Snap** for pictures.\n\nThe first session on each account there opens on Codex\'s own **Hooks need review** screen: choose **Trust all and continue**, or the attention mark and the status line stay off. If Codex then offers a newer model, **Try new model** moves the session to it and **Use existing model** keeps the model the config names.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Machines -- a Linux machine\'s bar, Check; the Accounts page -- an account\'s details, Machines',
      },
    },
  },

  {
    id: 'tip.codex-accounts-reviewer',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 60,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'More than one Codex account, and one for reviews',
        title: 'Codex Accounts and the Reviewer',
        body: 'You can add more than one Codex account on the **Accounts** page -- each one signs in inside its own folder, so sessions never mix identities.\n\n• **Default** -- what a new Codex session uses unless its config picks another\n• **Reviewer** -- what a Codex review uses. With none set, reviews use the default\n\nSet either from the menu on the account\'s line (**Make default**, **Make reviewer**).\n\nCodex accounts are always added here, in the app, each with its own sign-in.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: 'The Accounts page -- the menu on each account line',
      },
    },
  },

  {
    id: 'tip.review-switches',
    category: 'agents',
    complexity: 'intermediate',
    priority: 57,
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Ask the other assistant to review your work',
        title: 'Code Review, Both Ways',
        body: 'From a Claude session, ask for a **Codex review**; from a Codex session, ask for a **Claude review**. Each review is a separate, one-off, read-only reviewer in the session\'s project, on your reviewer account -- never one of your open sessions.\n\nEach direction has **its own switch** on the **Agent tools** page. When a review cannot run, its row says why in one word, and pointing at the switch says the whole reason.\n\nChanges there, or to the reviewer account on the Accounts page, apply to sessions started after them.',
        actionLabel: 'Open Agent tools',
        actionTarget: 'vision',
        focusHint: 'Sidebar -- Agent tools (the spanner)',
      },
    },
  },

  {
    id: 'tip.review-model-effort',
    category: 'agents',
    complexity: 'intermediate',
    priority: 55,
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Choose the model and effort of a review',
        title: 'Code Review: Model, Effort and What Ran',
        body: 'When you ask for a **Codex review** or a **Claude review**, you can say which **model** and which **effort** it runs on, for example a Codex review on a named model at high effort. A choice the reviewer does not offer is refused with the list of what it does, and nothing runs.\n\nEvery review ends with a line that names the **model** and the **effort** it ran on, and where each came from: **caller** (the asking session\'s choice), **default** or **environment**. Where nothing confirms a value, the line says **requested, not confirmed**.',
        actionLabel: 'Got it',
        focusHint: 'The last line of a review reply',
      },
    },
  },

  {
    id: 'tip.review-on-machine',
    category: 'agents',
    complexity: 'advanced',
    priority: 22,
    provider: 'claude',
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'A Codex review from a Linux x86-64 tab runs there',
        title: 'Code Review on the Machine',
        body: 'In a Claude Code tab through the session helper on a Linux machine (a preview), ask for a **Codex review** and it runs **on that machine**: the app reads the change there and starts Codex there, so the review is of the copy you are working on, not one on this computer.\n\nCodex must be installed and signed in on the machine, and the review uses that machine\'s own sign-in, not one of your Codex accounts. Press **Check** for the machine on the **Machines** page after you install it. Linux x86-64 machines only for now: an arm64 machine is not offered the review. The last line of the reply names the machine, the model and the effort.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Machines -- a Linux machine\'s bar, Check',
      },
    },
  },
  {
    // 2.1.3-beta.25 plan phase 4: the other way round.
    id: 'tip.codex-claude-review-on-machine',
    category: 'agents',
    complexity: 'advanced',
    priority: 22,
    provider: 'codex',
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'A Claude review from a Codex session on Linux runs there',
        title: 'Claude Review on the Machine',
        body: 'In a Codex session through the session helper on a Linux machine (a preview), ask for a **Claude review** and it runs **on that machine**: the app reads the change there and starts Claude Code there, read-only, so the review is of the copy you are working on, not one on this computer.\n\nClaude Code must be installed and signed in on the machine, and the review uses that machine\'s own Claude Code sign-in, not one of your Claude accounts. Press **Check** for the machine on the **Machines** page after you install it. Linux x86-64 machines only for now: an arm64 machine is not offered the review. The last line of the reply names the machine and the model.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Machines -- a Linux machine\'s bar, Check',
      },
    },
  },

  {
    id: 'tip.codex-restart-pick',
    category: 'sessions',
    complexity: 'simple',
    priority: 55,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Pick up an earlier Codex conversation',
        title: 'Restart a Codex Session',
        body: '**Restart** in a Codex session\'s status line, or in its card\'s right-click menu, carries on with the same conversation. It starts a new one if the session had none yet, or if its config has **New conversation each time**. Its warning offers **Pick a conversation**: with it on, Restart lists the session\'s recent conversations in the terminal, the project\'s git worktrees included: type a number to pick one, or **n** for a new one.\n\nOn another machine (a preview), **Pick a conversation** opens Codex\'s own list there instead, whether or not its machine keeps the session: Restart ends the one kept there first. A Claude Code session on a machine has the same choice.\n\nA session on a sign-in you confirm at each launch asks for that confirmation again on the way back up.',
        focusHint: 'Codex session status line -- Restart, then Pick a conversation in its warning',
      },
    },
  },

  {
    id: 'tip.codex-check-sign-in',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 52,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Is that Codex account still signed in?',
        title: 'Check Sign-in and Sign In Again',
        body: 'Each Codex account\'s details on the **Accounts** page (click its card) offer:\n\n• **Check sign-in** asks Codex right now and shows the answer there, such as **Checked: signed in**\n• **Sign in again** first asks which account you are signing in to, with nothing chosen: **The same account as before** signs it in again (close its sessions first), and **A different account** adds the sign-in as a new account. An account that is still signed in signs in inside a new folder and moves there only once that sign-in works, with its earlier conversations carried over, so a sign-in that fails or is cancelled leaves it as it was, and one as another ChatGPT account becomes a new account to name, or is refused when it is already another account here (for an account set up before this version, see Known issues in the Feature Guide)\n\nA check also notices when an account is now signed in a different way than before (an API key where it had a ChatGPT sign-in, for example), or as another ChatGPT account: its sign-in reads **Needs attention** (point at it for why), and nothing runs on it until you confirm it with **Still my account**, which cannot confirm a sign-in that is already another account here (see Known issues in the Feature Guide).\n\nFor the Codex sign-in already on this computer (chosen in 2.1.1-beta.2), run `codex login` in a terminal, then **Check sign-in**. **Sign in again** is not offered on it.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: 'The Accounts page -- a Codex account\'s details',
      },
    },
  },

  // P4.6 (row 58): a Codex account's own chatgpt.com sign-in in the app.
  {
    id: 'tip.codex-chatgpt-sign-in',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 51,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Sign a Codex account in to chatgpt.com, in the app',
        title: 'chatgpt.com for a Codex Account',
        body: 'A Codex account can be signed in to **chatgpt.com** inside the app, as a Claude account can be to claude.ai:\n\n\u2022 **Sign in**, in the Sign-in part of the account\'s details on the **Accounts** page, or **Sign in to chatgpt.com** in a Codex session\'s right-click menu, opens a sign-in window on that account\'s own browser storage\n\u2022 The window closes once the sign-in and your email are confirmed, and the line says who is signed in\n\u2022 The browser pane\'s start page in that account\'s Codex sessions offers **chatgpt.com**, and you can sign in there too\n\u2022 **Sign out** on that row clears it, and archiving the account clears it first. The account\'s own **Sign out of Codex** leaves it alone',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: 'The Accounts page -- a Codex account\'s details',
      },
    },
  },

  // P3.16 sweep: what PR 3 added that a user would not find alone -- the
  // identity editor behind an account row's chip (P3.2), Switch Account on a
  // Codex session (P3.6), and Codex's own Plan mode, Compact and model picker
  // from the app (P3.8).
  {
    id: 'tip.account-identity-editor',
    category: 'sessions',
    complexity: 'simple',
    priority: 50,
    variants: {
      primary: {
        shortText: 'Name, colour and link an account in its details',
        title: 'Name, Colour and Link an Account',
        body: 'On the **Accounts** page, click an account\'s line, Claude or Codex, to open its details in the right bar. Change its **Name** and **Colour** there: the colour follows the account onto its chips everywhere, and each colour says its name when you point at it.\n\n**Group and links** opens its editor: its **Group**, and **Link another account**, which ties it to another of your accounts, Claude or Codex, so both show one name, colour and group; **Unlink** undoes it.\n\nThe details\' **Running** part lists the tabs on the account, and when it cannot be made inactive or archived because tabs use it, the details name each one with **Go to**.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: 'The Accounts page -- an account\'s details, in the right bar',
      },
    },
  },

  {
    id: 'tip.codex-switch-account',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 54,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Move a Codex session to another Codex account',
        title: 'Switch a Codex Session\'s Account',
        body: 'With two or more Codex accounts, a running Codex session can move to another one and keep its conversation, as a Claude session can: click the **account pill** at the far left of its status line, or right-click the session and choose **Switch Account**.\n\nThe session restarts on that account, and the app copies the conversation into that account\'s folder and carries on in it. When the conversation cannot come along whole, its tab\'s toast says **Conversation not carried**; point at it for why, and for whether the session carries on from a copy already in that account or starts a new conversation. An account that is inactive, or signed in a different way or as another account, is greyed in the list.',
        focusHint: 'A Codex session\'s status line -- the account pill at the far left',
      },
    },
  },

  {
    id: 'tip.codex-plan-compact',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 53,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Plan mode, Compact, Model and Effort on Codex',
        title: 'Codex\'s Own Commands, From the App',
        body: 'A Codex config can start in **Plan mode**, a choice in the config\'s **Permissions** group: the session starts read-only and the app turns on Codex\'s own Plan mode once Codex is ready. If it cannot, a note says so: type **/plan**, or **/permissions** to change what Codex may do.\n\nOn a running Codex session, **Compact** on the status line types Codex\'s own **/compact**, and **Model** and **Effort** are menus: on Codex 0.164.0 or later a pick applies at once, and on an older Codex either opens Codex\'s own model and effort picker. **Compact** types only while Codex waits at an empty prompt; a **Model** or **Effort** pick goes in while Codex works too and counts from the next turn (in Codex\'s Plan mode it waits for the turn to end). Each says why when it cannot, and never types over what you are writing.\n\nThe **mode** beside them is what Codex may do right now, as its own record says, and a press changes it: on Codex 0.164.0 or later from the next message, on an older one in Codex\'s own **/permissions** menu.',
        focusHint: 'A Codex session -- Model, Effort and Compact, on its status strip',
      },
    },
  },

  // P3.15: Codex's own Windows sandbox (the VM run on 0.155.1 and 0.153.4).
  // 2.1.3-beta.35 (CXSB): the app chooses the sandbox for each launch (MXC,
  // an administrator sandbox already set up, else the non-admin one).
  {
    id: 'tip.codex-windows-sandbox',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 56,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'Codex on Windows: the app picks its sandbox',
        title: 'Codex Sandbox on Windows',
        body: 'On Windows the app picks Codex\'s sandbox for each session: **MXC** where Codex 0.162.0 or later passed the app\'s check on this computer, else the **administrator sandbox** already set up for that Codex account, else the **non-admin sandbox**, which needs no setup. Codex no longer asks how to set one up, and the app never starts a new administrator setup.\n\nOn the non-admin sandbox, the Codex versions read so far cannot write on their own: on **Standard** Codex asks before every edit, and on **Auto** edits fail.\n\nIf Codex still shows its sandbox setup, the tab\'s toast says **Sandbox setup** with **Stop**; if it failed, or MXC could not run a command (**Sandbox unavailable**), the toast offers **Restart**. A session that re-attached after the app restarted or updated shows **Sandbox unavailable** only once you restart that session.\n\nCodex\'s own **/setup-default-sandbox** is your choice to run: it asks for administrator permission, can take a long time on a large user folder, and gives Codex\'s sandbox accounts read access to most of your user folder. In **MXC**, a background process ends with its command: start a long-running server outside Codex.\n\nDo not run the app as administrator: Codex\'s sandbox stalls or fails in a session started from an app that runs elevated.',
      },
    },
  },

  {
    id: 'tip.hello-codex-replay',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 45,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Replay the Codex introduction',
        title: 'Hello Codex, Again',
        body: 'The five-page Codex introduction shows once, when you have said you use Codex and a Codex account you added in the app is signed in. To see it again, press **Show the Codex introduction**:\n\n• in the **Feature Guide**, under Integrations, on the Codex card\n• in **Settings, Accounts**, on the Codex row of the Providers card\n\nBoth appear once you have said you use Codex and a Codex account you added in the app is signed in.',
        actionLabel: 'Open the Feature Guide',
        actionTarget: 'help',
      },
    },
  },

  {
    id: 'tip.multi-account',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 68,
    provider: 'claude',
    excludes: ['accounts.switch-session-account'],
    variants: {
      primary: {
        shortText: 'Run more than one Claude account, session by session',
        title: 'Multi-Account',
        body: 'Each session runs as **one account**, and different sessions can run as different ones -- work on one, personal on another, a spare for when the first hits its weekly limit.\n\n**Right-click a session** and choose **Switch account**: the list of accounts opens; pick one to move the session to it. The footer strip shows every live account with its usage, one pill per person grouped by provider, so you can see which one has room before you choose.\n\nEach account keeps its own credentials, its own browser session and its own limits -- switching a session is not switching your whole app.\n\nA Codex session moves between your Codex accounts the same way, from the account pill on its status line or **Switch account** in its right-click menu, and keeps its conversation.\n\nAfter a restart, **Settings, Accounts, Resuming sessions** decides whether each session just comes back on its own account or asks first. After an app update where you chose **Keep running**, nothing is asked: each session keeps the account it was on. An update from 2.1.3-beta.27 or earlier still asks, once, as opening the app again does.\n\nA saved config remembers the account it last ran on, here and on each machine you added, and starts on it again, after **Don\'t open** or a crash too.',
        focusHint: 'Right-click a session in the sidebar -- Switch account opens the list of accounts',
      },
    },
  },

  {
    id: 'tip.resume-list-needs-node',
    category: 'sessions',
    complexity: 'simple',
    priority: 40,
    variants: {
      primary: {
        shortText: 'The resume list runs on Node.js',
        title: 'Where is the resume list?',
        body: 'A new session normally opens a list of your earlier conversations to pick from. That list runs on Node.js.\n\nWithout Node.js the session starts Claude Code or Codex directly instead, and nothing else changes. In a Claude Code session, type /resume to pick an earlier conversation, or install Node.js 22 or later. On Windows, restart the app after installing (or press Check again on the Claude Code row in Settings, Accounts when it shows one), then open a new session to get the list back.',
        actionLabel: 'Got it',
        focusHint: 'Open a new session -- the resume list appears first when Node.js is installed',
      },
    },
  },

  {
    id: 'tip.claude-powershell-profile',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 30,
    provider: 'claude',
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'Claude Code in your PowerShell profile is found too',
        title: 'Claude Code From Your PowerShell Profile',
        body: 'Set up Node.js with fnm or another version manager in your PowerShell profile? The app finds Claude Code there too.\n\nAfter you change the profile, restart the app so it looks again (or press **Check again** on the Claude Code row in **Settings, Accounts** when it shows one).',
      },
    },
  },

  {
    id: 'tip.remote-attention',
    category: 'sessions',
    complexity: 'simple',
    priority: 45,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'Remote sessions flash too',
        title: 'Remote Attention',
        body: 'A session on another machine lights the attention indicator when it is waiting on you, just like a local one: a Linux machine, a Mac or a Windows machine.\n\nThe signal comes through the session helper on the machine, so there is nothing to set up there. (A tab that says **Under tmux** has none until you end it and start it again.) It follows the **HTTP Hooks Gateway** switch in **Settings, Hooks**.',
      },
    },
  },

  {
    id: 'tip.account-strip-minimal',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 46,
    requires: ['accounts.switch-session-account'],
    variants: {
      primary: {
        shortText: 'Turn the account strip into traffic lights',
        title: 'A Minimal Account Strip',
        body: 'With several accounts live the footer strip gets busy. **Settings > Status Line > "Multi-account footer style"** turns the bars into dots: one for usage -- the worse of your time windows -- and one per model.\n\nGreen under 50%, amber from 50%, red from 90%: a dot turns amber where its bar turns yellow, and red where its bar turns red. The exact figures move into the tooltip.\n\nWhichever buckets you switched off above stay off here -- it is the same list, drawn smaller.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
      },
    },
  },

  {
    id: 'tip.feature-guide',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 62,
    variants: {
      primary: {
        shortText: 'The Feature Guide is the map of this app',
        title: 'Feature Guide',
        body: 'Tips arrive one at a time and in no particular order. The **Feature Guide** is the same material laid out properly: Getting started, Integrations, Admin & data and Productivity, each with what the feature is for rather than only where it lives.\n\nIt also carries **What\'s New**: every version\'s full notes, newest first. After an update you see a short summary of what is new since the version you came from, and every prerelease of a release shows that release\'s whole story; the full notes stay here, any time. A release can open with **warnings**, a risk or a step you must take; they come first, here and on that summary.\n\nWorth ten minutes on a quiet afternoon; most of what people ask Ask Conductor is answered there.',
        actionLabel: 'Open Feature Guide',
        actionTarget: 'help',
      },
    },
  },

  {
    id: 'tip.logs-page',
    category: 'advanced',
    complexity: 'simple',
    priority: 58,
    excludes: ['advanced.log-viewer'],
    variants: {
      primary: {
        shortText: 'Every conversation here is kept -- read it in Transcripts',
        title: 'Transcripts',
        body: 'Terminal scrollback is finite and a closed session takes its history with it. **Transcripts** (called Logs before 2.1.3) keeps each Claude Code and Codex conversation on this computer: what was asked, what was answered and which tools ran.\n\nUse it for the thing you saw twenty minutes ago and cannot scroll back to, for what a session did while you were in another tab, and for handing an exact error to someone else.\n\nGroup the list by Recent, Projects, Machines, Accounts or Dates, press / to search every conversation, and press a tick on the outline beside the open one to jump to that prompt. **Resume** opens the conversation in a tab again, and **Export** saves it as Markdown or JSON.\n\nIt stays on your machine and nothing is uploaded. A session on another machine is not read, and neither is a plain terminal.',
        actionLabel: 'Open Transcripts',
        actionTarget: 'logs',
      },
    },
  },

  // ── 2.1.3-beta.40, lane LOGS40: the Plain view of a conversation ─────────
  {
    id: 'tip.logs-plain-view',
    category: 'advanced',
    complexity: 'simple',
    priority: 54,
    requires: ['advanced.log-viewer'],
    variants: {
      primary: {
        shortText: 'Transcripts read as Chat or as Plain text -- switch beside More',
        title: 'Chat and Plain in Transcripts',
        body: 'An open conversation can be read two ways. **Chat** raises your prompts and folds the tool calls between messages. **Plain** is one line of text for each message: the time, who, and the words, with a tool call as its name and the start of its input, so a long conversation fits more of itself on the screen and reads like a plain text file.\n\nPress **Chat** or **Plain** beside **More** at the top of the conversation. The line you were reading stays at the top when you switch, the choice is kept, and the Transcripts pane of a session tab draws its conversation the same way.\n\nThe chips under the title, **Messages**, **Tools** and **Files**, list what the conversation ran and the files it edited, most first.',
        actionLabel: 'Open Transcripts',
        actionTarget: 'logs',
      },
    },
  },

  // ── beta.17: the one-row bar, canvas x-ray/zoom, the watchdog, GPU ──────
  // Added at the 2.1.0-beta.17 tips sweep (#377). Same rule as the block
  // above: gate only on ids this build records.

  {
    id: 'tip.command-bar-one-row',
    category: 'commands',
    complexity: 'simple',
    priority: 78,
    variants: {
      primary: {
        shortText: 'The command bar is one row now -- right-click it',
        title: 'The One-Row Command Bar',
        body: 'The command bar is **one row**: core tools on the left as icons, then your commands for All configs, then the ones for This config only -- and anything that does not fit folds into a **"N more" pill** at the end of its band instead of wrapping.\n\nThe bar is worth a right-click. **Right-click empty bar** for Add command… and Add section…; **right-click a command** to edit or move it (its dialog says where it runs); **right-click a core tool** to hide it from the row.\n\nHidden core tools come back from the bar\'s own right-click menu, **Show hidden tools**, and under **Settings > Custom Commands**, which also has **Show the command bar**. And **Ctrl+click** any command that takes arguments still opens the one-run arguments editor.',
        focusHint: 'The command bar above the terminal -- try a right-click',
      },
    },
  },

  {
    id: 'tip.canvas-xray-zoom',
    category: 'agents',
    complexity: 'intermediate',
    priority: 60,
    requires: ['canvas.opened'],
    variants: {
      primary: {
        shortText: 'X-Ray and zoom: inspect a render without disturbing it',
        title: 'Canvas X-Ray and Zoom',
        body: 'The pane\'s tool row has two groups, **X-RAY** and **ANNOTATE**.\n\n**X-Ray** decides what hovering does while you are reading the page. **On** outlines and labels the element under the pointer (the default). **Stealth** still identifies it -- the identity and box are read out in the panel -- but draws nothing on the page, so a hover-sensitive design stays undisturbed. **Off** makes the page behave like a normal browser tab. Clicking any X-Ray segment is also the way back to using the page when you have been drawing. Plan pages lock to Stealth: the flow itself is the picture, and boxes on top of it were noise.\n\n**Annotate** is **Sketch** (a toggle -- press it again to give the page back the pointer), **Tools** (hide the drawing tools without leaving Sketch) and **Region** (drag a rectangle to target an area).\n\n**Zoom** is **Ctrl+wheel** anywhere over the pane -- chrome, render or notes panel. The level shows in the header while you are zoomed and holds for as long as the pane is open, so a dense mockup can be read at 150% without asking the agent to render it bigger.',
        focusHint: 'Canvas pane tool row -- the X-RAY and ANNOTATE groups, and the zoom readout',
      },
    },
  },

  {
    id: 'tip.session-watchdog',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 63,
    variants: {
      primary: {
        shortText: 'Auto-resume sessions after a rate limit resets',
        title: 'Session Watchdog',
        body: 'Hit a usage limit at 4pm and the session just sits there until you notice. The **Session Watchdog** notices for you: it reads the limit banner, waits out the reset time, and types the retry itself -- so an overnight session picks itself back up instead of losing the hours.\n\nIt is careful about WHEN it types. Nothing is sent while a permission prompt or picker is open, or while your own unsubmitted draft is in the input box -- the retry defers rather than corrupting either. On API overload errors it waits longer before each retry, from 30 seconds up to 5 minutes, and gives up after two hours of waiting in all.\n\n**Off by default.** Turn it on under **Settings > General > Session Watchdog**, where you can also change the retry message. Works for Claude sessions whether they run locally or over SSH, and for Codex sessions on this computer: the one switch covers both. On a remote session it only ever types when Claude\'s own prompt is on screen, never into a shell or an auth prompt; on a Codex session, only into Codex\'s empty input box.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
      },
    },
  },

  {
    id: 'tip.gpu-rendering',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 35,
    variants: {
      primary: {
        shortText: 'Terminals draw on the GPU now -- Ctrl+Alt+G if glyphs vanish',
        title: 'GPU Terminal Rendering',
        body: 'Terminals are drawn on the **GPU** by default now -- noticeably faster with several busy sessions on screen.\n\nEvery terminal shares one cache of character images. When one session rebuilds that cache, the others redraw themselves the way they would after a window resize, so text no longer drops out of background terminals.\n\nIf you ever DO see characters go missing while backgrounds stay: press **Ctrl+Alt+G** to save a diagnostic (event log plus screenshot) worth attaching to a bug report, and flip **Settings > General > Terminal > GPU rendering** off to fall back to the plain renderer. The change takes effect the next time a terminal is shown -- a tab switch is enough.',
      },
    },
  },

  {
    id: 'tip.account-usage-reuse',
    category: 'tokenomics',
    complexity: 'simple',
    priority: 40,
    variants: {
      primary: {
        shortText: 'The Accounts page reuses what your sessions already know',
        title: 'Account Usage, Without the Extra Calls',
        body: 'The **Accounts** page (Accounts on the left rail) shows the 5-hour and weekly limits of every account. Opening it sends no request to Anthropic: an account a **Claude Code session** is open on shows the figures that session reports on its status line, live, the primary account included, and an idle account shows its last reading, with a limit whose reset has passed saying **No reading since reset** and the age of that reading, never 0%; **Refresh** on it reads that one account now. A slow background check reads the usage of idle accounts still signed in, one request at a time, at least 10 minutes apart and each account at most every 3 hours, and waits out any rate limit with a countdown under the page\'s contexts. Each card is one pie of the week used, with its share beside it (53%, for example): green under 50%, yellow from 50%, red from 90%, and a red **5h** mark beside it when the 5-hour window is used up and the week is not; its details show each limit as a pie with the hours to its reset (the 5-hour one only while it is the blocker). The cards are grouped **In use**, **Available** (most room first) and **Not usable now**.\n\nThe app never renews a sign-in itself: Claude Code renews it when you next open a session on the account. Until then an idle account whose sign-in has lapsed is not checked: its figures are marked **~**, and its details say **Last reading**, how long ago, and **estimate**.\n\nThe status line does not carry paid credits (extra usage), so an account in use shows the credits from its last check, marked with their age.\n\n**Codex accounts** show an open session\'s figures first. For an account signed in with ChatGPT and no session open, the same background check asks Codex to run its own usage check in that account\'s folder, and opening the page asks for nothing; otherwise its line shows the last reading from its latest session, marked **As of**. A Codex account on paid credits shows its credits in its details, in Codex credits (a count, not money).\n\nA **Claude Code** account renews its sign-in when you open a session on it. An account says **Sign in again**, and why, only when the sign-in is missing, expired or revoked, or is the wrong account.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
      },
    },
  },

  {
    // Lane 1.2 of the Accounts page (2.1.3-beta.27): what Settings, Accounts' rows
    // did is on an account's line.
    id: 'tip.accounts-page-line',
    category: 'sessions',
    complexity: 'simple',
    priority: 45,
    variants: {
      primary: {
        shortText: 'Click an account\'s card for its details',
        title: 'The Accounts Page',
        body: 'The **Accounts** page shows each account as a card, grouped **In use**, **Available** and **Not usable now**, and in each group in the order of its week. A card has its sessions, one pie of its week with the share used beside it (a red **5h** mark only while the 5-hour window is used up and the week is not), the hours to its reset (**Resets 100 h**) and its sign-in.\n\n**Click a card** for its details in the right bar: its name and colour, the **Active** switch, **Group and links**, its usage, how it signs in, with **Sign in again**, its claude.ai or chatgpt.com sign-in, the **Machines** it is signed in on, the tabs **Running** on it, and **Throwaway**. **Right-click a card** (or press **Shift+F10** on it) for **Open details**, **Rename**, **Make active** or **Make inactive**, and **Mark as throwaway**. **Escape** closes the bar.\n\nThe **...** menu in the details holds the rest: **Sign in again**, **Make reviewer** and **Remove** on a Claude Code account; **Make default**, **Make reviewer**, **Sign out of Codex** and, once it is inactive, **Archive** on a Codex account.\n\n**Settings, Accounts** keeps what is not about one account: the assistants\' switches, archived accounts and setups that did not finish.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
      },
    },
  },

  {
    // 2.1.3-beta.31: saved views on the Accounts dashboard.
    id: 'tip.accounts-saved-views',
    category: 'sessions',
    complexity: 'simple',
    priority: 44,
    variants: {
      primary: {
        shortText: 'Save a view of your accounts',
        title: 'Saved Views of Your Accounts',
        body: 'Above the list on the **Accounts** page, **Availability** shows the accounts in use and the ones available (turn on **Hide in use** to see only the free ones), and **All** shows every account. While you have accounts of both, the chips **Claude** and **Codex** list only that assistant\'s; press the pressed one again for both.\n\n**New view** keeps a list of your own: give it a name and rules, such as **Weekly left**, **Provider**, **Throwaway** or **Expires within**, then **Save view**. It sits beside Availability and All. Press a view that is showing again to change it, or to **Delete view**.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
      },
    },
  },

  {
    // 2.1.3-beta.31: throwaway accounts.
    id: 'tip.accounts-throwaway',
    category: 'sessions',
    complexity: 'simple',
    priority: 43,
    variants: {
      primary: {
        shortText: 'Mark an account that drops to the free plan',
        title: 'Throwaway Accounts',
        body: 'An account you only pay for until a day, a trial or a month you will not renew, can be marked **throwaway**: right-click its card on the **Accounts** page and choose **Mark as throwaway**, then enter **the date it drops to the free plan** in its details. The app cannot detect that day, so it asks you.\n\nFrom 7 days out its card counts the days left, such as **5d left**, and on the day it says **Free plan** and becomes inactive (never the primary or your last active account; a running session runs on); make it active again in its details and it stays active. A saved view with the **Throwaway** or **Expires within** rule lists them together.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
      },
    },
  },

  {
    id: 'tip.config-edit-guard',
    category: 'sessions',
    complexity: 'simple',
    priority: 38,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'Editing a running SSH config warns you first',
        title: 'Edit a Config While It Runs',
        body: 'Opening the editor for an SSH config that has a **live** or **left-running** session shows a short warning first: it lists what is affected, reminds you that changes apply on the **next launch** rather than to the running session, and that changing **where it connects** (host, port, user, path or container) can break resuming the one you left running.\n\nIt never blocks -- Cancel, or **Edit anyway**. If you do move a config, the session you left on the old host shows as retargeted in Left running, with Remove as its only action and the command to end it where it really is.',
        focusHint: 'Sidebar -- Edit, under More on a saved SSH config row or in its right-click menu',
      },
    },
  },

  {
    id: 'tip.transparency.network-activity',
    category: 'transparency',
    complexity: 'intermediate',
    priority: 14,
    variants: {
      primary: {
        shortText: 'What the app sends over the network',
        title: 'Network Activity',
        body: 'In the interest of transparency, here\'s every network call the app makes:\n\n• **Rate limits** (`api.anthropic.com/api/oauth/usage`) -- at most once every 5 minutes for each account, only when statusline is enabled, and none while the app waits out a rate limit. Uses YOUR Claude OAuth token (read from `~/.claude/.credentials.json`).\n\n• **Idle account check** (`api.anthropic.com/api/oauth/usage`) -- only in the app\'s slow background check of Claude Code accounts no session is open on and whose sign-in is still valid: one request at a time, at least 10 minutes apart, each account at most once every 3 hours, and none while Anthropic is rate limiting it. The app itself never renews a sign-in. Opening the Accounts page sends nothing to Anthropic.\n\n• **Update check** (`api.github.com`) -- asks GitHub\'s public address for new releases, with no sign-in: when the app starts, every 30 minutes, when you come back to its window, and when you press Check for Updates. When you install an update, it is downloaded from GitHub (`github.com`). The optional GitHub integration talks to GitHub too, when you use it.\n\n• **Model pricing** (`raw.githubusercontent.com/BerriAI/litellm`) -- once per 24 hours, to get current Claude and Codex model pricing for cost calculations. Cached locally.\n\n\u2022 **Model list** (`raw.githubusercontent.com`, the project\'s model-data branch) -- once at start-up, in the background, to pick up new models and corrected labels and prices, with no sign-in. The app keeps the last good copy and falls back to the list that shipped with it.\n\n• **Service status** (`status.claude.com` while Claude Code is on, `status.openai.com` while Codex is on) -- the public status pages behind the title bar\'s status pills.\n\n\u2022 **Sentinel** (off by default) -- while it is on, Anthropic\'s public list of Claude models (`platform.claude.com`), Claude Code\'s public changelog (`raw.githubusercontent.com`) and Codex\'s public release notes (`api.github.com`), read without any sign-in. Its analysis of a new version is a run of the assistant you use, on the account chosen for it.\n\n\u2022 **Codex usage check** (`chatgpt.com`, and with some Codex versions OpenAI\'s content storage) -- only in the app\'s slow background check of idle accounts, at most once every 3 hours for each: for a Codex account you added, signed in with ChatGPT, with no session or review on it, Codex checks that account\'s usage, with its own sign-in. Opening the Accounts page sends nothing.\n\n\u2022 **chatgpt.com sign-in** (`chatgpt.com`, and the sign-in pages it sends you to) -- only when you sign a Codex account in to chatgpt.com in the app, or open chatgpt.com in its browser pane, with that account\'s own sign-in in its own browser storage here. Nothing is copied from your own browser.\n\n• **claude.ai** -- only when you sign an account in to claude.ai in the app, or open its page there, with that account\'s own sign-in.\n\n• **Your machines** -- SSH to each machine you add, and one ping to it when it stops answering.\n\n• **Vision MCP server** -- listens on `127.0.0.1:19333` only. Localhost-only, never exposed to the network.\n\n**The app sends NO telemetry, analytics, or usage data.**',
      },
    },
  },

  {
    id: 'tip.terminal-only-ssh',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 36,
    variants: {
      primary: {
        shortText: 'A Terminal only tab runs its command first',
        title: 'Terminal Only Over SSH',
        body: 'A **Terminal only** config over SSH is a plain terminal, so the app never offers to start an assistant in it. It goes through the session helper on its machine, in the config\'s folder there (your home folder when that folder is not on the machine). Its **After connecting** command, if it has one, runs first in the machine\'s login shell, before any prompt, so nothing is typed and nothing is asked, and you are at your shell when it ends (detach, say) or when you stop it with **Ctrl-C**. A **Claude Code** or **Codex** config\'s command goes the same way, as a step before the assistant: it runs first, in your home folder, and the assistant then starts in the session\'s folder with what the command exported. If it fails or you stop it, the tab says why and leaves you at your shell there instead (end a command that can fail for a harmless reason with **; true**). A command that ends in a shell of your own user on that machine (**nix develop**, **nix-shell**, **poetry shell**, **pipenv shell**, **scl enable**, a plain **bash**, **zsh** or **sh**) has the assistant start inside that shell; there, a command that fails or is stopped ends the tab with its status instead. A command that opens any other shell (**su**, **sudo -i**, **ssh**, a tmux attach), or a shell it can skip (after **||**, or after a test with **&&**), starts nothing, and the tab says **Opens a shell**, with **Edit config**. The **partner terminal** beside any SSH tab goes through it too, on the machine itself, and opens in the session\'s folder straight away.\n\nQuitting follows the same rule. The app types **the assistant\'s exit keys** only into sessions where it started the assistant itself. Terminal only tabs, partner terminals and tabs you drove by hand are closed with nothing typed, so a tmux session you attached to keeps running.',
        focusHint: 'Edit config -- More, Startup, After connecting (a Terminal only SSH config)',
      },
    },
  },

  {
    // 2.1.3-beta.26 (ADR-030 parity row Containers and sudo).
    id: 'tip.remote-sudo-and-containers',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 30,
    variants: {
      primary: {
        shortText: 'Saved sudo passwords work through the session helper',
        title: 'Sudo and Containers Through the Session Helper',
        body: 'In a tab through the session helper (a preview), a sudo a config\'s **After connecting** command calls by that name is answered with the config\'s saved **Sudo password** through the helper: the app gives it once each time the tab starts, over the session\'s own connection, and it is never typed into the terminal or shown. A sudo that asks again (after a wrong saved password, say) asks in the terminal. With no saved sudo password, sudo asks in the terminal as before. On a Mac, a saved sudo password has not been tried yet.\n\nA config whose **Runs on** is **Container** goes through the helper too, on a Linux machine, a Mac or a Windows machine: the app places the helper in the container and the program starts there (**Needs sudo** is answered with the same saved password, read by the machine\'s sudo and never passed into the container). A config with a command of its own in **After connecting** beside its Runs on runs it on the machine first, as a step of its own; the container opens only when it ends with exit status 0, and a failed command says **Command failed**, with **Retry**. A sudo in that command asks in the terminal. When the container\'s shell ends, the tab ends. A container that is not running says **Stopped**, with **Retry**. A container on a Windows machine has no sudo: its engine runs as the account runs it, and a Windows container says **Not supported**.\n\nA config whose command runs its sudo another way (inside a script, or as **/usr/bin/sudo**) goes through the helper all the same, and that sudo asks in the terminal: the tab says **Sudo asks in terminal**. **su**, **doas** and a sudo you type later ask in the terminal.',
        focusHint: 'Edit config -- More, Secrets, Sudo password; More, Startup, After connecting (an SSH config)',
      },
    },
  },

  {
    id: 'tip.services-panel',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 26,
    variants: {
      primary: {
        shortText: 'Services shows what runs in the background',
        title: 'The Services Overlay',
        body: '**Services**, beside Sentinel in the title bar\'s first group, is a dot for the app\'s background services, with a word when one is needed. When the bar is folded, Services slides out only for Down, Degraded, Fallback, Not answering or Slow, and otherwise it is in the **Statuses** list. Click it, or press **Services** in that list, for the overlay: **one card for each machine**, This computer first, with everything that runs there. This computer\'s card has the app, its session helper, your sessions and a row each for the **Hooks gateway**, **Transcripts**, **Tokenomics**, the **Watchdog** and the **MCP server**; a machine you added has its session helper and its sessions. The CPU and memory are read once, as the page opens.\n\nA machine you added that is unreachable shows in the title bar, with its session and **Reconnect**, only while a tab is open on it or a session you left running waits for it; the overlay shows which card. A card\'s menu has **Open machine**, which shows that machine on the Machines page. **Simple** or **Advanced** stays as you left it; Advanced opens each card (the app\'s main, window and GPU, each helper\'s last half hour and each session) and ends This computer\'s with **This week**, how many freezes and for how long; what the services did is in the app log (**Open logs folder**, at the top of the overlay).\n\nA service that could not start says why (for example **Port 19333 is in use**), and the **MCP server** has **Relaunch**, which starts it again without restarting the app. Its menu has **Start browser** and **Stop browser** for Vision\'s browser, and Advanced shows its **Port**, **Up** and **Restarts**.',
        focusHint: 'Title bar -- Services, in the first group',
      },
    },
  },

  {
    id: 'tip.title-bar-statuses',
    category: 'transparency',
    complexity: 'intermediate',
    priority: 44,
    variants: {
      primary: {
        shortText: 'One button holds the title bar\'s statuses',
        title: 'The Statuses Button',
        body: 'The **Statuses** button, just left of the theme toggle, holds the title bar\'s statuses: the app\'s own, and each assistant you use. Open it for a row and a **pin** on each; **Escape** closes it.\n\nA pinned group stays on the bar. A group that is not pinned is folded away, and one of its parts **slides out** beside the button only when it has news, and goes back when the news clears, never as a toast. The button\'s dot is the worst state that is not already on the bar. An update keeps every group pinned and a new install starts with none; the **Title bar statuses** setup page asks once, and **Settings**, **General**, **Defaults** has the same choice under **Theme**.',
        focusHint: 'Title bar -- the Statuses button, left of the theme toggle',
      },
    },
  },

  {
    id: 'tip.machines-page',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 24,
    // Gone once the page has been opened (a tab is the way to find it again).
    excludes: ['machines.machines-page'],
    variants: {
      primary: {
        shortText: 'The Machines page shows your machines and what they run',
        title: 'The Machines Page',
        body: 'The **Machines** page shows **This computer** and each machine you added as a card: its system, its state, the **VMs and containers** on it, its sessions and how many accounts are signed in there. Press a card for its bar on the right. **All**, **Reachable**, **Needs Check** and **Unreachable** choose which machines are listed.\n\nThis computer\'s card says what its **session helper** is doing: off, not installed, starting, ready or failed. Its bar lists, under **Running**, the terminals and sessions on this computer (each open tab, and what the helper holds that no tab shows), each with the account it runs on, or **Terminal** or **Partner terminal** for a terminal on none, and a dot that says, when you point at it, first whether a tab shows it, **In a tab** or **No tab**. **In a tab, detached** is one a tab shows that waits for the app, **No tab, attached** is one the app is attached to that no tab shows, and plain **No tab** is one an earlier run left behind. A row\'s menu has **Go to tab**, **Re-attach** and **End**, where each applies (a tab the helper does not hold has **Go to tab** and **End**), and **End** asks first. **Software** has the helper\'s version and its **self-test**, with **Run self-test**.\n\nIts first switch, **Settings, General, Plain terminals through the session helper**, is a preview and **off by default**: Terminal only tabs and partner terminals on this computer then keep running if the app crashes on Windows, and come back in their tabs when you open it again within two minutes and resume your sessions. Its second switch, **Claude Code and Codex sessions through the session helper** (on by default from 2.1.3-beta.38), runs those sessions inside it too, and the page lists them, each with its account and **End**. The page reads when you open it, when you switch back to its tab, when you press **Refresh** and after each action.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Left rail -- the Machines icon, beside Tokenomics',
      },
    },
  },

  {
    id: 'tip.agent-sessions-helper',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 23,
    variants: {
      primary: {
        shortText: 'Claude Code and Codex sessions run in the session helper',
        title: 'Sessions Through the Session Helper',
        body: '**On by default** from 2.1.3-beta.38: **Settings, General, Terminal, Claude Code and Codex sessions through the session helper** starts each Claude Code or Codex session on this computer inside the **session helper**, launched exactly as before. Turn it off there, and an off stays off. The **Machines** page lists them under their tab names, each with its account and **End**.\n\nOn Windows such a session outlives a crash: it waits 30 minutes for the app, and when you open it again the tab comes back on the same running session. On a Mac or Linux it is ended after a crash and its tab resumes the conversation. It does keep running if the app only freezes for a while, and each tab shows it again once the app answers. If a tab\'s session was lost all the same, the tab starts it again by itself, at most once a minute, with nothing said, and a Claude Code tab resumes its conversation. Lost again within that minute, it is not restarted: its status line says **Disconnected**, with **Reconnect**. On Windows, ending one also ends every program it started, even one in a window of its own. SSH sessions are not affected, and Terminal only tabs and partner terminals have their own switch just above it.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Settings -- General, under Terminal',
      },
    },
  },

  {
    id: 'tip.remote-sessions-helper',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 22,
    variants: {
      primary: {
        shortText: 'Run a Claude Code or Codex SSH tab through the helper',
        title: 'Remote Sessions Through the Session Helper',
        body: 'A preview with no setting: every Claude Code SSH tab runs through the session helper on its machine; a saved shape it cannot run starts nothing and says why (below). On the **Machines** page press **Add a machine** (a Linux machine, a Mac or a Windows machine, x86-64 or arm64) and give its address, user and port, **Key file** or **Saved password**, and a name, or **Fill from config** from a saved SSH config. With **Key file**, type a key\'s path or **Browse** for it; left empty, your own SSH keys are used. With **Saved password**, type the password, or leave it empty and ssh asks the first time it connects; the app keeps it in its credential store. A config that keeps a password signs in with it too (the app answers ssh\'s own password prompt for that machine; its host key must be known here first, and **Add a machine** accepts it at the machine\'s first connection). A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for in a dialog when you press Add, Check or Remove or open a tab there; tick **Keep** and a reconnect uses it for the rest of the run. A Claude Code tab on a config for that machine then starts with nothing typed into the host\'s shell (a Codex config runs there too, through the helper only), and comes back after a dropped connection with what you missed. An **SSH Persistent** tab is kept there until you end it: choose **Leave running** when you close it, or quit, and it comes back where it was; the **Machines** page lists it, with **End**. Where the machine\'s bar reads **Off** for SSH Persistent, under **Connection** (a Linux machine whose logind ends your processes when you log out, or a Windows machine that ends a session when its connection closes), such a tab still goes through the helper, ends with its tab or its connection, and its next start carries on with its conversation.\n\nIts **status line**, **hooks** and the **Conductor\'s tools** (the Agent Canvas, the browser, and image paste and Snap) go through the helper too. Its status line names your account there. When this computer holds that account, the **Accounts** page counts it **In use**, with the 5-hour and weekly figures the tab reports, and the tab shows the reading this computer holds of it (otherwise it says **not available**). A **Terminal only** tab and the **partner terminal** go through the helper too, as plain terminals that end when you close them. A tab whose machine is not added starts nothing and says **Needs helper**, with **Install**, which opens **Add a machine** filled from its config; a saved shape the helper cannot run (a command that opens a shell as another user or on another machine, a password sign-in the app cannot run) starts nothing and says its state: **Opens a shell**, **No password sign-in** or **Update ssh** (see Known issues in the Feature Guide).\n\nEach machine is named after itself; press the pencil on its card to give it your own name. Its card leads with the mark of its system (Ubuntu, Rocky Linux, Debian, Fedora, a Raspberry Pi, the Linux penguin, a plain laptop outline for a Mac, or the Windows mark), and its bar says when it was last seen, or that it is **Unreachable**.\n\nAfter an app update, the helper on each machine updates itself when a tab next starts there, the tab\'s screen held back while its status line says **Updating helper**; **Check** does the same. Either one removes the earlier copies of the helper there that no session there still uses, and the files of ended sessions.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Machines -- Other machines, Add a machine',
      },
    },
  },

  {
    // 2.1.3-beta.29 (plan section 7.6, L6.3): adding a Mac.
    id: 'tip.remote-add-mac',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 22,
    variants: {
      primary: {
        shortText: 'Add a Mac on the Machines page',
        title: 'Add a Mac as a Machine',
        body: 'For remote sessions through the session helper (a preview), the **Machines** page adds a Mac, Apple silicon or Intel, the way it adds a Linux machine. Turn on **Remote Login** on the Mac (System Settings, General, Sharing), then press **Add a machine** and give its address, user and sign-in, or **Fill from config** from a saved SSH config. Its card shows a plain laptop outline and the macOS version, and its Claude Code tabs, Terminal only tabs and partner terminals then run through the session helper there.\n\nThe app finds Claude Code and Codex on the PATH of your login shell on the Mac. Their own installers can put them in `.local/bin` in your home folder without adding that folder to PATH, so add `export PATH="$HOME/.local/bin:$PATH"` to `.zprofile` there (with the folder the CLI is in, if it is another one), then press **Check**. Keep projects outside **Documents**, **Desktop**, **Downloads** and iCloud Drive: macOS keeps programs started over SSH out of those folders. Image paste and Snap work there while someone is signed in at the Mac\'s own screen. Code reviews are not available on a Mac yet, and signing a Claude Code account in there has not been tried with a real account (see Known issues in the Feature Guide).',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Machines -- Other machines, a Mac\'s card',
      },
    },
  },

  {
    // 2.1.3-beta.30 (plan section 7, L9): adding a Windows machine.
    id: 'tip.remote-add-windows',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 22,
    variants: {
      primary: {
        shortText: 'Add a Windows machine on the Machines page',
        title: 'Add a Windows Machine',
        body: 'For remote sessions through the session helper (a preview), the **Machines** page adds a Windows machine, x64 or Arm64, running Windows 10 version 1809, Windows Server 2019 or later. Turn on the machine\'s **OpenSSH Server** (an optional feature of Windows), then press **Add a machine** and give its address, user and sign-in, or **Fill from config** from a saved SSH config: it looks at the machine first, so it knows a Windows machine before it asks, and its **Details** name the Windows files before anything is sent. Three files go into a private folder in your local application data there, put there with PowerShell commands, so nothing is typed into its shell, and Git for Windows is not needed.\n\nIts card shows the Windows mark, and its bar its **SSH shell** (cmd.exe, Windows PowerShell, PowerShell 7 or Git Bash) and whether SSH Persistent tabs are kept there. Give a session\'s folder there as a drive path, or under your home folder, as in `~/My Work`. To sign an account in there, reach the machine with its saved password, not a key: a key sign-in cannot unlock Windows\' data protection there, so a CLI that keeps its sign-in that way cannot sign in. Code reviews are not available on a Windows machine yet (see Known issues in the Feature Guide).',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Machines -- Other machines, a Windows machine\'s card',
      },
    },
  },

  {
    // Restart Claude Code (or Codex) on its machine, from a tab through the helper.
    id: 'tip.restart-on-machine',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 23,
    variants: {
      primary: {
        shortText: 'Apply a CLI update, here or on another machine',
        title: 'Restart to Update',
        body: '**Restart**, at the right of every session\'s status line, ends Claude Code or Codex where it runs and starts it again on the same conversation (a new one if its config has **New conversation each time**), with the tab\'s account, folder and partner terminal kept. A session card\'s right-click menu has the same **Restart**. When an update is waiting it says so beside it, and installs it first, where the session runs: on this computer, or on its machine through the session helper (a preview).\n\nEvery press opens a short warning first. **Tell session** asks a busy session to wrap up; nothing restarts until you press **Restart**.\n\nA tab whose machine keeps its session also has **Reconnect**, which attaches to that session again, as it runs. If the link to that machine drops, the app goes on trying it by itself and the tab says where it waits (**Reconnecting**, **Unreachable** or **Needs Check**): **Reconnect** attaches it again and never starts a program, and Restart is for a session that ended (the tab says **Ended**).',
        focusHint: 'Any session -- Restart, at the right of its status line',
      },
    },
  },

  {
    id: 'tip.remote-account-sign-in',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 22,
    variants: {
      primary: {
        shortText: 'Sign an account in on another machine',
        title: 'Accounts on a Machine',
        body: 'With a machine added on the **Machines** page, sign an account in there from the **Accounts** page: open the account, then choose **Sign in on** the machine in its **Machines** row\'s menu. A tab on the machine runs that assistant\'s own sign-in: Claude Code\'s, which you approve as you would here, or Codex\'s device sign-in, which shows a code to enter in your browser. It closes itself once the machine reads the account as signed in. The sign-in stays **on that machine**, in a folder of its own for the account that only your user there can read. Nothing is copied from this computer.\n\nThe **Machines** row counts the machines an account is signed in on. On the **Machines** page a machine\'s bar lists the accounts signed in there, with **Sign out**, and **Remove** signs them out first. A tab through the helper then starts on its config\'s account (a Codex config with no account, on the machine\'s own Codex sign-in). If that account is not signed in there, a notice offers to sign in on the machine, use another account, or cancel.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: 'The Accounts page -- an account\'s details, Machines',
      },
    },
  },

  {
    id: 'tip.switch-account-helper-tab',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 22,
    variants: {
      primary: {
        shortText: 'Switch Account works on a helper tab too',
        title: 'Switch Account on a Machine',
        body: 'A Claude Code tab or a Codex session on a machine you added has **Switch Account**, as a local tab does: right-click the session in the sidebar, or press the account at the left of its status line. The list shows every account (a Codex session lists its Codex accounts), with **Sign in** beside one that is not signed in **on that machine**. Pick one and the conversation carries on under the new account, because every account\'s folder there shares its conversations.\n\nA Terminal only tab has no account to switch.',
        actionLabel: 'Got it',
        focusHint: 'Right-click a Claude Code or Codex session on another machine -- Switch Account',
      },
    },
  },

  {
    id: 'tip.update-keeps-terminals',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 22,
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'Keep running at an update keeps held terminals running',
        title: 'Terminals That Live Through an Update',
        body: 'With **Plain terminals through the session helper** on (**Settings, General, Terminal**; a preview, off by default), choose **Keep running** when the app asks before an update. The terminals the session helper holds keep running, and the new version shows each one again in its tab, with what it printed meanwhile, up to the last 2 MiB.\n\nFinish the installer within **two minutes**: a held terminal waits that long for the new version, counted from when the old one closed. **Close all** ends them instead. With **Claude Code and Codex sessions through the session helper** on as well, a Claude Code or Codex session is kept too, and waits **30 minutes** for the new version: the new version reopens your tabs by itself, with nothing asked, once the pages that decide how a session starts are done (the release notes come after the sessions are back), and each tab shows the same session, on the same account, with no resume, however long those pages stay open. An update from 2.1.3-beta.27 or earlier still asks, once, as opening the app again does.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Settings -- General, under Terminal',
      },
    },
  },

  {
    // 2.1.3-beta.37 lane TRAY37: the session helper's icon in the
    // notification area, which a user would not look for on their own.
    id: 'tip.helper-tray',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 24,
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'The tray icon says what became of your sessions',
        title: 'The Session Helper\'s Tray Icon',
        body: 'With either session helper setting on (**Settings, General, Terminal**; Claude Code and Codex sessions are on by default), an **AI Code Conductor** icon sits in the notification area by the clock, and it stays when the app stops answering or closes. Windows may put it behind the arrow there at first; the first time, a quiet Windows notification from it says **Sessions are kept here**.\n\n• **Green**: the app is running\n• **Amber**: the app is not answering, or sessions are held and the app is closed. A held Claude Code or Codex session waits 30 minutes for the app: open it before then and its tab takes the session back\n• **Red**: the first held session ends within 5 minutes\n\nWhen the app closes or stops answering, a notice at the lower right says so once, without taking the keyboard: **Open app** starts the app, **Close** hides it. When it stops answering, the notice asks you to give it a minute before ending it. Click or right-click the icon for **Open AI Code Conductor**, and **End all sessions**, which asks first. Plain terminals are neither counted nor ended there.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'The notification area, by the clock',
      },
    },
  },

  {
    // 2.1.3-beta.37 (the sign-in guard): a sign-in link opens in a private
    // window of the default browser.
    id: 'tip.sign-in-private-window',
    category: 'security',
    complexity: 'simple',
    priority: 41,
    variants: {
      primary: {
        shortText: 'Sign-in links open in a private window',
        title: 'Signing In Through a Private Window',
        body: 'A sign-in link the app opens for you goes to a **private window** of your default browser, so the sign-in does not start from the account your browser is already signed in as: an incognito window in Chrome, Chromium or Brave, an InPrivate window in Edge, a private window in Firefox.\n\nTwo sign-ins open elsewhere. In a sign-in tab on another machine, a Claude account\'s own sign-in link opens in that account\'s own window in the app, when this computer holds the account and it does not sign in with SSO. A Codex browser sign-in on this computer opens your normal browser on Windows and macOS, because Codex opens it itself; the device sign-in\'s address, clicked in **Accounts**, opens in a private window.\n\nPrivate windows of one browser share one session while any of them is open, so **close the others first**. Where no private window can open, the link opens in your normal browser and the tab or dialog says **Normal window**; point at it for why.',
        focusHint: 'A sign-in tab, or a sign-in on the Accounts page',
      },
    },
  },

  {
    id: 'tip.removing-the-app',
    category: 'advanced',
    complexity: 'simple',
    priority: 20,
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'Uninstalling asks whether to keep your data',
        title: 'Removing the App',
        body: 'The Windows uninstaller\'s second page, **Your data**, names your data and resources folders and asks you to choose.\n\n**Keep them.** Reinstall later and pick up where you left off. This is the default.\n\n**Remove them.** Deletes what AI Code Conductor made in these folders. Accounts you added in the app will need signing in again. Nothing else in these folders is touched, and your Claude Code, Codex and SSH folders are never touched.\n\nEvery uninstall also removes the updates the app downloaded and the in-app browser\'s temporary files. A silent uninstall keeps your data unless it is given `--delete-app-data`, and an update never removes anything.',
        actionLabel: 'Got it',
        focusHint: 'Windows Settings -- Apps, then Uninstall',
      },
    },
  },

  // A Mac or Linux has no uninstaller. This is its own tip, limited to those two
  // systems, because its short text and title differ from the Windows tip's too,
  // and a platform variant can only replace the body and the focus hint.
  {
    id: 'tip.removing-the-app-by-hand',
    category: 'advanced',
    complexity: 'simple',
    priority: 20,
    platforms: ['darwin', 'linux'],
    variants: {
      primary: {
        shortText: 'What removing the app leaves behind',
        title: 'Removing the App',
        body: 'A Linux install has no uninstaller: removing the app leaves its folders. For a clean start, delete `~/.ai-code-conductor`, which holds your data and the settings file that names your data folder, and `~/.config/claude-conductor`, the app\'s own folder of browser sign-ins and caches. The app then opens on first-run setup.\n\nA data or resources folder you chose at setup is wherever you put it. Your own Claude Code, Codex and SSH folders are not part of this.',
        bodyMac: 'A Mac has no uninstaller: deleting the app leaves its folders. For a clean start, delete `~/Library/Application Support/AI Code Conductor` (`.../Claude Conductor` if you upgraded from before the rename), `~/Library/Application Support/claude-conductor` and `~/.ai-code-conductor`. The app then opens on first-run setup.\n\nA data or resources folder you chose at setup is wherever you put it. Your own Claude Code, Codex and SSH folders are not part of this.',
        actionLabel: 'Got it',
        focusHint: 'Delete the folders by hand, in a file manager or a terminal',
        focusHintMac: 'Delete the folders by hand, in Finder (Go, Go to Folder)',
      },
    },
  },

  {
    id: 'tip.prompt-buttons-type-only',
    category: 'commands',
    complexity: 'simple',
    priority: 21,
    variants: {
      primary: {
        shortText: 'Prompt buttons can type their text and leave it to you',
        title: 'Prompt Buttons: Send or Type Only',
        body: 'A command bar **prompt button** sends its prompt to the session\'s Claude Code or Codex, on this computer and over SSH: the text goes in, and Enter follows by itself.\n\nWant to check or finish the text first? In **Settings > Custom Commands**, set **Prompt buttons** to **Type it only**. Every prompt button then puts its text in the prompt and waits for you to press **Enter**, in every session. **Shell line** buttons always run.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Settings -- Custom Commands, the Commands card',
      },
    },
  },

  {
    // 2.1.3-beta.31: Announce, the first child of the Global
    // band on every command bar but Ask Conductor's.
    id: 'tip.announce',
    category: 'commands',
    complexity: 'simple',
    priority: 23,
    variants: {
      primary: {
        shortText: 'Announce: one message to all your sessions',
        title: 'Announce to Your Sessions',
        body: 'The **megaphone** at the start of the buttons for All configs is **Announce**. Write a message in its box (**Shift+Enter** starts a new line; a message holds up to 8,000 characters), pick **All**, **Local** (this computer) or **Remote** (another machine) above its buttons, and press **Enter** or **Send**: it goes at once to that side. **Choose sessions** opens **Send announcement to**, on that side, to pick the sessions by hand.\n\nEach session takes it as it takes a prompt button\'s text, so a busy one can decline it, and the tab you sent from says how many sessions it reached. What you write stays in the box, in every tab, until it is sent. With **Prompt buttons** set to **Type it only** (Settings > Custom Commands), Announce types the message into each session for you to send.',
        focusHint: 'The command bar -- the megaphone at the start of the buttons for All configs',
      },
    },
  },

  {
    // 2.1.3-beta.37 (lane CBC): the command bar's Compact view.
    id: 'tip.command-bar-compact',
    category: 'commands',
    complexity: 'simple',
    priority: 30,
    requires: ['commands.create-command'],
    variants: {
      primary: {
        shortText: 'Compact view: more command buttons on one row',
        title: 'A Compact Command Bar',
        body: 'Right-click the command bar and tick **Compact view**: each command button becomes its symbol alone, in a square the size of **Announce**, so more fit on the row before **N more**. Point at a button for its name.\n\nThe choice is kept between runs; untick it for the names again.',
        focusHint: 'The command bar -- right-click it',
      },
    },
  },

  {
    // 2.1.3-beta.31: drag and Alt+Up / Alt+Down inside a list.
    id: 'tip.sidebar-reorder',
    category: 'sessions',
    complexity: 'simple',
    priority: 24,
    variants: {
      primary: {
        shortText: 'Drag, or Alt+Up and Alt+Down, to reorder',
        title: 'Put Sessions and Configs in Your Order',
        body: 'In the sidebar, **drag** a session card or a saved config to a new place in its own group or list; a line shows where it will land. Or give it the focus and press **Alt+Up** or **Alt+Down** to move it one place.\n\nA row moves only inside the list it is in. To put a config in another group, right-click it and choose **Move to group** (an empty group also takes one dragged onto it); a session is drawn in its config\'s group, and a new session joins the bottom of its group. The tab strip follows the same order.',
        bodyMac: 'In the sidebar, **drag** a session card or a saved config to a new place in its own group or list; a line shows where it will land. Or give it the focus and press **Option+Up** or **Option+Down** to move it one place.\n\nA row moves only inside the list it is in. To put a config in another group, right-click it and choose **Move to group** (an empty group also takes one dragged onto it); a session is drawn in its config\'s group, and a new session joins the bottom of its group. The tab strip follows the same order.',
        focusHint: 'The sidebar -- a session card or a saved config',
      },
    },
  },

  {
    // 2.1.3-beta.37 lane DR37: a whole group moves by its header, and the
    // tab bar follows.
    id: 'tip.sidebar-group-drag',
    category: 'sessions',
    complexity: 'simple',
    priority: 24,
    variants: {
      primary: {
        shortText: 'Drag a group by its header to move it',
        title: 'Move a Whole Group',
        body: 'In the sidebar, **drag a group by its header** to move it, with everything in it, above or below another group; a line shows where it will land. A group of one moves too. Or give its header the focus and press **Alt+Up** or **Alt+Down**.\n\nThe tab bar follows the same order.',
        bodyMac: 'In the sidebar, **drag a group by its header** to move it, with everything in it, above or below another group; a line shows where it will land. A group of one moves too. Or give its header the focus and press **Option+Up** or **Option+Down**.\n\nThe tab bar follows the same order.',
        focusHint: 'The sidebar -- a group\'s header',
      },
    },
  },

  {
    // 2.1.3-beta.33 lane SB (the approved sidebar mockup v8): Search, there
    // only while the list overflows.
    id: 'tip.sidebar-search',
    category: 'sessions',
    complexity: 'simple',
    priority: 23,
    variants: {
      primary: {
        shortText: 'A long list gets a Search',
        title: 'Search the Sidebar',
        body: 'When the sidebar\'s list holds more than the panel shows, **Search** appears beside **New** and **Select**. Type part of a name: up to six matches show under it, best first, and the rows that do not match step back, so nothing moves.\n\n**Up** and **Down** walk the matches; **Enter** or a click goes to one. In **Saved** the config comes into view, lit; in **Running** the session opens. **Escape** clears it.',
        focusHint: 'The sidebar -- Search, in the row under Saved and Running, while the list is longer than the panel',
      },
    },
  },

  {
    // 2.1.3-beta.33 lane SB (the approved sidebar mockup v8): the compact view.
    id: 'tip.sidebar-compact',
    category: 'sessions',
    complexity: 'simple',
    priority: 22,
    variants: {
      primary: {
        shortText: 'Compact view fits twice the sessions',
        title: 'Compact View',
        body: 'Right-click the sidebar and tick **Compact view**, or switch on **Compact sidebar** in **Settings > General**. Every part of the sidebar, the session cards, the saved rows, the headings and the cards at its foot, is drawn at about half the height, with smaller text.\n\nBoth are the same one setting, and it is kept between runs.',
        focusHint: 'Right-click the sidebar -- Compact view',
      },
    },
  },

  {
    // 2.1.3-beta.31: a drive path on a Windows machine.
    id: 'tip.remote-windows-drive-path',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 21,
    variants: {
      primary: {
        shortText: 'A drive path works on a Windows machine you added',
        title: 'Drive Paths on a Windows Machine',
        body: 'A session config for a Windows machine you added on the **Machines** page takes a working folder that is a **drive path**, with backslashes or forward slashes, as well as one under your home folder there, as in `~/My Work`. The config needs no setting for it: the app knows the machine is Windows from the machine you added, by its user, host and port.\n\nTyped before the machine is added, a drive path is refused with what to do: save the config with a folder under `~` for now, add the machine on the **Machines** page, then change the folder.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'New config -- Folder, with a Windows machine picked',
      },
    },
  },

  {
    // 2.1.3-beta.31: Switch Account on a Claude Code tab with
    // a conversation open asks to carry it or start a new one.
    id: 'tip.switch-account-carry',
    category: 'sessions',
    complexity: 'simple',
    priority: 26,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'Switch Account asks: carry the conversation, or start anew',
        title: 'Carry a Conversation to Another Account',
        body: 'Claude Code keeps each conversation with the account that started it. So **Switch Account** on a Claude Code tab with a conversation open asks first: **Carry conversation**, and Claude Code then asks whether to copy it to the other account (copying shares its history, including the files Claude read, with that account), or **New conversation**. **Cancel** changes nothing.\n\nWhile Claude Code\'s own question is on screen, a note in the tab says what each answer does. If Claude Code ends at it, the tab offers **Start a new conversation**, and **Switch back** when the account it came from can still be used.',
      },
    },
  },

  {
    // 2.1.3-beta.33 (the surface sweep): Switch Account v3
    // and the status line's account opening it (lane V1).
    id: 'tip.switch-account-list',
    category: 'sessions',
    complexity: 'simple',
    priority: 25,
    variants: {
      primary: {
        shortText: 'Switch a session\'s account from its status line',
        title: 'Switch Account, Least Used First',
        body: 'Click the **account** at the far left of a session\'s status line, or the one in its header, or right-click the session and choose **Switch account**: each opens the same list. The accounts not in use come first, the least used of the week at the top, each with its share of the week and the hours until it resets. While work runs there, or a question is open, the switch asks first.\n\nAn account that is not signed in on that session\'s machine has **Sign in**: once you have signed in, the session goes on to it by itself. The dialog that asks which account a session starts on lists the accounts the same way.',
        focusHint: 'A session\'s status line -- the account at the far left',
      },
    },
  },

  // Part 1 of the channel work: a channel is taken in a Claude Code config's
  // extra CLI arguments on every launch path, on every system, so the tip
  // names no platform; only Claude Code has channels, so it carries its mark.
  {
    id: 'tip.claude-channels',
    category: 'sessions',
    complexity: 'advanced',
    priority: 22,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'A Claude Code session can load a channel',
        title: 'Channels in a Claude Code Session',
        body: 'A **channel** is an MCP server that can push messages into a Claude Code conversation: a chat bridge, an alert from your CI, or a program of your own. Messages can then arrive in the session that nobody typed, so load only channels you trust.\n\nPut it in the config\'s **Arguments**, right after `--channels` or `--dangerously-load-development-channels`, as `server:<name>` (a server in the session\'s MCP settings) or `plugin:<name>@<marketplace>`, several separated by spaces: for example `--channels plugin:telegram@claude-plugins-official`, or `--dangerously-load-development-channels server:webhook` for a server of your own. **--channels** loads channels on the approved list; the development option also loads ones that are not, and Claude Code shows its own warning when the session starts. The app types nothing into that warning: open the tab and answer it.\n\nA tab that loads a channel, and its row in the sidebar, wear a small **inbound-arrow mark**. Point at it to see the channels it loads, with the reminder that messages can arrive there that nobody typed and that a channel that relays permission prompts can answer them.\n\nAn argument the app refuses says why under the field, and names the app\'s own control to use instead where it has one.',
        actionLabel: 'Got it',
        focusHint: 'Edit config -- More, Startup, Arguments',
      },
    },
  },

  // Part 2 of the channel work (2.1.3-beta.31, lane L16; text by lane L11b):
  // seven more of Claude Code's options are taken in a config's extra CLI
  // arguments, each checked, on every launch path and every system, so the
  // tip names no platform (and no drive path); Claude Code's own, so it
  // carries its mark.
  {
    id: 'tip.claude-extra-args',
    category: 'sessions',
    complexity: 'advanced',
    priority: 22,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'Arguments take seven checked options',
        title: 'Claude Code Options in a Config',
        body: 'A Claude Code config\'s **Arguments** take, each spelled exactly and checked: `--mcp-config=<file>` (MCP servers beside the app\'s own), `--plugin-dir=<folder>` or `--plugin-dir-no-mcp=<folder>`, `--strict-mcp-config`, `--agent=<name>` (one of your agents), `--teammate-mode=in-process` and `--allow-dangerously-skip-permissions` (Bypass in the Shift+Tab cycle). Give a file or folder as its full path on the machine the session runs on, after the = sign.\n\nAny other option of Claude Code\'s is either left to you, such as `--verbose`, or refused with its own reason under the field: the app\'s own control where it has one, such as **Model** for `--model`, or a **Terminal only** tab for one like `--print`. `--setting-sources` and `--restricted` are refused for now, because the settings file the app gives every session would still carry what they leave out.\n\nPoint at a Claude Code tab to see the options it takes that change what it reads or may do.',
        actionLabel: 'Got it',
        focusHint: 'Edit config -- More, Startup, Arguments',
      },
    },
  },
  // 2.1.3-beta.32 (lane L6): rename a machine in place.
  {
    id: 'tip.machines-rename',
    category: 'advanced',
    complexity: 'simple',
    priority: 23,
    variants: {
      primary: {
        shortText: 'Give a machine your own name',
        title: 'Rename a Machine',
        body: 'A machine is named after itself: the app reads the machine\'s own name when it reaches it. To give it your own, press the **pencil** on its card on the **Machines** page, or change **Name** in its bar. **Enter** keeps the name, **Escape** puts the old one back, and an empty name gives the machine its own name back.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
      },
    },
  },

  // 2.1.3-beta.32 (lane L14): smart copy, Copy one line and Copy as shown.
  {
    id: 'tip.copy-one-line',
    category: 'productivity',
    complexity: 'simple',
    priority: 46,
    variants: {
      primary: {
        shortText: 'Shift+right-click for Copy one line or Copy as shown',
        title: 'Copy One Line, or Copy as Shown',
        body: 'Copying from a Claude Code or Codex session joins a command the CLI wrapped over several rows back into one line, so it pastes as one command.\n\n**Shift+right-click** a selection for the terminal menu with the selection kept: **Copy one line** joins every selected line with single spaces, and **Copy as shown** copies exactly what is on screen.',
        bodyMac: 'Copying from a Claude Code or Codex session joins a command the CLI wrapped over several rows back into one line, so it pastes as one command.\n\n**Shift+right-click** (or **Shift+Ctrl+click**) a selection for the terminal menu with the selection kept: **Copy one line** joins every selected line with single spaces, and **Copy as shown** copies exactly what is on screen.',
        actionLabel: 'Got it',
      },
    },
  },

  // 2.1.3-beta.32 (lane L15): a kept session through the helper's own update.
  {
    id: 'tip.helper-update-kept-session',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 21,
    variants: {
      primary: {
        shortText: 'A kept session lives through the helper\'s update',
        title: 'Kept Sessions and the Helper\'s Update',
        body: 'After an app update, the **session helper** on a machine you added updates itself when a tab next starts there. A session that machine keeps for you (**SSH Persistent**) keeps running through it: its tab comes back to the same session, its screen held back until the session draws, and the earlier copy of the helper it used is removed a few seconds after that session ends.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
      },
    },
  },

  // 2.1.3-beta.32 (lane L3): the direct start on Windows.
  {
    id: 'tip.claude-direct-start',
    category: 'sessions',
    complexity: 'simple',
    priority: 40,
    provider: 'claude',
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'Claude Code tabs start without PowerShell',
        title: 'Claude Code Starts Without PowerShell',
        body: 'On Windows, a Claude Code tab starts without PowerShell when Claude Code is the native install, and opens faster. What your PowerShell profile sets in the environment still applies.\n\nMissing something your profile sets up? Turn on **Settings, General, Terminal, Start in PowerShell**, and restart the tab.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
      },
    },
  },

  // 2.1.3-beta.32 (lane L19): a tab's notices are its status line toast.
  {
    id: 'tip.tab-toast',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 42,
    variants: {
      primary: {
        shortText: 'A tab\'s notices rise from its status line',
        title: 'Notices Out of the Status Line',
        body: 'A tab\'s notices rise as a toast out of the top-left of its status line, so the terminal never moves. A notice stays while the pointer is on it; point at it for the whole sentence. A prompt or announcement that was not sent, and a canvas decision, have **three dots** with **Copy line**. One that needs you stays with its action, such as **Send again** for a canvas decision that did not reach the agent, or **Reconnect**. A tab with a notice waiting for you wears an amber dot.',
        actionLabel: 'Got it',
      },
    },
  },

  // 2.1.3-beta.34 (freeze tracking): the freeze record and the log. 2.1.3-beta.40: a slow freeze says Slow on the title bar, on every build, in place of the beta toast.
  {
    id: 'tip.freeze-report',
    category: 'advanced',
    complexity: 'intermediate',
    priority: 24,
    variants: {
      primary: {
        shortText: 'The app records each freeze; Slow says when it is slow now',
        title: 'When the App Freezes',
        body: 'The app records each freeze: its main process held for **2 s or more**, or its window not answering. One line goes to **freezes.jsonl**, beside **app.log**, with how long it lasted and what was running. A sleep of the PC is not a freeze, nor is an error box waiting for you.\n\nA freeze that lasts is written down while it lasts, with the file and the drive the app was waiting on. If the app had to be ended during one, the next start says **Not responding 9 min from 01:54** (for example) on the tab you are in, with **Copy report**.\n\nOn every build, **Services, Advanced** ends with one line, **This week**: how many freezes the last seven days had and how long they held the app. A freeze that is slow now (**20 s or more**, or three of **5 s or more** within 10 minutes) makes **Services** in the title bar say **Slow**; press it to open that line. To report one, press **Copy** on the line, or send the lines of **freezes.jsonl** from that time (**Open logs folder**, at the top of Services). Copy gives each cause with its times and length, **New** on one the week before did not have, then each of today\'s freezes with its report.\n\nOn a **beta**, a cause that keeps coming back makes **Services** say **Slow** too.',
        actionLabel: 'Got it',
      },
    },
  },

  // 2.1.3-beta.34 (lane UH): the notice at the top right of the tabs after an update.
  {
    id: 'tip.restore-notice',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 25,
    variants: {
      primary: {
        shortText: 'After an update, a notice names a session that stopped',
        title: 'The Notice After an Update',
        body: 'When you press **Resume**, choose **Keep running** at an update, or start the app again after a crash, every session comes back together behind one **Restoring** cover that counts them: the one you were in first, then the rest, a few at a time, so you do not open each tab to start it. A session that would ask you something (an account to choose, a sign-in to confirm) is kept and starts when you open its tab, and a machine that asks the app for a password or a key passphrase asks once the cover has gone; a machine that does not answer is asked once, its other tabs are kept at once, and the cover says **No answer** beside each. The release notes come after the sessions are back.\n\nIf a session stopped in the update, because its session helper ended while the app was closed, a notice at the top right of the tabs names it, in amber, with why, and it restarts with its conversation. A notice appears only for a session that stopped: when every tab came back, nothing is said.\n\nPress a tab\'s name in it to go to that tab, and **Dismiss** puts the notice away.\n\nOn Windows the same notice comes after a crash, naming a held session that stopped while the app was closed.',
        actionLabel: 'Got it',
      },
    },
  },

  // 2.1.3-beta.43 (#825): leaving one session out at a start.
  {
    id: 'tip.resume-choose',
    map: 'app.resume.chip',
    category: 'sessions',
    complexity: 'simple',
    priority: 30,
    variants: {
      primary: {
        shortText: 'Leave a session out when the app opens',
        title: 'Choose What Comes Back',
        body: 'When the app opens again, **Resume sessions** lists every saved session as a chip, all ticked. **Press a chip** to leave that session out, then **Resume**.\n\nOne under **Running** that you leave out keeps running on its machine and stands under **Left running**. One under **Saved** is not opened: a conversation of this computer is on the **Transcripts** page (while Indexing is on), one of another machine stays there (start its config and type /resume), and a Terminal only one stays closed. **Don\'t open** opens none of them, and nothing is ended or deleted.',
        actionLabel: 'Got it',
      },
    },
  },

  // 2.1.3-beta.34 (lane NS): the tab's name is Claude Code's session name.
  {
    id: 'tip.session-name',
    map: 'tab-strip.session-tab',
    category: 'sessions',
    complexity: 'simple',
    priority: 38,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'The tab\'s name is Claude Code\'s session name',
        title: 'One Name for the Tab and the Session',
        body: 'Claude Code starts with the **tab\'s name** as its session name, on every kind of tab, and keeps it through **Restart**, resume and an account switch.\n\nType **/rename** in Claude Code and the **tab takes the new name** too, on this computer, over SSH and on a machine through its session helper. A name you give the tab in the app reaches Claude Code at its next start.',
        actionLabel: 'Got it',
      },
    },
  },

  // 2.1.3-beta.34 (lane AC): Ask Conductor's own look on Claude Code.
  {
    id: 'tip.ask-conductor-band',
    category: 'ui-navigation',
    complexity: 'intermediate',
    priority: 36,
    provider: 'claude',
    variants: {
      primary: {
        shortText: 'Ask Conductor shows your machines and accounts live',
        title: 'The Ask Conductor Band',
        body: 'On Claude Code 2.1.337 or later, **Ask Conductor** has a look of its own: the app\'s mark in its welcome, **Conducting** while it works, and a **band above its prompt** with your machines online, their session helpers healthy or needing a check, and your accounts by their week (green under 50%, amber from 50%, red from 90%), live from the app.\n\nType **/machines** or **/accounts** for the same figures as a pane; **Esc**, or the same command again, closes it. Both only read. An older Claude Code starts Ask Conductor without them.',
        actionLabel: 'Open Ask Conductor',
        actionTarget: 'ask-conductor',
      },
    },
  },

  // 2.1.3-beta.38 release sweep: the one menu's keys, which a user would not
  // find alone; Model and Effort as menus on every session's status line;
  // a Codex session's credits and the header refresh.
  {
    id: 'tip.menu-keys',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 45,
    variants: {
      primary: {
        shortText: 'Every menu in the app takes the same keys',
        title: 'One Menu, One Set of Keys',
        body: 'Every right-click and **...** menu in the app works the same way, and always opens inside the window. The **arrow keys** walk its items, **Enter** or **Space** picks one, and **Escape** or **Tab** closes it. On a row with a right-click menu, the **menu key** or **Shift+F10** opens it.\n\n\u2022 An item that cannot be used now stays in the menu and says why on a line under it\n\u2022 An item that ends in an arrow, such as **Colour** on a command bar section, opens its own menu beside it: **Right** opens it, **Left** goes back\n\u2022 An item that asks something first ends in an ellipsis, and **End**, **Delete** and **Remove** are red\n\u2022 A click outside a menu only closes it, so a right-click there never pastes into a terminal',
        focusHint: 'Right-click a session in the sidebar',
      },
    },
  },

  {
    id: 'tip.model-effort-menus',
    category: 'sessions',
    complexity: 'simple',
    priority: 58,
    requires: ['sessions.create-config'],
    variants: {
      primary: {
        shortText: 'Model and Effort on the status line are menus',
        title: 'Model and Effort, on Every Session',
        body: '**Model** and **Effort**, on the status line of every session, are each a menu. **Model** lists the current models, with the older versions folded under **More versions**. **Effort** lists only the levels the running model runs, and its tick is that session\'s own level, so a level picked on one tab never shows ticked on another.\n\nOn Claude Code a pick types `/model` or `/effort` for you, only while Claude Code waits at its empty prompt. On Codex 0.164.0 or later a pick applies at once, or from the next turn when Codex is working (in Codex\'s Plan mode it is typed when the turn ends); on an older Codex either opens Codex\'s own picker, and a Codex session that is not running keeps the pick for its next start.',
        focusHint: 'A session\'s status line -- Model and Effort',
      },
    },
  },

  {
    id: 'tip.codex-credits',
    category: 'tokenomics',
    complexity: 'simple',
    priority: 50,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'A Codex session shows its account\'s credits',
        title: 'Codex Credits and the Header Refresh',
        body: 'A Codex session\'s status line shows the account\'s **credits** after its 5-hour and weekly meters, where a Claude session shows extra usage: **credits: 1,250**, or **credits: Unlimited**, a count of Codex credits, never money. Once Codex has reported on the account with neither window, it shows the credits alone, or **Limits: not reported**, instead of a meter that waits. The usage strip at the foot of the window does the same, and the **Accounts** page shows such an account\'s credits as its figure. A session on another machine shows them too; one that was started there before 2.1.3-beta.42 needs a Restart first.\n\nThe Codex part of the session\'s header has the same **refresh** as a Claude session\'s: it checks the account\'s Codex sign-in and its chatgpt.com sign-in again.',
        focusHint: 'A Codex session\'s status line, after its meters',
      },
    },
  },

  // 2.1.3-beta.42 release sweep: what an added Codex account takes from the
  // user's own settings and instructions, which nothing on screen says.
  {
    id: 'tip.codex-own-settings',
    map: 'accounts.launch-notice',
    category: 'sessions',
    complexity: 'simple',
    priority: 52,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Your Codex settings reach the accounts you add',
        title: 'Your Own Codex Settings, in Every Account',
        body: 'Your own **config.toml** and **AGENTS.md** (in your Codex folder) reach each Codex account you add, from its next start; on another machine, that machine\'s own. A value the account has of its own wins. Your tool connections and **notify** come along: a tool runs with that account, and a token written in your settings is copied with it. Hooks, profiles and whatever decides who signs in are left out.\n\nTo keep the tools out of one account, open it on the **Accounts** page and turn off **Use the tools from your own Codex settings**: they go from its next start, except a tool you changed there.',
        actionLabel: 'Open Accounts',
        actionTarget: 'accounts',
        focusHint: 'Accounts -- a Codex account\'s details',
      },
    },
  },

  {
    id: 'tip.terminal-earlier-lines',
    map: 'terminal.earlier-lines',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 52,
    variants: {
      primary: {
        shortText: 'Scroll to the top of a tab for its earlier lines',
        title: 'Earlier lines of a terminal',
        body: 'A terminal keeps its newest **1,000 lines** on screen. Scroll to the top, with the wheel or Shift+Page Up, and the app draws the earlier ones over it: select and copy them and open their links, then scroll down or press **Live** to go back.\n\nThey come from a copy of what the terminal was sent, kept in memory only, and reach back some hours of a working session, or 10,000 lines of plain output. Where they do not reach back to the start, **Earlier in this conversation** at the top opens the tab\'s Transcripts, which hold the rest.',
      },
    },
  },
  {
    id: 'tip.orchestration-preview',
    category: 'ui-navigation',
    complexity: 'simple',
    priority: 26,
    variants: {
      primary: {
        shortText: 'The Orchestration preview walks an orchestrated project',
        title: 'The Orchestration Preview',
        body: 'The **Orchestration preview**, first on the left rail, is a guided walkthrough of an orchestrated project in **eight chapters**, from **Plan** to **Status**, drawn from **sample data**. Nothing in it is real and nothing starts. Walk the chapters with the arrow keys, press a card to inspect it, and **Close** goes back to your sessions.',
        focusHint: 'Left rail -- the Orchestration preview, first in the group',
      },
    },
  },
]
