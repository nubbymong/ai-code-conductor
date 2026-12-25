// src/renderer/components/LaunchAckConfirm.tsx
// WP2 commit 6: the small confirm asked before a launch on an unverified
// sign-in -- the provider's own home shared with other apps on this
// computer, or any account nobody has vouched for. Asked on EVERY launch of
// such a session that the New session dialog did not start itself (a
// restart, a reopen, a multi-spawn copy): main refuses the launch without
// that launch's own acknowledgement, and nothing stores one. Driven by
// launchAckStore; renders the head of its queue. Cancel starts nothing.
//
// Consent is never given by accident:
//  - each answer names the question it answers (its request id), so a click
//    meant for one launch cannot land on the next one in the queue, and a
//    question withdrawn under the pointer answers nothing;
//  - for a moment after a question appears, clicks and keys on it are
//    ignored, so a double activation (or a key held from the last answer)
//    never answers a question the user has not read;
//  - focus starts on Cancel, never on the consent button.
//
// 2.1.3-beta.34 (lane ND): drawn as the approved "Notices and dialogs" mockup
// v1 draws it (dlg-start): "Start <config>?" with where it starts (the
// harness logo and the machine), one line (the account, and its state: not
// verified; retiring for the Codex sign-in already on this computer that
// 2.1.1-beta.2 registered (O5); not checked while the account list cannot be
// read), a More menu, Cancel and Start. No sentence (#565). The More menu:
//  - Use another account: answers this question No (once armed, like
//    Cancel), then shows the tab and opens the one Switch account list at its
//    status line (switch-account/SwitchMenu.tsx), whose press starts the tab
//    on the account picked, through the switch's own path. Offered for a
//    session's launch, not for a Cloud Agent's Retry (no tab);
//  - Open Accounts: answers this question No (once armed), then opens the
//    Accounts page, as the New session dialog's Open Accounts link does.
// Any other launch waiting in the queue is still asked, one at a time.
import React, { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useLaunchAckStore } from '../stores/launchAckStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useSessionStore } from '../stores/sessionStore'
import { resolveLaunchAccount } from '../utils/launchAccount'
import { identityColourOf } from '../utils/accountChip'
import { useResolvedTheme } from '../hooks/useThemeController'
import { resolveIdentityColor } from '../../shared/identity-colors'
import { openSwitchMenu } from './switch-account/switchMenuStore'
import { goToSession } from '../lib/goToSession'
import { DotsButton, ItemMenu, type MenuEntry } from './ui/ItemMenu'
import { MENU_WORDS } from './ui/menuWords'
import { DialogOverlay, DialogPanel, useDialogEscape } from './ui/Dialog'
import { NdButton, NdFooter, NdLine, NdTitle, WhereChip } from './ui/NoticeDialogParts'

/** How long a new question ignores activations. */
export const LAUNCH_ACK_ARM_MS = 300

/** The words of the confirm (the approved mockup's). */
export const LAUNCH_ACK_WORDS = {
  start: 'Start',
  retry: 'Retry',
  cancel: 'Cancel',
  more: 'More',
  useAnother: 'Use another account…',
  notVerified: 'not verified',
  retiring: 'retiring',
  notChecked: 'not checked',
} as const

/** The account's state on the line: what the app knows of its sign-in. */
export function launchAckState(p: { external: boolean; unknown: boolean }): string {
  if (p.unknown) return LAUNCH_ACK_WORDS.notChecked
  return p.external ? LAUNCH_ACK_WORDS.retiring : LAUNCH_ACK_WORDS.notVerified
}

/** The More menu (39): Use another account… (it asks which first: the
 *  Switch Account dialog) for a session's launch, never a Cloud Agent's
 *  Retry; then Open Accounts. */
export function launchAckMenu(s: { useAnother: boolean }, act: { useAnother: () => void; openAccounts: () => void }): MenuEntry[] {
  return [
    ...(s.useAnother ? [{ id: 'use-other', label: LAUNCH_ACK_WORDS.useAnother, run: act.useAnother, testId: 'launch-ack-use-other' }] : []),
    { id: 'open-accounts', label: MENU_WORDS.openAccounts, run: act.openAccounts, testId: 'launch-ack-open-accounts' },
  ]
}

/** `suppressed`: a boot gate owns the screen. The queue is untouched; the
 *  awaiting launch keeps waiting and the confirm shows once the gates clear
 *  (the same rule as AccountLaunchGate). */
export default function LaunchAckConfirm({ suppressed = false }: { suppressed?: boolean }) {
  const pending = useLaunchAckStore((s) => s.queue[0] ?? null)
  const answer = useLaunchAckStore((s) => s.answer)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const session = useSessionStore((s) => (pending ? s.sessions.find((x) => x.id === pending.sessionId) ?? null : null))
  const theme = useResolvedTheme()
  const shown = !!pending && !suppressed
  const requestId = pending?.requestId
  // When the question on screen was shown, on the MONOTONIC clock: a wall
  // clock stepped backward (NTP after sleep, a VM resume) would otherwise
  // strand this question, and everything queued behind it, for as long as
  // the step. A reading earlier than `shownAt` cannot happen on a monotonic
  // clock; if it ever does, the question is armed rather than stranded.
  const shownAt = useRef<number | null>(null)
  // Layout effect: armed before the browser can deliver the next input.
  useLayoutEffect(() => {
    if (shown) shownAt.current = performance.now()
  }, [shown, requestId])
  /** False when the question is not armed yet, so nothing was answered. */
  const reply = (id: number, yes: boolean): boolean => {
    const at = shownAt.current
    if (at !== null) {
      const since = performance.now() - at
      if (since >= 0 && since < LAUNCH_ACK_ARM_MS) return false
    }
    answer(id, yes)
    return true
  }
  // While the More menu is open, Escape is the menu's (it closes the menu
  // and leaves the question up), not the dialog's. Read from this dialog's
  // own More button (its aria-expanded), held by a ref.
  const [moreAt, setMoreAt] = useState<HTMLElement | null>(null)
  const moreOpen = useRef(false)
  moreOpen.current = moreAt !== null
  const questionHasEscape = useCallback(() => !moreOpen.current, [])
  // A new question closes the menu the last one opened.
  useLayoutEffect(() => setMoreAt(null), [requestId])
  useDialogEscape(() => { if (requestId !== undefined) reply(requestId, false) }, shown, questionHasEscape)
  if (!pending || suppressed) return null

  const id = pending.requestId
  const sessionName = pending.sessionLabel || 'this session'
  // A Cloud Agent's Retry asks the same question about a run, not a session
  // (P4.11): its title and action say so.
  const agent = pending.retryAgent === true
  const title = `${agent ? LAUNCH_ACK_WORDS.retry : LAUNCH_ACK_WORDS.start} ${sessionName}?`
  // The account's colour, as the Accounts page draws it (its identity's;
  // mauve without one): the account asked about, else the one this tab's
  // launch resolves to. None when the list holds neither.
  const accountId = pending.accountId ?? (session ? resolveLaunchAccount(snapshot, 'codex', session.providerAccountId).accountId : undefined)
  const account = accountId ? snapshot?.accounts.find((a) => a.id === accountId) : undefined
  const colour = account ? resolveIdentityColor(identityColourOf(snapshot, account) ?? 'mauve', theme) : undefined
  const state = launchAckState(pending)
  /** A menu item's answer: this question No (only once armed, like Cancel),
   *  then where it leads. Nothing else is answered. */
  const noThen = (then: () => void) => () => { if (reply(id, false)) then() }
  const menu = launchAckMenu({ useAnother: !agent && !!session }, {
    // The list stands at the tab it is for, so that tab is shown first.
    useAnother: noThen(() => { if (session) { goToSession(session.id); openSwitchMenu(session.id, 'strip', null, false) } }),
    openAccounts: noThen(() => window.dispatchEvent(new CustomEvent('app:openAccounts'))),
  })
  return (
    <DialogOverlay z="z-[60]" dim={0.5} testId="launch-ack-overlay">
      <DialogPanel key={id} width="w-[380px]" className="nd-dlg" labelledBy="launch-ack-title" describedBy="launch-ack-question" testId="launch-ack-confirm">
        <NdTitle id="launch-ack-title" title={title} where={session ? <WhereChip tab={session} testId="launch-ack-where" /> : undefined} />
        <NdLine id="launch-ack-question" testId="launch-ack-question">
          {colour && <span className="nd-dot" style={{ background: colour }} aria-hidden="true" />}
          <span className="nd-acct" title={pending.email ? `${pending.accountName} (${pending.email})` : pending.accountName} data-testid="launch-ack-account">{pending.accountName}</span>
          {' '}
          <span className="nd-state" data-testid="launch-ack-state">{state}</span>
        </NdLine>
        <NdFooter
          left={
            <>
              <DotsButton
                label={LAUNCH_ACK_WORDS.more}
                expanded={moreAt !== null}
                onOpen={(el) => setMoreAt((x) => (x ? null : el))}
                testId="launch-ack-more"
                className="kr-btn kr-btn--icon inline-flex items-center justify-center transition-colors focus-ring h-7"
              />
              {moreAt && <ItemMenu label={LAUNCH_ACK_WORDS.more} items={menu} at={moreAt} onClose={() => setMoreAt(null)} testId="launch-ack-more-menu" />}
            </>
          }
        >
          <NdButton onClick={() => reply(id, false)} testId="launch-ack-cancel" title={agent ? 'Do not retry this agent' : 'Do not start this session'} autoFocus>
            {LAUNCH_ACK_WORDS.cancel}
          </NdButton>
          <NdButton go onClick={() => reply(id, true)} testId="launch-ack-launch">
            {agent ? LAUNCH_ACK_WORDS.retry : LAUNCH_ACK_WORDS.start}
          </NdButton>
        </NdFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
