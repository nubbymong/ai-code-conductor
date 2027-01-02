// Keeps its page while it is drawn: a name typed over the one offered. A part
// drawn only while there is one, not a hook asked with `false`, so a step drawn
// inside the sign-in window never says "nothing held" ahead of the window's own
// hold.
import { usePageKeep } from '../../../stores/paneOcclusionStore'

export function HoldsPage(): null {
  usePageKeep(true)
  return null
}
