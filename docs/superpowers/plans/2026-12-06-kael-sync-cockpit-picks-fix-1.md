# Kael sync 12-04, chunk 13: fix round 1 (two stale scenario reads)

**Spec:** `docs/superpowers/specs/2026-12-06-kael-sync-cockpit-picks-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/jarvis/... ./pkg/wshrpc/... ./pkg/jarvisstate/... ./pkg/remotemode/...`
**Check:** `go build ./... && go vet ./pkg/jarvis/... ./pkg/wshrpc/... && NODE_OPTIONS=--max-old-space-size=4096 task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs conductor-waiting cockpit-run-picks cockpit-lead-stream agent-streams-offsurface`

The Final of round 1 passed 21 of 25 steps. The four failures are scenario reads that no longer match main. The product
code is not at fault, and no product file changes here. Each task changes one scenario file only.

You run inside an Arc run (`ARC_RUN_AGENT` is set), so you run no CDP. Check each file with `node --check` and leave
the live run to the Final. Do not run prettier on `scripts/*.mjs`, which are hand-formatted with 4 spaces. Write no
`Co-Authored-By` or other attribution trailer.

### Task 1: `cockpit-lead-stream` gives the focus to a third agent
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-cockpit-lead-stream.mjs`

**What failed.** Step 1 failed with `focus: "fx-lead-stream"`. Every other field passed: `kept: true`,
`keptLeads: ["fx-lead-stream"]`, `recentlyIdle: false`. The arrange sets `focusIdAtom` to `undefined`, but the Agent
surface stays mounted off screen and puts the focus back at once. Its sync effect in
`frontend/app/view/agents/agentsurface.tsx` (around lines 316–324, `if (agent != null && focusId !== agent.id) …
globalStore.set(model.focusIdAtom, agent.id)`) sets the focus to its default agent, and here that is the lead. So in
this app there is no "no focused agent" while the roster holds agents. That also means step 2 passed through the focus
rule of `streamableTranscriptAgents`, not through `keptIds`, which is the rule under test.

**Fix.** Give the focus to a third roster agent that cannot be streamed:
- Add `const FOCUS = { id: "fx-lead-stream-focus", name: "lead stream focus" };`.
- Add a third row to the one `setRoster` call: `id: FOCUS.id`, `name: FOCUS.name`, `project: "fx-lead-stream"`,
  `task: "hold the focus"`, `state: "idle"`, `agent: "claude"`, `model: "sonnet"`, and the same `idleSince`. Give it
  no `transcriptPath`, no `blockId` and no `runId`. With no transcript path `streamableTranscriptAgents` never streams
  it, and with no block nothing tries to resync a controller.
- In the `agentPage` call that now clears the focus, set it to `FOCUS.id` instead of `undefined`. Leave it after
  `setRoster`, so the agent is in the roster when it is focused. Rewrite the comment above it to say why: the
  always-mounted Agent surface refocuses a default agent when the focus is cleared, so a transcript-less agent holds
  it, and neither the lead nor the plain agent is streamed by the focus rule.
- Step 1: also require `k.focus === FOCUS.id`, and keep the two `!==` checks. The new label is "1. the run's card is
  kept because its dag is unfinished, and its lead, idle past the grace and not focused (a transcript-less agent holds
  the focus), is one of the kept leads".
- The file's header comment says "no agent runs: the lead and the plain agent are made-up roster rows". Name the third
  row there as well, and say what it is for.
- Leave steps 2 and 3, the teardown and the kit unchanged. `restoreRoster` already drops the third row.

**Acceptance:** `node --check scripts/cdp/scenarios-cockpit-lead-stream.mjs` passes. In the Final's
`cockpit-lead-stream`, step 1 reads `focus: "fx-lead-stream-focus"`, and steps 1–3 pass.

### Task 2: `agent-streams-offsurface` reads the stream's live entries instead of the removed rail Tools row
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-agent-streams.mjs`

**What failed.** Steps 1–3 failed with `tools: []`, and every other field passed. The rail lists the dev server, the
Subagents section lists Explore, and the round 1 shot of step 1 shows the Chat drawing the Read, Edited, dev server and
Explore steps, so the shell's stream did deliver. The scenario reads Tools chips (`span.rounded-sm` ending in
`×n`) from the rail's session card. Main removed that row on 2026-11-16 in 59304b291 ("fix(agents): drop the Tools row
from the rail's session card"), so these steps fail on the base as well. They are outside this goal, but a failing
step holds the land. The chips were `toolChips(summarizeActions(recentActions(entries, 0)).byVerb)`: the verbs of
the agent's live `action` entries. Read those entries directly.

**Fix.**
- Keep the DOM read for `rail`, `cockpit`, `bg` and `subs`. Drop its `tools` part.
- Read `tools` from the stream: the distinct `verb`s, in order, of the `kind === "action"` entries in
  `globalStore.get(L.entriesAtomFor(ctx.id))`, where `L = await mod("app/view/agents/livetranscriptatoms.ts")`. Read
  it through `agentPage` (from `agent-page-fixtures.mjs`, which provides `mod`, `globalStore` and `agentsModel`) the
  way `scenarios-cockpit-lead-stream.mjs`'s `readState` does. Put the DOM read and the entries read in one
  `readSeen(h, ctx)` that returns `{ rail, cockpit, bg, subs, tools }`. `agentPage` runs an async body, so the DOM part
  can sit inside it as plain code.
- Replace the three `polishWaitFor` waits on `seen` with a local poll on `readSeen`: every 300 ms up to `WAIT_MS`,
  returning when the predicate holds, with a `.catch(() => null)` per read like `cockpit-lead-stream`'s `until`. Keep
  each wait's condition. The `carded` wait on the Cockpit card and step 4's `rendered` wait stay on `polishWaitFor`.
- Keep the verbs `read`, `edited`, `ran`, `grep` and `glob`. They are what `VERB_BY_TOOL` in
  `frontend/app/view/agents/transcriptprojection.ts` (lines 36–48) gives for Read, Edit, Bash, Grep and Glob. The
  `Agent` spawn adds `spawned`, which no step checks.
- Rewrite the step labels:
  - 1: "1. with no Cockpit visit, the rail's Background tasks lists the dev server, its Subagents the Explore agent,
    and the agent's live entries (the shell's stream) hold the transcript's calls"
  - 2: "2. a line appended to the transcript reaches the agent's live entries on the Agent surface"
  - 3: "3. after a Cockpit visit (its card showed the transcript) and back, the rail's Background tasks and Subagents
    stay and the stream still delivers"
- In the header comment, replace "the Status section's Tools chips from the agent's live transcript entries" with
  what is true now: the rail's Tools row is gone (59304b291), so the scenario reads the live entries that only an open
  stream fills, which the rail's chips were built from and the Chat's step lines still are.
- Leave step 4, `writeFixture`, the arrange and the teardown unchanged.

**Acceptance:** `node --check scripts/cdp/scenarios-agent-streams.mjs` passes. In the Final's
`agent-streams-offsurface`, steps 1–3 show `tools` holding `read`, `edited` and `ran`, plus `grep`
after step 2 and `glob` after step 3, and all four steps pass.
