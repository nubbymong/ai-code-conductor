import { useCallback, useEffect, useRef } from 'react'
import { useSessionStore } from '../../stores/sessionStore'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import SessionGitHubConfig from '../session/SessionGitHubConfig'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, DialogButton } from '../ui/Dialog'

/**
 * "Configure GitHub for this session", opened from the GitHub group of the
 * tab header (2.1.3-beta.33, lane V3; the approved mockup v8: GitHub is a
 * group in the header, never a round button over the terminal's corner). It
 * was the floating button's dialog in GitHubPanel. It closes itself once the
 * session's integration is switched on, as it did there.
 */
export default function GitHubSetupDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const session = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId))
  const integrationEnabled = session?.githubIntegration?.enabled ?? false
  const ref = useRef<HTMLDivElement | null>(null)
  const close = useCallback(() => onClose(), [onClose])
  useFocusTrap(ref, true, close)

  useEffect(() => {
    if (integrationEnabled) onClose()
  }, [integrationEnabled, onClose])

  return (
    <DialogOverlay>
      <DialogPanel width="w-[448px]" labelledBy="gh-setup-title" panelRef={ref}>
        <DialogHeader titleId="gh-setup-title" title="Configure GitHub for this session" />
        <DialogBody>
          <SessionGitHubConfig
            sessionId={sessionId}
            cwd={session?.workingDirectory ?? ''}
            initial={session?.githubIntegration}
          />
        </DialogBody>
        <DialogFooter>
          <DialogButton variant="ghost" onClick={close} aria-label="Close GitHub configuration" testId="github-config-close">
            Close
          </DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
