# Fix round 1: chat-board-ref's `@draw` steps

Final round 1 failed on two steps of `chat-board-ref`; the other 88 steps passed:

- `2. \`@draw\` lists both boards, the one open on the stage first`: `{"listed":false,"rows":[]}`. The screenshot
  `cdp-shots/chat-board-ref-picker.png` shows "vẽ thêm @draw" typed in the bubble window's box, with no `@` list open.
- `3. Enter picks the open board…`: `{"drawn":false,"text":""}`. This follows from step 2: with no list open, Enter sends
  the text.

Cause, from the code: the chat box's `@` list opens only when the chat has a folder. `useFileMention`
(`frontend/app/view/agents/filemention.tsx` ~line 128) sets `mention` to null when `filesRoot || cwd` is "".
`chatcomposer.tsx` ~line 399 reads `cwd` from the block's `cmd:cwd`, and `chatFilesRoot` (`launchermention.ts:272`)
returns "" for a project that is not registered. The fixture's project `chat-board-ref-fx` is not registered, and its tab is
made with `blockMeta: { view: "term", "agent:transcriptpath": … }` and no `cmd:cwd`. The list could open only once the
real shell reported a cwd, which is a race the run lost. `boards-chat` already gives its fixture block `cmd:cwd: ctx.dir`
for the same reason (scenarios-boards-chat.mjs ~line 210).

**Spec:** `docs/superpowers/specs/2026-12-01-board-focus-button-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boardstore`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs boards-chat boards-split boards-library board-model-frame chat-board-ref surface-smoke`

### Task 1: chat-board-ref's fixture chat has a folder, so its `@` list opens
**Depends on:** none
**Files:** `scripts/cdp/scenarios-chat-board-ref.mjs`

1. Confirm the cause above by reading `useFileMention` (`filemention.tsx`), `chatcomposer.tsx` around `filesRoot` and
   `usePromptBox`, and `chatFilesRoot`. If the code says something else stops the list from opening in a bubble window
   (for example `mentionOff`, `want`, or the frosted panel's `frame` being null in the window look), fix that cause
   instead, in the file that holds it, and say so under Differs from plan.
2. In `arrange`, make the agent's tab with `"cmd:cwd": ctx.dir` in its `blockMeta`, beside `view` and
   `agent:transcriptpath`. `ctx.dir` is the scenario's temp folder, which is already removed at teardown. Add a one-line
   comment saying why: the `@` list opens only for a chat with a folder.
3. In step 2, before typing, wait until the box's chat has a folder, so a slow block update can't fail the step again. Read
   the block meta through the page, or wait for `[data-agent-chat="<A>"] [data-agent-chat-composer]` to be present
   after a short `polishWaitFor` on the block's `cmd:cwd`. Keep the step's name, screenshot and assert unchanged.
4. Don't touch steps 1, 1b or 4; they passed.

Acceptance (a worker runs no CDP; the Final is the live pass): `node --check scripts/cdp/scenarios-chat-board-ref.mjs`
passes. Final's `chat-board-ref` runs steps 2 and 3 and they pass, with `rows` listing `ref:board:b0a4d0a1` first.
