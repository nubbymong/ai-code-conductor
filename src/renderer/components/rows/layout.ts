// The row language the Accounts and Machines pages share (planning #517 and
// #518), in one plain module: both pages draw with it, and it imports
// nothing, so a test or a Playwright spec can read it without the renderer.

/** The rule between lines and above each group (nubbymong/aicc_planning#517):
 *  --border-strong, about 1.6:1 on --surface-stage, where --border-subtle was
 *  about 1.1:1 and the lines ran together. The open part's own hairline stays
 *  subtle, so the rule between accounts is the stronger one. */
export const ROW_RULE = 'var(--border-strong)'

/** The header strip of the Accounts and Machines pages (planning #518, the
 *  design note's section 5): one height, 43 px, whatever controls each
 *  shows. PageFrame's strip is its controls' height with 6 px above and
 *  below and its 1 px rule; the tallest control either page shows is the
 *  Accounts page's Segmented (24 px buttons inside 2 px of padding and a 1 px
 *  border, STRIP_CONTROL_PX), so each page stands its controls in a box at
 *  least that tall (STRIP_CONTROL_HEIGHT): Machines its Refresh, Accounts
 *  its choices and Add account, even when it has no choice to show (one
 *  account, or none). The other pages PageFrame draws keep their own strip;
 *  machines-page-518.test.tsx holds the sum and both pages to it. */
export const STRIP_CONTROL_PX = 30
export const STRIP_CONTROL_HEIGHT = 'min-h-[30px]'
export const PAGE_STRIP_PX = 43
