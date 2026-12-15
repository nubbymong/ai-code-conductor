// @vitest-environment jsdom
//
// useOnChange and useOnChangeLayout (stores/paneOcclusionStore.ts): an effect
// that RESETS, FILLS, FOCUSES or SCROLLS when something changes runs at the
// first set-up and whenever its key changes, and never because a hidden page
// was shown (2.1.3-beta.39, One page tab, PR 1).
//
// Why: under the page host every effect of a hidden page is cleaned up and set
// up again at the show, whatever its deps (tests/unit/renderer/
// activity-probe.test.tsx, fact 1). A plain `useEffect(() => setX(prop), [id])`
// therefore puts back what the user had changed, and a focus effect selects a
// name half typed. This hook is the one answer; every such effect in a page
// uses it (tests/unit/architecture/page-effects-run-once.test.ts keeps it so).
import React, { act, type ReactElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

import { PageHost } from '../../../src/renderer/components/PageHost'
import { useOnChange, useOnChangeLayout } from '../../../src/renderer/stores/paneOcclusionStore'

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const ran = vi.fn()
beforeEach(() => ran.mockClear())

/** One part per hook, so each is proved on its own. */
function Plain({ k, other = 0 }: { k: string; other?: number }) {
  useOnChange(() => ran('effect', k), [k])
  return <span data-other={other} />
}
function Layout({ k }: { k: string }) {
  useOnChangeLayout(() => ran('layout', k), [k])
  return null
}
function Pair({ a, b }: { a: string; b: number }) {
  useOnChange(() => ran('pair', `${a}/${b}`), [a, b])
  return null
}
function Once() {
  useOnChange(() => ran('once'), [])
  return null
}
/** An ask a parent hands down and takes back (a link that names a tab): keyed on its counter. */
function Ask({ tab, n }: { tab: string | null; n: number }) {
  useOnChange(() => ran('ask', tab), [n])
  return null
}

const render = (el: ReactElement | null) => act(async () => { root.render(el) })
const inPage = (el: ReactElement, shown: boolean) => render(<PageHost shown={shown}>{el}</PageHost>)

describe('useOnChange, outside a page', () => {
  it('runs at the first set-up with the key it has', async () => {
    await render(<Plain k="a" />)
    expect(ran.mock.calls).toEqual([['effect', 'a']])
  })

  it('runs again when the key changes, and only then', async () => {
    await render(<Plain k="a" />)
    await render(<Plain k="a" other={1} />)
    expect(ran).toHaveBeenCalledTimes(1)
    await render(<Plain k="b" />)
    expect(ran.mock.calls).toEqual([['effect', 'a'], ['effect', 'b']])
  })

  it('takes a list of keys: any one changing runs it', async () => {
    await render(<Pair a="x" b={1} />)
    await render(<Pair a="x" b={1} />)
    await render(<Pair a="x" b={2} />)
    await render(<Pair a="y" b={2} />)
    expect(ran.mock.calls.map((c) => c[1])).toEqual(['x/1', 'x/2', 'y/2'])
  })

  it('with no keys it runs once for the life of the part', async () => {
    await render(<Once />)
    await render(<Once />)
    expect(ran).toHaveBeenCalledTimes(1)
  })

  it('a part that goes and comes back is a new part: it runs again', async () => {
    await render(<Plain k="a" />)
    await render(null)
    await render(<Plain k="a" />)
    expect(ran).toHaveBeenCalledTimes(2)
  })

  it('the layout form runs before paint, at the first set-up and on a change', async () => {
    await render(<Layout k="a" />)
    await render(<Layout k="a" />)
    await render(<Layout k="b" />)
    expect(ran.mock.calls).toEqual([['layout', 'a'], ['layout', 'b']])
  })
})

describe('useOnChange, in a page that is hidden and shown', () => {
  it('a hide and a show does not run it again', async () => {
    await inPage(<Plain k="a" />, true)
    await inPage(<Plain k="a" />, false)
    await inPage(<Plain k="a" />, true)
    await inPage(<Plain k="a" />, false)
    await inPage(<Plain k="a" />, true)
    expect(ran.mock.calls).toEqual([['effect', 'a']])
  })

  it('the layout form: the same', async () => {
    await inPage(<Layout k="a" />, true)
    await inPage(<Layout k="a" />, false)
    await inPage(<Layout k="a" />, true)
    expect(ran.mock.calls).toEqual([['layout', 'a']])
  })

  it('a key that changed while the page was hidden is taken at the show, once', async () => {
    await inPage(<Plain k="a" />, true)
    await inPage(<Plain k="a" />, false)
    await inPage(<Plain k="b" />, false)
    expect(ran, 'nothing runs on a hidden page').toHaveBeenCalledTimes(1)
    await inPage(<Plain k="b" />, true)
    expect(ran.mock.calls).toEqual([['effect', 'a'], ['effect', 'b']])
    await inPage(<Plain k="b" />, false)
    await inPage(<Plain k="b" />, true)
    expect(ran).toHaveBeenCalledTimes(2)
  })

  // The limit, stated: the hook compares a key with the key of its LAST RUN, and
  // a hidden page runs none, so a key that leaves and comes back while the page
  // is hidden is no change to it. That is right for a value the effect mirrors
  // (the name of the thing shown), and wrong for an ask a parent takes back and
  // hands again with the same value (a link that names a tab): such an ask
  // carries its own identity, a counter or a new object per ask, and is keyed on
  // that (SettingsTabRequest.n in SettingsPage).
  it('a key that leaves and comes back while the page is hidden is no change to it', async () => {
    await inPage(<Plain k="a" />, true)
    await inPage(<Plain k="a" />, false)
    await inPage(<Plain k="b" />, false)
    await inPage(<Plain k="a" />, false)
    await inPage(<Plain k="a" />, true)
    expect(ran.mock.calls).toEqual([['effect', 'a']])
  })

  it('an ask keyed on its counter runs at the show when the same value is asked again, and not for a show with no new ask', async () => {
    await inPage(<Ask tab="github" n={1} />, true)
    await inPage(<Ask tab="github" n={1} />, false)
    await inPage(<Ask tab={null} n={1} />, false)
    await inPage(<Ask tab="github" n={2} />, true)
    expect(ran.mock.calls, 'the same tab, asked again, is a new ask').toEqual([['ask', 'github'], ['ask', 'github']])
    await inPage(<Ask tab="github" n={2} />, false)
    await inPage(<Ask tab={null} n={2} />, false)
    await inPage(<Ask tab={null} n={2} />, true)
    expect(ran, 'a show with no new ask runs nothing').toHaveBeenCalledTimes(2)
  })

  it('a part first drawn while its page is hidden runs at the first show, once', async () => {
    await inPage(<Plain k="a" />, false)
    expect(ran).not.toHaveBeenCalled()
    await inPage(<Plain k="a" />, true)
    await inPage(<Plain k="a" />, false)
    await inPage(<Plain k="a" />, true)
    expect(ran.mock.calls).toEqual([['effect', 'a']])
  })

  it('a key that changes while the page is shown runs it then', async () => {
    await inPage(<Plain k="a" />, true)
    await inPage(<Plain k="b" />, true)
    await inPage(<Plain k="c" />, true)
    expect(ran.mock.calls.map((c) => c[1])).toEqual(['a', 'b', 'c'])
  })

  it('the page closing and opening again starts over', async () => {
    await inPage(<Plain k="a" />, true)
    await render(null)
    await inPage(<Plain k="a" />, true)
    expect(ran).toHaveBeenCalledTimes(2)
  })
})
