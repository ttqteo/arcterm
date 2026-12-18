# Land anyway on a hold made by another agent's unsaved edits

Brainstorm: `.superpowers/brainstorm/force-land-dirty-hold/brainstorm.json`

## Intent

A run is sometimes held only because another agent has unsaved edits in files the run also changes, and those
edits do not clash with the run. Today you wait until that agent commits. With this change you can land the run now,
with one button, and the other agent's edits are kept.

## What runs today

- Land anyway (`wsh runs land <id> --force`) is offered only when the final stage failed (`attentionact.ts:139`,
  `runsheetmodel.ts:200`, `runsheet.tsx:1130`). Every other hold shows Land again.
- `force` reaches `landRun` but only skips `finalHold` (`pkg/orchestrate/land.go:277`). `land.Force` is kept across the
  engine's dirty-hold retry (`land.go:121-123`).
- A hold on unstaged edits that overlap the run's files is marked `Dirty` (`checkoutHold`, `land.go:527`;
  `clearEditedCopies`, `land.go:610`). `retryHeldLands` requeues it on each watchdog tick once the checkout is clean
  (`land.go:159`), so such a run lands by itself when the other agent commits.
- For files listed in `.arc/union-merge`, the land already carries an overlapping edit across the merge:
  `carryableEdit`, `carriedEdit.onto`, `setAsideEdits`, `restoreEdits`, `putBackEdits` (`landunion.go:169-337`).
  `unstagedOverlap` tries the carry only for union files (`land.go:571`).

## Design

### What force does to the edits

On Land anyway, the press sends the files its confirm named (builder question 1). Each of those files whose unsaved
edit merges cleanly onto the run's version is set aside, the run merges, and the edit is put back on top. An
overlapping file the press did not name, or an edit that clashes, holds the land, and the hold names it.

The carry belongs to that press only. It is not saved on the `RunLand`: the engine's dirty-hold retry
(`requeueCleanedLand`, `land.go:189`), the land line (`landline.go:115`, `:302`) and the resolver
(`landresolver.go:38`, `:122`, `:152`) carry nothing, even though they reuse `Force`. A Land anyway pressed on a
failed final stage, and a lead's `wsh jarvis complete --force-land`, carry nothing either. A forced land that held on a
clash needs a second press once the clash is gone.

This widens today's union-merge carry: for the named files, `unstagedOverlap` tries `carryableEdit`, not only for union
files. The carry list must reach every place that reads the overlap in that land: `checkoutHold` through
`landPrecheck` (called at `land.go:290` and `land.go:319`) and `clearEditedCopies` (`land.go:332`). Otherwise the
precheck holds before the carry is tried. If the press's land queues (another land has the project's turn), the
carry list travels with the queued land and is dropped once that land ends, landed or held.

### Guards on the carry

- A file outside `.arc/union-merge` carries only on a fully clean 3-way merge. The add-only resolve
  (`resolveAddOnly`) stays for union files only: it is right for CHANGELOG lines but can duplicate or misplace code.
- Just before `setAsideEdits` resets a file, the land reads it again. If it changed since `carryableEdit` read it,
  the land holds (as a dirty hold) and resets nothing. This closes the window where an agent's write would be lost.
- Agent's call (builder question 2): the merge window is guarded too. Before `putBackEdits` writes an edit back, and
  before `restoreEdits` writes it back after a failed merge (`landunion.go:292-337`), the land checks that the file
  still holds what the land left there: the merged HEAD version, or HEAD before a failed merge. If the agent wrote it
  meanwhile, the land writes nothing, keeps the saved copy under `arc-carried/<run>`, and a note says where.
- The landed run notes each carried file (`land.Notes`).
- Agent's call (builder question 3): no message to the other agent. The engine does not know which session made the
  edit, and Claude Code's Edit refuses to write a file changed since it was read, so the agent re-reads it. The landed
  run's notes are the record.

### Which holds get it

Land anyway replaces Land again only on a hold made by unstaged edits to files the run changes. Staged changes, a git
operation stopped mid-way, the wrong branch and a differing untracked file keep Land again: none of them can be
carried. A failed final stage keeps Land anyway, as today.

The server marks this hold with a new `RunLand` field (for example `Carryable`, or a list of the overlapping
files), so the UI never matches the reason text. The attention item for a held land carries what the UI needs to
choose the button and to name the files in the confirm.

Agent's call (builder question 4): the watchdog's dirty-hold retry (`requeueCleanedLand`) saves the current list of
overlapping files on the held land whenever it changes. The confirm then names the files as they are now, and runs
held before this change get the field on the next tick.

### Button and flag

The same Land anyway button and the same `--force` flag. On this hold, Land anyway replaces Land again (Land again
is useless there: the engine retries by itself once the edits are committed). The press also sends its files: a list
in the land rpc (`LandRunCommand`), and a matching flag on `wsh runs land` (for example `--carry <files>`, with
`--force`). Without that list, force carries nothing.

### Where the button shows

Every place Land again shows today, through the shared act: the Needs you strip, the Brief, the pet, the Sidecar and
the run sheet (`attentionact.ts`, `runsheetmodel.ts`, `runsheet.tsx`, `petacts.ts`). `landNeedsForce` (today: reason
is the failed-final hold) also returns true for the new hold. The run sheet's `next` line says what Land anyway does
on this hold.

### The confirm

Land anyway asks first, as today (`confirmForceLand`, `landrun.ts:63`). On this hold the confirm says:
"Lands <run> now. The unsaved edits to <files> are kept and put back on top of the merged files. An edit that clashes
stops the land." On a failed final stage the confirm reads as today. `confirmForceLand` needs the hold kind and the
files, not only the run's name.

### After the land

- Landed: the notes name each carried file.
- An edit that does not merge cleanly: the land holds again, the file is named, and nothing in the checkout changes.
- An edit that stops fitting after the merge stays saved under the git dir (`arc-carried/<run>`), and a note says
  where, as `putBackEdits` does today.

## Left to the builder

- The `RunLand` field's name and shape, and its wire through `task generate` (never hand-edit generated files).
- Go tests in `pkg/orchestrate` (run with `node scripts/verify.mjs ./pkg/orchestrate`):
  - force carries a clean edit to a non-union file, and the edit is in the checkout on top of the merge;
  - a clashing edit holds with the file named, and leaves the file byte for byte as it was;
  - an edit that changed between the read and the reset holds and loses nothing;
  - an add-only overlap in a non-union code file holds under force (no add-only resolve outside union files);
  - without force, the hold is unchanged;
  - an overlapping file the press did not name holds;
  - the carry does not survive a retry: a forced land that held on a clash carries nothing when the engine retries
    it, and a failed-final force carries nothing;
  - the put-back guard: a file the agent wrote during the merge is not overwritten, and its saved copy stays.
- `attentionact.test.ts`, `runsheetmodel.test.ts`, `petacts.test.ts` and `landrun` tests for the label, the `next`
  line and the confirm text.
- `wsh runs land --help` and `docs/guide/orchestrator.md` say what `--force` now covers. The orchestrator wake text
  in `queue.go:137-141` still speaks only of the failed final, which stays true.
- A `CHANGELOG.md` line under Changed.
- A `docs/hand-checks.md` line: press Land anyway on a live dirty hold, and check the other agent's edit is still in
  its file on top of the landed version.

## Background

- An earlier session (2026-10-09) suggested not merging into the shared checkout at all (a separate landing path).
  The judge dropped "move the branch, not the checkout" here: the dirty files still need the same 3-way merge.
- An earlier session (2026-10-20) suggested sessions commit sooner, so dirty holds clear by themselves.

## Decisions made for the plan (2026-12-18, autonomous run)

The builder's calls the spec left open, each with why. Nobody was at the cockpit; these are the calls I would
recommend.

1. **Wire names.** `RunLand.Overlap []string` (`json:"overlap,omitempty"`): the files whose unsaved edits in the
   checkout hold the land. `AttentionItem.Overlap []string` (`json:"overlap,omitempty"`): the same list on the held
   land's item. `CommandLandRunData.Carry []string` (`json:"carry,omitempty"`): the files one press carries. Why: the
   UI rule is "Land anyway when the hold has an overlap", and the confirm names the same list, so one list is the
   single source; a `Carryable` bool beside it would be a second source for one fact.
2. **When `Overlap` is set.** Only on a hold made by unstaged edits to files the run changes: the `unstagedOverlap`
   hold from `checkoutHold` and `clearEditedCopies`, a clash under a carrying press, and the re-read guard's hold
   (decision 6). Staged changes, a stopped git operation, the wrong branch, an untracked file that differs and every
   other hold leave it empty, so they keep Land again. The list is bare repo-relative paths as git names them.
3. **A separate engine entry for the press.** `LandRun(ctx, channelID, runID, force)` stays as it is for every
   existing caller (wshserver's `landRun` seam and `sealThenLand`, so `wsh jarvis complete --force-land`, and the
   tests). A new `LandRunCarrying(ctx, channelID, runID string, carry []string)` is a forced land that carries the
   named files. Both delegate to one unexported function. Why: the carry belongs to one press only; with its own entry,
   no path that reuses `Force` (the retry, the land line, the resolver, the lead's complete) can pass a carry list by
   mistake, and the wshserver seam and its tests keep their signature.
4. **How a queued press keeps its carry.** In process memory: a map from run id to the press's list, written by each
   press (a press without a list clears it) and read when the land driver gives that land its turn. It is deleted as
   soon as the land leaves `queued`: landed, held, resolving, or an error. It is never on the `RunLand`. A wavesrv
   restart drops it, and the land then holds on the overlap and needs a second press. Why: the spec keeps the carry
   off the `RunLand`; losing a one-press permission on restart errs toward holding, which loses no edit.
5. **The clean-merge rule outside `.arc/union-merge`.** A file the press named that is not a union file carries only
   when `git merge-file` reports zero conflicts, both for the run's version (`runVersion`, when HEAD is not yet in the
   branch) and for the edit on top (`carriedEdit.onto`). The add-only resolve stays for union files. A file that is
   both a union file and named keeps the union rule. `mergeFileDiff3` returns `git merge-file`'s conflict count,
   which it throws away today. `carriedEdit` records the rule it was read under, so `putBackEdits` applies the same
   rule after the merge. The press's list only filters git's own overlap listing, so a
   path in the request never reaches the filesystem by itself.
6. **The re-read guard covers every carried file, union files included.** Just before `setAsideEdits` resets the
   files, it reads each one again and compares it byte for byte with what `carryableEdit` read. If any changed, it
   removes the copies it saved, resets nothing, and the land holds dirty, with `Overlap` naming the changed files. Why
   union files too: the same window loses a CHANGELOG line the same way, and a hold that retries itself costs nothing.
7. **The put-back guards cover every carried file too.** `putBackEdits` writes an edit back only while the file holds
   HEAD's (merged) version. `restoreEdits` writes it back after a failed merge only while the file holds the pre-merge
   HEAD version. The check uses `hash-object` against the commit's blob, as `sameAsBranch` does, so a CRLF checkout
   matches. A file the agent wrote meanwhile is left alone, its saved copy stays under `arc-carried/<run>`, and a note
   says where. `restoreEdits` returns its notes, and the failed merge's hold appends them to its reason, since a held
   land shows its reason and not its notes.
8. **Which carried files get a note.** A landed land notes each file the press named and carried ("kept the unsaved
   edit to <file>: it is back on top of the merged file"). Union files carried without being named stay silent, as
   today. Why: the note is the record of another agent's code edit; a union carry (a CHANGELOG line) happens on many
   lands and would bury it. This narrows the spec's "notes each carried file" to the press's files.
9. **The hold reason under a carrying press.** It lists the overlap as today ("the checkout has unstaged edits to files
   the run changes: …"), and a file the press named that could not carry reads "<file> (does not merge cleanly)", so
   a second press is not tried on a clash that is still there. An overlapping file the press did not name keeps its
   bare name. `Overlap` holds the bare paths.
10. **The watchdog keeps the list current.** On a `Dirty` hold whose precheck still holds, `requeueCleanedLand` saves
   the precheck's `Reason` and `Overlap` when the `Overlap` differs from the saved one. `Dirty`, `Force` and the rest
   stay as they are. A hold that is not `Dirty` (a failed final) is never rewritten. `retryHeldLands` skips
   `Fixture` lands, as the land driver does, or it would rewrite a CDP fixture's hold.
11. **The boundary checks.** `LandRunCommand` refuses `Carry` without `Force`. `wsh runs land --carry <files>` (a
   string slice: comma-separated or repeated) is refused without `--force`.
12. **The attention item and its why.** `landHeldItem` copies `run.Land.Overlap` to the item. On that hold its why
   reads: "The work is on wave/<id>. It lands by itself once those edits are committed; Land anyway (`wsh runs land
   <id> --force --carry <files>`) lands it now and keeps them on top."
13. **The UI.** `landNeedsForce` takes the land (`reason`, `overlap`) and is true for the failed final or a non-empty
   overlap. `confirmForceLand` takes the run's name and the overlap. With an overlap it shows the spec's text and is
   not marked destructive, since the carry keeps every edit. The failed-final confirm reads as today. Every Land
   anyway press on an overlap hold sends `carry = overlap`, through `landAgain(channelId, runId, force, carry)`. The
   run sheet's `next` line on that hold: "Land anyway lands it now and keeps those edits on top; it also lands by
   itself once they are committed".
14. **The rendered check.** A new CDP scenario `land-anyway-dirty` seeds one done run with a held land (`dirty`,
   `overlap`, the overlap reason, and `fixture: true`, so neither the land driver nor the watchdog touches it). It
   opens the run's sheet and checks the button, the `next` line and the confirm text. It cancels the confirm and
   checks that the land is unchanged. Then it checks that the Brief's Waiting row and the Needs you strip's row offer
   Land anyway. It runs no dag and starts no agent. No scenario draws the pet's peek or the Sidecar: their model tests
   and a `docs/hand-checks.md` line cover them.
