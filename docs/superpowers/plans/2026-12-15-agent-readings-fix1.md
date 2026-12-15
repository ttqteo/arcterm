# What the cockpit reads off a Claude agent: fix round 1

**Effort:** effort:38355234-6a5f-48e5-a016-5b03ca90a394
**Spec:** `docs/superpowers/specs/2026-12-15-agent-readings-design.md` (decision D1)
**Verify:** `node scripts/verify.mjs ./pkg/wshrpc/... ./pkg/agentobserve/... ./cmd/wsh/... ./pkg/baseds/...`
**Setup:** `node scripts/worktree-junctions.mjs prepare`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-readings chat-context-popover`

Round 1's Verify failed on one frontend test, `browsershim.test.ts > answers every Tauri command the frontend invokes`:
`core.ts answers no drag_pasteboard_paths`. The failure is on the base: `droppaths.ts` began invoking that command in
`d313860b5`, and `main` fixed the shim afterwards in `bec4ba100`, which this branch does not hold. Task 1 applies that
fix. Task 2 closes a gap the end review found in this run's D1 filter.

### Task 1: The browser shim answers drag_pasteboard_paths with no paths
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/tauri/browsershim/core.ts`, `frontend/tauri/browsershim/browsershim.test.ts`

Goal: the browser app answers `drag_pasteboard_paths` as the Tauri host does for a drag that holds no file, so
`browsershim.test.ts` passes again.

Apply exactly the change `main` made in `bec4ba100` (`git show bec4ba100 -- frontend/`), character for character, so a
later merge of `main` sees the same change on both sides and does not conflict. Do not cherry-pick: the commit is not
on this branch's history, and a cherry-pick would carry its Arc trailers. The change is:

- `frontend/tauri/browsershim/core.ts`: add `"drag_pasteboard_paths",` to `BROWSER_COMMANDS` right after
  `"clipboard_text",`; in `invoke`'s switch, right after the `clipboard_text` case's `return`, add:
  ```ts
          case "drag_pasteboard_paths":
              // a page has no drag pasteboard: it gets the host's answer for a drag that holds no file, so the drop is copied
              return [] as T;
  ```
- `frontend/tauri/browsershim/browsershim.test.ts`: at the end of `describe("core stand-in", ...)`, after the test
  that ends with `expect(await invoke("file_window_pids")).toEqual([]);`, add:
  ```ts

      it("reads no drag pasteboard: a page's drop holds no paths, so it is copied", async () => {
          const { invoke } = await import("./core");
          expect(await invoke("drag_pasteboard_paths")).toEqual([]);
      });
  ```

Acceptance:

- `npx vitest run frontend/tauri/browsershim/browsershim.test.ts` passes (11 tests before, 12 after). On the old code
  "answers every Tauri command the frontend invokes" fails, and the new test fails with "the browser app answers no
  Tauri command drag_pasteboard_paths".
- `git diff bec4ba100 -- frontend/tauri/browsershim/` shows nothing for these two hunks (the files may differ elsewhere
  only if `main` changed them later; compare the hunks).
- No CHANGELOG line: the browser app is a dev tool, and the user sees nothing.
- Commit subject: `fix(browsershim): answer drag_pasteboard_paths with no paths`.

### Task 2: A safeguards-retry Notification stays a wait while a question or permission prompt is open
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver.go`, `pkg/wshrpc/wshserver/wshserver_safeguards.go`, `pkg/wshrpc/wshserver/wshserver_safeguards_test.go`, `docs/superpowers/specs/2026-12-15-agent-readings-design.md`

Goal: D1's filter (`safeguardsRetryAsWorking`, `wshserver_safeguards.go`) rewrites any Claude Notification wait or ask
to working when the transcript ends on the safeguards nudge, the notice or `model_refusal_fallback`. It checks no
dialog. When the retried reply calls a tool that needs permission, Claude Code raises the permission prompt
(`agentperm` holds the request) and sends a `permission_prompt` Notification. If that tool_use record has not reached
the file yet, the transcript still ends on the nudge, and the filter publishes working over a real prompt. The same goes
for an open AskUserQuestion (`agentask`). Skip the rewrite while either registry holds the oref.

What to change:

- `wshserver.go`: `idleWhileDialogOpen` already asks both registries (`agentask.GlobalRegistry.Get(oref)` and
  `len(agentperm.GlobalRegistry.Snapshot(oref)) > 0`). Move that check into one helper, `dialogOpen(oref string) bool`,
  with a one-line comment, and have `idleWhileDialogOpen` call it. Its behavior does not change.
- `wshserver_safeguards.go`: `safeguardsRetryAsWorking` returns before the transcript read when `data.ORef != ""` and
  `dialogOpen(data.ORef)`. Add one sentence to the file's top comment: an open question or permission prompt is a real
  wait, whatever the transcript's last record.
- Spec D1: add one bullet under "Why here, and only for Notification" saying the same, and that the check reuses
  `idleWhileDialogOpen`'s registries.

Tests, in `wshserver_safeguards_test.go`, as `TestPublishEventSafeguardsRetryKeepsAnOpenDialog` (table or two
subtests, each with a fresh oref):

- `agentperm.GlobalRegistry = agentperm.MakeRegistry()` with `t.Cleanup` putting a fresh one back, as
  `TestIdlePromptDuringAPermissionPromptIsNotPublished` (`wshserver_ask_test.go`) does; `Raise(oref, "Bash", ...)`;
  a transcript of `sgPrompt, sgNotice, sgNudge` (`writeTranscript`); publish a claude `Notification` waiting with
  `NotificationType: "permission_prompt"` and that transcript (`publishEventStatus`). `lastStatus(oref).State` is
  waiting.
- The same with `agentask.GlobalRegistry = agentask.MakeRegistry()` (cleanup likewise) and
  `agentask.GlobalRegistry.Set(oref, agentask.PendingAsk{AskId: "ask-open"})`, publishing asking: it stays asking.
- Both fail on the old code (it publishes working). `TestPublishEventSafeguardsRetry`'s working cases keep passing: no
  dialog is open there. Reset the registries so a case does not leak into another test.

Acceptance:

- On Windows, prefix with `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`:
  `go test ./pkg/wshrpc/wshserver -run 'TestPublishEventSafeguards|TestSafeguardsGoesOn|TestIdlePrompt' -count=1`
  passes, the new test included.
- No CHANGELOG line: the user-facing line for D1 already says the agent reads working while Claude retries. This keeps
  a real prompt reading as one.
- Commit subject: `fix(agent): a safeguards-retry Notification stays a wait while a question or permission prompt is open`.
