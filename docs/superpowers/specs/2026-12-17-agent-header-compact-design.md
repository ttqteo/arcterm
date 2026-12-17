# Agent header, compact

Design for a one-row agent header that sits in the window's top bar, and a shorter ⋯ menu. The goal is a header as
compact as the Claude desktop app's. The chat text, the pinned prompt bar and the chat box do not change.

- Canvas: `.superpowers/design/agent-header-compact/project/` (it replaces the canvas `agent-header-redesign`).
- Older spec this one changes: `2026-11-16-agent-header-redesign-design.md` (two rows, project and initiative always
  visible).
- "Agent's call" marks a choice the person did not make themselves.

## What is there today

- `agentheader.tsx` draws the header over the terminal stack in `agentsurface.tsx`: two lines, about 49px high. Line 1 is
  dot, name, runtime mark, state. Line 2 (`data-header-location`) is project, initiative, run link. Beside them: model and
  context. At the right: the view switch, buttons that come and go, ⋯ and ×.
- In a split only one cell, the active agent's (`headSubject`), draws this header, as one 36px line (`inCell`). Every other
  cell draws a smaller bar, `GridCellBar`: dot, name, initiative chip, brainstorm button, Chat switch, ×.
- The top bar (`cockpit/app-bar.tsx`, 38px) has an empty middle. It is mounted in `cockpit-root.tsx`, outside the Agent
  surface.
- From 1536px (`useWideWindow`) the top bar also shows free RAM, CPU, every plan meter and the Jobs chip, and the window
  has a footer. Below 1536px the bar shows each provider's 5h figure and one warning chip, and there is no footer.

## Decisions

### 1. Place

- When one agent shows, its header is drawn in the top bar. It takes no height of its own, so Chat gains about 49px.
- In a split, the headers stay in the cells and the top bar's middle is empty. As today, only the active agent's cell has
  the full header. The other cells keep their small bar (`GridCellBar`), and a click on one makes it the active one.
- Where there is no top bar (Float), nothing changes: Float draws no agent header today.
- On other surfaces the top bar stays as it is today.
- The agent header shows in the bar only when all of these hold: the Agent surface is on screen, the header would be drawn
  over the stack today (`agentsurface.tsx`: not `floating`, not `headInCell`, not `headerHidden`, not `dockMax`), and the
  stack itself is not hidden (`stackHidden && !pairInStack`). A header drawn elsewhere in the page no longer hides with
  the stack's `hidden` class, so this must be an explicit condition.
- Agent's call: a plain terminal shown alone keeps its own row (`TerminalPaneHead`). It is another component with its own
  controls, and this design is about agents.

### 2. Look: two columns

Board `Main.dc.html`.

- On the Agent surface with the sidebar open, the sidebar runs to the top of the window. The top bar's left part is as wide
  as the nav rail plus the agent list, has the sidebar's ground (`bg-surface`) and continues its right border.
- The rest of the bar has the Chat's ground (`bg-background`), with no line between the bar and the Chat. The stack's own
  `border-t` for a single agent goes too.
- The name starts 20px in from the sidebar's edge.
- The bar stays one 38px element. Only its left group's width and the grounds change, so dragging the window, the pet's
  ledge (`data-pet-ceiling`) and the Christmas lights keep working.
- The widths come from the code, not from the boards: the rail is 56px, or 78px with labels (`navRailNarrow`), and the list
  is `AGENT_TREE_PX` (280px), a fixed width.
- A project name too long for the left part is cut with an ellipsis. On a Mac the left part still leaves room for the
  window's lights.

**Sidebar folded, or not drawn (fullscreen).** Board `Small.dc.html`. The bar is one piece on the Chat's ground: the
project box, a thin rule, then the agent name. The folded list keeps its 20px strip below the bar.

**Details panel open.** Board `Rail.dc.html`. Agent's call: the details panel starts below the bar. It keeps its ground and
its left border, and gets a 1px line at its top. The bar keeps the Chat's ground over it, so the bar never follows the
panel's width. The folded panel's strip is drawn the same way. Boards over the stage (`boardrail.tsx`) do the same.

**Split.** Board `Split.dc.html`. The sidebar still runs to the top. A 1px line separates the bar from the cells. The same
line shows whenever the bar has no agent header while the Agent surface is on screen (Agent's call: a terminal alone, an
Overview, a council).

### 3. The header row

Boards `Main.dc.html`, `States.dc.html`.

| Side | In order |
|---|---|
| Left | state dot, lead icon (a lead only), name, ⋯ |
| Right | the review button, "N to review", Verify, servers, Ship, On phone, Pair, ✓ Close, each only when it applies today; then state · model · context as one grey text; then the view switch; then any Split, Float or Fullscreen button the person turned on in Settings |

- Line 2 is gone. The small runtime mark is gone, since the model is named. The runtime moves to the name's tooltip. An
  agent with no model yet shows its runtime's name in the model's place (Agent's call).
- × is gone from the bar. Close is in the ⋯ menu, with its shortcut. ✓ Close still shows when the work is done, with the
  session's tokens ("Close · 6.3M tok"), as today.
- Only the dot has color. The state word is grey, but "asking" keeps the asking color and "failed to start" keeps red, with
  its error text. Context keeps its warning colors at a high level (`contextLevel`) and is grey below it (Agent's call).
- Every other state word of today stays: resuming, waiting on judge, paused, the job queue's place, landed, done.
- The view switch is icon buttons only: Chat, Terminal, and Brainstorm, Canvas and Review when the agent has them. They
  keep their dots, tooltips and shortcuts. The selected one has a grey fill.
- Model and context still leave the row while the rail's Overview shows them, except for a session the safeguards moved.
- The safeguards shield stays with the model.

**Width.** The row measures its own width (`headermodel.ts`), which is now only its part of the bar. The smallest window is
1280px (`MAIN_MIN_SIZE`), where the row gets about 600px with the sidebar open. Agent's call, what gives way, in order, only
as far as needed:

1. below 720px, the short model name ("opus" for "opus 5.5"), and Split, Float and Fullscreen fold into the ⋯ menu whatever
   Settings says, as today;
2. the words of Ship, On phone, ✓ Close and the review button give way to their icons, and "2 to review" to its number;
3. the name is cut with an ellipsis, down to 120px;
4. model and context leave the row (Chat shows both under its box);
5. Verify and servers show as marks with no words.

The state, the buttons that ask for the person, the view switch and ⋯ never leave. Each step is undone in the reverse order
as room comes back, with no flicker between two steps (`nextHeaderLabels` already guards this for the words). Nothing is
drawn over the New button.

**Split cell, the active agent.** Boards `Cell.dc.html` and the left cell of `Split.dc.html`. One 36px row: the drag handle it has today, dot, name; then at the right the same
items as in the bar, the Layout button, ⋯ and ×. Agent's call: in a cell ⋯ sits at the right beside ×, not after the name.
× takes the cell out of the split, as today. The Layout button (`GridLayoutButton`) keeps its place in the row; the boards do
not draw it.

**Split cell, the other agents.** The right cell of `Split.dc.html`. `GridCellBar` keeps its content and its clicks: drag
handle, dot, name, initiative chip, brainstorm button, Chat switch, ×, and a terminal's Move to the panel. It has no ⋯, and
its name is grey. Agent's call: it takes the new row's look, so the two bars match side by side: a 13px name and the same
icon-only view switch. The boards do not draw the handle, the chip and the brainstorm button.

**While waking or falling asleep.** The action buttons are off, as today.

### 4. The ⋯ menu

Boards `Main.dc.html` (click ⋯), `Menus.dc.html`. The ⋯ button and a right-click on the header open the same menu, in the
bar and in a split's active cell. At the top level it has at most nine rows.

1. **Where it works.** A heading with the project's name. Then:
   - the initiative, with its progress ("2/3"): opens the rail's Initiative tab. With no initiative, and where an agent can
     be linked today, "Link to an initiative…" with the key `i`;
   - the run: one row that does what the run link does today (`runLink`). A worker gets "Go to the lead". A single run
     opens. Where today's link opens the run menu, the row is a submenu with the same sections (`runMenuSections`), "Close
     the finished runs", and "Hide the finished runs" in place of today's small ×.
2. **Act.** "Interrupt turn" while a turn runs, or "Ship" when it is idle and can ship (`Alt+S`). Then Fork, Split ›,
   Open a tool… (`Ctrl+Shift+O`), View ›, More ›.
   - View: Fullscreen (`F`), Float window (`Shift+F`), Hide or Show details.
   - More: Commit only, Hand to phone (`P`) or Take back from the phone, Redraw terminal, Close brainstorm, then a
     separator and Delete.
3. **Close**, alone at the bottom (`Ctrl+Shift+W`).

- Each row shows only when today's rule for it allows it (`canShip`, `canForkInChat`, `canSplit`, `canDrive`, `handable`,
  `canDeleteAgent` and so on). An empty submenu is left out, and so is a separator with nothing on one side.
- The grey explanations beside Ship, Commit only, Fork, Split, Open a tool, Hand to phone and Close brainstorm go. Progress
  and status text stays. Every shortcut works as before.
- Agent's call: View always lists Fullscreen and Float window, also when the same button is on in Settings. Split is left
  out of the menu while its button is in the header, as today.
- While the agent wakes or falls asleep the menu still opens. The first group works, and every action is off.
- A finished worker or a stage session with no terminal has ⋯ too, with the first group only. When that group holds nothing
  but the project name, ⋯ still shows it.

**The link picker.** It opens from the ⋯ button, for the menu row and for the `i` key. `openInitiativeLinkPicker` looks for
today's + button on the page, so the ⋯ button of a linkable agent becomes that anchor, with its agent's id on it.

**Settings → Appearance → Agent header.** The three switches stay. Agent's call: Float is off by default now, so a fresh
header looks like the boards. A saved choice is kept. The descriptions name View as the place of Float and Fullscreen.

### 5. RAM, CPU and quota

- From 1536px, free RAM, CPU, every plan meter and the Jobs chip leave the top bar for the right end of the footer, before
  the servers chip. They are plain text: no box and no bars. Warning colors stay.
- They go into `FooterStatus`, which every footer shares, so the Cockpit surface shows them too. They show once.
- A click still opens the same panels (`toggleConsumers`, the Jobs panel). From the footer the panels open upward, which
  `panelPlacement` already does. The palette still finds the figures by `data-app-usage`.
- When the footer is short of room, the shortcut hints give way first.
- Below 1536px nothing changes: each provider's 5h figure and the warning chip stay in the top bar.

### 6. Motion

Nothing new. The header changes place at once when a split opens or closes. Folding the sidebar changes the bar at once.
The menus keep their motion.

## How to build it

- The header stays a child of the Agent surface in React and is drawn into the bar through a slot, as the Jarvis button is
  (`appBarJarvisSlotAtom` in `petstore.ts`). The surface says whether a header is in the bar, so the bar knows its grounds
  and its line.
- Never re-parent or remount a terminal pane for this. The grid only gets taller, in one layout step.
- In the bar, empty space and the name drag the window. Buttons do not. A right-click still opens the menu.
- The menu's rows become a pure model (a new `.ts` file with a test): from the agent's facts to the rows, groups and
  submenus. `agentheader.tsx` only maps rows to icons and clicks.
- `headermodel.ts` loses what only line 2 used. Grep every import before removing an export.
- Colors come from the `@theme` tokens.

## Tests and checks

- Unit tests: the menu model for a working, an idle, a worker, a finished worker, a waking and a split agent; the rule for
  when the header is in the bar; the footer figures show at 1536px and not below; `openInitiativeLinkPicker` with the new
  anchor; the header buttons' new default; each step of the width order.
- The CDP scenario `agent-header-redesign` (`scripts/cdp/scenarios-agent-header.mjs`) is rewritten for this design, with a
  named step for each board: `Main` (a window of at least 1536px, then the menu open), `Rail` (the Changes tab open),
  `Small` (1280px, sidebar folded), `Split`, `States`, `Menus`. It also checks that the header leaves the bar on another surface.
- Other scenarios read the header (`grep data-agent-header`, `data-header-`, `data-app-usage` in `scripts/cdp/`). Each one
  that used line 2, the × or the top bar's meters is updated.
- `docs/hand-checks.md` gets a line for what the scenarios cannot see, such as dragging the window by the bar, and the Mac
  bar.
- `CHANGELOG.md`: one line under Changed. `DESIGN.md`: the lines that describe the agent header and the app bar's meters.

## Out of scope

- Rename in the ⋯ menu.
- The header of a plain terminal, Float's bar, and the bars of the other surfaces.
- The "Boards" fold of the rail's Brainstorm tab, which starts closed.

## Builder decisions

Made while planning the run (nobody was at the cockpit). Where a board and the text above differ, the decision says which
one stands.

1. **The slot.** The app bar owns an empty `<div data-bar-header-slot>`, and the Agent surface draws `AgentHeader` into it
   with a portal, so the header keeps its React parent and its handlers. The surface writes whether a header is in the bar
   to an atom in a layout effect, so the bar's grounds and line change in the frame the header does. Why: the Jarvis button
   already works this way, and no pane moves.
2. **One rule, pure.** `headerInBar` holds the conditions of section 1 and `barSidebarPx` the left part's width, each with a
   test. Why: the surface, the bar, the rails' top line and the lights all read the same answer.
3. **Typing after a click on the header.** Focus on a button of the bar's header counts as focus on the Agent surface
   (`chattypingtarget.ts`). Why: the header left the surface's DOM, and a letter typed after a click on the view switch must
   still go into the chat box.
4. **The rails' top line** shows only while a header is in the bar. Else the bar's own line is there, and two would touch.
5. **Christmas lights** hang in the gap between the header's left and right parts, never over its words.
6. **The footer keeps each provider's logo** beside its figures, which the boards leave out. Why: with two providers "5h 5%"
   does not say whose. Order: Jobs chip, free RAM · CPU, the plan figures, then the servers chip.
7. **The figures once, on the Cockpit too.** While a leader key or `Ctrl` is held there, two footers show: the Cockpit's
   own bar, which stays, and the key hints footer (`hints-footer.tsx`) under it. The key hints footer carries no figures on
   that surface. Why: the figures then stay where they are while a key is held.
8. **A sleeping agent reads "asleep"** (board States), where today's header says "idle". Its context shows when it is known.
9. **A failed start** shows "failed to start: <error>" and nothing after it: no runtime name and no view switch (board
   States). Its terminal never started, and Chat holds the Restart button.
10. **Words before the name.** Board States cuts the name while Ship and Close keep their words. The width order in section 3
    says the words go first, and the text stands.
11. **The width steps start over** from the full row when another agent shows or an item comes or goes. Why: in the bar the
    width does not change, so a step taken for one agent's long row would stay for the next agent.
12. **The run row.** A worker whose lead is not open gets "Go to the lead" switched off, with today's tooltip. A session's
    single run opens, as the spec says, so the small × it had when finished has no row: "Hide the finished runs" lives in
    the submenu only.
13. **Interrupt turn** shows while the agent works or asks, since a question is part of a running turn.
14. **The peek click on the initiative goes** (a menu row has no peek click), and so does the `i` keycap that `Alt` drew on
    the header. The key and the menu row stay.
15. **Close is off while the agent falls asleep too.** Today × stayed on then. The spec says every action is off.
16. **The initiative's row** names the initiative itself, "Initiative" until it has loaded. Today's link says "initiative"
    when the title equals the agent's name, which reads as a label in a menu.
