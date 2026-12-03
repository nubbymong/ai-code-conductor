// Settings, Accounts (nubbymong/aicc_planning#499): providers and defaults.
// Every account is on the Accounts page now, one line each, with everything
// its row here used to offer; this tab opens with a line that says so and
// goes there. What stays here is what is not one account's:
//  - the Providers card (each provider on or off);
//  - which account each provider's code reviews use;
//  - when the account list is not ready, one callout that says so;
//  - archived accounts (Restore) and unfinished setups (Resume, Discard),
//    which the Accounts page's foot links to;
//  - where the claude.ai sign-in and artifacts open, one choice each for
//    every account;
//  - Resuming sessions (the page passes it in).
import React from 'react'
import type { ProviderId } from '../../../../shared/providers'
import { useProviderAccountsStore, providerView, managedListProviders, reviewerLine } from '../../../stores/providerAccountsStore'
import { DialogCallout } from '../../ui/Dialog'
import { ProvidersCard } from './ProvidersCard'
import { ManagedAccountsSection } from './ManagedAccountsSection'
import { ReviewerLineBlock, RowButton } from './accounts-ui'
import { ProviderMark } from '../../sidebar/Badges'
import { Section } from '../../SettingsPage'
import { useSettingsStore } from '../../../stores/settingsStore'
import { claudeCodeOn } from '../../../onboarding/hello-codex'
import { resolveArtifactsOpenTarget, resolveSignInOpenTarget, type ClaudeWebTarget } from '../../../lib/claude-web-targets'

/** The tab's first line. */
export const OPEN_ACCOUNTS_LINE = 'Your accounts are on the Accounts page: each one’s usage, sign-ins, name and colour, and what it is used for.'

const SELECT_CLASS = 'bg-crust/60 border border-surface0/80 rounded-lg px-3 py-2 text-sm text-text w-full focus-ring-strong focus:border-blue/50 transition-colors'

/** The first line: where the accounts are, and the way there. */
function OpenAccountsLine() {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-surface0 px-4 py-3" data-testid="settings-accounts-moved">
      <p className="flex-1 min-w-0 text-[12.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>{OPEN_ACCOUNTS_LINE}</p>
      <RowButton onClick={() => { window.dispatchEvent(new CustomEvent('app:openAccounts')) }} testId="settings-open-accounts">Open Accounts</RowButton>
    </div>
  )
}

/** Which account each provider's code reviews use (the line each provider's
 *  section here used to lead with). Nothing when no provider reviews here. */
function CodeReviewsSection({ providers }: { providers: readonly ProviderId[] }) {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const shown = providers.filter((id) => !!reviewerLine(snapshot, id) && providerView(snapshot, id)?.enabled !== false)
  if (shown.length === 0) return null
  return (
    <Section title="Code reviews" icon={<path d="M3 4h10M3 8h7M3 12h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />} testId="accounts-code-reviews">
      <div className="space-y-3">
        {shown.map((id) => (
          <div key={id} className="space-y-1">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              <ProviderMark providerId={id} size={14} />
              {providerView(snapshot, id)?.displayName ?? id}
            </div>
            <ReviewerLineBlock providerId={id} />
          </div>
        ))}
      </div>
    </Section>
  )
}

/** Where the claude.ai sign-in and the artifacts open: one choice each for
 *  every account (owner call 2026-08-26; #439). Each account's line on the
 *  Accounts page follows them. */
function ClaudeWebPlacesSection() {
  const settings = useSettingsStore((s) => s.settings)
  const signInTarget = resolveSignInOpenTarget(settings, false)
  const artifactsTarget = resolveArtifactsOpenTarget(settings)
  const save = (patch: { signInOpenTarget?: ClaudeWebTarget; artifactsOpenTarget?: ClaudeWebTarget }) => { void useSettingsStore.getState().updateSettings(patch) }
  return (
    <Section title="claude.ai sign-in and artifacts" icon={<><rect x="2" y="3" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.2" fill="none" /><path d="M2 6h12" stroke="currentColor" strokeWidth="1.2" /></>} testId="accounts-claude-web">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="web-sign-in-mode" className="text-sm text-text shrink-0">Open claude.ai sign-in in</label>
          <div className="flex-1 max-w-xs">
            <select id="web-sign-in-mode" value={signInTarget} onChange={(e) => save({ signInOpenTarget: e.target.value as ClaudeWebTarget })} className={SELECT_CLASS} data-testid="web-sign-in-mode">
              <option value="window">Sign-in window (default)</option>
              <option value="pane">Internal browser pane</option>
            </select>
          </div>
        </div>
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="artifacts-open-target" className="text-sm text-text shrink-0">Open artifacts in</label>
          <div className="flex-1 max-w-xs">
            <select id="artifacts-open-target" value={artifactsTarget} onChange={(e) => save({ artifactsOpenTarget: e.target.value as ClaudeWebTarget })} className={SELECT_CLASS} data-testid="artifacts-open-target">
              <option value="window">Separate window (default)</option>
              <option value="pane">In-app browser pane</option>
            </select>
          </div>
        </div>
      </div>
      <p className="text-[11px] mt-2 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
        For every account. The browser pane signs in, or opens the artifacts, inside a session’s own browser; with no session open, the sign-in window is used.
      </p>
    </Section>
  )
}

export function AccountsSurface({ children }: { children?: React.ReactNode }) {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const loaded = useProviderAccountsStore((s) => s.loaded)
  const ready = snapshot?.registry.mode === 'ready'
  const managed = managedListProviders(snapshot)
  // P3.4 (row 14): while Claude Code is off its accounts do not work, so the
  // callout does not say they do.
  const claudeEnabled = useSettingsStore((s) => s.settings.claudeEnabled)
  const claudeOn = claudeCodeOn({ claudeEnabled }, snapshot)
  return (
    <>
      <OpenAccountsLine />
      <ProvidersCard />
      {loaded && !ready && (
        <DialogCallout tone="warning" testId="accounts-registry-callout" role="status">
          The account list is not available right now.{claudeOn ? ' Your Claude accounts still work.' : ''}
        </DialogCallout>
      )}
      <CodeReviewsSection providers={['claude', ...managed.map((p) => p.providerId)]} />
      {managed.map((p) => <ManagedAccountsSection key={p.providerId} providerId={p.providerId} />)}
      {claudeOn && <ClaudeWebPlacesSection />}
      {children}
    </>
  )
}
