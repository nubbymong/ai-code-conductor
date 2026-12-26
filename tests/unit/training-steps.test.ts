import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  trainingSteps,
  type TrainingStep,
} from '../../src/renderer/training-steps'

describe('training-steps', () => {
  describe('trainingSteps array', () => {
    it('has exactly 26 steps', () => {
      // v1.5.12 added dynamic-workflows; permission-tray step removed with the
      // feature; v2-readiness added multi-account + sentinel steps (16 -> 18);
      // v2.0.0 added the ai-usage-meter step (18 -> 19); the Agent Canvas got
      // an entry of its own (19 -> 20) -- the old setup's last page promised the Feature Guide
      // "explains every feature", and it was the one shipped feature missing.
      // Ask Conductor was the next one missing (20 -> 21): it shipped in 2.0 as
      // "Ask Command Center" and was renamed, but never got a card (#372).
      // #443 deprecated the Agent Hub, so its card left (21 -> 20). The 2.1
      // canvas rework's Canvas Explained page got a card (20 -> 21). The second
      // provider (2.1.1) added two surfaces with no card: the Providers and
      // Accounts page, and code review in both directions (21 -> 23). Cloud
      // Agents, without a card since the Agent Hub's left, got one of its own
      // (the owner's 2026-10-04 answer; 23 -> 24). The Machines page
      // (2.1.3-beta.6) got a card of its own (24 -> 25), and so did the
      // Accounts page (2.1.3-beta.27; 25 -> 26).
      // Cloud agents was retired in 2.1.3-beta.37 (replaced in 2.2), and its
      // card left with it (26 -> 25). The Orchestration preview page that took
      // its place on the rail got one in 2.1.3-beta.39 (25 -> 26).
      expect(trainingSteps).toHaveLength(26)
    })

    it('every step has required fields', () => {
      for (const step of trainingSteps) {
        expect(step.id).toBeTruthy()
        expect(step.title).toBeTruthy()
        // Prerelease suffixes are legal since canvas-explained shipped on the
        // rc.10 line; compareVersions ignores the suffix, so '2.1.0-rc.10'
        // ranks as 2.1.0 where versions are compared.
        expect(step.sinceVersion).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/)
        expect(step.bullets.length).toBeGreaterThan(0)
        expect(step.screenshotFilename).toMatch(/\.jpg$/)
      }
    })

    it('has unique step ids', () => {
      const ids = trainingSteps.map((s) => s.id)
      expect(new Set(ids).size).toBe(ids.length)
    })

    it('original steps have unique screenshot filenames', () => {
      const originalSteps = trainingSteps.filter(s => s.sinceVersion === '1.0.0')
      const filenames = originalSteps.map((s) => s.screenshotFilename)
      expect(new Set(filenames).size).toBe(filenames.length)
    })

    it('steps are in logical order starting with session-options and ending with github-sidebar', () => {
      expect(trainingSteps[0].id).toBe('session-options')
      expect(trainingSteps[trainingSteps.length - 1].id).toBe('github-sidebar')
    })
  })

  describe('the Ask Conductor entry (#372)', () => {
    // Fail loudly on a missing step rather than letting a non-null assertion
    // throw an opaque TypeError three lines later.
    const ask = (): TrainingStep => {
      const step = trainingSteps.find((s) => s.id === 'ask-conductor')
      if (!step) throw new Error('no trainingSteps entry with id "ask-conductor" (#372)')
      return step
    }

    it('exists, so the Feature Guide covers the help surface itself', () => {
      // Asserted against the id list rather than through ask(), which finds BY
      // id and so could only ever agree with itself.
      expect(trainingSteps.map((s) => s.id)).toContain('ask-conductor')
    })

    it('is filed under its current name, never the retired 2.0 one', () => {
      const step = ask()
      expect(step.title).toBe('Ask Conductor')
      // It shipped as "Ask Command Center". The card is user-facing copy about
      // what the feature is TODAY, so the old name must not leak into it.
      // Every user-facing string on the card, howToTrigger labels and values
      // included -- those render in the card's right column.
      const copy = [
        step.title,
        step.summary ?? '',
        step.proTip ?? '',
        ...step.bullets,
        ...(step.highlights ?? []),
        ...(step.howToTrigger ?? []).flatMap((t) => [t.label, t.value]),
      ].join(' ')
      expect(copy).not.toContain('Ask Command Center')
      expect(copy).not.toContain('Command Center')
    })

    it('uses the hero layout and names a screenshot asset', () => {
      const step = ask()
      // `summary` is what switches FeatureGuidePage to the hero layout; without
      // it the card silently falls back to the flat bullet list.
      expect(step.summary).toBeTruthy()
      expect(step.highlights?.length).toBeGreaterThan(0)
      expect(step.howToTrigger?.length).toBeGreaterThan(0)
      // Only the shape is asserted here; that the file actually exists on disk
      // is covered for every step by training-screenshots-exist.test.ts.
      expect(step.screenshotFilename).toMatch(/\.jpg$/)
    })

  })

  // 2.1.3-beta.18 release smoke (card-machines): the Machines card named the
  // switches for plain terminals and for sessions, but not the third one, so
  // how to turn the remote sessions preview on was not there. The row names
  // the switch by the label Settings shows, read here from SettingsPage.tsx,
  // and by where it is (General, its Terminal section). (The recheck of
  // 69fd3ead: the row ended "(Windows)" where Settings shows "(Linux,
  // preview)"; 2.1.3-beta.29 added the Mac to the label.) From 2.1.3-beta.30
  // (screen S1) the switch shows on every system and its
  // label names no host system, so the row no longer starts "On Windows:".
  // 2.1.3-beta.38 (the remote cutover, ADR-046): the switch is gone, so the
  // card names none, and Settings shows no such row.
  describe('the Machines card names no remote sessions switch', () => {
    it('has no Remote row, and Settings shows no remote sessions switch', () => {
      const card = trainingSteps.find((s) => s.id === 'machines')
      if (!card) throw new Error('no trainingSteps entry with id "machines"')
      expect((card.howToTrigger ?? []).find((t) => t.label === 'Remote')).toBeUndefined()
      expect(JSON.stringify(card)).not.toContain('Remote sessions through the session helper')
      const page = readFileSync(resolve(__dirname, '../../src/renderer/components/SettingsPage.tsx'), 'utf8')
      expect(page).not.toContain('data-testid="setting-remote-sessions-helper"')
      expect(page).not.toContain('remoteSessionsThroughHelper')
    })
  })

})
