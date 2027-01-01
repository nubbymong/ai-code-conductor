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

import { APP_NAME } from '../shared/app-name'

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
        shortText: 'Stop the Watchdog typing on one session',
        title: 'The Watchdog, one session at a time',
        body: 'Right-click a session and use **Watchdog auto-retry** to switch its retries on or off, for example on one you are typing in. The change lasts until that session is relaunched.',
        actionLabel: 'Got it',
        focusHint: 'Right-click a running session: Watchdog auto-retry',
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
        shortText: 'Keep notes and secrets beside a session',
        title: 'Encrypted notes',
        body: "Click the small **lock** on the command bar, then Add note, to keep a key, a query or an address beside a session. Each note is stored encrypted with your desktop's keyring (libsecret or KWallet), or, where there is none, with a fixed key, which the app says first. A note's text reaches the app window only while you have that note open.",
        bodyMac: "Click the small **lock** on the command bar, then Add note, to keep a key, a query or an address beside a session. Each note is stored encrypted with the macOS Keychain. A note's text reaches the app window only while you have that note open.",
        bodyWin: "Click the small **lock** on the command bar, then Add note, to keep a key, a query or an address beside a session. Each note is stored encrypted for your Windows account. A note's text reaches the app window only while you have that note open.",
        actionLabel: 'Got it',
        focusHint: 'Command bar: the small lock',
      },
      postUse: {
        shortText: 'Edit or delete a note on its row',
        title: 'Manage your notes',
        body: 'Click the **lock** on the command bar to open the list: each note has Edit and Delete on its row. A note shows in All configs or This config only, picked in its dialog. Its text is read only while you have that note open.',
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
        title: 'What Claude Code remembers',
        body: 'Open **Memory** from the sidebar for one tree of the rules and notes Claude Code keeps for each project, on this computer and on each machine you added. Search finds any file by name.',
        actionLabel: 'Open Memory',
        actionTarget: 'memory',
        focusHint: 'Sidebar: Memory',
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
        shortText: 'The pie beside MEMORY.md shows how full it is',
        title: 'How full MEMORY.md is',
        body: "Claude Code reads only the first 200 lines or 25 KB of a project's MEMORY.md into a session. On the Memory page the small pie shows how much is used, and **Near limit** means it is time to ask a session to tidy it.",
        actionLabel: 'Open Memory',
        actionTarget: 'memory',
        focusHint: 'Memory: the pie in the MEMORY.md column',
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
        shortText: "Change a command's arguments for one run",
        title: 'Change arguments for one run',
        body: '**Ctrl+click** a command button, or right-click it and choose Run with arguments, to change its arguments for this run. The button keeps your last values for next time.',
        bodyMac: 'Right-click a command button and choose **Run with arguments** to change its arguments for this run. The button keeps your last values for next time.',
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
        title: 'Send one prompt to many sessions',
        body: '**Shift+click** a prompt button with no arguments that shows in All configs, or right-click one that is not set to send to every session and choose Broadcast. The app asks where to send that press: All, Local or Remote, or Choose sessions to tick them, and the button does not change. To make every press ask, turn on Broadcast under More in its edit dialog.',
        focusHint: 'Command bar: a prompt button',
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
        shortText: 'Show a button in some configs only',
        title: 'A button for chosen configs',
        body: "Edit a button, open **More**, pick Selected configs under Shows in and tick the configs, which takes two saved configs or more. Its secret reaches only those configs' shells, and it cannot Broadcast.",
        focusHint: 'Button dialog: More, then Shows in',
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
        shortText: 'Group command buttons into sections',
        title: 'Group your command buttons',
        body: '**Right-click** the command bar and choose Add section, then right-click a command and use Move to section. Right-click a section to rename, colour or collapse it.',
      },
      postUse: {
        shortText: 'Collapse a section to save room',
        title: 'Tidy a crowded command bar',
        body: "Right-click a section and choose **Collapse** to fold it into one chip. Buttons that do not fit the row go into their band's N more pill.",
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
        shortText: 'Choose where a Command button runs',
        title: 'Where a command button runs',
        body: "A Command button types its line into a terminal, not into the assistant. Its dialog asks **Where it runs** only where there is a choice, such as the session's machine or This computer.",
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
        title: 'Keep a token out of sight',
        body: "In a Command button's dialog open **More**, turn on Secret, type the value and write `{secret}` in the command where it goes. The line typed into the shell never holds the value, which your system's key store keeps, and a button can hold up to 8, written `{secret:NAME}`. A secret reaches a shell on this computer only, from its next start.",
        focusHint: 'Button dialog: More, then Secret',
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
        shortText: 'Pin the configs you start often',
        title: 'Pin your most used configs',
        body: 'Right-click a config and choose **Pin to Quick Start** to keep it in a strip at the top of the Running tab. One click there starts it, or opens its session when it is already running.',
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
        shortText: 'A second shell for your session',
        title: 'A second shell in the same tab',
        body: "Press **Partner** on the command bar for a shell in the same tab, for a dev server, tests or git. On a session on another machine it runs on that machine, in the config's folder there (your home folder if that folder is not there), and a second one can run on This computer.",
      },
    },
  },

  {
    id: 'tip.ssh-config',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 55,
    excludes: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Run a session on another machine',
        title: 'Work on another machine',
        body: 'Add the machine once on the **Machines** page, then pick it in the Machine row of a new config and type the folder there. Claude Code or Codex then runs on that machine while you work from here.',
      },
      postUse: {
        shortText: 'A remote session shows its account too',
        title: 'What a remote session shows',
        body: 'A session on another machine shows its account and limits on its status line, as a local one does. If only the status line is missing, press **Check** for the machine on the Machines page, then Restart the tab.',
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
        shortText: "A remote session gets your account's tools",
        title: 'Account tools on a remote session',
        body: 'When a session on another machine is signed in as an account you also use here, its header has the **claude.ai** and Claude Code pills a local one has. Its right-click menu also has Switch account, which lists every account, with Sign in beside one that is not signed in on that machine.',
        focusHint: "A remote session's header, and its right-click menu",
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
        shortText: 'Copy a config instead of making it again',
        title: 'Copy a config',
        body: 'Right-click a config in the sidebar and choose **Duplicate** to copy its settings. Saved passwords and secrets are not copied.',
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
        shortText: 'Give your assistant a browser to use',
        title: 'Give your assistant a real browser',
        body: 'Open **Agent tools**, the spanner on the sidebar, and turn on Vision so Claude Code and Codex can open pages, click and take screenshots. The app starts its own Chrome or Edge at the first use and closes it 15 minutes after the last one, once no session with a page in it is working.',
        actionLabel: 'Open Agent tools',
        actionTarget: 'vision',
        focusHint: 'Sidebar: Agent tools, the spanner',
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
        shortText: 'See what your sessions cost',
        title: 'See where your money goes',
        body: 'Open **Tokenomics** from the sidebar to see what Claude Code and Codex on this computer cost in the last 7 days, the last 30 days and in all. Tabs on the machines you added are counted too. A model with no price yet reads no price, not $0.',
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
        title: 'Turn Tokenomics off or rebuild it',
        body: 'The switch in **Settings, General, Tokenomics** stops the app reading transcripts for Tokenomics, and what it recorded stays. Rescan on the Tokenomics page reads them all again. The same settings can leave accounts out of the figures.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Settings, General: Tokenomics',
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
        shortText: 'See tokens as well as cost',
        title: 'Cost or tokens',
        body: 'On the Tokenomics page, switch the chart from Cost to **Tokens** to see how much you used rather than what it cost.',
        actionLabel: 'Open Tokenomics',
        actionTarget: 'tokenomics',
        focusHint: 'Tokenomics: the Cost and Tokens switch',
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
        shortText: 'Ctrl+Tab moves to the next session',
        title: 'Move between sessions with the keyboard',
        body: 'Press **Ctrl+Tab** for the next tab, Ctrl+Shift+Tab for the one before, and Ctrl+1 to Ctrl+9 to jump to one. Ctrl+T opens a new config, Ctrl+W closes the tab in front and Ctrl+B hides the sidebar. Change the named keys in Settings, Shortcuts.',
        bodyMac: 'Press **Ctrl+Tab** for the next tab, Ctrl+Shift+Tab for the one before, and Ctrl+1 to Ctrl+9 to jump to one (Ctrl on a Mac too, not Cmd). Ctrl+T opens a new config, Ctrl+W closes the tab in front and Ctrl+B hides the sidebar. Change the named keys in Settings, Shortcuts.',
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
        shortText: 'Paste a picture with Alt+V',
        title: 'Paste a picture into a session',
        body: 'Press **Alt+V** (Option+V on a Mac) in a Claude Code or Codex session to paste a picture from your clipboard; with only a picture there, Ctrl+V (Cmd+V on a Mac) does it too. It works on a session on another machine as well. Click into the session first, or the app also sends a short sentence and presses Enter.',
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
        shortText: 'Snap on Windows: new, or the earlier one',
        title: 'Choose how Snap works on Windows',
        body: "On Windows, **Snap** then Rectangle uses the app's own overlay: drag an area and press Enter, or pick Whole screen. To get the earlier Snap with drawing tools, choose Previous under Snap on Windows in Settings, Custom Commands.",
        focusHint: 'Session toolbar: the Snap button',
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
        shortText: 'A browser in every session',
        title: 'The browser in a session',
        body: 'Press **Browser** on the command bar to open a web page in place of the terminal, with favourites and a button to open it in your own browser. A command button with Page watch turns the Browser button green when its page answers.',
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
        title: 'Click a link in the terminal',
        body: '**Click** an http or https link in a session to open it in your default browser, or right-click it and choose Copy link address. A localhost address printed on another machine belongs to that machine, so it opens nothing here: forward its port, then open it on this computer.',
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
        title: 'Right-click to copy and paste',
        body: 'With **Select and right-click to copy, instead of the assistant taking the mouse** on in Settings, General, right-click a selection to copy it, or right-click on the input line to paste. A right-click anywhere else never pastes: it opens the menu. Codex 0.158.0 or later on Windows and Linux may paste anywhere; Shift+right-click opens the menu there.',
        focusHint: 'Any terminal: right-click on the prompt line',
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
        title: 'Let your sessions answer about this app',
        body: 'Open **Ask Conductor** as a session and say install the helper skill, then approve the file it writes. Your sessions of that assistant on this computer can then answer questions about the app (on Codex, the sessions of that account).',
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
        shortText: 'Your assistant can hand you a web page',
        title: 'Your assistant can show you a page',
        body: 'Ask your assistant to show a page in your browser and a small pill appears on the **Browser** button. Nothing loads until you click it, and it needs Agent tools on, on the Agent tools page (the spanner on the sidebar).',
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
        shortText: 'Open your artifacts from the command bar',
        title: 'Your claude.ai artifacts',
        body: "Press **Artifacts** on the command bar to open this account's artifacts on claude.ai. It shows on a local session signed in to an account, and right-click lets you hide it. Codex has no artifacts of its own: in a Codex session, Codex's `/export` saves the conversation as Markdown.",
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
        shortText: 'Draw on a web page before you share it',
        title: 'Draw on a page and share it',
        body: 'In a session\'s browser press **Freeze** to take a picture of the page and draw on it. Copy to clipboard, then paste it into a session with Alt+V.',
      },
    },
  },

  // 2.1.3-beta.43: what the built-in browser keeps.
  {
    id: 'tip.browser-sign-ins',
    map: 'browser.page',
    category: 'transparency',
    complexity: 'simple',
    priority: 12,
    platforms: ['win32', 'darwin'],
    variants: {
      primary: {
        shortText: 'How the built-in browser keeps sign-ins',
        title: 'Sign-ins of the built-in browser',
        body: "The built-in browser keeps its sign-ins encrypted with this computer's own key store.",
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
        shortText: 'Choose what the status line shows',
        title: 'Choose your status line figures',
        body: 'In **Settings, Status Line** switch each figure on or off, such as model, context, cost and limits.',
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
        shortText: 'Reports on how your sessions went',
        title: 'Insights on your sessions',
        body: "Open **Insights** from the sidebar and pick an account to see what works, what gets in the way and how it changed, from Claude Code's or Codex's history. Run all compares every account in one report.",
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
        shortText: 'How the status line gets its figures',
        title: 'What the status line reads',
        body: "Each Claude Code session runs a small script of the app's to show its figures, and the script reads your Claude sign-in token to ask Anthropic for your limits. Your own Claude settings are not changed, apart from taking out an entry an older version of the app left there. Turn the status line off in **Settings, Status Line** and new sessions start without it.",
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
        shortText: 'What Agent tools add to a session',
        title: "Where your assistants' tools come from",
        body: 'Agent tools give your sessions a browser, the **Agent Canvas** and reviews through a connection only this computer can reach. Your own Claude settings are not changed, apart from taking out an entry an older version of the app left there. A session on another machine reaches them through its session helper.',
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
        shortText: 'Where your transcripts come from',
        title: 'Transcript indexing',
        body: "The Transcripts page keeps a searchable copy of the text of your Claude Code and Codex conversations on this computer, never uploaded. Turn off **Indexing** in Settings, General, Transcripts to stop it at once; turning it on applies to sessions started after. Delete all there removes the app's copy, apart from what a running session has written since its tab or the app started, and leaves your conversations.",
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
        shortText: 'How your saved passwords are kept',
        title: 'Your saved passwords',
        // `body` is the Linux text: bodyMac and bodyWin cover the other two.
        body: "SSH and sudo passwords, the secrets of your terminals and command buttons, and GitHub tokens are encrypted with your desktop's keyring (libsecret or KWallet), or, where there is none, with a fixed key, which the app says before it saves, and are never handed back to the app window. They are kept under your resources folder, in `~/.ai-code-conductor/data/resources/CONFIG/` on a new install, `~/.claude-conductor/data/...` if you upgraded. That folder holds the passwords and secret arguments in `ssh-credentials.json` and the GitHub tokens in `github-config.json`; on a new computer you type them again.",
        bodyMac: 'SSH and sudo passwords, the secrets of your terminals and command buttons, and GitHub tokens are encrypted with the macOS **Keychain** and are never handed back to the app window. They are kept under your resources folder, in `~/Library/Application Support/AI Code Conductor/resources/CONFIG/` on a new install, `.../Claude Conductor/...` if you upgraded. That folder holds the passwords and secret arguments in `ssh-credentials.json` and the GitHub tokens in `github-config.json`; on a new computer you type them again.',
        bodyWin: 'SSH and sudo passwords, the secrets of your terminals and command buttons, and GitHub tokens are encrypted with **Windows DPAPI**, tied to your Windows account, and are never handed back to the app window. They are kept under your resources folder, in `%LOCALAPPDATA%\\AI Code Conductor\\resources\\CONFIG\\` on a new install, `...\\Claude Command Center\\...` if you upgraded. That folder holds the passwords and secret arguments in `ssh-credentials.json` and the GitHub tokens in `github-config.json`; on a new computer you type them again.',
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
        title: 'Resources folder',
        // `body` is the Linux text: bodyMac and bodyWin cover the other two.
        body: "The app keeps its settings and most of its files under your resources folder: `~/.ai-code-conductor/data/resources/` on a new install, `~/.claude-conductor/data/resources/` if you upgraded, or the folder you chose at first-run setup. Inside it, among others:\n\n• `CONFIG/`: JSON files for configs, commands, settings, encrypted credentials, tokenomics, usage tracking\n• `secret_notes/`: your notes; each note's text is encrypted, its label is not\n• `screenshots/`: pictures earlier versions kept, until you press **Clear** in Settings, Custom Commands, Snap\n• `insights/`: AI usage reports\n• `status/`: real-time session metrics (from statusline script)\n• `scripts/`: deployed helper scripts\n• `claude-versions/`: Claude Code versions installed by older releases; no longer used, safe to delete\n• `providers/`: your Claude and Codex account list: names, colours, the default and reviewer accounts\n• `codex-realms/`: one sign-in folder per Codex account you add; Codex writes its own sign-in there; the app decodes from it only who a ChatGPT sign-in's ID token names, and keeps and sends no token\n\nThe Transcripts page's index of your conversations is kept outside it, in `transcripts.db` in the app's data folder (the folder `resources/` sits in by default). Settings → General → Transcripts shows its size, with Reclaim space.\n\nBack up the whole `resources/` folder to move to a new machine (saved passwords may need re-entering there, see the credential tip).",
        bodyMac: "The app keeps its settings and most of its files under your resources folder: `~/Library/Application Support/AI Code Conductor/resources/` on a new install, `.../Claude Conductor/...` if you upgraded. Inside it, among others:\n\n• `CONFIG/`: JSON files for configs, commands, settings, encrypted credentials, tokenomics, usage tracking\n• `secret_notes/`: your notes; each note's text is encrypted, its label is not\n• `screenshots/`: pictures earlier versions kept, until you press **Clear** in Settings, Custom Commands, Snap\n• `insights/`: AI usage reports\n• `status/`: real-time session metrics (from statusline script)\n• `scripts/`: deployed helper scripts\n• `claude-versions/`: Claude Code versions installed by older releases; no longer used, safe to delete\n• `providers/`: your Claude and Codex account list: names, colours, the default and reviewer accounts\n• `codex-realms/`: one sign-in folder per Codex account you add; Codex writes its own sign-in there; the app decodes from it only who a ChatGPT sign-in's ID token names, and keeps and sends no token\n\nThe Transcripts page's index of your conversations is kept outside it, in `transcripts.db` in the app's data folder (the folder `resources/` sits in by default). Settings → General → Transcripts shows its size, with Reclaim space.\n\nBack up the whole `resources/` folder to move to a new machine (encrypted credentials won't transfer since they're tied to Keychain).",
        bodyWin: "The app keeps its settings and most of its files under your resources folder: `%LOCALAPPDATA%\\AI Code Conductor\\resources\\` on a new install, `...\\Claude Command Center\\...` if you upgraded. Inside it, among others:\n\n• `CONFIG\\`: JSON files for configs, commands, settings, encrypted credentials, tokenomics, usage tracking\n• `secret_notes\\`: your notes; each note's text is encrypted, its label is not\n• `screenshots\\`: pictures earlier versions kept, until you press **Clear** in Settings, Custom Commands, Snap\n• `insights\\`: AI usage reports\n• `status\\`: real-time session metrics (from statusline script)\n• `scripts\\`: deployed helper scripts\n• `claude-versions\\`: Claude Code versions installed by older releases; no longer used, safe to delete\n• `providers\\`: your Claude and Codex account list: names, colours, the default and reviewer accounts\n• `codex-realms\\`: one sign-in folder per Codex account you add; Codex writes its own sign-in there; the app decodes from it only who a ChatGPT sign-in's ID token names, and keeps and sends no token\n\nThe Transcripts page's index of your conversations is kept outside it, in `transcripts.db` in the app's data folder (the folder `resources\\` sits in by default). Settings → General → Transcripts shows its size, with Reclaim space.\n\nBack up the whole `resources\\` folder to move to a new machine (encrypted credentials won't transfer since they're tied to DPAPI).",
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
        shortText: 'Sign in to GitHub to see pull requests',
        title: 'GitHub beside your sessions',
        body: 'Open **Settings, GitHub** to sign in, and the GitHub panel shows pull requests, checks, reviews and issues for each session you turn it on for. Sign in with a code in your browser, a token, or the gh tool you already use.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Settings: the GitHub tab',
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
        shortText: 'Ctrl+/ shows or hides the GitHub panel',
        title: 'Show or hide the GitHub panel',
        body: 'Press **Ctrl+/** in a session to show or hide the GitHub panel.',
        bodyMac: 'Press **⌘+/** in a session to show or hide the GitHub panel.',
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
        shortText: 'Turn GitHub on for a session',
        title: 'GitHub is off until you turn it on',
        body: 'GitHub is off for a session until you switch it on, so nothing uses your limits before then. Where a repository is found, the **GitHub** group in its tab header says detected: press Configure there and switch it on.',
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
        shortText: 'How the app saves your GitHub limits',
        title: 'GitHub limits',
        body: 'The GitHub panel checks the session you are on more often than the others, and waits when you have used your limit. Check less often under **Sync** in Settings, GitHub.',
        actionLabel: 'Open Settings',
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
        shortText: 'Watch your Copilot AI credits',
        title: 'Copilot AI credits',
        body: "Turn on **AI credits usage** under Settings, GitHub to see your GitHub Copilot credits on the session's status line. The chip turns amber once GitHub bills you past your included credits, and a click shows the split by model and your assistants' limits. Set your plan and cap in Settings, Status Line.",
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: "A session's status line: the AI chip",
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
        shortText: 'The panel guesses which issue you are on',
        title: 'See the issue you are working on',
        body: "The GitHub panel's **Session Context** guesses the issue from your branch name, your conversation or the pull request text. Reading the conversation is off until you turn it on under Settings, GitHub, Privacy, and it stays on this computer.",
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
        shortText: 'Claude Code can run many helpers at once',
        title: 'Claude Code dynamic workflows',
        body: 'Ask Claude Code to use a **workflow**, or set Effort to ultracode, and it splits the work between helpers that run in the background. To turn this off for every session, use Disable Claude Code dynamic workflows in Settings, General, Security.',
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
        shortText: 'Have your assistant show you the work',
        title: 'See the work, not a description',
        body: 'Press **Canvas** in the session toolbar and ask for a mockup, a plan or the site just built. Click what it draws to leave a note, then approve or reject the version and send it back.',
        focusHint: 'Session toolbar: the Canvas button, beside Snap',
      },
      postUse: {
        shortText: 'Every canvas version is kept',
        title: 'Go back through canvas versions',
        body: 'Open **History** at the top of the review panel to step through every version of a plan or mockup. The Library searches them all by title and note text.',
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
        shortText: 'Ask for the plan as a picture',
        title: 'Review a plan on the canvas',
        body: 'Ask your assistant to put the plan on the canvas, click a step to leave a note and press **Submit Revisions**. Approve stays off while the plan has an open question or a note you have not sent.',
        focusHint: 'Canvas, once a plan is drawn',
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
        shortText: 'Test a build and keep what you saw',
        title: 'Note a fault while you test',
        body: 'Ask your assistant to serve the build on the canvas, click through it and start a **note** when something is wrong. The note keeps a screenshot, the state of the page and your steps. The state and the steps never hold the text you typed, but the screenshot shows what was on screen.',
        focusHint: 'Canvas: TESTING MODE in the title',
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
        shortText: 'One page that shows how reviews work',
        title: 'How canvas reviews work',
        body: '**Canvas Explained** shows what a version, a note and a verdict are, on one page. Open it from the card at the foot of the canvas front page.',
        focusHint: 'Canvas front page: the card at the bottom',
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
        shortText: 'Canvas work outlives its session',
        title: 'Pick up canvas work again',
        body: 'When a session is gone, open the canvas in another session on the same project and press **Resume** on the work listed there. A small mauve dot on the Canvas button says there is something to pick up.',
        focusHint: 'Canvas button, then the front page',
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
        shortText: 'Ask the app how it works',
        title: 'Ask Conductor',
        body: 'Press **Ask Conductor** at the foot of the sidebar, type a question and press Enter: the answer appears under it. Open as a session there, or Discuss on a tip, opens a session whose subject is this app.',
        focusHint: 'Bottom of the sidebar: the Ask Conductor card',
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
        shortText: 'Choose which assistant answers you',
        title: 'Choose who answers Ask Conductor',
        body: "With Claude Code and Codex both on, pick one under **Ask Conductor runs on** in Settings, General. The Ask Conductor card at the foot of the sidebar shows that assistant's mark, and the choice applies the next time it starts.",
        focusHint: 'Settings, General: under Show Ask Conductor',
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
        shortText: 'Have each new version checked for you',
        title: 'Sentinel checks new versions',
        body: "Turn on **Enable Sentinel** in Settings, General and restart to have each new Claude Code or Codex version checked for changes that could affect your setup, on that assistant's allowance. It is off by default, and a new version raises no warning by itself: the check reads its release notes. Open it from Sentinel in the title bar, or from the Statuses list while the bar is folded.",
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Title bar: Sentinel. Settings, General: Sentinel',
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
        shortText: "A number on an assistant's logo is Sentinel's",
        title: "The number on an assistant's logo",
        body: "With Sentinel on, a **red** number on an assistant's logo in the title bar, or in the Statuses list while that group is folded, means something that breaks, and an amber one a warning. Press it to read the findings.",
        focusHint: "Title bar: the number on an assistant's logo",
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
        shortText: 'Right-click a card at the foot to hide it',
        title: 'Hide the tips or Ask Conductor card',
        body: 'Right-click either card at the foot of the sidebar and choose **Hide tips** or Hide Ask Conductor, which turns that feature off. Turn it back on in Settings, General.',
        focusHint: 'Bottom of the sidebar: right-click either card',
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
        shortText: 'Keep a page open in its own tab',
        title: 'One tab for pages, pin the ones you keep',
        body: 'Pages such as Settings or Tokenomics open in one page tab at the right of the tab strip, and the next one takes its place. Right-click its tab and choose **Pin tab** to keep it.',
      },
    },
  },

  {
    id: 'tip.ssh-persistence',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 74,
    requires: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Keep a remote session alive if the link drops',
        title: 'Keep a session running on its machine',
        body: 'Turn on **Persistent** under More, Session behaviour, in a config on another machine, and the session keeps running if your connection drops. When you close it, choose Leave running or End session. A machine that cannot keep it says so on the Machines page.',
        focusHint: 'Edit config: More, Session behaviour, Persistent',
      },
    },
  },

  {
    id: 'tip.setup-token',
    map: 'accounts.setup-token',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 61,
    provider: 'claude',
    requires: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Sign your machines in from here',
        title: 'Setup token',
        body: 'Open a Claude Code account on Accounts and press **Make** beside Setup token. Approve once in your browser, then tick the machines it signs in. It is a preview.',
        actionLabel: 'Open Accounts',
        actionTarget: 'accounts',
      },
    },
  },

  {
    id: 'tip.machine-transcripts',
    map: 'machines.transcripts',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 74,
    requires: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Transcripts of your machines',
        title: 'Conversations from your machines',
        body: 'The conversations of your tabs on other machines are in Transcripts and Tokenomics. To leave a machine out, turn off **Transcripts and usage** on the Machines page.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
      },
    },
  },

  {
    id: 'tip.remote-resumable',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 76,
    requires: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Pick up a remote session you left running',
        title: 'Left running',
        body: 'Sessions you closed with Leave running wait in the **Left running** section at the foot of the Running tab, even after the app restarts. Click a card that reads Ready to return to it, or right-click it for Remove, which also ends that session.',
        focusHint: 'The Running tab: Left running, at the bottom',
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
        title: 'Where a config keeps its other settings',
        body: 'A new config first shows the tab, name, machine, folder, model and effort. Everything else, from permissions to startup, is under **More**.',
        focusHint: 'New config: the More line',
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
        shortText: 'Run several copies of one config',
        title: 'Run several copies at once',
        body: 'Turn on **Multi spawn** under More, Session behaviour, and set how many copies one click starts. Without it, a click on a running config opens its session instead of starting a second one.',
        focusHint: 'Edit config: More, Session behaviour, Multi spawn',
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
        body: 'Turn on **New conversation each time** in a config\'s Session behaviour group, and every start of its sessions begins a new conversation, for Claude Code and Codex alike. Earlier conversations are not deleted: Pick a conversation in the Restart warning still lists them where it is offered, and you can resume one from the Transcripts page. A Switch account keeps the conversation you are on, and a session the app only attaches to again goes on as it was.',
        focusHint: 'Edit config: Session behaviour, New conversation each time',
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
        shortText: 'Start several configs in one go',
        title: 'Start several configs at once',
        body: 'Press **Select** under Saved and Running, tick the configs you want, then press Start. A running config that does not allow copies shows a lock; click it to allow them.',
        focusHint: 'The sidebar: Select, in the row under Saved and Running',
      },
    },
  },

  {
    id: 'tip.container-runtime',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 72,
    requires: ['sessions.session-type'],
    variants: {
      primary: {
        shortText: 'Run a remote session inside a container',
        title: 'Run a session in a container',
        body: "In a config on a machine, set the **Runs on** row, under the Machine, to Container and give the engine and the container's name. Claude Code or Codex has to be installed in the container. If you start it with a command today, the editor offers to Convert it.",
        focusHint: 'Edit config: Machine, then Runs on',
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
        shortText: 'Run Codex sessions beside Claude Code',
        title: 'Run Codex too',
        body: 'Turn Codex on in **Settings, Accounts**, add a Codex account on the Accounts page, then pick Codex in a config. Codex sessions sit in the sidebar with the same notes and command buttons, and Tokenomics and Transcripts include them.',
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
        title: 'Turn Claude Code or Codex off',
        body: 'The Providers card at the top of Settings, Accounts turns Claude Code or Codex on or off. If one is missing or too old, its row lists the install or update commands, each with **Run it for me** and Copy. An assistant that is off starts nothing, and one must stay on.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Settings, Accounts: the Providers card',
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
        shortText: 'Run Codex on another machine',
        title: 'Codex on another machine',
        body: "As a preview, add the machine on the **Machines** page, install Codex there and press Check. Sign a Codex account in there from the Accounts page, then pick Codex and that machine in a config. The first time, choose Trust all and continue on Codex's Hooks need review screen, or its status line and attention mark stay off.",
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Machines: Check. Accounts: a card, Machines',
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
        shortText: 'Choose the Codex account that reviews',
        title: 'Pick the Codex account for reviews',
        body: "Add more than one Codex account on the **Accounts** page, then use the menu in an account's details to make it the default or the reviewer. Reviews use the default when no reviewer is set.",
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: 'The Accounts page: the menu on each account line',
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
        title: 'Code review, both ways',
        body: 'Ask Claude Code for a Codex review, or Codex for a Claude review, and a separate reviewer reads your project without changing it. Turn each direction on or off on the **Agent tools** page. Changes there, or to the reviewer account on the Accounts page, apply to sessions started after them.',
        actionLabel: 'Open Agent tools',
        actionTarget: 'vision',
        focusHint: 'Sidebar: Agent tools, the spanner',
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
        title: 'Choose what a review runs on',
        body: 'When you ask for a review, name the **model** and effort you want. The last line of the reply says what it ran on.',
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
    platforms: ['win32'],
    variants: {
      primary: {
        shortText: 'A review from a Linux x86-64 tab runs there',
        title: 'Code review on the machine itself',
        body: 'In a tab on a Linux x86-64 machine (a preview), ask for a **Codex review** from Claude Code, or a Claude review from Codex, and it runs on that machine. The other assistant has to be installed and signed in there. Press Check for the machine on the Machines page after you install it.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: "Machines: a Linux machine's bar, Check",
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
        shortText: 'Pick an earlier Codex conversation',
        title: 'Restart into an earlier conversation',
        body: "**Restart** on a Codex session's status line, or in its card's right-click menu, warns first, and its warning offers Pick a conversation: with it on, Restart lists the session's recent conversations in the terminal. On another machine, Codex's own list opens instead, and Claude Code there offers the same choice. A config with New conversation each time starts a new one on Restart.",
        focusHint: "A Codex session's status line: Restart",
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
        title: 'Check a Codex sign-in',
        body: 'Click a Codex account on the **Accounts** page and press Check sign-in to ask Codex now. If it has been signed in in another way, it reads Needs attention and nothing runs on it until you confirm it with Still my account.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: "The Accounts page: a Codex account's details",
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
        shortText: 'Sign a Codex account in to chatgpt.com',
        title: 'chatgpt.com for a Codex account',
        body: "Open a Codex account on the **Accounts** page and press Sign in under chatgpt.com, or use Sign in to chatgpt.com in a Codex session's right-click menu. Sign out on that row clears it and leaves the Codex sign-in alone.",
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: "The Accounts page: a Codex account's details",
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
        shortText: 'Name, colour and link your accounts',
        title: 'Name and link your accounts',
        body: 'Click an account on the **Accounts** page to change its name and colour in the right bar. Use Group and links there to give two accounts one name, colour and group.',
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: "The Accounts page: an account's details, in the right bar",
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
        shortText: 'Move a Codex session to another account',
        title: "Switch a Codex session's account",
        body: "Click the **account** on a Codex session's status line, or right-click it and choose Switch account, and it keeps its conversation. If the conversation cannot come along, the tab says Conversation not carried.",
        focusHint: "A Codex session's status line, at the far left",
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
        shortText: "Codex's own commands, from the status line",
        title: 'Compact and Plan mode on Codex',
        body: "On a Codex session's status line, **Compact** types Codex's own command, and the mode beside it shows what Codex may do; press it to change. A config can also start in Plan mode, under More, Permissions.",
        focusHint: "A Codex session's status line",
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
        title: 'The Codex sandbox on Windows',
        body: "On Windows the app picks Codex's sandbox for each session, so Codex does not ask you to set one up. Where it can only use the sandbox that needs no setup, Codex asks before every edit on Standard, and edits fail on Auto. **Do not run the app as administrator**.",
      },
    },
  },

  {
    id: 'tip.multi-account',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 68,
    excludes: ['accounts.switch-session-account'],
    variants: {
      primary: {
        shortText: 'Move a session to another account',
        title: 'Use more than one account',
        body: "With two or more accounts of the session's assistant, click the **account** at the left of its status line or in its header, or right-click the session and choose Switch account. The accounts not in use come first, the least used of the week at the top. With two or more Claude accounts, Settings, Accounts, Resuming sessions decides whether a reopened app asks which to use; after an update with Keep running it never asks.",
        bodyMac: "With two or more Codex accounts, click the **account** at the left of a Codex session's status line or in its header, or right-click the session and choose Switch account. The accounts not in use come first, the least used of the week at the top. On a Mac, a Claude Code session keeps your one Claude account.",
        focusHint: 'Right-click a session in the sidebar',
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
        shortText: 'The list of conversations needs Node.js',
        title: 'Where is the list of earlier conversations?',
        body: 'Without Node.js the session starts Claude Code or Codex directly instead of listing your earlier conversations. Install **Node.js** 22 or later, or type /resume in Claude Code to pick one. On Windows, restart the app after installing (or press Check again on the Claude Code row in Settings, Accounts when it shows one), then open a new session to get the list back.',
        actionLabel: 'Got it',
        focusHint: 'A new session shows the list first when Node.js is installed',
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
        shortText: 'Claude Code in your profile is found',
        title: 'Claude Code set up in your PowerShell profile',
        body: 'The app also finds Claude Code that fnm or another version manager sets up in your PowerShell profile. After you change the profile, restart the app so it looks again (or press **Check again** on the Claude Code row in Settings, Accounts when it shows one).',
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
        shortText: 'Machine sessions flash when they need you',
        title: 'A machine session that needs you',
        body: 'A session on another machine lights its tab when it waits for you, on a Linux machine, a Mac or a Windows machine, as a local one does. It follows the HTTP Hooks Gateway switch in Settings, Hooks. A tab that says **Under tmux** has no light until you end it and start it again.',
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
        shortText: 'Show account limits as small dots',
        title: 'A smaller account strip',
        body: 'Turn on **Minimal dots instead of bars** under Multi-account footer style in Settings, Status Line. A dot is green under 50%, amber from 50% and red from 90%.',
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
        shortText: 'The Feature Guide shows the app itself',
        title: 'Feature Guide',
        body: "Open the **Feature Guide** to see each feature step by step in pictures of the app, with a button that opens the thing itself; type to find one, or press Enter to ask. After an update you see one page of what is new since the version you came from; Everything that changed opens the full list, and Finish setting up follows only when something is left to do. The full notes of each version are in Settings, About, View full changelog.",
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
        shortText: 'Read old conversations in Transcripts',
        title: 'Read an old conversation again',
        body: 'Open **Transcripts** from the sidebar to search every Claude Code and Codex conversation of this computer and open one. Resume opens it in a tab again, and Export saves it as a file.',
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
        shortText: 'Read a conversation as plain text',
        title: 'Chat or plain text',
        body: 'Press **Plain** or Chat beside More at the top of a conversation to change how it reads. Messages, Tools and Files under the title list what it ran and edited.',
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
        shortText: 'The command bar is one row: right-click it',
        title: 'Right-click the command bar',
        body: '**Right-click** the command bar to add a command or a section, or a button to edit, move or hide it. Buttons that do not fit the row go into an N more pill, and Show hidden tools brings hidden tools back.',
        focusHint: 'The command bar above the terminal',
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
        shortText: 'Look closer at a canvas page',
        title: 'Inspect and zoom a canvas page',
        body: 'Use **X-Ray** in the canvas tool row to outline what you point at, or Stealth to name it without drawing on the page. Hold Ctrl and turn the wheel to zoom.',
        focusHint: 'Canvas tool row: X-RAY',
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
        shortText: 'Retry by itself after a usage limit',
        title: 'Carry on after a usage limit',
        body: 'Turn on **Session Watchdog** in Settings, General and the app waits for the limit to reset, then types a retry. It never types while a question or your own unsent text is on screen. It works for Claude Code and Codex, on a machine you added too.',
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
        shortText: 'If letters vanish, press Ctrl+Alt+G',
        title: 'If letters vanish from a terminal',
        body: 'If letters go missing while the backgrounds stay, press **Ctrl+Alt+G** to save a report for a bug. Then turn off GPU rendering in Settings, General, Terminal, and switch tabs once.',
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
        shortText: 'What the Accounts page figures are',
        title: 'Account usage, without the extra calls',
        body: 'The **Accounts** page asks Anthropic nothing when you open it: it shows what open sessions report, a slow check reads idle accounts, and a figure more than 6 hours old says its age. Press Refresh on a card to read that account now. A figure marked ~ is an estimate, because that sign-in has lapsed.',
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
        shortText: "Click an account's card for its details",
        title: 'What an account card shows',
        body: "Click a card on the **Accounts** page for its details, or right-click it to rename it or make it inactive. A card's pie shows how much of the week is used, and a red 5h mark means the 5-hour limit is used up.",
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
        title: 'Saved views of your accounts',
        body: 'Press **New view** on the Accounts page, add rules such as Weekly left or Expires within, then press Save view. It sits beside Availability and All.',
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
        title: 'Mark an account you will not renew',
        body: 'Right-click an account card, choose **Mark as throwaway** and enter the date it drops to the free plan in its details. The card counts the days left, and at midnight after that day the account turns inactive, unless it is your primary or your last active one.',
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
    variants: {
      primary: {
        shortText: 'Editing a running SSH config warns you',
        title: 'Editing a config while it runs',
        body: 'Editing an SSH config with a running or left-running session shows a warning first, and your changes apply at the next start. If you change where it connects, the session in Left running may not be reachable again. Choose **Edit anyway** to go on.',
        focusHint: 'Sidebar: Edit, under More on a saved SSH config row or in its right-click menu',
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
        title: 'Network activity',
        body: "In the interest of transparency, here's every network call the app makes:\n\n• **Rate limits** (`api.anthropic.com/api/oauth/usage`): at most once every 5 minutes for each account, only when statusline is enabled, and on this computer none while the app waits out a rate limit. Uses YOUR Claude OAuth token (read from `~/.claude/.credentials.json`).\n\n• **Idle account check** (`api.anthropic.com/api/oauth/usage`): for Claude Code accounts no session is open on and whose sign-in is still valid. The app's slow background check (one request at a time, at least 10 minutes apart) reads each at most once every 3 hours, or, after a run the app itself made on that account, once 10 minutes have passed since its last reading; and when you press Refresh. Never for an inactive account, and none while Anthropic is rate limiting it. The app itself never renews a sign-in. Opening the Accounts page sends nothing to Anthropic.\n\n• **Usage on your machines** (`api.anthropic.com`): while a tab is connected to a Claude Code session on a machine you added, Claude Code there asks for its account's usage, with the sign-in kept there, which the app never sees: when the figure is 15 minutes old and a session there has worked since (or there is none yet and one has worked), or once after a limit resets, and at least 15 minutes apart, and none while the app waits out a rate limit on this computer.\n\n• **Update check** (`api.github.com`): asks GitHub's public address for new releases, with no sign-in: when the app starts, every 30 minutes, when you come back to its window, and when you press Check for Updates. When you install an update, it is downloaded from GitHub (`github.com`, and its file storage at `release-assets.githubusercontent.com`). The optional GitHub integration talks to GitHub too, only after you connect an account: by default about once a minute for the session in front, every 5 minutes for the others and every 3 minutes for notifications where that sign-in allows them, and Pause syncs stops those three. An open GitHub panel on a session with an issue reads that issue every 20 seconds, paused or not. AI credits usage, if you turn it on, is read when the app starts, once an hour after that, when you press Refresh or change the date it counts from, and, with no figure yet, when you open Tokenomics or sign in to GitHub.\n\n• **Codex's newest version** (`api.github.com`): while Codex is on and set up, 30 seconds after the app starts and every four hours, with no sign-in, so the app can offer the update.\n\n• **Model pricing** (`raw.githubusercontent.com/BerriAI/litellm`): once per 24 hours, to get current Claude and Codex model pricing for cost calculations. Cached locally.\n\n• **Model list** (`raw.githubusercontent.com`, the project's model-data branch): once at start-up, in the background, to pick up new models and corrected labels and prices, with no sign-in. The app keeps the last good copy and falls back to the list that shipped with it.\n\n• **Service status** (`status.claude.com` while Claude Code is on, `status.openai.com` while Codex is on): the public status pages behind the title bar's status pills.\n\n• **Sentinel** (off by default): while it is on, Anthropic's public list of Claude models (`platform.claude.com`) when the app starts, and, for the assistants in use, Claude Code's public changelog (`raw.githubusercontent.com`) and Codex's public release notes (`api.github.com`), all read without any sign-in. The notes are read, and that assistant analyses its own update on the account set for it in Settings, General, when the installed version is newer than the newest one checked. Re-run and Use in its panel do all of this again.\n\n• **Ask Conductor** (Anthropic or OpenAI): only when you ask a question on its card, or press Try again under it. Your question, the parts of the app's guide picked for it, the app's version, your system and which assistants are on go to the assistant Ask Conductor runs on, on the account that assistant's code reviews run on, and no conversation of it is kept.\n\n• **Insights report** (Anthropic or OpenAI): only when you run one. Claude Code or Codex writes it from that account's sessions, with that account's own sign-in, and Run all adds one run that compares the reports.\n\n• **Codex usage check** (`chatgpt.com`, and with some Codex versions OpenAI's content storage, an address under `oaiusercontent.com`): in the app's slow background check of idle accounts, each account at most once every 3 hours, or, after a run the app itself made on that account, once 10 minutes have passed since its last reading; and when you press Refresh. A Codex account you add or sign in to again is usually checked within about ten minutes. For a Codex account you added, signed in with ChatGPT, with no session or review on it, Codex checks that account's usage and reads its list of models (the list at most once every 6 hours), with its own sign-in. Codex also reads that list in one such account when you press Re-run in Sentinel's panel, or when the app checks for Codex and finds it. Opening the Accounts page sends nothing.\n\n• **chatgpt.com sign-in** (`chatgpt.com`, and the sign-in pages it sends you to): only when you sign a Codex account in to chatgpt.com in the app, or open chatgpt.com in its browser pane, with that account's own sign-in in its own browser storage here. Nothing is copied from your own browser.\n\n• **claude.ai**, and the sign-in pages it sends you to: only when you sign an account in to claude.ai in the app, or open its page there, with that account's own sign-in.\n\n• **Your machines**: SSH to each machine you add, one ping to it when it stops answering, and one when this computer's network changes while it is out.\n\n• **Web pages** (any site): the pages you or a session open in the app, in the browser pane or in the Conductor browser that sessions use (your own Chrome or Edge, which makes its own requests besides), and a check that a page in the browser pane answers.\n\n• **MCP server**: the app's own server for your sessions' tools, at `127.0.0.1:19333`, never reachable from the network. A session on a machine you added reaches it over the app's SSH connection.\n\n**The app sends NO telemetry, analytics, or usage data.**",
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
        title: 'Run a command first on a machine',
        body: 'A **Terminal only** config on a machine runs its After connecting command first and leaves you at the shell when it ends. A Claude Code or Codex config runs it before the assistant starts, and the tab says why if it fails or you stop it with Ctrl+C. End a command that can fail for a harmless reason with `; true`.',
        focusHint: 'Edit config: More, Startup, After connecting',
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
        shortText: 'A saved sudo password works on a machine',
        title: 'Sudo passwords on a machine',
        body: "Save a **Sudo password** under More, Secrets, and a plain sudo in a config's After connecting command is answered with it, except in a container config. It is never typed into the terminal or shown, and any other sudo asks in the terminal. On a Mac, a saved sudo password has not been tried yet.",
        focusHint: 'Edit config: More, Secrets, Sudo password',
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
        title: 'See what runs behind the app',
        body: "Press **Services** in the title bar, or in the Statuses list while the bar is folded, for one card for each machine, This computer first, with everything that runs there. A service that could not start says why, and the MCP server row has Relaunch, which starts it again without restarting the app. A card's menu has Open machine, which shows that machine on the Machines page.",
        focusHint: 'Title bar: Services, in the first group',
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
        shortText: 'One button holds the title bar statuses',
        title: 'The Statuses button',
        body: 'Press **Statuses**, left of the theme button, to see every status and pin the ones you want on the bar. A status you did not pin slides out only when it has news. The same choice is in Settings, General, Defaults, under Theme.',
        focusHint: 'Title bar: the Statuses button',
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
        shortText: 'See your machines and what runs on them',
        title: 'The Machines page',
        body: 'Open **Machines** from the sidebar for a card for each computer, with its state, its sessions and its accounts. Press a card for its bar: for This computer it lists the terminals and sessions running here, with End.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Left rail: the Machines icon',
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
        title: 'Sessions through the session helper',
        body: 'Each Claude Code or Codex session on this computer runs inside the **session helper**, launched exactly as before. The **Machines** page lists them under their tab names, each with its account and **End**.\n\nOn Windows such a session outlives a crash: it waits 30 minutes for the app, and when you open it again the tab comes back on the same running session. On a Mac or Linux it is ended after a crash and its tab resumes the conversation. It does keep running if the app only freezes for a while, and each tab shows it again once the app answers. If a tab\'s session was lost all the same, the tab starts it again by itself, at most once a minute, with nothing said, and a Claude Code tab resumes its conversation. Lost again within that minute, it is not restarted: its status line says **Disconnected**, with **Reconnect**. On Windows, ending one also ends every program it started, even one in a window of its own. SSH sessions are not affected; Terminal only tabs and partner terminals on this computer are held by the session helper too.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'The Machines page, under This computer',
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
        title: 'Remote sessions through the session helper',
        body: 'There is no setting: every Claude Code SSH tab runs through the session helper on its machine; a saved shape it cannot run starts nothing and says why (below). On the **Machines** page press **Add a machine** (a Linux machine, a Mac or a Windows machine, x86-64 or arm64) and give its address, user and port, **Key file** or **Saved password**, and a name, or **Fill from config** from a saved SSH config. With **Key file**, type a key\'s path or **Browse** for it; left empty, your own SSH keys are used. With **Saved password**, type the password, or leave it empty and ssh asks the first time it connects; the app keeps it in its credential store. A config that keeps a password signs in with it too (the app answers ssh\'s own password prompt for that machine; its host key must be known here first, and **Add a machine** accepts it at the machine\'s first connection). A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for in a dialog when you press Add, Check or Remove or open a tab there; tick **Keep** and a reconnect uses it for the rest of the run. A Claude Code tab on a config for that machine then starts with nothing typed into the host\'s shell (a Codex config runs there too, through the helper only), and comes back after a dropped connection with what you missed. An **SSH Persistent** tab is kept there until you end it: choose **Leave running** when you close it, or quit, and it comes back where it was; the **Machines** page lists it, with **End**. Where the machine\'s bar reads **Off** for SSH Persistent, under **Connection** (a Linux machine whose logind ends your processes when you log out, or a Windows machine that ends a session when its connection closes), such a tab still goes through the helper, ends with its tab or its connection, and its next start carries on with its conversation.\n\nIts **status line**, **hooks** and the **app\'s tools** (the Agent Canvas, the browser, and image paste and Snap) go through the helper too. Its status line names your account there. When this computer holds that account, the **Accounts** page counts it **In use**, with the 5-hour and weekly figures the tab reports, and the tab shows the reading this computer holds of it (otherwise it says **not available**). A **Terminal only** tab and the **partner terminal** go through the helper too, as plain terminals that end when you close them. A config whose machine is not set up asks first when you start it: **Set up this machine**, with **Set up and start**, and the session then starts by itself; a saved shape the helper cannot run (a command that opens a shell as another user or on another machine, a password sign-in the app cannot run) starts nothing and says its state: **Opens a shell**, **No password sign-in** or **Update ssh** (ask about it in the Feature Guide).\n\nEach machine is named after itself; press the pencil on its card to give it your own name. Its card leads with the mark of its system (Ubuntu, Rocky Linux, Debian, Fedora, a Raspberry Pi, the Linux penguin, a plain laptop outline for a Mac, or the Windows mark), and its bar says when it was last seen, or that it is **Unreachable**.\n\nAfter an app update, the helper on each machine updates itself when a tab next starts there, the tab\'s screen held back while its status line says **Updating helper**; **Check** does the same. Either one removes the earlier copies of the helper there that no session there still uses, and the files of ended sessions.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: 'Machines, Other machines, Add a machine',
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
        title: 'Add a Mac as a machine',
        body: 'Turn on **Remote Login** on the Mac, then press Add a machine on the Machines page and give its address, user and sign-in. Keep projects outside Documents, Desktop, Downloads and iCloud Drive, because macOS keeps programs started over SSH out of them. Its sessions run through the session helper.',
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: "Machines: Other machines, a Mac's card",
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
        title: 'Add a Windows machine',
        body: "Turn on **OpenSSH Server** on the Windows machine, then press Add a machine on the Machines page. Give a session's folder there as a drive path, or under your home folder, as in `~/My Work`. To sign an account in there, connect with a saved password, not a key.",
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
        focusHint: "Machines: Other machines, a Windows machine's card",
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
        shortText: 'Restart applies a waiting update',
        title: 'Restart to update',
        body: "Press **Restart** on a session's status line, or in its card's right-click menu, to start Claude Code or Codex again on the same conversation (a new one if its config has New conversation each time), installing a waiting update first. It warns you before anything stops. Reconnect only attaches to a session the machine kept.",
        focusHint: 'A session: Restart, at the right of its status line',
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
        title: 'Accounts on a machine',
        body: "Open an account on the **Accounts** page, then choose Sign in on the machine in its Machines row's menu. The sign-in happens in a tab there and stays on that machine. A machine's bar on the Machines page lists the accounts signed in there, with Sign out.",
        actionLabel: 'Open the Accounts page',
        actionTarget: 'accounts',
        focusHint: 'Accounts: a card, then Machines',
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
        shortText: 'Switch account works on a machine too',
        title: 'Switch account on a machine',
        body: 'With two or more accounts of the session\'s assistant, right-click a session on another machine and choose **Switch account**, or press the account at the left of its status line. One not signed in on that machine has Sign in, and once you have signed in the session goes on to it by itself.',
        actionLabel: 'Got it',
        focusHint: 'Right-click a session on another machine',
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
        shortText: 'Keep running keeps sessions through an update',
        title: 'Sessions that live through an update',
        body: 'Choose **Keep running** when the app asks before an update, then finish the installer soon: a Claude Code or Codex session waits 30 minutes for the new version, a plain terminal two minutes. Close all ends them instead.',
        actionLabel: 'Got it',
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
        shortText: 'The tray icon says how your sessions are',
        title: 'The icon by the clock',
        body: `An **${APP_NAME}** icon sits in the notification area by the clock, and stays while sessions are held after the app closes. Green means running, amber means the app is not answering or sessions are waiting for it, and red means one ends within 5 minutes. Right-click it to open the app, or to end all sessions, which asks first.`,
        actionLabel: 'Got it',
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
        title: 'Signing in through a private window',
        body: 'Most sign-in links the app opens go to a **private window** of your default browser, so it does not start from the account you are already signed in as. Close your other private windows first, because they share one sign-in. If none can open, it says Normal window.',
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
        title: 'What uninstalling removes',
        body: "The Windows uninstaller's second page, **Your data**, asks whether to keep or remove your data and resources folders, and keeping them is the default. Every uninstall also removes the updates the app downloaded and the in-app browser's temporary files. Your Claude Code, Codex and SSH folders are never touched.",
        actionLabel: 'Got it',
        focusHint: 'Windows Settings: Apps, then Uninstall',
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
        title: 'Removing the app leaves its folders',
        body: 'A Linux install has no uninstaller: removing the app leaves its folders. For a clean start, delete `~/.ai-code-conductor` (`~/.claude-conductor` on an old install) and `~/.config/claude-conductor`. Folders you chose at setup stay where you put them, and your Claude Code, Codex and SSH folders are not part of this.',
        bodyMac: 'A Mac has no uninstaller: deleting the app leaves its folders. For a clean start, delete `~/Library/Application Support/AI Code Conductor` (`.../Claude Conductor` if you upgraded), `~/Library/Application Support/claude-conductor` and `~/.ai-code-conductor`. Your Claude Code, Codex and SSH folders are not part of this.',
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
        shortText: 'Check a prompt before it is sent',
        title: 'Prompt buttons that wait for you',
        body: 'Set **Prompt buttons** to Type it only in Settings, Custom Commands, and a button puts its text in the prompt for you to send with Enter. Shell line buttons always run.',
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
        focusHint: 'Settings, Custom Commands: the Commands card',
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
        title: 'Send one message to many sessions',
        body: 'Press the megaphone at the start of the buttons for All configs, write your message and press Send. Pick All, Local or Remote first, or Choose sessions to open **Send announcement to** and tick them.',
        focusHint: 'The command bar: the megaphone',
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
        shortText: 'Compact view: more buttons on one row',
        title: 'A compact command bar',
        body: 'Right-click the command bar and tick **Compact view** to show each button as its symbol alone. Point at a button to see its name.',
        focusHint: 'The command bar: right-click it',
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
        title: 'Put sessions and configs in your order',
        body: "**Drag** a session, a saved config or a group's header to a new place in its own list. Or give it the focus and press Alt+Up or Alt+Down; the tab strip follows the same order.",
        bodyMac: "**Drag** a session, a saved config or a group's header to a new place in its own list. Or give it the focus and press Option+Up or Option+Down; the tab strip follows the same order.",
        focusHint: 'The sidebar: a session, a saved config or a group header',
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
        title: 'Search the sidebar',
        body: 'When the sidebar list is longer than the panel, press **Search** and type part of a name. Up and Down move through the matches, Enter opens one and Escape clears.',
        focusHint: 'The sidebar: Search, in the row under Saved and Running, while the list is longer than the panel',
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
        shortText: 'Compact view fits more in the sidebar',
        title: 'Compact sidebar',
        body: 'Right-click the sidebar and tick **Compact view**, or turn on Compact sidebar in Settings, General. Everything there is drawn about half as tall.',
        focusHint: 'Right-click the sidebar: Compact view',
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
        shortText: 'Switch account: carry on, or start anew',
        title: 'Take a conversation to another account',
        body: 'Switching the account of a Claude Code tab asks whether to **Carry conversation** or start a New conversation; from one account to another, your MCP servers come along either way. Carrying copies its history, including files Claude read, to that account. While work runs there or a question is open, the switch asks about that first, and Cancel changes nothing.',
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
        title: 'Let a channel send messages to Claude Code',
        body: "Put an argument such as `--channels plugin:telegram@claude-plugins-official` in a config's Arguments, under More, Startup, to let that channel send messages into the session. Load only channels you trust: messages can arrive that nobody typed, and a channel that relays permission prompts can answer them. A tab with a channel wears an **inbound-arrow mark**.",
        actionLabel: 'Got it',
        focusHint: 'Edit config: More, Startup, Arguments',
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
        title: 'Claude Code options in a config',
        body: "Under More, Startup, a config's **Arguments** take `--mcp-config=<file>`, `--plugin-dir=<folder>`, `--plugin-dir-no-mcp=<folder>`, `--strict-mcp-config`, `--agent=<name>`, `--teammate-mode=in-process` and `--allow-dangerously-skip-permissions`. Give a file or folder as its full path on the machine the session runs on, after the = sign. Any other option is taken as you type it, such as `--verbose`, or refused with its own reason on hover.",
        actionLabel: 'Got it',
        focusHint: 'Edit config: More, Startup, Arguments',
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
        title: 'Rename a machine',
        body: "Press the **pencil** on a machine's card on the Machines page and press Enter to keep the name. An empty name brings back the machine's own.",
        actionLabel: 'Open Machines',
        actionTarget: 'machines',
      },
    },
  },

  // 2.1.3-beta.43: a machine says what it is missing.
  {
    id: 'tip.machine-setup',
    map: 'machines.setup',
    category: 'advanced',
    complexity: 'simple',
    priority: 22,
    variants: {
      primary: {
        shortText: 'A machine says what it still needs',
        title: 'What a machine still needs',
        body: 'After a Check, a card on the Machines page can read **2 to set up**, and so on. Press that count to see each missing setting, what it is for and where to change it on the machine.',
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
        shortText: 'Copy a wrapped command as one line',
        title: 'Copy one line, or copy as shown',
        body: 'Copying from a Claude Code or Codex session joins a wrapped command back into one line. **Shift+right-click** a selection for Copy one line or Copy as shown.',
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
        shortText: 'A kept session lives through the helper update',
        title: 'Kept sessions and updates',
        body: 'After an app update, the session helper on a machine updates itself when a tab next starts there. A session kept there with **Persistent** keeps running through it and its tab comes back to it.',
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
        shortText: 'Claude Code tabs can start in PowerShell',
        title: 'When a tab misses your PowerShell setup',
        body: 'On Windows a Claude Code tab starts without PowerShell when Claude Code is the native install, and what your profile sets in the environment still applies (on an account you added, not what decides which account signs in). If something else your profile sets up is missing, turn on **Start in PowerShell** in Settings, General, Terminal. Then restart the tab.',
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
        shortText: "A tab's notices rise from its status line",
        title: 'Where a tab shows its notices',
        body: "A tab's notices rise from the left of its status line and stay while you point at them. A prompt or announcement that was not sent, and a canvas decision, have three dots with **Copy line**. A tab with a notice waiting for you wears an amber dot.",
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
        shortText: 'The app records each freeze',
        title: 'When the app freezes',
        body: 'The app notes each freeze of 2 seconds or more, and Services in the title bar says Slow when it is slow now; press it to open that line. To report one, press **Copy** on the This week line in Services, Advanced, which covers the last seven days.',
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
        shortText: 'After an update, stopped sessions are named',
        title: 'What came back after an update',
        body: 'After you press Resume or Keep running, your sessions come back behind one **Restoring** cover that counts them. One that would ask you something is kept and starts when you open its tab. If one stopped while the app was closed, a notice at the top right names it, in amber, with why, until you press Dismiss.',
        actionLabel: 'Got it',
      },
    },
  },

  // 2.1.3-beta.43: the app log and its button.
  {
    id: 'tip.app-log',
    map: 'app.minute.open-logs',
    category: 'transparency',
    complexity: 'simple',
    priority: 13,
    variants: {
      primary: {
        shortText: 'Where the app writes what it did',
        title: 'The app log',
        body: "Press **Open logs folder** in Settings, General, App log, to see the app's own log. It names the session, machine and account a line is about, by name and never by address, and each minute notes memory and processor use.",
        actionLabel: 'Open Settings',
        actionTarget: 'settings',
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
        title: 'Choose what comes back',
        body: "When you open the app again after a quit, **Resume sessions** lists your saved sessions, all ticked; press one to leave it out, then Resume. Don't open opens none of them. Nothing is ended or deleted either way.",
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
        shortText: "The tab's name is Claude Code's session name",
        title: 'One name for the tab and the session',
        body: "Claude Code takes the **tab's name** as its session name and keeps it through Restart, resume and an account switch. Type /rename in Claude Code and the tab takes the new name too, while a name you give the tab here reaches Claude Code at its next start.",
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
        shortText: 'Ask Conductor shows your machines live',
        title: 'Your machines and accounts in Ask Conductor',
        body: 'On Claude Code 2.1.337 or later, Ask Conductor shows your machines and accounts in a band above its prompt. Type **/machines** or /accounts for the same as a panel, and press Esc to close it.',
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
        shortText: 'Every menu takes the same keys',
        title: 'Use menus with the keyboard',
        body: 'On a row with a right-click menu, press **Shift+F10** or the menu key to open it. Move with the arrow keys and press Enter; Escape or Tab closes it.',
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
        shortText: 'Change model and effort from the status line',
        title: 'Model and effort on every session',
        body: "Click **Model** or Effort on a session's status line to change it, and set a starting value in the config. Claude Code takes the change at an empty prompt, and Codex 0.164.0 or later at once or from the next turn.",
        focusHint: "A session's status line",
      },
    },
  },

  {
    id: 'tip.account-models',
    map: 'status-strip.effort',
    category: 'sessions',
    complexity: 'simple',
    priority: 57,
    requires: ['sessions.create-config'],
    variants: {
      primary: {
        shortText: 'Which models an account can use',
        title: 'The models your account can use',
        body: "The **Model** menu, on a session's status line and in the config editor, offers what that account is served. A Codex account shows its own list once the app has read it. A Claude model that only some accounts get is listed once a session on the account has had an answer from it.",
        actionLabel: 'Go to your sessions',
        actionTarget: 'sessions',
        focusHint: "A session's status line",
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
        shortText: "A Codex session shows its account's credits",
        title: 'Codex credits on the status line',
        body: "A Codex session's status line shows the account's **credits** after its limits, counted in Codex credits and never money. The refresh in its header checks the account's sign-ins again.",
        focusHint: 'A Codex session\'s status line, after its meters',
      },
    },
  },

  // 2.1.3-beta.43: Persistent in the Effort menu.
  {
    id: 'tip.codex-persistent',
    map: 'status-strip.effort',
    category: 'sessions',
    complexity: 'intermediate',
    priority: 52,
    provider: 'codex',
    requires: ['sessions.codex-config'],
    variants: {
      primary: {
        shortText: 'Keep Codex working until you stop it',
        title: 'Persistent mode for Codex',
        body: "Where Codex offers it for the model, the Effort menu on a Codex session's status line ends with **Persistent**. Press it to keep Codex working until you stop it, and press it again to turn it off.",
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
        shortText: 'Your Codex settings reach added accounts',
        title: 'Your own Codex settings, in every account',
        body: "Your own **config.toml** and AGENTS.md reach each Codex account you add, from its next start. Your tool connections come too, and a token written in your settings is copied with it. Turn off Use the tools from your own Codex settings in one account's details to drop them from its next start, except a tool you changed there.",
        actionLabel: 'Open Accounts',
        actionTarget: 'accounts',
        focusHint: "Accounts: a Codex account's details",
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
        shortText: 'Scroll to the top for earlier lines',
        title: 'Earlier lines of a terminal',
        body: "A terminal keeps its newest 1,000 lines; scroll to the top to read the earlier ones, then press **Live** to go back. Where they do not reach the start, the tab's Transcripts hold the rest.",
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
        shortText: 'The Orchestration preview is a guided walk',
        title: 'Walk through an orchestrated project',
        body: 'The **Orchestration preview**, first on the left rail, walks through an orchestrated project in eight chapters, drawn from sample data. Nothing in it is real and nothing starts.',
        focusHint: 'Left rail: the first icon of the group',
      },
    },
  },
]
