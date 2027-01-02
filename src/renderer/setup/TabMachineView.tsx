// The pane of a tab whose machine is not set up (2.1.3-beta.45, the approved drawing): what is missing, the field ssh
// or the set-up asks for, and the button that goes on. It is there once the tab's start came to nothing, and only while
// the tab is in front, so it takes no key and answers no question from behind another pane. The set-up is the store's:
// this pane, page 2 and the window show the same one.
import React, { useEffect, useRef } from 'react'
import { useConfigStore, type TerminalConfig } from '../stores/configStore'
import { useSessionStore } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { useMachineSetupStore } from '../stores/machineSetupStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { typingElsewhere } from '../lib/typing-elsewhere'
import { useNotSetUpRule } from '../components/sidebar/useMachineNotSetUp'
import { appRouteActionDeps, routeNoteOrigin } from '../lib/routeStateToast'
import { persistsThere, targetOf } from './finish-rows'
import { useMachineLooks } from './machine-look'
import { NotSetUpLook } from './look/NotSetUpLook'
import type { MachineCalls } from './look/types'

export function TabMachineView({ sessionId }: { sessionId: string }) {
  const session = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId))
  const config = useConfigStore((s) => s.configs.find((c) => c.id === session?.configId))
  const cameToNothing = useTabLinkStore((s) => s.nothing[sessionId] !== undefined)
  const notSetUp = useNotSetUpRule()
  const target = targetOf(config)
  if (!session || !config || !target || !cameToNothing || !notSetUp(session)) return null
  return <Missing sessionId={sessionId} config={config} target={target.target} />
}

function Missing({ sessionId, config, target }: { sessionId: string; config: TerminalConfig; target: string }) {
  const { looks, calls } = useMachineLooks([target])
  const inWindow = useMachineSetupStore((s) => s.windows.includes(target))
  const pane = useRef<HTMLDivElement>(null)
  const look = looks[0]
  const asks = look ? `${look.state.kind}:${look.question?.kind ?? ''}` : ''

  // The set-up knows this tab waits: it starts again once the machine is set up. The pane says it, so no notice does.
  useEffect(() => {
    useMachineSetupStore.getState().ask(config, () => { appRouteActionDeps().restart(sessionId) }, sessionId, { window: false })
    usePasteHintStore.getState().resolve(sessionId, routeNoteOrigin(sessionId))
  }, [config, sessionId])

  // A field that is asked for takes the keyboard, after the terminal of a tab just brought to the front has taken it.
  useEffect(() => {
    let second = 0
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
      const field = pane.current?.querySelector('input')
      if (field && !typingElsewhere(field)) field.focus()
    }) })
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second) }
  }, [asks])

  if (!look) return null
  // Nothing done yet: the small window holds the name and says what is added, and starts the set-up.
  const go: MachineCalls['onGo'] = (id) => {
    if (useMachineSetupStore.getState().records[id]?.state.kind === 'ready') appRouteActionDeps().setUp(config.id, sessionId)
    else calls.onGo(id)
  }
  return (
    <div ref={pane} className="absolute inset-0 z-20" style={{ background: 'var(--surface-stage)' }} inert={inWindow}>
      <NotSetUpLook m={look} calls={{ ...calls, onGo: go }} kept={persistsThere(config)} />
    </div>
  )
}
