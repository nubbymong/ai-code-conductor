// @vitest-environment jsdom
/**
 * The window can still be moved while the Resume sessions window stands (2.1.3-beta.43, #825). The main window has no frame on Windows and Linux,
 * so the title bar is what it is dragged by. The Resume sessions window covers the app, and App makes that app inert, which takes every drag
 * region with it (styles.css). Its twin, the Close dialog, leaves the title bar draggable, and so does this one: App marks the app behind it
 * (data-drag-stays), and there the title bar keeps its drag region and its buttons stay cut out of it. Under every other covering page the
 * app behind still declares nothing.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { regionRules, declaredRegions } from './drag-regions'

/** The app behind as App draws it: display: contents, inert while a page covers the window, the title bar's classes (TitleBar.tsx) inside. */
function behind(marked: boolean): void {
  document.body.innerHTML = `<div inert ${marked ? 'data-drag-stays="true"' : ''}>
    <div class="titlebar-drag" id="bar"><div class="titlebar-no-drag" id="buttons"></div></div>
    <main class="titlebar-no-drag" id="main"></main>
  </div>`
}

const regions = () => declaredRegions(regionRules()).map(({ el, region }) => `${el.id}:${region}`)

beforeEach(() => { document.body.innerHTML = '' })

describe('the drag region while the Resume sessions window stands', () => {
  it('the title bar drags the window, its buttons and the panels are cut out of it', () => {
    behind(true)
    expect(regions()).toEqual(['bar:drag', 'buttons:no-drag', 'main:no-drag'])
  })

  it('under any other covering page the app behind declares no region at all', () => {
    behind(false)
    expect(regions()).toEqual([])
  })

  it('App marks the app behind at the Resume turn, and at no other (App is too large to render here, so its source is read)', () => {
    const app = readFileSync(resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(app).toContain("<div className=\"contents\" inert={appCovered} data-drag-stays={bootGate === 'resume' || undefined} data-testid=\"app-behind\">")
  })
})
