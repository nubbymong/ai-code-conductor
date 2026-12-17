// @vitest-environment jsdom
/**
 * The Advanced Orchestration Preview, as a person walks it (2.1.3-beta.39). The
 * eight chapters of the round 5 build's own tests, ported to the app's harness:
 * createRoot and act from react, and dom.ts's role and text queries in place of
 * Testing Library. The pane draws mock data only; every case below is the build's
 * own proof that the walk holds together, not a new claim.
 */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { allByRole, allByText, byRole, byText, cleanup, click as clickEl, keyDown, mount } from './dom'

const { OrchestrationPreview } = await import('../../../../src/renderer/components/orchestration-preview/OrchestrationPreview')

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const render = () => mount(<OrchestrationPreview />)
const button = (name: RegExp) => allByRole(document.body, 'button', { name })[0]
const click = (name: RegExp) => clickEl(button(name))
const aside = () => byRole(document.body, 'complementary')
const current = () => document.querySelector('[aria-current="step"]')?.textContent

describe('the walkthrough', () => {
  it('the opening board explains how the lead orchestrates people and sessions', () => {
    render()
    expect(allByRole(document.body, 'slider')).toHaveLength(0)
    expect(document.body.textContent).not.toMatch(/exposure|nebula|orion|telescope/i)
    for (const name of ['Maya', 'Leo', 'Jess']) expect(button(new RegExp('^Person · ' + name))).toBeTruthy()
    click(/^Shared project board/)
    expect(byText(aside(), 'Planner')).toBeTruthy()
    expect(byText(aside(), 'Coordinator')).toBeTruthy()
    click(/^Close details/)
    click(/^Approval rule/)
    expect(byText(aside(), 'Jess Patel')).toBeTruthy()
    expect(current()).toContain('Plan')
  })

  it('preparation and execution are distinct and the first blocker is traceable', () => {
    render()
    click(/3.*Assignments/)
    expect(document.body.textContent).toContain('5 planned sessions')
    expect(document.body.textContent).not.toMatch(/checks passed|Waiting on Jess/)
    click(/^Next/)
    expect(current()).toContain('First gate')
    click(/^Waiting on 1.1/)
    expect(byText(aside(), 'Waiting on Jess')).toBeTruthy()
    click(/^Next/)
    expect(current()).toContain('Parallel work')
    expect(button(/^Session · Builder · API/).textContent).toContain('Working')
    click(/^Previous$/)
    expect(button(/^Session · Builder · API/).textContent).toContain('Waiting')
  })

  it('the guide waits at both ends and each chapter is independently selectable', () => {
    vi.useFakeTimers()
    render()
    expect(current()).toContain('Plan')
    expect((button(/^Previous$/) as HTMLButtonElement).disabled).toBe(true)
    expect(document.body.textContent).not.toMatch(/replay|sandbox/i)
    act(() => { vi.advanceTimersByTime(300000) })
    expect(current()).toContain('Plan')
    click(/^Next/)
    expect(current()).toContain('Machines')
    click(/^Previous$/)
    expect(current()).toContain('Plan')
    click(/8.*Mission control/)
    act(() => { vi.advanceTimersByTime(300000) })
    expect(current()).toContain('Mission control')
    click(/^Start again/)
    expect(current()).toContain('Plan')
  })

  it('inspectors are separate from the guided path and keep keyboard focus', () => {
    render()
    click(/3.*Assignments/)
    const session = button(/^Session · Builder · API/)
    session.focus()
    clickEl(session)
    expect(byText(aside(), 'GPT-6.3-Astra')).toBeTruthy()
    clickEl(byRole(aside(), 'button', { name: /Leo’s Mac/ }))
    expect(byText(aside(), 'Remote helper')).toBeTruthy()
    click(/^Back$/)
    expect(byText(aside(), 'GPT-6.3-Astra')).toBeTruthy()
    keyDown(document.activeElement!, 'Escape')
    expect(document.activeElement).toBe(session)
    expect(current()).toContain('Assignments')
    click(/^Person · Maya Chen/)
    expect(byText(aside(), 'Weekly usage by account')).toBeTruthy()
    click(/^Next/)
    expect(current()).toContain('First gate')
    expect(allByRole(document.body, 'button', { name: 'Close details' })).toHaveLength(0)
  })

  it('the verification step separates the runner from the human gate', () => {
    render()
    click(/7.*Verification/)
    click(/^Hosted CI runner/)
    expect(byText(aside(), '9 checks passed')).toBeTruthy()
    click(/^Close details/)
    click(/^Person · Jess Patel/)
    expect(byText(aside(), 'Approvals waiting')).toBeTruthy()
    clickEl(byRole(aside(), 'button', { name: /Dashboard/ }))
    expect(byText(aside(), 'Waiting on Jess')).toBeTruthy()
    click(/^Next/)
    expect(current()).toContain('Mission control')
  })

  it('the approval path explains roles before assignments and offers both Builders afterwards', () => {
    render()
    const path = () => byRole(document.body, 'navigation', { name: 'Change approval path' })
    clickEl(byRole(path(), 'button', { name: 'Builder' }))
    expect(byRole(aside(), 'heading', { name: 'Role' })).toBeTruthy()
    expect(allByText(aside(), 'Account')).toHaveLength(0)
    click(/3.*Assignments/)
    clickEl(byRole(path(), 'button', { name: 'Builder' }))
    expect(byText(aside(), 'Builder · Web')).toBeTruthy()
    expect(byText(aside(), 'Builder · API')).toBeTruthy()
    clickEl(byRole(aside(), 'button', { name: /Builder · API/ }))
    expect(byText(aside(), 'Changed by Leo')).toBeTruthy()
  })

  it('the waiting Builder exposes the blocker and the released Builder shows receipt', () => {
    render()
    click(/4.*First gate/)
    click(/^Session · Builder · API/)
    clickEl(byRole(aside(), 'button', { name: /Approved data format/ }))
    expect(byText(aside(), 'Waiting on Jess')).toBeTruthy()
    expect(allByText(aside(), 'Acknowledged')).toHaveLength(0)
    click(/^Next/)
    click(/^Session · Builder · API/)
    clickEl(byRole(aside(), 'button', { name: /Approved data format/ }))
    expect(byText(aside(), '09:18')).toBeTruthy()
    expect(byText(aside(), '09:19')).toBeTruthy()
  })

  it('opening the Coordinator explains how it delegated work and what is still held', () => {
    render()
    click(/3.*Assignments/)
    click(/^Coordinator/)
    expect(byText(aside(), 'Builder · Web')).toBeTruthy()
    expect(byText(aside(), 'Builder · API')).toBeTruthy()
    expect(byText(aside(), 'Requires task 1.1')).toBeTruthy()
    click(/^Next/)
    click(/^Coordinator/)
    expect(byText(aside(), 'Waiting on Jess')).toBeTruthy()
    click(/^Next/)
    click(/^Coordinator/)
    expect(byText(aside(), 'Acknowledged')).toBeTruthy()
    click(/8.*Mission control/)
    click(/^Coordinator/)
    clickEl(byRole(aside(), 'button', { name: /Integration test/ }))
    expect(byText(aside(), 'Waiting on 2.1')).toBeTruthy()
  })

  it('a task names the current assignment when a linked session has moved on', () => {
    render()
    const linked = (name: RegExp) => byRole(aside(), 'button', { name })
    click(/4.*First gate/)
    click(/^Task 1.1/)
    expect(linked(/Builder · Web/).textContent).toContain('Now on task 2.2')
    click(/6.*Handoffs/)
    click(/^Task 1.1/)
    expect(linked(/Reviewer/).textContent).toContain('Now on task 2.2')
    expect(linked(/Builder · Web/).textContent).toContain('Last task 2.2')
    expect(linked(/Verifier/).textContent).toContain('Office Linux')
  })

  it('assignments, capacity and CI evidence open the same named inspector', () => {
    render()
    expect(button(/^Next · Machines$/)).toBeTruthy()
    click(/2.*Machines/)
    expect(document.querySelectorAll('.nc-board .nc-usage')).toHaveLength(4)
    expect(document.querySelector('.nc-devices')!.textContent).toContain('SSH · same network')
    click(/^Person · Maya/)
    expect(document.querySelectorAll('aside .nc-usage')).toHaveLength(2)
    click(/3.*Assignments/)
    expect(button(/^Session · Reviewer/).textContent).toContain('Accepted by Jess')
    expect(button(/^Session · Builder · API/).textContent).toContain('Accepted by Leo')
    click(/7.*Verification/)
    const tool = byRole(document.querySelector<HTMLElement>('.nc-board')!, 'button', { name: /Hosted CI runner/ })
    expect(tool.getAttribute('aria-controls')).toBe(aside().id)
    expect(tool.getAttribute('aria-expanded')).toBe('false')
    clickEl(tool)
    expect(tool.getAttribute('aria-expanded')).toBe('true')
    expect(allByText(aside(), 'Account')).toHaveLength(0)
    click(/^Session · Verifier/)
    expect(byText(aside(), 'Checks run by')).toBeTruthy()
    click(/6.*Handoffs/)
    click(/^Messages$/)
    expect(allByText(aside(), /09:30/).length).toBeGreaterThan(0)
  })
})
