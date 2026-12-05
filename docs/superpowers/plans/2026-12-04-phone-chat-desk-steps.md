# Phone chat draws the desk's Chat steps

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-04-phone-chat-desk-steps-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/... ./cmd/remotepreview/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs remote-chat-steps remote-phone-stream remote-phone remote-phone-new remote-hand`

The phone's `projectors.js` is generated: `node scripts/sync-remote-web.mjs` (also `task sync:remoteweb`) bundles
`frontend/app/view/agents/remoteprojectors.ts` with esbuild; never hand-edit it, regenerate it in the task that changes
its inputs. Phone JS tests run with `npx vitest run pkg/remotemode/web/<file>` (node, no DOM). Kael's 494bb9173
(`git show 494bb9173`, on `kael/main`) is the same idea on its own desk files (`transcriptlayout.ts`, `transcript.js`):
read it for the drawing and the stable keys, but main bundles `chatItems` (`chatmodel.ts:374`) and the step model, not
Kael's layout. Go tests on Windows need `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`.

### Task 1: Cut the desk Chat model's two store imports
**Depends on:** none
**Chunk:** Phone chat draws the desk's Chat steps (bundle chatsteps/chatstepsummary into projectors.js)
**Files:** `frontend/app/view/agents/docreview.ts`, `frontend/app/view/agents/docreviewparse.ts`, `frontend/app/view/agents/chatdocreview.ts`, `frontend/app/view/agents/agentsidebarmodel.ts`, `frontend/app/view/agents/normpath.ts`, `frontend/app/view/agents/chatruncards.ts`
Spec "Bundling the desk's model", the two edges. Behaviour unchanged.
- `parseDocReview` (and the types it needs) move from `docreview.ts` (`:69`; the file imports jotai at `:12`) to a new pure `docreviewparse.ts`; `docreview.ts` re-exports them so its other importers do not change; `chatdocreview.ts` (`:11`) imports from `docreviewparse.ts`. Move the tests of `parseDocReview` with it if they sit in `docreview.test.ts`, or leave them importing through the re-export.
- `normPath` moves from `agentsidebarmodel.ts:60` to a new pure `normpath.ts`; `agentsidebarmodel.ts` re-exports it; `chatruncards.ts` (`:10`) imports from `normpath.ts`.
- Before moving, grep every importer (`import type` and re-exports included).
- Acceptance: `npx vitest run frontend/app/view/agents/docreview.test.ts frontend/app/view/agents/chatmodel.test.ts frontend/app/view/agents/agentsidebarmodel.test.ts` (whichever exist) pass unchanged; Check passes.

### Task 2: Bundle chatItems and the step model for the phone
**Depends on:** Task 1 (the bundle can only take chatmodel.ts once its two store imports are cut)
**Chunk:** Phone chat draws the desk's Chat steps (bundle chatsteps/chatstepsummary into projectors.js)
**Files:** `frontend/app/view/agents/remoteprojectors.ts`, `Taskfile.yml`, `pkg/remotemode/web/projectors.test.js`, `pkg/remotemode/web/static/projectors.js`
Spec "Bundling the desk's model".
- `remoteprojectors.ts` exports `chatItemsFor(runtime, lines)`, returning `{ entries, items }` from one projection: `entries` is `projectFor(runtime, lines)` (the phone's permission card and live-step check read them), `items` is `chatItems(entries)`; both `[]` for a runtime with no projector, as today. It re-exports `groupCompact` (`compacttimeline.ts:86`), `stepRows`, `foldOf` and `stepOf` (`chatsteps.ts:188`, `:211`, `:248`), `stepSummary` and `stretchTime` (`chatstepsummary.ts:199`, `:236`). Keep `projectFor`.
- `projectors.test.js`: (a) the existing rebuild-equals-committed check stays; (b) purity: the test builds with `{ ...projectorsBuildOptions(), write: false, metafile: true }` (`projectorsBuildOptions` is already exported, `scripts/sync-remote-web.mjs:110`; the script and the bundle's format do not change), and no metafile input is `react`, `react-dom`, `jotai`, `jotai/*`, `motion`, `lucide-react`, `@tauri-apps/*`, or under `frontend/app/store/`; on a failure it prints the import chain (`imports` in the metafile) that reached it; (c) every metafile input under the repo and outside `node_modules` is listed in `Taskfile.yml`'s `sync:remoteweb` `sources` (`Taskfile.yml:347-369`); (d) `chatItemsFor` gives `you` and `agent` items for both a claude and a pi transcript (the two the existing "projects claude and pi lines" test builds).
- `Taskfile.yml`: `sync:remoteweb` `sources` become the bundle's real inputs (drop the type-only `agentsviewmodel.ts` only if the metafile no longer lists it; it will now, as `compacttimeline.ts` imports values from it).
- Regenerate `projectors.js` with `node scripts/sync-remote-web.mjs`.
- Acceptance: `npx vitest run pkg/remotemode/web/projectors.test.js`.

### Task 3: A fixture transcript with every kind the phone draws
**Depends on:** none
**Chunk:** Phone chat draws the desk's Chat steps (bundle chatsteps/chatstepsummary into projectors.js)
**Files:** `cmd/remotepreview/testdata/transcript-kinds.jsonl`, `cmd/remotepreview/main.go`, `cmd/remotepreview/main_test.go`
- `transcript-kinds.jsonl`: Claude Code records (copy the record shapes from the other `testdata/*.jsonl` and from `frontend/app/view/agents/transcriptprojection.test.ts` fixtures) holding, in order: a prompt; a slash command with args; a skill; a `!` command with output; a working turn of 12+ reads, greps and edits that folds; a Bash call with output; an `Agent` spawn (`subagent_type`, `description`) and its `<task-notification>` finish; a reply; a compaction; an interrupt; a message Arc typed (the shape `readSent`, `chatmodel.ts:207`, reads); a last reply. Every record carries a `uuid`.
- `main.go`, chat fixture only (the main fixture and its lists do not change): a new takeable listed agent, tab `fx-kinds` (a constant beside `streamTab`, `:113`), added to `fixtureAgents`' chat branch (`:911`) after `fx-stream`, not handed (so the chat fixture keeps its two hand-overs and `remote-phone-stream`'s `LIST_READY`, `scenarios-remote.mjs:2221`, still holds). `tabTranscripts` (`:121`) maps it to `transcript-kinds`. `newPreview` (`:216`) holds its last lines in `p.held`, the ones after the folding turn (from the Arc message on, at least 3), so they arrive one per `streamHoldStep` after the take and the scenario sees lines land on an open chat.
- `main_test.go`: `TestFixtureChat` (`:1251`) wants 4 listed agents with `fx-kinds` takeable, not handed, idle, holding `transcript-kinds`' lines, and `p.held` holding both tabs; `TestPreviewStreamProjectsBoards` (`:162`) wants 6 embedded transcripts. Any other test the new agent or file breaks follows; `TestFixtureHanded` (`:103`) and `TestFixtureAgents` (`:311`) are main-fixture lists and stay as they are.
- Acceptance: `go test ./cmd/remotepreview/...`.

### Task 4: The phone draws items, steps and folds
**Depends on:** Task 2 (draws from chatItemsFor and the step helpers it bundles), Task 3 (its tests read the fixture transcript)
**Chunk:** Phone chat draws the desk's Chat steps (bundle chatsteps/chatstepsummary into projectors.js)
**Files:** `pkg/remotemode/web/static/chatsteps.js`, `pkg/remotemode/web/static/chatstepsmodel.js`, `pkg/remotemode/web/chatstepsmodel.test.js`, `pkg/remotemode/web/static/chat.js`, `pkg/remotemode/web/static/chatmodel.js`, `pkg/remotemode/web/chatmodel.test.js`, `pkg/remotemode/web/static/sw.js`, `pkg/remotemode/web/static/phone.css`
Spec "What the phone draws", "Keys, place and what is open", "Cost", "Files on the phone".
- `chatstepsmodel.js` (pure, tested): the stable item key (first entry's record uuid, else first tool-use id, else the content signature `chatmodel.js:191` uses today); the item's render signature (what changes when the item grows: its parts, its steps and their marks, its prose, the live step, and which of its folds and cards are open); which items and steps open (a fold, a Bash/PowerShell step with output, a `!` card; edits, reads, searches and other tools never); the fold row's text from `stepSummary`/`stretchTime`; reading open state from a `Map` keyed by stable key + part/step index.
- `chatsteps.js`: draws, with the page's `h` helper:
  - `you`: the bubble; a slash command or skill (`slash`) as a chip with its name and args; a `terminal` command (`/config`, `/usage`) as the same chip with no args card; a `/btw` as its chip with the side answer as prose under it; a `!` command as a card with its folded output (`shell`); a `chunk` as a one-line divider over the bubble; a `switchNote` message drawn as Arc's card (as `sent`), not as the person's bubble. `asleep` and `lost` come from desk stores the phone does not have, so they never appear; nothing to draw.
  - `sent`: Arc's card (header and lines, or `markdown` drawn with `replyTree`).
  - `agent` parts: prose via `replyTree` as today (keep the reply-tree reuse `chatItems` does with `st.trees`, `chat.js:605-607`); work as fold rows and step rows; the subagent step with type and description; the ask part keeps `chatAskCard`; every other part as prose.
  - `marker`: the compaction and interrupted dividers, and the finished-task notice (`notification`, `chatmodel.ts:101`, `:580`) as a one-line row with its outcome; skip `memlint` (out of scope).
  - Step rows are the `[data-chat-action]` rows with `data-mark`, `.act-verb`, `.act-target`, `.act-tail` and the `live` class, as `actionRow` (`chat.js:275`) draws today, so the readers of them keep working; a closed fold draws only its fold row. Data attributes for the scenario: `data-chat-fold`, `data-chat-fold-open`, `data-chat-step`, `data-chat-step-kind`, `data-chat-step-output`, `data-chat-command`, `data-chat-bang`, `data-chat-sent`, `data-chat-subagent`, `data-chat-divider`, `data-chat-notice`; keep `data-chat-user`, `data-chat-action`, `data-chat-reply`.
- `chat.js`:
  - Build `{ entries, items }` with `chatItemsFor` only when the lines change (a `lines` event or a page) and keep it in `st`; `drawBody` (`:600-604`) re-projects every draw today and stops doing so. A draw that only toggles a fold reuses them.
  - `drawPlan` keys are `<stable key>|<render signature>` (plus `|live` as today), so an agent item that grows or has a fold toggled is redrawn while every other node is kept; the open map is keyed by the stable key alone. Keep the open map in `st` (rebuilt on `openChat`).
  - The live step: with the agent working, the last step of the last `agent` item, when it has no result, draws as running (verb, target, ticking elapsed), its stretch open; this replaces `pendingLast`/`st.live` (`:609-611`) and the elapsed tick reads it. The permission card: with the agent in `permission`, that pending last step is left out of the drawn rows (the card shows it in full), replacing `items.pop()` (`:613-615`); `permissionCard(entries, …)` and `permissionBlock(entries)` read the `entries` from `chatItemsFor`.
  - Keep the reader's place (`anchorNode`, `:577`; `STICK_PX`; finger-down), including when a fold above the reader opens or closes: that draw anchors like an older page does.
  - `chatmodel.js`'s old `chatItems` (`:200`) goes if nothing else uses it (grep first); its tests follow.
- `sw.js` `SHELL` (`:5-21`) lists the new files; styles in `phone.css` after the chat rules (`:848`) from tokens only.
- Acceptance: `npx vitest run pkg/remotemode/web/chatstepsmodel.test.js pkg/remotemode/web/chatmodel.test.js`: `chatItemsFor` over `transcript-kinds.jsonl` gives the kinds above (a fold with its summary, the Bash step with output, an edit step with none, the subagent step, the finished-task notice, both dividers, the sent item); a key survives prepending a 200-line page and trimming at 2000; the render signature changes when an agent item gains a step and when one of its folds opens, and not otherwise; open state survives a rebuild. Shown by `remote-chat-steps` and `remote-phone` steps 8–10 (Task 5).

### Task 5: Scenarios, docs and changelog
**Depends on:** Task 4 (its steps read the markup Task 4 draws)
**Chunk:** Phone chat draws the desk's Chat steps (bundle chatsteps/chatstepsummary into projectors.js)
**Files:** `scripts/cdp/scenarios-remote.mjs`, `docs/remote-phone.md`, `docs/hand-checks.md`, `CHANGELOG.md`
- New scenario `remote-chat-steps` in `scenarios-remote.mjs`, added to the list `remoteScenarios` returns (`:2628-2630`; `scenarios.mjs:70` imports it), on the pattern of `remote-phone-stream` (`:2203`): chat fixture, takes `fx-kinds` from its agent row (Task 3). Steps: 1. as soon as the chat draws, the folded stretch shows its summary and time; shot. 2. tapping it opens its step rows (recording whether it opened before the first held line landed); an edit row is one line with no `data-chat-step-output`; shot. 3. the Bash step opens to its output. 4. the slash command chip and the skill chip are drawn, and tapping the `!` card opens its output. 5. the subagent step reads its type and description, and the finished-task notice row is there. 6. once the held lines have landed: Arc's message card and both dividers are drawn; shot. 7. the fold opened in step 2 is still open after the held lines landed, and the reader's place held (the node under the reader moved by at most 1 px). 8. with the reader scrolled below it, closing and reopening a fold above keeps the node under the reader within 1 px.
- `remote-phone-stream`: `PHONE_CHAT_ITEMS` (`:2159`) reads the new top-level item nodes. Its steps count appended items; with folds, finished work joins the item before it rather than adding nodes, so count what the held lab-notes lines do add (or count step rows as well) and keep each step's claim.
- `remote-phone`: `PHONE_CHAT_READ` (`:507`) also reads folds (`data-chat-fold`, its summary, open or not). Step 8 (`:1098`, vault-sync) opens the stretch if it is folded and then asserts its step rows' verbs and the `git push` row as they now read; step 9 (phone-chat, working) keeps asserting the live running step row with its elapsed; step 10 (siem-deploy) keeps asserting no step row with the command the permission card shows. `remote-phone-new` (`:1701`) reads `PHONE_CHAT_READ` too (`:1897`, `:1939`): it still passes. `remote-hand` still passes.
- `docs/remote-phone.md`: a paragraph in "Hand an agent to the phone" (`:214`, it has no chat section) on what the chat shows, that edits stay one line, and that a command opens to its output. `docs/hand-checks.md`: a line under today's heading for reading a real long session on an iPhone (folds, opening a command, scrolling while it works).
- `CHANGELOG.md` Unreleased `Changed`: the phone's chat reads like the desk's Chat (folded steps with a summary, commands, subagents, compactions), with edits kept to one line.
- Acceptance: `node --check scripts/cdp/scenarios-remote.mjs`; `node scripts/cdp/final-verify.mjs remote-chat-steps remote-phone-stream remote-phone remote-phone-new remote-hand` (Final).
