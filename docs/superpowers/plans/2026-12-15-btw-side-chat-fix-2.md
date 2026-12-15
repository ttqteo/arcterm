# /btw as a side chat: fix round 3 (two defects the landed tasks left in the Ask tab)

The run's Final passed. Two defects the tasks reported and left are in the feature the run built and a worker can fix
them: the pane flashes the previous chat when a passage chat's first question is sent (Task 5's "Found not fixed"), and a
fork that falls back to sonnet keeps showing the fork answering while sonnet waits (Task 2's review note on Task 4's
fold). Both live in the frontend store and its pure model.

**Spec:** `docs/superpowers/specs/2026-12-15-btw-side-chat-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/sidechat/... ./pkg/agentctl/... ./pkg/wshrpc/... ./cmd/wsh/... ./claude/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-ask-side-chat btw-side-chat`
**Prototype:** D:\work\arcterm\.superpowers\design\btw-side-chat\project\AskThreads.dc.html

No CDP in a run: check an edited scenario with `node --check`; the Final runs it. Never run prettier on `scripts/*.mjs`.

### Task 1: A passage chat opens straight from new-chat mode, and a fork's fallback shows sonnet waiting
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/sidechatstore.ts`, `frontend/app/view/agents/sidechatstore.test.ts`, `frontend/app/view/agents/sidechatmodel.ts`, `frontend/app/view/agents/sidechatmodel.test.ts`, `scripts/cdp/scenarios-rail-ask.mjs`

1. **The flash.** `askSideChat` (`sidechatstore.ts`) clears the staged passage before the RPC, so `openSideChatAtom`
   leaves new-chat mode at once and, for a block that already has chats, shows the chat opened before until the ask
   returns and the new chat opens: the feed jumps twice in one send. Decision: keep the passage staged while the ask is
   out and clear it only when the ask returns, in the same synchronous step that keeps the answered chat and sets it as
   the open one, so the pane goes from new-chat mode straight to the new chat. A failed ask then has nothing to put back
   (the passage was never cleared); keep the rule that a failure leaves the passage staged. This is safe from a second
   send: `railaskpane.tsx` locks its box while an ask is out (`sendingFamily`, `locked = busy || sending`). A /btw
   (`btw: true`) still never takes a staged passage. A follow-up with no passage staged is unchanged.
2. **The fallback.** When the session fork fails or times out, wavesrv turns the same message into a sonnet call:
   it publishes it `queued` with `model: "sonnet"`, `fallback: "fork: <why>"` and no start, then `answering`, then the
   end. The fold (`applyUpdate`, and the List merge in `mergeChat`, both through `isBeyond`) drops an update that is
   behind the message, so the window keeps `answering` under "session fork" with the fork's clock while sonnet waits
   for a slot, and the head's label changes only when sonnet starts. Decision: the fallback is the one step back a
   message takes. One pure helper in `sidechatmodel.ts`, used by both `applyUpdate` and `mergeChat` (one rule, not two):
   - incoming (an update or a listed message) is newer when the held message's model is `session` and the incoming
     one's is `sonnet` with a fallback starting `fork`, whatever the two states;
   - once the held message is that sonnet fallback, incoming news naming model `session` is older, whatever its state
     (a fork's update or a List answered before the fallback must not bring the fork back);
   - otherwise the step rule stands as it is (`isBeyond`), and incoming with no model is judged by the step rule.
   Taking the fallback takes its start time as given, absent included, so the turn reads "Waiting for a slot" and not
   the fork's "Answering · N s"; its answer and error are the update's (none).
3. **Scenario.** `rail-ask-side-chat` has a step that answers by the fork and by sonnet (its step 10, "sonnet" /
   "fork" shots). Add to it, or a step beside it, the fallback wait: push `answering` with `model: "session"`, then
   `queued` with `model: "sonnet"`, `fallback: "fork: the API answered an error (529)"` and no `startts`, and assert the
   turn line reads "Waiting for a slot" and the label or head names sonnet with the fallback's words in its title
   (`fallbackText`); then `answering` and `done` by sonnet as the step already does.

Acceptance:

- Store tests: with a passage staged on a block that has chats, while the ask's RPC is pending, `openSideChatAtom` is
  `undefined` and the passage is still staged; once it resolves, the passage is cleared and the open chat is the new one;
  a rejected ask leaves the passage staged and the open chat as it was. A /btw ask with a passage staged leaves it.
- Model tests for the helper and `applyUpdate`: `answering`/`session` then `queued`/`sonnet`/`fork: …` becomes
  `queued`/`sonnet` with that fallback and no start; then `answering`/`sonnet` with a start goes on as before; a later
  `answering`/`session` update is ignored; every existing `isBeyond` case keeps its result.
- A List merge test: a held `queued`/`sonnet` fallback is not replaced by a listed `answering`/`session` copy of it, and a
  held `answering`/`session` message is replaced by a listed `queued`/`sonnet` fallback.
- The scenario step as in 3, checked with `node --check scripts/cdp/scenarios-rail-ask.mjs`.
- `task check:ts` is clean and `npx vitest run frontend/app/view/agents/sidechat` passes.
- No CHANGELOG line: the feature's line is in the Unreleased section already, and both are fixes inside it before release.
