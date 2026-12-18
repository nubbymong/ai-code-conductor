/**
 * The width of a meter's fill: the whole percent its figure shows, held to 0 to 100 ("64%"), not the exact share.
 *
 * A bar with a width transition takes the whole percent its figure shows. The exact share (tokens over the level,
 * 64.025, 64.25, 64.4895 ...) changes on every status line, and each change restarts the transition, so while a session
 * works the window lays out and paints the card on every frame; the whole percent changes about once per percent of
 * context, and between those the page has nothing to animate. A share that is not a number is an empty bar.
 */
export function meterWidth(share: number): string {
  if (!Number.isFinite(share)) return '0%'
  return `${Math.round(Math.min(100, Math.max(0, share)))}%`
}
