// jsdom has no ResizeObserver and lays nothing out. This one records what each observer watches, and a test says
// "the sizes changed" for it (fire), which calls the observers that watch anything, as the browser would.

export interface FakeResizeObservers {
  /** Call every observer that watches an element: a size changed. */
  fire: () => void
  /** The elements any observer watches now. */
  watched: () => Element[]
  /** How many observers watch something now. */
  live: () => number
  /** Put the global back. */
  restore: () => void
}

export function fakeResizeObservers(): FakeResizeObservers {
  const all = new Set<Fake>()
  class Fake {
    readonly targets = new Set<Element>()
    constructor(private readonly cb: ResizeObserverCallback) { all.add(this) }
    observe(target: Element): void { this.targets.add(target) }
    unobserve(target: Element): void { this.targets.delete(target) }
    disconnect(): void { this.targets.clear() }
    run(): void { if (this.targets.size > 0) this.cb([], this as unknown as ResizeObserver) }
  }
  const host = globalThis as { ResizeObserver?: unknown }
  const before = host.ResizeObserver
  host.ResizeObserver = Fake
  return {
    fire: () => { for (const o of [...all]) o.run() },
    watched: () => [...all].flatMap((o) => [...o.targets]),
    live: () => [...all].filter((o) => o.targets.size > 0).length,
    restore: () => { if (before === undefined) delete host.ResizeObserver; else host.ResizeObserver = before },
  }
}
