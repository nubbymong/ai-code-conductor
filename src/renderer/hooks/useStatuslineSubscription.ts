import { useEffect } from 'react'
import { useSessionStore, type Session, type SessionModeControl } from '../stores/sessionStore'
import { tryGetRendererProvider } from '../providers/core'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers'
import { statuslineRouter } from '../lib/sessionBroadcastRouter'
import { statusContextReading } from '../components/terminal/contextPercent'
import { autoCompactLevel, nextAutoCompactBounds } from '../components/terminal/autoCompactLevel'
import { forgetSessionNamePickup, sessionNamePickup } from '../lib/sessionNamePickup'
import { currentSpawnToken } from '../ptyTracker'
import { allowanceCreditsOf } from '../components/accounts/usage-parts'
import { withWindowTime } from '../../shared/usage-labels'
import type { UsageBucket } from '../../shared/usage-types'

/**
 * Subscribe to statusline API updates for a session.
 * Updates session store with context, cost, model, rate limit, etc.
 * One listener serves every session: the router hands
 * this handler only its own session's ticks.
 */
export function useStatuslineSubscription(sessionId: string) {
  const updateSession = useSessionStore((s) => s.updateSession)

  useEffect(() => {
    const unsub = statuslineRouter.subscribe(sessionId, (data) => {
      const updates: Record<string, unknown> = {}
      // The share used, the tokens, the window and the
      // auto-compact level are one reading, set together or not at all
      // (statusContextReading): the strip's figure, its bar and the card never
      // mix two, and a share with no window keeps the last good reading.
      // The level is worked out from this update and the
      // session's earlier ones (their overlap, autoCompactBounds, kept on the
      // record and cleared by a Restart), and set with the reading it was
      // measured for.
      const prior = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
      const bounds = nextAutoCompactBounds(prior?.autoCompactBounds, data)
      const context = statusContextReading(data, autoCompactLevel(bounds))
      if (context) Object.assign(updates, context, { autoCompactBounds: bounds })
      if (data.costUsd != null) updates.costUsd = data.costUsd
      // #852: the resume list's word that the conversation picked may have had full access. Taken only as true, and kept.
      if (data.fullAccessGiven === true) updates.fullAccessGiven = true
      // 2.1.3-beta.42 (#847): the version of the CLI a run on another machine was started with, main's own; null clears it.
      if (data.cliVersion !== undefined) updates.launchedCliVersion = data.cliVersion ?? undefined
      // And what the session's record says it may do, main's own too (the sanitiser drops an object a payload names). One
      // that says nothing ({}) clears the last.
      if (data.rights !== undefined) updates.rights = data.rights.turn || data.rights.conv || data.rights.unknown ? data.rights : undefined
      if (data.model) updates.modelName = data.model
      if (data.reasoningEffort) updates.reasoningEffort = data.reasoningEffort
      // #881: the level Persistent goes back to is one conversation's. On another (/resume), what the last one held goes,
      // and a level of the conversation's own takes the place of the footer's, whichever report brings it.
      if (data.conversationId) {
        updates.levelConversation = data.conversationId
        const other = !!prior?.levelConversation && prior.levelConversation !== data.conversationId
        if (other) updates.reasoningEffortBefore = undefined
        const own = !!data.reasoningEffortBefore && data.reasoningEffortBefore !== prior?.codexFooter?.before
        if (prior?.codexFooter && (other || own)) updates.codexFooter = { ...prior.codexFooter, before: undefined }
      }
      if (data.reasoningEffortBefore) updates.reasoningEffortBefore = data.reasoningEffortBefore
      // Claude live effort (statusline effort.level) -- updates on mid-session /effort.
      // Mark effortLive so the sidebar card can show the pill ONLY now that a real
      // statusline tick has confirmed the level (no spawn/persisted guess shown first).
      if (data.effortLevel) {
        updates.effortLevel = data.effortLevel
        updates.effortLive = true
      }
      // Claude live Fast Mode (statusline fast_mode) -- per-session, flips on
      // /fast. Copy both true and false so the card's bolt clears when toggled off.
      if (data.fastMode != null) updates.fastMode = data.fastMode
      if (data.linesAdded != null) updates.linesAdded = data.linesAdded
      if (data.linesRemoved != null) updates.linesRemoved = data.linesRemoved
      if (data.totalDurationMs != null) updates.totalDurationMs = data.totalDurationMs
      if (data.rateLimitCurrent != null) updates.rateLimitCurrent = data.rateLimitCurrent
      if (data.rateLimitCurrentResets) updates.rateLimitCurrentResets = data.rateLimitCurrentResets
      if (data.rateLimitWeekly != null) updates.rateLimitWeekly = data.rateLimitWeekly
      if (data.rateLimitWeeklyResets) updates.rateLimitWeeklyResets = data.rateLimitWeeklyResets
      // Its time too (PARI42 PR 2): the time main says it was read, else the time this status came.
      if (data.rateLimitExtra) {
        updates.rateLimitExtra = data.rateLimitExtra
        updates.rateLimitExtraAt = typeof data.rateLimitExtraAt === 'number' && Number.isFinite(data.rateLimitExtraAt) ? data.rateLimitExtraAt : Date.now()
      }
      // The time of each window on screen (PARI42 PR 2), by the one rule of
      // usage-labels.ts withWindowTime: a window keeps the time of its own (a
      // limit's report, a frame's arrival, a kept read's), the mark of a time
      // not known included; the time of the status as a whole (rateLimitsAt: a
      // resumed conversation's last reading can be a day old; else the time it
      // came) goes only to a window that has none of its own, and a status
      // main marks as of a time not known (windowsTimeUnknown) gives such a
      // window the mark. It is put on the buckets HERE, as they are stored,
      // and not read later from the session: a later status's time is never
      // laid over the windows of an earlier one. By the field and not by the
      // provider.
      const statusAt = data.windowsTimeUnknown === true ? undefined : typeof data.rateLimitsAt === 'number' && Number.isFinite(data.rateLimitsAt) ? data.rateLimitsAt : Date.now()
      // Dynamic usage buckets (limits[] discovery). Copy even when empty so a
      // bucket that disappeared upstream clears from the strip.
      if (data.usageBuckets) updates.usageBuckets = data.usageBuckets.map((b: UsageBucket) => (b && typeof b === 'object' ? withWindowTime(b, statusAt) : b))
      // The session's own 5-hour and weekly figures take the same time: the
      // status's. Only a status that carries them is a reading of them (an
      // account's fields alone are not).
      if (data.rateLimitCurrent != null || data.rateLimitWeekly != null) {
        if (statusAt === undefined) { updates.usageReadAt = undefined; updates.usageTimeUnknown = true }
        else { updates.usageReadAt = statusAt; updates.usageTimeUnknown = undefined }
      }
      // Usage track MP5: that nothing will report the allowance (D3), for the
      // multi-account footer and the strip. The mark is sent once, and a
      // reading can still arrive after it (the CLI's own
      // session hook can name the session's rollout after the 30 s deadline),
      // so an update that carries a reading clears it. A reading is what the strip's placeholder rule reads: a
      // non-empty bucket list, a 5-hour figure or a weekly figure (2.1.3-beta.19
      // fix round 5: Claude Code can report the weekly window alone).
      const hasReading = (data.usageBuckets != null && data.usageBuckets.length > 0) || data.rateLimitCurrent != null || data.rateLimitWeekly != null
      if (hasReading) updates.usageUnavailable = undefined
      else if (data.usageUnavailable) updates.usageUnavailable = data.usageUnavailable
      // CXF38 part 2 (2.1.3-beta.38): the account's report arrived, so a
      // window it left out is not coming (the strip stops waiting). Taken
      // only as true, and kept for the run (a Restart clears it).
      if (data.allowanceReported === true) updates.allowanceReported = true
      // Its credits count (ADR-023), main's own: kept only as the three
      // fields its validator returns; null (the report gives none) clears a
      // figure; anything else is ignored, so the last good one stays.
      if ('allowanceCredits' in data) {
        const credits = allowanceCreditsOf(data.allowanceCredits)
        if (credits) updates.allowanceCredits = credits
        else if (data.allowanceCredits === null) updates.allowanceCredits = undefined
      }
      // 2.1.3-beta.19 section 3: a tab through the session
      // helper. Main sets why its per-model bars and extra usage are not shown
      // (only main: the sanitiser drops it from every payload); bars that do
      // arrive clear it, as a reading clears usageUnavailable.
      if (data.usageBuckets != null && data.usageBuckets.length > 0) updates.remoteUsageNotShown = undefined
      else if (data.remoteUsageNotShown) updates.remoteUsageNotShown = data.remoteUsageNotShown
      // 2.1.3-beta.42 (PARI42 PR 8): such a tab's binding (main's own), for the header's sign-in state.
      if (data.remoteAccountBinding) updates.accountBinding = data.remoteAccountBinding
      if (data.remoteTokenSignIn !== undefined) updates.tokenSignIn = data.remoteTokenSignIn === true
      if (data.remoteSignInMethod) updates.signInMethod = data.remoteSignInMethod
      // 2.1.3-beta.35 (CXSB): the sandbox screen main read on the run, or
      // none any more (null). Main's own: only its sends carry the object.
      if ('sandboxState' in data) updates.sandboxState = data.sandboxState ?? undefined
      // v1.5.9: do NOT copy accountEmail / accountColour into the session
      // store FOR LOCAL SESSIONS. The local bridge reads
      // ~/.claude.json:oauthAccount which is a GLOBAL field -- every
      // per-session tick was clobbering the chip with whichever account was
      // logged in last; the spawn-time capture (useAccountIdentitySubscription)
      // is the drift-immune local source.
      //
      // Phase 3 (harmonise-remote): SSH sessions are the exception -- their
      // ticks arrive over the session's own tunnel from the REMOTE's
      // ~/.claude.json, which is exactly that session's signed-in account
      // (a remote /login shows up on the next tick; two sessions to the same
      // host+user genuinely share the account). The spawn-time capture never
      // covers remotes, so the tick is the live source here, superseding the
      // setup-sentinel snapshot (sshRemoteAccount) the render sites fall
      // back to.
      if (data.accountEmail) {
        const sess = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
        if (sess?.sessionType === 'ssh') {
          updates.accountEmail = data.accountEmail
          if (data.accountColour) updates.accountColour = data.accountColour
          // A helper tab's start named its account: any earlier "not named" goes.
          updates.remoteAccountNotShown = undefined
        }
      } else if (data.remoteAccountNotShown) {
        // 2.1.3-beta.19 section 3: a helper tab's start (launch or attach)
        // named no account: an earlier start's label goes with it, so the
        // header never names an account its machine no longer reports.
        const sess = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
        if (sess?.sessionType === 'ssh') {
          updates.remoteAccountNotShown = data.remoteAccountNotShown
          updates.accountEmail = undefined
        }
      }
      // #847: a mode the record now says may be one the tab keeps for its next start (the harness's mode control).
      if (data.rights !== undefined && prior) {
        const mode = tryGetRendererProvider(prior.provider ?? DEFAULT_PROVIDER_ID)?.modeControl as SessionModeControl | undefined
        Object.assign(updates, mode?.observed?.({ ...prior, ...(updates as Partial<Session>) }, prior) ?? {})
      }
      if (Object.keys(updates).length > 0) {
        updateSession(sessionId, updates)
      }
      // 2.1.3-beta.34 (lane NS): a /rename in Claude Code renames the tab,
      // through the store's one rename path (lib/sessionNamePickup.ts).
      if (data.sessionName && prior) {
        const taken = sessionNamePickup(prior, data, currentSpawnToken(sessionId))
        if (taken !== null) useSessionStore.getState().nameSession(sessionId, taken)
      }
    })
    return () => {
      unsub()
      forgetSessionNamePickup(sessionId)
    }
  }, [sessionId])
}
