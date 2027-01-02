// @vitest-environment jsdom
/**
 * A card's CPU figures are shares of the whole computer, as Task Manager says them: the reports and reads count
 * hundredths of a percent of one processor, added up, and the card divides them by the processors of the machine they
 * were read on. Where a machine says no count (an earlier helper), the figure stays of one processor and its hover says
 * so.
 */
import { describe, it, expect, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import {
  appUsageGroups, cardSum, cpuText, cpuTitle, figuresOf, helperCards, machineUsageGroups, serviceFigures,
} from '../../../src/renderer/components/services/servicesModel'
import { MachineCard, type CardUsageView } from '../../../src/renderer/components/services/MachineCard'
import { HELPER_HEALTH_THIS_COMPUTER, createInitialHealth, type AppUsage, type HelperHealthMachine, type HelperHealthSnapshot, type MachineUsage, type ServiceHealth } from '../../../src/shared/service-health'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const MB = 1024 * 1024
const APP: AppUsage = { at: 1, main: { cpu: 4_000, mem: 377 * MB }, window: { cpu: 50_000, mem: 950 * MB }, gpu: { cpu: 12, mem: 647 * MB }, started: null }
const READ: MachineUsage = { machine: HELPER_HEALTH_THIS_COMPUTER, at: 1, helper: { cpu: 48, mem: 63 * MB }, sessions: [{ session: 'a', cpu: 9_940, mem: 412 * MB }] }

const machine = (over: Partial<HelperHealthMachine> = {}): HelperHealthMachine => ({
  id: HELPER_HEALTH_THIS_COMPUTER, holders: 1, answered: 1, older: 0, held: 1, cpu: 64_000, mem: 7 * MB, up: 600, started: 1, errors: 0,
  version: [0, 7, 1], readAt: 1, history: { cpu: [2_400, 4_800], mem: [1, 2] }, linkedAt: 1, lostAt: null, stoppedReporting: false, ...over,
})

let root: Root | null = null
afterEach(async () => { if (root) await act(async () => { root!.unmount() }); root = null })

describe('a CPU figure', () => {
  it('is a share of the whole computer, two decimals under 1 %', () => {
    expect(cpuText(64_000, 16)).toBe('40.0%')
    expect(cpuText(48, 16)).toBe('0.03%')
    expect(cpuText(1_584, 16)).toBe('0.99%')
    expect(cpuText(1_600, 16)).toBe('1.0%')
    expect(cpuText(0, 16)).toBe('0.00%')
  })

  it('takes its decimals from the number as it is written', () => {
    expect(cpuText(1_594, 16)).toBe('1.0%')
    expect(cpuTitle(9_960, 16)).toBe('1.0 of 16 processors')
  })

  it('and its hover says how many processors it is worth', () => {
    expect(cpuTitle(64_000, 16)).toBe('6.4 of 16 processors')
    expect(cpuTitle(700, 16)).toBe('0.07 of 16 processors')
    expect(cpuTitle(5_000, 1)).toBe('0.50 of 1 processor')
  })

  it('and never that it is worth none', () => {
    expect(cpuTitle(48, 16)).toBe('under 0.01 of 16 processors')
    expect(cpuTitle(0, 16)).toBe('under 0.01 of 16 processors')
    expect(cpuTitle(50, 16)).toBe('0.01 of 16 processors')
  })

  it('and neither goes past the whole computer', () => {
    expect(cpuText(960_000, 48)).toBe('100.0%')
    expect(cpuTitle(960_000, 48)).toBe('48.0 of 48 processors')
  })

  it('with no count of processors it stays of one, as it came, and its hover says so', () => {
    expect(cpuText(64_000)).toBe('640.0%')
    expect(cpuText(30)).toBe('0.3%')
    expect(cpuTitle(64_000)).toBe('of one processor')
  })
})

describe('every line of a machine\'s card', () => {
  it('the sum, the app, the helper, the sessions and the helper\'s report are shares', () => {
    expect(cardSum({ remote: false, running: true, sessions: 1, cpus: 16 }, { app: APP, machine: READ })).toEqual({ cpu: '40.0%', cpuTitle: '6.4 of 16 processors', mem: '2.4 GB', noReport: 0 })
    expect(appUsageGroups(APP, 16)[0].rows.map((r) => [r.name, r.cpu])).toEqual([['App', '33.8%'], ['main', '2.5%'], ['window', '31.3%'], ['GPU', '0.01%']])
    expect(machineUsageGroups(READ, () => null, [], [], 16).flatMap((g) => g.rows.map((r) => [r.name, r.cpu, r.cpuTitle]))).toEqual([
      ['Helper', '0.03%', 'under 0.01 of 16 processors'],
      ['Sessions', '6.2%', '0.99 of 16 processors'],
      ['Session', '6.2%', '0.99 of 16 processors'],
    ])
    expect(figuresOf(machine({ cpus: 16 }), 2)!.cpu).toBe('40.0%')
  })

  it('a service\'s measured CPU too', () => {
    const s: ServiceHealth = { ...createInitialHealth('x', 'X', 'utility-process'), state: 'listening', measured: { cpuPercent: 48, sampledAt: 1_000 } }
    expect(serviceFigures(s, 2_000, 16).find((f) => f.k === 'CPU')).toEqual({ k: 'CPU', v: '3.0%', title: 'Measured CPU, 0.48 of 16 processors' })
    expect(serviceFigures(s, 2_000).find((f) => f.k === 'CPU')).toEqual({ k: 'CPU', v: '48.0%', title: 'Measured CPU, of one processor' })
  })

  it('each card takes its own machine\'s count, this computer and another alike', () => {
    const snap: HelperHealthSnapshot = { capturedAt: 2, since: 0, machines: [machine({ cpus: 16 }), machine({ id: 'dev-a', cpus: 8 }), machine({ id: 'dev-b' })] }
    const view = (did: string) => ({ did, label: did, hostName: did, kind: 'ubuntu', os: 'Ubuntu', arch: 'x86-64', reachable: true, checked: true, inUse: 1, helperVersion: null })
    const cards = helperCards({ helpers: snap, status: null, machines: [view('dev-a'), view('dev-b')] as never })
    expect(cards.map((c) => [c.key, c.cpus, c.report?.cpu])).toEqual([
      [HELPER_HEALTH_THIS_COMPUTER, 16, '40.0%'],
      ['dev-a', 8, '80.0%'],
      ['dev-b', undefined, '640.0%'],
    ])
  })

  it('the card draws each figure with its hover', async () => {
    const [card] = helperCards({ helpers: { capturedAt: 2, since: 0, machines: [machine({ cpus: 16 })] }, status: null, machines: [] })
    const usage: CardUsageView = { at: 1, reading: false, app: APP, report: card.report, groups: [...appUsageGroups(APP, card.cpus), ...machineUsageGroups(READ, () => null, [], [], card.cpus)] }
    const container = document.createElement('div')
    root = createRoot(container)
    await act(async () => {
      root!.render(<MachineCard c={card} slug="this-computer" advanced sum={cardSum(card, { app: APP, machine: READ })} usage={usage} menuOpen={false} busy={false} onAct={() => {}} onMenu={() => {}} />)
    })
    const line = container.querySelector('[data-part="cpu"][title]')!
    expect([line.textContent, line.getAttribute('title')]).toEqual(['40.0% CPU', '6.4 of 16 processors'])
    const cells = [...container.querySelectorAll('[data-cell="cpu"]')]
    expect(cells.length).toBeGreaterThan(5)
    expect(cells.every((c) => /of 16 processors$/.test(c.getAttribute('title') ?? ''))).toBe(true)
  })
})
