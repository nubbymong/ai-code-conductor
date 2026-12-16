/**
 * What Playwright 1.66.0 throws, captured as it came in a `playwright test` worker (the runner sets FORCE_COLOR=1 for every worker, so the
 * message is coloured), against a scratch page in Electron 45.6.1 on Windows. Not hand-written: each `message` is the error's message, byte for byte, and
 * each `log` is the uncoloured call log Playwright attaches to the same error (`err.log`; none for an expect() failure).
 *
 * Used by tests/unit/e2e-snap-steady.test.ts for clickOrRead (tests/e2e/helpers/launch-stall.ts). Nothing here is compared with the installed Playwright's
 * version: the test that guards Playwright's own wording reads its source (PLAYWRIGHT_WORDING in launch-stall.ts), so a bump that leaves the lines as
 * they are changes nothing, and one that rewords one fails there and these are captured again.
 *
 * Captured 2026-12-15 (SNAP39 round 3) from Playwright 1.66.0, the version package-lock.json pins and CI installs with `npm ci`. The same eight
 * shapes were captured in round 2 from 1.63.0 (the copy a local checkout can hold when its node_modules is old): the eight messages and call logs
 * were identical, byte for byte, to this capture (one number varies from run to run: how often an expect() polls, "15 x locator resolved to 0 elements" here and in 1.63.0, "7 x" in another run of 1.66.0).
 *
 * Recipe (nothing here is installed in the repo or on the PC): `npm pack @playwright/test@<lock's version> playwright@<same> playwright-core@<same>` into an
 * empty scratch folder, check each tarball's sha512 against package-lock.json's `integrity`, extract the three under one scratch `node_modules`
 * (@playwright/test, playwright, playwright-core), and run a scratch spec outside the repo with that `@playwright/test/cli.js test` (NODE_PATH at the
 * scratch node_modules). The spec opens node_modules/electron/dist/electron.exe (bare, on a one-button scratch page; this repo's app is not
 * started) and catches `locator.click({ timeout })` for each shape below, and the expect() count timeout. Nothing in the data names a path, a user
 * or a machine. A shape that did not come out as its `shape` says is not kept: one run of 1.66.0 gave "Target page, context or browser has been
 * closed" for the navigation click (the scratch window was gone before the click, cause not found) and was captured again.
 */
export interface CapturedPlaywrightError {
  /** Why the shape is what it is. */
  readonly shape: string
  /** The error's name. */
  readonly name: string
  /** The error's message, with the colour codes the worker puts in it. */
  readonly message: string
  /** The call log without colour (`err.log`), or null when the error has none. */
  readonly log: readonly string[] | null
}

export const PLAYWRIGHT_VERSION = "1.66.0"
export const ELECTRON_VERSION = "45.6.1"
/** The environment the worker had when it captured these. */
export const WORKER_ENV = {"FORCE_COLOR":"1","NO_COLOR":null} as const

export const CAPTURED: Readonly<Record<'stallAtInput' | 'coveredByOverlay' | 'hiddenNeverVisible' | 'disabled' | 'noSuchElement' | 'strictModeViolation' | 'expectCountTimeout' | 'deliveredThenNavigation', CapturedPlaywrightError>> = {
  stallAtInput: {
    shape: "the input stall: the call log stops at `performing click action` (a button whose first mousedown holds the renderer for 9 s; click timeout 1500 ms)",
    name: "TimeoutError",
    message: "locator.click: Timeout 1500ms exceeded.\nCall log:\n\u001b[2m  - waiting for getByTestId('stall')\u001b[22m\n\u001b[2m    - locator resolved to <button id=\"stall\" data-testid=\"stall\">Stall</button>\u001b[22m\n\u001b[2m  - attempting click action\u001b[22m\n\u001b[2m    - waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m    - element is visible, enabled and stable\u001b[22m\n\u001b[2m    - scrolling into view if needed\u001b[22m\n\u001b[2m    - done scrolling\u001b[22m\n\u001b[2m    - performing click action\u001b[22m\n",
    log: ["  - waiting for getByTestId('stall')","    - locator resolved to <button id=\"stall\" data-testid=\"stall\">Stall</button>","  - attempting click action","    - waiting for element to be visible, enabled and stable","    - element is visible, enabled and stable","    - scrolling into view if needed","    - done scrolling","    - performing click action"],
  },
  coveredByOverlay: {
    shape: "an overlay over the button: the input is never sent, the log ends at `retrying click action` / `waiting <n>ms` (click timeout 2000 ms)",
    name: "TimeoutError",
    message: "locator.click: Timeout 2000ms exceeded.\nCall log:\n\u001b[2m  - waiting for getByTestId('covered')\u001b[22m\n\u001b[2m    - locator resolved to <button id=\"covered\" data-testid=\"covered\">Covered</button>\u001b[22m\n\u001b[2m  - attempting click action\u001b[22m\n\u001b[2m    2 × waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m      - element is visible, enabled and stable\u001b[22m\n\u001b[2m      - scrolling into view if needed\u001b[22m\n\u001b[2m      - done scrolling\u001b[22m\n\u001b[2m      - <div id=\"ov\"></div> intercepts pointer events\u001b[22m\n\u001b[2m    - retrying click action\u001b[22m\n\u001b[2m    - waiting 20ms\u001b[22m\n\u001b[2m    2 × waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m      - element is visible, enabled and stable\u001b[22m\n\u001b[2m      - scrolling into view if needed\u001b[22m\n\u001b[2m      - done scrolling\u001b[22m\n\u001b[2m      - <div id=\"ov\"></div> intercepts pointer events\u001b[22m\n\u001b[2m    - retrying click action\u001b[22m\n\u001b[2m      - waiting 100ms\u001b[22m\n\u001b[2m    4 × waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m      - element is visible, enabled and stable\u001b[22m\n\u001b[2m      - scrolling into view if needed\u001b[22m\n\u001b[2m      - done scrolling\u001b[22m\n\u001b[2m      - <div id=\"ov\"></div> intercepts pointer events\u001b[22m\n\u001b[2m    - retrying click action\u001b[22m\n\u001b[2m      - waiting 500ms\u001b[22m\n",
    log: ["  - waiting for getByTestId('covered')","    - locator resolved to <button id=\"covered\" data-testid=\"covered\">Covered</button>","  - attempting click action","    2 × waiting for element to be visible, enabled and stable","      - element is visible, enabled and stable","      - scrolling into view if needed","      - done scrolling","      - <div id=\"ov\"></div> intercepts pointer events","    - retrying click action","    - waiting 20ms","    2 × waiting for element to be visible, enabled and stable","      - element is visible, enabled and stable","      - scrolling into view if needed","      - done scrolling","      - <div id=\"ov\"></div> intercepts pointer events","    - retrying click action","      - waiting 100ms","    4 × waiting for element to be visible, enabled and stable","      - element is visible, enabled and stable","      - scrolling into view if needed","      - done scrolling","      - <div id=\"ov\"></div> intercepts pointer events","    - retrying click action","      - waiting 500ms"],
  },
  hiddenNeverVisible: {
    shape: "a button that is display:none: the log ends at `retrying click action` / `waiting <n>ms` (click timeout 1500 ms)",
    name: "TimeoutError",
    message: "locator.click: Timeout 1500ms exceeded.\nCall log:\n\u001b[2m  - waiting for getByTestId('hidden')\u001b[22m\n\u001b[2m    - locator resolved to <button id=\"hidden\" data-testid=\"hidden\">Hidden</button>\u001b[22m\n\u001b[2m  - attempting click action\u001b[22m\n\u001b[2m    2 × waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m      - element is not visible\u001b[22m\n\u001b[2m    - retrying click action\u001b[22m\n\u001b[2m    - waiting 20ms\u001b[22m\n\u001b[2m    2 × waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m      - element is not visible\u001b[22m\n\u001b[2m    - retrying click action\u001b[22m\n\u001b[2m      - waiting 100ms\u001b[22m\n\u001b[2m    3 × waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m      - element is not visible\u001b[22m\n\u001b[2m    - retrying click action\u001b[22m\n\u001b[2m      - waiting 500ms\u001b[22m\n",
    log: ["  - waiting for getByTestId('hidden')","    - locator resolved to <button id=\"hidden\" data-testid=\"hidden\">Hidden</button>","  - attempting click action","    2 × waiting for element to be visible, enabled and stable","      - element is not visible","    - retrying click action","    - waiting 20ms","    2 × waiting for element to be visible, enabled and stable","      - element is not visible","    - retrying click action","      - waiting 100ms","    3 × waiting for element to be visible, enabled and stable","      - element is not visible","    - retrying click action","      - waiting 500ms"],
  },
  disabled: {
    shape: "a disabled button: the log ends at `retrying click action` / `waiting <n>ms` (click timeout 1500 ms)",
    name: "TimeoutError",
    message: "locator.click: Timeout 1500ms exceeded.\nCall log:\n\u001b[2m  - waiting for getByTestId('disabled')\u001b[22m\n\u001b[2m    - locator resolved to <button disabled id=\"disabled\" data-testid=\"disabled\">Disabled</button>\u001b[22m\n\u001b[2m  - attempting click action\u001b[22m\n\u001b[2m    2 × waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m      - element is not enabled\u001b[22m\n\u001b[2m    - retrying click action\u001b[22m\n\u001b[2m    - waiting 20ms\u001b[22m\n\u001b[2m    2 × waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m      - element is not enabled\u001b[22m\n\u001b[2m    - retrying click action\u001b[22m\n\u001b[2m      - waiting 100ms\u001b[22m\n\u001b[2m    3 × waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m      - element is not enabled\u001b[22m\n\u001b[2m    - retrying click action\u001b[22m\n\u001b[2m      - waiting 500ms\u001b[22m\n",
    log: ["  - waiting for getByTestId('disabled')","    - locator resolved to <button disabled id=\"disabled\" data-testid=\"disabled\">Disabled</button>","  - attempting click action","    2 × waiting for element to be visible, enabled and stable","      - element is not enabled","    - retrying click action","    - waiting 20ms","    2 × waiting for element to be visible, enabled and stable","      - element is not enabled","    - retrying click action","      - waiting 100ms","    3 × waiting for element to be visible, enabled and stable","      - element is not enabled","    - retrying click action","      - waiting 500ms"],
  },
  noSuchElement: {
    shape: "a test id nothing carries: the log is one line, `waiting for getByTestId(...)` (click timeout 1500 ms)",
    name: "TimeoutError",
    message: "locator.click: Timeout 1500ms exceeded.\nCall log:\n\u001b[2m  - waiting for getByTestId('missing')\u001b[22m\n",
    log: ["  - waiting for getByTestId('missing')"],
  },
  strictModeViolation: {
    shape: "a locator that resolves to two elements: not a timeout, thrown with name Error",
    name: "Error",
    message: "locator.click: Error: strict mode violation: locator('.dup') resolved to 2 elements:\n    1) <button class=\"dup\">One</button> aka getByRole('button', { name: 'One' })\n    2) <button class=\"dup\">Two</button> aka getByRole('button', { name: 'Two' })\n\nCall log:\n\u001b[2m  - waiting for locator('.dup')\u001b[22m\n",
    log: ["  - waiting for locator('.dup')"],
  },
  expectCountTimeout: {
    shape: "expect(locator).toHaveCount(1) that ran out (the shape a click's `effect` fails with): name Error, \"Timeout:  1500ms\", coloured through the whole message, no `log`",
    name: "Error",
    message: "\u001b[2mexpect(\u001b[22m\u001b[31mlocator\u001b[39m\u001b[2m).\u001b[22mtoHaveCount\u001b[2m(\u001b[22m\u001b[32mexpected\u001b[39m\u001b[2m)\u001b[22m failed\n\nLocator:  getByTestId('nothing-here')\nExpected: \u001b[32m1\u001b[39m\nReceived: \u001b[31m0\u001b[39m\nTimeout:  1500ms\n\nCall log:\n\u001b[2m  - Expect \"toHaveCount\" getByTestId('nothing-here') with timeout 1500ms\u001b[22m\n\u001b[2m  - waiting for getByTestId('nothing-here')\u001b[22m\n\u001b[2m    15 × locator resolved to 0 elements\u001b[22m\n\u001b[2m       - unexpected value \"0\"\u001b[22m\n",
    log: null,
  },
  deliveredThenNavigation: {
    shape: "a click delivered whose page then navigates to a server that answers 12 s late: the log ends at `waiting for scheduled navigations to finish` (click timeout 3000 ms)",
    name: "TimeoutError",
    message: "locator.click: Timeout 3000ms exceeded.\nCall log:\n\u001b[2m  - waiting for getByTestId('nav')\u001b[22m\n\u001b[2m    - locator resolved to <button id=\"nav\" data-testid=\"nav\">Nav</button>\u001b[22m\n\u001b[2m  - attempting click action\u001b[22m\n\u001b[2m    - waiting for element to be visible, enabled and stable\u001b[22m\n\u001b[2m    - element is visible, enabled and stable\u001b[22m\n\u001b[2m    - scrolling into view if needed\u001b[22m\n\u001b[2m    - done scrolling\u001b[22m\n\u001b[2m    - performing click action\u001b[22m\n\u001b[2m    - click action done\u001b[22m\n\u001b[2m    - waiting for scheduled navigations to finish\u001b[22m\n",
    log: ["  - waiting for getByTestId('nav')","    - locator resolved to <button id=\"nav\" data-testid=\"nav\">Nav</button>","  - attempting click action","    - waiting for element to be visible, enabled and stable","    - element is visible, enabled and stable","    - scrolling into view if needed","    - done scrolling","    - performing click action","    - click action done","    - waiting for scheduled navigations to finish"],
  },
}
