/** The hours figure of a Switch row (SwitchRows.tsx ResetHours): its number and
 *  its unit are the two spans of the span inside the wrapper, found by place and
 *  not by their Tailwind classes; a dash (one span) is left as it is. The
 *  Sentinel overlay test pins both against the real ResetHours. */
export const SEN_HOURS_NUMBER = '[data-sen-hours] > span > span:first-child:not(:last-child)'
export const SEN_HOURS_UNIT = '[data-sen-hours] > span > span:last-child:not(:first-child)'

/**
 * 2.1.3-beta.36 (lane SVS): the Sentinel overlay's own look, from the
 * approved Services and Sentinel v4 (canvas 2db7e0ab91292cecba6c3577), over
 * the Services frame (services/servicesCss.ts, drawn first). Every rule is
 * under .svc-panel.sen-panel, so nothing here reaches another surface; the
 * design's motion tokens are the frame's (220 ms on its one curve; at once
 * under reduced motion, as the frame's own rule says).
 */
export const SENTINEL_CSS = `
.svc-panel.sen-panel { --sen-half: 110ms; }
.svc-panel.sen-panel .sen-title { flex: none; padding-left: 2px; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--text-primary); }
.svc-panel.sen-panel .svc-head .svc-act { transition: background-color var(--svc-motion) var(--svc-ease), border-color var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease); }
.svc-panel.sen-panel .svc-head .svc-act[aria-busy="true"] { opacity: .45; pointer-events: none; }

/* A row's one pill is its result, never a word of progress; checking only while it runs. */
.svc-panel.sen-panel .svc-st[data-tone="warn"] { --tone: var(--status-warning); }
.svc-panel.sen-panel .svc-st[data-tone="high"] { --tone: var(--status-danger); }
.svc-panel.sen-panel .svc-st[data-tone="info"] { --tone: var(--status-info); }
.svc-panel.sen-panel .svc-st[data-tone="void"] { --tone: var(--text-muted); }
.svc-panel.sen-panel .svc-st[data-tone="void"] .svc-dot { background-color: transparent; box-shadow: inset 0 0 0 1.5px var(--tone); }
.svc-panel.sen-panel .svc-st[data-tone="busy"] { --tone: var(--color-sky); }

/* One row for each assistant in use: its mark, its name, its version, its result, the chevron. */
.svc-panel.sen-panel .sen-h { cursor: default; }
.svc-panel.sen-panel .sen-h > .svc-line { width: 100%; height: 30px; padding: 0 1px 0 7px; border-radius: 6px; cursor: pointer; }
.svc-panel.sen-panel .sen-h > .svc-line:focus-visible { outline: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: -1px; }
.svc-panel.sen-panel .sen-h .hpill { margin: 0; }
.svc-panel.sen-panel .sen-h > .svc-line .svc-name { flex: 0 1 auto; min-width: 0; }
.svc-panel.sen-panel .sen-ver { flex: none; }
.svc-panel.sen-panel .sen-h > .svc-line .svc-st { margin-left: auto; }
.svc-panel.sen-panel .sen-h > .svc-line .svc-exp { width: 20px; margin-left: -4px; }
.svc-panel.sen-panel .sen-h > .svc-line[aria-expanded="true"] .svc-exp svg { transform: rotate(90deg); }

/* Open, a row shows what stands behind its result: why (when its check could not run), the
   findings (only when there are any), the checks, then the account the check ran on. */
.svc-panel.sen-panel .sen-detail { --use-in: 8px; display: flex; flex-direction: column; gap: 4px; padding: 0 6px 7px; cursor: default; }
.svc-panel.sen-panel .sen-detail > .svc-fold { transition: grid-template-rows var(--svc-motion) var(--svc-ease), margin var(--svc-motion) var(--svc-ease); }
.svc-panel.sen-panel .sen-detail > .svc-fold:not([data-open="true"]) { margin-bottom: -4px; }
.svc-panel.sen-panel .sen-h:not([aria-current="true"]) .sen-detail .svc-fold > * { visibility: hidden; transition: opacity var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel.sen-panel .sen-g-head { display: flex; align-items: baseline; gap: 6px; height: 20px; }
.svc-panel.sen-panel .sen-g-head .svc-use-l { flex: 1; }
.svc-panel.sen-panel .sen-g-n { flex: none; font-variant-numeric: tabular-nums; transition: opacity var(--svc-motion) var(--svc-ease); }
.svc-panel.sen-panel .sen-at { color: color-mix(in srgb, var(--color-lavender) 72%, var(--text-muted)); }

.svc-panel.sen-panel .sen-check { display: grid; grid-template-columns: 50px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; height: 20px; white-space: nowrap; }
.svc-panel.sen-panel .sen-check-n { font-size: 11px; line-height: 18px; font-weight: 500; color: var(--text-secondary); }
.svc-panel.sen-panel .sen-check-f { display: flex; align-items: baseline; gap: 12px; min-width: 0; overflow: hidden; }
.svc-panel.sen-panel .sen-check-f .svc-kv-i { flex: none; }
/* A figure that stands out (a version newer than tested, the version a change came in) is brighter, never a warning. */
.svc-panel.sen-panel .svc-v[data-hot] { color: var(--text-primary); }
.svc-panel.sen-panel .sen-check-f .svc-v { transition: color var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease); }
.svc-panel.sen-panel .sen-check-s { --tone: var(--status-success); display: inline-flex; align-items: center; gap: 5px; font-size: 10px; line-height: 1; font-weight: 600; letter-spacing: .01em; color: color-mix(in srgb, var(--tone) 78%, var(--text-primary)); transition: color var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease); }
.svc-panel.sen-panel .sen-check-s[data-state="warn"] { --tone: var(--status-warning); }
.svc-panel.sen-panel .sen-check-s[data-state="high"] { --tone: var(--status-danger); }
/* After a check that could not run, the head says so where the time stands: the pill's ring, muted. */
.svc-panel.sen-panel .sen-check-s[data-state="void"] { --tone: var(--text-muted); }
.svc-panel.sen-panel .sen-check-s[data-state="void"] .svc-dot { background-color: transparent; box-shadow: inset 0 0 0 1.5px var(--tone); }
.svc-panel.sen-panel .sen-check-s .svc-dot { transition: background-color var(--svc-motion) var(--svc-ease); }

.svc-panel.sen-panel .sen-find { --sev: var(--status-info); transition: opacity var(--svc-motion) var(--svc-ease); }
.svc-panel.sen-panel .sen-find[data-sev="high"] { --sev: var(--status-danger); }
.svc-panel.sen-panel .sen-find[data-sev="warn"] { --sev: var(--status-warning); }
.svc-panel.sen-panel .sen-find-line { display: flex; align-items: center; gap: 8px; height: 26px; }
.svc-panel.sen-panel .sen-sev { flex: none; width: 7px; height: 7px; margin-left: 1px; border-radius: 50%; background: var(--sev); transition: background-color var(--svc-motion) var(--svc-ease), box-shadow var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease); }
.svc-panel.sen-panel .sen-find-n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 18px; font-weight: 600; color: var(--text-primary); cursor: pointer; transition: opacity var(--svc-motion) var(--svc-ease); }
/* Open, a finding's name is read whole: it goes on to more lines, and its line grows to hold them. */
.svc-panel.sen-panel .sen-find[data-open] .sen-find-line { height: auto; min-height: 26px; }
.svc-panel.sen-panel .sen-find[data-open] .sen-find-n { white-space: normal; overflow-wrap: anywhere; padding: 4px 0; }
.svc-panel.sen-panel .sen-find[data-muted] .sen-sev { background: transparent; box-shadow: inset 0 0 0 1.5px var(--text-muted); }
.svc-panel.sen-panel .sen-find[data-muted] .sen-find-n { opacity: .5; }
.svc-panel.sen-panel .sen-quiet { flex: none; display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 6px; font-size: 11px; line-height: 14px; font-weight: 600; color: var(--text-muted); white-space: nowrap; transition: color var(--svc-motion) var(--svc-ease), background-color var(--svc-motion) var(--svc-ease); }
.svc-panel.sen-panel .sen-quiet:hover { color: var(--text-primary); background-color: color-mix(in srgb, var(--text-primary) 10%, transparent); }
.svc-panel.sen-panel .sen-quiet:focus-visible { outline: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: 1px; }
.svc-panel.sen-panel .sen-find .svc-kv { display: flex; flex-wrap: wrap; gap: 0 14px; padding: 0 0 2px 16px; }
.svc-panel.sen-panel .sen-find .svc-kv-i { flex: none; }
/* What was found is read whole: a line longer than its room goes on to a second line. */
.svc-panel.sen-panel .sen-ev { display: flex; align-items: flex-start; gap: 8px; padding: 0 0 5px 16px; }
.svc-panel.sen-panel .sen-ev-t { flex: 1; min-width: 0; padding: 3px 0; white-space: normal; overflow-wrap: anywhere; color: var(--text-secondary); }
.svc-panel.sen-panel .sen-h[data-state="busy"] .sen-find { opacity: .5; pointer-events: none; }

/* The account: the parts of a Switch account row, on one quiet line. */
.svc-panel.sen-panel .sen-acct-line { display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 8px; }
.svc-panel.sen-panel .sen-acct-line .svc-use-l { flex: none; margin-right: 2px; }
.svc-panel.sen-panel .sen-acct-line [data-testid="switch-row-name"] { color: var(--text-secondary) !important; }
.svc-panel.sen-panel .sen-acct-line ${SEN_HOURS_NUMBER} { font-size: 12px; color: var(--text-secondary) !important; }
.svc-panel.sen-panel .sen-acct-line ${SEN_HOURS_UNIT} { font-size: 10px; }
.svc-panel.sen-panel .sen-use { flex: none; display: flex; align-items: center; gap: 8px; }
.svc-panel.sen-panel .sen-detail .svc-why { height: 28px; padding: 0 1px 0 8px; }
.svc-panel.sen-panel .sen-offer { flex: 0 1 auto; min-width: 0; gap: 5px; }
.svc-panel.sen-panel .sen-offer-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--id); }
.svc-panel.sen-panel .sen-offer-n { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.svc-panel.sen-panel[data-running] .sen-offer { opacity: .45; pointer-events: none; }

@media (prefers-reduced-motion: reduce) {
  .svc-panel.sen-panel, .svc-panel.sen-panel * { transition-duration: 0s !important; transition-delay: 0s !important; }
}
`
