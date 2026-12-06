# Kael sync 12-04, chunk 16 (2 of 3), the conductor brakes: fix round 1

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/conductor/... ./pkg/jarvis/... ./pkg/jarvisstate/... ./pkg/effortstore/... ./pkg/wavevault/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `go build ./... && node --check scripts/cdp/scenarios-conductor-band.mjs && node --check scripts/cdp/scenarios-conductor-card.mjs`
**Final:** `node scripts/cdp/final-verify.mjs conductor-band conductor-waiting conductor-card`

The Final of round 1 passed 15 of 19 steps (`conductor-waiting` passed whole). The four that failed are defects in
the scenarios, not in the product. The screenshots in the run's `final-shots/.../1/cdp-shots/` show what the app drew.

- **`conductor-card` steps 1 and 2: the cards are not on the Cockpit.** The fixture roster's two rows are
  `state: "working"` with no `activity`. The Cockpit leaves an agent off its grid until it has something to show
  (`hiddenAgentIds` and `cardHasContent`, `frontend/app/view/agents/cockpitsurfacemodel.ts:148-169`: a transcript
  entry, `previousInfo`, `asking`, or `working` with an `activity`). The shot `conductor-card-driving.png` shows
  "No agents running" and "0 working". A real conductor has transcript entries, so the rule stands. The fixture gives
  each row an `activity` and a `stateSince`, as `conductor-band`'s `rosterRow` does.
- **`conductor-band` step 5: "the confirm is still open after Cancel".** The check reads the topmost
  `[role="dialog"][aria-modal="true"]` and asks whether its text holds the initiative's title. The brief sheet is a
  `ModalShell` `variant="sheet"` (`frontend/app/modals/modalshell.tsx:204-205`, `briefrunsheet.tsx:118`), so once the
  confirm closes the topmost dialog is the sheet, whose header shows the same title. The check cannot pass. The
  `asked` check has the same flaw: it would pass with no confirm drawn. The server's record was right (checkin still
  true, not stopped), and `stop-confirm.png` shows the confirm with Cancel.
- **`conductor-band` step 6: the band read is the check-in's.** It shows controls `keep-going`/`stop`, the word
  check-in and no report. The sheet's effort is read from the cache by `oref` (`initiativeedits.ts:239`), and the
  band is keyed by `oref` (`initiativesheet.tsx:509`), so a sheet cannot draw another initiative's record. The shot
  `finished-folded.png`, taken just after the read, shows the finished band right (done, Acknowledge, the folded
  report, "Show the whole report") over a sheet still fading in. `openSheet` returned as soon as any sheet held a
  band, and `readBand` reads the first band in the document. That was the check-in sheet still leaving. Neither
  checks which initiative the band belongs to, and step 6 ignores `closeSheet`'s result.

Rules: change only the two scenario files. Never run prettier on `scripts/*.mjs`. An agent of this run runs no CDP:
check with `node --check`; the Final runs the scenarios. Keep every step's name and what it asserts; this round makes
the reads find the right element, and lowers no bar.

### Task 1: conductor-card: fixture rows the Cockpit draws
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-conductor-card.mjs`

- In `rows(ctx)`, give both rows (the conductor's and the worker's) an `activity` string (for example
  `"Reading the plan"`), and a `stateSince: Date.now() - 60_000`. They then pass `cardHasContent` and are drawn.
  Read `frontend/app/view/agents/cockpitsurface.tsx:298-353` (`filterAgents`, `hiddenAgentIds`, `isBackgroundedRun`,
  `cardMatchesChip`) and make sure nothing else keeps them off the grid. The project filter must be "All projects",
  `liveOnlyAtom` is false by default, and the status chip must be one that shows a working agent. If the scenario
  must set any of these, set it in `prepare` and put it back in teardown, as the `cockpit.view` key is.
- In `prepare`, after `h.goto("cockpit")`, wait up to 10 s for both cards
  (`[data-cockpit-surface] [data-agent-id="<id>"]`). If they never come, the step fails with a detail naming what
  the page held: the count of `[data-agent-id]` cards on the surface and the header's counts. That makes a fixture
  problem read as one, not as "the line reads null".
- Step 2 must still find the card after its `loadBriefing()`, without a reload. If anything in the step reloads the
  page, it calls `prepare` again first.

Acceptance: `node --check scripts/cdp/scenarios-conductor-card.mjs`. In the next Final, scenario `conductor-card`
steps 1–2 pass.

### Task 2: conductor-band: the confirm and the sheet read by what they are
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-conductor-band.mjs`

- **The Stop confirm, step 5 and teardown.** Find the confirm by its own words, not as the topmost dialog. It is
  the `[role="dialog"][aria-modal="true"]` whose text holds `stopConfirm`'s message for the initiative
  (`frontend/app/view/jarvis/conductorband.ts:132`; it starts `Stop <title>? The conductor starts nothing new`). The
  title alone is not enough, because the sheet shows it too. Use it for `asked`, for the Cancel button search and for
  `gone`. Replace `sleep(800)` with an `until` of up to 3 s for no dialog to hold that message, which also outlasts
  the panel's exit motion. When it is still drawn after that, the detail says so and gives the count of
  `[role="dialog"][aria-modal="true"]` in the document. Teardown's "close the confirm" uses the same finder.
- **The sheet of the initiative opened, steps 2–7.** `openSheet(h, oid)` waits until exactly one
  `[data-jarvis-brief-sheet="effort"]` is in the document, its header holds that initiative's title (pass the key or
  the title in), and it holds a chunk row and the band. `BAND` and `readBand` read the band inside that sheet. Where a
  step expects a phase, wait for the band's `data-conductor-band` value too. Step 6 waits for the finished phase, which
  `conductorBand` gives (read `conductorband.ts` for the value), before its first read.
- **`closeSheet`'s result is checked.** In steps 5 and 6, a sheet that did not close fails the step with a detail
  saying so, and the step does not read on.
- Keep step 6's assertions (first lines folded, toggle `folded` then `open`, Acknowledge, the word `done`, the
  whole report once unfolded) and step 5's (row word `check-in`, controls `keep-going` and `stop`, the server's
  record checkin true and not stopped).

Acceptance: `node --check scripts/cdp/scenarios-conductor-band.mjs`. In the next Final, scenario `conductor-band`
steps 1–7 pass.
