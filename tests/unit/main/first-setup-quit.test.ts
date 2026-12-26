// A quit, and the exits that skip the quit teardown, end what the setup left running in a terminal of the app's own:
// an assistant's installer and its first sign-in, each with its whole tree. src/main/index.ts boots the app, so its
// blocks are cut out of the source and run against fakes (tests/helpers/main-index-cut.ts).
import { describe, it, expect } from 'vitest'
import { MAIN_INDEX as INDEX, block, runCut, quitTeardownSource } from '../../helpers/main-index-cut'

describe('the quit teardown', () => {
  it('ends the installer and the sign-in by force at once, and gives every first sign-in up, before the log closes', () => {
    const order: string[] = []
    runCut<() => void>(quitTeardownSource(), {
      stopAssistantRun: (now?: boolean) => { order.push(`installer ${now === true}`) },
      stopSignInTerminals: (now?: boolean) => { order.push(`sign-in terminals ${now === true}`) },
      getAccountsService: () => ({ stopUsageReads: () => {}, stopFirstSignIns: () => { order.push('first sign-ins') } }),
      closeDebugLogger: () => { order.push('log closed') },
    })()

    // The terminals first: one that is given up before its force arrives would end the slow way.
    expect(order).toEqual(['installer true', 'sign-in terminals true', 'first sign-ins', 'log closed'])
  })
})

describe('the exits that skip the quit teardown', () => {
  /** The step index.ts registers for the setup, run against these fakes. */
  const setupStep = (fakes: Record<string, unknown>): void => {
    const step = [...INDEX.matchAll(/onHardExit\(\(\) => \{/g)].map((m) => block(INDEX, m.index)).find((source) => source.includes('stopAssistantRun'))
    expect(step, 'a hard-exit step of the setup').toBeDefined()
    runCut<() => void>(step!.slice('onHardExit('.length), fakes)()
  }

  it('end the installer, the sign-in terminal and a first sign-in run inside the app, then the kills still under way', () => {
    const ended: string[] = []
    setupStep({
      stopAssistantRun: (now?: boolean) => { ended.push(`installer ${now === true}`) },
      stopSignInTerminals: (now?: boolean) => { ended.push(`sign-in terminals ${now === true}`) },
      getAccountsService: () => ({ stopFirstSignIns: () => { ended.push('first sign-ins') } }),
      flushPendingProviderCliKills: () => { ended.push('pending kills') },
    })
    expect(ended).toEqual(['installer true', 'sign-in terminals true', 'first sign-ins', 'pending kills'])
  })

  it('go on to the next where one of those fails', () => {
    const ended: string[] = []
    setupStep({
      stopAssistantRun: () => { throw new Error('nothing to stop') },
      stopSignInTerminals: () => { throw new Error('nothing to stop') },
      getAccountsService: () => ({ stopFirstSignIns: () => { throw new Error('no accounts') } }),
      flushPendingProviderCliKills: () => { ended.push('pending kills') },
    })
    expect(ended).toEqual(['pending kills'])
  })
})

describe('the first sign-in of an assistant', () => {
  it('runs in the terminal main owns, handed to the accounts service at its start', () => {
    expect(INDEX).toMatch(/signInTerminal: \(providerId, command, opts\) => runSignInTerminal\(command, providerId, opts\)/)
    expect(INDEX).toMatch(/import \{[^}]*\brunSignInTerminal\b[^}]*\bstopSignInTerminals\b[^}]*\} from '\.\/assistant-run'/)
  })
})
