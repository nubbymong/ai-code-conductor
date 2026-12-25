/**
 * 2.1.3-beta.32 (lane L15): what
 * the renderer does with main's word on a tab's session helper update (IPC
 * REMOTE_HELPER_UPDATE; main's remote-helper/helper-update.ts).
 *
 * The owner: "if the helper needs upgrading it should happen seamlessly";
 * "clicking check to repair it doesnt make sense - this should happen
 * automatically". So: `updating` holds the tab's screen back and says the
 * state, Updating helper, until the update ends (no time on it). `updated`:
 * the tab starts again by its own Restart (the path a manual Check and
 * Restart took), which attaches a kept session again, and nothing more is
 * said while it does (the mockup). `failed`: Helper update failed, its one
 * reason line (D57), and Retry, the tab's Restart, which runs the update
 * again. Heard whether or not a view of the tab listens.
 *
 * 2.1.3-beta.39 (lane LEG39, PR 1): `again`: the tab's own Restart for a
 * reason that is no update (the session helper found no tmux session to
 * attach the tab to: remote-helper/tmux-reattach.ts), so the tab starts as a
 * new one does. Nothing is said, no machine is read again, and no update
 * toast is touched.
 *
 * 2.1.3-beta.40: `updating` is said on the run it was raised in (a Restart
 * of the tab that ends the wait takes it; main sends no word then).
 *
 * 2.1.3-beta.42 (lane REACH41, PR 4): `waiting`: the update did not reach the
 * tab's machine, and the tab waits for it on main's one owner of the tries: the
 * Updating helper word is let go of (the tab's own reach words, reachToast.ts,
 * take over) and the screen stays held back. `updated` with `attachOnly`: the
 * start after a wait the user did not watch can only attach (utils/attachOnly.ts);
 * without it (the first round, the user's own start) the Restart is as it was.
 * Retry is the user's own press and never carries it.
 */
import type { HelperUpdateNotice } from '../../shared/helper-update'
import { helperUpdateReason } from '../../shared/helper-update'
import { MACHINE_REASON_WORDS } from '../../shared/machine-reason-words'
import { parentOfPartnerPtyId, partnerPlaceOfPtyId, type PartnerPlace } from '../../shared/multi-spawn-rule'
import { restartPartnerNow, restartSessionNow } from '../hooks/useRestartSession'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { tabRunStamp, sessionRunStamp } from '../components/TabToast'

/** The toast's words for an update: the D57 table's (Updating helper; Helper update failed, Retry). */
export const HELPER_UPDATE_WORDS = Object.freeze({
  updating: MACHINE_REASON_WORDS['helper-updating'].line,
  failed: MACHINE_REASON_WORDS['helper-update-failed'].line,
  retry: MACHINE_REASON_WORDS['helper-update-failed'].action ?? 'Retry',
})

/** The origin the update's toast carries: a newer word on it takes its place. */
export const HELPER_UPDATE_ORIGIN = 'helper-update'

export interface HelperUpdateDeps {
  getSession: (id: string) => Session | undefined
  /** The tab's own Restart of its session terminal, keeping its partner. `attachOnly`: the start that follows can only attach. */
  restartSession: (session: Session, o?: { attachOnly?: boolean }) => boolean
  /** The tab's own Restart of its partner terminal at `place`, alone. */
  restartPartner: (session: Session, place: PartnerPlace) => boolean
}

function appDeps(): HelperUpdateDeps {
  return {
    getSession: (id) => useSessionStore.getState().getSession(id),
    restartSession: (session, o) => restartSessionNow(session, undefined, { keepPartner: true, ...(o?.attachOnly ? { attachOnly: true } : {}) }),
    restartPartner: (session, place) => restartPartnerNow(session, undefined, { place }),
  }
}

/** Terminal `ptyId` (a tab's, or its partner's) starts again by its own Restart; `attachOnly` (main's word after a wait): the start can only attach. */
function startAgain(ptyId: string, deps: HelperUpdateDeps, attachOnly = false): boolean {
  const parent = parentOfPartnerPtyId(ptyId)
  const tab = deps.getSession(parent ?? ptyId)
  if (!tab) return false
  return parent ? deps.restartPartner(tab, partnerPlaceOfPtyId(ptyId) ?? 'session') : attachOnly ? deps.restartSession(tab, { attachOnly: true }) : deps.restartSession(tab)
}

/** Main's word on terminal `n.sessionId`'s update, acted on. */
export function helperUpdateNotice(n: HelperUpdateNotice, deps: HelperUpdateDeps = appDeps()): void {
  const tabId = parentOfPartnerPtyId(n.sessionId) ?? n.sessionId
  const tab = deps.getSession(tabId)
  if (!tab) return
  const toast = usePasteHintStore.getState()
  const link = useTabLinkStore.getState()
  if (n.state === 'updating') {
    link.set(n.sessionId, 'attaching')
    // 2.1.3-beta.40: said on the run it was raised in. Main sends no word once a Restart or a close ended the
    // wait (helper-update.ts: "if (wait.ended) return"), and this notice has no time and no Dismiss, so with no
    // run it stayed up for good after the tab restarted by hand. A session terminal's wait is of the session
    // run (a partner terminal's restart leaves it standing); a partner terminal's is of the tab's whole run.
    const run = parentOfPartnerPtyId(n.sessionId) === null ? sessionRunStamp(tab) : tabRunStamp(tab)
    toast.notify(tabId, { text: HELPER_UPDATE_WORDS.updating, tone: 'info', ms: null, origin: HELPER_UPDATE_ORIGIN, run })
    return
  }
  if (n.state === 'waiting') {
    // The update did not reach the machine: the tab waits for it on main's owner of the tries. The Updating helper word goes (the tab's
    // reach words say where it stands); the screen stays held back, as it is while a tab re-attaches.
    toast.resolve(tabId, HELPER_UPDATE_ORIGIN)
    link.set(n.sessionId, 'attaching')
    return
  }
  if (n.state === 'failed') {
    link.set(n.sessionId, 'off')
    // #877: the wait ends here as a start that started nothing, for the tab's dot and the restore run; a partner terminal's is not its tab's.
    if (parentOfPartnerPtyId(n.sessionId) === null) link.noteNothing(n.sessionId, n.unreachable ? 'unreached' : 'refused')
    const reason = helperUpdateReason(n)
    toast.notify(tabId, {
      text: HELPER_UPDATE_WORDS.failed,
      ...(reason ? { hint: [reason] } : {}),
      ...(n.data && n.data !== reason ? { copy: n.data } : {}),
      tone: 'error',
      ms: null,
      origin: HELPER_UPDATE_ORIGIN,
      run: tabRunStamp(tab),
      action: {
        label: HELPER_UPDATE_WORDS.retry,
        run: () => {
          usePasteHintStore.getState().resolve(tabId, HELPER_UPDATE_ORIGIN)
          useTabLinkStore.getState().set(n.sessionId, 'attaching')
          if (!startAgain(n.sessionId, deps)) useTabLinkStore.getState().set(n.sessionId, 'off')
        },
      },
    })
    return
  }
  if (n.state === 'again') {
    link.set(n.sessionId, 'attaching')
    if (!startAgain(n.sessionId, deps)) link.set(n.sessionId, null)
    return
  }
  // `updated`: re-attach, said by nothing more.
  toast.resolve(tabId, HELPER_UPDATE_ORIGIN)
  // Lane L15 review (NIT): the machine's record changed (this build's helper,
  // its Check's reading), so the machines every surface names are read again.
  if (n.state === 'updated') void Promise.resolve().then(() => useHostAccountsStore.getState().load({ force: true })).catch(() => {})
  link.set(n.sessionId, 'attaching')
  if (!startAgain(n.sessionId, deps, n.state === 'updated' && n.attachOnly === true)) link.set(n.sessionId, null)
}

let listening = false

/** Main's words on helper updates, heard once for the app (the first
 *  TerminalView sets it up, as it does the lost-terminal listener). */
export function listenForHelperUpdates(api: { onHelperUpdate?: (cb: (n: HelperUpdateNotice) => void) => () => void } | undefined = window.electronAPI?.machines?.remote): void {
  if (listening || typeof api?.onHelperUpdate !== 'function') return
  listening = true
  api.onHelperUpdate((n) => helperUpdateNotice(n))
}

/** Tests: listen again. */
export function resetHelperUpdateListener(): void {
  listening = false
}
