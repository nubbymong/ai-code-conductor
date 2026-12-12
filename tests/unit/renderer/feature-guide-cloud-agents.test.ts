// @vitest-environment jsdom
/**
 * [host] Cloud agents is retired in 2.1.3 and replaced in 2.2 with new
 * features. The Cloud Agents card the Feature Guide gained on the owner's
 * 2026-10-04 answer went with it: no card is shown for it, whether Claude
 * Code, Codex or both are in use, and no card says how to start an agent.
 */
import { describe, it, expect } from 'vitest'
import { trainingSteps, stepsForAssistants, type TrainingStep } from '../../../src/renderer/training-steps'

/** Every line a card can show, its Codex-alone wording included. */
const lines = (s: TrainingStep): string[] => {
  const alone = s.withoutClaude
  return [
    s.title, s.summary ?? '', ...(s.highlights ?? []), ...s.bullets, ...(s.howToTrigger ?? []).map((h) => `${h.label}: ${h.value}`), s.proTip ?? '',
    alone?.summary ?? '', ...(alone?.highlights ?? []), ...(alone?.bullets ?? []), ...(alone?.howToTrigger ?? []).map((h) => `${h.label}: ${h.value}`), alone?.proTip ?? '',
  ].filter(Boolean)
}

describe('the Feature Guide once cloud agents is retired', () => {
  it('[host] has no Cloud Agents card, whichever assistants are in use', () => {
    expect(trainingSteps.filter((s) => s.id === 'cloud-agents')).toEqual([])
    for (const only of ['claude', 'codex', null] as const) {
      const shown = stepsForAssistants(trainingSteps, only)
      expect(shown.length, String(only)).toBeGreaterThan(0)
      expect(shown.filter((s) => /cloud agents?/i.test(s.title)).map((s) => s.id), String(only)).toEqual([])
    }
  })

  it('[host] no card says how to start one, or sends anyone to the page', () => {
    const said = trainingSteps.flatMap((s) => lines(s).map((l) => `${s.id}: ${l}`))
    expect(said.length).toBeGreaterThan(0)
    expect(said.filter((l) => /cloud.?agents?|New agent|Dispatch an agent|headless agent/i.test(l))).toEqual([])
  })
})
