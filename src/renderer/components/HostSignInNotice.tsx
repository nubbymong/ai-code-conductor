// src/renderer/components/HostSignInNotice.tsx
//
// 2.1.3-beta.20 section 5, frame 2 of the approved mockup ("Before a session
// starts on a machine without that sign-in"), beside AccountLaunchGate: a
// helper tab whose account is not signed in on its machine starts nothing
// there (main's launch-refused notice, phase 3), and a Switch Account to such
// an account switches nothing (utils/helperSwitch); either way the app asks
// how the tab goes on there. 2.1.3-beta.44: that question is the one
// Switch account list (switch-account/SwitchMenu.tsx), the list every door
// opens. It keeps the notice's answers (a Sign in there, after which the tab
// starts or switches on that account; another account signed in there;
// closing it, the notice's Cancel), in the tab's own provider's accounts (a
// Codex session's are Codex's).
// Every machine signs in on itself (Q7): Lend from this computer is not built
// yet, so it is not offered here, not even greyed.
//
// Mounted once at the app root: it also listens for each machine's reads and
// account notices (stores/hostAccountsStore), runs the tabs whose wait for a
// sign-in is over, and asks the Adopt question and shows its answer.
import React, { useEffect, useRef, useState } from 'react'
import { useHostAccountsStore, listenHostAccounts, type HostAdoptAsk, type HostRun } from '../stores/hostAccountsStore'
import { adoptConfirmText, adoptNextText, adoptResultText, hostAccountNamer } from '../utils/hostAccounts'
import { useSessionStore } from '../stores/sessionStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useRestartSession } from '../hooks/useRestartSession'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { registryHostAccounts, registryHostNamer, sessionHostAccountId, signsInByRegistry } from '../utils/hostProviderAccounts'
import { NOT_HELD_ACCOUNT } from '../../shared/host-accounts'
import type { ProviderId } from '../../shared/types'
import { switchHelperTabAfterWork, useSwitchAccount } from '../hooks/useSwitchAccount'
import {
  DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, DialogButton, useDialogEscape,
} from './ui/Dialog'
import { SwitchMenuHost } from './switch-account/SwitchMenu'
import { WaitEdge } from './ui/Waiting'
import { useSwitchMenuStore } from './switch-account/switchMenuStore'
import { goToSession } from '../lib/goToSession'

/** Round 4 (R4-5): the one naming the cards' Adopt hover text uses too.
 *  Final review round 3 (F3-1): as a sentence names it mid-way
 *  (NAMELESS_ACCOUNT, NOT_HELD_ACCOUNT); sentenceStart where it starts one. */
function useAccountName(provider?: ProviderId): (profileId: string) => string {
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const aliases = useSettingsStore((s) => s.settings.accountAliases)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  // 2.1.3-beta.25 plan phase 4: a registry account (Codex) by the registry's name for it.
  if (provider && signsInByRegistry(provider)) return registryHostNamer(registryHostAccounts(snapshot, provider), NOT_HELD_ACCOUNT)
  return hostAccountNamer(profiles, aliases)
}

/** Round 1 (MINOR-4): a dialog gives the keyboard focus back to where it
 *  was when it opened (read before its own autoFocus moves it). */
function useReturnFocus(): void {
  const before = useRef<Element | null>(typeof document === 'undefined' ? null : document.activeElement)
  useEffect(() => () => {
    const el = before.current as HTMLElement | null
    if (el && el.isConnected && typeof el.focus === 'function') el.focus()
  }, [])
}

/** A tab whose wait for a sign-in is over: it starts again, or switches, on
 *  that account, once, and only while it is still the run that waited (and,
 *  to start again, still on that account). */
function HostRunner({ run }: { run: HostRun }) {
  const session = useSessionStore((s) => s.sessions.find((x) => x.id === run.sessionId) ?? null)
  const { restart } = useRestartSession(session, false)
  const switchAccount = useSwitchAccount(session)
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    useHostAccountsStore.getState().takeRun(run.id)
    if (!session || session.createdAt !== run.createdAt) return
    if (run.mode === 'pick') {
      // 2.1.3-beta.44: a sign-in the list started ended signed in. The tab goes
      // on to that account as a pick of it would, unless a newer choice stands.
      useSwitchMenuStore.getState().forgetSignIn(session.id)
      if (run.back) goToSession(session.id)
      switchAccount(session.id, run.profileId)
    } else if (run.mode === 'restart') {
      // 2.1.3-beta.25 phase 4: the account as the tab's kind names it (a Codex session's providerAccountId).
      if (sessionHostAccountId(session) !== run.profileId) return
      const pin = signsInByRegistry(session.provider) ? { providerAccountId: run.profileId } : { profileId: run.profileId }
      // A start that asked for a new conversation and was refused asks for it again.
      if (run.newConversation === true) restart({ ...pin, sshReachedClaudeRunning: false }, { freshConversation: true })
      else restart(run.carry ? { ...pin, carryConversation: true } : pin)
    } else {
      // A switch answered "Start a new conversation" starts a new
      // one; one that carries it notes where the tab came from (L5.4, Switch back).
      switchHelperTabAfterWork(session, run.profileId, restart, run.newConversation === true ? { carry: false, newConversation: true } : { carry: run.carry })
    }
  })
  return null
}

/**
 * Round 2 (R2-1): Adopt, asked first (from a machine's card, an account's
 * card or the notice): it names the accounts and what Adopt does and does
 * not do. Adopt runs phase 3's MACHINES_REMOTE_ACCOUNTS_ADOPT, says what it
 * did, and reads the machines' accounts again (main read the machine after it).
 */
function AdoptDialog({ ask }: { ask: HostAdoptAsk }) {
  useReturnFocus()
  const nameOf = useAccountName()
  const [busy, setBusy] = useState(false)
  const store = () => useHostAccountsStore.getState()
  const cancel = () => store().askAdopt(null)
  useDialogEscape(cancel, !busy)
  const run = async () => {
    const remote = window.electronAPI?.machines?.remote
    setBusy(true)
    let text = 'The app did not answer, so nothing was adopted.'
    try {
      if (typeof remote?.accountsAdopt === 'function') {
        const r = await remote.accountsAdopt({ did: ask.did, profileIds: ask.profileIds })
        // Final review (F-4): what it did, naming the accounts as the confirm
        // above and the next step below do; main's reasons for any not adopted.
        text = adoptResultText(r, nameOf)
        // Round 3 (R3-2), round 4 (R4-1, R4-3, R4-4): what to do next.
        const next = adoptNextText(r.adopted, nameOf, ask.tab)
        if (next) text += ` ${next}`
      }
    } catch { /* text says the app did not answer */ }
    store().askAdopt(null)
    store().showMessage({ title: `Adopt on ${ask.machineName}`, text })
    await store().load()
  }
  return (
    <DialogOverlay z="z-[60]" dim={0.5} testId="host-adopt-confirm">
      <DialogPanel width="w-[440px]" ariaLabel={`Adopt on ${ask.machineName}`}>
        <DialogHeader title={`Adopt on ${ask.machineName}`} />
        <DialogBody><p className="text-[12.5px] leading-snug" style={{ color: 'var(--text-primary)' }}>{adoptConfirmText(ask.machineName, ask.profileIds.map(nameOf))}</p></DialogBody>
        <DialogFooter>
          <DialogButton variant="secondary" onClick={cancel} disabled={busy} testId="host-adopt-cancel" autoFocus>Cancel</DialogButton>
          <DialogButton variant="primary" onClick={() => { void run() }} disabled={busy} className="relative overflow-hidden" testId="host-adopt-run">{busy ? 'Adopting...' : 'Adopt'}{busy && <WaitEdge word="Adopting" lineOnly appearAfterMs={0} testId="host-adopt-wait" />}</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}

function MessageDialog({ title, text }: { title: string; text: string }) {
  useReturnFocus()
  const close = () => useHostAccountsStore.getState().showMessage(null)
  useDialogEscape(close)
  return (
    <DialogOverlay z="z-[60]" dim={0.5} testId="host-signin-message">
      <DialogPanel width="w-[420px]" ariaLabel={title}>
        <DialogHeader title={title} />
        <DialogBody><p className="text-[12.5px] leading-snug" style={{ color: 'var(--text-primary)' }}>{text}</p></DialogBody>
        <DialogFooter><DialogButton variant="primary" onClick={close} autoFocus>OK</DialogButton></DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}

/**
 * The app root's host: the listeners, the runners, and the head notice
 * (`suppressed` while a boot gate owns the screen, as AccountLaunchGate: the
 * queue waits, unanswered).
 */
export default function HostSignInNotice({ suppressed = false }: { suppressed?: boolean }) {
  useEffect(() => listenHostAccounts(), [])
  const notice = useHostAccountsStore((s) => s.notices[0] ?? null)
  const runs = useHostAccountsStore((s) => s.runs)
  const message = useHostAccountsStore((s) => s.message)
  const adoptAsk = useHostAccountsStore((s) => s.adoptAsk)
  return (
    <>
      {runs.map((r) => <HostRunner key={r.id} run={r} />)}
      {/* The dialog the session menu asked for steps aside while the Adopt
          question or a message shows; a notice's own always shows. */}
      {!suppressed && (notice || (!adoptAsk && !message)) && <SwitchMenuHost notice={notice} />}
      {!suppressed && !notice && adoptAsk && <AdoptDialog ask={adoptAsk} />}
      {!suppressed && !notice && !adoptAsk && message && <MessageDialog title={message.title} text={message.text} />}
    </>
  )
}
