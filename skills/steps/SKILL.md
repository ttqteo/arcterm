---
name: steps
description: Use in a Claude Code agent inside arcterm when you start work that takes three or more steps — write the steps as an arc-steps block in your reply, and rewrite the whole block each time a step changes, so arcterm's Chat shows your plan as a checklist.
---

# Showing your steps in Chat

When you start work that takes **three or more steps**, list them in your reply as a ```` ```arc-steps ```` block.
arcterm's Chat draws it as a checklist inside the turn: a tick for a done step, a pulsing green ring for the one you
are on, a yellow "!" for a blocked one, a dashed ring for the rest. The agent card's done/total chip counts the same list.

Skip it for a question, a one-line answer or a small fix.

## The block

One step per line, a marker then the step's text:

````
```arc-steps
[x] Read the failing test
[>] Patch the handler
[ ] Add a regression test
```
````

- `[x]` done, `[>]` being worked on, `[ ]` not started.
- `[!]` blocked: you cannot go on until something outside changes or the person acts. Give the reason after ` | `, and
  say what the person can do: `[!] Send to the review session | it is closed, paste the prompt there`.
- `[-]` skipped: you will not do it. A reason after ` | ` is optional. The card's count leaves it out.
- Keep each step to a short line, in the order you will do them.
- A line without a marker is ignored, so write nothing else inside the block. A list bullet before the
  marker (`- [ ]`) is read past, but write the marker first.

## Keep it current

Each time a step changes state, write the **whole block again** in your reply, every step with its new marker. Chat
draws one list per turn, where you first wrote it, and each later block in the same turn updates that list in place;
the later blocks show nothing where they stand. So never write only the step that changed.

- Mark a step `[>]` when you start it and `[x]` when it is done; one step is `[>]` at a time.
- A blocked step does not end your turn. Mark it `[!]` and go on with every step that does not need it, checking your own
  work included; put a question for the person to them now, not after the blocked step. Stop only when nothing is left
  that you can do, so the person never has to type "continue" to get work you could have done.
- Add or drop a step by rewriting the block with it in or out.
- Before you end the turn, write the block once more with the finished steps ticked. Leave no step `[>]`: a step
  you could not finish because something stops you is `[!]` with its reason, one you dropped is `[-]`, and one you will
  begin later is `[ ]`. A step left `[>]` shows as "Not finished", which does not tell the person why.
- The one exception: the step runs in the background (a build, a test run, a subagent) and will wake you. Leave it
  `[>]`: Chat shows "Waiting for background work" for as long as it runs.

## Where it shows

Only a Claude agent's Chat view in arcterm draws the block. The terminal view and councils show it as code. A pi or
codex agent does not use this block: keep using your own list tool (`TaskCreate` / `TaskList` in pi, `update_plan` in
codex), which the agent card already reads.
