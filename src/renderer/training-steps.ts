import type { OnlyAssistant } from './onboarding/provider-choice'

/** Logical group used in the hero breadcrumb. Keep small -- one of these. */
export type TrainingSection =
  | 'getting-started'
  | 'productivity'
  | 'integrations'
  | 'admin'
  | 'tips'

export const SECTION_LABELS: Record<TrainingSection, string> = {
  'getting-started': 'Getting started',
  productivity: 'Productivity',
  integrations: 'Integrations',
  admin: 'Admin & data',
  tips: 'Tips & shortcuts',
}

export interface TrainingStep {
  id: string
  title: string
  sinceVersion: string
  /** Bullet copy. Used by the legacy renderer + as a fallback when the
   * richer hero fields below aren't filled in. */
  bullets: string[]
  screenshotFilename: string
  /** Hero-layout fields. All optional so legacy steps keep working until
   * each is migrated. When `summary` is present the renderer uses the
   * hero layout; otherwise it falls back to the flat bullets list. */
  section?: TrainingSection
  /** One- to two-sentence what-is-this paragraph shown under the hero
   * screenshot. Reads better than a flat bullet list as the opener. */
  summary?: string
  /** Bullets used in the "Highlights" column of the hero layout. If
   * omitted the renderer falls back to `bullets`. */
  highlights?: string[]
  /** Right column of the hero layout. Each entry is a label + short value
   * (button location, keyboard shortcut, menu path, etc.). */
  howToTrigger?: { label: string; value: string }[]
  /** Optional callout shown below "How to open" -- pull-quote style. */
  proTip?: string
  /** P4.11 (row 14): the card is about something only Claude Code has in this
   *  release, so it is not shown while Codex is the only assistant in use (as
   *  WhatsNewV2Step's needsClaude hides a line). The phase that brings the
   *  feature to Codex lifts it (Insights: P4.7). */
  needsClaude?: boolean
  /** P4.11: the card is about something that needs Codex as well (Code
   *  review needs both), so it is not shown while Claude Code is the only
   *  assistant in use. The Codex card itself stays, as What's New keeps its
   *  Codex lines for a Claude-only user (P4.11 review, P411-2). */
  needsCodex?: boolean
  /** P4.11: the card's copy while Codex is the only assistant in use, for a
   *  card that also holds lines about Claude Code only; each field given
   *  replaces the card's own. */
  withoutClaude?: Partial<Pick<TrainingStep, 'summary' | 'highlights' | 'bullets' | 'howToTrigger' | 'proTip'>>
}

export const trainingSteps: TrainingStep[] = [
  {
    id: 'session-options',
    title: 'Session Configuration',
    // Re-versioned for the 2.1 dialog rebuild: currentTrainingVersion() is the
    // MAX sinceVersion across steps, and getNewSteps() returns only steps newer
    // than the version the user last saw. With every step pinned at <= 2.0.0,
    // nobody already on 2.x was ever shown the rebuilt dialog.
    sinceVersion: '2.1.0',
    section: 'getting-started',
    summary:
      'Every workspace starts as a saved config, made in the config editor. The tabs at the top choose what it runs -- Claude Code, Codex, or Terminal -- and the **Machine** row says where: **This computer**, or a machine you added (with **Persistent** on, a machine that can keep sessions holds it until you end it, and the app goes on trying the machine after a dropped link; without it, the session comes back when the link returns within about 95 seconds). **More** holds the rest, in five groups. A config carries its label, colour, folder, model and effort, plus permissions and any extra CLI arguments.',
    highlights: [
      'Pick a **Model** per config; the menu lists what is currently available, newest first, with older versions under **More versions**',
      '**Effort** is a config field (low, medium, high, xhigh, max, ultracode; a Codex config offers the levels its model runs); change it live with **Effort** on the status line, which types `/effort`. The card shows the current level',
      '**Model** and **Effort**, on every session\'s status line, are menus: Model folds the older versions under **More versions**, and Effort lists only the levels the running model runs, its tick that session\'s own',
      'Where a config runs is the **Machine** you pick, never a typed address, and **Persistent** is a switch in its **Session behaviour** group -- one editor, full Claude support everywhere',
      'A config on a machine also has **Runs on**: **Host**, or **Container** the app execs into for you (engine, name, optional directory, sudo)',
      '**Terminal only over SSH** is a terminal and nothing more: an **After connecting** command runs first, in the machine\'s login shell, with no launch questions, and quitting closes Terminal only tabs and partner terminals without typing into them',
      '**Multi spawn**, in the config\'s **Session behaviour** group, decides whether the config can run more than one session at a time. Off by default: its row then gets a copy count you can launch several at once from, and without it a running config declines a second launch and says so',
      '**Restart**, at the right of every session\'s status line, ends the assistant where it runs and starts it again on the same conversation, on this computer or on a machine; every press asks first, with **Tell session** for a busy one, and a tab its machine keeps has **Reconnect** beside it',
      'Closing or updating the app lists each session it would end that is still working, with **Tell session** (asks it to stop its background agents and commands, then write a resume prompt) and **Go to tab**',
      'When the app opens again, **Resume sessions** lists your saved sessions: untick one to leave it out. After **Resume**, as after an update, they come back together behind one **Restoring** cover; a notice at the top right of the tabs names a session that stopped in the update. The tab\'s name is the session\'s name: **/rename** in Claude Code renames the tab',
    ],
    howToTrigger: [
      { label: 'Create', value: 'Saved tab → + New → Config' },
      { label: 'Edit', value: 'More (…) on a config, or right-click → Edit' },
      { label: 'Pin', value: 'Right-click a config → Pin to Quick Start' },
      { label: 'Launch several', value: 'Select (under Saved and Running) → tick → Start' },
      { label: 'Find', value: 'Search, while the list is longer than the panel' },
      { label: 'Compact view', value: 'Right-click the sidebar → Compact view' },
    ],
    proTip:
      'Drag a folder onto the sidebar to create a working-directory config in one drop -- fastest way to bootstrap a new project session.',
    bullets: [
      'Create **saved configs** with custom working directories and models',
      'Effort is **live** -- pick a level from **Effort** on the status line (it types `/effort`); the level shows on the card and on Effort',
      'Connect to remote machines via **SSH** with full Claude support -- same statusline, account and usage as a local session',
    ],
    withoutClaude: {
      summary:
        'Every workspace starts as a saved config, made in the config editor. The tabs at the top choose what it runs -- Codex, or Terminal -- and the **Machine** row says where. **More** holds the rest, in five groups. A config carries its label, colour, folder, model and effort, plus permissions and any extra CLI arguments.',
      highlights: [
        'Pick a **Model** per config; the menu lists what is currently available, newest first, with older versions under **More versions**',
        '**Effort** is a config field, with the levels the config\'s model runs; on a running Codex session **Model** and **Effort** on the status line apply a pick at once (Codex 0.164.0 or later) or open Codex\'s own picker. The card shows the current level',
        'Codex sessions run on this computer, or on another machine through the session helper (a preview); a Terminal only config can also connect over **SSH**',
        '**Terminal only over SSH** is a terminal and nothing more: an **After connecting** command runs first, in the machine\'s login shell, with no launch questions, and quitting closes Terminal only tabs and partner terminals without typing into them',
        '**Multi spawn**, in the config\'s **Session behaviour** group, decides whether the config can run more than one session at a time. Off by default: its row then gets a copy count you can launch several at once from, and without it a running config declines a second launch and says so',
        '**Restart**, at the right of every session\'s status line, ends the assistant where it runs and starts it again on the same conversation; every press asks first, with **Tell session** for a busy one',
        'Closing or updating the app lists each session it would end that is still working, with **Tell session** and **Go to tab**',
        'When the app opens again, **Resume sessions** lists your saved sessions: untick one to leave it out. After **Resume**, as after an update, they come back together behind one **Restoring** cover; a notice at the top right of the tabs names a session that stopped in the update',
      ],
      bullets: [
        'Create **saved configs** with custom working directories and models',
        'Effort is a config field; on a running Codex session **Model** and **Effort** on the status line apply a pick at once (Codex 0.164.0 or later) or open Codex\'s own picker',
        'Codex sessions run on this computer, or on another machine through the session helper (a preview); a Terminal only config can connect over **SSH**',
      ],
    },
    // The picture of the old session dialog no longer matches this step's words, so the app's own hero stands in until the editor is recaptured.
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'multi-account',
    title: 'Multiple Accounts',
    sinceVersion: '1.5.26',
    section: 'getting-started',
    // Claude accounts; Codex accounts are on the Providers and Accounts card.
    needsClaude: true,
    summary:
      'Run more than one Claude account side by side. Your existing login is captured into a protected primary account on first run, and every session runs under a saved, isolated account, so signing in to one never disturbs another or your default login.',
    highlights: [
      'Pick the account at **launch time** -- the first time a session spawns this run, a small dialog asks which account to use, listing them as Switch account does (pre-set to the session\'s own account, else the primary; the last one you used shows above it as **Most recent**, with **Use**)',
      'Add an account by running `/login` in a session: The app detects the new login and offers to save it as a separate named account',
      '**Per-session isolation** -- each session gets its own private home, so two sessions on different accounts never cross over',
      'Your **primary** account (the one captured on first run) is protected and can never be deleted',
      'Memory, settings, and history stay **shared** across all accounts',
      '**Switch account** moves a running session to another account: right-click the session, or click the account at the left of its status line or in its header. The accounts not in use come first, the least used of the week at the top, each with its share of the week and the hours to its reset; one that is not signed in on that session\'s machine has **Sign in**, and the session goes on to it once you have signed in',
      'The **Accounts** page (Accounts on the rail) shows every account as a card, grouped In use, Available and Not usable now and in the order of the week, each saying how much of its week is used. Save a view of your own. The usage strip at the foot shows one pill per person, grouped by provider',
      'The app never renews a sign-in itself: Claude Code **renews it when you open a session** on the account. An idle account whose sign-in has lapsed shows its last reading as an **estimate**, and its details say **Sign in again**, with the reason, only when you must',
    ],
    howToTrigger: [
      { label: 'Choose at launch', value: 'Start a session → account dialog' },
      { label: 'Switch a running session', value: 'Right-click the session → Switch account, or click the account at the left of its status line' },
      { label: 'Add an account', value: 'run /login in a session, or Add account on the Accounts page' },
      { label: 'Manage', value: 'The Accounts page (click an account\'s card for its details: its name and colour, and Group and links)' },
      { label: 'Accounts', value: 'Click the person icon on the left rail' },
    ],
    proTip:
      'Give each account a friendly name and a distinct colour: click its card on the Accounts page and change them in its details. The colour follows the account onto the session card, the statusline, and the launch picker so you always know which login a session is on.',
    bullets: [
      'Run **multiple Claude accounts**; pick which one a session uses when it launches',
      'Add accounts by running **/login** in a session, or with Add account on the Accounts page',
      'Each session is **isolated** -- signing in to one never touches the others or your default',
      'Name and colour each account on the **Accounts** page; memory and history stay shared',
      'Every account\'s limits on the **Accounts** page, one card each, Claude Code and Codex side by side when both are on',
    ],
    // No dedicated account-picker capture exists yet. (Future capture:
    // step-accounts.jpg / the launch-time account picker.)
    // step-security.jpg shows the old Settings rail, which still lists the
    // Codex page this release retired, so the neutral shell shot stands in
    // until a recapture.
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    // WP2 (2.1.1): the one Accounts surface for both providers -- the
    // Providers card (on/off, installed version, install commands) and the
    // Codex accounts beside the Claude ones.
    // Pinned at 2.1.1 (the guide's "since 2.1" chip) and NOT higher, on
    // purpose. Nothing opens the tour by itself after an update any more:
    // onboarding's settle stamps lastTrainingVersion (onboarding/settle.ts),
    // and App opens the walkthrough only from the Feature Guide's Feature
    // tour, which shows every card. A sinceVersion above the 2.1.1 that
    // existing profiles already hold would show them nothing. (It no longer
    // holds the boot chain either: PR 4 VM final took the tour-due wait out of
    // utils/bootGates.ts, since nothing opens the tour by itself.)
    id: 'provider-accounts',
    title: 'Providers and Accounts',
    sinceVersion: '2.1.1',
    section: 'getting-started',
    summary:
      'One place for both assistants. Settings, Accounts starts with a Providers card: turn Claude Code and Codex on or off, and see whether each is installed and which version. Your accounts themselves, Claude Code and Codex, each Codex account with its own sign-in, are on the Accounts page; an assistant that is off shows one line there saying so.',
    highlights: [
      'Turn **Claude Code** or **Codex** on or off; at least one stays on, and a provider cannot be turned off while anything of it is running',
      'Click an account\'s card on the **Accounts** page for its details: change its name and colour there, and **Group and links** sets its group or links it to another of your accounts, Claude or Codex; its details name the tabs running on it, under **Running**',
      'A provider that is off starts nowhere: its configs say why, and a tab restored for it reads **Not started** until you turn it back on and Restart the tab',
      'Claude Code or Codex missing, or Codex too old? Its row lists the install or update commands, the publisher\'s own installer first, each with **Run it for me** and **Copy**',
      '**Add account**, then **Codex account**, on the Accounts page: sign in with ChatGPT or an API key, then give it a name, or say it is the same person as an account you already have',
      'A Codex account\'s details have **Sign in again** and **Check sign-in** under **Sign-in**, and the **Active** switch; their menu (the three dots) has **Make default**, **Make reviewer**, **Sign out of Codex** and, once the account is inactive, **Archive**. Archived accounts wait under **Archived** in Settings, Accounts, each with **Restore**',
      'An account whose sign-in reads **Needs attention** (point at it for why) may have a new kind of sign-in (say, an API key where it had a ChatGPT sign-in), or be signed in as another ChatGPT account; **Still my account**, in its details, checks it again and confirms it, unless that sign-in is already another account here (see Known issues in the Feature Guide)',
    ],
    howToTrigger: [
      { label: 'Providers', value: 'Settings -> Accounts (the Providers card)' },
      { label: 'Add a Codex account', value: 'The Accounts page -> Add account -> Codex account' },
      { label: 'First run', value: 'A fresh install asks: Which assistants will you use?' },
    ],
    proTip:
      'Only use one assistant? Switch the other off on the Providers card: its configs and tabs then say so plainly instead of failing to start, and you can switch it back on at any time.',
    bullets: [
      '**Providers card** -- Claude Code and Codex on or off, installed or not, and which version',
      'Your **Claude accounts** and **Codex accounts** on one page',
      'A provider that is off **starts nowhere**, and says why',
      '**Add account** for Codex, with ChatGPT or an API key',
    ],
    // No capture of Settings, Accounts or the Accounts page exists yet, and
    // step-security.jpg shows the retired Settings rail, so the neutral shell
    // shot stands in. (Future capture: step-provider-accounts.jpg.)
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    // 2.1.3-beta.27: the Accounts page, one line
    // per account. Pinned at 2.1.3 for the reason the Machines card gives:
    // nothing opens the tour by itself after an update, so the pin only sets
    // the guide's "since 2.1" chip. Every line that names Claude names Codex
    // too, so the card reads as written with Codex alone.
    id: 'accounts',
    title: 'Accounts',
    sinceVersion: '2.1.3',
    section: 'getting-started',
    summary:
      'Every Claude Code and Codex account as a card, with its usage and its sign-ins, and each account\'s details in a bar on the right. Open it from the **person icon** on the left rail.',
    highlights: [
      'Cards in two columns, each with one pie of its week and the share used beside it (a red **5h** mark beside it only while the 5-hour window is used up and the week is not), the hours to its reset as one number (**Resets 100 h**) and its sign-in, with a **sign in** button when that sign-in has ended',
      'Three groups: **In use** (a session is open on the account now, here or over SSH), **Available** (free to start on) and **Not usable now** (out of a limit until a time, to sign in again, or inactive). In each, accounts are in the order of their week; the 5-hour window counts only while it is used up and the week is not',
      '**Availability** (with **Hide in use**), **All** and your own saved views choose what is listed, and while you have accounts of both, the chips **Claude** and **Codex** list one assistant\'s; **New view** builds one from rules such as **Weekly left**, **Throwaway** or **Expires within**',
      'Click a card for its **details** in the right bar: its name and colour, the **Active** switch, its usage, how it signs in, with **Sign in again** or **Check sign-in**, its claude.ai or chatgpt.com sign-in, the **Machines** it is signed in on, the tabs **Running** on it, and **Throwaway**; the details\' menu (the three dots) holds the rest',
      'Most sign-in links open in a **private window** of your default browser: a Claude account\'s own link from a sign-in tab on another machine opens in that account\'s window in the app (when this computer holds the account and it does not sign in with SSO), and a Codex browser sign-in on Windows and macOS opens your normal browser; where no private window could open, the tab or dialog says **Normal window**, with the reason on hover',
      '**Machines**: how many machines the account is signed in on (**2 signed in**), each with **Open**. Its menu signs the account in on a machine (**Sign in on** the machine). **Adopt** makes an account\'s folder on another machine this computer\'s own again, where that folder carries the mark of an earlier install on this computer (**Earlier install**); use it only when the folder is yours, and the app asks first',
      'A window past its reset with no newer reading says **No reading since reset**, with the age of its last reading, never 0%; **Refresh**, on its card and in its details, reads that one account now',
      'A state that needs a sentence shows as a word or two, such as **Needs attention** or **Cannot run reviews**; point at it for the sentence',
      'Right-click a card (or **Shift+F10**) for **Open details**, **Rename**, **Make active** or **Make inactive**, and **Mark as throwaway**',
      '**Add account**, in the page\'s header, adds a Claude Code or Codex account in the right bar',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Left rail -> the person icon' },
      { label: 'Details', value: 'Click an account\'s card' },
      { label: 'Add an account', value: 'Add account, in the page\'s header' },
    ],
    proTip:
      'Mark an account that drops to the free plan on a day as a **throwaway** and enter that day: from 7 days out its card counts the days left. A **~** before a figure marks an estimate from an older reading.',
    bullets: [
      'Every **Claude Code and Codex** account as a card',
      '**In use**, **Available** and **Not usable now**, in the order of the week, and your own saved views',
      'Click a card for its **details**; **Add account** in the header',
    ],
    // No capture of the Accounts page exists yet, so the neutral shell shot
    // stands in. (Future capture: step-accounts-page.jpg.)
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    // Shipped in 2.0 as "Ask Command Center" and renamed to "Ask Conductor",
    // but it never had a card of its own -- FinishStep promises the Feature
    // Guide "explains every feature", and the help surface itself was the one
    // missing from it (#372).
    //
    // 2.1.1, deliberately ABOVE the 2.1.0 cards, and the reason is the whole
    // point of the entry. getNewSteps() keeps steps with sinceVersion >
    // lastVersion, and TrainingWalkthrough stamps lastTrainingVersion =
    // currentTrainingVersion() on close, so every beta user who has already run
    // the 2.1 tour holds '2.1.0'. At 2.1.0 this card is filtered OUT for them
    // and getNewSteps() returns nothing: the one cohort that already has
    // the feature and does not know what it does would never be shown it --
    // which is the discovery gap #372 was filed about. At 2.1.1 they are shown
    // exactly this one card; the other 2.1.0 cards are not > 2.1.0, so nothing
    // else is re-surfaced. Same move, same reason, as the session-options
    // re-version above. Users arriving from 2.0.x get the card either way.
    // The badge is unaffected -- FeatureGuidePage's shortVersion() renders both
    // 2.1.0 and 2.1.1 as "since 2.1".
    id: 'ask-conductor',
    title: 'Ask Conductor',
    sinceVersion: '2.1.1',
    section: 'getting-started',
    summary:
      'Ask Conductor is the help session: a real session, on Claude Code or Codex, that has already read this app\'s documentation, so you can ask how something works in plain English instead of hunting through Settings. It answers questions about the Conductor and about the assistant it runs on, and tells you which of the two it is answering.',
    highlights: [
      'Ask in **plain English** -- "how do I run two accounts?" beats hunting through Settings',
      'Covers **both** the Conductor and the assistant it runs on, **Claude Code** or **Codex**, and says which one it is answering',
      'With both on, **Settings > General > Ask Conductor runs on** picks the assistant -- Claude Code by default',
      'Type your question into the Feature Guide first and the session opens with it **already asked**',
      'Gets its **own tab** and behaves like any other session -- leave it open and come back to it',
      'Use **Past discussions** in its header to reopen an earlier conversation',
      'It reads the **documentation, not your data** -- it cannot see your code, and will say so',
      'On Claude Code 2.1.337 or later, a **band** above its prompt shows your machines, their helpers and your accounts by their week, live; **/machines** and **/accounts** open the same figures as a pane',
    ],
    howToTrigger: [
      { label: 'Sidebar', value: 'Ask Conductor card at the foot of the sidebar' },
      { label: 'Feature Guide', value: '? button → Ask the Conductor box' },
      { label: 'From a tip', value: 'Discuss on any tip' },
    ],
    proTip:
      'It runs in its own documentation folder rather than your project, which is exactly why it cannot see your repository. For a question about your own code, ask in that project\'s session instead. It is not a saved config and never appears in your Saved Configs list.',
    bullets: [
      'A **session primed with this app\'s docs**, on Claude Code or Codex -- ask about the Conductor in plain English',
      'Also answers questions about the assistant it runs on, and tells you which of the two it is answering',
      'Open it from the **sidebar card**, the **Feature Guide** Ask box, or **Discuss** on any tip',
      'Reads the **documentation only** -- not your code',
      'On Claude Code 2.1.337 or later: a **band** of your machines and accounts above its prompt, and **/machines** and **/accounts** panes',
    ],
    // The Ask Conductor runs on row shows only while both are on, and the band
    // and its panes come with Claude Code only (lane AC, 2.1.3-beta.34), so this
    // variant has its own lists without them.
    withoutClaude: {
      highlights: [
        'Ask in **plain English** -- "how do I run two accounts?" beats hunting through Settings',
        'Covers **both** the Conductor and the assistant it runs on, **Codex** here, and says which one it is answering',
        'Type your question into the Feature Guide first and the session opens with it **already asked**',
        'Gets its **own tab** and behaves like any other session -- leave it open and come back to it',
        'Use **Past discussions** in its header to reopen an earlier conversation',
        'It reads the **documentation, not your data** -- it cannot see your code, and will say so',
      ],
      bullets: [
        'A **session primed with this app\'s docs**, on Claude Code or Codex -- ask about the Conductor in plain English',
        'Also answers questions about the assistant it runs on, and tells you which of the two it is answering',
        'Open it from the **sidebar card**, the **Feature Guide** Ask box, or **Discuss** on any tip',
        'Reads the **documentation only** -- not your code',
      ],
    },
    // No dedicated capture of the Ask pill or the help session exists yet; the
    // shell shot shows a session like the one Ask Conductor opens. Since
    // 2.1.3-beta.31 it is cropped to the tabs, the session header and the
    // terminal: its rail, command row and footer were from before beta.31.
    // (Future capture: step-ask-conductor.jpg.)
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'codex-provider',
    title: 'Codex Provider',
    sinceVersion: '1.5.0',
    section: 'integrations',
    summary:
      "OpenAI's Codex CLI runs beside Claude, or on its own. A saved config picks Codex and the Codex account it runs under; the models your installed Codex offers, permission presets with Plan mode, the resume picker, Transcripts, Switch Account and Tokenomics by account are all wired in.",
    highlights: [
      'Codex sessions run on this computer, and, as a preview, on another machine through the session helper, on its Codex account signed in on that machine or that machine\'s own Codex sign-in',
      'On a Linux machine, a Codex session has its terminal, the Conductor\'s tools, its status line, the Watchdog and picture paste (**Alt+V**, **Ctrl+V** and **Snap**). Sign a Codex account in there from the **Accounts** page: the account\'s **Machines** row. Codex asks you once for each account there to review the app\'s hooks: choose **Trust all and continue**. If Codex then offers a newer model, **Try new model** moves the session to it and **Use existing model** keeps the model the config names. On a Windows machine you added, a Codex session starts through the helper the same way, but a whole session there has not been tried yet',
      'Each Codex account has its **own sign-in folder**. New sessions use the default account. Code reviews use the reviewer default, or the default if none is set',
      'Sign in with ChatGPT or an API key -- the key goes to Codex, and this app never stores it',
      '**Restart**, at the right of the status line, carries on with the same conversation, after a short warning; **Pick a conversation** in that warning resumes a recent one instead; a session open when the app closed reopens in its conversation',
      'The model dropdown lists the models your installed Codex offers in its own picker, each with only the effort levels it runs; permission presets (Plan mode among them), model and reasoning effort are set on the Codex config',
      'With two or more Codex accounts, the **account pill** on a Codex session\'s status line, or **Switch Account** in its right-click menu, moves it to another account and keeps the conversation',
      'On a running session, **Compact** types Codex\'s own /compact, only while Codex waits at an empty prompt. **Model** and **Effort** type its /model line (on an older Codex than 0.164.0, its own picker), also while Codex works; in Plan mode, and on Windows with an older Codex, it can wait for the turn to end',
      'Your own Codex settings (config.toml) and your AGENTS.md reach each account you add, and the account\'s own value of a setting wins. Tool connections and notify come along; each added account has a switch for them in its details on the **Accounts** page',
      'The status line shows the account\'s **credits** after its 5-hour and weekly meters (a count of Codex credits, never money), and the Codex part of the header has the same **refresh** as a Claude session\'s, which checks both sign-ins again',
      '**Tokenomics** shows Codex spend beside Claude, per account (the Provider and Account filters), per day and per model; each Codex account\'s allowance is on the **Accounts** page; the Transcripts page indexes Codex conversations as it does Claude\'s',
      'A Codex account can be signed in to **chatgpt.com** inside the app, as a Claude account can to claude.ai: the sign-in window keeps it in that account\'s own browser storage, apart from every other account, and a Codex session\'s browser pane offers chatgpt.com on its start page, as the account the session runs under',
    ],
    howToTrigger: [
      { label: 'Spawn', value: '+ New -> Config -> Codex, at the top -> Account' },
      { label: 'Auth', value: 'The Accounts page: Add account' },
      { label: 'Reviewer', value: 'The Accounts page: an account\'s menu -> Make reviewer' },
      { label: 'chatgpt.com', value: 'The Accounts page: open the account\'s line -> chatgpt.com, Sign in (or a Codex session\'s right-click menu)' },
      { label: 'Introduction', value: 'Show the Codex introduction, on this card once you have said you use Codex and a Codex account you added is signed in' },
    ],
    proTip:
      'Sign in once per Codex account on the Accounts page; each Codex session runs under the account its config picks (the default unless you choose another). Spend lands in Tokenomics under the account it ran on, side by side with Claude, and each account\'s allowance is on the Accounts page.',
    bullets: [
      '**Provider per config** -- Claude Code, Codex or Terminal only, with the Codex account it runs under',
      '**Several Codex accounts**, each with its own sign-in, a default and a reviewer',
      'Your installed Codex\'s own **model list** plus **permission presets**, Plan mode included, on the Codex config',
      '**Pick a conversation**, in the Restart warning, to resume a recent Codex conversation',
      '**Tokenomics** shows Codex spend by account beside Claude, and the **Accounts** page each account\'s allowance',
    ],
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    // WP2 (2.1.1): code review in both directions, and a switch for each
    // (on the Agent tools page since 2.1.3-beta.39). Pinned at 2.1.1 for the reason given on the Providers
    // and Accounts card above.
    id: 'code-review',
    title: 'Code Review, Both Ways',
    sinceVersion: '2.1.1',
    section: 'integrations',
    // A review needs both providers on.
    needsClaude: true,
    needsCodex: true,
    summary:
      "Ask the other assistant for a second opinion. A Claude session can ask for a Codex review, and a Codex session can ask for a Claude review. Each review is a separate, one-off, read-only reviewer in the asking session's project, on your reviewer account; it never uses one of your open sessions.",
    highlights: [
      'From a Claude session, ask for a **Codex review**; from a Codex session, ask for a **Claude review**',
      'The session that asks can choose the **model** and the **effort** from what that reviewer offers, and a choice it does not offer is refused with the list. Every review ends with a line naming the model and effort it ran on, and where each came from',
      'Reviews use the **reviewer default**, or the default account when none is set -- choose it with **Make reviewer** in the account\'s menu on the Accounts page',
      'Each direction has **its own switch** on the Agent tools page; when a review cannot run, its row says why in one word, and pointing at the switch says the whole reason',
      'Codex reviews run on a Codex account added in this app; a sign-in that must be confirmed at each launch cannot review',
      'Offered only while a review could run, and skipped when the working directory is missing or is your home folder',
      'A Claude Code tab through the session helper on a Linux machine (a preview) can ask for a Codex review too, and it runs **on that machine**, with Codex installed and signed in there and on that machine\'s own sign-in; so can a Codex session there ask for a Claude review, on that machine\'s own Claude Code sign-in. Linux x86-64 machines so far (a Mac or a Windows machine is not offered it), and the last line names the machine',
      'On macOS, Claude reviews use your normal Claude sign-in',
    ],
    howToTrigger: [
      { label: 'Ask', value: 'In a session: "get a Codex review" or "get a Claude review"' },
      { label: 'Switches', value: 'Sidebar -> Agent tools (the spanner)' },
      { label: 'Reviewer', value: 'The Accounts page -> an account\'s menu -> Make reviewer' },
    ],
    proTip:
      'Changes to the switches or to the reviewer account apply to sessions started after them, so restart a session to pick them up.',
    bullets: [
      '**Codex review** from Claude sessions, **Claude review** from Codex sessions',
      'A separate **read-only** reviewer on your **reviewer account**',
      'One **switch per direction** on the Agent tools page',
    ],
    // No dedicated capture of the Code review switches exists yet; the shell
    // shot is the same neutral stand-in the Ask Conductor card uses. (Future
    // capture: step-code-review.jpg / the Agent tools page.)
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'vision',
    title: 'Agent tools',
    sinceVersion: '1.2.144',
    section: 'integrations',
    summary:
      'The tools the app gives every session, Claude or Codex, on one page: Vision (browser automation, one Chrome instance every session shares), the Agent Canvas, Codex review and Claude review. Each row shows the machines whose sessions are using it now, its state and its switch (the Agent Canvas has none: it is always on while Agent tools are on). The master switch at the top turns them all on or off. Vision on lets its browser run, starting at the first vision call and ending 15 minutes after the last once no session holding a page in it is working; off stops it. A session on another machine has the same tools, through the session helper there.',
    highlights: [
      '18 browser-vision tools for Claude and Codex sessions: take screenshots, navigate, click, type, and inspect pages without leaving the terminal',
      'One global Chrome -- all sessions share state, so cookies + login persist',
      'A session on another machine reaches these tools through the **session helper** there, with nothing to set up',
      'Each row names the machines using that tool now (point at one for how many sessions there); the master switch at the top turns every tool on or off',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Click the spanner (Agent tools) on the left rail' },
      { label: 'Browser', value: 'Title bar → Services → MCP server menu → Start browser or Stop browser' },
    ],
    proTip:
      'Ask your agent "open the dev server in the browser and click around to verify the layout" -- it\'ll drive vision tools to do exactly that and report back.',
    bullets: [
      '**Browser automation** via a global MCP server -- all sessions share one browser',
      'Click the **spanner** in the sidebar nav for **Agent tools**: each tool, the machines using it, its switch (Agent Canvas is always on)',
      '18 vision tools for Claude and Codex sessions: **screenshot, navigate, click, type** and more',
      'Works in a session on **another machine** too, through the session helper there',
    ],
    // Every session on another machine, Claude Code or Codex, has the tools
    // through the session helper there, so this copy keeps that line too.
    withoutClaude: {
      summary:
        'The tools the app gives every session on one page: Vision (browser automation, one Chrome instance every session shares), the Agent Canvas, Codex review and Claude review. Each row shows the machines whose sessions are using it now, its state and its switch (the Agent Canvas has none: it is always on while Agent tools are on). The master switch at the top turns them all on or off. Vision on lets its browser run, starting at the first vision call and ending 15 minutes after the last once no session holding a page in it is working; off stops it. A session on another machine has the same tools, through the session helper there.',
      highlights: [
        '18 browser-vision tools for Codex sessions: take screenshots, navigate, click, type, and inspect pages without leaving the terminal',
        'One global Chrome -- all sessions share state, so cookies + login persist',
        'A session on another machine reaches these tools through the **session helper** there, with nothing to set up',
        'Each row names the machines using that tool now (point at one for how many sessions there); the master switch at the top turns every tool on or off',
      ],
      bullets: [
        '**Browser automation** via a global MCP server -- all sessions share one browser',
        'Click the **spanner** in the sidebar nav for **Agent tools**: each tool, the machines using it, its switch (Agent Canvas is always on)',
        '18 vision tools for Codex sessions: **screenshot, navigate, click, type** and more',
        'Works in a session on **another machine** too, through the session helper there',
      ],
    },
    screenshotFilename: 'step-vision.jpg',
  },
  {
    id: 'agent-canvas',
    title: 'Agent Canvas',
    sinceVersion: '2.1.0',
    section: 'integrations',
    summary:
      'A review surface for anything visual the agent makes. Ask for a mockup, a plan, or the app you are building; it renders a real page into the session pane. You mark up what is wrong -- notes pinned to elements, freehand sketch over the top -- and send the whole review back for the next version. Distinct from the Excalidraw Sketchpad, which is your own freehand pad.',
    highlights: [
      'The agent renders with **canvas_render** -- every call is a new version, nothing is overwritten',
      '**canvas_snapshot** reads the laid-out page back: names, boxes, form state, and measured problems (clipped text, targets below the minimum size, weak contrast)',
      'Annotate on the glass over the page -- pin a note to an element, box a region, or sketch freehand',
      'Submit drops a one-line marker in the chat; the agent fetches your notes and sketches with **canvas_review**',
      'Per session and local: design renders come from an HTML file the agent writes, and app builds are served only from folders you have opened sessions in',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Session toolbar → Canvas' },
      { label: 'First render', value: 'Canvas landing → Put this in the terminal' },
      { label: 'Send a review', value: 'Notes panel → Submit' },
    ],
    proTip:
      'Ask for the round trip explicitly -- "render it and I will mark it up". Pointing at the pixel that is wrong costs you one sentence and saves the agent a guess.',
    bullets: [
      '**A real page**, laid out by the browser engine in the session pane',
      '**Mark it up**: element notes, region boxes, freehand sketch',
      'One **Submit** hands every note back through canvas_review',
      '**Versioned** -- each render is kept, so you can compare what changed',
    ],
    // No dedicated capture yet. The Vision shot stood in until 2.1.3-beta.38,
    // when the page it shows was replaced (Agent tools); the shell shot is the
    // neutral stand-in now. Future capture: step-agent-canvas.jpg.
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    // The Canvas Explained page (2.1 canvas rework, M4): a full-page explainer
    // of the review model, opened from the card on the canvas front page. It
    // exists because the model has real depth users kept missing -- versions,
    // what a note stores, evidence records -- and the front-page card is only
    // discoverable once you are already on the canvas, so this guide card
    // EMBEDS the page itself (View Canvas Explained) as a route that works
    // with zero sessions open.
    id: 'canvas-explained',
    title: 'Canvas Explained',
    sinceVersion: '2.1.0-rc.10',
    section: 'integrations',
    summary:
      'A one-page explainer built into the Agent Canvas: how an artefact moves through versions, what a review stores (the element you anchored to, your drawings, pasted images, and your words, all kept on the version they were made against), and what a Testing note locks together as evidence.',
    highlights: [
      'The **artefact** model in one diagram -- versions increment, and each review with its objects is stored on its version',
      'Sending a version back **never loses your notes** -- **Reject** a mockup, **Submit Revisions** on a plan; either way the agent reads them to build the next one, and History keeps the trail',
      'The **Mockup, Plan, and Testing** loops drawn end to end, including the evidence record one saved Testing note stores',
      'Plain terms where they apply: a note reads **resolved** once the agent has acted on it; a review reads **settled** once every note is closed',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Agent Canvas front page → Canvas Explained card' },
      // Second route on purpose: the front-page card lives inside an open
      // session's canvas pane; the guide one needs no session at all.
      { label: 'Guide', value: 'Feature Guide → this card → View Canvas Explained' },
      { label: 'Back', value: '‹ Home in the page header' },
    ],
    proTip:
      'Skim it once before your first review. Knowing that every note is stored on its version -- and that sending a version back never loses them -- changes how freely you annotate.',
    bullets: [
      'One page that explains the **whole canvas review model**',
      'Versions, reviews, and **what each note stores**, drawn as diagrams',
      'Open it from the **Canvas Explained** card on the canvas front page, or right here via **View Canvas Explained**',
    ],
    // No dedicated capture yet; the same neutral stand-in the Agent Canvas
    // card uses (the Vision shot stood in until 2.1.3-beta.38). (Future
    // capture: step-canvas-explained.jpg.)
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'webview',
    title: 'Webview Pane',
    sinceVersion: '1.4.0',
    section: 'productivity',
    summary:
      'A browser of your own, right next to your terminal. Every session has a Browser button: type an address, keep favourites, set a home page, or let a command open a dev server, dashboard or docs for you -- and freezing the pane drops you straight into Excalidraw to annotate over what you are seeing.',
    highlights: [
      'Pinned to the same session -- pane state survives tab switches',
      'Address bar, back/forward, favourites, a home page per config, and open-in-your-real-browser',
      'A command can watch for a page (**Page watch**, under **More** in its dialog), or be a **Page** button -- the one button that types nothing',
      'Status pulse: green when reachable, red when the URL fails to load',
      'Freeze + Excalidraw -- capture a frame and draw over it without leaving the session',
      'Esc closes the pane back to terminal-only view',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Browser in the command bar, on every session but Ask Conductor' },
      { label: 'Pin URL', value: 'New button → Page and its address, or a Command → More → Page watch' },
      { label: 'Freeze', value: 'Web pane header → Freeze (opens Excalidraw on the snapshot)' },
    ],
    proTip:
      'Wire your dev server URL into a custom command -- every session for that config gets a one-click in-app preview without ever leaving the keyboard.',
    bullets: [
      '**Open any URL** in the session pane, from its address bar or a **Page** button',
      '**Freeze** the current frame and annotate it in Excalidraw',
      'Status indicator turns **green when reachable, red when broken**',
      'Closes with **Esc** or the toolbar button toggle',
    ],
    // No dedicated webview capture exists yet; the Excalidraw shot shows the
    // same in-pane swap of the terminal, so it reads correctly until a real
    // webview screenshot is captured. (Future capture: step-webview.jpg.)
    screenshotFilename: 'step-excalidraw.jpg',
  },
  {
    id: 'excalidraw',
    // "Sketchpad", not "Canvas": the Agent Canvas is a different feature that
    // shares the toolbar button. The v8 canvas front page dropped its "Open
    // the sketchpad instead" button, so the pad currently has NO front-page
    // entry -- a session already showing it keeps it (the store value
    // survives; see CanvasEmptyView). The trigger copy below states that
    // plainly instead of pointing at the removed door; restoring a real route
    // is an owner-flagged follow-up, and this copy changes with it.
    title: 'Excalidraw Sketchpad',
    sinceVersion: '1.4.0',
    section: 'productivity',
    summary:
      'A per-session whiteboard for diagramming, planning, or sketching ideas before you describe them to your agent. Drawings persist with the session and pair cleanly with Freeze for annotating screenshots. It is your own pad -- the Agent Canvas next door is where the agent renders pages for you to review.',
    highlights: [
      'Per-session sketchpad -- switching sessions swaps the drawing in place',
      'Full Excalidraw toolset: shapes, arrows, text, freehand, libraries',
      'Drawings auto-save to the session config -- closing and reopening the app restores them',
      'Freeze the browser pane to import a snapshot and draw straight over it',
      'Replaces the terminal in place -- no fullscreen modal eating the toolbar',
    ],
    howToTrigger: [
      { label: 'Open', value: 'No front-page entry right now -- the canvas front page is the agent’s review surface; a session already on the sketchpad keeps it' },
      { label: 'Switch back', value: 'Agent Canvas (bottom-right), or Canvas again to close the pane' },
      { label: 'New drawing', value: 'Left rail → + (rename with ✎, delete with ×)' },
    ],
    proTip:
      'Sketch the architecture of what you want to build, hit Copy in the sketchpad toolbar, and paste the image straight into the prompt -- the agent reads the drawing directly. (Sketching ON an agent-rendered page is the Agent Canvas: those sketches travel back with canvas_review.)',
    bullets: [
      '**Per-session whiteboard** for diagrams, planning, or quick sketches',
      'Drawings **persist** with the session config across restarts',
      'Pair with **Freeze** to annotate webview snapshots',
      'Replaces the terminal in place -- toggle off to return',
    ],
    screenshotFilename: 'step-excalidraw.jpg',
  },
  {
    id: 'combined-mode',
    title: 'Combined Mode',
    sinceVersion: '1.4.0',
    section: 'productivity',
    summary:
      'Run the assistant and a regular shell side-by-side in the same session. Useful when you want to watch logs, run quick git commands, or babysit a long-running build without spawning a second session.',
    highlights: [
      'Every session has a partner terminal — no setup, any config type',
      'Opens in the working directory locally; on an SSH session it runs on the host, in the config\'s folder there',
      'A session on another machine has two: its machine\'s and **This computer**\'s. **Partner** opens a menu of the two, each stays open once opened, and the header above them (**PARTNER**, where it runs, its folder) switches between them; the assistant\'s name on the right goes back',
      'Command buttons run in a partner: on a session on another machine, the machine\'s or **This computer**\'s, as the button\'s **Where it runs** says',
      'Resize the split bar to favour whichever pane is active',
      'With **Plain terminals through the session helper** on (Settings, General; a preview, off by default), a local session\'s partner terminal, or This computer\'s partner terminal of a session on another machine, keeps running if the app crashes on Windows, and shows again in its session when you open the app again within two minutes and resume your sessions. On Windows it also keeps running through an app update when you choose **Keep running**. The assistant\'s own session has a switch of its own, just below it in Settings, General, and after a crash it resumes its conversation instead',
    ],
    howToTrigger: [
      { label: 'Toggle', value: 'Partner button in the command bar (on a session on another machine, a menu: the machine or This computer)' },
      { label: 'Command buttons', value: 'New button → Command → Where it runs' },
      { label: 'Resize', value: 'Drag the vertical bar between panes' },
    ],
    proTip:
      'Keep a test watcher or dev server running in the partner pane for quick sanity checks while the assistant does the heavy lifting in the other pane.',
    bullets: [
      '**Side-by-side** assistant + regular shell in the same session',
      'Always available — **no per-config setup**',
      '**Command buttons** run in a partner: the machine\'s or **This computer**\'s',
    ],
    screenshotFilename: 'step-combined.jpg',
  },
  {
    id: 'snap',
    title: 'Snap Screenshot',
    sinceVersion: '1.4.0',
    section: 'productivity',
    summary:
      'Capture a region of any screen and hand it straight to the agent. Snap puts the picture on your clipboard and presses the assistant\x27s own paste key, so a session on this computer gets it as the assistant\x27s own pasted image ([Image #1]) with a short sentence, and no file path is typed; a session through the session helper on a Linux machine, a Mac or a Windows machine (a preview) gets it the same way.',
    highlights: [
      'On Windows, Snap\'s Rectangle shows the app\'s own overlay: drag an area and press Enter, or pick Whole screen (no drawing tools). **Settings → Custom Commands → Snap**, Snap on Windows: **Previous** brings back the earlier Snap, with its magnifier, mosaic, brush and redo / undo, which macOS and Linux use; it also opens by itself for any press the new one cannot take',
      'Window capture mode -- pick from a thumbnail list of any open window',
      'Capped at 1920px on its long edge to stay under the agent\'s image budget; no copy of the picture is kept on disk',
      'The picture stays on your clipboard afterwards, as a Snipping Tool picture does, so you can paste it elsewhere',
      'Esc cancels at any point -- no stuck overlays',
      'On a Mac, Snap checks the **Screen Recording** permission first: without it, it offers **Open System Settings** and captures nothing; switch the app on there, quit and reopen it, and Snap again',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Session toolbar → Snap' },
      { label: 'Region', value: 'Click Snap → drag a rectangle on screen' },
      { label: 'Window', value: 'Click Snap → Window → pick from list' },
    ],
    proTip:
      'Snap a UI bug, then ask the agent to look at the screenshot you just snapped -- it ingests the image directly and you skip the upload-and-describe roundtrip.',
    bullets: [
      '**Region or window** capture, both routed straight to the agent',
      'Sessions get the assistant\'s own **pasted image** through its clipboard paste, never a file path',
      'Capped at **1920px** on its long edge to stay under the image budget',
      '**Esc** cancels mid-drag if you change your mind',
    ],
    screenshotFilename: 'step-snap.jpg',
  },
  {
    id: 'tokenomics',
    title: 'Tokenomics',
    sinceVersion: '1.5.10',
    section: 'admin',
    summary:
      'Track every dollar Claude and Codex cost you on this computer, as its header says (**This computer**). An indexer reads all of your transcripts (including subagent and sidechain files) while this page is open, dedups globally, and computes cost at query time from live pricing, so the dashboard opens instantly with a KPI row, charts, and a sessions table you can filter.',
    highlights: [
      '**KPI row** -- Life-to-date, Last 7 days and Cache efficiency, each split between Claude Code and Codex when both have usage and no filter narrows the view',
      '**Charts** for daily spend, with a line per provider when both have spend in the range, and a per-model breakdown',
      '**Sessions table** with cost, model, account and config attribution per session',
      '**Filters** -- provider, account, config, date range (7d / 30d / all), and a free-text search over model and project',
      'A model with no price yet reads **no price**, never $0, and a notice names it (a model with no tokens in the figures is not named)',
      'Pricing from BerriAI\'s LiteLLM (cached 24h); a green nav badge shows when the index is fresh',
      '**Cost or Tokens** -- token counts sit beside the costs, and the chart switches between the two, so usage with no price shows too',
      '**A service you control** -- Settings, General, Tokenomics switches the indexer off (nothing is read, what was recorded stays) and on again (it catches up); **Rescan** reads every transcript again without removing anything; accounts can be left out of the figures',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Click  $  in the sidebar nav' },
      { label: 'Filter', value: 'Header -> provider / account / date / model / project' },
      { label: 'Switch off', value: 'Settings → General → Tokenomics' },
    ],
    proTip:
      'Filter by account to see which login is burning the budget, or by model to compare what each model costs across the same projects. Life-to-date may read lower than the old page -- the rebuild dedups and prices at current rates.',
    bullets: [
      'Instant-open dashboard: **KPI row**, **charts**, and a filterable **sessions table**',
      'Track **token usage and costs** across all your Claude and Codex sessions on this computer',
      '**Filter** by provider, account, date, model, or project',
      'A model with no price reads **no price**, never $0',
      'Cost computed at query time from **live pricing** over a deduped index of every transcript',
      'Token counts beside the costs, a **Cost or Tokens** chart switch, and **Rescan**; switch the indexer off in Settings, General, Tokenomics',
    ],
    screenshotFilename: 'step-tokenomics.jpg',
  },
  {
    // 2.1.3-beta.6. Pinned at 2.1.3: nothing opens the tour by itself after an
    // update (see the comment on the provider-accounts card), so the pin only
    // sets the guide's "since 2.1" chip and raises currentTrainingVersion() to
    // 2.1.3, the stamp the onboarding settle and the tour's close write. The
    // card's place in the Feature tour is its place in this list.
    id: 'machines',
    title: 'Machines',
    sinceVersion: '2.1.3',
    section: 'admin',
    summary:
      'Every machine as a card: **This computer** at the top, and the Linux machines, Macs and Windows machines you added for remote sessions (a preview) below it, each with its system, its state, its **VMs and containers**, its sessions and its accounts. Press a card for its bar on the right. The **session helper**, a small program that comes with the app, runs remote tabs on each machine you added. With **Plain terminals through the session helper** on (Settings, General; a preview, off by default), a Terminal only tab on this computer and the partner terminal of a session on this computer run inside the helper, so on Windows they keep running if the app crashes. With **Claude Code and Codex sessions through the session helper** on (on by default from 2.1.3-beta.38), your Claude Code and Codex sessions on this computer run inside it too.',
    highlights: [
      'Cards: **This computer** full width on top, the other machines two to a row below it. **All**, **Reachable**, **Needs Check** and **Unreachable**, each with its count, choose which are listed. Press a card for its bar on the right',
      'Each card names the machine, says its state, shows a stamp for each tool it has (Hyper-V, WSL, Docker Desktop, Docker, Podman, UTM) and counts its sessions and its accounts; a card that needs a Check wears a **Check** pill',
      'A machine is named after itself: press the **pencil** on its card, or change **Name** in its bar, to give it your own name; **Enter** keeps it, **Escape** puts the old one back, and an empty name gives the machine its own name back',
      '**VMs and containers**, in a machine\'s bar: whether each tool runs and how many VMs, distributions or containers it has and runs. Only counts are read, never a name, and nothing is started; **Not visible** when a count could not be read in time. Another machine\'s are as of its last Check',
      '**Setup**, first in the bar of a Mac, a Windows machine or a Linux machine whose last Check found something missing, with the count on its card (**2 to set up**): one row for each missing setting, with what it is for, what the Check read, and its place on that machine in its own words. **Check again** runs that machine\'s Check again and changes no setting there; **Works** names what works. A machine with nothing missing, or nothing read, shows none, and This computer shows none',
      'The helper reads **Off**, **Not installed**, **Starting**, **Ready** or **Failed**, and a failure comes with its reason',
      'Its version and its last **self-test**, with the time it ran; **Run self-test** runs it again',
      'This computer\'s card leads with the mark of its system and names it with its version and architecture, for example Windows 11 and x86-64 (a Mac shows a plain laptop outline and the word macOS)',
      'This computer\'s bar: **Accounts** counts the accounts signed in or in use there, each with **Open in Accounts**; each Claude Code or Codex session under **Running** names its account, as the Accounts page names and colours it',
      'Each terminal or session on this computer on one row, under **Running** in This computer\'s bar, each open tab and what the helper holds that no tab shows: its name, a dot that is solid while a tab shows it, and the account it runs on (a terminal on no account says **Terminal** or **Partner terminal** instead). Point at the dot for its state, first whether a tab shows it, **In a tab** or **No tab**; **In a tab, detached** is one a tab shows that waits for the app, **No tab, attached** is one the app is attached to that no tab shows, and plain **No tab** is one an earlier run left behind',
      '**Go to tab** brings its tab forward, **Re-attach** connects a detached terminal again, and opens a Terminal only tab for one no tab shows; **End** stops one after you confirm',
      'After a crash on Windows, open the app within two minutes and resume your sessions: each held terminal shows again in its tab, with what it printed meanwhile, up to the last 2 MiB. Quitting normally ends them. If the app only freezes for a while, what the helper holds keeps running, a Claude Code or Codex session included, and each tab shows it again once the app answers; a terminal or session that a version before 2.1.3-beta.24 started is not kept this way',
      'On Windows, choose **Keep running** when you update the app and each held Terminal or Partner terminal keeps running. If the new version opens within two minutes, it shows them again. **Close all** ends them',
      'On Windows, while either setting is on, an **AI Code Conductor** icon in the notification area stays when the app stops answering or closes: green while the app runs, amber when it has sent its sessions nothing for over a minute or has closed while Claude Code or Codex sessions are held, with how long until they end, and red once the first of them ends within 5 minutes. A small notice says so once when the app closes or stops answering. Its menu has **Open AI Code Conductor** and **End all sessions**, which asks first',
      'A Claude Code or Codex session has **End** only. After a crash on Windows it waits 30 minutes for the app, and the next start takes it back in its tab; on macOS and Linux it is ended, reading **No tab, ending** until it is gone, and its tab resumes the conversation. On Windows, **Keep running** at an update keeps it running: the new version reopens its tab by itself, with nothing asked, once the pages that decide how a session starts are done (the release notes come after the sessions are back), and the tab shows the same session again, however long those pages stay open. An update from 2.1.3-beta.27 or earlier still asks, once, as opening the app again does',
      'With **Claude Code and Codex sessions through the session helper** on, an Insights report for a Claude Code account runs inside the helper too, and is listed as **Insights report** while it runs, with **End** only',
      'SSH tabs and the partner terminal on their machine, a terminal run as administrator, and the tabs the app opens for a sign-in or to install or update a program start as before',
      'The Machines page also lists, under **Other machines**, the Linux machines (x86-64 or arm64, a Raspberry Pi included), the Macs and the Windows machines (x86-64 or arm64) you added for remote sessions through the session helper (preview, in the app on every system), with **Add a machine**, **Check** in a machine\'s bar and **Remove** in its menu, and the sessions each one keeps for an SSH Persistent tab, with Re-attach and End. Each card leads with the mark of its system, names it and its version, and says when the machine was last seen or that it is **Unreachable**. Its bar also shows, under **Software**, the Claude Code and Codex versions its last Check found. A config that keeps a password signs in with it, and a key passphrase, or a password no config of the machine keeps, is asked for in a dialog when you press Add, Check or Remove. A Claude Code or Codex session on such a machine through the helper has the same **Restart** as every tab, at the right of its status line: it ends that program there and starts it again on the same conversation, installing a waiting update first',
      '**Add a machine**: its address, user and port, **Key file** or **Saved password**, and a name, or **Fill from config** from any saved SSH config, an inactive one included. With **Key file**, type a key\'s path or **Browse** for it (empty: your own SSH keys). With **Saved password**, type the password (empty: ssh asks the first time), kept in the app\'s credential store. Add looks at the machine first and writes nothing there: **Already added as** its name, with **Open**, or **Install helper on** the machine, then **Added**. So it knows a Windows machine before it asks. A Windows machine (Windows 10 version 1809, Windows Server 2019 or later, with its OpenSSH server on) gets the session helper and its two console files in an aicc folder in your local application data there, put there by one fixed Windows PowerShell script. Its card shows the Windows mark, its version and architecture, and its bar its **SSH shell** (cmd.exe, Windows PowerShell, PowerShell 7 or Git Bash) and, under **Connection**, whether SSH Persistent tabs are kept there. A post-connect command runs first in that shell; the few the helper cannot run there start nothing, and the tab says its state in a toast out of its status line',
      'How accounts sign in on a machine: on that machine itself. On the **Accounts** page, an account\'s **Machines** row counts the machines it is signed in on, and its menu has **Sign in on** a machine, which runs that assistant\'s own sign-in there, in a tab that closes itself once the account is signed in; the sign-in stays on that machine. A machine\'s bar lists the accounts signed in there, with **Sign out**, and **Remove** signs them out first. A Claude Code tab or Codex session through the helper starts on its config\'s account, the Switch account dialog opens, with **Sign in** on that account, when that account is not signed in there, and **Switch Account** works on the tab; on a Claude Code tab with a conversation open it first asks whether to **Carry conversation** or start a **New conversation**',
      'In a Claude Code tab through the helper on a Linux machine (a preview), **Alt+V**, **Ctrl+V** with only a picture on the clipboard, and **Snap** send the picture to the machine and press Claude Code\'s own paste key there, so it shows as [Image #1]. A **Codex session** there takes pictures the same way: Codex reads the picture on the machine with its own paste, from a private socket the helper makes for that session alone. On a Windows machine you added, a picture goes onto that machine\'s clipboard instead, and Claude Code or Codex there pastes it from there; a Mac you added works the same way while someone is signed in at its own screen. A **Codex review** asked for from a Claude Code tab runs on the machine, on its own Codex sign-in, and a **Claude review** asked for from a Codex session there runs on the machine too, on its own Claude Code sign-in (x86-64 so far). After an app update, the helper on each machine updates itself when a tab next starts there, the tab\'s screen held back while its status line says **Updating helper**, and a session the machine keeps runs on through it; **Check** does the same. Either one removes the earlier copies of the helper there that no session there still uses, and the files of ended sessions',
      'A remote tab whose machine is not added starts nothing and says **Needs helper**, with **Install**, which opens **Add a machine** filled from its config. Once, at the first start after an update, a Machines page follows the release notes when your saved SSH configs reach a machine not added yet: each such machine with **Install** and **Skip**, and **Install all**, and **End** for a session an older version left running under tmux',
      'The page reads when you open it, when you come back to its tab and on **Refresh**',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Left rail -> Machines, beside Tokenomics' },
      { label: 'Switch on', value: 'Settings -> General -> Plain terminals through the session helper' },
      { label: 'Sessions', value: 'Settings -> General -> Claude Code and Codex sessions through the session helper' },
      { label: 'Add', value: 'Machines -> Add a machine' },
      { label: 'Accounts', value: 'The Accounts page -> an account -> Machines' },
      { label: 'Services', value: 'Title bar -> Services (first group) -> the machine\'s card' },
    ],
    proTip:
      'Surviving a crash is for Windows in this beta, and not where This computer\'s bar says the helper does not outlive the app (**Outlives the app: No**): there a held terminal ends with the app. On macOS and Linux a plain terminal works through the helper, but surviving a crash is not promised there yet. On Windows a Claude Code or Codex session outlives a crash too: it waits 30 minutes for the app, and the next start takes it back in its tab; on macOS and Linux it is ended after a crash, and its tab resumes the conversation. On Windows ending one also ends every program it started. A tab whose held terminal or session was lost all the same starts it again by itself, at most once a minute, with nothing said: a Claude Code tab resumes its conversation.',
    bullets: [
      '**This computer** and every machine you added, as cards with their **VMs and containers**; **Add a machine** by its address, and rename one in place',
      'The terminals the helper holds, each with **Re-attach** and **End**, and its Claude Code and Codex sessions, with **End**',
      'Switch it on in **Settings, General, Plain terminals through the session helper** (a preview, off by default); **Claude Code and Codex sessions through the session helper** is on by default',
    ],
    // 2.1.3-beta.32 (lane L10): step-machines.jpg shows the Machines page and the
    // sidebar as they were before this beta, so the neutral shell shot stands in
    // until a recapture (scripts/readme-shots, guide-images.json step-machines).
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'memory-visualiser',
    title: 'Memory',
    sinceVersion: '1.5.38',
    section: 'admin',
    summary:
      'One tree of Claude Code\'s memory and rules, with a card for This computer and one for each machine you added, read through its session helper. Each card has the global rules and a row for each project: its rules files, its notes, its MEMORY.md against the part Claude Code loads, the sessions running there now and the accounts they are on. Codex accounts\' own memories are not on this page.',
    highlights: [
      '**This computer**, then each machine you added, read through its session helper (counts and sizes only): one not connected says **Not read**, with when it was last read, and one whose reading a bound cut short says **Partial**',
      'The **global rules** (~/.claude/CLAUDE.md, shared by all your accounts), then a row for each project memory folder',
      'Its rules files: **AGENTS.md** says **Not loaded** where the CLAUDE.md beside it does not import it with @AGENTS.md, because Claude Code then does not read it',
      'Its **MEMORY.md** as a small pie against the part Claude Code loads, the first 200 lines or 25 KB: **Near limit** from 90%, **Over limit** past it',
      '**Used by**: the sessions running in the project now (press one to go to its tab) and the accounts they are on',
      'Open a project for its files and which notes MEMORY.md names (**In index**, **Not in index**); on This computer each file has **Open**, **Reveal** and **Copy path**, and a note has **Delete**, pressed twice to confirm; another machine\'s files have **Copy path**',
      '**Search** finds any file by name and **Refresh** reads every machine again; a project whose folder has moved or gone says **Left behind**',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Click the Memory icon in the sidebar nav' },
      { label: 'Files', value: 'Memory -> a project row' },
      { label: 'Search', value: 'Memory -> Search' },
    ],
    proTip:
      'Watch the pie beside each MEMORY.md: Claude Code loads only its first 200 lines or 25 KB, so once the pie turns red ask your session to tidy the index. A note marked Not in index is one MEMORY.md does not name, which Claude Code finds only by looking.',
    bullets: [
      'One tree of Claude Code\'s **memory and rules**: **This computer** and each machine you added',
      'Click the **Memory icon** in the sidebar to open it',
      'Each project\'s rules files, notes, **MEMORY.md** pie, and the sessions running there now',
      'Open a project for its files: **Open**, **Reveal** and **Copy path**, and **Delete** for a note on this computer',
    ],
    // With Codex alone the page still shows what Claude Code keeps on each
    // machine; Codex sessions do not load it, so the card says so.
    withoutClaude: {
      summary:
        'One tree of the memory and rules Claude Code keeps on each machine: This computer, then each machine you added, read through its session helper. Codex sessions do not load them, and Codex accounts\' own memories are not on this page.',
      highlights: [
        '**This computer**, then each machine you added, read through its session helper (counts and sizes only)',
        'The **global rules** and a row for each project memory folder: its rules files, its notes and its **MEMORY.md**',
        'Open a project for its files: on This computer each file has **Open**, **Reveal** and **Copy path**, and a note has **Delete**, pressed twice to confirm; another machine\'s files have **Copy path**',
        '**Search** finds any file by name and **Refresh** reads every machine again',
      ],
      proTip:
        'The page shows what Claude Code keeps, which Codex sessions do not load: a Codex account\'s own memories stay in that account\'s folder and are not listed here.',
      bullets: [
        'One tree of the **memory and rules** Claude Code keeps, which Codex sessions do not load',
        'Click the **Memory icon** in the sidebar to open it',
        'Each project\'s rules files, notes and **MEMORY.md**',
        'Open a project for its files: **Open**, **Reveal** and **Copy path**, and **Delete** for a note on this computer',
      ],
    },
    // 2.1.3-beta.34 (lane MB): step-memory.jpg shows the Memory dashboard this
    // beta replaced, so the neutral shell shot stands in until a recapture
    // (scripts/capture-training-screenshots.ts step-memory.jpg).
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'insights',
    title: 'Insights',
    sinceVersion: '1.5.10',
    section: 'admin',
    // WP2 PR 4, P4.7 (row 68): Insights runs for Claude Code and Codex
    // accounts alike, so the card shows for either assistant.
    summary:
      'A digest of how your Claude Code and Codex sessions are actually going -- what is working and what is friction. Generated on demand, one account at a time: Claude Code\'s own /insights for a Claude account, and for a Codex account a report the app makes from that account\'s sessions, with Codex writing the cards, read-only. v1.5.10 drops the iframe and renders the report natively, so it loads faster and follows your theme.',
    highlights: [
      'Native render -- no iframe, no theme flicker, faster paint (v1.5.10)',
      'Big wins, friction points, and key insight callouts surfaced from real sessions',
      'KPI sidebar with trend deltas vs your previous report (per account)',
      'Distinct from Tokenomics: qualitative ("what" / "why"), not quantitative',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Click the pulse icon (Insights) in the sidebar nav' },
      { label: 'Generate', value: 'Insights header → New run' },
      { label: 'History', value: 'Switch between past reports from the header dropdown' },
    ],
    proTip:
      'Run an Insights report after a long working week -- the friction list often surfaces patterns (unclear instructions, retries, dead-ends) you can fix with one tweak to your CLAUDE.md, or for Codex your AGENTS.md.',
    bullets: [
      '**Qualitative analysis** of how Claude Code and Codex are performing in your sessions',
      'Surfaces **big wins**, **friction points**, features to try, and recurring patterns',
      'A **KPI sidebar** with trend deltas vs your previous report',
      'Distinct from Tokenomics -- focused on patterns, not raw cost',
    ],
    screenshotFilename: 'step-insights.jpg',
  },
  {
    // 2.1.3-beta.39: the page that took the Cloud Agents page's place on the rail.
    id: 'orchestration-preview',
    title: 'Orchestration preview',
    sinceVersion: '2.1.3',
    section: 'admin',
    summary:
      'A guided walkthrough of an orchestrated project in eight chapters, drawn from sample data. Nothing in it is real, and nothing starts or is sent.',
    highlights: [
      'Eight chapters: Plan, Machines, Assignments, First gate, Parallel work, Handoffs, Verification and Status',
      'Walk the chapters with their buttons or the **arrow keys**; press a card to inspect it',
      '**Earlier agents**, in its header when you saved any in an earlier version, lists them read-only, each with its prompt and output',
    ],
    howToTrigger: [
      { label: 'Open', value: 'The first page on the left rail' },
      { label: 'Leave', value: 'Close, in its header' },
    ],
    bullets: [
      'A guided walkthrough of an orchestrated project, drawn from **sample data**',
      'Nothing in it is real, and nothing starts',
    ],
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'logs',
    title: 'Transcripts',
    sinceVersion: '1.5.30',
    section: 'admin',
    summary:
      "Transcripts (called Logs before 2.1.3) is a chat-transcript viewer. The Conductor indexes Claude's own conversation transcripts (which live in ~/.claude/projects), and a local Codex session's conversation (from its Codex account's sessions folder), and renders them back as a readable chat -- messages and tool calls -- listed as conversations, with an outline for fast jumping and full-text search across everything.",
    highlights: [
      'Browse conversations as a chat, grouped five ways: Recent, Projects, Machines, Accounts and Dates',
      'An outline beside the open conversation has a tick for each of your prompts; click one to jump',
      'Read a conversation as Chat or as Plain, one line of text for each message; the choice is kept',
      'Resume opens a tab on the config the conversation last ran on, and says beside itself why it is off when it cannot; Export saves it as Markdown or JSON, or copies it as text',
      'Its head says where it ran, and lists the tools it ran and the files its edits touched (Files is empty for a Codex conversation, for now)',
      'Full-text search across all conversations; its matches stay in the list, and a click opens one at that turn',
      'Transcripts in a session\'s command bar opens that session\'s conversation beside its terminal, and follows it live while it is on screen',
      "Deleting an index never touches your conversations -- those stay in ~/.claude/projects, and in each Codex account's sessions folder",
      'Indexing (called Logging before 2.1.3), in Settings, General, Transcripts, or in a config, turns indexing off at once (an Index row there leaves one assistant out; Index subagents leaves out a conversation\'s subagents); what a session writes while it is off is never indexed, Claude or Codex',
      'Keep for, in the same group, removes conversations older than 1 year, 90 days or 30 days from the index, after a dialog with Export first; the page\'s More has Transcripts settings, and Delete all is there and in that group (with Indexing off, the group keeps Size and Delete all)',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Click the Transcripts icon in the sidebar nav' },
      { label: 'Search', value: 'Header search box, or press / (full-text across all conversations)' },
      { label: 'Resume', value: 'Resume in an open conversation\'s head; Export beside it' },
      { label: 'Rename', value: 'More on an open conversation, then Rename' },
      { label: 'Per-session', value: 'Click Transcripts in the session command bar' },
    ],
    proTip:
      "Reading back a long session? Use the outline to jump straight to one of your prompts -- and search jumps you to the exact turn without scrolling.",
    bullets: [
      "**Chat-transcript viewer** -- Claude's and Codex's own transcripts, rendered as readable chat",
      '**Grouped** by Recent, Projects, Machines, Accounts or Dates; conversations live in ~/.claude/projects and each Codex account\'s sessions folder',
      '**Full-text search** across all conversations; jump straight to the matching turn',
      '**Outline** beside the open conversation, and **Transcripts** in each session\'s command bar',
    ],
    // 2.1.3-beta.40 sweep: step-logs.jpg showed the page before the conversations list, and it is gone. The shell shot
    // stands in until a shot of the new page with no account, no assistant's mark and no version in it.
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'settings',
    title: 'Settings',
    sinceVersion: '1.2.155',
    section: 'admin',
    summary:
      'Every preference you can set lives here, organised in a left rail. Sandboxed renderer + signed updates + zod-validated IPC keep the app safe; the visible knobs let you tune everything else.',
    highlights: [
      'General -- default working dir, machine name, update channel, theme, **Title bar statuses** (Hidden or Always shown, under Theme), security toggles, and the Tokenomics switch (the usage index can be switched off)',
      'General, under Terminal -- **Plain terminals through the session helper** (a preview, off by default) keeps local Terminal only tabs and local partner terminals running on Windows if the app crashes, or through an update when you choose **Keep running**. **Claude Code and Codex sessions through the session helper** (on by default) runs local Claude Code and Codex sessions inside the helper, so on Windows they outlive a crash for 30 minutes. The **Machines** page shows the helper and what it holds. Remote sessions have no switch: a Claude Code SSH tab, or a Codex config\'s tab, to a Linux machine, a Mac or a Windows machine you added on the Machines page runs through the session helper there, with its status line, its hooks and the Conductor\'s tools, and an SSH Persistent tab is kept there until you end it, through a quit or an update (on a Windows machine, where its bar\'s **Connection** says such tabs are kept)',
      'Accounts -- the Providers card (Claude Code and Codex on or off), which account runs code reviews, and archived accounts; the accounts themselves are on the **Accounts** page',
      'Status Line -- toggle each element of the in-terminal status bar + font + size',
      'Shortcuts -- rebind every keyboard shortcut',
      'GitHub -- sign in (OAuth / PAT / gh CLI) and configure per-session integration',
      'Custom Commands -- every command button across your configs, and what a prompt button does in every session: **Send the prompt** (the default) or **Type it only**, which leaves its text for you to send with Enter; **Announce** follows the same choice. Each button\'s row gives its kind, where it runs and where it shows',
      'About -- version, build time, replay training, view What\'s New',
      'Services -- the **Statuses** button, just left of the theme toggle, holds the title bar\'s statuses: open it for a row and a pin on each group; a pinned group is on the bar, and one that is not pinned slides a part out beside the button only for news, and takes it back when the news clears. **Services**, beside Sentinel in the title bar\'s first group, opens the Services overlay: a row for each background service (hooks gateway, Transcripts, Tokenomics, Watchdog, MCP server, whose menu also has **Start browser** and **Stop browser** for Vision\'s browser) with its real state and a Restart where one makes sense, and one card for each machine, with everything that runs there and **Open machine** in its menu. **Simple** or **Advanced**, as you chose last; Advanced ends This computer\'s card with **This week**, how many freezes and for how long, and a freeze that is slow now makes the part say **Slow**; a press opens that line. Each card\'s CPU and memory are read once, as the page opens: the app\'s main, window and GPU on This computer, and each machine\'s helper and sessions. A machine you added that is unreachable shows in the title bar, with **Reconnect**, only while a tab is open on it or a session you left running waits for it',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Click  ⚙  in the sidebar nav' },
      { label: 'Statuses', value: 'Title bar → Statuses, left of the theme toggle' },
      { label: 'Services', value: 'Title bar → Services (first group)' },
      { label: 'Replay tour', value: 'About → Replay Training' },
      { label: 'What\'s new', value: 'About → View full changelog' },
    ],
    proTip:
      'Settings is also where you pick Stable or Beta updates, rebind every shortcut, choose which statusline metrics show, and toggle local transcript indexing -- all without leaving the app.',
    bullets: [
      '**Disable dynamic workflows** globally',
      '**Sandbox enabled** -- renderer runs in a sandboxed process',
      'Choose **Stable or Beta** update channel for app updates',
      'Customize **keyboard shortcuts**, terminal font size, and status line metrics',
    ],
    withoutClaude: {
      bullets: [
        '**Sandbox enabled** -- renderer runs in a sandboxed process',
        'Choose **Stable or Beta** update channel for app updates',
        'Customize **keyboard shortcuts**, terminal font size, and status line metrics',
      ],
    },
    // step-security.jpg shows the old Settings rail, which still lists the
    // Codex page this release retired, so the neutral shell shot stands in
    // until a recapture.
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'sentinel',
    title: 'Sentinel',
    sinceVersion: '1.5.37',
    section: 'admin',
    summary:
      'An opt-in watcher that notices when Claude Code or Codex updates and checks whether the new version might affect the app. It opens beside Services in the title bar, one row for each assistant you use, and never opens by itself or changes anything.',
    highlights: [
      'At startup it analyses a Claude Code or Codex version newer than the newest one it has checked; going back to an older version runs no analysis, and **Re-run** analyses the version installed. **Fail-open**, so it never blocks the app',
      'Checks the Claude Code changelog or the Codex release notes against the app\'s compatibility assumptions; a version newer than the app was tested with raises no finding by itself, and the analysis of its notes says whether it breaks anything',
      'One **row for each assistant** you use: its version and one result. Open a row for its findings (Mute, Dismiss, the arrow for the evidence), its checks and the account it ran on',
      'A **red or amber count** on an assistant\'s group in the title bar (in its row of the **Statuses** list while the group is folded) says it has breaking findings or warnings; press it to open Sentinel at that row. The Sentinel part slides out of a folded bar for a new breaking finding or a check that could not run, and goes back once you have opened Sentinel',
      'Each assistant is checked on **its own account**, Auto by default, and spends that assistant\'s usage; that is why it is off by default',
      'A hot-reloadable registry means unknown or brand-new models still get a colour, label, and pricing',
      'Opt-in -- turn it on or off in **Settings, General, under Sentinel**; it takes effect after a restart',
    ],
    howToTrigger: [
      { label: 'Open', value: 'Click Sentinel in the title bar (in the Statuses list while it is folded), or an assistant\'s count' },
      { label: 'Enable', value: 'Settings, General, under Sentinel: Enable Sentinel' },
      { label: 'Account', value: 'Settings, General, under Sentinel: Account, one for each assistant' },
      { label: 'Report', value: 'Sentinel menu -> Copy report' },
    ],
    proTip:
      'When a check stops for the account you chose (a limit, signed out), its row offers Use with the best other account: one press chooses it and checks again.',
    bullets: [
      'Opt-in watcher that flags when a **Claude Code or Codex update** might affect the app',
      'Opens **beside Services**, one row for each assistant; never by itself',
      'A **red or amber count** on an assistant\'s group says it found something',
      'Toggle it and choose each assistant\'s **Account** in **Settings, General, under Sentinel**',
    ],
    // No dedicated Sentinel capture exists yet. (Future capture:
    // step-sentinel.jpg / the Sentinel panel.)
    // step-security.jpg shows the old Settings rail, which still lists the
    // Codex page this release retired, so the neutral shell shot stands in
    // until a recapture.
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'tips',
    title: 'Tips & Shortcuts',
    sinceVersion: '1.0.0',
    section: 'tips',
    summary:
      'Power moves you\'ll start using on day two. A tip pill in the session header pulses contextual tips as you discover features, so most of these surface naturally as you work.',
    highlights: [
      'Ctrl+Tab / Ctrl+Shift+Tab -- cycle between sessions',
      'Ctrl+1–9 -- jump directly to session N',
      'Right-click a page tab -- **Pin tab** keeps that page as a tab of its own (a page with a form half filled or a sign-in running is kept for you); Ctrl+W closes the tab in front',
      'Shift+click a Global prompt button -- send that one press to every open Claude Code and Codex session, only the ones on this computer or on another machine, or the ones you pick; the app asks first',
      'Right-click a prompt button, then Broadcast -- the same for any prompt button with no arguments that is not set to send to every session, without changing the button',
      'The megaphone at the start of the Global buttons -- **Announce**: write one message and send it to every open session, the Local or Remote ones, or the ones you pick',
      'Alt+Up / Alt+Down -- move the session card, saved config or group header with the focus up or down a place in its own list (or drag it there; a group drags by its header, with everything in it)',
      'Alt+V -- paste a clipboard image into a Claude Code or Codex session: the app presses the assistant\x27s own paste key, so the image shows as [Image #1] and no path is typed; with focus outside the terminal it also sends a short sentence and Enter. Ctrl+V pastes a picture too when the clipboard holds only a picture. In a plain terminal, or a session\'s partner shell in a partner view, Alt+V goes to the program there as a key',
      'Esc -- close browser pane / dismiss tour / cancel context menu',
      'Any right-click or ... menu -- the arrow keys walk it, Enter picks, Escape or Tab closes it; Right opens a layer such as a section\'s Colour, and an item that cannot be used says why under it',
      'Status bar -- live tokens, cost, rate limits',
    ],
    withoutClaude: {
      highlights: [
        'Ctrl+Tab / Ctrl+Shift+Tab -- cycle between sessions',
        'Ctrl+1-9 -- jump directly to session N',
        'Right-click a page tab -- **Pin tab** keeps that page as a tab of its own (a page with a form half filled or a sign-in running is kept for you); Ctrl+W closes the tab in front',
        'Shift+click a Global prompt button -- send it to every open session, only the ones on this computer or on another machine, or the ones you pick; the app asks first',
        'Right-click a prompt button, then Broadcast -- the same for any prompt button with no arguments that is not set to send to every session, without changing the button',
        'The megaphone at the start of the Global buttons -- **Announce**: write one message and send it to every open session, the Local or Remote ones, or the ones you pick',
        'Alt+Up / Alt+Down -- move the session card, saved config or group header with the focus up or down a place in its own list (or drag it there; a group drags by its header, with everything in it)',
        'Alt+V -- paste a clipboard image into a Codex session: the app presses Codex\x27s own paste key, so the image shows as [Image #1] and no path is typed; with focus outside the terminal it also sends a short sentence and Enter. Ctrl+V pastes a picture too when the clipboard holds only a picture. In a plain terminal, or a session\'s partner shell in a partner view, Alt+V goes to the program there as a key',
        'Esc -- close browser pane / dismiss tour / cancel context menu',
        'Any right-click or ... menu -- the arrow keys walk it, Enter picks, Escape or Tab closes it; Right opens a layer such as a section\'s Colour, and an item that cannot be used says why under it',
        'Status bar -- live tokens, cost, rate limits',
      ],
    },
    howToTrigger: [
      { label: 'Rebind', value: 'Settings → Shortcuts' },
      { label: 'Tip pulse', value: 'Session header → 💡' },
    ],
    proTip:
      'Hover the bottom-toolbar lightbulb to see the catalogue of tips you haven\'t triggered yet -- useful for finding features you didn\'t know existed.',
    bullets: [
      '**Ctrl+Tab** / **Ctrl+Shift+Tab** to cycle between sessions',
      '**Ctrl+1-9** to jump directly to a session by number',
      'Create **quick command buttons** with customizable arguments',
      'Live **statusline** shows tokens, cost, and rate limits',
    ],
    // step-tips.jpg shows the old Settings rail, which still lists the Codex
    // page a release retired, and a shortcut list from before two more
    // shortcuts were added, so the neutral shell shot stands in until a
    // recapture (scripts/capture-training-screenshots.ts writes step-tips.jpg).
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'dynamic-workflows',
    title: 'Dynamic Workflows',
    sinceVersion: '1.5.12',
    section: 'productivity',
    needsClaude: true,
    summary:
      'Opus 4.8\'s dynamic workflows orchestrate tens to hundreds of parallel subagents from a JavaScript script Claude writes for you. Run `workflow` in your prompt, run `/effort ultracode`, or use the bundled `/deep-research`. Watch progress via `/workflows`. Caps: 16 concurrent agents, 1000 total per run.',
    highlights: [
      'Ask in the prompt: include the word **workflow** and Claude writes one for the task',
      'Auto-mode: run `/effort ultracode` in Claude to enable auto-orchestration for every task',
      'Bundled: `/deep-research <question>` is the headline preview workflow',
      'Watch with `/workflows` -- per-phase agent counts, token totals, drill-down per agent',
      'Save with `s` in the `/workflows` view -- becomes `/<name>` in future sessions',
    ],
    howToTrigger: [
      { label: 'One-off', value: "include 'workflow' in your prompt" },
      { label: 'Auto every task', value: 'run /effort ultracode in Claude' },
      { label: 'Disable globally', value: 'Settings → General → Security → Disable Claude Code dynamic workflows' },
    ],
    proTip:
      'Workflows can burn 1000-agent tokens fast. The Conductor\'s tokenomics still tracks the spend per session so you can see exactly what a run cost.',
    bullets: [
      '**Background orchestration** -- subagents run in parallel while your session stays free',
      '**/effort ultracode** in Claude enables it automatically for every task',
      '**/deep-research** is the bundled example; **/workflows** lists active runs',
      'Conductor: **Disable Claude Code dynamic workflows** in Settings -> Security if you want it off',
    ],
    // step-dynamic-workflows.jpg shows Settings with the Built-in Tools section
    // and a Codex page, both gone; the shell shot stands in until it is captured
    // again (scripts/capture-training-screenshots.ts).
    screenshotFilename: 'v2-shell-hero.jpg',
  },
  {
    id: 'ai-usage-meter',
    title: 'AI Usage Meter',
    sinceVersion: '2.0.0',
    section: 'integrations',
    summary:
      'A unified usage meter for your AI spend. A compact chip on the session status strip shows GitHub Copilot AI-credit usage at a glance; click it for a popover that breaks down GitHub usage per model and shows the Claude and Codex rate-limit windows of this run\'s sessions side by side when both are on. It turns a warning colour the moment GitHub bills you past your included credits.',
    highlights: [
      'A compact chip in the **repo strip** shows credits used (and your cap, when set) without opening anything',
      'When GitHub bills past your included credits the chip shifts to a **warning** and shows the billed amount (for example +$11.69)',
      'Click the chip for a **popover** with per-model GitHub rows, covered and billed totals, plus Claude and Codex 5h / 7d windows side by side when both are on',
      'Read-only and best-effort -- it never changes anything, and it fails quietly when a token lacks billing scope',
      'Set your **included-credit cap** in Settings, Status Line so the chip can show a used-of-cap ratio',
    ],
    howToTrigger: [
      { label: 'Enable', value: 'Settings -> GitHub -> AI usage meter' },
      { label: 'Open the breakdown', value: 'Click the AI chip in the repo strip' },
      { label: 'Set the cap', value: 'Settings -> GitHub -> Included-credit cap' },
    ],
    proTip:
      'The billed number is the headline signal. As long as the chip stays neutral you are inside your plan; the moment it goes amber with a +$ amount, GitHub is charging you past your included AI credits.',
    bullets: [
      'Compact **AI-usage chip** in the repo strip -- credits used, and your cap when set',
      'Goes to a **warning** with the billed amount once GitHub bills past your included credits',
      'Click for a popover: **per-model GitHub rows** plus **Claude and Codex** 5h / 7d windows, side by side when both are on',
      'Enable it and set your cap in **Settings, GitHub**; it is read-only and best-effort',
    ],
    // No dedicated AI-usage capture exists yet; the GitHub panel shot stands in
    // until the meter is captured. (Future capture: step-ai-usage.jpg / the
    // repo-strip chip + the unified usage popover.)
    screenshotFilename: 'github-panel.jpg',
  },
  {
    id: 'github-sidebar',
    title: 'GitHub Sidebar',
    sinceVersion: '1.4.0',
    section: 'integrations',
    summary:
      'Side-by-side PR awareness right inside your terminal. The right rail surfaces your branch\'s PR status, CI runs, reviews, and unresolved threads -- sign in once via OAuth, PAT, or adopt your existing gh CLI auth.',
    highlights: [
      'PR snapshot for your current branch -- status, draft, mergeability',
      'CI runs feed -- green / red / pending per workflow, last 5 visible',
      'Reviews + unresolved threads with click-through to GitHub',
      'Local git state -- ahead/behind main, dirty/clean, staged/unstaged',
      'Session-context inference -- issue # parsed from branch / transcript / PR body',
    ],
    howToTrigger: [
      { label: 'Sign in', value: 'Settings → GitHub → OAuth or PAT' },
      { label: 'Adopt gh CLI', value: 'Settings → GitHub → "Use existing gh auth"' },
      { label: 'Toggle', value: 'GitHub, in the session\'s tab header → the panel, or Configure GitHub for this session' },
    ],
    proTip:
      'OAuth is fastest if you already have GitHub in a browser -- one click. PAT is the move for headless / CI machines where there\'s no browser to do the redirect dance.',
    bullets: [
      '**PR snapshot** for your current branch -- status, CI runs, reviews, unresolved threads',
      '**Session context** infers the issue you are on from branch, transcript, or PR body',
      '**Local git state** -- ahead/behind, dirty/clean, staged/unstaged -- always visible',
      'Sign in via **OAuth**, PAT, or adopt your existing **gh CLI** auth. Per-session opt-in',
    ],
    screenshotFilename: 'github-panel.jpg',
  },
]

/** The cards for the assistants in use, each with its copy for that mode
 *  (P4.11, row 14), for the Feature Guide and the Feature tour. With Codex
 *  alone, a card that needs Claude Code is not shown and a card with copy for
 *  that mode shows it; with Claude Code alone, a card that needs Codex as well
 *  is not shown; with
 *  both on, or neither (a state setup never leaves), every card as written. */
export function stepsForAssistants(steps: readonly TrainingStep[], only: OnlyAssistant): TrainingStep[] {
  if (only === 'codex') return steps.filter((s) => !s.needsClaude).map((s) => (s.withoutClaude ? { ...s, ...s.withoutClaude } : s))
  if (only === 'claude') return steps.filter((s) => !s.needsCodex)
  return [...steps]
}

/** Returns the highest sinceVersion across all training steps */
export function currentTrainingVersion(): string {
  let max = '0.0.0'
  for (const step of trainingSteps) {
    if (compareTrainingVersions(step.sinceVersion, max) > 0) {
      max = step.sinceVersion
    }
  }
  return max
}

/** Returns steps added after the given version, or all if no version provided */
export function getNewSteps(lastVersion?: string): TrainingStep[] {
  if (!lastVersion) return trainingSteps
  return trainingSteps.filter(
    (step) => compareTrainingVersions(step.sinceVersion, lastVersion) > 0
  )
}

/** major.minor.patch of a version; what follows the numbers (a prerelease
 *  such as -beta.2 or -rc.10) is not read, and an unreadable one is 0.0.0. */
function versionCore(v: string): [number, number, number] {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(typeof v === 'string' ? v.trim() : '')
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0]
}

/** Compare two tour versions: >0 if a is newer, <0 if older, 0 if the same.
 *  A prerelease is read as its release, since a 2.1.1 beta carries the 2.1.1
 *  cards (PR 4 VM final: '2.1.1-beta.2' split on dots read as 2.1.0, so the
 *  2.1.1 cards counted as unseen). */
export function compareTrainingVersions(a: string, b: string): number {
  const pa = versionCore(a)
  const pb = versionCore(b)
  for (let i = 0; i < 3; i++) {
    const diff = pa[i] - pb[i]
    if (diff !== 0) return diff
  }
  return 0
}
