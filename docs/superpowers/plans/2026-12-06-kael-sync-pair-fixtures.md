# Pair view-mod fixtures back in step with the judge texts

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Verify:** `node scripts/verify.mjs ./pkg/orchestrate ./pkg/agentpair`
**Check:** `task check:ts`

### Task 1: Regenerate the four pair fixtures and prove the readers still draw them
**Depends on:** none
**Chunk:** (follow-up) Pair view-mod fixtures out of step with chunk 12's judge texts
**Files:** `claude/arc-view-mod/testdata/pair-relay-first.txt`, `claude/arc-view-mod/testdata/pair-relay-first-older.txt`, `claude/arc-view-mod/testdata/pair-judge-brief.txt`, `claude/arc-view-mod/testdata/pair-judge-brief-older.txt`, `claude/arc-view-mod/hooks/prompt-core.test.ts`, `frontend/app/view/agents/pairrelay.test.ts`, `frontend/app/view/agents/chatmodel.test.ts`

First run `wsh effort show e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2 --kickoff` and weigh every call against it. Read run 21c64c6b's report (`wsh runs show 21c64c6b`): its commit a413ea426 ("the judge answers with edits") changed the texts `pkg/agentpair` sends (WorkerBrief, JudgeBrief) without regenerating the arc-view mod's fixtures, so `go test ./pkg/orchestrate -run '^TestViewModFixtures$'` fails on main today for `pair-relay-first`, `pair-relay-first-older`, `pair-judge-brief` and `pair-judge-brief-older`.

The engine's text is the truth: do not change `pkg/agentpair`. Regenerate with `ARC_UPDATE_VIEWMOD_FIXTURES=1 go test ./pkg/orchestrate -run '^TestViewModFixtures$'` (on Windows prefix `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`), commit only the fixture files that changed, then check the readers still draw them: `npx vitest run claude/arc-view-mod/hooks/prompt-core.test.ts frontend/app/view/agents/pairrelay.test.ts frontend/app/view/agents/chatmodel.test.ts`. If a reader test fails because the new text reads differently (a new section, a renamed heading), fix the reader's test expectation only when the new text is what the judge-as-edits change meant; if a reader's parser itself no longer finds the reply or the brief, report it under found-not-fixed rather than widening the task. No CHANGELOG line (internal). Acceptance: `TestViewModFixtures` passes, the three vitest files pass.
