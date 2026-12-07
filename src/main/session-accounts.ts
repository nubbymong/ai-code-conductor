/**
 * The app's own record of the sessions it started and the account each runs
 * on (nubbymong/aicc_planning#534; plan section 3.1 and D3), kept in
 * session-accounts.json after a tab closes, so the Accounts page can count a
 * session that has no tab in this window. Ids and titles only: no credential.
 *
 * 2.1.3-beta.31, the beta's contract (lane L0): nothing yet. Lane L1 builds
 * the record, feeds it from the app's own save of its tabs (the call that
 * feeds noteSavedTabs, session-helper/app-wiring.ts) and answers
 * ACCOUNTS_SESSIONS (shared/ipc-channels.ts) with it.
 */
export type { SessionAccountEntry } from '../shared/account-types'
