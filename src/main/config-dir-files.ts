/**
 * The files the app keeps in CONFIG beside config-manager's own (CONFIG_FILES) that the daily copy takes: what a person chose, and what decides
 * which account a session runs on or is counted under. Each owner takes its name from here, and config-manager copies them (snapshotConfig).
 * Every file the app writes in CONFIG has its answer, copied or left out, in tests/unit/main/config-daily-copy.test.ts. Imports nothing.
 */

/** The GitHub accounts and each repository's settings (github/github-config-store.ts). It holds the accounts' encrypted tokens. */
export const GITHUB_CONFIG_FILE = 'github-config.json'
/** What the user marked on an account (provider-accounts.ts). */
export const ACCOUNT_DASHBOARD_FILE = 'account-dashboard.json'
/** The sessions the app started and the account each runs on (session-accounts.ts). */
export const SESSION_ACCOUNTS_FILE = 'session-accounts.json'
/** The account each saved config last ran on (config-accounts.ts). */
export const CONFIG_ACCOUNTS_FILE = 'config-accounts.json'
/** The account each tab through the session helper was launched on (remote-helper/tab-launch-account.ts). */
export const TAB_LAUNCH_ACCOUNTS_FILE = 'tab-launch-accounts.json'

/** The setup tokens' dates and ticked machines, never a token (setup-token.ts). */
export const SETUP_TOKENS_FILE = 'setup-tokens.json'

/** Those of them that hold secrets: a copy is made owner-only, as the two secret config keys' files are. */
export const SECRET_CONFIG_DIR_FILES: readonly string[] = [GITHUB_CONFIG_FILE]
