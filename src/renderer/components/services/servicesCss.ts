/**
 * 2.1.3-beta.32 (plan v3.3 lane L17 step L17.2, planning #552): the Services
 * overlay's look, from the approved mockup Services v3 (canvas
 * 3a630ec365a28249cda4d8c6, R3; with its R1 and R2 notes: less grey, colour
 * on the states, the charts and the times). Every rule is under .svc-panel,
 * so nothing here reaches another surface.
 *
 * Motion (L1's rule, src/renderer/lib/windowMotion.ts): changes of state are
 * transitions only, 220 ms on one curve; an item's light comes on and goes
 * off in 300 ms. Nothing here loops and nothing here is an animation, so
 * nothing draws while the panel stands still. Reduced motion: every change
 * is at once.
 *
 * 2.1.3-beta.36 (lane SVB), the approved Services and Sentinel v4 (canvas
 * 2db7e0ab91292cecba6c3577): the panel stands 8px under the title bar; the
 * sections scroll under the head, fading while more is below; Advanced's
 * usage chevrons and the reads they open (one group a block, with its own
 * CPU and memory); a state pill's dot and word in their own wrapper; the
 * note's text cut with an ellipsis.
 */
export const SERVICES_CSS = `
.svc-panel {
  --svc-w: 380px; --svc-wide: 692px; --svc-a: calc(var(--svc-w) - 26px);
  --svc-motion: 220ms; --svc-light: 300ms; --svc-ease: cubic-bezier(0.2, 0, 0, 1);
  --card-surface: color-mix(in srgb, var(--surface-raised) 45%, var(--surface-panel));
  --card-surface-hover: color-mix(in srgb, var(--surface-raised) 74%, var(--surface-panel));
  --card-line: color-mix(in srgb, var(--border-strong) 72%, var(--surface-panel));
  --card-name: color-mix(in srgb, var(--text-primary) 58%, var(--text-secondary));
  --ctl-line: var(--card-line); --ctl-r: 8px;
  --row-lit: color-mix(in srgb, var(--text-primary) 6%, var(--surface-raised));
  /* The frame's own name for the lit colour: --lamp is a registered number (styles.css, the sidebar cards' light), so a colour set on it is dropped and the lit layer below paints nothing. */
  --svc-lamp: var(--text-secondary);
  /* The panel stands 37 px down (the title bar's group ends at 29, then the 8) and ends 12 px clear of the window's foot, as the design's fit() leaves it: 100vh less 49. The sections scroll in what it leaves: its border and padding (26), the head (38), less the 10 the scroll lies over the foot padding (100vh less 103); never under 160 or over 866, as fit() bounds it. */
  --svc-room: max(160px, min(866px, calc(100vh - 103px)));
  position: absolute; top: calc(100% + 8px); z-index: 50;
  width: var(--svc-w); max-height: calc(100vh - 49px); padding: 12px; border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--border-strong) 82%, var(--surface-panel));
  background: var(--surface-panel); color: var(--text-primary);
  box-shadow: var(--highlight-inset), 0 22px 44px -14px rgba(0,0,0,.72), 0 3px 8px rgba(0,0,0,.35);
  overflow: hidden auto; font-size: 12px; line-height: 16px; font-weight: 400; text-align: left; user-select: none;
  transform-origin: calc(100% - 28px) 0;
  transition: width var(--svc-motion) var(--svc-ease), left var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease), transform var(--svc-motion) var(--svc-ease), visibility 0s;
}
.svc-panel[data-view="advanced"] { width: var(--svc-wide); }
.svc-panel[data-open="false"] { opacity: 0; transform: translateY(-4px); visibility: hidden; pointer-events: none; transition: width var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease), transform var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel button { font: inherit; color: inherit; margin: 0; background: none; border: 0; padding: 0; cursor: pointer; text-align: inherit; }
.svc-panel .svc-a { width: var(--svc-a); }
.svc-panel .svc-b { position: absolute; top: 12px; bottom: 12px; left: calc(var(--svc-w) - 2px); width: calc(var(--svc-wide) - var(--svc-w) - 12px); display: flex; flex-direction: column; opacity: 0; visibility: hidden; transition: opacity var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel[data-view="advanced"] .svc-b { opacity: 1; visibility: visible; transition: opacity var(--svc-motion) var(--svc-ease) 70ms, visibility 0s; }
.svc-panel .svc-meta { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10px; line-height: 14px; color: var(--text-muted); }

.svc-panel .svc-head { display: flex; align-items: center; gap: 8px; height: 28px; margin-bottom: 10px; }
.svc-panel .svc-switch { position: relative; flex: none; display: grid; grid-template-columns: 1fr 1fr; width: 176px; height: 30px; padding: 2px; border: 1px solid var(--ctl-line); border-radius: var(--ctl-r); background: var(--surface-sunken); }
.svc-panel .svc-switch::before { content: ''; position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc(50% - 2px); border-radius: 5px; background: var(--surface-raised); box-shadow: inset 0 0 0 1px var(--ctl-line), var(--highlight-inset); transition: transform var(--svc-motion) var(--svc-ease); }
.svc-panel[data-view="advanced"] .svc-switch::before { transform: translateX(100%); }
.svc-panel .svc-seg { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; border-radius: 5px; font-size: 12px; line-height: 16px; font-weight: 600; color: var(--text-muted); transition: color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-seg:hover, .svc-panel .svc-seg[aria-selected="true"] { color: var(--text-primary); }
/* The panel takes focus as it opens (lane V3, finding 14): no ring on the panel itself. */
.svc-panel:focus { outline: none; }
.svc-panel :is(.svc-seg, .svc-dots, .svc-act, .svc-row, .svc-card):focus-visible { outline: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: 1px; }
.svc-panel .svc-note { flex: 1; min-width: 0; display: flex; justify-content: flex-end; }
.svc-panel .svc-note-in { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; height: 22px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--ctl-line); background: var(--card-surface); font-size: 11px; line-height: 14px; color: var(--text-primary); white-space: nowrap; overflow: hidden; opacity: 0; transform: translateY(3px); transition: opacity var(--svc-motion) var(--svc-ease), transform var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-note[data-on] .svc-note-in { opacity: 1; transform: none; }
.svc-panel .svc-note-in[data-tick] { padding: 0 9px 0 7px; }
.svc-panel .svc-note-in svg { flex: none; display: block; width: 10px; height: 10px; color: var(--status-success); }
.svc-panel .svc-note-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.svc-panel .svc-dots { flex: none; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 6px; color: var(--text-muted); transition: color var(--svc-motion) var(--svc-ease), background-color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-dots svg { display: block; width: 14px; height: 14px; }
.svc-panel .svc-dots:hover, .svc-panel .svc-dots[aria-expanded="true"] { color: var(--text-primary); background-color: color-mix(in srgb, var(--text-primary) 10%, transparent); }

.svc-panel .svc-label { display: flex; align-items: baseline; gap: 6px; height: 16px; margin: 0 2px 6px; white-space: nowrap; }
.svc-panel .svc-label-t { font-size: 10px; line-height: 16px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--text-secondary); }
.svc-panel .svc-label-n { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 10px; line-height: 16px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.svc-panel .svc-sec + .svc-sec { margin-top: 12px; }
.svc-panel .svc-tray { display: flex; flex-direction: column; gap: 1px; padding: 3px; border-radius: 9px; border: 1px solid var(--card-line); background-color: var(--card-surface); box-shadow: inset 0 1px 0 rgba(255,255,255,.025), 0 6px 12px -9px rgba(0,0,0,.6); }

/* An item: a row in the tray, or a helper's card. Its light is on while it is open. */
.svc-panel :is(.svc-row, .svc-card) { --name: var(--card-name); position: relative; isolation: isolate; cursor: pointer; }
.svc-panel :is(.svc-row, .svc-card)::before {
  content: ''; position: absolute; inset: -1px; z-index: 0; border: 1px solid transparent; border-radius: inherit; pointer-events: none; opacity: 0;
  transition: opacity var(--svc-light) var(--svc-ease);
  background:
    linear-gradient(90deg, var(--svc-lamp) 0, var(--svc-lamp) 2.5px, transparent 3.5px) padding-box,
    radial-gradient(ellipse 56% 135% at 0% 50%, color-mix(in srgb, var(--svc-lamp) 23%, transparent) 0%, color-mix(in srgb, var(--svc-lamp) 10%, transparent) 46%, transparent 100%) padding-box,
    linear-gradient(var(--surface-raised), var(--surface-raised)) padding-box,
    linear-gradient(90deg, color-mix(in srgb, var(--svc-lamp) 95%, var(--border-strong)) 0, color-mix(in srgb, var(--svc-lamp) 42%, var(--border-strong)) 28%, var(--border-strong) 92%) border-box;
  background-repeat: no-repeat;
  box-shadow: var(--highlight-inset);
}
.svc-panel :is(.svc-row, .svc-card)[aria-current="true"]::before { opacity: 1; }
.svc-panel :is(.svc-row, .svc-card)[aria-current="true"] { --name: var(--text-primary); }
/* On a lit item the small text uses the secondary colour (the design's rule for .meta). */
.svc-panel :is(.svc-row, .svc-card)[aria-current="true"] .svc-meta { --text-muted: var(--text-secondary); }
.svc-panel .svc-row { border-radius: 6px; transition: background-color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-row::before { inset: 0; }
.svc-panel .svc-row:is(:hover, :focus-within, [data-menu-open]) { background-color: var(--row-lit); --name: var(--text-primary); }
.svc-panel .svc-line { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 3px 0 10px; }
.svc-panel .svc-name { flex: none; max-width: 100%; font-size: 12px; line-height: 18px; font-weight: 600; color: var(--name); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-port { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: 0; transition: opacity var(--svc-motion) var(--svc-ease); }
.svc-panel[data-view="advanced"] .svc-port, .svc-panel [aria-current="true"] .svc-port { opacity: 1; }

/* The state: a dot and one word, in the state's colour (R2). */
.svc-panel .svc-st { --tone: var(--status-success); flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 18px; padding: 0 8px 0 7px; border-radius: 999px; white-space: nowrap; font-size: 10px; line-height: 1; font-weight: 600; letter-spacing: .01em;
  color: color-mix(in srgb, var(--tone) 78%, var(--text-primary)); background-color: color-mix(in srgb, var(--tone) 14%, transparent);
  transition: background-color var(--svc-motion) var(--svc-ease), color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-st-in { display: inline-flex; align-items: center; gap: 5px; transition: opacity var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background-color: var(--tone); transition: background-color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-st[data-tone="busy"] { --tone: var(--color-sky); }
.svc-panel .svc-st[data-tone="off"] { --tone: var(--text-muted); color: var(--text-secondary); }
.svc-panel .svc-st[data-tone="needs"] { padding: 0 8px; font-weight: 700; color: var(--surface-chrome); background-color: var(--status-warning); }
.svc-panel .svc-st[data-tone="needs"] .svc-dot { display: none; }

/* A fold: what an item keeps closed. Its height eases; it never jumps. */
.svc-panel .svc-fold { position: relative; z-index: 1; display: grid; grid-template-rows: 0fr; transition: grid-template-rows var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-fold > * { min-height: 0; overflow: hidden; opacity: 0; visibility: hidden; transition: opacity var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel .svc-fold[data-open="true"] { grid-template-rows: 1fr; }
.svc-panel .svc-fold[data-open="true"] > * { opacity: 1; visibility: visible; transition: opacity var(--svc-motion) var(--svc-ease) 60ms, visibility 0s; }

.svc-panel .svc-kv { position: relative; z-index: 1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0 6px; padding: 0 10px 8px; }
.svc-panel .svc-kv-i { display: flex; align-items: baseline; gap: 5px; min-width: 0; height: 16px; white-space: nowrap; }
/* A long key beside a figure of two digits and a unit (Measured 12s): two of the four cells, so the figure is not cut. */
.svc-panel .svc-kv-i[data-wide] { grid-column: span 2; }
.svc-panel .svc-k { flex: none; font-size: 9px; line-height: 16px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: var(--text-muted); }
.svc-panel .svc-v { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10px; line-height: 16px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.svc-panel .svc-v[data-hot] { color: var(--status-warning); }

.svc-panel .svc-why { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; min-width: 0; }
.svc-panel .svc-row .svc-why { padding: 0 6px 6px 10px; }
.svc-panel .svc-why-t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-secondary); }
.svc-panel .svc-act { flex: none; display: inline-flex; align-items: center; height: 20px; padding: 0 9px; border-radius: 6px; border: 1px solid var(--border-strong); background: color-mix(in srgb, var(--text-primary) 8%, var(--surface-raised)); font-size: 11px; line-height: 14px; font-weight: 600; color: var(--text-primary); white-space: nowrap; box-shadow: var(--highlight-inset); transition: background-color var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-act:hover { background: color-mix(in srgb, var(--text-primary) 15%, var(--surface-raised)); }
.svc-panel .svc-act:disabled { opacity: .45; cursor: default; }

/* A machine's helper: one card each, its machine's mark set into the surface. */
.svc-panel .svc-cards { display: flex; flex-direction: column; gap: 6px; }
.svc-panel .svc-card {
  display: block; width: 100%; padding: 9px 7px 9px 10px; border-radius: 9px; border: 1px solid var(--card-line); background-color: var(--card-surface);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.025), 0 6px 12px -9px rgba(0,0,0,.6); transition: background-color var(--svc-motion) var(--svc-ease);
  --mark-light: color-mix(in srgb, var(--card-surface), #fff 17%);
  --mark-shade: color-mix(in srgb, var(--card-surface), #000 62%);
  --mark-figure: color-mix(in srgb, var(--card-surface), #fff 5.5%);
  --mark-plate: color-mix(in srgb, var(--card-surface), #fff 2.5%);
}
.svc-panel .svc-card:hover { background-color: var(--card-surface-hover); --name: var(--text-primary); }
.svc-panel .svc-mark { position: absolute; left: 9px; top: 9px; z-index: 1; width: 32px; height: 32px; pointer-events: none; transition: opacity var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-mark > span { position: static; display: block; width: 32px; height: 32px; z-index: auto; }
.svc-panel .svc-mark svg { display: block; width: 32px; height: 32px; overflow: visible; }
.svc-panel .svc-card[data-tone="needs"] .svc-mark { opacity: .5; }
.svc-panel .svc-c { position: relative; z-index: 1; display: block; padding-left: 41px; }
.svc-panel .svc-top { display: flex; align-items: center; gap: 8px; min-height: 22px; }
.svc-panel .svc-top .svc-name { flex: 1; min-width: 0; font-size: 13px; line-height: 20px; }
.svc-panel .svc-card[aria-current="true"] .svc-top .svc-name { font-weight: 700; }
.svc-panel .svc-sub { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.svc-panel .svc-foot { display: grid; align-items: center; min-height: 20px; margin-top: 4px; }
.svc-panel .svc-stats, .svc-panel .svc-foot > .svc-why { grid-area: 1 / 1; min-width: 0; }
.svc-panel .svc-stats { display: flex; align-items: baseline; gap: 12px; white-space: nowrap; transition: opacity var(--svc-motion) var(--svc-ease) 60ms, visibility 0s; }
.svc-panel .svc-stats b { font-weight: 500; color: color-mix(in srgb, var(--color-sky) 55%, var(--text-secondary)); }
.svc-panel .svc-seen { margin-left: auto; color: color-mix(in srgb, var(--status-success) 70%, var(--text-muted)); }
/* Read by a screen reader and in the line's text, never seen: out of the flow, so no gap. */
.svc-panel .svc-sep { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.svc-panel .svc-stats [data-part="unreported"] b { color: color-mix(in srgb, var(--status-warning) 70%, var(--text-secondary)); }
.svc-panel .svc-foot > .svc-why { opacity: 0; visibility: hidden; transition: opacity var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel .svc-card[data-tone="needs"] .svc-stats { opacity: 0; visibility: hidden; transition: opacity var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel .svc-card[data-tone="needs"] .svc-foot > .svc-why { opacity: 1; visibility: visible; transition: opacity var(--svc-motion) var(--svc-ease) 60ms, visibility 0s; }
.svc-panel .svc-more { padding-top: 7px; }
.svc-panel .svc-sparks { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
.svc-panel .svc-spark { display: flex; align-items: center; gap: 7px; min-width: 0; height: 18px; }
.svc-panel .svc-spark[data-series="cpu"] { --spark: var(--color-sky); }
.svc-panel .svc-spark[data-series="mem"] { --spark: var(--color-mauve); }
.svc-panel .svc-spark svg { flex: 1; min-width: 0; display: block; height: 16px; color: var(--spark); overflow: visible; }
.svc-panel .svc-spark .svc-k { color: color-mix(in srgb, var(--spark) 80%, var(--text-muted)); }
.svc-panel .svc-spark .sp-area { fill: currentColor; opacity: .16; }
.svc-panel .svc-spark .sp-line { fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.svc-panel .svc-card .svc-kv { grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 4px 0 0; }
.svc-panel .svc-since { display: block; margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: color-mix(in srgb, var(--color-lavender) 72%, var(--text-muted)); }

/* Advanced: the second column. The two lists stand first, the log last and growing. */
.svc-panel .svc-b .svc-sec { flex: none; display: flex; flex-direction: column; min-height: 0; }
.svc-panel .svc-b .svc-sec--log { flex: 1; }
.svc-panel .svc-b .svc-tray { min-height: 0; }
.svc-panel .svc-sec--log .svc-tray { flex: 1; gap: 0; padding: 5px 0; overflow: hidden auto; }
.svc-panel .svc-ev-r { display: grid; grid-template-columns: 34px minmax(0, 1fr); column-gap: 6px; padding: 2px 10px; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10px; line-height: 14px; color: var(--text-secondary); white-space: normal; overflow-wrap: anywhere; }
.svc-panel .svc-ev-t { color: color-mix(in srgb, var(--color-lavender) 72%, var(--text-muted)); }
.svc-panel .svc-ev-c { color: color-mix(in srgb, var(--color-blue) 75%, var(--text-muted)); }
.svc-panel .svc-ev[data-level="warn"] .svc-ev-c { color: var(--color-yellow); }
.svc-panel .svc-ev[data-level="warn"] .svc-ev-m { color: var(--text-primary); }
.svc-panel .svc-ev[data-level="error"] :is(.svc-ev-c, .svc-ev-m) { color: var(--status-danger); }
.svc-panel .svc-none { padding: 2px 10px; }
.svc-panel .svc-tbl { display: block; padding: 2px 0 3px; max-height: 140px; overflow: hidden auto; }
.svc-panel .svc-tr { display: grid; column-gap: 6px; align-items: center; height: 17px; padding: 0 9px 0 10px; }
.svc-panel .svc-tbl--pty .svc-tr { grid-template-columns: minmax(0, 1fr) 40px 24px 50px 22px; }
.svc-panel .svc-tbl--dog .svc-tr { grid-template-columns: minmax(0, 1fr) 58px 34px; }
.svc-panel .svc-tbl--frz .svc-tr { grid-template-columns: 36px 38px minmax(0, 1fr); }
.svc-panel .svc-tbl--frz .svc-tr > span:first-child { text-align: left; }
.svc-panel .svc-tr > span { min-width: 0; text-align: right; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10px; line-height: 14px; color: var(--text-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.svc-panel .svc-tr > .svc-td-n { text-align: left; font-family: inherit; font-size: 11px; color: var(--card-name); }
/* A table's header cells are all the small muted type, the first (Session) too: it is a .svc-td-n, which the row rule above would make 11px and bright. */
.svc-panel .svc-th > span, .svc-panel .svc-th > .svc-td-n { font-family: inherit; font-size: 9px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: var(--text-muted); }
.svc-panel .svc-b .svc-kv { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 8px; padding: 6px 10px 3px; }
.svc-panel .svc-b .svc-kv-i { flex: none; }
.svc-panel .svc-tr > span[data-quiet] { color: var(--text-muted); }
.svc-panel .svc-tr > span[data-hot] { color: var(--status-warning); }

/* A menu: on an item's dots, or on a right click. It stands beside the
   panel (over it), in the panel's own box, so it is never cut by its scroll. */
.svc-menu { position: absolute; z-index: 70; min-width: 164px; padding: 4px; border-radius: 9px; border: 1px solid var(--border-strong); background: var(--surface-raised); box-shadow: var(--highlight-inset), 0 14px 28px -10px rgba(0,0,0,.7); font-size: 12px; line-height: 16px; color: var(--text-primary); text-align: left; user-select: none; }
.svc-menu button { font: inherit; margin: 0; background: none; border: 0; cursor: pointer; text-align: inherit; }
.svc-menu .svc-mi { display: flex; align-items: center; width: 100%; height: 26px; padding: 0 9px; border-radius: 6px; font-weight: 500; color: var(--text-primary); white-space: nowrap; transition: background-color 220ms cubic-bezier(0.2, 0, 0, 1); }
.svc-menu .svc-mi:hover, .svc-menu .svc-mi:focus-visible { background-color: color-mix(in srgb, var(--text-primary) 9%, transparent); outline: none; }
.svc-menu .svc-mi[aria-disabled="true"], .svc-menu .svc-mi[aria-disabled="true"]:hover { color: var(--text-muted); background: none; cursor: not-allowed; }
.svc-menu .svc-mi-why { padding: 0 9px 5px; font-size: 10px; line-height: 13px; color: var(--text-muted); }

/* v4: the sections scroll under the head when the window is short; the head
   and the second column stay. A fade while more is below. */
.svc-panel .svc-scroll { max-height: var(--svc-room); margin: 0 -6px -10px; padding: 0 6px 10px; overflow: hidden auto; overscroll-behavior: contain; }
.svc-panel .svc-scroll[data-more] { -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 34px), transparent calc(100% - 6px)); mask-image: linear-gradient(to bottom, #000 calc(100% - 34px), transparent calc(100% - 6px)); }

/* The page's scrollbar track is transparent, so only the thumb shows; the app's own is the mantle colour,
   which is a black band down the panel when the sections scroll. The panel's three scrollers (and the panel). */
.svc-panel::-webkit-scrollbar-track, .svc-panel .svc-scroll::-webkit-scrollbar-track, .svc-panel .svc-sec--log .svc-tray::-webkit-scrollbar-track, .svc-panel .svc-tbl::-webkit-scrollbar-track { background: transparent; }

/* v4, Advanced: whose figures a card's line gives, first. It is always there and eases in and out with
   the view (width and opacity, as the panel's width does), out of sight and out of the reading order in
   Simple: nothing snaps when the view is switched. */
.svc-panel .svc-who { flex: none; display: inline-block; max-width: 0; margin-right: -12px; overflow: hidden; opacity: 0; visibility: hidden; font-weight: 500; color: var(--text-secondary); transition: max-width var(--svc-motion) var(--svc-ease), margin-right var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel[data-view="advanced"] .svc-who { max-width: 44px; margin-right: 0; opacity: 1; visibility: visible; transition: max-width var(--svc-motion) var(--svc-ease), margin-right var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease), visibility 0s; }
/* The usage chevron: the app's own (accounts/bar/MachinesRow.tsx). It points
   right, and turns down while its read is open. On a card it stands right
   after the machine's name; on the App head right after the count. Both are
   always there, and ease in (width, margin and opacity) when Advanced is chosen
   and out when Simple is; in Simple they take no room, no focus and no press. */
.svc-panel .svc-exp { flex: none; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 6px; color: var(--text-muted); transition: color var(--svc-motion) var(--svc-ease), background-color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-exp svg { display: block; width: 10px; height: 10px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; transition: transform var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-exp[aria-expanded="true"] svg { transform: rotate(90deg); }
.svc-panel button.svc-exp:hover, .svc-panel .svc-exp[aria-expanded="true"] { color: var(--text-primary); }
.svc-panel button.svc-exp:hover { background-color: color-mix(in srgb, var(--text-primary) 10%, transparent); }
.svc-panel button.svc-exp:focus-visible { outline: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: 1px; }
.svc-panel .svc-label > .svc-exp:focus-visible { outline-offset: -3px; }
/* A machine that cannot be read now: a closed card's chevron is off. */
.svc-panel button.svc-exp[aria-disabled="true"] { opacity: .45; pointer-events: none; }
.svc-panel .svc-card .svc-top .svc-name { flex: 0 1 auto; }
/* The name keeps the room its bold form takes, so the chevron beside it stands still when the card is lit. */
.svc-panel .svc-card .svc-top .svc-name::after { content: attr(title); display: block; height: 0; overflow: hidden; visibility: hidden; font-weight: 700; }
.svc-panel .svc-card .svc-top .svc-st { margin-left: auto; }
.svc-panel .svc-card .svc-exp { max-width: 0; margin: 0 -8px 0 0; overflow: hidden; opacity: 0; visibility: hidden; transition: color var(--svc-motion) var(--svc-ease), background-color var(--svc-motion) var(--svc-ease), max-width var(--svc-motion) var(--svc-ease), margin var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel[data-view="advanced"] .svc-card .svc-exp { max-width: 20px; margin: 0 0 0 -7px; opacity: 1; visibility: visible; transition: color var(--svc-motion) var(--svc-ease), background-color var(--svc-motion) var(--svc-ease), max-width var(--svc-motion) var(--svc-ease), margin var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease), visibility 0s; }
.svc-panel[data-view="advanced"] .svc-card .svc-exp[aria-disabled="true"] { opacity: .45; }
/* The App head's chevron opens the app's own read; the head's line is its whole target. */
.svc-panel .svc-label[data-usage-head] { width: fit-content; max-width: calc(100% - 4px); }
.svc-panel .svc-label > .svc-exp { align-self: center; max-width: 0; margin: 0; overflow: hidden; opacity: 0; visibility: hidden; transition: color var(--svc-motion) var(--svc-ease), background-color var(--svc-motion) var(--svc-ease), max-width var(--svc-motion) var(--svc-ease), margin var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel[data-view="advanced"] .svc-label > .svc-exp { max-width: 20px; margin: 0 0 0 -5px; opacity: 1; visibility: visible; transition: color var(--svc-motion) var(--svc-ease), background-color var(--svc-motion) var(--svc-ease), max-width var(--svc-motion) var(--svc-ease), margin var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease), visibility 0s; }
.svc-panel[data-view="advanced"] .svc-label[data-usage-head] { cursor: pointer; }
.svc-panel[data-view="advanced"] .svc-label[data-usage-head]:hover > .svc-exp { color: var(--text-primary); }

/* A read: opened at once with its groups and no figure; the figures and the
   read's time arrive together. Nothing polls. */
.svc-panel .svc-use { --use-cols: minmax(0, 1fr) 40px 50px; --use-in: 8px; cursor: default; }
.svc-panel .svc-use-head { display: grid; grid-template-columns: var(--use-cols); column-gap: 8px; align-items: baseline; height: 16px; margin-top: 7px; padding: 0 var(--use-in); transition: opacity var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-use-head .svc-kv-i { min-width: 0; }
.svc-panel .svc-use-at { color: color-mix(in srgb, var(--color-lavender) 72%, var(--text-muted)); }
.svc-panel .svc-use-h { justify-self: end; }
.svc-panel .svc-use[data-reading] :is(.svc-use-head, .svc-use-groups) { opacity: .35; }
.svc-panel .svc-use-groups { display: flex; flex-direction: column; gap: 4px; padding-top: 3px; transition: opacity var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-use-g { padding: 2px calc(var(--use-in) - 1px) 3px; border-radius: 7px; border: 1px solid color-mix(in srgb, var(--text-primary) 9%, var(--card-line)); background: color-mix(in srgb, var(--text-primary) 4%, var(--card-surface)); }
.svc-panel .svc-use-r { display: grid; grid-template-columns: var(--use-cols); column-gap: 8px; align-items: baseline; height: 18px; white-space: nowrap; }
.svc-panel .svc-use-r .svc-v { text-align: right; overflow: visible; }
.svc-panel .svc-use-r[data-total] { height: 20px; }
.svc-panel .svc-use-l { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 9px; line-height: 20px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--color-subtext0); }
.svc-panel .svc-use-r[data-total] .svc-v { color: var(--text-primary); }
.svc-panel .svc-use-n { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 11px; line-height: 18px; font-weight: 500; color: var(--text-secondary); }
.svc-panel .svc-use-dot { display: inline-block; width: 6px; height: 6px; margin-right: 6px; border-radius: 50%; background: var(--own, var(--text-muted)); vertical-align: 1px; }
.svc-panel .svc-use-r[data-part] { height: 16px; }
.svc-panel .svc-use-r[data-part] .svc-use-n { padding-left: 12px; font-weight: 400; line-height: 16px; color: var(--text-muted); }
.svc-panel .svc-use-r[data-part] .svc-v { color: color-mix(in srgb, var(--text-secondary) 55%, var(--text-muted)); }
/* The app's read, under the App head: as wide as the section, its text on the service names' own left edge.
   The block is a card of the section, as the services' tray is: the tray's own surface and line, radius 9
   and its top highlight, and its head at the section's own top. */
.svc-panel .svc-sec > .svc-fold[data-fold="usage"] .svc-use { --use-in: 14px; padding-bottom: 6px; }
.svc-panel .svc-sec > .svc-fold[data-fold="usage"] .svc-use-head { margin-top: 0; }
.svc-panel .svc-sec > .svc-fold[data-fold="usage"] .svc-use-g { padding: 3px calc(var(--use-in) - 1px) 5px; border-radius: 9px; border-color: var(--card-line); background: var(--card-surface); box-shadow: inset 0 1px 0 rgba(255,255,255,.025); }

@media (prefers-reduced-motion: reduce) {
  .svc-panel, .svc-panel *, .svc-panel *::before, .svc-panel *::after, .svc-menu * { transition-duration: 0s !important; transition-delay: 0s !important; }
}
@media (prefers-contrast: more) {
  .svc-panel, .svc-panel :is(.svc-card, .svc-tray, .svc-switch) { border-color: var(--border-strong); }
}
`
