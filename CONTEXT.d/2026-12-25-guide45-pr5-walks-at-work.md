## 2026-12-25 -- GUIDE45: walks with assistants at work and with things outside the window

**What landed.** Walks of the two assistants side by side, of each one
reviewing the other's changes, of the GitHub panel and of the Copilot credits
figure, recorded from the built app on the hosted runners.

- GitHub's answers on the runner come from a small stand-in that the run makes
  itself: a certificate, the name `api.github.com` pointed at this machine and a
  server, all gone with the run. The app's address of GitHub is unchanged, no
  safety switch is turned off, and no door for tests is in the app. The file
  refuses to run anywhere but on a hosted runner, and a test holds that.
- The assistants and review walks use the recorder's sample command line
  programs. One made-up turn, an assistant asked to have the other review its
  changes, is written into the stage's own copies of them, and the review
  walk's second session takes up a conversation from the sample data, so it
  has something on screen.
- Everything on screen is made up: the person, the repository, the pull
  request, the checks, the reviews, the usage figures and the findings.

**Not finished.** The web page walk stays without steps: the recorder
photographs the app's main window only, and a session's web page is a page of
its own. The Snap walk stays without steps: on the runner no overlay showed in
the half minute after Rectangle was chosen, so there was nothing to photograph.
The Excalidraw walk waits for the web page one. The dynamic workflows walk stays
without steps until a session card counts the agents.

**ADR-009 note.** Touches scripts that only run on a hosted runner: a stand-in
for `api.github.com` that writes the machine's hosts file and trusts a
certificate made in the run, and hooks that write into the recorder's own stage.
An attacker should try to make the stand-in run on a person's computer (a set of
environment variables alone must not be enough), to find a key or certificate
left in the artifacts, and to find a real address, account or repository in a
recorded picture.

**Left for later pull requests.** The guide's page; accepting a run's packs into
the build; the walks of the other groups; the answers and the app's own
knowledge.

## Lines for the beta.45 entry

- What is new: nothing yet. No screen a user sees has changed.
- App knowledge, tips, README: nothing is made untrue by this change.
