## 2026-12-26 -- GUIDE45: walks of the app's own pages

**What landed.** Walks of thirteen of the app's own features, recorded from the
built app on the hosted runners, dark and light: saved configs and sessions,
what is kept and sent, tips and shortcuts, restart, Tokenomics, Insights,
Memory, Sentinel, accounts, services, agent tools, settings and the
orchestration preview. Restart is written whole and leaves the list of walks
still to come.

**Sample states.** Three walks need more than the sample data, each in its own
file under `scripts/guide-walks/states`: restart (the sample program keeps the
line typed into its conversation and shows it again after Restart, as the real
one does), tips (tips are on and the others are
already seen, so the walk's own tips show in order) and Sentinel (it is on, the
installed versions count as checked so nothing runs at the start, and it holds
one made-up warning, whose quoted line is the one the app's own tests use).
Everything on screen is made up: the accounts, sessions, usage figures, reports, memory files,
the note and the finding.

**Where the words differ from the plan.** The line of "What is kept, what is
sent" says where configs, transcripts and usage figures are kept, and does not
say they stay on this computer: what an assistant, or Insights, sends to its
provider goes with its use. The last step of the agent tools walk says what a
switch changes, which is the tools of the next session started. The update
channel is the first step of "What is kept, what is sent", where the plan has it
last: the field stands where the page opens, so it can be shown large.

**Left out of the restart walk.** No step shows Restart on a Codex session: it
is the same button there.

**The card's mark after Restart.** In 4 of 5 recordings the session's card
carried the ended mark after Restart, and the picture of the walk's third step
showed it (issue #908). The card is now outside that picture. The mend of #908
puts the walk's wait for the idle card back.

**The processor figures of the Services walk.** Its pictures show the app and
This computer above 100 % CPU. The panel reads as it opens and again on Check
now. The figures in these pictures are the recording machine's, which has no
graphics card, and the last recording of beta 45 takes sample figures.

**Seen on the way.** The one-row difference once seen between the two themes of
the session marks walk comes from the app's terminal after a resume, not from
the recorder. Neither was changed here.

**ADR-009 note.** Walk data, one list in `src/shared/guide/types.ts`, three
state files and one stand-in (`scripts/guide-walks/stand-in/kept-turns.cjs`)
that only run on the recorder's own stage on a hosted runner. No app code, no
screen and no file the recorder already had is changed.

**Parts the feature map does not have yet**, as the recorder lists them, by file
under `src/renderer/components/` unless a path is given:

- AccountLaunchGate.tsx: account-launch-confirm
- AgentToolsPage.tsx: tool-canvas, tool-claude-review, tool-codex-review, tool-vision, tool-vision-switch
- BuildIdentityLine.tsx: build-identity-line
- ConductorHealthPill.tsx: status-bar-services
- ConductorServicesPanel.tsx: services-rows, services-view-advanced, services-view-simple
- InsightsPage.tsx: insights-account-picker, insights-new-run, insights-run-picker
- MemoryPage.tsx: memory-search-input
- NoteDialog.tsx: note-content, note-label, note-save, note-scope-config
- RestartControl.tsx: restart-warning, restart-warning-restart, strip-restart
- SettingsPage.tsx: buttons "About", "Font & Size", "Shortcuts", "Status Line" and "View full changelog", labels "Panels size" and "Size", settings-statuses, status-line-preview-row
- Sidebar.tsx: label "Config", panel-tab-saved
- TabBar.tsx: the close button of a tab
- TipCard.tsx: tip-card, tip-card-primary
- accounts/AccountCard.tsx: accounts-card-reset, accounts-card-role, accounts-line-figure, accounts-row
- accounts/AccountsPage.tsx: button "Add account"
- accounts/bar/AccountDetails.tsx: accounts-bar-running, accounts-bar-sign-in, accounts-bar-usage
- accounts/bar/AddAccount.tsx: accounts-add-sign-in
- command-bar/NotesTool.tsx: notes-add, notes-popover, notes-tool
- config-editor/groups.tsx: group-session, session-new-conversation
- logs/ConversationButtons.tsx: logs-resume
- logs/ConversationList.tsx: log-conversation
- memory/MemoryTree.tsx: the row, meter, note and note actions of a project
- orchestration-preview/scenario.ts: label "Walkthrough chapters"
- sentinel/SentinelDot.tsx: sentinel-cap
- sentinel/SentinelPanel.tsx: sentinel-finding, sentinel-finding-open, sentinel-panel-menu, sentinel-rerun, sentinel-row-claude-findings, sentinel-row-claude-toggle, services-menu
- services/MachineCard.tsx: svc-helper-this-computer-usage
- settings/LogsSettings.tsx: settings-logs-row-keep, settings-logs-row-size
- settings/TokenomicsSettings.tsx: settings-tokenomics
- sidebar/AskConductorDock.tsx: sidebar-tip-next, sidebar-tip-pill
- sidebar/EntryRow.tsx: config-row
- sidebar/GroupHeader.tsx: group-header-name, group-header-start-all
- sidebar/SessionRow.tsx: the card of a session (data-session-id)
- sidebar/SidebarNav.tsx: the nav buttons of accounts, cloud agents, insights, transcripts, memory, settings, Tokenomics and vision
- sidebar/sidebarMenus.tsx: ctx-edit
- src/renderer/utils/shortcuts.ts: the keys of New config
- tokenomics/CostOverTimeChart.tsx: tk-chart-title
- tokenomics/FilterBar.tsx: button "30d", tk-account-filter
- tokenomics/KpiRow.tsx: tk-kpi-split, tk-kpi-tokens-7d, tk-kpi-tokens-life
- tokenomics/SessionDetailDrawer.tsx: label "Session detail"
- tokenomics/SessionsTable.tsx: tk-session-account

**Left for later pull requests.** The guide's page; accepting a run's packs into
the build; the walks still to come (ask, snap, dynamic-workflows,
switch-account, coming-back, machines, remote-sessions); the answers and the
app's own knowledge.

**Other surfaces.** Nothing a user sees yet, so the 2.1.3-beta.45 entry gains no
line. App knowledge, tips and README: nothing is made untrue by this change.
