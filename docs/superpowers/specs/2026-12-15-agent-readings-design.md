# What the cockpit reads off a Claude agent: safeguards retry, post-compact context, nested interactive claude

Initiative 38355234 ("Agent surface: bugs and polish"), chunks 47 (lead), 46 and 49. Three readings arcterm takes off a
Claude agent are wrong today:

- **47.** While Claude Code's safeguards retry a stopped reply on their own, the agent reads as waiting on you. A judge's
  worker row says "judge is asking you", Chat drew "Waiting on you in the terminal", and the header says "asking".
- **46.** After a compaction, the context meters off Chat's input footer (the agent header's context, the details
  rail's Context, the float bar, Sidecar) still show the count from before the compaction, until the next reply.
- **49.** On Windows, an interactive `claude` (not `-p`) that an agent starts through a pipe or `timeout` can report into
  the agent's block as if it were the agent.

## What was established before designing

### 47: which report sets the state

The chunk's first step was a wavesrv log line for each change into waiting or asking (`waitStatusLogLine`,
`wshserver.go`, from commit 76da25c4c). The log has lines, but none for this case. `waveapp.log` and `waveapp.1.log` now
cover 2026-12-14 12:04 onward, and the last safeguards record in any transcript is from 2026-12-13 14:42Z. Every line
in the window is an AskUserQuestion, a PermissionRequest or a subagent gate. The source was found by elimination:

- The 2026-11-27 judge transcript (`d--work-mit-mit-thesis/00ca8bd5…jsonl`): prompt at 06:27:15Z, then the
  "safeguards stopped the response above · continuing once with that noted" notice and the `refusalRetry` user nudge at
  06:27:20, then `model_refusal_fallback` at 06:28:05. The first tool call is at 06:28:49. The person's screenshot read
  "asking" at about 06:27:54, and still after the fallback.
- No tool call ran in that window, so neither PermissionRequest nor PreToolUse (AskUserQuestion, the subagent gate) could
  report it.
- Neither the OSC 7501 fallback nor the folder-trust read logged anything (the 11-27 session searched that day's log).
  Both publish straight to the broker with a log line of their own.
- The mod reports only idle and working (`status-core.ts`).
- What is left is agent-hook's Notification mapping (`planEmission`): type `""`, `permission_prompt` or `elicitation_*`
  maps to waiting.

The real "Model switch" dialog has the same transcript tail. With `switchModelsOnFlag: false` (the person's
`~/.claude/settings.json`), a second flag after the retry raises Claude Code's dialog, and the transcript then ends on
the same `refusalRetry` nudge until the person answers. The 2026-12-02 builder-check stall shows it: nudge at
02:08:46Z, `model_refusal_fallback` at 02:17:43. That stall read "Working (9m 8s)" in the cockpit, not asking. So the
dialog reports no wait today, and run workers and judges launch with `--settings {"switchModelsOnFlag":true}`
(`claudeWorkerSettings`, `pkg/jarvis/runexec.go`) and never get the dialog.

Across 143 transcripts since 2026-11-20, a `model_refusal_fallback` record is always followed by the fallback model's
reply, so the turn goes on after it. The retry notice comes in three wordings, all containing "safeguards stopped the
response above". Claude Code 2.1.332 and later mark the nudge `refusalRetry: true`.

### 46: where the meters read

- Every meter reads `AgentVM.usage`, and `liveAgentBaseAtom` (`liveagents.ts`) sets it, straight from the usage atom.
  The usage atom is fed by the mod's `wsh agentstatus --usage`, which carries Claude Code's measure.
- The sidebar no longer has a context meter: its tokens column is the transcript total (`liveTokensAtom`). That half of
  the chunk is already gone.
- `contextPctNow` (`agentrailmodel.ts`, commit a9cb53e51) fixed only Chat's footer, by reading the conversation's
  entries.
- A usage event is not retained (`Persist: 0`). One can also arrive between the compaction and the next reply still
  carrying the old reading, so a one-off corrected usage event would be overwritten.
- Every `compact_boundary` record since 2.1.258 carries `compactMetadata.postTokens` (checked by JSON over recent
  transcripts).

### 49: the gap, confirmed on this machine

- `NestedSession` decides `-p` from `CLAUDE_CODE_ENTRYPOINT=sdk-cli`. An interactive claude reports `cli`, as the agent
  does, so only the walk up the process tree can decide.
- A tiny `timeout 120 claude -p … | cat` from an agent's Git Bash, with a hook walking its own parents, gave this chain:
  powershell → bash → bash → claude → timeout → timeout → a pid that no longer exists. The walk ends before the outer
  claude, so `nestedIn` finds one claude and says not nested.
- Two more tiny `claude -p` runs dumped the hook environment. In one, every inherited agent var was scrubbed, as
  `shellenv.rs` scrubs arcterm's own environment; in the other, they were inherited from the agent's tool shell.
- Both hook environments carry `CLAUDE_CODE_CHILD_SESSION=1` and their own `CLAUDE_PID` and `CLAUDE_CODE_SESSION_ID`.
  Only the inherited one carries `CLAUDE_CODE_EXECPATH`. Claude Code exports it to the commands its tools run, not to
  its own hooks (2.1.347).
- An agent's own claude, run worker or one the person starts in a block, always has wavesrv among its ancestors. This
  lead's chain is claude → wavesrv → wave-tauri → a gone launcher.

## Decisions

### D1 (47). wavesrv reads a Claude Notification wait as working while the safeguards retry goes on

In `publishEvent`, a new filter runs before `logWaitStatus`. It applies to an `agent:status` report from agent
`claude` with state waiting or asking and hook `Notification`, when the transcript the report names ends on a safeguards
auto-continue record. Such a report is published as working, with its hook and the rest unchanged, and a log line says
so. The report is rewritten rather than dropped, because the turn is in flight and the state should say so.

"Ends on a safeguards auto-continue record" is a pure function over the transcript's last lines. Walking back, it skips
records that are not user, assistant or system, user records marked `isMeta` that are not the nudge, and system
`informational` records that are not the safeguards notice (plugins write those). The first record left decides:

- A user record with `refusalRetry: true`: true.
- A system `model_refusal_fallback`: true.
- A system `informational` whose content holds "safeguards stopped the response above": true.
- Anything else: false.

The read takes the transcript's last 1 MiB (`readTranscriptEnd`). The request blobs written after the nudge measured
p90 66 KB and at most about 1 MB. A transcript that cannot be read leaves the report as it is.

Why here, and only for Notification:

- A Notification is the one claude hook that reports a wait with no tool call behind it, and the elimination above leaves
  it as the source.
- PreToolUse and PermissionRequest stay out. Their hook can fire before the tool_use record reaches the file, so a real
  AskUserQuestion could still find the nudge last and be misread.
- An open question or permission prompt is a real wait, whatever the transcript's last record: the retried reply's tool
  call raises the dialog before its tool_use record reaches the file, and a Notification for it would find the nudge
  last. The filter skips the rewrite while `agentask` or `agentperm` holds the oref, the registries
  `idleWhileDialogOpen` asks (both now through `dialogOpen`).
- `publishEvent` is an existing entry point a unit test drives (`publishStatus` in `wshserver_ask_test.go`), so the test
  fails on the old code. It sits beside the other report filters (`staleAgentStatus`, `outOfTurnStatus`,
  `idleWhileDialogOpen`), and it catches the report whatever the reporter.
- The OSC 7501 fallback publishes straight to the broker and is left alone. It is how a dialog Claude Code raises on its
  own (the 2.1.325 "Session paused" menu) reads asking, and it still can.

Known limit: if a later Claude Code sends a Notification for the "Model switch" dialog, which only comes up with
`switchModelsOnFlag: false`, this filter reads that dialog as working. That is how it reads today, since no wait is
reported for it, so nothing regresses. The OSC path still reports it if Claude Code sends `blocked`.

### D2 (46). The compaction's size travels on the status event, and wavesrv carries it until a reply

- `baseds.AgentStatusData` gets `CompactTokens int` (json `compacttokens`, omitempty). It holds the tokens a compaction
  left in the context window, and `task generate` regenerates `frontend/types/gotypes.d.ts`.
- agent-hook sets it on `SessionStart` with source `compact`. It reads the newest `compact_boundary` record's
  `compactMetadata.postTokens` from the transcript tail; 0 when there is none.
- `publishEvent` carries it forward. A Claude report with a state, no `CompactTokens`, a hook other than `PreToolUse`,
  `PostToolUse`, `Stop` or `StopFailure`, and the same transcript as the scope's retained report takes the retained
  report's `CompactTokens`.
- So an `idle_prompt`, a `UserPromptSubmit` or the mod's working keeps it, and a reply clears it. A tool call or a
  turn's end means Claude Code has measured again. The retained event then always holds the current fact, a reload
  included.
- In the frontend, `liveAgentBaseAtom` sets `vm.usage = usageAfterCompaction(usage, status.compacttokens)`.
  `usageAfterCompaction` is a pure function in `agentrailmodel.ts`: with tokens > 0 and a known `contextmax`, it returns
  the usage with `contextpct = min(100, tokens / contextmax × 100)`; otherwise the usage unchanged.
- `contextPctNow` and `ChatFooter`'s `entries` prop are removed: the footer reads `agent.usage` like every other meter.

Why: one rule, applied once, reaches every meter (header, details rail, float bar, Sidecar, Chat's footer and local
cards, nudge line). A one-off usage event would be lost to the next stale measure. The frontend merge alone would lose
the fact on reload, since only the last retained event is seeded. The hook is where the transcript is already read at
that moment.

### D3 (49). A session started from inside another claude's tool shell whose chain breaks before arcterm is nested

`NestedSession` gains one more case, taken only after the walk finds no outer claude. The session is nested when all of
these hold:

- (a) The hook's environment holds `CLAUDE_CODE_EXECPATH`. Claude Code exports it to the commands its tools run and not
  to its own hooks, so the session was started from inside another claude's tool.
- (b) The walk ended at a parent pid that no longer exists, rather than at pid 1 or the depth limit.
- (c) No process in the chain is wavesrv: name starting `wavesrv`, case ignored.

`ancestors` reports whether its walk ended on a gone parent. `nestedSession` takes the EXECPATH value, and a walk that
returns the chain and that flag.

Why all three:

- (a) alone would read every agent as nested if a later Claude Code also exported EXECPATH to hooks. (c) rules that out
  locally, since an agent's own chain always passes wavesrv.
- (b) keeps Unix out: an orphan there is reparented to pid 1 and the walk ends normally. A remote agent's chain ends at
  its init too.
- (a) also keeps out a person who starts their own claude in a Git Bash block through an exec chain whose stub exited.
  Their shell has no EXECPATH, because `shellenv.rs` scrubs it.
- The residual false positive needs a Claude Code that exports EXECPATH to hooks and an agent on a remote Windows host.

## Live check

- 47 and 46 change what a row, the header, the details rail and Chat show, so the plan's Final runs a new scenario,
  `agent-readings`.
- The scenario uses a real terminal tab made an agent with `eventpublish`, as agent-uploads does, so its reports go
  through wavesrv's `publishEvent` and the roster's `liveAgentBaseAtom`. A mock roster would skip both.
- 49 has no view; its Go test is its check. A real flag and a real nested interactive claude cannot be staged in a run,
  so each gets a `docs/hand-checks.md` line.
