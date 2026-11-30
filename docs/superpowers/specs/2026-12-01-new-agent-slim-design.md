# New agent, slimmed

Date: 2026-12-01. Replaces the three-column band of `2026-10-08-new-launcher-design.md` and
`2026-10-30-new-agent-next-design.md`; the resume step of `2026-11-06-launcher-session-peek-design.md` stays, reached a
new way.

## Why

The New dialog is opened almost only to start an agent from a task, in one of a handful of projects. Quick run,
Orchestrate, Tool and Council are started from elsewhere (Chat, the Brief, the palette), and an old session is rarely
resumed. The Start column (seven rows) and the Session column took most of the dialog for choices made seldom.

## Design

Board: `.superpowers/design/new-agent-slim/project/Main.dc.html` (not committed).

- **Task box** as before (TASK label, hint, attachments, flags, worktree, command). The agents are chips along its foot,
  picked with Alt+1–9; a terminal, which has no Task box, keeps the chips as a row of their own.
- **Projects are chips** under the box: a keycap before the name (1–9, 0 for No folder), a green dot and count of the
  awake agents there, at most three rows. With no filter they are the nine last used, plus the picked one when it is
  older; a "+N more /" chip opens the search. A filter shows every match. ← → walk the chips; the path is the tooltip.
- **No Session column.** The footer's Resume… (Alt+R) picks the latest session and opens the resume step (the list, and
  for Claude Code the Quick look). New session, ←, Back or the title's crumbs drop the pick and close the step, so a
  launch never resumes a session that is out of sight. The step now serves every agent with sessions; only Claude
  Code's has the Quick look.
- **Footer, one line:** Resume… (or ← Agent while a run, tool or council is picked), then Quick run, Orchestrate, Tool
  and Council on their Alt digits, the blocker or error text, Back in the step, and the primary button. No Cancel: Esc,
  the × or a click outside close and keep the draft.
- **Run, Tool, Council** stay in the same dialog (the run door: ⌘⇧R, the Brief, a brainstorm's Approve, a canvas's
  Build this…). Their own band (a run's model and width, the Tool list) sits under the project chips; ↓ from the chips
  steps into the Tool list. Council shows its one-line note.
- The Claude account picker moves to the title row.

## Approaches

- A: two columns, Project and Session, agent chips in the box. Kept resume in view; still tall.
- B: one Project list with paths, resume as a footer line. Projects took most of the height again.
- C: a command bar with project chips. Picked for the bottom half, with B's Task box on top (the person's pick:
  "ở trên của B + ở dưới của C"), then the chips' keycap style A of three.

## Left to the builder

Labels of the primary button stay as they were ("Launch agent", "Start run"…), not "Launch in <project>".
