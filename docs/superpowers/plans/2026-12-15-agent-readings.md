# What the cockpit reads off a Claude agent: safeguards retry, post-compact context, nested interactive claude

**Effort:** effort:38355234-6a5f-48e5-a016-5b03ca90a394
**Spec:** `docs/superpowers/specs/2026-12-15-agent-readings-design.md` (decisions D1 to D3; each task names the one it implements)
**Verify:** `node scripts/verify.mjs ./pkg/wshrpc/... ./pkg/agentobserve/... ./cmd/wsh/... ./pkg/baseds/...`
**Setup:** `node scripts/worktree-junctions.mjs prepare`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-readings chat-context-popover`

### Task 1: wavesrv and agent-hook: a safeguards-retry wait reads working, and the compaction's size rides the status
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/baseds/baseds.go`, `pkg/wshrpc/wshserver/wshserver.go`, `pkg/wshrpc/wshserver/wshserver_safeguards.go`, `pkg/wshrpc/wshserver/wshserver_safeguards_test.go`, `pkg/wshrpc/wshserver/wshserver_compacttokens.go`, `pkg/wshrpc/wshserver/wshserver_compacttokens_test.go`, `cmd/wsh/cmd/wshcmd-agenthook.go`, `cmd/wsh/cmd/wshcmd-agenthook_test.go`, `frontend/types/gotypes.d.ts`

Goal: spec D1 (wavesrv reads a Claude Notification wait as working while the safeguards retry goes on) and spec D2's backend
(the `CompactTokens` field, agent-hook setting it, `publishEvent` carrying it until a reply).

Interface that Task 3 uses: `baseds.AgentStatusData.CompactTokens int` with json tag `compacttokens,omitempty`. Run
`task generate` after adding it, so `frontend/types/gotypes.d.ts` gets `compacttokens?: number` on `AgentStatusData`. The
two `publishEvent` filters go in the two new files and are called from `publishEvent` in `wshserver.go`, before
`logWaitStatus`.

Acceptance:
- `go test ./pkg/wshrpc/wshserver -run 'TestSafeguardsGoesOn|TestPublishEventSafeguardsRetry|TestPublishEventCompactTokens'`
  passes. Prefix with `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"` on Windows. The `publishEvent` cases use a
  temp transcript file and the retained state (`lastStatus`). Each case fails on the old code:
  - A `claude` Notification `waiting` whose transcript ends on the "…'s safeguards stopped the response above ·
    continuing once with that noted" informational record, then the `refusalRetry: true` user nudge, then an
    `api-request` record and a plugin `informational` notice, is retained as `working`, with hook `Notification`.
  - The same wait with a transcript ending on a `model_refusal_fallback` system record is retained as `working`.
- These cases keep today's behaviour:
  - A transcript ending on an assistant text reply stays `waiting`.
  - A `PreToolUse` `asking` with the nudge last stays `asking`.
  - Agent `codex` is left as reported.
  - A transcript path that does not exist leaves the report as it is.
  - `TestSafeguardsGoesOn` checks the pure function over lines: the three records give true; a non-safeguards
    informational after a user prompt gives false; empty lines give false.
- Carry, through `publishEvent` in order on one scope:
  - A `SessionStart` idle with `CompactTokens` 14000, then a Notification idle with none, retains 14000.
  - A `UserPromptSubmit` working then still retains 14000.
  - A `PreToolUse` working retains 0. So do a `Stop`, a `StopFailure`, and a report naming another transcript path.
  - A report that carries its own `CompactTokens` keeps its own.
- `go test ./cmd/wsh/cmd -run 'TestLastCompactTokens'` passes. Over transcript lines, it gives the newest
  `compact_boundary` record's `compactMetadata.postTokens`, and 0 with no such record or no `postTokens`.
  `agentHookRun` sets `data.CompactTokens` from it on `SessionStart` with source `compact` only, reading the transcript
  tail.
- `npx vitest run frontend/app/view/agents/session-models` still passes. The generated type adds an optional field only.

### Task 2: A nested interactive claude whose chain breaks before arcterm is nested
**Depends on:** none
**Chunk:** A nested interactive claude (not -p) launched through a pipe on Windows can still slip past the nested-run guard (from an earlier session, 2026-11-12)
**Model:** sonnet
**Files:** `pkg/agentobserve/nested.go`, `pkg/agentobserve/nested_test.go`, `CHANGELOG.md`, `docs/hand-checks.md`

Goal: spec D3. Once the walk finds no outer claude, `NestedSession` says nested when all three hold:
- `CLAUDE_CODE_EXECPATH` is set in the caller's environment.
- The walk ended at a parent pid that no longer exists.
- No process in the chain is named `wavesrv…` (case ignored).

To decide this, `ancestors` returns whether its walk ended on a gone pid, and `nestedSession` takes the EXECPATH value
and that walk.

Acceptance:
- `go test ./pkg/agentobserve -run 'TestNested|TestAncestors'` passes. Prefix with the CGO env on Windows.
- New case: entrypoint `cli`, EXECPATH set, chain `[bash, claude.exe, timeout.exe, timeout.exe]` ending on a gone
  parent: nested. This fails on the old code.
- These stay not nested:
  - The same chain with EXECPATH empty (the existing "an interactive claude whose chain shows no outer claude stays
    the agent" case).
  - EXECPATH set and a gone end, but `wavesrv.x64.exe` in the chain.
  - EXECPATH set and a chain that ends at pid 1 or the depth limit.
- These keep today's result:
  - `sdk-cli` decides without walking.
  - A second claude in the chain is still nested.
  - A pty host or the daemon is still not.
  - `TestAncestorsOfAGonePid` reports an empty chain that ended on a gone pid.
- `CHANGELOG.md`: one `Fixed` line in its top section, for the user. It says that on Windows a Claude session an agent
  opens inside its own terminal (through a pipe or `timeout`) no longer takes over that agent's row and Chat.
- `docs/hand-checks.md`: one `- [ ] (arcterm) …` line. A real nested interactive claude started through
  `timeout … | cat` from an agent's Git Bash leaves the agent's state and Chat alone.

### Task 3: Every context meter reads the post-compact count, and a scenario shows both readings
**Depends on:** Task 1 (uses the generated `compacttokens` field, and wavesrv's gate and carry that its scenario steps exercise), Task 2
**Chunk:** A transcript whose last line is a safeguards retry or model-fallback nudge (refusalRetry, model_refusal_fallback) reads as asking: the worker row says 'judge is asking you' and Waiting on you…
**Chunk:** Sidebar and agent-panel context meters still read statusLine's pre-compact count until the next reply; only the input footer ring uses the post-compact count (from an earlier session, 2026-11-27)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentrailmodel.ts`, `frontend/app/view/agents/agentrailmodel.test.ts`, `frontend/app/view/agents/liveagents.ts`, `frontend/app/view/agents/liveagents.test.ts`, `frontend/app/view/agents/chatfooter.tsx`, `frontend/app/view/agents/chatcomposer.tsx`, `scripts/cdp/scenarios-agent-readings.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Goal: spec D2's frontend, plus a scenario `agent-readings` that shows D1 and D2 in the running app.
- `agentrailmodel.ts` gets `usageAfterCompaction(usage: AgentUsage | undefined, compactTokens: number | undefined): AgentUsage | undefined`.
- `liveAgentBaseAtom` sets `vm.usage = usageAfterCompaction(usageAtom, status.compacttokens)`.
- `contextPctNow`, its tests and `ChatFooter`'s `entries` prop are removed. The `chatcomposer.tsx` call site is updated.

Acceptance:
- `npx vitest run frontend/app/view/agents/agentrailmodel.test.ts frontend/app/view/agents/liveagents.test.ts` passes.
- `usageAfterCompaction` cases:
  - 14000 tokens on a 1M window gives `contextpct` 1.4, other fields kept.
  - Tokens at or over the window give 100.
  - No `contextmax`, or tokens 0 or absent, return the usage unchanged.
  - Undefined usage returns undefined.
- `liveAgentBaseAtom` cases:
  - A status with `compacttokens` 14000 and a usage atom at 45% of 1M give the agent `usage.contextpct` 1.4. This fails
    on the old code.
  - Without `compacttokens`, it stays 45.
- New scenario `agent-readings`: `scripts/cdp/scenarios-agent-readings.mjs`, registered in `scripts/cdp/scenarios.mjs`
  as `asking-jump` is.
  - Its agent is a real terminal tab made a Claude agent by `eventpublish` of `agent:status`, as agent-uploads does, so
    reports pass wavesrv's `publishEvent` and the roster's `liveAgentBaseAtom`. Its transcript is a temp file the steps
    rewrite.
  - Each step shoots and reads the DOM:
    1. The transcript ends on the safeguards notice and the `refusalRetry` nudge. The step publishes `UserPromptSubmit`
       working, then a `Notification` waiting naming the transcript. The header's state reads working, not asking, and
       the agent's tree row shows no waiting mark. This fails on the old code.
    2. The transcript ends on `model_refusal_fallback`, then the same `Notification` waiting: still working.
    3. Control: the transcript ends on an assistant text reply, then the same `Notification` waiting. The header reads
       asking and the row shows its waiting mark, so a real wait still shows.
    4. A usage event (`contextpct` 45, `contextmax` 1000000), then a working status. The header's context and the
       details rail's Context both read 450k.
    5. A `SessionStart` idle with `compacttokens` 14000. Both read 14k. Then the same usage event again (a stale
       measure) and a `Notification` idle: both still read 14k. This fails on the old code.
    6. A `PreToolUse` working: both read 450k again.
  - Teardown closes the tab and removes the temp dir.
- `node scripts/cdp/final-verify.mjs agent-readings chat-context-popover` passes. `chat-context-popover`'s steps on
  Chat's footer still pass with the footer reading `agent.usage`.
- `CHANGELOG.md`: two `Fixed` lines in its top section, for the user.
  - An agent whose reply Claude's safeguards stopped reads working while Claude retries or moves to the fallback model,
    not "asking" or "Waiting on you".
  - The agent header's and the details rail's context drop to what a compaction left right after it, not at the next
    reply.
- `docs/hand-checks.md`: two `- [ ] (arcterm) …` lines.
  - The next real safeguards flag on a judge or worker keeps its row reading working.
  - A real `/compact` drops the header's context at once.
