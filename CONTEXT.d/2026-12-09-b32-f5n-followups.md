## 2026-12-09 -- beta.32 round F5n, the independent recheck of F5: three MINOR findings on the Services overlay and its title bar cap (planning #552, #565)

Branch fix/b32-f5-followups, base 396447ff0. The owner approved the beta.32 scope on 2026-12-08
("Yes") and said "Dont worry just get on with it i trust your judgement" to the build. The
owner's standing rule for bugs that were already there, quoted exactly (2026-11-01): "pre existing
issues need to be fixed ... not left ... we dont just leave things as issues what are they - if
they need to be fixed we fix them". The owner's rule for UI text (2026-12-08): no explanatory
sentences; a state plus 1-3 word actions (#565). An independent Opus recheck of F5 found three
MINOR findings against the approved Services v3 (canvas 3a630ec365a28249cda4d8c6, R3). All three
are fixed here.

### What changed

- Finding 1, Open machine never drawn in the built app. The overlay draws Open machine on a
  helper card only when it is given `onOpenMachine`, and nothing gave it one: `TitleBar` mounted
  the panel with `open` and `onClose` alone, while `App.tsx` already held `machineFocus` for the
  Accounts route. `TitleBar` takes an optional `onOpenMachine?: (did: string | null) => void`
  and passes it to the panel; `App.tsx` passes `machineFocus.open`. Choosing it closes the
  overlay and shows that machine on the Machines page (This computer: null), the way the
  Accounts bar's Open does. A title bar rendered with no way to open one draws no Open machine
  (never one that does nothing). No new words.
- Finding 2, the Services cap read only the app's own services. A machine's helper card that
  needs the user (unreachable, needs check, a link given up on, This computer's helper failed or
  not installed) left the cap green, so nothing told the user to open Services. v3 draws the dot
  amber for that state, with no word. The cap now also reads the helper cards: `useHelperCards`
  (new, `components/services/`) takes the reads the overlay takes and passes them to
  `servicesModel.helperCards`, the one rule for each card's state; `cardsNeedingYou` (same file)
  is the tone the overlay already draws as needs-you. `worst()` returns amber, with no word and
  the card's name and state in the tip ("far-box: unreachable"; several are joined with a comma),
  where the services read green or off. A service that is amber (it keeps its own word and tip)
  or red (red stays red) decides it. A card on its way (reconnecting, starting) and one that is
  off are not needs-you, as in the overlay. Cards are counted only once the services have been
  read, so a start-up read cannot colour the cap alone.
- Finding 3, the Simple/Advanced choice was kept for the run only. The overlay now opens in the
  view the user chose last: an optional `AppSettings.servicesView?: 'simple' | 'advanced'`, read
  through `servicesViewOf` (only the exact string `advanced` reads Advanced) as the panel's first
  view, and written through the existing settings save (`updateSettings`, so `config.save`; no
  new channel) when the user flips the switch. Show log, which opens Advanced, is a flip and is
  remembered (the view the panel is in is the view it keeps, as it was for the run before).
  Pressing the view it is already in saves nothing. Upgraders: a settings file from beta.31 or
  from stable has no such field and reads Simple; any other value reads Simple. Hydrate does not
  write the field, so an old file is never rewritten by reading it, and an older build that opens
  a file with the field carries it along untouched.

### How the cap reads, and what it costs

The cap now reads, while the app runs: the helpers' reports as main holds them (`helpers(false,
false)`: at once, and not as the overlay's watch, so main keeps its closed pace of one pass a
minute), This computer's status, and the machines' list. Shut, that is every
HELPER_HEALTH_CLOSED_EVERY_MS (60 s); open, every HELPER_HEALTH_READ_EVERY_MS (10.5 s), as the
overlay reads. The machines' list is read with the first read and then each third read in both
states (about 3 minutes shut, 30 s open), because each of its reads hashes the app's bundled
helper files (`readBuildHelpers`), and the owner has asked for core performance work next
(beta.33). Shutting the overlay reads all three at once, so the dot is fresh as the user looks
away. Cost: about three small IPC calls a minute, and one list read every three minutes. Not
done: the overlay itself still keeps its own reads; the two share the model and the pace but
not the state (folding them into one store would touch the overlay's ordering of late answers,
which has its own tests). The list a machine card is drawn from can be up to three minutes old
in the cap; the overlay's own cards refresh on open.

### Tests

Each changed pin was run red under its own mutant, each restored byte for byte (hash checked):
32 mutant runs; the log is in the lane's scratch folder. One survived until its pin was added (the
ended tabs not passed to the cards), and it was run again red.

- Finding 1: `titlebar-open-machine` (new): the real title bar and the real overlay; a remote
  card's menu holds Open machine and choosing it closes the overlay and calls the prop with that
  machine's key, This computer's card calls it with null, and with no prop none is drawn.
  Mutants: the title bar not passing the prop on (red), the panel always passing null (red).
  `machines-focus` reads `App.tsx` as source for `<TitleBar ... onOpenMachine={machineFocus.open}`
  (red with the App prop dropped).
- Finding 2: `conductor-health-pill`, 14 new pins: green and untinted with healthy helpers;
  amber with no word and the card in the tip for an unreachable machine, and for one never
  checked (two cards named together); a helper on its way stays green; a tab that gave up its
  link needs the user until the tab is closed; the helper row off beside a stale failed status is
  not amber; red wins; an amber service keeps its word and its tip; amber over services that are
  all off; nothing before the services are read; the shut pace (helpers each minute, the list
  each third read, amber at that read and not before); the open pace; shutting the overlay reads
  at once. Mutants (each red): the cards never read; red no longer wins; an amber service no
  longer keeps its word; busy counted as needing; a word drawn on the cap; the tip without the
  state; cards read before the services; no re-read; the open and shut paces swapped (each way);
  the list read at every read, and never; the overlay's watch asked instead of the held figures;
  no re-read on shutting; ended tabs, first-seen waits, the live row or the status not passed.
- Finding 3: `services-view-setting` (new): a stored Advanced opens Advanced; Simple opens
  Simple; a file from before the field opens Simple and hydrate does not add it; eight junk
  values open Simple; `servicesViewOf`; flipping saves exactly the field through `config.save`
  under `settings`, nothing else in the file changes; pressing the same view saves nothing; Show
  log saves Advanced; a save that fails leaves the switch where the user put it; the file the
  flip wrote, read back at hydrate, opens as chosen, both ways. Mutants (each red): the setting
  not read; the reader passing junk on, and reading anything but `simple` as Advanced; the flip
  not saved, saved under another key, or always as Advanced; the same view saving again; the
  switch not moving; hydrate writing the field into an old file.

The WP1 legacy gate was run first and last (8 of 8 each time); no file the gate does not match
today gained the word, and the manifest and ledger are untouched.

### Open points

- The overlay and the cap each keep their own reads of the same sources (see the cost note):
  one shared reader is a later cleanup, not a finding.
- The overlay's Open machine is pinned in `services-overlay` with the prop given directly and in
  `titlebar-open-machine` through the title bar; the app root's half is a source read, as the
  Accounts route's is, because the root is too heavy to mount.

### Security (ADR-009, #320)

No adversarial pass ran in this beta (owner rule). Renderer-only: no IPC channel, preload,
Conductor MCP, PTY argv, credential, updater or `webPreferences` file is touched, and the cap's
extra reads use the three existing channels with their existing arguments (the helpers' reports
with `watching` false, This computer's status, the machines' list). Open machine passes a device
id the panel took from the list to the existing Machines-page focus, which opens nothing for a
machine the page does not hold. The new setting is one of two literal strings and any other
value reads Simple. Nothing in the SSH statusline blast radius is touched.
