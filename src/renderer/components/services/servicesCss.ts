/**
 * 2.1.3-beta.32 (plan v3.3 lane L17 step L17.2): the Services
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
 * sections scroll under the head, fading while more is below; a read's
 * groups (one a block, with its own CPU and memory); a state pill's dot and
 * word in their own wrapper; the note's text cut with an ellipsis.
 *
 * 2.1.3-beta.43 (#850): the note stands under the head, over the content.
 * The approved Services v2: one card for each machine, this computer's two
 * columns wide and two rows tall with the next two beside it (Advanced, out to
 * the window's edge); one column in Simple, where how everything stands is a
 * tray under the switch. Nothing opens at a press, so a card and a row take no
 * pointer and no light (the light below is Sentinel's open row). The Sentinel
 * overlay draws this sheet first: its panel is marked sen-panel.
 */
export const SERVICES_CSS = `
.svc-panel {
  --svc-w: 380px; --svc-a: calc(var(--svc-w) - 26px);
  /* Advanced: as wide as the design where the window has it, else 8px clear of each edge. */
  --svc-wide: min(1012px, calc(100vw - 16px));
  --svc-motion: 220ms; --svc-light: 300ms; --svc-ease: cubic-bezier(0.2, 0, 0, 1);
  --card-surface: color-mix(in srgb, var(--surface-raised) 45%, var(--surface-panel));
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
  transition: width var(--svc-motion) var(--svc-ease), right var(--svc-motion) var(--svc-ease), opacity var(--svc-motion) var(--svc-ease), transform var(--svc-motion) var(--svc-ease), visibility 0s;
}
/* Its place and width: the panel sets its right edge (out to the window's edge in Advanced). Simple's head is two lines, so its
   list has that much less room. */
.svc-panel:not(.sen-panel)[data-view="simple"] { --svc-room: max(160px, min(866px, calc(100vh - 142px))); }
.svc-panel:not(.sen-panel)[data-view="advanced"] { width: var(--svc-wide); }
/* With no other machine, this computer's card is all there is: its two columns. */
.svc-panel:not(.sen-panel)[data-view="advanced"][data-solo] { --svc-wide: min(681px, calc(100vw - 16px)); }
.svc-panel[data-open="false"] { opacity: 0; transform: translateY(-4px); visibility: hidden; pointer-events: none; transition: opacity var(--svc-motion) var(--svc-ease), transform var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel button { font: inherit; margin: 0; background: none; border: 0; padding: 0; cursor: pointer; text-align: inherit; }
/* The "..." keeps the colour styles.css gives it (muted at rest): this reset, at 0,1,1, would beat its .svc-dots at 0,1,0.
   The exemption sits in :where() so it adds no weight: held at 0,1,1, the reset still loses to the 0,2,0 colours of .svc-seg and .svc-exp. */
.svc-panel button:where(:not(.svc-dots)) { color: inherit; }
.svc-panel .svc-a { width: var(--svc-a); }
.svc-panel:not(.sen-panel)[data-view="advanced"] .svc-a { width: calc(var(--svc-wide) - 26px); }
.svc-panel .svc-meta { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10px; line-height: 14px; color: var(--text-muted); }

.svc-panel .svc-head { position: relative; display: flex; align-items: center; gap: 8px; height: 28px; margin-bottom: 10px; }
.svc-panel .svc-head > .svc-act { height: 24px; gap: 6px; padding: 0 10px 0 8px; margin-left: auto; }
.svc-panel .svc-head > .svc-act svg { flex: none; width: 12px; height: 12px; fill: none; stroke: var(--text-secondary); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
/* How everything stands: the pill and the counts, beside the switch in Advanced; in Simple a tray on a line of its own. */
.svc-panel .svc-now { flex: none; display: flex; align-items: center; gap: 12px; min-width: 0; margin-left: 6px; }
.svc-panel .svc-now-f { display: flex; align-items: baseline; gap: 12px; min-width: 0; white-space: nowrap; }
.svc-panel .svc-now-f b { font-weight: 500; color: color-mix(in srgb, var(--color-sky) 55%, var(--text-secondary)); }
.svc-panel:not(.sen-panel)[data-view="simple"] .svc-head { flex-wrap: wrap; row-gap: 9px; height: auto; margin-bottom: 6px; }
.svc-panel:not(.sen-panel)[data-view="simple"] .svc-now { order: 9; flex: 0 0 100%; height: 32px; margin: 0; padding: 0 8px; border-radius: 9px; border: 1px solid var(--card-line); background-color: var(--card-surface); box-shadow: inset 0 1px 0 rgba(255,255,255,.025), 0 6px 12px -9px rgba(0,0,0,.6); }
.svc-panel .svc-switch { position: relative; flex: none; display: grid; grid-template-columns: 1fr 1fr; width: 176px; height: 30px; padding: 2px; border: 1px solid var(--ctl-line); border-radius: var(--ctl-r); background: var(--surface-sunken); }
.svc-panel .svc-switch::before { content: ''; position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc(50% - 2px); border-radius: 5px; background: var(--surface-raised); box-shadow: inset 0 0 0 1px var(--ctl-line), var(--highlight-inset); transition: transform var(--svc-motion) var(--svc-ease); }
.svc-panel[data-view="advanced"] .svc-switch::before { transform: translateX(100%); }
.svc-panel .svc-seg { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; border-radius: 5px; font-size: 12px; line-height: 16px; font-weight: 600; color: var(--text-muted); transition: color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-seg:hover, .svc-panel .svc-seg[aria-selected="true"] { color: var(--text-primary); }
/* The panel takes focus as it opens (lane V3, finding 14): no ring on the panel itself. */
.svc-panel:focus { outline: none; }
.svc-panel :is(.svc-seg, .svc-dots, .svc-act, .svc-row):focus-visible { outline: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: 1px; }
/* What a press did, just under the head at its right, over the content: it meets no control of the head and takes no
   press. Under the words, a failure's reason where it gave one, two lines of it at the most. */
.svc-panel .svc-note { position: absolute; z-index: 2; top: calc(100% + 4px); left: 0; right: 0; display: flex; justify-content: flex-end; pointer-events: none; }
.svc-panel .svc-note-in { min-width: 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px; max-width: 100%; height: 22px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--ctl-line); background: var(--card-surface); box-shadow: 0 6px 14px -8px rgba(0,0,0,.7); font-size: 11px; line-height: 14px; color: var(--text-primary); white-space: nowrap; overflow: hidden; opacity: 0; transform: translateY(3px); transition: opacity var(--svc-motion) var(--svc-ease), transform var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-note-in[data-why] { flex-direction: column; align-items: flex-start; gap: 0; height: auto; padding: 4px 10px; border-radius: 8px; }
.svc-panel .svc-note-why { max-width: 100%; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; white-space: normal; color: var(--text-secondary); }
.svc-panel .svc-note[data-on] .svc-note-in { opacity: 1; transform: none; }
.svc-panel .svc-note-in[data-tick] { padding: 0 9px 0 7px; }
.svc-panel .svc-note-in svg { flex: none; display: block; width: 10px; height: 10px; color: var(--status-success); }
.svc-panel .svc-note-t { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }

.svc-panel .svc-label { display: flex; align-items: baseline; gap: 6px; height: 16px; margin: 0 2px 6px; white-space: nowrap; }
.svc-panel .svc-label-t { font-size: 10px; line-height: 16px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--text-secondary); }
.svc-panel .svc-tray { display: flex; flex-direction: column; gap: 1px; padding: 3px; border-radius: 9px; border: 1px solid var(--card-line); background-color: var(--card-surface); box-shadow: inset 0 1px 0 rgba(255,255,255,.025), 0 6px 12px -9px rgba(0,0,0,.6); }

/* An item: a row in a tray, or a machine's card. A row of Sentinel's that is open is lit. */
.svc-panel :is(.svc-row, .svc-card) { --name: var(--card-name); position: relative; isolation: isolate; cursor: default; }
.svc-panel .svc-row::before {
  content: ''; position: absolute; inset: 0; z-index: 0; border: 1px solid transparent; border-radius: inherit; pointer-events: none; opacity: 0;
  transition: opacity var(--svc-light) var(--svc-ease);
  background:
    linear-gradient(90deg, var(--svc-lamp) 0, var(--svc-lamp) 2.5px, transparent 3.5px) padding-box,
    radial-gradient(ellipse 56% 135% at 0% 50%, color-mix(in srgb, var(--svc-lamp) 23%, transparent) 0%, color-mix(in srgb, var(--svc-lamp) 10%, transparent) 46%, transparent 100%) padding-box,
    linear-gradient(var(--surface-raised), var(--surface-raised)) padding-box,
    linear-gradient(90deg, color-mix(in srgb, var(--svc-lamp) 95%, var(--border-strong)) 0, color-mix(in srgb, var(--svc-lamp) 42%, var(--border-strong)) 28%, var(--border-strong) 92%) border-box;
  background-repeat: no-repeat;
  box-shadow: var(--highlight-inset);
}
.svc-panel .svc-row[aria-current="true"]::before { opacity: 1; }
.svc-panel .svc-row[aria-current="true"] { --name: var(--text-primary); }
/* On a lit item the small text uses the secondary colour (the design's rule for .meta). */
.svc-panel .svc-row[aria-current="true"] .svc-meta { --text-muted: var(--text-secondary); }
.svc-panel .svc-row { border-radius: 6px; transition: background-color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-row:is(:hover, :focus-within, [data-menu-open]) { background-color: var(--row-lit); --name: var(--text-primary); }
.svc-panel .svc-line { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 3px 0 10px; }
.svc-panel .svc-name { flex: none; max-width: 100%; font-size: 12px; line-height: 18px; font-weight: 600; color: var(--name); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-wait { flex: none; display: inline-flex; align-items: center; gap: 6px; font-size: 10px; line-height: 14px; }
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

/* The week in one line (Services v2): its label, its two figures and one Copy, at the foot of this computer's card.
   Its scroll margin is the fade's height (.svc-scroll[data-more]): brought into view (opened from Slow) it stands clear
   of the fade wherever it is in the list, and where it is last the box scrolls to its end and the fade is off. */
.svc-panel .svc-wk { flex-direction: row; align-items: center; gap: 16px; height: 30px; margin-top: 12px; padding: 0 5px 0 7px; white-space: nowrap; scroll-margin-bottom: 34px; }
.svc-panel .svc-card > .svc-wk { flex: none; margin: 8px 3px 1px 0; }
.svc-panel .svc-wk :is(.svc-use-l, .svc-kv-i) { flex: none; }
.svc-panel .svc-wk .svc-use-l { line-height: 16px; }
.svc-panel .svc-wk .svc-act { margin-left: auto; }
.svc-panel .svc-wk:focus-visible { outline: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: 1px; }

/* The machines: one card each. In Advanced this computer's takes two of the three columns and two rows; the next two
   stand beside it (one alone takes both rows), and any after them follow below, three to a row. With a long list on a
   card every card keeps its own height and the next ones take the space under a shorter one: floats, so the order in
   the page (and for the keyboard and a screen reader) is the grid's. */
.svc-panel .svc-cards { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
.svc-panel:not(.sen-panel)[data-view="advanced"] .svc-cards { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.svc-panel:not(.sen-panel)[data-view="advanced"] .svc-card[data-local] { grid-column: span 2; grid-row: span 2; }
.svc-panel:not(.sen-panel)[data-view="advanced"] .svc-card:nth-child(2):last-child { grid-row: span 2; }
.svc-panel:not(.sen-panel)[data-view="advanced"][data-solo] .svc-cards { grid-template-columns: minmax(0, 1fr); }
.svc-panel:not(.sen-panel)[data-view="advanced"][data-solo] .svc-card[data-local] { grid-column: auto; grid-row: auto; }
.svc-panel:not(.sen-panel)[data-view="advanced"]:not([data-solo]) .svc-cards[data-long] { display: flow-root; margin: 0 -6px -6px 0; }
.svc-panel:not(.sen-panel)[data-view="advanced"]:not([data-solo]) .svc-cards[data-long] > .svc-card { float: left; width: calc((100% - 18px) / 3); margin: 0 6px 6px 0; }
.svc-panel:not(.sen-panel)[data-view="advanced"]:not([data-solo]) .svc-cards[data-long] > .svc-card:nth-child(2) { float: right; }
.svc-panel:not(.sen-panel)[data-view="advanced"]:not([data-solo]) .svc-cards[data-long] > .svc-card[data-local] { width: calc((100% - 18px) / 3 * 2 + 6px); }
/* Each card: its machine's mark set into the surface, its head, then what runs there. */
.svc-panel .svc-card {
  display: flex; flex-direction: column; min-width: 0; padding: 9px 7px 9px 10px; border-radius: 9px; border: 1px solid var(--card-line); background-color: var(--card-surface);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.025), 0 6px 12px -9px rgba(0,0,0,.6); transition: background-color var(--svc-motion) var(--svc-ease);
  --mark-light: color-mix(in srgb, var(--card-surface), #fff 17%);
  --mark-shade: color-mix(in srgb, var(--card-surface), #000 62%);
  --mark-figure: color-mix(in srgb, var(--card-surface), #fff 5.5%);
  --mark-plate: color-mix(in srgb, var(--card-surface), #fff 2.5%);
}
.svc-panel .svc-mark { position: absolute; left: 9px; top: 9px; z-index: 1; width: 32px; height: 32px; pointer-events: none; transition: opacity var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-mark > span { position: static; display: block; width: 32px; height: 32px; z-index: auto; }
.svc-panel .svc-mark svg { display: block; width: 32px; height: 32px; overflow: visible; }
.svc-panel .svc-card[data-tone="needs"] .svc-mark { opacity: .5; }
.svc-panel .svc-c { position: relative; z-index: 1; display: block; padding-left: 41px; }
.svc-panel .svc-top { display: flex; align-items: center; gap: 8px; min-height: 22px; }
.svc-panel .svc-top .svc-name { flex: 1; min-width: 0; font-size: 13px; line-height: 20px; }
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
.svc-panel .svc-card[data-why] .svc-stats { opacity: 0; visibility: hidden; transition: opacity var(--svc-motion) var(--svc-ease), visibility 0s var(--svc-motion); }
.svc-panel .svc-card[data-why] .svc-foot > .svc-why { opacity: 1; visibility: visible; transition: opacity var(--svc-motion) var(--svc-ease) 60ms, visibility 0s; }
.svc-panel .svc-sparks { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
.svc-panel .svc-spark { display: flex; align-items: center; gap: 7px; min-width: 0; height: 18px; }
.svc-panel .svc-spark[data-series="cpu"] { --spark: var(--color-sky); }
.svc-panel .svc-spark[data-series="mem"] { --spark: var(--color-mauve); }
.svc-panel .svc-spark svg { flex: 1; min-width: 0; display: block; height: 16px; color: var(--spark); overflow: visible; }
.svc-panel .svc-spark .svc-k { color: color-mix(in srgb, var(--spark) 80%, var(--text-muted)); }
.svc-panel .svc-spark .sp-area { fill: currentColor; opacity: .16; }
.svc-panel .svc-spark .sp-line { fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.svc-panel .svc-card .svc-kv { grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 4px 0 0; }
.svc-panel .svc-card .svc-row .svc-kv { grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 0 10px 8px; }
.svc-panel .svc-since { display: block; margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: color-mix(in srgb, var(--color-lavender) 72%, var(--text-muted)); }
/* The tabs a helper keeps (2.1.3-beta.40): the card says up to three by name, and the fold lists them when there are more. */
.svc-panel .svc-keeps { margin: 0 0 4px; padding: 0; list-style: none; display: grid; gap: 1px; }
.svc-panel .svc-keeps li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* The menus (an item's dots, a right click) are the one menu part's
   (ui/ItemMenu.tsx), drawn on the page: their rules are in styles.css. */

/* v4: the sections scroll under the head when the window is short; the head
   stays. A fade while more is below. */
.svc-panel .svc-scroll { max-height: var(--svc-room); margin: 0 -6px -10px; padding: 0 6px 10px; overflow: hidden auto; overscroll-behavior: contain; }
.svc-panel .svc-scroll[data-more] { -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 34px), transparent calc(100% - 6px)); mask-image: linear-gradient(to bottom, #000 calc(100% - 34px), transparent calc(100% - 6px)); }

/* The page's scrollbar track is transparent, so only the thumb shows; the app's own is the mantle colour,
   which is a black band down the panel when the sections scroll. The panel's scroller (and the panel). */
.svc-panel::-webkit-scrollbar-track, .svc-panel .svc-scroll::-webkit-scrollbar-track { background: transparent; }

/* Sentinel's chevron (its findings' Details): it points right, and turns down while what it opens is open. */
.svc-panel .svc-exp { flex: none; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 6px; color: var(--text-muted); transition: color var(--svc-motion) var(--svc-ease), background-color var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-exp svg { display: block; width: 10px; height: 10px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; transition: transform var(--svc-motion) var(--svc-ease); }
.svc-panel .svc-exp[aria-expanded="true"] svg { transform: rotate(90deg); }
.svc-panel button.svc-exp:hover, .svc-panel .svc-exp[aria-expanded="true"] { color: var(--text-primary); }
.svc-panel button.svc-exp:hover { background-color: color-mix(in srgb, var(--text-primary) 10%, transparent); }
.svc-panel button.svc-exp:focus-visible { outline: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: 1px; }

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
/* What runs on a machine, under its card's head: what it uses, block by block, and on this computer the app's services
   beside it. The fold is shut in Simple (a service that needs the user opens it). Its body never scrolls of its own. */
.svc-panel .svc-card > .svc-fold { flex: 1; }
.svc-panel .svc-card > .svc-fold > * { display: flex; flex-direction: column; overflow: clip; }
.svc-panel .svc-body { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: 1fr; gap: 8px 10px; padding: 8px 3px 1px 0; }
.svc-panel:not(.sen-panel)[data-view="advanced"] .svc-card[data-local] .svc-body { grid-template-columns: minmax(0, 285fr) minmax(0, 338fr); }
.svc-panel .svc-body .svc-use { display: flex; flex-direction: column; min-width: 0; }
.svc-panel .svc-body .svc-use-head { margin-top: 0; }
.svc-panel .svc-body .svc-use-groups { flex: 1; }
.svc-panel .svc-body .svc-use-g:last-child { flex: 1; }
.svc-panel .svc-use-g > .svc-sparks { margin-top: 3px; }
.svc-panel .svc-use-g > .svc-since { padding-bottom: 2px; }
.svc-panel .svc-use-g > .svc-use-r + .svc-since { margin-top: 2px; }
.svc-panel .svc-blk { display: flex; flex-direction: column; min-width: 0; }
.svc-panel .svc-blk > .svc-tray { flex: 1; }
.svc-panel .svc-body .svc-label { margin: 0 2px 3px 8px; }
.svc-panel .svc-card .svc-tray { border-color: color-mix(in srgb, var(--text-primary) 9%, var(--card-line)); background-color: color-mix(in srgb, var(--text-primary) 4%, var(--card-surface)); box-shadow: none; }
/* The services stand a little apart, so this computer's two columns end together. */
.svc-panel .svc-card .svc-blk > .svc-tray { gap: 7px; }

@media (prefers-reduced-motion: reduce) {
  .svc-panel, .svc-panel *, .svc-panel *::before, .svc-panel *::after { transition-duration: 0s !important; transition-delay: 0s !important; }
}
@media (prefers-contrast: more) {
  .svc-panel, .svc-panel :is(.svc-card, .svc-tray, .svc-switch) { border-color: var(--border-strong); }
}
`
