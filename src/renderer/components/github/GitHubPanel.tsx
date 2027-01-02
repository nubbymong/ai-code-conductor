import { useEffect, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { useGitHubStore } from '../../stores/githubStore'
import { githubPanelWidth } from '../../lib/githubPanelWidth'
import { useLocalGitRead } from '../../hooks/useLocalGitRead'
import { useSessionStore } from '../../stores/sessionStore'
import { useSessionBesidesFigures } from '../../lib/sessionsOn'
import { trackUsage } from '../../stores/tipsStore'
import PanelHeader from './PanelHeader'
import SessionContextSection from './sections/SessionContextSection'
import ActivePRSection from './sections/ActivePRSection'
import CISection from './sections/CISection'
import ReviewsSection from './sections/ReviewsSection'
import IssuesSection from './sections/IssuesSection'
import LocalGitSection from './sections/LocalGitSection'
import NotReadSection from './sections/NotReadSection'
import NotificationsSection from './sections/NotificationsSection'
import RateLimitBanner from './RateLimitBanner'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../../shared/identity-colors'
import { useResolvedTheme } from '../../hooks/useThemeController'

interface Props {
  sessionId: string
  slug?: string
  branch?: string
  ahead?: number
  behind?: number
  dirty?: number
}

type SyncState = Parameters<typeof PanelHeader>[0]['syncState']

interface BodyProps {
  sessionId: string
  cwd?: string
  repoSlug?: string
  branch?: string
  ahead?: number
  behind?: number
  dirty?: number
  syncState: SyncState
  syncedAt?: number
  nextResetAt?: number
  onCollapse: () => void
}

/**
 * What the panel draws once it is connected and shown. It holds the panel's ONE read of
 * the session's local git (useLocalGitRead), which its header and its Local Git section
 * both draw from, so the read runs only while the panel is on screen and asks main at
 * one place. For a session that runs on another machine main answers notRead: the header
 * says Not read in place of the branch, and so do Session Context, Active PR, CI / Actions,
 * Reviews & Comments, Issues and Local Git, and nothing is asked again. Notifications is
 * the account's, not a session's, and is drawn as for any session.
 */
function PanelBody({
  sessionId, cwd, repoSlug, branch, ahead, behind, dirty, syncState, syncedAt, nextResetAt, onCollapse,
}: BodyProps) {
  const git = useLocalGitRead(sessionId, cwd)
  // The panel's data is kept by repository: a session that is not read would draw the sync
  // state, the pull request, the checks, the reviews and the issues that another session on
  // this computer synced for the same repository. It draws none of them.
  const shownSync: SyncState = git.notRead ? 'idle' : syncState
  const shownResetAt = git.notRead ? undefined : nextResetAt
  return (
    <>
      <PanelHeader
        branch={branch}
        notRead={git.notRead}
        ahead={ahead}
        behind={behind}
        dirty={dirty}
        syncState={shownSync}
        syncedAt={git.notRead ? undefined : syncedAt}
        nextResetAt={shownResetAt}
        onRefresh={() => void window.electronAPI.github.syncNow(sessionId)}
        onCollapse={onCollapse}
        // branch / ahead / behind / dirty still come from props; PR 3b wires
        // them to a local-git poller so the header reflects live state.
      />
      {shownSync === 'rate-limited' && shownResetAt && (
        <RateLimitBanner resetAt={shownResetAt} />
      )}
      <div className="flex-1 overflow-y-auto" aria-live="polite">
        {git.notRead ? (
          <>
            <NotReadSection sessionId={sessionId} id="sessionContext" title="Session Context" />
            <NotReadSection sessionId={sessionId} id="activePR" title="Active PR" />
            <NotReadSection sessionId={sessionId} id="ci" title="CI / Actions" />
            <NotReadSection sessionId={sessionId} id="reviews" title="Reviews & Comments" />
            <NotReadSection sessionId={sessionId} id="issues" title="Issues" />
          </>
        ) : (
          <>
            <SessionContextSection sessionId={sessionId} />
            <ActivePRSection sessionId={sessionId} slug={repoSlug} />
            <CISection sessionId={sessionId} slug={repoSlug} />
            <ReviewsSection sessionId={sessionId} slug={repoSlug} />
            <IssuesSection sessionId={sessionId} slug={repoSlug} />
          </>
        )}
        <LocalGitSection sessionId={sessionId} cwd={cwd} read={git} />
        <NotificationsSection sessionId={sessionId} />
      </div>
    </>
  )
}

export default function GitHubPanel({
  sessionId,
  slug,
  branch,
  ahead,
  behind,
  dirty,
}: Props) {
  const togglePanel = useGitHubStore((s) => s.togglePanel)
  const setPanelWidth = useGitHubStore((s) => s.setPanelWidth)
  const session = useSessionBesidesFigures((list) => list.find((x) => x.id === sessionId))
  // Derive the slug from the session's integration; `slug` prop is kept for
  // tests / future external drivers but isn't wired from App.tsx anymore.
  // Without this fall-through the panel header would be stuck at 'idle'
  // because syncStatus is keyed by slug.
  const repoSlug = slug ?? session?.githubIntegration?.repoSlug
  const sync = useGitHubStore((s) => (repoSlug ? s.syncStatus[repoSlug] : undefined))
  const theme = useResolvedTheme()
  // 0 where nothing is drawn: the integration off, the panel hidden. The rule of terminal widths reads the same (lib/githubPanelWidth.ts).
  const width = useGitHubStore((s) => githubPanelWidth(s, session))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isMac = window.electronPlatform === 'darwin'
      if (e.key === '/' && (isMac ? e.metaKey : e.ctrlKey)) {
        e.preventDefault()
        togglePanel()
        trackUsage('github.panel-toggled')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePanel])

  // Store the active drag's teardown so we can detach listeners even when
  // the panel unmounts (or the user toggles visibility via Ctrl+/) mid-drag,
  // instead of relying solely on pointerup.
  const dragCleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    return () => dragCleanupRef.current?.()
  }, [])

  const startResize = (e: ReactPointerEvent) => {
    dragCleanupRef.current?.()
    const startX = e.clientX
    const startW = width
    const onMove = (ev: PointerEvent) => {
      // Panel lives on the right; resize handle is on its left edge, so
      // dragging left (negative dx) widens the panel. Clamp 280..520.
      const newW = Math.max(280, Math.min(520, startW - (ev.clientX - startX)))
      setPanelWidth(sessionId, newW)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      dragCleanupRef.current = null
    }
    const onUp = () => cleanup()
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    dragCleanupRef.current = cleanup
  }

  // 2.1.3-beta.33 (lane V3; the Fable review of beta.32, finding 24, and the
  // approved mockup v8): the panel has no floating button over the
  // terminal's corner any more. The tab header's GitHub group shows and
  // hides it (and opens Configure for a session that is not connected:
  // github/GitHubSetupDialog.tsx); Ctrl+/ still toggles it, above. Until the
  // session is connected, or while it is hidden, there is nothing to draw.
  if (width === 0) return null

  // Drive the per-session accent through a CSS variable so descendant
  // sections can opt in (chevrons, focus rings) without prop-drilling.
  // Same color the active tab underline + SessionHeader top border use,
  // so the eye traces a single continuous identity for the active session.
  // Resolve the session identity through the curated, theme-aware palette --
  // NOT the raw `session.color` (which rendered as a glaring neon rail and
  // ignored the active theme). The left accent rail is muted so it reads as a
  // subtle identity cue, consistent with the session cards, not a hard line.
  const sessionAccent = session
    ? resolveIdentityColor(session.identityColorKey ?? bucketLegacyColorToKey(session.color ?? ''), theme)
    : 'var(--text-muted)'
  return (
    <aside
      className="gh-panel-in border-l flex flex-col relative"
      style={{
        background: 'var(--surface-raised)',
        borderColor: 'var(--border-subtle)',
        boxShadow: `var(--shadow-raised), var(--highlight-inset), inset 2px 0 0 color-mix(in srgb, ${sessionAccent} 45%, transparent)`,
        width,
        minWidth: 280,
        '--session-color': sessionAccent,
      } as React.CSSProperties}
      aria-label="GitHub panel"
      data-testid="github-panel"
    >
      <div
        onPointerDown={startResize}
        className="absolute left-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-surface1"
        aria-hidden="true"
      />
      <PanelBody
        sessionId={sessionId}
        cwd={session?.workingDirectory}
        repoSlug={repoSlug}
        branch={branch}
        ahead={ahead}
        behind={behind}
        dirty={dirty}
        syncState={sync?.state ?? 'idle'}
        syncedAt={sync?.at}
        nextResetAt={sync?.nextResetAt}
        onCollapse={() => {
          togglePanel()
          trackUsage('github.panel-toggled')
        }}
      />
    </aside>
  )
}
