// Kite's figures part: where its made-up program writes what each turn used, and how a line of that is read. One JSON
// line a turn, in a file for each flight, in the folder of each of its accounts, and under the home folder for this
// computer's own sign-in. Not part of the app: a test lists it beside the app's own (providers/compose-figures.ts).
import type { ProviderId } from '../../../src/shared/providers'
import type { FiguresPart } from '../../../src/main/providers/parts/figures'
import type { TkEvent } from '../../../src/main/tokenomics/tk-types'

const ID = 'kite' as ProviderId

/** One turn's line as Kite writes it; null for any other line. */
function lineOf(line: string): { flight: string; turn: number; at: string; model: string; cwd: string; used: { in: number; out: number; held: number } } | null {
  try {
    const value = JSON.parse(line)
    return value && typeof value.flight === 'string' && value.used ? value : null
  } catch {
    return null
  }
}

export const KITE_FIGURES: FiguresPart = Object.freeze<FiguresPart>({
  id: ID,
  home: ['.kite', 'flights'],
  files: { startsWith: 'flight-', endsWith: '.log' },
  owner: 'folder',
  reader: {
    by: 'line',
    folderOf: (line) => lineOf(line)?.cwd ?? null,
    turnOf: (line): TkEvent | null => {
      const t = lineOf(line)
      if (!t) return null
      return {
        dedupKey: `k:${t.flight}:${t.turn}`, sessionId: t.flight, provider: ID, model: t.model, priceModel: t.model,
        ts: Date.parse(t.at), cwd: t.cwd, inTok: t.used.in, outTok: t.used.out, cacheReadTok: t.used.held, cacheCreateTok: 0,
      }
    },
  },
})
