// Command buttons v1 (ADR-040, PART 1.5): this computer's home folder, for the
// header of this computer's partner terminal of a session on another machine
// (that partner starts there). The renderer cannot read it, so main answers it
// (app:homeDir). Asked ONCE, on demand: the first time such a header shows,
// and kept for the app's run. Never on a timer.
import { useEffect, useState } from 'react'

let asked: Promise<string | null> | null = null
let known: string | null | undefined

/** The home folder: main's answer, once, kept. Null when main gives none. */
export function homeFolder(): Promise<string | null> {
  if (!asked) {
    const ask = window.electronAPI?.appHomeDir
    asked = (typeof ask === 'function' ? ask() : Promise.resolve(null))
      .then((h) => (known = typeof h === 'string' && h !== '' ? h : null))
      .catch(() => (known = null))
  }
  return asked
}

/** The home folder for a header that shows it (`wanted`), asking main only
 *  then; null until it is known. */
export function useHomeFolder(wanted: boolean): string | null {
  const [home, setHome] = useState<string | null>(known ?? null)
  useEffect(() => {
    if (!wanted) return
    if (known !== undefined) { setHome(known); return }
    let live = true
    void homeFolder().then((h) => { if (live) setHome(h) })
    return () => { live = false }
  }, [wanted])
  return home
}

/** Test-only: forget the answer, so the next header asks again. */
export function _resetHomeFolderForTest(): void {
  asked = null
  known = undefined
}
