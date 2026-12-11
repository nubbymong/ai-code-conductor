## 2026-12-10 -- beta.34 lane ND, the parts of three approved designs not yet built

The owner asked for every agreed UX in beta.34 ("basically any agreed ux can we get in 34",
"so we have some betas to get final feedback on the ux"). A read-only audit listed what the
approved mockups draw and the app did not. Lane ND (branch feat/b34-approved-ux-gaps, on
cb1842f17) builds those parts and nothing else: no surface is redesigned.

### Notices and dialogs v1 (approved 2026-12-08, canvas 08b4724e)

- One set of dialog parts, `src/renderer/components/ui/NoticeDialogParts.tsx`: the raised
  frame (`.nd-dlg`), the title, the where-chip (harness mark, SSH or SSH Persistent, machine),
  the one line, the choice rows (a radio group: arrow keys pick) and the buttons (`kr-btn`).
- dlg-hide-ask (`HideDockFeatureDialog.tsx`): "Hide Ask Conductor?" / "Hide tips?", the one
  line "Show it again in Settings." (tips: "Show them again in Settings."), Cancel and Hide.
  The sentences about what hiding switches off are gone.
- dlg-start (`LaunchAckConfirm.tsx`): "Start <name>?" (Retry for a cloud agent), the
  where-chip, the line "<account> not verified" (retiring for the earlier home-folder sign-in,
  not checked when the account is not known), More with Use another account and Open Accounts,
  Cancel and Start. Use another account answers No to this start and opens the existing
  Switch Account v3 chooser for the tab (`useSwitchDialogStore.open`): no new flow. The O5
  account picker in this dialog, and the saved-config move it made, are gone; after the
  review round (2026-12-11) so are the store's switch answer and TerminalView's branch that
  made the move: a launch question is answered yes or no.
- dlg-close (`SshCloseDialog.tsx`): "Close <name>?", the where-chip, two choices, Leave
  running (reattach later) and End session (stops it there), Cancel and the action, Close tab
  (or End session in red when End session is picked). The choices call the two behaviours the
  dialog had: leaveRunningAndClose and endRemoteAndClose.
- The replace page for that earlier sign-in, the Feature Guide and the user guide told the
  old picker's words; they now name Use another account and Start.

### Accounts and Machines v3 (canvas 0ea53e5e)

- kebab-other-machines: Other machines' head has a menu after Add a machine with How it works,
  which opens the Feature Guide on its Machines card (`utils/openGuide.ts`, an app:openGuide
  window event; App.tsx opens the guide tab and hands the card to FeatureGuidePage, which shows
  its section, clears a search and brings the card into view).

### Services v3 (canvas 3a630ec3)

- The MCP server row, down because its start failed, shows the reason (for example Port 19333
  is in use) with Relaunch. Relaunch goes through serviceHealth.restart('mcp') to the
  registry's MCP row, whose restart is the keeper in `src/main/services/mcp-relaunch.ts`: it
  clears the port the server last tried, starts the Conductor MCP server again in the main
  process, reads restarting meanwhile, keeps the new reason if the start fails again, refuses
  a second press while one runs, and never relaunches the app. The row's menu still says
  Restarts with the app.
- The hooks gateway in fallback shows how many times its process exited (Exited N times) and
  no action: going back to its own process while the app runs is still deferred (the
  supervisor spec, section 7: its secret and subscribers would have to move).

### For the pre-stable security round (planning #320)

- The MCP server Relaunch is on the Conductor MCP server path (ADR-009): it starts that server
  again on the port the app already resolves for this build, through the start the app already
  had. It adds no IPC channel (it is the existing serviceHealth.restart with the id mcp) and
  no new argument from the renderer. List it in that round.
- The launch-acknowledgement confirm (`LaunchAckConfirm.tsx`, WP2's consent gate for a
  launch on an unverified sign-in) is redrawn: account code under the ADR-009 path table.
  The arming delay (LAUNCH_ACK_ARM_MS) and the request-id guard are kept; focus still opens
  on Cancel. Both More items (Use another account, Open Accounts) answer No, and only once
  the question is armed (they go through the same reply as Cancel). Escape is the More
  menu's while it is open, read from the dialog's own More button.
- The confirm's third answer is gone (review round, 2026-12-11): `launchAckStore` lost
  requestChoice and switchAccount, and TerminalView's launch lost the branch that moved the
  session and its saved config to the account picked. A question is answered yes or no.
  List the store and that TerminalView block with the confirm in that round.
