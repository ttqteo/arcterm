# Phone chat draws the desk's Chat steps

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-04-phone-chat-desk-steps-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/... ./cmd/remotepreview/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs remote-chat-steps remote-phone-stream remote-hand`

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
**Files:** `frontend/app/view/agents/remoteprojectors.ts`, `scripts/sync-remote-web.mjs`, `Taskfile.yml`, `pkg/remotemode/web/projectors.test.js`, `pkg/remotemode/web/static/projectors.js`
Spec "Bundling the desk's model".
- `remoteprojectors.ts` exports `chatItemsFor(runtime, lines)` (`projectFor` then `chatItems`; `[]` for a runtime with no projector, as today) and re-exports `groupCompact` (`compacttimeline.ts:86`), `stepRows` and `foldOf` (`chatsteps.ts:188`, `:211`), `stepSummary` and `stretchTime` (`chatstepsummary.ts:199`, `:236`). Keep `projectFor`.
- `sync-remote-web.mjs` (`bundleBuildOptions`, `:104`; `projectorsBuildOptions`, `:118`) writes the esbuild metafile it can expose to tests (return it, or a `--metafile` path); no change to the bundle's format.
- `projectors.test.js`: (a) the existing rebuild-equals-committed check stays; (b) purity: no metafile input is `react`, `react-dom`, `jotai`, `jotai/*`, `motion`, `lucide-react`, `@tauri-apps/*`, or under `frontend/app/store/`; on a failure print the import chain (`imports` in the metafile) that reached it; (c) every metafile input under the repo is listed in `Taskfile.yml`'s `sync:remoteweb` `sources` (`Taskfile.yml:347-369`).
- `Taskfile.yml`: `sync:remoteweb` `sources` become the bundle's real inputs (drop the type-only `agentsviewmodel.ts` only if the metafile no longer lists it; it will now, as `compacttimeline.ts` imports values from it).
- Regenerate `projectors.js` with `node scripts/sync-remote-web.mjs`.
- Acceptance: `npx vitest run pkg/remotemode/web/projectors.test.js`.

### Task 3: A fixture transcript with every kind the phone draws
**Depends on:** none
**Chunk:** Phone chat draws the desk's Chat steps (bundle chatsteps/chatstepsummary into projectors.js)
**Files:** `cmd/remotepreview/testdata/transcript-kinds.jsonl`, `cmd/remotepreview/main.go`, `cmd/remotepreview/main_test.go`
- `transcript-kinds.jsonl`: Claude Code records (copy the record shapes from the other `testdata/*.jsonl` and from `frontend/app/view/agents/transcriptprojection.test.ts` fixtures) holding, in order: a prompt; a slash command with args; a skill; a `!` command with output; a working turn of 12+ reads, greps and edits that folds; a Bash call with output; an `Agent` spawn (`subagent_type`, `description`) and its `<task-notification>` finish; a reply; a compaction; an interrupt; a message Arc typed (the shape `readSent`, `chatmodel.ts:207`, reads); a last reply. Every record carries a `uuid`.
- `main.go`: a handed agent in the chat fixture uses it (`tabTranscripts`, `:115`, or a Name that `transcriptOf`, `:243`, maps), so `--fixture` can open it; `main_test.go` exact lists (`:103`, `:311`) follow.
- Acceptance: `go test ./cmd/remotepreview/...`.

### Task 4: The phone draws items, steps and folds
**Depends on:** Task 2 (draws from chatItemsFor and the step helpers it bundles), Task 3 (its tests read the fixture transcript)
**Chunk:** Phone chat draws the desk's Chat steps (bundle chatsteps/chatstepsummary into projectors.js)
**Files:** `pkg/remotemode/web/static/chatsteps.js`, `pkg/remotemode/web/static/chatstepsmodel.js`, `pkg/remotemode/web/chatstepsmodel.test.js`, `pkg/remotemode/web/static/chat.js`, `pkg/remotemode/web/static/chatmodel.js`, `pkg/remotemode/web/chatmodel.test.js`, `pkg/remotemode/web/static/sw.js`, `pkg/remotemode/web/static/phone.css`
Spec "What the phone draws", "Keys, place and what is open", "Cost", "Files on the phone".
- `chatstepsmodel.js` (pure, tested): the stable item key (first entry's record uuid, else first tool-use id, else the content signature `chatmodel.js:191` uses today); which items and steps open (a fold, a Bash/PowerShell step with output, a `!` card; edits, reads, searches and other tools never); the fold row's text from `stepSummary`/`stretchTime`; reading open state from a `Map` keyed by item key + part/step index.
- `chatsteps.js`: draws, with the page's `h` helper, `you` (bubble; slash/skill chip; `!` card with folded output), `sent` (Arc's card), `agent` parts (prose via `replyTree` as today; work as fold rows and step rows; subagent step with type and description; finish notice row; unknown parts as prose; the ask part keeps `chatAskCard`), `marker` (compaction and interrupted dividers). Data attributes for the scenario: `data-chat-fold`, `data-chat-fold-open`, `data-chat-step`, `data-chat-step-kind`, `data-chat-step-output`, `data-chat-command`, `data-chat-bang`, `data-chat-sent`, `data-chat-subagent`, `data-chat-divider`; keep `data-chat-user`, `data-chat-action`, `data-chat-reply`.
- `chat.js`: build items with `chatItemsFor` only when the lines change (a `lines` event or a page; `drawBody`, `:600-604`, re-projects every draw today), keep the open map in `st` (rebuilt on `openChat`), keep `drawPlan` node reuse with the new keys, and keep the reader's place (`anchorNode`, `:577`; `STICK_PX`; finger-down) including when a fold above the reader opens or closes. `chatmodel.js`'s old `chatItems` (`:200`) goes if nothing else uses it (grep first); its tests follow.
- `sw.js` `SHELL` (`:5-21`) lists the new files; styles in `phone.css` after the chat rules (`:848`) from tokens only.
- Acceptance: `npx vitest run pkg/remotemode/web/chatstepsmodel.test.js pkg/remotemode/web/chatmodel.test.js`: `chatItemsFor` over `transcript-kinds.jsonl` gives the kinds above (a fold with its summary, the Bash step with output, an edit step with none, the subagent step, both dividers, the sent item); a key survives prepending a 200-line page and trimming at 2000; open state survives a rebuild. Shown by `remote-chat-steps` (Task 5).

### Task 5: Scenario, docs and changelog
**Depends on:** Task 4 (its steps read the markup Task 4 draws)
**Chunk:** Phone chat draws the desk's Chat steps (bundle chatsteps/chatstepsummary into projectors.js)
**Files:** `scripts/cdp/scenarios-remote.mjs`, `docs/remote-phone.md`, `docs/hand-checks.md`, `CHANGELOG.md`
- New scenario `remote-chat-steps` in `scenarios-remote.mjs` (registered with the others, `:2266`; pattern of `remote-phone-stream`, `:1783`): opens the handed agent with `transcript-kinds.jsonl`. Steps: 1. the folded stretch shows its summary and time; shot. 2. tapping it opens its step rows; an edit row is one line with no `data-chat-step-output`; shot. 3. the Bash step opens to its output; 4. the slash command chip, the skill chip and the `!` card are drawn; 5. the subagent step reads its type and description, and its finish row is there; 6. Arc's message card and both dividers are drawn; shot. 7. with a fold open, a new line arriving (the preview's paced lines) keeps it open and the reader's scroll position.
- `remote-phone-stream`'s `PHONE_CHAT_ITEMS` (`:1797`) and `PHONE_CHAT_READ` (`:432`) read the new markup; `remote-hand` still passes.
- `docs/remote-phone.md` chat section: what the chat shows, edits stay one line, a command opens to its output. `docs/hand-checks.md`: a line under today's heading for reading a real long session on an iPhone (folds, opening a command, scrolling while it works).
- `CHANGELOG.md` Unreleased `Changed`: the phone's chat reads like the desk's Chat (folded steps with a summary, commands, subagents, compactions), with edits kept to one line.
- Acceptance: `node --check scripts/cdp/scenarios-remote.mjs`; `node scripts/cdp/final-verify.mjs remote-chat-steps remote-phone-stream remote-hand` (Final).
