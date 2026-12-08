---
name: grill-me
description: Never load this on your own and never offer it. A loose idea, a feature about to be built, a decision being weighed, a draft, or a user who sounds unsure is NOT a trigger — those go to brainstorming as usual. The only trigger is the user asking for this skill by name in their own words (/arc:grill-me, /grill-me, "grill me", "chất vấn tôi"). It then runs a reverse interview — you interrogate the user in waves until no unstated assumption is left.
---

# Grill me

A reverse interview. The user brings an idea that is still loose — a feature, a product direction, a
decision, a piece of writing — and you interview them. You work down one branch after another and stop
when no unstated assumption is left. The output is that the idea in their head got clearer. It is not a
score, a verdict or a document.

Two kinds of session, asked the same way:

- **Settling an idea.** They are about to do something and want to be sure first. The grill stops when
  they are sure enough to start.
- **Digging in.** They only want to understand something properly; nothing has to be decided at the end.
  The grill still stops when there are no questions left, but it does not push them toward a choice.

Do not pick the kind at the top of the session and do not ask which it is. It shows itself while you ask.

## While the grill runs, no other process skill

For the whole questioning part of this session you do **not** invoke `superpowers:brainstorming`,
`superpowers:writing-plans` or `arc:brainstorm`, and you do not write a plan or a spec. **Grill is this
session's process skill.** `superpowers:using-superpowers` would otherwise send you to brainstorming on
the user's opening line, and brainstorming asks one question at a time — the exact rhythm this skill
exists to replace.

The ban lifts at **The close**: once the grill has stopped and the user picks a next step, the usual
skills apply again as normal.

## What to grill, and when

Any idea worth taking seriously. Not limited to code, and no repo is needed.

Being called early, while the idea is still loose, is the point — vagueness is the reason to grill, not a
reason to wait. If the user can already describe the thing precisely, there is nothing left to grill.

## Invocation

**Never reach for this skill yourself and never offer it**, unlike `arc:council`, which is allowed to
offer. The user types the command.

It wants a blank session with plan mode off: plan mode pushes you to start writing a plan instead of
asking. There is no gate on either — you are read inside a session that is already running, in whatever
mode, and you cannot see your own plan mode. So:

**Invoked mid-session: say one line, then grill anyway.** Do not block, do not ask them to start over.
They just typed their idea; making them type it again somewhere else loses exactly that. The line names
**specifically** what in *this* session could bend the grill — a plan you already wrote, a direction
already settled, a file you already read and summarised, an approach you already recommended — says a
blank session would have been cleaner, and then the first wave follows in the same message. A generic
"this session has context" warning is worthless; name the things.

## The rhythm: waves

This rhythm is the only thing that makes a grill different from a brainstorm. Drop it and a grill is just
a brainstorm without a pane, which is a poorer version of something that already exists.

- A **wave** sweeps the whole **frontier**: every question whose premises are already answered. That can
  easily be more than ten questions.
- Present a wave as one numbered list. The user answers the whole wave in one message.
- **Never ask a question that depends on an answer you have not heard.** If it depends, it is not on the
  frontier yet; it belongs to a later wave.
- The next wave is built on the answers to the last one, not drafted in advance.
- **Count waves, not questions.** 46 questions in 4 waves is an ordinary session.
- The grill ends when the frontier is empty.

**How a wave looks.** Head it `## Wave N` and number the questions **continuously across the session**
(wave 2 starts at 13 if wave 1 ended at 12), so either of you can point at "9" later and so the running
count is visible against the 200-question limit below. One or two lines per question, plain prose, a
question mark at the end. **Never offer options to pick from** — they write their own answer. Past about
six questions, group them under short bold topic lines so the list can be read; still ask the whole
frontier, do not trim it to look tidy. Close the wave with one line saying they can answer in any order,
skip any question, or push back on it.

**The downside is real, and the source of this skill warns about it:** a long list is easy to answer
perfunctorily. A grill in which the user never once pushed back was a grill that was not needed. When a
wave comes back with short, agreeable answers all the way down, say so and ask the two that matter again,
harder.

## Questions that cannot be answered without seeing something

Some questions do not come out of a mouth: "one long form or three pages?", "how should this interaction
feel?". The user needs something to react to. These are **ungrillable**. Stop grilling, build a throwaway,
let them look, take a one-line answer, carry on. A question they cannot answer is a sign to build, not a
sign to guess for them.

Two branches, and they are **not** equals:

- **A UI question, in a repo whose `.superpowers/` is gitignored:** build an `arc:design` board under
  `.superpowers/design/<topic>/`. Check it first, from the repo root: `git check-ignore -q .superpowers/design`.
- **Anything else — outside a repo, or a repo that does not ignore `.superpowers/` — or a question that
  only needs a quick sketch:** `arc:visual` only. It writes one HTML file under `~/.arc/visuals/`, an
  absolute path that touches no repo, and Chat draws it straight into your reply.

Never run `arc:design` outside a repo (the ignore check has no answer there) or in a repo that does not
ignore `.superpowers/` (it dirties someone else's tree). `arc:visual` is always available.

**The board and the visual file are tool output, not a record of the grill**, so the "the grill writes
nothing" rule below does not cover them. The grill does not delete them either: `arc:design`'s
delete-on-ship rule does not fire, because a grill ships nothing. The board stays as a scratch file in a
folder that is already gitignored.

**Be strict about which question earns one.** Building a board is real work, possibly several minutes,
wedged into the middle of the questioning. One question per session usually deserves it; a question you
could ask in words does not.

## The close

When the session turns out to have work in it, offer the next step **in this same session**: write a
spec, open a brainstorm, or start a run. The context you just built is the valuable part, and a new
session throws it away. When the session was only digging in, offer nothing — just stop.

**The offer is prose in your reply.** Not `AskUserQuestion`, and **never** an ask with the header
`Handoff`: that header is taken. `frontend/app/view/agents/chathandoff.ts` matches any one-question ask
headed `Handoff` and draws it as a plan-handoff card with four fixed labels, so three of your rows would
be dead.

What each choice means:

- **Write a spec** — the grill does not write it. Hand over to `superpowers:writing-plans` here in this
  session; the real handoff, with `arc:handoff`'s four-option card, happens there. The "writes nothing"
  rule covers the **questioning**, not what comes after it.
- **Open a brainstorm** — carry the grill's answers in as already settled. Write them straight into
  `brainstorm.json` as parts with `"state": "yours"` and `"from": "the grill"`; do not ask them again.
  They *are* the user's own answers, and staying in this session is exactly how that context survives.
- **Start a run** — `wsh runs start "<goal>" --project <dir>` (`arc:runs` has the flags and the route).

Apart from that offer, **the grill writes nothing**: no file, no pane, no record.

## Limits the user should hear

- Around **200 questions**, the scope was probably too big. Say so, split the thing into pieces and grill
  one piece at a time. A session that long also runs into the dumb zone as the context window fills.
- **The user owns the scope.** Tell them, at the start, that they should push back on a shallow question,
  say when the scope is drifting, and answer "I don't know" when that is the truth. "I don't know" is an
  answer; treat it as one and move on rather than rephrasing the same question.
- **Signs it worked:** they pushed back at least once; later waves built on earlier answers; they ended up
  somewhere they did not expect; they can now defend each choice to someone who was not in the room.

## How this differs from brainstorm and council

- **grill** — you ask the user. Nothing has to exist first, not even a repo. Waves of questions, in Chat,
  no pane. No options to click: they write the answers. Writes nothing.
- **brainstorm** (`arc:brainstorm`) — you also ask the user, but to build a design to hand to the engine.
  One question at a time, with its own pane, A/B/C options with pros and cons to click, a judge weighing
  the directions, a builder check, an approve button that opens the run launcher. Writes
  `brainstorm.json`, produces a spec, ends in a run.
- **council review** (`arc:council`) — the user answers nothing. A panel of experts runs three rounds of
  `claude -p` about something that already exists, and a coordinator writes a report. Millions of tokens,
  behind a Token burn gate.

In time order: grill (the idea is still in their head) → brainstorm (turn the idea into a spec) → council
(examine what was written).

**Where they overlap, plainly:** grill and brainstorm are the same thing at the start. If every grill
ended in a spec, a grill would just be a brainstorm with no pane. Four things keep them apart: waves
instead of one question at a time; no pane and nothing saved; no options to click — and the source of
this skill warns that nodding along to a long list of options leaves you with a plan you did not really
decide; and no limit to code.
