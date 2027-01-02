import { useEffect, useRef } from 'react'
import { useGitHubStore } from '../../../stores/githubStore'
import { useOnChange } from '../../../stores/paneOcclusionStore'
import { quietly } from './quietly'
import AccountsSection from './AccountsSection'
import AppWideFeatures from './AppWideFeatures'
import PermissionsSummary from './PermissionsSummary'
import PrivacySettings from './PrivacySettings'
import SyncSettings from './SyncSettings'
import { WaitColumn } from '../../ui/Waiting'
export default function GitHubConfigTab() {
  const config = useGitHubStore((s) => s.config)
  const loadConfig = useGitHubStore((s) => s.loadConfig)
  const updateConfig = useGitHubStore((s) => s.updateConfig)
  // Why the last change on this page was not saved (for one, main refuses a
  // save when github-config.json could not be read), or that the page opened
  // on a file that did not read and is showing the defaults. Every control
  // here saves through the store, so one line covers the toggles, the selects
  // and the account edits alike, and a refused change never looks like a click
  // that did nothing. A control that starts a save hands it to `quietly`: the
  // reason is on this line, so the rejection needs no second handler.
  const saveError = useGitHubStore((s) => s.saveError)
  const saveErrorRef = useRef<HTMLDivElement>(null)

  // A refusal from before this page was opened says nothing about it; one the
  // reader was reading when they left is still theirs when the page is shown.
  useOnChange(() => { useGitHubStore.setState({ saveError: null }) }, [])
  // The config is read again at every show: the page reads afresh.
  useEffect(() => { loadConfig() }, [loadConfig])

  // The page is long and the control that was refused may be far below: once
  // per refusal, not again at a show.
  useOnChange(() => {
    if (saveError) saveErrorRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [saveError])

  if (!config) {
    return <div className="p-6"><WaitColumn word="Loading GitHub config" testId="github-config-wait" /></div>
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg text-text">GitHub integration</h2>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={config.enabledByDefault}
            onChange={(e) => quietly(updateConfig({ enabledByDefault: e.target.checked }))}
          />
          <span>
            Enable GitHub
            <span className="block text-[11px] text-overlay0">
              Adds the GitHub panel to new sessions by default. The same master as the setup flow's GitHub On/Off.
            </span>
          </span>
        </label>
      </div>
      {saveError && (
        <div ref={saveErrorRef} role="alert" className="text-xs text-red">
          {saveError}
        </div>
      )}
      <AccountsSection />
      <AppWideFeatures />
      <PrivacySettings />
      <SyncSettings />
      <PermissionsSummary />
      <div className="text-xs text-overlay0 pt-4 border-t settings-divider">
        <strong>No telemetry.</strong> This feature sends no usage data to Anthropic
        or third parties. All requests go to github.com using your configured auth.
      </div>
    </div>
  )
}
