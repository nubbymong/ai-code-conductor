// The numbers the Library model must read off the owner's canvas store, as the
// store stood at AS_OF. NUMBERS ONLY: no title, path, name, id or note text is
// written here, in any form.
//
// Where they come from. The owner's store was counted once, read-only, by a
// script that wrote only aggregates; the as-of moment is when that count ran. A
// copy taken later holds events after it (one version, one verdict, one
// completion, one round settled), which the as-of view cuts back out
// (scripts/canvas-store-tools.mjs asOfView). The same numbers are asserted two
// ways:
//   - library-model.real-store.test.ts, on a read-only copy of the owner's own
//     store, locally (CCC_CANVAS_REAL_STORE), never in CI;
//   - library-model.fixture.test.ts, on the anonymised fixture committed beside
//     it, in CI.
// A number that differs is a FINDING to explain from the data. It is never
// edited here to make a test pass.
//
// The two views: VIEW A is the asking session that owns the newest canvas of
// the as-of view, in that canvas's project and config, being the only session
// running. VIEW B is a NEW session in the same project and config with nothing
// running: the same store seen when the owner's session has ended.

export const AS_OF = '2026-12-15T12:46:06Z'

export const EXPECTED = {
  asOf: AS_OF,

  /** Facts of the raw records, before any model. */
  store: {
    canvases: 135,
    unreadable: 0,
    visible: 130,
    draftOnly: 5,
    kinds: { mockups: 83, plans: 32, packs: 15 },
    completed: 121,
    completedOnRejection: 8,
    unfinishedVisible: 9,
    unfinishedNeedsYou: 1,
    unfinishedWithAgent: 6,
    unfinishedApprovedNotSignedOff: 2,
    projects: [120, 10, 2, 1],
    noProject: 2,
    configs: [117, 10, 1],
    noConfigStamp: 7,
    projectsWithManyConfigs: 0,
    configsInManyProjects: 0,
    owners: 19,
    ownerDiffersFromCreator: 1,
    repeatedExactTitles: 10,
    repeatedExactTitleCanvases: 21,
    planVersions: 50,
    planVersionsWithOpenQuestions: 17,
  },

  viewA: {
    project: 120,
    visibleInProject: 115,
    otherProject: 13,
    noProject: 2,
    inProgress: { rows: 4, owned: 1, paused: 3 },
    ownedRow: { state: 'with-agent', version: 'v2' },
    signedOff: {
      canvases: 111,
      rows: 103,
      joinedSubjects: 7,
      joinedCanvases: 15,
      kinds: { mockups: 72, plans: 27, packs: 12 },
      thisSession: 10,
      rowsShowingRejected: 5,
    },
    approvedPlan: 1,
    /** In canvases, then in rows, in the order the page draws them. The approved
     *  plan is taken out of its group and counted in Signed off's totals. */
    groupCanvases: [
      ['Today', 2],
      ['Last 7 days', 23],
      ['Earlier in December', 17],
      ['November', 18],
      ['October', 14],
      ['September', 27],
      ['August', 9],
    ],
    groupRows: [
      ['Today', 2],
      ['Last 7 days', 18],
      ['Earlier in December', 16],
      ['November', 18],
      ['October', 13],
      ['September', 26],
      ['August', 9],
    ],
    canResume: { canvases: 4, rows: 3 },
    viewOnly: 100,
    viewOnlySameConfig: 98,
    configsInProject: 1,
    /** The model's row states over the project's records. */
    rowStates: { 'signed-off': 110, 'with-agent': 1, paused: 4, 'not-listed': 5 },
    notListedOtherProject: 13,
  },

  viewB: {
    inProgress: { rows: 4, owned: 0, paused: 4 },
    canResume: { canvases: 5, rows: 4 },
    thisSession: 0,
    viewOnly: 110,
    signedOff: { canvases: 111, rows: 103 },
    rowStates: { 'signed-off': 110, paused: 5, 'not-listed': 5 },
    notListedOtherProject: 13,
  },

  /** The states the 2 canvases with no project read as. Printed on the first run
   *  and written here once seen; null until then (the test prints them). */
  noProjectStates: null as null | Record<string, number>,
} as const
