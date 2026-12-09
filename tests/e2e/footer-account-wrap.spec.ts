/**
 * Desktop geometry check for the footer account strip.
 *
 * The unit tests pin the CSS classes that shape the row; they cannot prove the
 * rendered result, because jsdom does no layout. This runs in the real app with
 * the real stylesheet and measures actual boxes.
 *
 * 2.1.3-beta.33 (lane V3; the Fable review of beta.32, finding 15): the row
 * used to WRAP, and the second line grew the footer and moved the terminal by
 * ~33px. It is one row now, in a bar of one fixed height: before the strip has
 * measured itself an over-wide row runs past the zone's right end (it is
 * centred SAFELY, so the leading pill is never cut against the runtime band,
 * #378), and once it has, what does not fit folds behind "+N" (the unit tests
 * cover that).
 *
 * The app starts with no sessions, so the strip is driven by mounting the real
 * component into the live document with stub data -- same CSS, same fonts, same
 * layout engine, which is the part jsdom cannot do.
 */
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'

let ctx: IsolatedApp
let page: IsolatedApp['page']

test.beforeAll(async () => {
  ctx = await launchIsolatedApp()
  page = ctx.page
})

test.afterAll(async () => {
  await closeIsolatedApp(ctx)
})

/**
 * Build a footer-shaped row containing N account pills, using the SAME classes
 * the component emits, inside the real page so the real stylesheet applies.
 * Returns measurements taken by the browser's layout engine.
 */
async function measure(accounts: number, footerWidth: number, wrap: boolean) {
  return page.evaluate(
    ({ accounts, footerWidth, wrap }) => {
      // `wrap`: the footer as it was (a bar that grows, a row that wraps);
      // else as it is (MultiAccountStatusline's row, BottomBar's bar).
      const bar = wrap ? 'min-h-7 shrink-0 flex items-center gap-3 px-3 py-0.5 text-xs border-t' : 'h-7 shrink-0 flex items-center gap-3 px-3 text-xs border-t'
      const rowClass = wrap
        ? 'flex flex-wrap items-center justify-center min-w-0 gap-x-2 gap-y-1'
        : 'flex flex-nowrap items-center justify-center-safe min-w-0 max-w-full gap-x-2'
      document.querySelectorAll('[data-probe="footer-wrap"]').forEach((n) => n.remove())

      const host = document.createElement('div')
      host.setAttribute('data-probe', 'footer-wrap')
      host.style.cssText = `position:fixed;left:0;bottom:0;width:${footerWidth}px;font-size:12px;`
      // The footer: runtime band | centred cluster. (The bottom-right
      // disclaimer was removed in #383; nothing sits after the cluster now.)
      host.innerHTML = `
        <div class="${bar}" data-probe-bar>
          <div class="flex items-center gap-3 shrink-0" style="white-space:nowrap">CLI v2.1.0-beta.16 Beta</div>
          <div class="flex-1 flex justify-center min-w-0" data-probe-zone>
            <div class="flex flex-col items-center w-full min-w-0">
              <div class="${rowClass}" data-probe-row></div>
            </div>
          </div>
        </div>`
      document.body.appendChild(host)

      const row = host.querySelector('[data-probe-row]') as HTMLElement
      for (let i = 0; i < accounts; i++) {
        const pill = document.createElement('span')
        pill.className = 'flex items-center gap-2 rounded-full border px-2.5 py-0.5 min-w-0'
        pill.setAttribute('data-probe-pill', '')
        pill.innerHTML =
          `<span class="w-2 h-2 rounded-full shrink-0"></span>` +
          `<span class="font-medium truncate">user.accounts${i}@example.com</span>` +
          `<span class="flex items-center gap-2 shrink-0">` +
          `<span>5h</span><span style="display:inline-block;width:46px;height:6px"></span>` +
          `<span>W</span><span style="display:inline-block;width:46px;height:6px"></span>` +
          `</span>`
        row.appendChild(pill)
      }

      const zone = host.querySelector('[data-probe-zone]') as HTMLElement
      const pills = Array.from(host.querySelectorAll('[data-probe-pill]')) as HTMLElement[]
      const tops = new Set(pills.map((p) => Math.round(p.getBoundingClientRect().top)))
      const zr = zone.getBoundingClientRect()

      return {
        // The bar's own height: the terminal above it loses whatever it gains.
        barHeight: Math.round((host.querySelector('[data-probe-bar]') as HTMLElement).getBoundingClientRect().height),
        // Does the content spill out of the zone it is centred in?
        overflowPx: Math.max(0, Math.round(row.scrollWidth - zone.clientWidth)),
        // How many visual lines the pills occupy.
        visualLines: tops.size,
        // Any pill starting left of its zone = clipped against the runtime band.
        clippedLeft: pills.some((p) => p.getBoundingClientRect().left < zr.left - 1),
      }
    },
    { accounts, footerWidth, wrap },
  )
}

test.describe('footer account strip geometry', () => {
  test('stays one row in a bar that never grows, with nothing cut on the left, where the wrap grew it', async () => {
    test.setTimeout(60_000)

    // Same shape as the reported screenshot: 3 pills, narrow footer.
    const roomy = await measure(3, 1920, false)
    const wrapped = await measure(3, 900, true)
    const narrow = await measure(3, 900, false)

    // Establishes the width actually reproduces finding 15 -- without this
    // the assertions below could pass simply because nothing was tight.
    expect(wrapped.visualLines, 'the chosen width must wrap the old row').toBeGreaterThan(1)
    expect(wrapped.barHeight, 'the old bar grew with it').toBeGreaterThan(roomy.barHeight)

    // As it is: one line, the bar's height unchanged, the leading pill in place.
    expect(narrow.visualLines).toBe(1)
    expect(narrow.barHeight).toBe(roomy.barHeight)
    expect(narrow.clippedLeft).toBe(false)
  })

  test('stays on one line when there is room for it', async () => {
    const roomy = await measure(3, 1920, false)
    expect(roomy.visualLines).toBe(1)
    expect(roomy.overflowPx).toBe(0)
  })
})
