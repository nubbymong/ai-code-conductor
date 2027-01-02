// The small reading helpers the Advanced Orchestration Preview's tests share
// (2.1.3-beta.39). The app's tests draw with createRoot and act from react and
// read what they drew; the round 5 build's tests used Testing Library's role and
// text queries, which the app does not have. These are those queries, written
// over the same accessible-name rule (dom-accessibility-api, which Testing
// Library itself reads names with) and nothing else.
import type { ReactElement } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { computeAccessibleName } from 'dom-accessibility-api'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

export interface Mounted {
  container: HTMLDivElement
  root: Root
  unmount: () => void
}

const mounted = new Set<Mounted>()

/** Draws `node` into a fresh box on the document, inside act. */
export function mount(node: ReactElement): Mounted {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  const m: Mounted = {
    container,
    root,
    unmount: () => {
      if (!mounted.delete(m)) return
      act(() => { root.unmount() })
      container.remove()
    },
  }
  mounted.add(m)
  return m
}

/** Takes down everything mount() drew (call it after each test). */
export function cleanup(): void {
  for (const m of [...mounted]) m.unmount()
}

const ROLE_SELECTOR: Readonly<Record<string, string>> = {
  button: 'button,[role="button"]',
  complementary: 'aside,[role="complementary"]',
  navigation: 'nav,[role="navigation"]',
  heading: 'h1,h2,h3,h4,h5,h6,[role="heading"]',
  slider: 'input[type="range"],[role="slider"]',
}

const isHidden = (el: Element): boolean => !!el.closest('[hidden],[aria-hidden="true"]')
const squash = (text: string): string => text.replace(/\s+/g, ' ').trim()
const accessibleName = (el: Element): string => squash(computeAccessibleName(el))
const matches = (value: string, want: string | RegExp): boolean => (typeof want === 'string' ? value === want : want.test(value))

/** Every element of a role in `scope` that is not hidden, in document order, filtered by accessible name. */
export function allByRole(scope: ParentNode, role: string, opts: { name?: string | RegExp } = {}): HTMLElement[] {
  const found = [...scope.querySelectorAll<HTMLElement>(ROLE_SELECTOR[role] ?? `[role="${role}"]`)].filter((el) => !isHidden(el))
  return opts.name === undefined ? found : found.filter((el) => matches(accessibleName(el), opts.name!))
}

/** The one element of a role, by name; throws for none or several, as Testing Library does. */
export function byRole(scope: ParentNode, role: string, opts: { name?: string | RegExp } = {}): HTMLElement {
  const found = allByRole(scope, role, opts)
  if (found.length !== 1) throw new Error(`${found.length} elements with the role ${role}${opts.name === undefined ? '' : ` named ${String(opts.name)}`}`)
  return found[0]
}

/** An element's own text: its text nodes, not its children's. */
const ownText = (el: Element): string => squash([...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join(''))

/** Every element whose own text is `text` (an exact string, or a pattern). */
export function allByText(scope: ParentNode, text: string | RegExp): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>('*')].filter((el) => !['SCRIPT', 'STYLE'].includes(el.tagName) && ownText(el) !== '' && matches(ownText(el), text))
}

/** The one element whose own text is `text`; throws for none or several. */
export function byText(scope: ParentNode, text: string | RegExp): HTMLElement {
  const found = allByText(scope, text)
  if (found.length !== 1) throw new Error(`${found.length} elements with the text ${String(text)}`)
  return found[0]
}

export const click = (el: Element): void => { act(() => { (el as HTMLElement).click() }) }

export const keyDown = (el: Element, key: string): void => {
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })
}

/** Lets pending promises and the layout they leave settle. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}
