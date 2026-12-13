// @vitest-environment jsdom
/**
 * [host] P4.11 (row 54): the Codex "Beta" labels come off in the release where
 * parity lands, the provider chip's pill included (inventory review F-9).
 */
import { describe, it, expect, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { ProviderSegmentedControl } from '../../../src/renderer/components/SessionDialog/ProviderSegmentedControl'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLDivElement | null = null

function render(props: Partial<React.ComponentProps<typeof ProviderSegmentedControl>> = {}): HTMLDivElement {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => {
    root!.render(<ProviderSegmentedControl value="claude" onChange={() => {}} sessionType="local" {...props} />)
  })
  return host
}

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

describe('ProviderSegmentedControl', () => {
  it('[host] the Codex chip carries no Beta pill, picked or not, on or off', () => {
    for (const props of [{}, { value: 'codex' as const }, { codexMasterOff: true }, { sessionType: 'ssh' as const }]) {
      const el = render(props)
      const radios = [...el.querySelectorAll('[role="radio"]')]
      expect(radios.map((r) => r.textContent?.trim())).toEqual(['Claude', 'Codex'])
      expect(el.textContent).not.toMatch(/beta/i)
      act(() => root?.unmount())
      host?.remove()
      root = null
      host = null
    }
  })

  // 2.1.3-beta.25 plan phase 2 (aicc_planning#481): Codex runs over SSH too,
  // through the session helper; only Codex switched off holds its chip back.
  it('offers Codex for an SSH config, and says how it runs there; Codex switched off still holds it back', () => {
    const picked: string[] = []
    const el = render({ sessionType: 'ssh', onChange: (next) => { picked.push(next) } })
    const codex = [...el.querySelectorAll('[role="radio"]')].find((r) => r.textContent?.trim() === 'Codex') as HTMLButtonElement
    expect(codex.disabled).toBe(false)
    act(() => { codex.click() })
    expect(picked).toEqual(['codex'])
    expect(el.textContent).toContain('through the session helper only, on a Codex account signed in on that machine or on its own sign-in')
    // 2.1.3-beta.25 release review: the remote preview is in the Windows app only.
    // 2.1.3-beta.30 (plan section 7, L9): in the app on every system now.
    // 2.1.3-beta.38 (the remote cutover, ADR-045): no remote sessions setting, so no "off by default"; the words below are the cutover's.
    expect(el.textContent).toContain('; a preview).')
    expect(el.textContent).not.toContain('in the app on Windows')
    expect(el.textContent).not.toMatch(/not available for SSH/)
    act(() => root?.unmount())
    host?.remove()
    const off = render({ sessionType: 'ssh', codexMasterOff: true })
    expect(([...off.querySelectorAll('[role="radio"]')].find((r) => r.textContent?.trim() === 'Codex') as HTMLButtonElement).disabled).toBe(true)
  })
})
