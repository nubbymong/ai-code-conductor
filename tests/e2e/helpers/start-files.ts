/**
 * What a built renderer loads at its start: the scripts its index.html names (the entry, anything it preloads, and every module those import
 * outright, never one imported on demand) and its stylesheets, their sizes, and whether code that should load later is in them.
 */
import fs from 'node:fs'
import path from 'node:path'

/** A word each part's code holds and nothing else does. */
export const LATE_MARKERS: Readonly<Record<string, string>> = {
  'the drawing library': 'excalidraw__canvas',
  'the canvas pane': 'canvas-pane-root',
  'the browser pane': 'browser-pane-still',
}

export interface StartFiles {
  scripts: { name: string; bytes: number }[]
  styles: { name: string; bytes: number }[]
  scriptBytes: number
  styleBytes: number
  /** The names in LATE_MARKERS whose word is in a start script. */
  holds: string[]
}

/** `from"./x.js"`, `import"./x.js"` (spaces or none); never `import("./x.js")`. */
const STATIC_IMPORT = /\b(?:from|import)\s*["'](\.{1,2}\/[^"']+\.js)["']/g

export function readStartFiles(rendererDir: string): StartFiles {
  const html = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8')
  const attr = (tag: string, name: string): string | undefined => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1]
  const scripts: string[] = []
  const styles: string[] = []
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/g) ?? []) {
    const rel = attr(tag, 'rel')
    const named = tag.startsWith('<script') ? attr(tag, 'src') : rel === 'modulepreload' || rel === 'stylesheet' ? attr(tag, 'href') : undefined
    if (!named) continue
    ;(rel === 'stylesheet' ? styles : scripts).push(path.join(rendererDir, named))
  }
  const texts = new Map<string, string>()
  for (let i = 0; i < scripts.length; i++) {
    const file = scripts[i]
    const text = fs.readFileSync(file, 'utf8')
    texts.set(file, text)
    for (const found of text.matchAll(STATIC_IMPORT)) {
      const next = path.join(path.dirname(file), found[1])
      if (!scripts.includes(next) && fs.existsSync(next)) scripts.push(next)
    }
  }
  const row = (file: string): { name: string; bytes: number } => ({ name: path.basename(file), bytes: fs.statSync(file).size })
  const scriptRows = scripts.map(row)
  const styleRows = styles.map(row)
  const total = (rows: { bytes: number }[]): number => rows.reduce((sum, r) => sum + r.bytes, 0)
  return {
    scripts: scriptRows,
    styles: styleRows,
    scriptBytes: total(scriptRows),
    styleBytes: total(styleRows),
    holds: Object.entries(LATE_MARKERS).filter(([, word]) => [...texts.values()].some((t) => t.includes(word))).map(([name]) => name),
  }
}
