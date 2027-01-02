// How a conversation's messages are drawn: Chat or Plain (LOGS40). One saved choice, read by
// the Logs page and by a tab's conversation pane, so what a reader chose in one is what the
// other draws. Chat when nothing was ever chosen.
import { useCallback } from 'react'
import { useSettingsStore } from '../stores/settingsStore'
import type { LogsView } from '../components/logs/ChatTranscriptView'

export function useLogsView(): [LogsView, (view: LogsView) => void] {
  const saved = useSettingsStore((s) => s.settings.logsView)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const choose = useCallback((view: LogsView) => { void updateSettings({ logsView: view }) }, [updateSettings])
  return [saved === 'plain' ? 'plain' : 'chat', choose]
}
