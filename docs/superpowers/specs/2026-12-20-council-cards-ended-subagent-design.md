# Council card and row in the ended transcript and a subagent's interior

Chunk 32 of initiative `effort:7655bf18-619e-40cf-8805-5f4a6e5ac85e`. Run 4987fa6b (Chat council,
`docs/superpowers/specs/2026-11-14-chat-council-design.md`) left a gap its t-4 report names: a conversation drawn without
`model` draws no council card or row. Two views draw `ChatConversation` without one:

- the ended-session transcript, `frontend/app/view/agents/endedtranscript.tsx` (a done task's worker, read back);
- a subagent's interior, `frontend/app/view/agents/subagentinterior.tsx`.

There `councilAnchors` is `[]` (`chatconversation.tsx`, the `councilAnchors` / `storedReports` / `reports` memos and
the two council render sites, `endedAfter` and the tail `AnimatePresence`), so a `wsh council start` call stays only its
tool line. `ChatCouncilCard`, `ChatCouncilEnded` and `ChatCouncilSummary` (`chatcouncilcard.tsx`) take a required
`model`, used only to open the council's room (`openTarget(model, { kind: "council", ... })`).

**Done when:** the existing council card and row draw in both views as they do in the agent's own Chat, and nothing
else changes there. **Not doing:** no new card states or buttons. **Failed if:** the council card or row in an agent's
own Chat regresses, or the `chat-council` scenario fails.

## Decisions

1. **A narrow prop, `councilModel?: AgentsViewModel`, not `model`.** Passing `model` would also turn on everything
   else `model` gates in `ChatConversation`: a sent message's Open (`SentCard`), the peer badges' links
   (`peer:${model != null}`), the board cards (`boardsOf`), the council summary panel, the study rows, the verdict,
   run and Doc review cards' model-dependent parts. The goal and the kickoff's non-goal allow only the council card and
   row to newly appear. `ChatConversation` reads `const councilVia = model ?? councilModel` and uses `councilVia`
   where it used `model` for: the `councilAnchors` memo, the `storedReports` and `reports` memos, the in-place ended
   card in `endedAfter`, and the tail council cards. Every other `model` use is untouched. With `model` given (the
   agent's own Chat, `chatpane.tsx`), `councilVia` is `model`, so the live Chat is unchanged.
   Ruled out: an `onOpen` callback or an optional `model` on the council components (churn in `chatcouncilcard.tsx`,
   and a card with no Open would be a new card state); a React context (machinery for two callers).
2. **The summary panel stays off there.** `ChatCouncilSummary` keeps its `model != null` gate, so the agent's summary
   of a report is plain prose in both views. The goal names the summary among the parts not to turn on. The reports
   are still read (`councilReports`) when only `councilModel` is given, so an ended row sits where the report reached
   the agent, the same place as in the live Chat.
3. **Both views draw the cards static.** Neither passes `agent`, so `exited` is true and `ChatCouncilCard` gets
   `live={false}`: the council's word in the header, Open council kept, no Stop and no Continue (an existing state,
   the one an exited agent's Chat draws). `ChatCouncilEnded` is always static. A subagent's council that is still
   running is stopped from its room (Open council), not from the interior.
4. **`SubagentInterior` takes `model: AgentsViewModel` in place of `nowAtom`.** Its one caller
   (`agentsurface.tsx`) passed `model.nowAtom`; the interior reads `model.nowAtom` for its header's facts and passes
   `councilModel={model}`. One source instead of passing both.
5. **`EndedTranscript` passes `councilModel={model}`** (it already has `model`).
6. **Scenario: `chat-council` step 11, a subagent's interior.** The step writes a child transcript of its own under
   the scenario's temp dir but outside `<session>/subagents/` (so the parent's Subagents listing never lists it), sets
   `focusSubagentAtom` to `{ parentId: <the fixture agent>, agentId, transcriptPath, label }` and reads the interior
   (`[data-subagent-header]`'s parent). The child runs `wsh council start` for a done council (with the background
   wait and its notification, then the summary, as step 4) and then for a running one. It asserts: the done council's
   ended card in `[data-chat-council-in-place]`, static, Done with its count and time, the feature, the answer and Open
   report; the running council's card in `[data-chat-council-tail]` after the last item, state running, shell static,
   Open council, no Stop, no Continue; the summary prose present with no `[data-chat-council-summary]`; neither
   council in the agent's own Chat; Open report shows the council's report view. Two shots. `readCard` and `readRow`
   take an optional root expression (default the agent's Chat layer). Teardown closes the interior.
7. **The ended transcript is not staged in a scenario.** Showing `EndedTranscript` needs a fixture orchestrator run
   with an ended worker row (`ended:<run>:<task>`, lineage, a transcript path), far more fixture than the change; it
   goes through the same prop and code path as the interior. A `docs/hand-checks.md` line covers it.
8. **CHANGELOG** gets one Fixed line under Unreleased.

## Verification

`task check:ts`; `npx vitest run frontend/app/view/agents/chatcouncil.test.ts` (no pure logic changes, so no new unit
test: the change is which prop gates a render). Final runs `chat-council` (steps 1 to 10 unchanged guard the live
Chat, step 11 shows the interior) and `agent-subagents-transcript` (the interior's header facts after the `nowAtom`
change).
