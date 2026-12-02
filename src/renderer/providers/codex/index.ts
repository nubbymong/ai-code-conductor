// Codex renderer provider package: public entry point (WP1, design 7.1).
// Descriptor and copy only; every action is a provider-neutral request.
import type { RendererProviderDescriptor } from '../core'
import { defaultProviderActions } from '../core'

export const codexDescriptor: RendererProviderDescriptor = {
  id: 'codex',
  displayName: 'Codex CLI',
  shortName: 'Codex',
  // P4.11 (row 54): stable from the release where parity lands; the field
  // stays and the Providers card reads it (WP1.21).
  maturity: 'stable',
  accentToken: '--provider-accent-codex',
  copy: {
    enableQuestion: 'Do you use Codex?',
    enabledSubtitle: 'OpenAI’s Codex CLI side by side with Claude: same workbench, sessions and status line, with its own isolated accounts.',
    cliMissing: 'We couldn’t find the Codex CLI',
    cliMissingHint: 'Install it with the official npm package, then re-check.',
    notSignedIn: 'Not signed in yet',
    signedInHint: 'Signed in through the Codex CLI itself; the Conductor never sees your password or key.',
  },
  setupSteps: [
    { id: 'detect', kind: 'detect', title: 'Find the Codex CLI', capability: 'cli.discovery' },
    { id: 'install', kind: 'install', title: 'Install or update the CLI', capability: 'install.recipes' },
    { id: 'auth', kind: 'auth', title: 'Sign in', capability: 'auth.browser' },
    { id: 'verify', kind: 'verify', title: 'Check the connection', capability: 'auth.status' },
  ],
  authMethods: [
    { method: 'browser', label: 'Sign in with ChatGPT', capability: 'auth.browser' },
    { method: 'device', label: 'Sign in with a device code (beta)', capability: 'auth.device' },
    { method: 'apiKey', label: 'Use an OpenAI API key', capability: 'auth.apiKey' },
  ],
  // 2.1.3-beta.25 phase 2: on another machine, through the session helper
  // only, as the main package's remote launch says (helperOnly).
  remoteHelperOnly: true,
  // 2.1.3-beta.25 plan phase 4: its accounts sign in on a machine, each a
  // registry account, as main's package says (RemoteAccounts.accountOption).
  remoteAccounts: 'registry',
  // Fix round 1: its sign-in there in its own words: Codex's device sign-in,
  // no Remote Control, and its sign-ins ended at ChatGPT (main's cliName, endItThere).
  remoteSignInWords: {
    cli: 'Codex',
    signIn: 'Codex\'s own device sign-in',
    approve: 'approve its code in a browser',
    home: '~/.codex',
    endItThere: 'in your ChatGPT account settings on chatgpt.com',
  },
  actions: (ctx) => defaultProviderActions(codexDescriptor, ctx),
}
