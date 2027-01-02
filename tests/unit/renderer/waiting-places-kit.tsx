// What the render files of the waiting places share (#823, WAIT42 PR 3): a host to draw into, a stand-in
// for window.electronAPI that never answers (so a place that asks main stays in its waiting state), a
// fake clock, and the one check every place in its waiting state must pass.
//
// The registry of the places is waiting-places.test.tsx; each place names the render file that draws it.
import { expect, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ReactElement } from 'react'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export type Form = 'cover' | 'column' | 'edge'

export interface Kit {
  host: HTMLElement
  /** Draws into the page (once more over what was there). */
  draw: (el: ReactElement) => Promise<void>
  /** Moves the fake clock and lets what it ran settle. */
  tick: (ms: number) => Promise<void>
  q: <T extends Element = HTMLElement>(sel: string) => T | null
  /** Takes the page down. */
  end: () => void
}

/** A host and a root on a fake clock: call `end` after each test. */
export function startKit(): Kit {
  vi.useFakeTimers()
  const host = document.createElement('div')
  document.body.appendChild(host)
  let root: Root = createRoot(host)
  return {
    host,
    draw: async (el) => { await act(async () => { root.render(el) }) },
    tick: async (ms) => { await act(async () => { vi.advanceTimersByTime(ms) }) },
    q: (sel) => host.querySelector(sel),
    end: () => {
      act(() => { root.unmount() })
      host.remove()
      vi.useRealTimers()
      vi.restoreAllMocks()
      delete (window as unknown as { electronAPI?: unknown }).electronAPI
      root = null as unknown as Root
    },
  }
}

type Anything = Record<string, unknown>

/**
 * A window.electronAPI where every call to main is asked and never answered, and every subscription
 * (`onSomething`) is taken and does nothing. A place that waits on main stays in its waiting state;
 * what a test needs answered it gives in `answers` (merged by name, deeply).
 */
export function pendingApi(answers: Anything = {}): Anything {
  const make = (path: string, given: unknown): unknown => {
    const fn = function () { /* a function target, so the proxy can be called */ } as unknown as Anything
    return new Proxy(fn, {
      get(_t, key) {
        if (key === 'then' || typeof key === 'symbol') return undefined
        const next = given !== null && typeof given === 'object' ? (given as Anything)[key as string] : undefined
        if (typeof next === 'function' || (next !== null && typeof next === 'object')) return typeof next === 'function' ? next : make(`${path}.${key}`, next)
        if (next !== undefined) return next
        return make(`${path}.${String(key)}`, undefined)
      },
      apply() {
        if (typeof given === 'function') return (given as (...a: unknown[]) => unknown)()
        return /(?:^|\.)(?:on|subscribe|listen)[A-Z]\w*$/.test(path) ? () => undefined : new Promise(() => undefined)
      },
      has: () => true,
    })
  }
  return make('electronAPI', answers) as Anything
}

/** Puts a pending API on the window, with what the test answers. */
export function putApi(answers: Anything = {}): void {
  ;(window as unknown as { electronAPI: unknown }).electronAPI = pendingApi(answers)
  ;(window as unknown as { electronPlatform?: string }).electronPlatform = 'win32'
}

/** What every place in its waiting state shows: the part, in its form, its word, its light, and none of the old looks. */
export function expectPart(host: HTMLElement, form: Form, word: string, testId: string): HTMLElement {
  const el = host.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  expect(el, `the part (${testId})`).not.toBeNull()
  expect(el!.getAttribute('data-wait-form'), `${testId} form`).toBe(form)
  expect(el!.querySelector('.wt-light'), `${testId} light`).not.toBeNull()
  const words = [...el!.querySelectorAll('output')].map((o) => o.textContent)
  expect(words, `${testId} word`).toContain(word)
  expect(host.innerHTML, `${testId} old looks`).not.toMatch(/animate-(?:pulse|spin)|\bskeleton\b|\bshimmer\b/i)
  return el!
}
