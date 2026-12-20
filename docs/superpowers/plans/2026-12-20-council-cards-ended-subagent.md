# Council card and row in the ended transcript and a subagent's interior

**Effort:** effort:7655bf18-619e-40cf-8805-5f4a6e5ac85e
**Spec:** `docs/superpowers/specs/2026-12-20-council-cards-ended-subagent-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-council agent-subagents-transcript`

### Task 1: The council card and row draw in the ended transcript and a subagent's interior
**Depends on:** none
**Model:** sonnet
**Chunk:** Chat: the ended-session transcript and a subagent's interior draw no council card or row (no model there; the wsh council start call stays a tool line), run 4987fa6b t-4
**Files:** `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/endedtranscript.tsx`, `frontend/app/view/agents/subagentinterior.tsx`, `frontend/app/view/agents/agentsurface.tsx`, `scripts/cdp/scenarios-chat-council.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Decisions 1 to 8 of the spec, as written there: the `councilModel` prop and `councilVia` in `ChatConversation` (only the
council anchors, the reports and the two council render sites use it; the summary panel keeps `model`),
`SubagentInterior`'s `model` prop in place of `nowAtom`, `EndedTranscript` passing `councilModel={model}`, `chat-council`
step 11, one CHANGELOG Fixed line, one `docs/hand-checks.md` line under `## 2026-12-20` for the ended transcript.
Run no CDP and no app (the Final is the live pass); no prettier on `scripts/cdp/*.mjs`; edit with the edit tool.

Acceptance:
- `task check:ts` is clean; `npx vitest run frontend/app/view/agents/chatcouncil.test.ts` passes.
- `ChatConversation` with `model` given renders exactly as before (`councilVia` is `model`); with only `councilModel`
  it draws the council card and ended card and nothing else `model` gates.
- `chat-council` steps 1 to 10 pass unchanged (the live Chat's card and row do not regress).
- `chat-council` step 11 "council card and row in a subagent's interior" passes with the spec's asserts and its shots
  `11-subagent-interior` and `11-subagent-report-open`.
- `agent-subagents-transcript` passes (the interior's header facts read `model.nowAtom`).
