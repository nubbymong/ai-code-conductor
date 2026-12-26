import { create } from 'zustand'
import { saveConfigNow } from '../utils/config-saver'

export interface AppMeta {
  setupVersion?: string
  lastSeenVersion?: string
  /** The version that last RAN: stamped with __APP_VERSION__ at every boot, after the launch
   *  decision has read the previous value. The witness that a "seen" stamp was written by the
   *  build it names (#369); `lastRunVersionOf` falls back to setupVersion on metas older than it. */
  lastRunVersion?: string
  /** The build running when the one-time "Replace this sign-in with a Codex
   *  account" page was left (Add a Codex account finished, or Not now), shown
   *  to someone who chose the Codex sign-in already on this computer in
   *  2.1.1-beta.2 (O5). Presence is what counts: once written, it is never
   *  shown again. See onboarding/codex-replace-gate.ts. */
  codexReplaceSeenVersion?: string
  /** 2.1.3-beta.40 (lane STAT40, PR 2; the title bar's fold, T5): the Sentinel findings and failed checks it has been opened
   *  on (a finding's id, or `<assistant>|failed|<checkedAt>`), the newest 200. A breaking finding or a failed check that is
   *  not in it is news, and slides the Sentinel part out of the fold; opening Sentinel adds every key that counts. */
  sentinelSeen?: string[]
  /** 2.1.3-beta.44: set once the groups mapped from an earlier version's sections are on the disk (configStore). From then
   *  on no start reads config-sections.json. */
  sectionsFolded?: boolean
  commandsSeeded?: boolean
  colorMigrated?: boolean
  /** Set once the saved config the RETIRED "Ask the Conductor" path used to
   *  create has been removed from Saved Configs. See retireAskConfig. */
  askConfigRetired?: boolean
  accountWizardDismissed?: boolean
  lastSeenGlobalAccount?: string    // global ~/.claude.json oauth email at last launch
  completedSteps?: Record<string, string>   // onboarding: stepId -> app version at completion (presence = settled)
  onboardingCompletedVersion?: string       // written at the finish of the setup before 2.1.3-beta.45: read to tell a computer that was set up (shared/first-setup.ts)
  onboardingAppVersion?: string             // app version at last onboarding finish; a crossed release line is read from it
  /** 2.1.3-beta.45: the page the one short setup is on, so a start after a close, a crash or the restart of a chosen
   *  data folder comes back to it (setup/due.ts, shared/first-setup.ts newSetupUnderWay). */
  setupPage?: string
  /** The version whose one short setup was finished. */
  setupDone?: string
  /** Skip for now was pressed: the setup has no first session page. */
  setupSkipped?: boolean
  /** 2.1.3-beta.45: the page of "after an update" this version is on, or done (setup/update-due.ts). */
  updateFlow?: { version: string; page: 'new' | 'finish' | 'done'; again?: true }
}

interface AppMetaState {
  meta: AppMeta
  isLoaded: boolean
  hydrate: (meta: AppMeta) => void
  update: (updates: Partial<AppMeta>) => void
}

export const useAppMetaStore = create<AppMetaState>((set, get) => ({
  meta: {},
  isLoaded: false,

  hydrate: (meta) => set({ meta, isLoaded: true }),

  update: (updates) =>
    set((state) => {
      const meta = { ...state.meta, ...updates }
      saveConfigNow('appMeta', meta)
      return { meta }
    })
}))
