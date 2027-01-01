// Layer: Status strip (2.1.3-beta.42, #847). The strip under a session's terminal. On the map so far: the mode pill
// (components/strip/ModeControl.tsx), what the session may do and a way to change it, and the effort pill
// (components/strip/ModelEffortControls.tsx); the rest of the strip is counted in its own files.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const STRIP_FEATURES = [
  {
    id: 'status-strip.mode',
    name: 'Mode',
    files: [R + 'components/strip/ModeControl.tsx'],
    knowledge: [],
    guide: [],
    harnessItems: ['mode'],
    assistants: [
      { assistant: 'claude', kind: 'gap', what: 'The status line has no mode control for Claude Code: its mode is seen and changed only in its own screen.', issue: 1005 },
      { assistant: 'codex', kind: 'same', what: 'The pill shows the mode read from the conversation and changes it, from Codex 0.164.0 by typing /permissions.' },
    ],
    elements: [
      {
        id: 'status-strip.mode.pill', name: '[data]', anchor: { testid: 'strip-mode' }, kinds: ['action', 'hover'],
        does: 'Change mode', hover: '[data]',
      },
      {
        id: 'status-strip.mode.menu', name: 'Permissions menu', anchor: { menu: 47, testid: 'mode-menu' }, kinds: [],
        items: [
          { id: 'status-strip.mode.menu.mode', name: '[data]', anchor: { menu: 47, item: '*' }, kinds: ['action'], does: 'Set mode' },
        ],
      },
    ],
  },
  {
    // 2.1.3-beta.44: Switch account is one list at what opened it, with one
    // question in the list's own frame. Its doors: the account on the status
    // line, the account in the header, a session card's menu item, the launch
    // notice's Use another account, and the notice that a machine is not
    // signed in (which opens the list by itself).
    id: 'status-strip.account',
    name: 'Switch account',
    files: [R + 'components/SessionStatusStrip.tsx', R + 'components/switch-account/SwitchMenu.tsx', R + 'components/SessionHeader.tsx', R + 'components/sidebar/SessionContextMenu.tsx', R + 'components/LaunchAckConfirm.tsx', R + 'components/switch-account/switchWait.tsx', R + 'components/SwitchAccountChoice.tsx'],
    knowledge: [{ section: 'accounts', starts: 'Claude Code and Codex each have accounts of their own', covers: 'Switch account is one list, opened at what you pressed' }, { section: 'statusline', starts: 'Each Claude session can show a live status line', covers: 'From the left: the account' }],
    guide: ['switch-account', 'status-line'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Asks whether the conversation comes along, then restarts on the account you pick; on a Mac, a local session keeps its account.' },
      { assistant: 'claude', kind: 'gap', what: "When the restart for a switch is refused, a Claude Code tab keeps the new account's name although nothing moved.", issue: 999 },
      { assistant: 'codex', kind: 'differs', what: "Always carries the conversation to the account you pick, where Claude Code asks first; works on a Mac too. Before that account trusts the app's hooks, it may start fresh.", says: null },
    ],
    elements: [
      {
        id: 'status-strip.account.pill', name: '[data]', anchor: { testid: 'strip-account-pill' }, kinds: ['action', 'hover'],
        does: 'Opens the list of accounts to switch the session to', hover: '[data]', opens: 'status-strip.account.list',
      },
      // The header's account: a shared part draws its button, so the scan sees
      // no press of its own here; a press opens the same list.
      { id: 'status-strip.account.header', name: '[data]', anchor: { testid: 'session-pill-account' }, kinds: ['status', 'hover'], states: ['on-account'], hover: '[data]', opens: 'status-strip.account.list' },
      {
        id: 'status-strip.account.launch-menu', name: 'More', anchor: { menu: 39 }, kinds: [],
        items: [
          { id: 'status-strip.account.launch-menu.use-other', name: 'Use another account…', anchor: { menu: 39, item: 'use-other' }, kinds: ['action'], does: 'Declines the launch and opens the list for the tab', opens: 'status-strip.account.list' },
          { id: 'status-strip.account.launch-menu.open-accounts', name: 'Open Accounts', anchor: { menu: 39, item: 'open-accounts' }, kinds: ['action'], does: 'Declines the launch and opens the Accounts page' },
        ],
      },
      { id: 'status-strip.account.waiting', name: '[data]', anchor: { testid: 'strip-switch-waiting' }, kinds: ['status', 'hover'], states: ['switch-waiting'], hover: '[data]' },
      { id: 'status-strip.account.signing-in', name: 'Signing in', anchor: { testid: 'strip-signing-in' }, kinds: ['status'], states: ['signing-in'] },
      { id: 'status-strip.account.list', name: 'Switch account', anchor: { testid: 'switch-list' }, kinds: ['context', 'notice'] },
      { id: 'status-strip.account.machine', name: '[data]', anchor: { testid: 'switch-list-machine' }, kinds: ['hover'], hover: '[data]' },
      {
        id: 'status-strip.account.row', name: '[data]', anchor: { testid: 'switch-row-*' }, kinds: ['action', 'hover'],
        does: 'Switches to the account, signs it in, or takes back a waiting switch', hover: '[data]',
      },
      { id: 'status-strip.account.problem', name: '[data]', anchor: { testid: 'switch-list-problem' }, kinds: ['hover'], hover: '[data]' },
      { id: 'status-strip.account.wait-why', name: '[data]', anchor: { testid: 'switch-wait-why' }, kinds: ['status'], states: ['switch-waiting'] },
      { id: 'status-strip.account.wait-now', name: 'Switch now', anchor: { testid: 'switch-wait-now' }, kinds: ['action'], does: 'Runs the waiting switch at once' },
      { id: 'status-strip.account.menu-to', name: '[data]', anchor: { testid: 'session-ctx-switch-to' }, kinds: ['hover'], hover: '[data]' },
      { id: 'status-strip.account.question', name: 'Switch to', anchor: { testid: 'switch-ask' }, kinds: ['notice'] },
      { id: 'status-strip.account.question-account', name: '[data]', anchor: { testid: 'switch-to-*' }, kinds: ['hover'], hover: '[data]' },
      {
        id: 'status-strip.account.when', name: '[data]', anchor: { testid: 'switch-when-*' }, kinds: ['choice'],
        states: ['chosen', 'not-chosen'],
      },
      {
        id: 'status-strip.account.answer', name: '[data]', anchor: { testid: 'switch-ask-*' }, kinds: ['action'],
        does: 'Cancels, waits for the work to end, switches now, starts a new conversation or carries the conversation on',
      },
      { id: 'status-strip.account.rows', name: 'Accounts to switch to', anchor: { testid: 'switch-list-rows' }, kinds: ['status'], states: ['shown'] },
      // The card an ended tab shows when Switch account moved it from no account (#990).
      { id: 'status-strip.account.way-back', name: 'This session now runs on', anchor: { testid: 'claude-switch-back-card' }, kinds: ['status'], states: ['shown'] },
      { id: 'status-strip.account.way-back-switch', name: 'Switch back', anchor: { testid: 'claude-switch-back' }, kinds: ['action'], does: 'Starts the tab on none of your accounts again' },
      { id: 'status-strip.account.way-back-dismiss', name: 'Dismiss', anchor: { testid: 'claude-switch-back-dismiss' }, kinds: ['action'], does: 'Lets the way back go' },
    ],
  },
  {
    id: 'status-strip.effort',
    name: 'Model and effort',
    // The config window draws the two menus again, beside a config's own model and effort.
    files: [R + 'components/strip/ModelEffortControls.tsx', R + 'components/config-editor/ModelEffortFields.tsx'],
    knowledge: [{ section: 'model-list', starts: 'The Model menu, the config editor and the review tools offer', covers: 'offer what an account is served' }],
    guide: ['status-line', 'first-config'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Its Model and Effort menus list Claude models and levels; a pick types /model or /effort into the session.' },
      { assistant: 'claude', kind: 'gap', what: "Claude Code's Switch model and Change effort level questions do not set Needs you.", issue: 897 },
      { assistant: 'codex', kind: 'differs', what: "Lists and levels are Codex's own, and a Persistent mode sits under Effort. A pick types /model, or opens Codex's picker on an older Codex.", says: { words: 'Persistent', file: 'src/renderer/providers/codex/index.ts' } },
    ],
    elements: [
      {
        id: 'status-strip.effort.pill', name: '[data]', anchor: { testid: 'strip-effort' }, kinds: ['action', 'hover'],
        does: 'Change effort', hover: '[data]',
      },
      {
        id: 'status-strip.effort.model-pill', name: '[data]', anchor: { testid: 'strip-model' }, kinds: ['action', 'hover'],
        does: 'Change model', hover: 'Model', opens: 'status-strip.effort.model-menu',
      },
      {
        id: 'status-strip.effort.model-menu', name: 'Model menu', anchor: { menu: 15, testid: 'model-menu' }, kinds: [],
        items: [
          { id: 'status-strip.effort.model-menu.model', name: '[data]', anchor: { menu: 15, item: '*', testid: 'model-menu-item' }, kinds: ['choice'], states: ['chosen', 'not-chosen'] },
          { id: 'status-strip.effort.model-menu.more', name: 'More versions', anchor: { menu: 15, item: 'model-more', testid: 'model-menu-more' }, kinds: ['action'], does: 'Shows the older models' },
        ],
      },
      {
        id: 'status-strip.effort.effort-menu', name: 'Effort menu', anchor: { menu: 42, testid: 'effort-menu' }, kinds: [],
        items: [
          { id: 'status-strip.effort.effort-menu.level', name: '[data]', anchor: { menu: 42, item: '*', testid: 'effort-menu-item' }, kinds: ['choice'], states: ['chosen', 'not-chosen'] },
        ],
      },
    ],
  },
  {
    id: 'status-strip.context',
    name: 'Context',
    files: [R + 'components/SessionStatusStrip.tsx'],
    knowledge: [],
    guide: ['status-line', 'first-config'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Tokens in use against the window, or the point where Claude Code compacts, from its status line; Compact types /compact.' },
      { assistant: 'codex', kind: 'same', what: "Tokens in use against Codex's window show, and Compact types /compact." },
      { assistant: 'codex', kind: 'gap', what: "After going back in a conversation on another machine, Codex's status line, the context meter included, stops following it.", issue: 894 },
    ],
    elements: [
      {
        id: 'status-strip.context.meter', name: 'Context', anchor: { testid: 'strip-context' }, kinds: ['hover'],
        hover: 'The tokens in use and the session figures, also where the strip has no room to draw them',
        items: [
          { id: 'status-strip.context.meter.figure', name: '[data]', anchor: { testid: 'strip-context-figure' }, kinds: ['hover'], hover: '[data]' },
        ],
      },
      {
        id: 'status-strip.context.figure-room', name: 'Context', anchor: { testid: 'strip-context-figure-give' }, kinds: ['hover'],
        hover: 'The tokens in use and the session figures, where the token count is drawn or was',
      },
      {
        id: 'status-strip.context.row', name: 'Session figures', anchor: { testid: 'strip-row' }, kinds: ['hover'],
        hover: 'The tokens in use and the session figures, where the context meter is turned off',
      },
    ],
  },
  {
    id: 'status-strip.limits',
    name: 'Usage limits',
    files: [R + 'components/terminal/RateLimitBar.tsx', R + 'components/MultiAccountStatusline.tsx'],
    knowledge: [{ section: 'statusline', starts: 'Each Claude session can show a live status line', covers: 'your 5-hour and weekly rate limits' }],
    guide: ['status-line'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: '5-hour, weekly and per-model bars, with extra usage beside them; a missing 5-hour limit says not reported.' },
      { assistant: 'codex', kind: 'differs', what: 'Credits stand where Claude Code shows extra usage, as a count and never money; with neither window the credits show alone.', says: { words: 'counted in Codex credits and never money', file: 'src/renderer/tips-library.ts' } },
    ],
    elements: [
      {
        id: 'status-strip.limits.meter', name: '[data]', anchor: { testid: 'limit-meter-*' }, kinds: ['status', 'hover'], states: ['shown'],
        hover: 'The figure used, when it was read and when it resets',
      },
    ],
  },
  {
    id: 'status-strip.restart',
    name: 'Restart',
    files: [R + 'components/RestartControl.tsx', R + 'components/RemoteRestartControl.tsx'],
    knowledge: [{ section: 'statusline', starts: 'Restart, at the right of every session', covers: 'it ends the assistant (or the terminal) where it runs' }],
    guide: ['restart'],
    assistants: [
      { assistant: 'claude', kind: 'same', what: 'Asks first, then restarts the same conversation; on another machine it can install a waiting update, while here Claude Code updates itself.' },
      { assistant: 'codex', kind: 'differs', what: "On this computer it also offers Pick a conversation, and the app installs a waiting Codex update here and on a Linux or Mac machine; never for a Codex from OpenAI's own installer, nor on a Windows machine.", says: { words: 'Pick a conversation', file: 'src/renderer/lib/restartControl.ts' } },
      { assistant: 'codex', kind: 'gap', what: 'Restart gives no warning while a sub-agent that Codex started is still working.', issue: 901 },
      { assistant: 'codex', kind: 'gap', what: 'Restart offers a Codex update that cannot install where Codex has an npm folder of its own, on macOS and Linux.', issue: 982 },
      { assistant: 'codex', kind: 'gap', what: 'A Codex update shows on Restart hours later than a Claude Code one.', issue: 883 },
    ],
    elements: [
      { id: 'status-strip.restart.button', name: 'Restart', anchor: { testid: 'strip-restart' }, kinds: ['action', 'hover'], does: 'Asks, then restarts the session', hover: 'What Restart does' },
      { id: 'status-strip.restart.warning', name: 'Restart warning', anchor: { testid: 'restart-warning' }, kinds: ['status'], states: ['shown'] },
      { id: 'status-strip.restart.confirm', name: 'Restart now', anchor: { testid: 'restart-warning-restart' }, kinds: ['action'], does: 'Ends the assistant and starts it again' },
    ],
  },
] as const satisfies readonly MapFeature[]
