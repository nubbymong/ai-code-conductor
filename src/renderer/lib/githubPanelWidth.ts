/**
 * The width the GitHub panel takes beside a tab's terminal while that tab is on screen: 0 where the tab has none (its integration off, the panel
 * hidden, Ask Conductor). One selector: GitHubPanel draws by it, and the rule of terminal widths (components/terminal/terminalSize.ts) reads it,
 * so a tab is given the columns its pane has when it is shown (#848). Its own module, apart from the store it reads, so a test that replaces the
 * store keeps the rule.
 */

/** The width of a panel nobody has dragged. */
export const DEFAULT_PANEL_WIDTH = 340
/** The panel's least width: a drag stops there, and its aside is never drawn narrower. */
export const MIN_PANEL_WIDTH = 280

export function githubPanelWidth(
  state: { panelVisible: boolean; sessionStates: Record<string, { panelWidth?: number } | undefined> },
  session: { id: string; kind?: string; githubIntegration?: { enabled?: boolean } } | undefined,
): number {
  if (!session || session.kind === 'ask' || !session.githubIntegration?.enabled || !state.panelVisible) return 0
  return Math.max(MIN_PANEL_WIDTH, state.sessionStates[session.id]?.panelWidth ?? DEFAULT_PANEL_WIDTH)
}
