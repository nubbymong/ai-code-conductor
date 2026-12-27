/**
 * Pictures of the pages after an update and of a machine not set up
 * (2.1.3-beta.45): each at the three sizes of the approved drawing, light and
 * dark, the theme set as a person sets it (the app's setting follows the
 * system, and the system's colour scheme is changed). Used by
 * update-flow.spec.ts and remote-app-machine.spec.ts E24, whose seeds set the
 * setting to follow the system.
 */
import { expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'

export const SHOT_SIZES = [{ width: 1100, height: 700 }, { width: 1280, height: 720 }, { width: 1500, height: 940 }] as const
const THEMES = ['light', 'dark'] as const

const twoFrames = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

/** Nothing on the page is still changing: every transition, and every animation that ends, has ended. */
export const settled = async (page: Page): Promise<void> => {
  await twoFrames(page)
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity))
}

/** The page in the theme given, once the app has it, every picture in it has arrived and its colours have changed. */
async function inTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.emulateMedia({ colorScheme: theme })
  await expect(page.locator(`html[data-theme="${theme}"]`)).toHaveCount(1)
  await page.waitForFunction(() => [...document.images].every((i) => i.complete))
  await settled(page)
}

/** What stands now, at each size in each theme, as `<name>-<width>x<height>-<theme>.png`; the window is left dark at its own size. */
export async function shootSizes(page: Page, dir: string, name: string): Promise<void> {
  fs.mkdirSync(dir, { recursive: true })
  const own = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  for (const size of SHOT_SIZES) {
    await page.setViewportSize(size)
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(size.width)
    for (const theme of THEMES) {
      // The pointer is off every control, so no picture shows one hovered.
      await page.mouse.move(1, 1)
      await inTheme(page, theme)
      await page.screenshot({ path: path.join(dir, `${name}-${size.width}x${size.height}-${theme}.png`) })
    }
  }
  await page.setViewportSize(own)
  await page.emulateMedia({ colorScheme: 'dark' })
}

/** A state that passes by itself: the window as it is, in both themes, with no wait beyond the drawing of it and the change of its colours. */
export async function shootNow(page: Page, dir: string, name: string): Promise<void> {
  fs.mkdirSync(dir, { recursive: true })
  const size = await page.evaluate(() => `${window.innerWidth}x${window.innerHeight}`)
  for (const theme of THEMES) {
    await inTheme(page, theme)
    await page.screenshot({ path: path.join(dir, `${name}-${size}-${theme}.png`) })
  }
  await page.emulateMedia({ colorScheme: 'dark' })
}
