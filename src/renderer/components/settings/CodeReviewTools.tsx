// The rule for a review switch: one switch per direction, Codex reviewing for
// Claude sessions, Claude reviewing for Codex sessions. A switch is live only
// while that review could actually run (the main process offers the tool on
// exactly that answer, `providers[].review.ready`), and says why otherwise:
// the full reason (a hover title, a screen reader's description) and one short
// state word from a closed list (REVIEW_REASONS). A disabled switch never
// rewrites the stored choice.
//
// Since 2.1.3-beta.39 the one screen that draws it is a row of the Agent tools
// page (AgentToolsPage.tsx); Settings, General no longer has a Code review
// group. The account reviews use and the cleared-reviewer notice are Settings,
// Accounts, Code reviews'.
import type { AccountsSnapshot, ProviderId, ReviewReadinessView } from '../../../shared/providers'
import { providerOffMessage, providerNotSetUpMessage } from '../../../shared/providers'
import { providerView, reviewerLine, reviewerNotice, accountDisplayName, savedOff, providerUnanswered, providerNotSetUp, externalHomeFolder, externalHomeWhere, reviewerBlockKind } from '../../stores/providerAccountsStore'

export type ReviewToolKey = 'codexReview' | 'claudeReview'

/** The short state a blocked review switch draws beside itself on the Agent
 *  tools page: a closed list, chosen by the cause (reviewToolView sets it
 *  where it knows the cause), never by reading the message. */
export const REVIEW_REASONS = ['Checking', 'Codex off', 'Claude off', 'Not set up', 'No account', 'Unavailable'] as const
export type ReviewReason = (typeof REVIEW_REASONS)[number]

/** The two review tools, in the order the Agent tools page draws them: each
 *  its saved switch's key, its name and the harness that does the reviewing
 *  (whose mark leads its row). */
export const REVIEW_TOOL_ROWS: readonly { key: ReviewToolKey; title: string; harness: ProviderId }[] = [
  { key: 'codexReview', title: 'Codex review', harness: 'codex' },
  { key: 'claudeReview', title: 'Claude review', harness: 'claude' },
]

export interface ReviewToolView {
  /** The switch cannot be used now. */
  disabled: boolean
  /** Why it is disabled, when a provider or account state is the reason. */
  message: string | null
  /** The same cause as one short word (REVIEW_REASONS); null with no cause
   *  (live, or only the tools master off, which has its own switch). */
  reason: ReviewReason | null
  /** A warning (no account can run it) rather than a plain state (off). */
  warn?: boolean
  /** The message has the word "Accounts" in it as a link to the Accounts
   *  page: the text before it and after it. `message` is always the whole
   *  line (before + "Accounts" + after), for a surface with no link to draw
   *  (the Agent tools page's hover title) and for a screen reader. Absent when the
   *  message has no link. */
  messageLink?: { before: string; after: string }
  /** "Reviews use: <text> (<suffix>)". Absent when nothing is known yet,
   *  or when the switch is disabled. */
  reviewer: { text: string; suffix: string | null; changeable: boolean } | null
  /** A reviewer choice the app cleared. */
  notice: string | null
  /** A muted fact beside a usable switch (Claude review while Codex is off). */
  note?: string | null
}

const REVIEWER_OF = Object.fromEntries(REVIEW_TOOL_ROWS.map((r) => [r.key, r.harness])) as Record<ReviewToolKey, ProviderId>

export interface ReviewToolContext {
  platform: string
  /** The first snapshot request has answered (a null answer included). */
  loaded?: boolean
  /** The saved on/off: a provider is off when the saved setting OR the
   *  main process says so (main needs both to offer it). */
  settings: { claudeEnabled?: boolean; codexEnabled?: boolean }
}

/** A message whose word "Accounts" is the link: `message` is the whole line. */
function accountsLinked(before: string, after: string): Pick<ReviewToolView, 'message' | 'messageLink'> {
  return { message: `${before}Accounts${after}`, messageLink: { before, after } }
}

/** Why no review can run on this provider now, from which account the
 *  review would use and that account's own state. */
function noReviewMessage(snapshot: AccountsSnapshot, id: ProviderId, review: ReviewReadinessView): Pick<ReviewToolView, 'message' | 'messageLink' | 'reason'> {
  const isCodex = id === 'codex'
  // This computer's own sign-in, by the folder main names (~/.codex, or the
  // folder CODEX_HOME named), else by no folder.
  const home = externalHomeWhere(snapshot, { providerId: 'codex', displayName: 'Codex' })
  if (snapshot.registry.mode !== 'ready') return { message: 'The account list is not available right now.', reason: 'Unavailable' }
  const account = review.accountId ? snapshot.accounts.find((a) => a.id === review.accountId) : undefined
  if (!account) {
    // No account at all: add one. Since O5 the sign-in already on this
    // computer is never taken in as an account, so a user signed in to Codex
    // outside the app always lands here, and a bare "no account" reads as a
    // bug. When main names that sign-in's folder AND the app lists no Codex
    // account that is not archived, say it cannot review. Main also sends no
    // account id when the app holds an account that is only inactive (never
    // made the reviewer): the cause is then that account, so the computer's
    // own sign-in is not blamed. With no folder named, keep the short line.
    // Either way "Accounts" is the link that opens the Accounts page, as the
    // Claude row's link does.
    if (!isCodex) return { message: 'No Claude account can run reviews right now.', reason: 'No account' }
    const folder = externalHomeFolder(snapshot, 'codex')
    const hasCodexAccount = snapshot.accounts.some((a) => a.providerId === 'codex' && a.lifecycle !== 'archived')
    return folder && !hasCodexAccount
      ? { ...accountsLinked(`Codex's own sign-in on this computer (${folder}) cannot run reviews. Add a Codex account in `, '.'), reason: 'No account' }
      : { ...accountsLinked('No Codex account can run reviews. Add a Codex account in ', '.'), reason: 'No account' }
  }
  // Why, as the Accounts card also tells it (reviewerBlockKind). Only point at
  // making another account the reviewer when a row offers Make reviewer;
  // with none, the way forward is adding one.
  switch (reviewerBlockKind(snapshot, account)) {
    case 'external-only':
    case 'unverified-only':
      return {
        message: isCodex
          ? `No Codex account can run reviews. Add a Codex account (a sign-in from ${home} cannot review).`
          : 'No Claude account can run reviews. Add a Claude account (an unverified sign-in cannot review).',
        reason: 'No account',
      }
    case 'external-another':
    case 'unverified-another':
      return {
        message: isCodex
          ? `Make a Codex account the reviewer in Accounts (a sign-in from ${home} cannot review).`
          : 'Make another Claude account the reviewer in Accounts (an unverified sign-in cannot review).',
        reason: 'No account',
      }
    default: {
      // Inactive, archived, blocked, signed out, signing in, or refused here.
      const name = !isCodex && account.providerLabel ? account.providerLabel : accountDisplayName(snapshot, account)
      return { message: `Reviews can't run on ${name} right now. Check it in Accounts.`, reason: 'Unavailable' }
    }
  }
}

/**
 * What a review switch shows. The tools master is not asked: it is the Agent
 * tools page's own (it dims and makes inert every row and moves no switch), so
 * a review that cannot run says so whatever the master is. In order: the
 * reviewing provider off (saved or live); the account snapshot not here yet; the
 * reviewing provider not set up (never answered); whether a
 * review could run on the reviewer account now, and why not. A refused
 * account is never named as the reviewer.
 */
export function reviewToolView(snapshot: AccountsSnapshot | null, tool: ReviewToolKey, ctx: ReviewToolContext): ReviewToolView {
  const id = REVIEWER_OF[tool]
  const isCodex = id === 'codex'
  const p = providerView(snapshot, id)
  if (savedOff(ctx.settings, id) || (p !== undefined && !p.enabled)) {
    return { disabled: true, message: providerOffMessage(isCodex ? 'Codex' : 'Claude Code'), reason: isCodex ? 'Codex off' : 'Claude off', reviewer: null, notice: null }
  }
  // No snapshot: still waiting for the first answer, or the main process
  // has no account service to give one.
  if (!snapshot) return { disabled: true, message: ctx.loaded ? 'The account list is not available right now.' : 'Checking accounts...', reason: ctx.loaded ? 'Unavailable' : 'Checking', reviewer: null, notice: null }
  // The user has not said they use the reviewing provider: it is not set up,
  // and main offers no review on it (not "no account can review").
  if (providerNotSetUp(p)) {
    return { disabled: true, message: providerNotSetUpMessage(isCodex ? 'Codex' : 'Claude Code'), reason: 'Not set up', reviewer: null, notice: null }
  }
  // Claude review answers Codex sessions: while Codex is off (or not set up)
  // nothing asks, but the switch keeps its meaning for when it is back on.
  // Codex review answers Claude sessions: the same while Claude Code is off
  // (P3.4, row 14).
  const codexOff = savedOff(ctx.settings, 'codex') || providerView(snapshot, 'codex')?.enabled === false
  const codexNotSetUp = providerUnanswered(snapshot, 'codex')
  const claudeOff = savedOff(ctx.settings, 'claude') || providerView(snapshot, 'claude')?.enabled === false
  const note = isCodex
    ? claudeOff ? 'Only Claude sessions use it; Claude Code is off.' : null
    : codexOff ? 'Only Codex sessions use it; Codex is off.' : codexNotSetUp ? 'Only Codex sessions use it; Codex is not set up.' : null
  const notice = reviewerNotice(snapshot, id, ctx.platform)
  const review = p?.review
  if (!review) return { disabled: false, message: null, reason: null, reviewer: null, notice, note }
  if (!review.ready) return { disabled: true, ...noReviewMessage(snapshot, id, review), warn: true, reviewer: null, notice, note }
  // On macOS, once a Claude reviewer was cleared, reviews use the normal
  // Claude sign-in: say so rather than naming a profile.
  if (!isCodex && ctx.platform === 'darwin' && snapshot.reviewerNotices.some((n) => n.providerId === 'claude')) {
    return { disabled: false, message: null, reason: null, reviewer: { text: 'your normal Claude sign-in', suffix: null, changeable: false }, notice, note }
  }
  const line = reviewerLine(snapshot, id)
  if (!line || line.kind !== 'account' || line.label === null) return { disabled: false, message: null, reason: null, reviewer: null, notice, note }
  const account = snapshot.accounts.find((a) => a.id === line.accountId)
  // Claude accounts are known by their email; Codex ones by their name.
  const text = !isCodex && account?.providerLabel ? account.providerLabel : line.name
  const suffix = line.label === 'reviewer' ? (isCodex ? 'Codex reviewer' : 'Claude reviewer') : 'default'
  return { disabled: false, message: null, reason: null, reviewer: { text, suffix, changeable: true }, notice, note }
}
