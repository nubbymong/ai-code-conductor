// The row language the Accounts and Machines pages share (planning #517 and
// #518), in one plain module: both pages draw with it, and it imports
// nothing, so a test or a Playwright spec can read it without the renderer.

/** The rule between lines and above each group (nubbymong/aicc_planning#517):
 *  --border-strong, about 1.6:1 on --surface-stage, where --border-subtle was
 *  about 1.1:1 and the lines ran together. The open part's own hairline stays
 *  subtle, so the rule between accounts is the stronger one. */
export const ROW_RULE = 'var(--border-strong)'
