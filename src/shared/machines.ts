/**
 * The Machines page's seam (2.1.3-beta.6, plan section C).
 *
 * The page asks one MachinesSource what the session helper on a machine is
 * doing and which sessions it holds, for This computer. The Linux machines
 * added for remote sessions (2.1.3-beta.17) have types of their own
 * (remote-machines.ts) and doors of their own. Main owns the source: the default one (src/main/ipc/machines-handlers.ts)
 * says the helper is off and holds nothing, and the helper work swaps in the
 * real one with setMachinesSource. The renderer only ever sees these types over
 * the typed bridge, so nothing here may name a path, a pipe or a process id.
 */
import type { ProviderId } from './types'
import type { ThisComputerSystem } from './machine-kinds'
import type { MachineReasonCode } from './machine-reason-words'
import type { MachineToolsReading } from './machine-tools'

/** A terminal a session helper holds for a machine. */
export interface HeldSession {
  /** Stable id of the held terminal; the same string End and Re-attach take. */
  id: string
  /** A plain Terminal only tab, a partner terminal beside an assistant, or
   *  (2.1.3-beta.7) an agent session, by its provider's id. An agent session
   *  can be ended, never re-attached. */
  kind: 'plain' | 'partner' | ProviderId
  /** What the tab is called, for the row. */
  label: string
  /** When the helper started it (ms since the epoch). */
  startedAt: number
  /** True while the app is connected to it. */
  attached: boolean
  /** True while a tab in the app shows it, and for an agent session an update
   *  kept running for its tab to take over (that tab may be restored and not
   *  yet shown). A held terminal with no app attached and no tab is one a
   *  crash left behind. */
  tabOpen: boolean
  /** 2.1.3-beta.9: true for the terminal of a report the app runs on its own
   *  (an Insights report), not a tab's session. Its label names the report;
   *  ending it stops its CLI and the report fails, and no tab resumes it. */
  run?: boolean
  /** Planning #518: the id of the tab that shows it, for the page's Go to
   *  tab: an agent session's record label, a plain or partner terminal's
   *  base tab id. Main's own (toHeld), set only while `tabOpen`, and only in
   *  the shape of the app's own session ids (REATTACH_TAB_ID); absent for a
   *  report (`run`). The page only reads it: no door takes it back. */
  tabId?: string
  /** Planning #518: the account an agent session's tab runs on, as the
   *  app's last save of its tabs names it (its registry account id,
   *  providerAccountId, when it has one, else its profileId), for the row
   *  to name it. The page looks it up under the session's own provider
   *  (`kind`): an id of another provider's accounts names nothing. Absent
   *  for a plain or partner terminal, a report, and a tab the save did not
   *  name. */
  accountId?: string
}

/** What the session helper is doing on a machine. */
export type HelperState = 'off' | 'not-installed' | 'starting' | 'ready' | 'failed'

/** The answer of one helper self-test. */
export interface SelfTestResult {
  ok: boolean
  /** When the test finished (ms since the epoch). */
  at: number
  /** A plain sentence about what failed, or what passed. */
  detail?: string
  /** 2.1.3-beta.32 (plan D57): the short code beside `detail`, whose line the
   *  page draws (machine-reason-words.ts); absent where the reason has none. */
  detailCode?: MachineReasonCode
  /** The part of `detail` that is data, after the code's line (the failed
   *  checks' names). */
  detailData?: string
}

/** Everything the page shows for one machine. */
export interface MachineStatus {
  id: 'this-computer'
  name: string
  helper: {
    state: HelperState
    version?: string
    /** The latest self-test, when one has run. */
    selfTest?: SelfTestResult
    /** A plain sentence that goes with the state (why it failed, say). */
    detail?: string
    /** 2.1.3-beta.32 (plan D57): the short code beside `detail`; absent where
     *  the reason has none (the page then draws `detail` as data). */
    detailCode?: MachineReasonCode
    /** The part of `detail` that is data, after the code's line (the
     *  system's own error when it could not be set up). */
    detailData?: string
    /** 2.1.3-beta.32 (plan section 3.4): false where the helper cannot outlive
     *  the app here (Windows keeps it inside the app's own job), which today
     *  is a sentence joined into `detail`. Absent where it can. */
    outlivesApp?: boolean
    /** 2.1.3-beta.32 (plan section 3.4): while the helper is off and still
     *  holds terminals, how many, and how many of them are reports of the
     *  app's own (`run`), which today is a sentence joined into `detail`. */
    stillHolds?: { terminals: number; runs: number }
  }
  sessions: HeldSession[]
  /** 2.1.3-beta.23 (aicc_planning#464): this computer's system, for its
   *  card's mark and OS line. Main adds it to every status answer the app's
   *  window gets (machines-handlers.ts). A failed read sends no system: the
   *  card's mark and OS line then come from the platform, with the system's
   *  plain name and no version or architecture. */
  system?: ThisComputerSystem
}

/** The answer of an action on one held session. A refusal carries a plain sentence. */
export interface MachineActionResult {
  ok: boolean
  message?: string
  /** 2.1.3-beta.32 (plan D57): the short code beside `message`; absent where
   *  the reason has none. */
  messageCode?: MachineReasonCode
  /** The part of `message` that is data, after the code's line. */
  messageData?: string
  /** Re-attach only: the tab that shows the held terminal. `open` true: the
   *  page opens a new Terminal only tab with this id (the helper bound the
   *  terminal to it); false: it brings the tab already open forward, its
   *  partner terminal when `partner` is true. `place` (Command buttons v1,
   *  ADR-040): 'here' for this computer's partner of a tab that runs on
   *  another machine; absent for any other. A closed set: the page reads
   *  anything but 'here' as absent. */
  tab?: { id: string; label: string; open: boolean; partner: boolean; place?: 'here' }
}

/** The shape of a tab id a Re-attach may name (the app's own session ids). */
export const REATTACH_TAB_ID = /^[A-Za-z0-9_-]{1,128}$/

/** What the Machines page reads and does. Main owns the one that is plugged in. */
export interface MachinesSource {
  status(): Promise<MachineStatus>
  runSelfTest(): Promise<SelfTestResult>
  endSession(id: string): Promise<MachineActionResult>
  reattach(id: string): Promise<MachineActionResult>
}

/**
 * The shape of a held terminal's id. It is the session id the helper protocol
 * fixes (docs/remote/helper-protocol.md, section 1). End and Re-attach hand the
 * same string to the helper (`end --session <sid>`), so nothing else (a space,
 * a control character, a leading dash, a newline, a longer string) is ever a
 * held id. A source must hand the page ids of this shape.
 */
export const HELD_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,31}$/

/** What the page says when the source throws or stays silent. Main and the page both use it. */
export const MACHINES_NO_ANSWER = 'The session helper did not answer.'

/**
 * 2.1.3-beta.32 (plan D55; planning #535): This computer's tools reading, by a
 * call of its own (machines:tools), never part of status. Main runs the tools
 * mode of the helper file bundled with the app, whatever the helper's switch
 * or state, and answers from its last reading while that is under
 * THIS_COMPUTER_TOOLS_FRESH_MS old; a refresh always reads again. Where the
 * file is missing, or its mode fails or runs out of time, there are no stamps
 * and the bar's row reads Not read.
 */
export type ThisComputerToolsAnswer =
  | { ok: true; reading: MachineToolsReading }
  | { ok: false; code?: MachineReasonCode; why?: string }

/** How long This computer's tools reading is answered from memory (D55). */
export const THIS_COMPUTER_TOOLS_FRESH_MS = 60_000
