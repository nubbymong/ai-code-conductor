// The one short setup (2.1.3-beta.45): which page shows, the mark the app comes back to, and what its end does. What
// the pages need that must go on while another page shows (the assistants' installs and sign-ins) lives here.
import React, { useCallback, useEffect, useState } from 'react'
import type { ProviderId } from '../../shared/providers'
import { createAndStartConfig } from '../components/config-editor/create-config'
import { useLaunchConfig } from '../hooks/useLaunchConfig'
import { saveSwitchedOn } from '../onboarding/save-provider-choice'
import { useAccountGateStore } from '../stores/accountGateStore'
import { useAppMetaStore, type AppMeta } from '../stores/appMetaStore'
import { saveConfigNow } from '../utils/config-saver'
import { AddsPage } from './AddsPage'
import { AssistantsPage } from './AssistantsPage'
import { unansweredIds, underWayIds } from './assistant-row'
import { finishShortSetup } from './finish'
import { firstSessionConfig } from './first-session-config'
import { FirstSessionPage } from './FirstSessionPage'
import { HelpPage } from './HelpPage'
import { KeepsPage } from './KeepsPage'
import { MacPage } from './MacPage'
import { NamePage } from './NamePage'
import { pageToShow, setupPages, type SetupPageId } from './pages'
import { SessionsPage } from './SessionsPage'
import { useAssistants } from './useAssistants'

declare const __APP_VERSION__: string

/** Writes the page the setup is on, and answers whether it reached the disk. */
function saveSetupPage(page: SetupPageId, more: Partial<AppMeta> = {}): Promise<boolean> {
  const meta = { ...useAppMetaStore.getState().meta, ...more, setupPage: page }
  useAppMetaStore.getState().hydrate(meta)
  return saveConfigNow('appMeta', meta).then((ok) => ok === true)
}

export function SetupFlow({ onDone }: { onDone: () => void }) {
  const assistants = useAssistants()
  const launch = useLaunchConfig()
  const [skipped, setSkipped] = useState(() => useAppMetaStore.getState().meta.setupSkipped === true)
  const all = setupPages(window.electronPlatform)
  const pages = skipped ? all.filter((p) => p !== 'first') : all
  const [page, setPage] = useState<SetupPageId>(() => pageToShow(pages, useAppMetaStore.getState().meta.setupPage))
  const at = pages.indexOf(page)

  useEffect(() => { void saveSetupPage(page) }, [page])

  // The first session needs an assistant that is ready: with none once every look has answered (the app opened again
  // here, or a sign-in ended since), back to the page that has the words for it.
  const noneReady = page === 'first' && assistants.answered && assistants.ready.length === 0
  useEffect(() => { if (noneReady) setPage('assistants') }, [noneReady])

  const savePage = useCallback(() => saveSetupPage(page), [page])

  /** The words of the last refused save, said on the last page. */
  const [saveProblem, setSaveProblem] = useState<string>()

  /** Who is on, from what is ready now. */
  const saveWho = async () => {
    const r = await saveSwitchedOn(assistants.rows.map((x) => x.id), new Set(assistants.ready), underWayIds(assistants.rows), unansweredIds(assistants.rows))
    setSaveProblem(r.ok ? undefined : r.message)
    return r
  }

  // A refusal's words belong to the visit of the page it was made on.
  useEffect(() => { setSaveProblem(undefined) }, [page])

  // The last page offers only an assistant that is ready and on: one that became ready after page one saved who is on
  // is switched on when the page is reached.
  const readyAndOff = page === 'first' && assistants.rows.some((r) => r.view.state === 'ready' && !r.on)
  useEffect(() => { if (readyAndOff) void saveWho() }, [readyAndOff])

  const end = async () => {
    await finishShortSetup(__APP_VERSION__, unansweredIds(assistants.rows))
    onDone()
  }
  // The last press saves who is on once more, from what is ready then; a save that fails holds nothing.
  const next = () => { if (at < pages.length - 1) setPage(pages[at + 1]); else void saveWho().then(end) }
  const nav = { step: at + 1, steps: pages.length, onNext: next, onBack: at > 0 ? () => setPage(pages[at - 1]) : undefined }

  /** Past the first page without a first session; an assistant is set up later, from the app. */
  const skip = async () => {
    const r = await saveWho()
    if (!r.ok) return
    setSkipped(true)
    await saveSetupPage(all[1], { setupSkipped: true })
    setPage(all[1])
  }

  const start = async (choice: { folder: string; providerId: string }) => {
    // Before anything of the session starts: the one chosen is ready, so it is on.
    await saveWho()
    // The account the page named for this assistant is the one the session starts on.
    const accountId = assistants.rows.find((r) => r.id === choice.providerId)?.accountId
    const { profileId, ...out } = firstSessionConfig({ folder: choice.folder, providerId: choice.providerId as ProviderId, accountId })
    await createAndStartConfig(out, {
      launch: (config) => {
        if (!profileId) return launch(config)
        const sessionId = launch({ ...config, profileId })
        // The press of Start under that name was the choice: the session is not asked again.
        useAccountGateStore.getState().markPredetermined(sessionId)
        return sessionId
      },
    })
    await end()
  }

  switch (page) {
    case 'assistants': return <AssistantsPage assistants={assistants} {...nav} onSkip={() => { void skip() }} />
    case 'sessions': return <SessionsPage {...nav} />
    case 'adds': return <AddsPage assistants={assistants.rows.map((r) => ({ id: r.id, name: r.name }))} {...nav} />
    case 'yours': return <KeepsPage {...nav} savePage={savePage} />
    case 'help': return <HelpPage {...nav} />
    case 'mac': return <MacPage {...nav} savePage={savePage} />
    case 'name': return <NamePage {...nav} />
    case 'first': return (
      <FirstSessionPage
        assistants={assistants.rows.filter((r) => r.view.state === 'ready' && r.on).map((r) => ({ id: r.id, name: r.name, account: r.signedInAs ?? 'Signed in' }))}
        step={nav.step} steps={nav.steps} onBack={nav.onBack} onStart={start} problem={saveProblem} onRetry={() => { void saveWho() }}
      />
    )
  }
}
