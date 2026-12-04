# Phone list by project: fix round

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-04-phone-list-by-project-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/... ./pkg/jarvis ./cmd/remotepreview/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs remote-phone remote-phone-new remote-phone-stream remote-hand`

The open issue of the run that is round work: since the phone's list draws an agent's question in that agent's own row
(spec "A row", "The question in the row"), the chat and some comments still point at the old Questions and Agents
sections. Go tests on Windows need `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`. Phone JS tests run with
`npx vitest run pkg/remotemode/web/<file>`.

### Task 1: The chat and comments point at the project list
**Depends on:** none
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `pkg/remotemode/web/static/chatmodel.js`, `pkg/remotemode/web/chatmodel.test.js`, `pkg/remotemode/agents.go`, `pkg/remotemode/handler.go`, `pkg/remotemode/web/static/phone.js`
- `composerFor` (`chatmodel.js:323`): the note for an asking agent whose question the chat cannot answer inline reads "Asking you · answer it under Questions". The chat is only open for a handed agent, and a handed agent's question is now joined to its row in the list (spec "Joining a question to its agent"), where an **Answer** button opens it. Reword it to point there, e.g. "Asking you · answer it from its row in the list". Update the two assertions that pin it (`chatmodel.test.js:489`, `:493`); the inline note ("pick an answer above") is unchanged. No CDP scenario quotes this note (`grep -rn "under Questions" scripts/cdp` finds none); keep it that way or update any step that does.
- Comments only, no behaviour change: `agents.go:140`, `:159`, `:178`, `:313` say "the phone page's Agents list" / "the Agents list"; `handler.go:57` and `phone.js:1658` likewise. Since there is no Agents section any more, reword them to "the phone's project list" (or say what they now feed: `BuildList`'s rows). `list.go:49` ("as the Agents list always was") is history and stays.
- Acceptance: `npx vitest run pkg/remotemode/web/chatmodel.test.js` passes; `grep -rn "under Questions" pkg/remotemode` finds nothing; `grep -n "Agents list" pkg/remotemode/agents.go pkg/remotemode/handler.go pkg/remotemode/web/static/phone.js` finds nothing; `go build ./pkg/remotemode/...`.
