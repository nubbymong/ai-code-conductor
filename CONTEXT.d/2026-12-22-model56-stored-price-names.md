## 2026-12-22 -- Stored price names of turns read before the price list knew their model (#843)

- A turn is stored with the name of the price it takes, and the daily, hourly
  and per-session totals keep the first such name of each row. A turn of a
  model the list did not hold yet took the closest older name for good
  (claude-opus-5-6 under claude-opus-5).
- Fix: whenever the worker is given a price list (at its start, and when a
  newer one arrives), stored names move where the list now matches the model
  more closely: its own name, or a longer name it starts with. One rule
  (toPriceModel, compared in closerPriceModel). Events, the daily and hourly
  totals and per-session models change in one transaction, and so do the totals
  a rebuild is filling, so it cannot bring an older name back. The older
  builds' totals are left as they are.
- A name at the same four rates as the stored one is left: the figure is the
  same, and a later list may hold only the stored one (a fetched list holds
  dated ids that the built-in table has not, so a turn moved to one had no
  price at a later start until the fetch answered). A later list that charges
  the two names differently moves it then.
- A list that is empty or shorter moves nothing. A write that fails moves
  nothing, is logged once, and the next list tries again.
- The worker keeps, for its run, the list of the last re-key that ran to its
  end, and does not read the tables for that same list again (it is set at the
  start and again when the fetch answers, often unchanged). After a failure the
  same list is read again.
- The re-key was chosen over changing the totals' upserts: it runs before
  anything is read with the new list, so later turns land on the new name (or,
  at the same price, stay in a row under the stored one), and one rule covers
  live reading, the rebuild and an account's stamp. A list that could not be
  written leaves later turns of those rows under the old name until the next
  list, which puts them right together.
- No assistant is named: the rows that can move are the ones stored under
  another name than their model, which only a by-prefix price name produces.
- An open Tokenomics page is told (the existing index-complete message) when a
  name moved, so it reads again. A session's open detail panel keeps what it
  showed until it is opened again, as before.
- Cost of the read with nothing to move: about 50 ms at 200,000 stored turns
  (Node's SQLite, developer PC). Moving 50,000 of them took about 0.35 s.
- Left open: a turn whose model matched no name at all is stored under its own
  name and is not moved, so a dated id of a new family stays without a price
  until the list holds that exact id. Haiku 5.5's price by prompt length is
  unchanged. A total stored under a dated id (opened while such a list was
  loaded, or moved there because the two were charged differently) has no price
  under the built-in table alone, until the fetched list is read. Nothing of
  this plan is left for a later PR.
- No path of ADR-009 is touched.
