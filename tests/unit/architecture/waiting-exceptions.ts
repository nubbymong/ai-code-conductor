// What the waiting net (waiting-part.test.ts) lets stand (#823, WAIT42 PR 3): the one list of exceptions.
// An entry is (file, the exact text, how many times, why). The number counts: a second still "Loading..." in a
// file that has an entry fails, a new busy button is a decision and not a slip, and an entry that matches
// nothing any more fails too. Five kinds of entry, and only these:
//
//  BUTTON  A button that changes to its own busy word (Saving, Sending, Checking on Check again). The word is the
//          press's own answer and keeps its place, and the net holds that the word is drawn IN A BUTTON (the element
//          the text is in, not the file it is in). Most draw no line. The buttons that start a long job (Delete,
//          Export, Check again, Adopt, the GitHub step's three) also draw the part's line along their lower edge
//          from the press (WaitEdge): those are places in waiting-places.test.tsx, not here.
//  HOVER   A hover, an accessible name or a drawn note that names what the control beside it is doing: not a
//          screen that waits, and the one the user presses has the part where it waits.
//  NOWAIT  Words that are no wait of the app: a state of a session that waits on the user, a figure, a title.
//  STAYS   One of the eight that stay as they are: one value's pending sweep, or a checking dot. They wait for
//          one number among others, the rest of the screen is drawn, and the sweep is the statusline's own loop.
//  SIGNAL  A glow that asks for the user (needs-you); it is not a wait.
export type ExceptionKind = 'BUTTON' | 'HOVER' | 'NOWAIT' | 'STAYS' | 'SIGNAL'

export interface WaitException { file: string; text: string; count: number; kind: ExceptionKind; why: string }

const C = 'src/renderer/components/'
const O = 'src/renderer/onboarding/'

const button = (file: string, text: string, count = 1, why = 'the button\'s own busy word'): WaitException => ({ file, text, count, kind: 'BUTTON', why })

export const WAIT_EXCEPTIONS: readonly WaitException[] = [
  // ── The busy words of buttons ──────────────────────────────────────────────
  button(C + 'accounts/bar/AddAccount.tsx', 'Adding...'),
  button(C + 'AiUsagePopover.tsx', 'Refreshing', 1, 'Refresh, while the GitHub usage is read again'),
  button(C + 'BottomBar.tsx', 'Checking...', 1, 'the Check again button of the CLI notice'),
  button(C + 'CanvasDecisionNotices.tsx', 'Sending…', 1, 'Send again, while it sends'),
  button(C + 'CanvasEmptyState.tsx', 'Opening…'),
  button(C + 'CanvasEmptyState.tsx', 'Resuming…', 2, 'Resume anyway and Resume, while the canvas resumes'),
  button(C + 'CanvasEmptyState.tsx', 'Discarding…'),
  button(C + 'CanvasNotesPanel.tsx', 'Submitting…', 1, 'the review\'s own submit button'),
  button(C + 'CanvasQueuePopover.tsx', 'Resuming…', 2, 'Resume anyway and Resume, while the canvas resumes'),
  button(C + 'CanvasQueuePopover.tsx', 'Discarding…'),
  button(C + 'ExcalidrawModal.tsx', 'Copying…', 1, 'the button label of a copy under way'),
  button(C + 'ExcalidrawPane.tsx', 'Copying…', 1, 'the copy button\'s label while a copy runs'),
  button(C + 'FeatureGuidePage.tsx', 'Opening…', 1, 'Ask, while Ask Conductor opens'),
  button(C + 'github/config/AccountPanel.tsx', 'Starting', 1, 'Re-authorize, while its sign-in starts'),
  button(C + 'github/config/AddProfileModal.tsx', 'Starting', 1, 'Sign in with GitHub, while its sign-in starts'),
  button(C + 'HostSignInNotice.tsx', 'Adopting...', 1, 'Adopt; the dialog also draws the line on the button\'s edge'),
  button(C + 'InsightsPage.tsx', 'Checking…', 2, 'Re-check sign-ins and Refresh'),
  button(C + 'LogsWipeModal.tsx', 'Deleting…', 1, 'the delete; the dialog also draws the line on the button\'s edge'),
  button(C + 'NewAccountPrompt.tsx', 'Adding...'),
  button(C + 'NewAgentDialog.tsx', 'Dispatching...'),
  button(C + 'settings/accounts/ProvidersCard.tsx', 'Checking...', 1, 'Check now and Check again'),
  button(C + 'tokenomics/GitHubCopilotCard.tsx', 'Refreshing', 1, 'Refresh, while the GitHub usage is read again'),
  button(C + 'SettingsPage.tsx', 'Checking...', 1, 'Check now, while an update check runs'),
  button(C + 'SettingsPage.tsx', 'Installing...', 1, 'Install now; the window then closes behind the Updating cover'),
  button(C + 'SetupDialog.tsx', 'Checking…', 3, 'Continue and Check again, while the check of Claude Code runs'),
  button(O + 'AssistantsStep.tsx', 'Saving...'),
  button(O + 'CodexReconfirmPage.tsx', 'Saving...'),
  button(O + 'CodexSetupStep.tsx', 'Checking...', 1, 'Check again; the page also draws the line on the button\'s edge'),
  button(O + 'GitHubStep.tsx', 'Connecting…', 1, 'Use the signed-in gh account; the page also draws the line on the button\'s edge'),
  button(O + 'GitHubStep.tsx', 'Starting…', 1, 'Sign in with GitHub; the page also draws the line on the button\'s edge'),
  button(O + 'GitHubStep.tsx', 'Verifying…', 1, 'Verify and save; the page also draws the line on the button\'s edge'),
  button(O + 'PathHintNotice.tsx', 'Adding…'),
  button(O + 'VersionConsentCard.tsx', 'Checking…', 1, 'Run it for me, while the version is read'),

  // ── A hover or an accessible name of the control beside it ────────────────
  { file: C + 'AgentCanvasButton.tsx', text: 'Returning to the terminal…', count: 1, kind: 'HOVER', why: 'the hover of the button that was pressed' },
  { file: C + 'AgentCanvasPane.tsx', text: 'Returning to the terminal…', count: 1, kind: 'HOVER', why: 'the hover of the close button that was pressed' },
  { file: C + 'CanvasNotesPanel.tsx', text: 'locating…', count: 1, kind: 'HOVER', why: 'a drawn note\'s own label while its box is found on the page' },
  { file: C + 'github/AiUsageChip.tsx', text: 'Loading your AI-credit usage from GitHub. Click for details.', count: 1, kind: 'HOVER', why: 'the hover of the chip before its first reading' },
  { file: C + 'WebviewButton.tsx', text: '\nWaiting: ${…}', count: 1, kind: 'HOVER', why: 'the hover of the browser button while its watch waits for the page' },
  { file: C + 'WebviewButton.tsx', text: '\nWatching ${…}…', count: 1, kind: 'HOVER', why: 'the hover of the browser button while it watches an address' },
  { file: C + 'GlobalLogsView.tsx', text: 'Exporting', count: 1, kind: 'HOVER', why: 'the reason the More menu gives for Export all while it runs; the page also draws the line on its row\'s edge' },
  { file: C + 'config-editor/MachineField.tsx', text: 'Checking', count: 1, kind: 'HOVER', why: 'the state mark of one row of the machine choice while the machines are read; the choice itself is drawn' },

  // ── Words that are no wait ─────────────────────────────────────────────────
  { file: C + 'ExcalidrawPane.tsx', text: 'Saving…', count: 1, kind: 'NOWAIT', why: 'the autosave\'s status word beside the drawing\'s name: the drawing stays drawn and in use while it saves' },
  { file: C + 'CanvasQueuePopover.tsx', text: 'Waiting on you', count: 1, kind: 'NOWAIT', why: 'a group of reviews that wait on the user' },
  { file: C + 'services/ServicesParts.tsx', text: 'Waiting', count: 1, kind: 'NOWAIT', why: 'a figure: sessions waiting out a retry' },
  { file: C + 'SetupDialog.tsx', text: 'Installing Claude Code', count: 1, kind: 'NOWAIT', why: 'the title of the step; its wait is the terminal and the part under it' },
  { file: C + 'sidebar/Badges.tsx', text: 'Waiting for input', count: 1, kind: 'NOWAIT', why: 'a session waiting on the user' },
  { file: C + 'settings/accounts/ManagedAccountsSection.tsx', text: 'Discarding did not finish; Discard finishes it', count: 1, kind: 'NOWAIT', why: 'the outcome of a discard that stopped, with the button that finishes it: nothing is running' },

  // ── The eight that stay (one value's pending sweep, or a checking dot) ────
  { file: C + 'BottomBar.tsx', text: 'Checking CLI', count: 2, kind: 'STAYS', why: 'the name of the CLI dot while it checks (BottomBar.tsx:362 stays)' },
  { file: C + 'SessionHeader.tsx', text: 'Loading account', count: 1, kind: 'STAYS', why: 'the name of the account chip\'s pending sweep (Cap.tsx stays)' },
  { file: C + 'SessionHeader.tsx', text: 'CapSkeleton', count: 1, kind: 'STAYS', why: 'the account chip\'s pending sweep (Cap.tsx stays)' },
  { file: C + 'ui/Cap.tsx', text: 'span', count: 1, kind: 'STAYS', why: 'the pending sweep of one value (Cap.tsx:137 stays)' },
  { file: C + 'sidebar/RemoteResumableSection.tsx', text: 'Checking with the host', count: 1, kind: 'STAYS', why: 'the name of the host-check dot (RemoteResumableSection.tsx:416 stays)' },
  { file: C + 'sidebar/RemoteResumableSection.tsx', text: 'Checking with the host...', count: 1, kind: 'STAYS', why: 'the hover of the host-check dot (RemoteResumableSection.tsx:416 stays)' },

  // ── A glow that asks for the user, and the one field that waits for a key ─
  { file: C + 'sidebar/SessionRow.tsx', text: 'span', count: 1, kind: 'SIGNAL', why: 'the needs-you glow of a card: it asks, it does not wait' },
  { file: C + 'TabToast.tsx', text: 'span', count: 1, kind: 'SIGNAL', why: 'the needs-you glow of a toast: it asks, it does not wait' },
  { file: C + 'SettingsPage.tsx', text: 'animate-pulse', count: 1, kind: 'SIGNAL', why: 'a field that listens for a shortcut key waits for the user, not the app (the one Tailwind pulse left, counted in TAILWIND_USES)' },
]

/** The eight that stay: each file still draws its one thing, by this mark. A change here is a decision. */
export const THE_EIGHT_THAT_STAY: ReadonlyArray<{ file: string; mark: string }> = [
  { file: C + 'accounts/AccountsPage.tsx', mark: 'statusline-pending-track' },
  { file: C + 'accounts/UsagePie.tsx', mark: 'statusline-pending-track' },
  { file: C + 'accounts/usage-parts.tsx', mark: 'statusline-pending-track' },
  { file: C + 'terminal/RateLimitBar.tsx', mark: 'statusline-pending-track' },
  { file: C + 'usage-dots.tsx', mark: 'statusline-pending-track' },
  { file: C + 'ui/Cap.tsx', mark: 'statusline-pending-track' },
  { file: C + 'BottomBar.tsx', mark: 'rr-host-check' },
  { file: C + 'sidebar/RemoteResumableSection.tsx', mark: 'rr-host-check' },
]
