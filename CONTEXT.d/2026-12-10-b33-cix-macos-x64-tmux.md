## 2026-12-10 -- beta.33 lane CIX: the Intel Mac e2e leg gets tmux in seconds again

CI only, no `src/` change. Base 005d96c1d (the beta.33 integration branch).

The problem. On ci.yml's Remote helper e2e macOS job, the macos-x64 entry
(runner macos-15-intel) ran `brew install tmux`. It took 7 s until about
01:00 UTC on 2026-12-10 (runs 48443367775, 48433164459). Since then it took
about 36 minutes and the job hit its 40 minute limit with every later step
skipped (runs 48451339041, 48454124348: conclusion cancelled, from macos-x64
alone). The cause, read from Homebrew's formulas on 2026-12-10: tmux,
libevent and openssl@4 list bottles only for arm64 macOS and Linux, and
ncurses lists an Intel bottle for Sonoma but none for Sequoia, so Homebrew
builds that chain from source on the Intel runner. That is the formulas' own
state, not an outage, so it does not clear by itself.

The decision. The Intel entry builds the tmux release Homebrew ships (3.8a)
from source and keeps it in the Actions cache. Not taken:

- Caching Homebrew's own build of the chain: a cold build (about 36
  minutes) cannot finish inside the 40 minute job with the checks after it,
  so the cache could never be filled, and the next formula bump would start
  over.
- A prebuilt Intel tmux: tmux's releases carry source only, and a third
  party's binary has no checksum we can tie to a source. MacPorts would add an installer,
  its mirrors and a PATH of its own.

What changed (`.github/workflows/ci.yml`):

- :4226 `Install tmux from Homebrew (macos-arm64 entry)`: unchanged commands,
  now on the macos-arm64 entry only.
- :4259 restore (actions/cache/restore, pinned by commit, v6) of
  `~/aicc-e2e-tmux` under a key (:4265) that names tmux, libevent, utf8proc
  and jemalloc versions, a digest of the build step (see the review round
  below) and the runner.
- :4267 the build, on a cache miss only, with `timeout-minutes: 10` (:4270).
  Four tarballs from each project's own GitHub release, checked with
  `shasum -a 256 -c` (:4294) before anything is unpacked; the four SHA-256
  values are the ones Homebrew's formulas carry, and each was also computed
  here from a fresh download. libevent 2.1.13 and utf8proc 2.12.0 are linked
  in statically; jemalloc 5.4.0 is built as Homebrew builds it (no prefix on
  its functions, a library of its own) into the cached tree, and tmux is
  configured with `--enable-utf8proc --enable-jemalloc` (:4301) against the
  system's ncurses. The step fails unless `tmux -V` says 3.8a, tmux links
  that jemalloc, and nothing outside /usr/lib, /System/Library and the
  cached tree is linked (:4308).
- :4312 save (actions/cache/save, same commit), only after a build step that
  succeeded.
- :4322 install into /usr/local/bin (where Homebrew's tmux goes on an Intel
  Mac), with its own message when there is no tmux (:4330), a version check
  of the cached program, and an interactive login zsh that must find it
  there (its probe, :4333, always answers, so a missing tmux ends in the
  step's message and not in a silent exit).

Differences from Homebrew's Mac build, named in the workflow comment: the
system's ncurses instead of Homebrew's, and sixel off. No check of the job
depends on either. The arm64 leg still uses Homebrew's bottle.

Tests: `tests/unit/scripts/remote-helper-e2e-job.test.ts` pins the steps in
order (:1260, :1269), one tmux route per entry for a hit and a miss, a build
on a miss only and a save after a successful build only (:1322), the pinned
cache actions, key, checksums and their check before unpacking, the
jemalloc and library checks, the 10 minute limit as the job's only step
limit (:1052), and the install step's message (:1350). Red without them:
the base 005d96c1d workflow fails 4 tests; nine single mutants (no step
limit, no checksum check, save without the success condition, build on a
hit, Homebrew on every entry, a key without the jemalloc version, jemalloc
off, a looser library check, no message) each fail 1 or 2.

Runs (workflow_dispatch of ci.yml with `remote_helper_e2e=true` only):

- 48462839766, head 25fad3ba1: macos-x64 failure. Cold cache, the three
  checksums of that commit OK, libevent and utf8proc built, then tmux's configure stopped:
  "configure: error: must give --enable-jemalloc or --disable-jemalloc" (on
  macOS tmux 3.8a insists on a choice and recommends jemalloc, as macOS
  calloc may not zero allocations). The build step failed after 75 s and the
  install step printed its own message, so the fast-fail path worked. Fixed
  in 81e9168d2 by building jemalloc as Homebrew does. macos-arm64 also
  failed here, in the app machine check's saved-password test ("screens:
  Add: the Machines page said nothing within 180000 ms"); its tmux step was
  Homebrew's as before (18 s), and the same leg passed in both runs below,
  so it is not this lane's. Every other job: success.
- 48464796538, head 81e9168d2, COLD cache: run success, every job success.
  macos-x64: restore 1 s ("Cache not found"), build 3 min 30 s (03:33:01 to
  03:36:31 UTC), save 1 s ("Cache saved with key: ..."), install 0 s
  ("an interactive login shell's tmux: /usr/local/bin/tmux", "tmux 3.8a");
  device check 32 passed, including the tmux attach test (D20); the whole
  job 10 min 24 s.
- 48467243321, head 81e9168d2, WARM cache: run success, every job success.
  macos-x64: restore 2 s ("Cache hit for: ...", about 1 MB), build and save
  skipped, install 0 s; device check 32 passed; the whole job 7 min 18 s.

b08663ebf after these runs changes only the workflow comment's wording.

Review round (independent review of ca197c952, five findings, all handled):

- MINOR, the install step's login-shell probe. Under pipefail and errexit
  `command -v tmux` ended the step with no message when the shell found no
  tmux. The probe now runs `command -v tmux || echo none` and the
  assignment ends in `|| true`, so a missing tmux, or a shell that fails,
  reaches the step's own error line ("finds none" / "finds nothing"). Shown
  on a stand-in shell: the old three lines exit 1 with no output for a shell
  without tmux and for one that fails; the new ones print the error line;
  with tmux found both pass.
- MINOR, the hand-kept recipe revision r1 in the cache key. Gone. The key now
  ends in `recipe-<digest>`: the first 12 hex digits of the SHA-256 of the
  build step's run text and env, as JSON. The unit test computes the digest
  from the step and fails, naming the new one, when the step changes, so an
  edited recipe cannot keep the old key and restore an older build. Taken
  over the other option (the recipe in a script keyed with hashFiles) to
  stay inside the lane's three files; the digest is derived, not kept by hand.
- NIT, the job header comment said Homebrew built the Intel tmux. It now says
  the tmux release Homebrew ships, built from pinned source; the test's
  wording follows.
- NIT, the restore step's `with` is now pinned whole (path and key only), so
  a lookup-only or fail-on-cache-miss option cannot be added unseen.
- NIT, commit 81e9168d2 is a CI-only change committed as `fix(remote)`.
  History stays (no amend). If the lane is squash-merged into the beta.33
  aggregate, the squash subject should be `ci(remote): ...`.

Each new pin was shown red without its fix, one mutant of the workflow at a
time: the probe without `|| echo none`, without `|| true`, the message
without the default, a recipe edit with the key left alone (red on the
digest only, naming the new digest), a `lookup-only` on the restore step,
and the whole previous workflow (red on the digest). The key changed, so the
first run on the new key builds cold.

Run of the review round, workflow_dispatch of ci.yml with
`remote_helper_e2e=true` only: 48472507969, head 73c2cc22c, COLD cache on the
new key: run success, all 13 jobs success. macos-x64: restore 1 s ("Cache
not found"), build 5 min 11 s (the runner was slower than on 48464796538),
save 1 s, install 1 s ("an interactive login shell's tmux:
/usr/local/bin/tmux", "tmux 3.8a"); device check 32 passed.

Cache scope: a branch's runs read its own caches and the default branch's,
so the first dispatch on each new branch builds once (about 3.5 minutes)
and later ones restore.

ADR-009 note (#320): CI workflow only, not on the ADR-009 path table. The
new steps keep the job's read-only permissions, add no secret, use only
GitHub's own actions pinned by commit, and run no downloaded code before
its SHA-256 has matched a value pinned in the workflow.
