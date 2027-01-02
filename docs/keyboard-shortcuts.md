# Keyboard Shortcuts

The cockpit is designed to be operated entirely from the keyboard. This is the human-readable mirror
of the keybinding registry (`frontend/app/store/keybindings/`) — **the registry is the source of
truth**; when they disagree, the registry is right and this file is stale.

Verified against `bindings.ts` on 2026-10-13.

Design spec: [`docs/superpowers/specs/2026-07-03-keyboard-operability-design.md`](superpowers/specs/2026-07-03-keyboard-operability-design.md).

## Concepts

- **`Mod`** is `Cmd` (⌘) on macOS and `Ctrl` on Windows: the app's own chords (`Mod`+`1`, `Mod`+`S`, `Mod`+`Enter`…)
  follow the platform. A chord written `Ctrl` is the Control key on both (`Ctrl`+`Tab`; `Ctrl`+`C` always
  belongs to the terminal). On macOS an `Alt` chord is `Option`, matched by the key's position.
- **`Mod` works inside a terminal too.** `Mod`+`P`, `Mod`+`G`, `Mod`+`N`, `Mod`+`M`… are the app's on both machines,
  from a focused terminal as well (as in the VS Code terminal): on Windows the shell does not get `Ctrl`+`P`,
  `Ctrl`+`G`, `Ctrl`+`N`, `Ctrl`+`M` while arcterm is open.
- **Close is `Mod`+`Shift`+`W`**: `Cmd`+`Shift`+`W` on macOS, `Ctrl`+`Shift`+`W` on Windows, since `Ctrl`+`W` deletes a
  word in a terminal. A bare `Cmd`+`W` does nothing on macOS (it would have quit arcterm). Every other app chord is
  plain `Mod`, `Ctrl`+`J` too: in a terminal Shift+Enter is the newline.
- **Postures.** There is no global "mode" to track. Focus determines behavior:
  - **Navigate** — focus is on a surface region (not a text field). Single keys move a cursor and act on it.
  - **Type** — focus is in a text field, composer, or the terminal. Keys type normally. Press `Esc` to return to Navigate.
  - A Vietnamese input method left on Telex (EVKey, Unikey) does not get in Navigate's way: a letter it rewrites there
    ("đ" for `dd`, "ư" for `w`, "á" for `a` `s`) acts as the key pressed. One that moves a tone back onto an earlier
    vowel (free tone placement) sends more than one letter, and only the last counts.
- **Leader (`Mod`+`G`, "go").** Press `Mod`+`G`, then a letter, to teleport. It works the same everywhere,
  inside the terminal too; a bare `g` is never a leader. In a wide window (1536 CSS px and up) the
  footer lists the next keys; a narrower one has no footer and draws nothing. The letters are in the table below and in
  the cheat sheet too, and `Esc` cancels.
- **Held modifier.** Hold `Mod` or `Alt` on its own a moment and the rail and the Agent surface's project tree number
  their rows (`Mod`+`1`–`7`, `Alt`+`1`–`9`). In a wide window the footer also lists every chord on
  that key that works right now; the full list is the cheat sheet.
- **Cheat sheet.** Press `?` (while not typing) to open a searchable modal of every shortcut. With the mouse, or
  while typing, click the `?` at the right end of the footer (a wide window), or open it via Search (`Mod`+`P`) → Commands → "Keyboard shortcuts".

## Global (work anywhere, including inside the terminal)

| Keys | Action |
|---|---|
| `Mod`+`1`…`8` | Jump to a surface — `1`–`6` in order: Cockpit, Jarvis, Agent, Usage, Code, Diff; `7` is Library and `8` is Study, which sit fifth (Study) and sixth (Library) on the rail (after Usage) and take the last chords so the other six keep theirs. Hold `Mod` a moment to see the numbers on the rail |
| `Mod`+`P` | Search — opens on the Files scope on Code (see below) |
| `Mod`+`N` | New agent: opens the New dialog on an agent row |
| `Mod`+`Shift`+`R` | New run: opens the New dialog on a run row |
| _(no chord)_ | New council: opens the council Setup in the project of the agent in focus, else the first registered project. From Search → Start → "New council…" (or `wsh ui do new-council`), or New → **Council** with a project picked, which opens Setup in that project. No chord: a council costs several million tokens, so it is never a keystroke away |
| _(no chord)_ | Review the sidebar: opens a page on the Agent surface that reads every agent in the sidebar (a small model writes a one-line summary of each, and suggests Close or Keep), with a Close / Keep switch per agent and one **Close N agents** button. From Search → "Review the sidebar" (or `wsh ui do review-sidebar`, or What's new's Try it), or the **Review** button in the app bar beside the project switcher, on the Agent surface. Opening an agent from a row shows its Chat and the button reads **Back to review**, which brings the page back with your picks; `Esc` or **Cancel** ends the review and writes nothing. No chord: each open can start small-model reads, so it is never a keystroke away |
| _(no chord)_ | Open Sidecar: the second window for another screen: one big number of urgent things that need you with their cards under it on the left, and a plain list of your agents on the right (the S button makes it a 340 × 640 window with the same screen in one column). From Search → "Open Sidecar" (or What's new's Try it). It opens maximized on a screen other than the main window's, centred when there is only one; `F11` or its full-screen button toggles full screen; it closes with the main window, and a main window hidden to the tray icon leaves it open. Inside it `↑` / `↓` walk the cards and then the agents (`←` / `→` do nothing), `1`–`9` answers the selected ask with that option, `Enter` opens the selected card or agent in the main window; they pause while its Resources view (the RAM and CPU figures in its title bar) covers the screen. No chord: it is opened once and left on its screen |
| `Mod`+`Shift`+`T` | Reopen the agent closed last, as a browser reopens a closed tab: its conversation comes back asleep (codex, which cannot sleep, resumes awake), and starts on Wake or a message. Keeps the last 5 closed agents, until arcterm restarts; older ones open from Conversation History. From inside a terminal too |
| `Mod`+`Shift`+`O` | Open a tool: the picker for lazygit, yazi, btop and your own tools (see below), opening in the focused agent's folder, else the project root. From inside a terminal too. Not bare `Mod`+`O`: on Windows that is `Ctrl`+`O`, which a TUI or the shell may take |
| `Mod`+`Shift`+`N` | New note: opens the Note panel beside the rail (pressed again, closes it), as the nav rail's Note button (above Translate) does. One box: its first line is the title, and it saves as you type. Click a recent note under the box to edit it there. `Mod`+`Enter` (`Ctrl`+`Enter` too on a Mac) or `Esc` saves and closes. From inside a terminal too. In Float it opens Search's Notes with a new note instead |
| `Mod`+`Shift`+`D` | Translate: opens the Translate panel beside the nav rail (its button sits above Setup), or closes it if it is open. Type or paste text and the translation shows below, from English to Vietnamese unless you pick other languages (⇄ swaps them); `Esc` or a click outside closes it, and the text stays for next time. From inside a terminal too. In a float, where the rail is hidden, it opens the same panel over the terminal, as the float's Translate tab does, and `Esc` or the same key goes back to the terminal |
| `Mod`+`Shift`+`Backspace` | Clean Slate: stop every agent. A confirm counts what it will stop first (runs paused, never cancelled; agents put to sleep, a question one is asking kept; services keep running), and `Enter` stops. The report opens after, and a Clean Slate row in Needs you holds Resume until you press it. From inside a terminal too; also Search → Commands → "Clean Slate: stop every agent" |
| `Mod`+`G` | Go to…: opens the go-to leader (see below) |
| `Mod`+`J` | What's waiting: the avatar popup (Jarvis peek), on any surface, from inside a terminal too (on Windows it takes `Ctrl`+`J` there; Shift+Enter is the newline). Hold `Mod` on its own and the creature shows a `J` |
| `Mod`+`,` | Settings, as in VS Code and every Mac app |
| `Ctrl`+`Tab` / `Ctrl`+`Shift`+`Tab` | On the Agent surface (a float and fullscreen included): the tab switcher, as the system's app switcher works. Hold `Ctrl`, press `Tab` to move through your agents and terminals (recent first; `Shift`+`Tab` goes back), and let go of `Ctrl` to open the one picked; `Esc` stays where you are. A quick `Ctrl`+`Tab` flips to the tab you were on before without drawing it. `Option`+`Tab` / `Option`+`Shift`+`Tab` too on a Mac, letting go of `Option` |
| `Mod`+`Shift`+`W` | Close the agent in focus (its conversation stays in History; `Mod`+`Shift`+`T` reopens it), or close the terminal in focus, as a terminal app closes its tab: the pane you are typing in, else the selected agent. Works from inside the terminal, and asks first only for a working agent, one whose run still has open agents, or a terminal. Delete has no key: it is under More in the agent's menus. It has no plain `Mod`+`W` form: on Windows `Ctrl`+`W` deletes a word in the terminal, and a Mac uses the same shape |
| `Cmd`+`K` (macOS) | Clear the focused terminal's screen |
| `Mod`+`=` / `Mod`+`-` / `Mod`+`0` | Zoom the window in / out / back to the default 110% (`Cmd` on macOS) |
| `Mod`+`M` | Fold the window into Sprout, from the cockpit or a float, even from inside a terminal; folded, the same key brings the window back. Settings → Jarvis & Office → Folding → Minimize: Dock sends it to the Dock or taskbar instead |

Setup and Settings have no `Mod`+number slot — the positions are bound to `SURFACE_ORDER`
(`frontend/app/view/agents/agents.tsx`), which excludes them. Reach Setup with `Mod`+`G` `.` and Settings with `Mod`+`,` or `Mod`+`G` `,`.

## The New dialog (New agent, New run, Open a tool)

One dialog starts an agent, a terminal, a run or a tool. At its right is the **project list**, 226px wide, one project per
row; at its left the task sits in a **card** with Launch inside it, like a chat box. The card's text (a run's Goal) is
where the dialog opens, with focus in it; a terminal, a tool or a council has no text and opens with focus on the project
list. The card's button row holds a `+` at its left (a menu: Attach files, Add a flag, Worktree, Show command), then (for Claude Code) the model label
with its effort, such as `Opus 5.5 High`, and Launch. Under the card are the agent chips and, under them, Resume…, a rule
and the other ways to start: Quick run, Orchestrate, Tool and Council. With a run, a tool or a council picked, the agent
chips go and the route row starts with ‹ Agent. A Quick run's or an Orchestrate's own choices (models, Approvals, Workers at
once, When) are rows under the card; Tool puts the tool list in the card, at its left. A long project, session or tool list
scrolls inside its column, and the card's button row is never cut off. The keys of the agent chips and the routes are in
their tooltips.

Resume… (or `Alt`+`R`, `↑` in the empty text box, `→` in the project list, or the › at the end of the picked project's row) turns the dialog into the **resume step**, for an agent that has past sessions in the picked
project: the session list takes the project list's place at the right, New session first, and with Claude Code the picked
session's last 5 messages read above the card, which holds Back and Resume agent; scrolling to the top of them reads 10
older ones at a time, back to the session's start. The agent and the project sit in the title row; `Alt`+`←` from anywhere
in the step (the card's Back), `←` from the session list, New session, or a click on either the agent or the project,
goes back to the project list.

The model label's menu lists the models (`1`…`4`, then More models), the effort (Low, Med, High, Extra, Max) and, with
more than one Claude account, the Account. With no pick it shows what the launch will really run on: the model
`~/.claude/settings.json` names (a resume's own, the model the session was saved on), at the effort saved for it. A pick
never closes the menu, runs this launch only, and adds `--model` or `--effort` only when it differs from that.

| Keys | Action |
|---|---|
| `1`…`9` | Pick that row in the focused list (Project or Session); in Session `1` is New session. With the model menu open, `1`…`4` pick that model instead, and the menu stays open |
| `Alt`+`1`…`9` | From the lists and the text or goal box, without leaving it: pick that agent chip, then Quick run, Orchestrate, Tool and Council. Not from a one-line field (the command, the branch, a search box, a plan path), where `Option`+digit types a character on a Mac; `Alt`+`R` and `Alt`+`M` below have the same exception |
| `0` | In the project list: No folder, pinned at its foot |
| `↑` / `↓` | Walk the focused list: the projects, the sessions, or the tools |
| `←` / `→` | With Tool picked, `←` from the project list steps over to the tool list at the card's left, and `→` there comes back. With past sessions of this agent in the picked project (its row ends in ›), `→` in the project list opens the resume step there, and `←` in the session list goes back to the project list; otherwise they do nothing in the projects |
| `Alt`+`←` | In the resume step, from anywhere (the text too): Back to the project list |
| `Alt`+`R` | With a session of this agent in this project: open the resume step on the latest |
| `↑` in the empty text box | The same as `Alt`+`R`: the resume step on the latest session. So resuming here is `Mod`+`N`, `↑`, `Enter`. With text in the box, `↑` moves the cursor |
| `Alt`+`M` | With Claude Code picked, the resume step included: step the model label through its menu's rows from the checked one, wrapping (the row of its own first when `settings.json` names a model outside the four, or "Claude Code decides", then the four). The pick runs this launch only; a `--model` typed in the Command field wins on a new launch |
| letters | In the project or session list, start typing the task (or a run's goal): focus moves to that box with the letter in it. A pick with no such box (a terminal, a tool, a council, a run from a plan file) filters the project list by name instead; `Backspace` shortens the filter |
| `/` | In the project list, or the session list of Claude Code or Pi: open the list's search box in place of its header (the magnifier at the header's right, and the "N more" row, do the same). The project box filters by name; the session box filters by title at once, then adds the sessions whose conversation holds the words under "Matched by content", each with its snippet. The digits number across both groups |
| `↓` / `Esc` in the search box | `↓` goes to the list's first row. `Esc` (or the box's ×) closes the box, clears its filter and puts focus back on the list; `Esc` again closes the dialog |
| `a`…`z` | In the tool list (with Tool picked): pick the nth tool. `↑` / `↓` walk the list, `Enter` opens the tool |
| `Tab` / `Shift`+`Tab` | Next / previous stop, in the order the dialog draws them, and round again: the card's fields from the top (the text or goal box, the branch while Worktree is on, the command while it is open), a run's rows under the card (the model pickers, Approvals, Workers at once, When and its After list), then the list at the right (the projects, or the sessions in the resume step). So `Tab` from a new agent's text reaches the projects only while neither the branch nor the command is open. A terminal has the project list and the command; Tool has the tool list, All tools in Setup and the project list; an open search box comes before its list. The card's icons, the model label and Launch, the agent chips and the routes are for the pointer (`Alt`+`1`…`9` picks the chips), and so are the flag and branch popovers' rows; a ticked flag keeps its popover open |
| `Enter` | Launch, from the text or goal box, a list, the tool list or a one-line field. While the machine is busy (memory pressure high or critical, or the CPU over 85% two readings running), launching an agent with a task holds it instead: it waits as a dashed row among its project's agents, task and images kept, and a click on the row shows it with Start now and Add to the initiative it matches |
| `Shift`+`Enter` | In the text or goal box: a new line. In the resume step it does nothing, as the session is read above the card |
| `Mod`+`Enter` | Launch, from anywhere in the dialog |
| `Esc` | Close the open popover (the flags, the branches), the model menu (the Account submenu with it), a list's search box or the project list's filter first, then the dialog. What you typed in the text box is kept for the next open |

## Open a tool (`Mod`+`Shift`+`O`)

A palette-style picker for the tool library (Setup → Tools). Its first line says where the tool will open: the focused
agent's folder (its worktree when it has one), else the project root, else Home. Other ways in: Open a tool… in an
agent's header `…` menu, and Search → Commands → "Open a tool…". The search box has focus on open.

| Keys | Action |
|---|---|
| letters | Filter by name, command or purpose |
| `↑` / `↓` | Move through the list (Installed, Not installed, Yours); the pointer moves the selection too |
| `Enter` | Open the selected tool in the centre. A tool that is not installed, is installing, failed, or is not on PATH answers with a line instead |
| `Shift`+`Enter` | Open it in the panel under the agent |
| `Mod`+`Enter` | Open it as a split cell under the agent in view; with the split full (4 cells) it opens in the centre |
| `Mod`+`I` | Install the selected built-in tool that is not installed |
| `Esc` | Close |

## Go-to surface — leader `Mod`+`G`

| Keys | Surface |
|---|---|
| `Mod`+`G` `c` | Cockpit (home) |
| `Mod`+`G` `a` | Agent |
| `Mod`+`G` `j` | Jarvis — channels, records, recall |
| `Mod`+`G` `l` | Library — Conversations, the Canvas gallery and Boards, on the tab you left it on |
| `Mod`+`G` `s` | Conversation History (opens Library on its Conversations tab) |
| `Mod`+`G` `v` | Canvas gallery — every project's design canvases (opens Library on its Canvases tab) |
| `Mod`+`G` `o` | Councils — every project's councils, closed ones too (opens Library's Conversations with the Council chip on) |
| `Mod`+`G` `d` | Boards — the boards agents drew, an ended agent's included (opens Library on its Boards tab) |
| `Mod`+`G` `f` | Files |
| `Mod`+`G` `u` | Usage |
| `Mod`+`G` `e` | Study — English practice: progress and the word notebook (`s` is Conversation History) |
| `Mod`+`G` `b` | Code — browse source |
| `Mod`+`G` `.` | Setup — instructions, skills and the tool library |
| `Mod`+`G` `,` | Settings |
| `Mod`+`G` `p` | Search |
| `Mod`+`G` `w` | What's waiting — the avatar popup (Jarvis peek), on any surface |

## Search (`Mod`+`P`)

One overlay with scopes: All, Needs you, Go to, Agents, Runs, Sessions, Records, Notes, Projects, Files, Commands.

| Keys | Action |
|---|---|
| `Tab` / `Shift`+`Tab` | Next / previous scope |
| `n:` `g:` `a:` `r:` `s:` `re:` `no:` `p:` `f:` `c:` typed first in All | Narrow to Needs you, Go to, Agents, Runs, Sessions, Records, Notes, Projects, Files, Commands. A `\` or `/` right after the colon keeps it as text, so a pasted `c:\path` stays a query |
| `@` `/` `#` `>` typed first in All | Jump to Agents, Sessions, Projects, Commands (the older sigils) |
| `→` with the caret at the end of the query | Open the selected row's actions (a run, agent, session, record, initiative or project). Mid-query, `→` moves the caret |
| `←` or `Backspace` on an empty action filter | Leave an action's input, then the action list, back to the results with the query and selection as they were |
| `1`…`9` in Needs you | Answer the selected ask with that option, in place |
| `Enter` in Notes | Edit the selected note in the right pane, in place of its preview. It saves as you type |
| `Mod`+`C` in Notes, nothing selected in the query | Copy the selected note as markdown and close |
| `Del` twice in Notes, caret at the end of the query | Delete the selected note. Any other key after the first `Del` cancels |
| `Enter` on "New note", the last row in Notes | Write a note in the right pane; the query becomes its first line, the title |
| In the note editor: `Mod`+`Enter` (`Ctrl`+`Enter` too on a Mac) or `Esc` | Back to the Notes list on that note. The box saves as you type and once more as you leave; closing the palette (`Ctrl`+`P`, a click outside) saves it too |
| `Mod`+`Enter` | The selected row's alternate action, named in the footer. On the goal block, open an orchestrator run instead of a Quick one |
| `Backspace` on an empty query | Leave a picker, then drop back to All |
| `path:123` in Files | Open the file at that line; a bare `:123` on Code moves the open file |

The Agents scope lists the plain terminals and tools beside the agents (a terminal's status reads `running` while it
runs a command, else `terminal`); `Enter` opens one in the centre.

In All, text that names nothing is a goal: Quick and
Orchestrate open the New dialog on that run row with it
filled in and the active (else last used) project preselected, so the project is confirmed there
before anything starts; the Ask rows send it as a one-shot ask in that project. When the
text names something, Enter opens that, and one "Start as a goal" row below expands into the same
choices. A verb names something too: "cancel" lists "Cancel run · <run>" for each run that can be
cancelled now, in All and in Commands, so it never starts a run named "cancel".

## Navigation within a surface (Navigate posture)

| Keys | Action |
|---|---|
| `[` / `]` | Previous / next surface, in the order the rail shows them (Cockpit, Jarvis, Agent, Usage, Study, Library, Code, Diff; wraps). In Library an open canvas takes them for its boards |
| `j` / `k` (or `↓` / `↑`) | Move the cursor within the active region |
| `Enter` | Open / activate the item under the cursor |
| `Space` | Peek the item under the cursor in the avatar popup, without leaving the surface (see Peek below) |
| `Esc` | On a deep surface (Jarvis, Files, Usage, Study, Code, Library), go back to the surface you jumped from (opening a run, file, diff or agent from elsewhere), else return to the Cockpit. On Usage's By work, first go back from an item to its scope, then from a project or initiative to All usage. In Library it goes back out of what is open first (see Library below). In a composer or text field, leave Type posture first. |

## The avatar popup (what's waiting)

Click the creature that walks the footer (the window's bottom edge in a narrow window), or press `Mod`+`G` `w`, to open it.

| Keys | Action |
|---|---|
| `j` / `k` (or `↓` / `↑`) | Move between the waiting rows |
| `Enter` | The focused row's button: approve, retry, accept, land again, open, or open its answer form |
| `1`…`9` | Answer the focused row's question with that option (a one-question, single-pick ask); on a question with several parts or several picks, open its answer form and pick that option |
| `Space` | Peek where the focused row's Open would go |
| `/` | Ask Jarvis (the composer at the bottom) |
| `Esc` | Close |

Opening it from a "Needs you" bubble puts the cursor on that question, with its answer form open when it has one.

The answer form (a question with several parts or several picks; `Enter` or **Answer** opens it under the row):

| Keys | Action |
|---|---|
| `1`…`9` | Pick that option of the current question; on a multi-pick question, press it again to unpick. A single pick moves on to the next unanswered question |
| `←` / `→` | Previous / next question |
| `Enter` | Send once every question has an answer, else go to the first one still unanswered |
| `Esc` | Fold the form, from its text field too; a second `Esc` closes the popup |

## Peek (the avatar popup's item view)

A peek shows a run, agent, record, initiative or memory note in the avatar popup. It writes no
selection on the surface underneath. `Space` on a row cursor peeks it;
holding `Mod` underlines every link that can be peeked, and `Mod`+click on one peeks it instead of opening it
(`Cmd`+click on macOS, where `Ctrl`+click is the right click).
`Space` never peeks while focus is in a text field.

| Keys | Action |
|---|---|
| `Enter` | Open the item on its own surface (absent for a memory note, which opens nowhere else) |
| `Backspace` | Back to the avatar popup's hub |
| `Esc` | Close the popup, or return to the hub if the item was opened from it |

A link inside an item view does a full open, even with `Mod` held.

## Per-surface actions (Navigate posture)

### Cockpit

| Keys | Action |
|---|---|
| `j` / `k` | Next / previous card or task row |
| `n` | Jump to the next ask |
| `h` / `l` (or `←` / `→`) | Move to the other column; on an ask with several questions, switch question |
| `1`…`9` on a task row | Answer the worker's question, else run the row's action |
| `Enter` on a task row | Send the worker's answer, else open the worker |
| `1`…`9` | Select an answer option |
| `Enter` | Confirm the answer, else open focus |
| `r` | Reply inline to the agent |
| `t` | Open the agent's terminal |
| `b` | Background the agent (keeps it running) |
| `o` | Switch the Cockpit between Cards and Office |
| `←` `↑` `↓` `→` (Office) | Walk the boss (hold `Shift` to run); walls stop it, doors let it through. In the dialog box `↑` `↓` move the ▶ and `←` `→` switch the question (or, at the notice board, the page) |
| `j` / `k` (Office) | The boss walks to the next / previous desk or seat, the notice board last while something waits on you |
| `n` (Office) | Show the way to the next Needs you for a second, then walk there, riding the lift first when it is on another floor; the notice board comes after the asking desks |
| `Space` (Office) | The Office's A button (`Enter` does the same). At a desk, the notice board, the lift or a room's `+N` chip (the agents and runs that did not fit a desk or a table; `Space` on one opens its card in the panel on the right), open its dialog box; in the box, do what the ▶ points at (an answer, then Send; **Open** shows the full card in a panel on the office's right, **Terminal** goes to the agent's terminal); on the full card, it works as `Enter` above. At the lobby's Christmas tree (while it stands, 1 November to 1 January), open the tree's close-up card |
| `←` `↑` `↓` `→` / `Space` / `Esc` (Office, the tree's close-up card) | The arrows move the dashed ring to the nearest ornament that way (to any spot while one is lifted); `Space` (or `Enter`) lifts the ornament under the ring, or puts the lifted one down there, swapping with an ornament already on that spot; `Esc` puts a lifted ornament back and closes the card. The card takes every other key until it closes |
| `f` (Office) | Open the desk's full card in the panel on the office's right, or shut it; the panel's corner button makes it wider or narrower (the width stays for the next card). When the panel would cover the desk, the office slides left to keep it in view |
| `PageUp` / `PageDown` (Office) | Ride the lift a floor up / down; `Space` at the lift opens its panel (`↑` `↓` choose a floor, `Space` rides, `Esc` stays) |
| `g` (Office) | Pick up the room the boss stands in to move it: `←` `↑` `↓` `→` pick a slot of the floor, `PageUp` / `PageDown` ride the lift with the room (past the top floor, a new floor), `Space` puts it down (swapping with the room in the slot), `Esc` or `g` puts it back. Dragging a room by its title does the same with the mouse |
| `Esc` (Office) | One step back: the full card to the dialog box, the box to walking; walking, hide the Events rail the menu showed. It never takes the window out of full screen |
| `m` (Office) | The office menu: next Needs you, Notice board and Lift (walk to them and open them), Move this room, Arrange automatically (rooms by name again, Home first), next or previous desk, Events, Background (shows the Backgrounded and Background sections, hidden in Office, while it has agents), Mute sound, Cards view, all keys. The key beside an item works with the menu open: it shuts the menu and does that |
| `s` (Office) | Mute or unmute the Office's sound; what plays is set in Settings → Jarvis & Office → Office |

### Agent

| Keys | Action |
|---|---|
| `↓` / `↑` (or `→` / `←`) | With the focus in the Agent tree: next / previous row of the project tree, agents and terminals, in the tree's order. A terminal row takes the centre as an agent does. `j` / `k` no longer step agents |
| Any letter, digit or symbol | With the focus off every field on the Agent surface (a row of the tree just clicked, Chat's conversation) and the agent showing Chat: goes into its chat box, which takes the focus, so you type on without `Tab`. In Chat every letter is text: the bare-letter agent keys (`d`, `f`, `i`, `r`, `p`, `Shift`+`F`…) act only with the agent in Terminal (or a canvas or review in its place), and their `Alt` twins below act from Chat. Focus read's `j` / `k` stay, with the focus in a conversation read with focus read; Space stays the focused control's press |
| `Alt`+`K`, `Alt`+`D`, `Alt`+`I`, `Alt`+`F`, `Alt`+`Shift`+`F`, `Alt`+`V`, `Alt`+`P` | `Option` on a Mac. The `Alt` twins of Chat / Terminal (`Mod`+`Shift`+`K`), the rail (`d`), the initiative (`i`), fullscreen (`f`), float (`Shift`+`F`), review (`r`) and hand to phone (`p`): they work in Chat, from its box too, never from inside the terminal. Hold `Alt` a moment and each header button shows its key (and the rail's strip `D`), as the tree's rows show their `Alt`+digit |
| `Mod`+`` ` `` | Fold the terminal panel under the agent to a 32 px strip showing the terminal's name and latest output line, or open it again. Works from inside the terminal; active only while a terminal is in the panel, else the key is the terminal's own. By key position, so the same on every layout |
| `Mod`+`R` | Redraw the terminal: repaint garbled text and have the TUI draw itself again, without restarting the session (the header menu's **Redraw terminal**). On the terminal holding the keys (the panel's too), else the focused agent's. On a Mac it works from inside the terminal; on Windows only from outside one, where `Ctrl`+`R` is the shell's reverse search |
| `Ctrl`+`Shift`+`R` (Windows) | Redraw the terminal, from inside it too |
| `Ctrl`+`R`, `Ctrl`+`Shift`+`R` or `F5` in a pinned app's page (Windows) | Reload the page where it is, as a browser does. These keys never reload arcterm itself; **Reload the window** in the palette does |
| `d` | Toggle the agent rail |
| `Mod`+`\` | Fold the agent list to its thin strip, or show it again (the panel icon in the app bar). Works from inside the terminal and Chat too; not in terminal fullscreen, where the list is off screen. By key position, so the same on every layout. On the Code surface the same key opens a file to the side |
| `Mod`+`Shift`+`F` | Open the panel's Files tab with the caret in its filter box, from inside the terminal and Chat too, showing the panel when it is hidden: the focused agent's files, or the board's while a board owns the panel. It stays on the Agent surface; on the Code surface the same key is Code's Search |
| `Mod`+`Shift`+`K` | Switch a Claude agent between Chat and its terminal (the header's Chat and Terminal control, or a split cell's own switch), from inside the terminal too. From a canvas, review or brainstorm in the terminal's place it shows Chat. Acts on the agent in focus; an agent that is not Claude, or is asleep, leaves the key to the terminal. Chat or Terminal is remembered per agent |
| `Tab` | While you read a Claude agent's Chat with the focus out of the box (after a scroll, or a click in the conversation or on a pill), put the focus back in its chat box so you type on. On the page of an agent on your other machine it does the same with that page's box, unless the machine is offline. Not from a field or the terminal, where Tab is theirs |
| `Mod`+`↓` | While you read a Claude agent's Chat scrolled up, jump to the latest message (the round ↓ above the box), awake or asleep, from the chat box too, where the caret also moves down the text (to its end on a Mac). At the end already, or with no Chat on screen, the key passes. On the page of an agent on your other machine it does the same |
| `Alt`+`R` | Focus read in Chat, on or off (the toggle beside the Skim highlighter): a reading band, its top a third of the way down, lights the block on its top edge and each block after it that reaches into the band (a paragraph, list item, heading, code block, table or your message) and dims the rest; drag the band's ends in the gutter to resize it, its middle to move it. Each agent's own, remembered. While it is on, buttons under the toggle step (K, J), their keys on their faces; the mouse wheel scrolls freely and the lit blocks follow the line. From the chat box too; turning it on, or picking the agent's row in the tree, puts the focus in the conversation. With no Chat on screen the key passes; from another surface it turns focus read on and opens Agent. With the focus in an open file's markdown Preview (the Files view) it toggles focus read there instead: one switch for every markdown file, its pill (K, J) at the top of the Preview's right edge |
| `Alt`+`Shift`+`R` | Spotlight on Chat, on or off (the lamp beside Focus read, and a row in Settings → Appearance → Chat): Chat's words turn white and everything around it fades to 35%, each part full again while the pointer or the focus is in it; an agent that asks you something never fades. One switch for every agent, remembered. From the chat box too. With no Chat in the centre the key passes; from another surface it turns Spotlight on and opens Agent. The page of an agent on your other machine counts as a Chat |
| `j` / `k`, `↓` / `↑`, `Space` / `Shift`+`Space` | With focus read on and the focus in Chat's conversation (a click in it, turning focus read on, or picking the agent in the tree) or in a markdown Preview read with focus read: the lit group (the blocks in the reading band) slides one block on / back. The mouse wheel and a trackpad scroll freely: the lit group is whatever crosses the line, and it stays where you stop. At either end of the conversation the reading tick rides the lit block. Not in the chat box, the Agent tree (where `j` / `k` type into the chat box) or the terminal |
| `Escape` | With focus read on and the focus in Chat's conversation or a markdown Preview: turns focus read off; the focus stays there, so a second `Escape` goes back or stops a working turn as usual |
| `Tab` / `Shift`+`Tab` | In the chat box while suggested replies show under it: pick the next (or previous) one, wrapping round. With one picked, `Enter` takes it as a click does (over text you typed it asks first) and `Esc` lets go of it; typing lets go too. In bash mode `Tab` completes instead, and an open `/` or `@` list takes it first |
| `Cmd`+`Enter` (`Ctrl`+`Enter` off a Mac) | In an empty chat box while suggested replies show: take the first one, as a click on it does. A queued message's Send now comes first; with text in the box it sends that text |
| `Ctrl`+`Enter` (`⌘`+`Enter` on a Mac) | In an empty chat box while a message shows Queued: Send now (Claude Code's send-now chord). With text in the box it sends that text, as Enter does |
| `Esc` | In Chat while Claude works, in the chat box or out of it: stop the turn, as `Esc` in Claude Code does. The messages that show Queued, or else the message Claude has not answered yet, come back into the box ahead of what you typed. A second `Esc` while the turn stops is swallowed. When Claude is not working, the box lets go of the keys, and out of the box `Esc` goes back as below |
| `↑` | In an empty chat box while messages show Queued: take them back into the box, as `↑` in Claude Code's own box does; the turn runs on. Otherwise it recalls the messages you sent |
| `i` | The focused agent's initiative (not while you type: in the chat box `i` is a letter). Opens or closes the agent's Initiative tab on the rail, in Chat and Terminal alike: the first press shows the rail on that tab (progress, the chunks, Plan to review, the latest note), the next goes back to the tab it came from. The initiative's row in the header's ⋯ menu (`<initiative>` with `done/total` at its right) does the same on a click, in a split on the cell it sits in. An agent with no initiative opens the Link to an initiative picker instead, which hangs from the header's ⋯ button (the menu has the row too: Link to an initiative…, key `i`). The tab takes the keyboard when it opens, and there: `m` Mark done (the agent moves on to the chunk that starts), `n` Add note, `w` Switch to this chunk (move the agent to the chunk under the cursor, when no one holds it, and tell it at once when the chat box is empty), `↑` / `↓` move over the chunks, `Enter` opens a chunk's status menu, `i` goes back to the previous tab, and `Esc` gives the focus back to the chat box. The Brainstorm tab is wide (600 px, or the widest the cell leaves; its own grip sets its width, which Files keeps apart) and holds the agent's design questions while it asks them (and in the moment after an answer, until the agent writes the next): a switch at its top, Question · Decided · Boards, picks what fills the tab: the question, the judge's wait or the note that the agent is writing; Decided so far, one short row per answer that opens on a click; or the board cards (each agent keeps its view, and a new question that comes while another view shows puts a dot on Question instead of switching). It opens by itself at a brainstorm's first question, once, and when you pick it. `Ctrl`+`Shift`+`B` (anywhere on the Agent surface), `b` (where a bare letter is a shortcut, so not in Chat, whose letters are typed), the header's Brainstorm option, Chat's "Question N is open in the Brainstorm tab" line and the agent's chip in the tree open the tab on Question with the focus in it. There: `1` / `2` / `3` show Question, Decided and Boards, `a`–`d` focus that answer while Question shows (`Enter` sends it), `b` picks B when B is an answer there and otherwise opens the design over Chat (once the design is done, the review in the center), `]` / `[` open the first / last board of the Boards view large over the agent's cell from any view, Chat or terminal (there `Esc` closes it, `←` / `→` step to the previous / next board), and `Esc` gives the focus back to Chat's box (with the design open over Chat it closes the design first). `Tab` reaches the switch, the decided rows (`Enter` or `Space` opens one) and the board cards. A part's link and "Open the design" open the design in the center with that part's row open; when the design is done and the center is not on it, the tab offers **Review the design** |
| `Shift`+`N` / `Shift`+`P` | With the rail's Changes tab showing: next / previous change, over every file's hunks in order (a closed file opens while a step is in it, and closes again when the next step leaves it; one you opened stays open). Not from a field or the terminal |
| `Shift`+`W` | With the rail's Changes tab showing: hide whitespace changes (the Diff surface's switch, shared) |
| `m` | With the rail's Changes tab showing and some of its diff rows selected as text: comment on those rows (a draft card opens under the last one). The same key as on the Diff surface; with nothing selected it passes. Not from a field or the terminal |
| `f` | Toggle terminal fullscreen |
| `Mod`+`Shift`+`Enter` (or `F11`) | Toggle terminal fullscreen from inside the terminal too. A Mac keyboard has no `F11` of its own, so `Cmd`+`Shift`+`Enter` is the one to use there |
| `Shift`+`F` | Toggle float: the window shrinks to the focused terminal, and its pin keeps it on top of other apps |
| `r` | Review: open the focused lead's Spec review or Plan review dialog, or show the focused agent's Doc review in place of its terminal |
| `p` | Hand the agent to the phone (remote mode), or take it back; a run's worker or a codex session cannot be handed over |
| `Esc` | Back to where you jumped from, else to Cockpit (not while a Claude agent showing Chat works: then it stops the turn, above; nor on the page of an agent on your other machine while it works: then it stops the turn there); exits fullscreen first; from a council, a project's Overview or a held agent, back to the terminal; from the sidebar review, Cancel (the review ends and writes nothing) |
| `Enter` / `Mod`+`Enter` | With a held agent showing: Start now. `Enter` from anywhere on the surface but a field or a button; `Mod`+`Enter` from a button too |
| `Shift`+`Esc` | Return focus to the nav (from inside the terminal) |
| `Ctrl`+`C` | In a terminal on Windows: copy while text is selected (the selection goes with it), else the interrupt as always. `Cmd`+`C` copies on a Mac. `Ctrl`+`Shift`+`C` copies too |
| `←` / `→` / `Home` / `End` | Move between the panel's tabs (Overview, Files, Changes, Transcript; Transcript is missing while the agent shows Chat) while its tab strip has focus; the agent keys stand down there. The open files are not tabs of this strip: Files shows how many are open beside its icon |
| `←` / `→` / `Home` / `End` | In the Files view's row of open files, with focus in the row: show the previous / next / first / last open file (the row wraps); the agent keys stand down there |
| `Ctrl`+`Shift`+`Y` | Hide or show the file tree beside the open file in the panel's Files view (the **Hide file tree** button at the right end of the file's header). One choice for every agent and board, kept across restarts. Live while a file is open beside a tree the panel has room for (611 px or wider); with no file open, no tree or a panel too narrow the key passes. `Ctrl` on a Mac too, not `Cmd`. From inside the terminal and Chat's box too |
| `↑` / `↓`, `←` / `→`, `Enter` | In the panel's Files tab (its tree): move the cursor, collapse / expand a folder; `Enter` on a folder opens or closes it, on a file opens it in the preview tab (its name in italics), which the next opening of a file from the tree replaces |
| Click, double click | On a file in the panel's Files tree: a click opens it in the preview tab; a double click keeps it as a tab of its own. `Mod`+click and `Shift`+click only select rows and open nothing. A file opened from Chat or Changes, a pinned file or a new file is a kept tab from the start. On a tab in the open-files row: a click shows it, a double click keeps a preview tab, a middle click closes it |
| `Mod`+`Shift`+`F` | In the panel's Files tab (its filter box or tree): the caret back in the filter box, its text selected. To search the files' contents, the search button beside the folder's name opens Code's Search with the filter's text |
| `n` / `Shift`+`N` | In the panel's Files tab: a new file / a new folder in the cursor's folder, named in a row typed in place (`Enter` makes it, `Esc` cancels); a new file opens as a kept tab in the open-files row |
| `F2` / `Delete` | In the panel's Files tab (its tree): rename the cursor's row in place (`Enter` renames, `Esc` cancels) / delete the selected rows, or the cursor's row, after a confirm |
| `Esc` | In an open file in the panel's Files view: cancel the comment being written, else close the find bar, else close the file's tab. On a row of the tree beside the file, `Esc` leaves the file open |
| `Mod`+`F` | In an open file in the Files view: find in the file. In a markdown Preview a find bar opens with the selected words; `Enter` / `Shift`+`Enter` step to the next / previous match and `Esc` closes it. In Source and Diff, the editor's own find |
| `c` | In an open file's Preview of a markdown file (the Files view), comment on the selected text |
| `q` | In an open file's Preview of a markdown file (the Files view), quote the selected text into the agent's chat box under its file and lines (`path:N-M`, the lines of the blocks it touches), the caret under it. Only while the agent shows Chat |
| `q` | In Chat (an agent's or a council's), with text selected in the conversation and its ↩ Reply button up: quote the selection into the chat box, as the button does. Not while typing in a box |
| `c` / `Mod`+`C` | In Chat (an agent's or a council's), with text selected in the conversation and its Copy button up (beside ↩ Reply, hinted `c`): copy the selection, as the button does, with its check. Not while typing in a box |
| `a` | In an agent's Chat, with text selected in the conversation and its Ask privately button up (beside ↩ Reply): open the right rail's Ask tab and put the selection on its box as a quote, to ask about it in a new side chat without sending the agent anything, as the button does. Not while typing in a box, and not in a council's chat or an open file, whose menus have no Ask privately |
| `w` | In an agent's Chat, with text selected in the conversation and its Add to words button up: save the selection (up to 6 words) to your words with the sentence around it, as the button does. A longer selection shows a toast and keeps the bar, to be shortened. Not while typing in a box, and not in a council's chat or an open file, whose menus have no Add to words |
| `Esc` | In the right rail's Ask tab, with the box empty: with a passage staged, take the passage back (with no chat yet the tab closes with it and the panel goes back to Overview); with none staged, put the caret back in the agent's Chat box (when the agent shows no Chat, `Esc` goes on as before). With words typed in the box, the box keeps its own `Esc` |
| `Alt`+`Q` | In an open file's Source (the Files view), quote the selection into the agent's chat box under its file and lines, the caret under it; also "Quote in chat" in the editor's right-click menu. Only while the agent shows Chat |
| `Mod`+`Enter` | In an open file in the Files view: add the comment being written; outside a comment box, send the comments to the agent |
| `Ctrl`+`Shift`+click on a file path in an agent's terminal (`Cmd`+`Shift`+click on a Mac) | Peek at the file: a read-only card unfolds under the line with Preview (markdown), Source, Diff against HEAD and Open in Code. A plain `Ctrl`+click on the same path still opens it (the agent's panel, else Code). Only in an agent's terminal, not a plain one |
| `Enter` / `Esc` in the Code peek card | Open the file in Code / close the card. The card owns both keys while focus is in it; with focus in the terminal `Esc` still reaches the agent |

### Library

Opened with `Mod`+`7`, `Mod`+`G` `l` or the rail's Library button: the archive of what is over, in three tabs across the top.
**Conversations** is Conversation History (a past session's transcript, a run's detail) and holds the councils and judge pairs
that have left the Agent tree (a council's Discussion, Report and Map, a pair read-only), **Canvases** is the Canvas gallery
and its viewer, and **Boards** is every board agents drew (see Library: Boards below). Library opens on the tab you left it on;
`Mod`+`G` `s`, `v` and `d` open it on Conversations, Canvases and Boards, and `Mod`+`G` `o` opens Conversations with the
Council chip on. It is a surface of its own, so the agent keys (`d`, `f`, `r`, `c`…) never reach it. Resume, a live agent, a
running council, a live pair and a live agent's board open on the Agent surface instead.

| Keys | Action |
|---|---|
| `1` / `2` / `3` | Show the Conversations / Canvases / Boards tab. Not while a text field has focus |
| `Esc` | In a session, a run, a council or a pair opened in Conversations at full width: back to the list, and to the surface it was opened from (Usage, the Brief…) when it came from one; in a council, after closing an open thread or the Sources panel. Anywhere else (a list, the canvas grid): back to the surface you jumped from, else the Cockpit |

#### Library: Conversations

`j` / `k` (or `↓` / `↑`) move the list cursor, and `Enter` jumps to a live session or resumes an ended one. A search result
opened from the search box shows its session with a find bar over the transcript ("2 / 7"): `Enter` / `Shift`+`Enter` step to
the next / previous match, and `Esc` closes the bar.

#### Library: Canvases

The gallery is a grid of cards (Today / Yesterday / Earlier); a card opens in a viewer that shows one board at a time. `[` and
`]` page an open canvas's boards and, while it is open, do not switch surface.

| Keys | Action |
|---|---|
| `←` / `↑` / `↓` / `→` | In the grid: move the card cursor. Down from the last row of a group continues in the next group, in the same column |
| `Enter` | In the grid: open the canvas under the cursor |
| `/` | In the grid: search topic, board and project names. `Enter` in the box opens the first match, `Esc` empties it, and a second `Esc` gives the keys back to the grid |
| `Esc` | In the grid: back to the surface you jumped from, else the Cockpit |
| `←` / `→` | In an open canvas: previous / next board, round the ends. `[` / `]` step too, but the hints show only the arrows: a Vietnamese Telex input method turns `[` `]` into `ơ` `ư` |
| `Esc` | In an open canvas: close the link picker (the header's **Link an older version…**) if it is open, else back to the grid. Inside the picker's search box the first `Esc` closes the picker too |
| `Esc` | In the version scan's review (the grid's **Scan for versions** button): cancel, back to the grid. Nothing is linked, and the scan counts as done |
| `←` / `↑` / `↓` / `→` | In Clean up (the grid's **Clean up** button): move the card cursor over the suggested group, then Newer |
| `Space` | In Clean up: tick or untick the card under the cursor. A click does the same; **Untick all** and **Move to trash** are in the bar |
| `Esc` | In Clean up: cancel, back to the grid |

#### Library: councils in Conversations

A council opened from outside Conversations' list (a toast, Jarvis, `wsh ui reveal`) or from one of its council rows reads at
full width under a Back row, and has the keys of a council on the Agent surface (see Agent: council chat below): the chat's
`j` / `k`, `Enter`, `p`, `Tab` and `Esc`, and `r` / `c` / `m` for the Report, Discussion and Map. They act on the council in
Library, never on the one Agent's centre column may be showing. `Esc` with no thread open goes back to the Conversations list.
A judge pair that is not live opens the same way, read-only, under its own Back row: `Esc` goes back to the list.

#### Library: Boards

The list is the project picked in the app bar (every project when none is), newest first, with a search box over it. A row
opens the board: a live agent's alone on the Agent surface, attaching no agent (drag an agent onto the board to make it a
bubble; Open on the card an agent's draw ends in attaches that agent), an ended agent's here, with its canvas, its turns and **Open conversation**. The list has no keys of its own beyond the tab keys (`Tab` moves over the rows, `Enter` opens
one); inside the canvas the keys are Excalidraw's, and `Esc` there stays Excalidraw's too. Anywhere else `Esc` goes back to
the surface you jumped from, else the Cockpit.

### Agent: project Overview

Opened from a project folder's menu, Open overview. It covers the terminal, and `Esc` returns to it.

| Keys | Action |
|---|---|
| `/` | Search the project's history (`Esc` in the box clears it) |
| `←` / `→` | In the Activity card (`Tab` onto its grid, which starts on today): move the cursor a week back or on, showing that day's tip |
| `↑` / `↓` | In the Activity card: move the cursor a day back or on |

### Agent: council chat

A council's Discussion is a channel with threads: each idea is a message, and its reply chip opens the thread in a panel
on the right. A council covers the terminal, so the agent keys (`j` / `k`, the arrows, `d`, `f`…) stand
down there and `Esc` goes back to the terminal. A council opened in Library's Conversations has the same keys, and its `Esc`
goes back to the Conversations list. These keys are the chat's only while focus is inside its channel or
thread (click it, or `Esc` out of a box), not in a text field; elsewhere nothing here is live.

| Keys | Action |
|---|---|
| `j` / `k` | Move the cursor to the next / previous idea of the channel (ringed). It stops at either end |
| `Enter` | Open the thread of the idea under the cursor. With a button focused (Send to the others, Edit, Drop, an idea's reply chip) `Enter` presses that button instead |
| `p` | Set the idea under the cursor as the council's direction: its title becomes the line every seat reads first (the Memory tab). The direction is checked against what the seats agreed first, so a clash is held there for you to Edit, Set anyway or Discard. Needs an idea under the cursor; a message is set with its **Set as direction** pin button |
| `Tab` | Reading the council with the focus out of a box (after a scroll, or a click on an idea or a pill), put the focus back in the message box so you type on: the open thread's reply box when the focus is in that thread, else the channel's. Not from a field, where Tab is its own; with the Report or the Map shown it passes |
| `Esc` | Close the open thread, which gives `j` / `k` back to the channel. With no thread open, `Esc` leaves the council for the terminal. In the message box or a thread's reply box, `Esc` returns focus to the channel or thread first |
| `Tab` / `Shift`+`Tab` | In the message box (or a thread's reply box) while questions to ask next show under the text: pick the next (or previous) one, wrapping round. With one picked, `Enter` sends it (over text you typed it asks first), `Shift`+`Enter` puts it in the box to edit first, as a click does, and `Esc` lets go of it; typing lets go too. An open `@` list takes `Tab` first |
| `Enter` | In the message box: send. `Shift`+`Enter` adds a line. After an `@`, `↑` / `↓` pick a seat and `Enter` or `Tab` takes it, `Esc` closes the list |

The view keys are live on any of a council's three views while focus is not in a text field; each tab of the header's
strip shows its key:

| Keys | Action |
|---|---|
| `r` | Show the Report (on the Report already: glide down to its body) |
| `c` | Show the Discussion, the chat |
| `m` | Show the Map |

### Agent: terminal grid

A cell is an agent or a terminal (a shell, lazygit beside the agent). Open a split by dragging a live agent or terminal
from the tree onto a terminal (up to four cells), or by right-clicking its row and picking **Open in split**. From the
keyboard it is in the palette: `Mod`+`P`, the agent or terminal, `→`, **Open in split**. A split needs an agent or
terminal with no cell yet and a grid with room; otherwise the menu item is disabled and the palette action just opens it.
A terminal in the centre has the same in its header, **Open beside `<agent>`**, and a terminal in the panel in its bar.

Once there are two cells, each has a bar you can drag to rearrange it; the `×` on it takes the agent or terminal out of
the grid and leaves it running. The header and the details rail follow the focused cell (a terminal's header is its slim
one, with **Move to the panel** and **Close**); click a cell to focus it.

The header's layout button opens the snap layouts when you click it or rest the pointer on it, as Windows does on its
maximize button: 1 | 1, 7 | 3 and 3 | 7 for two cells, one beside two stacked for three, 2 × 2 for four; the others are
dimmed. A click on a zone puts the cell in focus there, the other cells filling the rest in their order, and each zone
names the cell it would hold. `Esc` closes it. The palette has the same rows by name, with no chord: **Layout: 1 | 1**,
**Layout: 7 | 3**, **Layout: 3 | 7**, **Layout: 1 | 2 stacked** and **Layout: 2 × 2** (the cell in focus keeps its
place, only the shares change), and **Swap cells** for a split of two.

A board is never a cell of a split: it shows alone on the Agent surface, and the agents attached to it are round bubbles
in its bottom-right corner (click one for its chat window over the board; **Fold** puts the window back, **Dock** takes
the agent off the board and shows it alone). Drag an agent's row from the tree onto the board and it becomes one of those
bubbles: the board takes the whole drop, shown as **Add as bubble**, and nothing else moves. The **+** after the bubbles
starts a new Claude agent in the board's project, which becomes a bubble with its window open. A board cannot be dragged
onto an agent.

Moving between agents and terminals with the keyboard follows one rule: if it already has a cell, that cell takes focus;
otherwise it shows on its own and the split stays as it was. So picking terminal T on agent A of a split [A, B] shows T
alone; a quick `Ctrl`+`Tab` back to A brings [A, B] back. With one pane (no split), the pane simply follows what you pick.

An agent asking a question in its terminal (Claude Code's picker) takes the keyboard: choose it by any route, or have
the chosen agent start asking, and typing moves into its terminal, so `↑` / `↓`, `Enter` and the digits answer the
picker instead of moving through the list. `Shift`+`Esc` goes back to the list.

| Keys | Action |
|---|---|
| `Ctrl`+`Tab` | The tab switcher (see Global); the tab it opens follows the rule above. Works from inside a terminal, and pressed there, typing follows to the new agent's terminal |
| `Alt`+`1`…`9` | The nth row of the project tree, agents and terminals, top to bottom as the tree shows them. Hold `Alt` a moment and each row shows its number. Works from inside a terminal, where typing follows as with `Ctrl`+`Tab` |
| `j` / `k` | Next / previous agent or terminal, by the rule above, stopping at the ends of the list; not while a terminal holds focus, nor in a Chat conversation or a markdown Preview read with focus read (there they step its blocks) |
| `↓` / `↑`, `→` / `←` | The same, only with keyboard focus in the Agent tree: elsewhere (Chat's conversation, its cards) the arrows stay the page's |
| `f` / `Mod`+`Shift`+`Enter` / `F11` | Fullscreen shows only the focused cell; the grid returns when you leave it |

Canvas mode, a review, a brainstorm, the subagent view, a council, a project's Overview and a done
worker's transcript each show one thing in place of the grid; the grid comes back as it was. A terminal picked from the tree, `j` / `k`,
`Ctrl`+`Tab` or Search no longer does: it takes a cell by the rule above.

### Agent: canvas mode

`c` works when the focused agent has a canvas. In canvas mode, `[` / `]`, `d`, `f`, `F11` and `Esc` do not do their usual jobs; the agent keys (`j` / `k`, `↑` / `↓`, the `Ctrl`+`Tab` switcher) still move between agents, since the tree stays beside the canvas. On a board `←` / `→` step the boards instead of the agents.

| Keys | Action |
|---|---|
| `c` | Show the agent's canvas; from the canvas, back to the terminal. An agent with no canvas that started a council: show that council's chat on the Agent panel's Council tab (opening the panel) |
| `Alt`+`C` | Switch Chat → Terminal → Canvas → Review, skipping the ones the agent doesn't have (Chat is a Claude agent's only; an agent with a brainstorm has Brainstorm in the canvas's place, except while it asks its design questions: the rail's Brainstorm tab holds those, so the key skips Brainstorm then). A sleeping Claude agent's Chat and Terminal are disabled, so the key walks only its Canvas (or Brainstorm) and Review. Works from inside the terminal, where a bare `c` is typed into it; with only one of them, the key goes to the terminal |
| `Alt`+`W` | Close the agent whose work is done (its last turn committed and you have read it). Works from inside the terminal; when there is nothing to close, the key goes to the terminal. ⋯ → Close does the same for any agent |
| `Alt`+`S` | Ship the agent with git work left: it commits its own changes, pulls and resolves conflicts, then pushes. Works from inside the terminal; when there is nothing to ship, the key goes to the terminal. ⋯ → Ship does the same |
| `Alt`+`J` | Retry the judge: when the deep judge on a choice question (A or B?) failed, this runs it again. Works from the chat box too; with no Retry on the line, the key goes on to the terminal |
| `[` / `]` or `←` / `→` | Previous / next board |
| `m` | Mark parts of the board; in mark mode, stop marking |
| `Mod`+`Enter` | Send the marks to the agent (while any mark is unsent, in Try mode too) |

### Agent: review mode

Review mode shows the focused agent's `Doc review` in place of its terminal; `r` enters it while the agent asks one. As in canvas mode, `[` / `]`, `c`, `d`, `f`, `F11` and `Esc` do not do their usual jobs there, and the agent keys still move between agents. The canvas and the review never show at once: showing one puts the other back.

| Keys | Action |
|---|---|
| `r` | Back to the terminal |
| `Alt`+`C` | Next of Chat, Terminal, Canvas (or Brainstorm), Review (as in canvas mode) |
| `[` / `]` | Previous / next tab: Changes, PDF (a `.tex` file only) |
| `c` | Comment on the selected text |
| `e` | Suggest an edit: open the selected text's paragraph as source; `Mod`+`Enter` saves the suggestion, `Esc` cancels. The file is not changed; the agent is sent `Edit: replace "…" with "…"` |
| `Mod`+`Enter` | Approve, while there is no comment and no note to send. Inside a comment being written it adds that comment instead |
| `Mod`+`Enter` | Request changes, once there is a comment or a note. Inside a comment being written it adds that comment instead |

### Agent: brainstorm mode

`b` works when the focused agent has a brainstorm (the Cockpit's own `b`, Background, is live on the Cockpit surface only, so the two never meet). Such an agent never shows canvas mode, so `c` does nothing for it: the Terminal | Brainstorm | Review control takes the canvas's place. Brainstorm mode is the center showing the brainstorm: its design, the builder check's questions and the review of what the check changed. While the agent asks its design questions (a question, the judge's wait, the agent writing) the question is the right rail's Brainstorm tab's, not the center's; the center is on the brainstorm then only once you open the design over Chat (a link in the tab, `b` there), and the details rail stays on the right with the tab. In brainstorm mode, `d`, `f` and `F11` do not do their usual jobs, and `Esc` steps back inside the brainstorm instead of leaving the surface; the agent keys (`j` / `k`, the arrows, `Ctrl`+`Tab`) still move between agents, since the tree stays beside the brainstorm, except that `j` / `k` move between decisions while the builder check's review fills the main area (the arrows and `Ctrl`+`Tab` still move between agents there). The first time a brainstorm pane opens, a card at its top says how to use it; its ✕ keeps it away for good. The cheat sheet (`?`) lists the pane's keys; nothing at the window's bottom does.

| Keys | Action |
|---|---|
| `b` | Show the agent's brainstorm: while the agent asks its design questions, the right rail's Brainstorm tab, opened with the focus in it (Chat or the terminal stays in the center); once the design is done, the center. From the brainstorm in the center, back to the terminal (in the builder check, while the question offers a B, `b` picks it instead) |
| `Ctrl`+`Shift`+`B` | The same switch (the brainstorm in the center goes back to the terminal), and it also works while typing in the terminal or while `b` picks an answer |
| `Alt`+`C` | Next of Chat, Terminal, Brainstorm, Review (Chat for a Claude agent); while the agent asks its design questions it skips Brainstorm, which the rail's tab holds |
| `a` / `b` / `c` / `d` | While the builder check asks a question with answers to pick from: focus that answer; `Enter` sends it. Over a board open in its dialog they close the dialog first; they stand down while that board is being marked. In the design phase the center draws no answers, so they do nothing there: the Brainstorm tab's own keys pick (see the `i` row's Brainstorm tab) |
| `[` / `]`, `←` / `→` | Previous / next board, while a board is open in its dialog |
| `Enter` / `Shift`+`Enter` | In the answer box or an edit box: send / a new line |
| `Esc` | Back one level, as the pane's back control does: an open board's dialog closes; the design opened over Chat during the design questions closes (the chip reads "Close the design"; Chat or the terminal is back and the question is still in the Brainstorm tab); the builder check's review opened over its question goes back to it. A focused field keeps its own `Esc`, and on an open board with a drawn mark `Esc` stays the mark note's |
| `j` / `k` | In the builder check's review: next / previous decision (also under an open board, but not while it is being marked) |
| `Enter` | In the review: show or hide what the cursor decision was (a focused button keeps its own `Enter`) |
| `y` | In the review: keep the cursor decision's change; on a guess, confirm it |
| `u` | In the review: put mine back |
| `Mod`+`Shift`+`W` | Close the agent, from the pane as from the terminal (the chord is live anywhere on the Agent surface, with focus in the pane's answer box too; it asks first only for a working agent or one whose run still has open agents) |

### Jarvis

| Keys | Action |
|---|---|
| `r` | New run |
| `Shift`+`N` | New initiative |
| `i` | With a live run sheet open: focus its composer |
| `/` | Filter the Brief's rows (`Esc` clears) |
| `j` / `k` | Move the Brief's cursor: the Waiting strip's item, the initiative cards row by row, the initiatives list, Ideas and For later, then Activity, Since you looked and Shipped |
| `Enter` | Open the row under the cursor (an initiative opens in the sheet) |
| `w` | Work on the initiative under the cursor in a new agent, or go to the agent already open on it |
| `p` | Pin the initiative under the cursor to the cards, or unpin it (with an initiative open in the sheet: that one) |
| `v` | Review: walk the initiatives that changed since you last reviewed them, then the ones idle for two weeks. While a pass is on: `Enter` Mark reviewed and open the next, `j` / `k` (or `←` / `→`) move through the pass, `Esc` leaves it |
| `Alt`+`↑` / `Alt`+`↓` | Move the chunk under the cursor up / down within its stage |
| `e` | Expand / collapse the record band |
| `Shift`+`J` / `Shift`+`K` | Next / previous run in this channel |
| `j` / `k` | With a run sheet open: next / previous run in the list it counts (Activity's live then earlier runs, or Shipped for a finished run) |
| `1`…`9` | With a run sheet open: pick an option on the lead's question card |
| `Enter` | Submit the answer |
| `Esc` | Leave the composer (a second `Esc` closes the sheet) |
| `j` / `k` | With an initiative open in the sheet: move the chunk cursor down / up its plan (the first press lands on the chunk picked up next); in a chunk opened inside the sheet, the next / previous chunk |
| `Enter` | With an initiative open in the sheet: open the chunk under the cursor |
| `w` | With an initiative open in the sheet: Work on it in a new agent, or go to the agent already open on it |
| `Alt`+`↑` / `Alt`+`↓` | With an initiative open in the sheet: move the chunk under its cursor up / down within its stage |
| `s` | In a chunk opened inside the sheet: open its status menu |
| `1`…`6` | In a chunk opened inside the sheet: mark it pending, active, blocked, deferred, skipped or done (blocked asks for a one-line reason) |
| `Esc` | In a chunk opened inside the sheet: back to the initiative (a second `Esc` closes the sheet) |
| `j` / `k` | With To review's sheet open (the strip's **Review**): next / previous row; the sheet takes the Brief's cursor and the page's stays where it was |
| `t` | With To review's sheet open: tick the row under the cursor to do, or untick it |
| `l` | With To review's sheet open: Later, keep the row's chunk on its initiative |
| `Delete` | With To review's sheet open: Drop the row's chunk (skip it) |
| `Esc` | With To review's sheet open: close it; the ticks stay until **Clear** |
| `→` / `Enter` | While a Jarvis tour shows: next step |
| `←` | While a Jarvis tour shows: previous step |
| `Esc` | While a Jarvis tour shows: end the tour |

### Code

| Keys | Action |
|---|---|
| `Alt`+`Z` | Toggle word wrap for the open file, also while typing in it. Every file wraps by default |
| `Mod`+`\` | Open the file in a read-only side column (a `.tex` file on its PDF, a document on its preview), or close the side column. Dragging a file from the tree onto the right half of the editor does the same for that file |
| `d` | Cycle the diff: HEAD, branch base, off. Needs a git repository: in a plain folder the key does nothing |
| `b` | Toggle the blame column; a click on an entry opens the run that landed it, or copies the sha. From Preview or Diff it switches to Source first |
| `r` | Refresh the file index |
| `Alt`+`←` / `Alt`+`→` | Back / forward through opened files and jumps, also while typing in the editor on Windows (on a Mac, `Option`+`←`/`→` there moves the caret a word) |
| `Alt`+`M` | Comment on the selection, or the caret's line: `Enter` saves the note, `Esc` cancels. From Preview or Diff it switches to Source first; the editor's context menu has "Add review comment". Also while typing in the editor |
| `Alt`+`Shift`+`M` | Send the review: open the toolbar's Send review, to pick an agent or copy it. Does nothing while the project has no comments. Also while typing in the editor |
| `F12` | Go to the definition of the word at the caret: one match jumps there, several list in Search. Also while typing in the editor; the context menu has "Go to Definition in Project" |
| `Shift`+`F12` | Find references to the word at the caret, in Search. Also while typing in the editor |
| `Alt`+`O` | Go to a symbol in the open file: opens Search seeded with `@`, which lists the file's outline (an `@` typed into a plain `Ctrl`+`P` still searches paths). Also while typing in the editor (`Mod`+`Shift`+`O` stays Open a tool) |
| `Mod`+`S` | Save the open file |
| `Mod`+`Shift`+`F` | Search file contents, also while typing in the editor |
| `Alt`+`T` (or `Mod`+`Shift`+`E`, VS Code's Explorer key) | Focus the file tree, also from inside the editor |
| `Alt`+`E` | Focus the editor |
| `Delete` | In the file tree: delete the file or folder under the cursor (asks first) |
| `↑` / `↓` in the Changed list | Walk the rows; `Enter` opens the file |
| `Esc` | Close the open project picker or the unsaved-files list first; otherwise back, else to the Cockpit |

### Diff

| Keys | Action |
|---|---|
| `j` / `k` (or `↓` / `↑`) | Next / previous commit. On the Commit tab: next / previous file of its list, with its diff shown. In a file list, `↓` / `↑` open the next / previous file at once |
| `Space` | In the Commit tab's list: tick or untick the selected file |
| `Enter` | Open the file under the cursor |
| `n` / `p` | Next / previous file in the list, in the order it draws them. Opens it without marking it reviewed (`v` marks), and stops at either end |
| `/` | Filter history (`Esc` clears) |
| `Shift`+`G` | Toggle the history graph |
| `Mod`+`G` `g` | Top of history |
| `Shift`+`C` | Commit tab, with the message box focused |
| `Shift`+`H` | Log tab |
| `Shift`+`B` | Hide / show the left panel (it starts hidden in a narrow window; your choice is kept) |
| `Shift`+`N` / `Shift`+`P` | Next / previous change in the open diff |
| `Shift`+`D` | Split / unified. Does nothing while the pane is too narrow to draw split (hide the panel with `Shift`+`B`, or widen the window) |
| `Shift`+`W` | Ignore whitespace |
| `Alt`+`Z` | Toggle word wrap for the open file (shared with Code) |
| `v` | Mark the open file reviewed (or unmark it) and open the next unreviewed file |
| `m` | Comment on the selected lines of the open diff, or the cursor's line (also from the editor, where `m` is the editor's own action). See [the Diff comments](diff-tab.md) |
| `Ctrl`+`Enter` / `Esc` | In a diff comment's card: add / cancel the comment being written |
| `Shift`+`Enter` | Send the pending diff comments to the agent, from the File view's send bar. Passes through when there is nothing to send, no bar, or the agent is asking a question |
| `r` | Refresh changes, history and the source tree (in compare: the comparison, not history) |
| `c` | In the log: compare refs (the Log tab's Compare…). In compare: change the compared refs |
| `Shift`+`S` | Swap compare refs (in compare) |
| `Tab` | Switch compare side (in compare) |
| `Mod`+`Enter` | Send the line comments to the agent (outside a comment box; inside one it adds the comment, `Esc` cancels). In the Commit tab's message box: commit the ticked files |
| `Esc` | Clear filters, else leave compare, else back to the Cockpit |

### Usage

| Keys | Action |
|---|---|
| `←` / `→` | Previous / next provider tab (the busiest provider first, All last) |
| `j` / `k` and `↓` / `↑` | On the Claude tab, move through the By session rows |
| `Enter` | On the Claude tab, open the By session row under the cursor: its tab in Agent if it is still open, else its transcript |
| `a` | On the Claude tab, Analyze: have Claude read the per-tab numbers and say where the quota goes. Does nothing while an analysis runs, with no Claude tabs in the window, or while Claude's 5-hour or weekly window is at 95% or more |
| `j` / `k` and `↓` / `↑` | By work: next / previous scope card (All usage, the projects, the initiatives), then on into the rows the list shows. Moving onto a card selects it; moving onto a row only marks it. The arrows between provider tabs, `a` and the list keys of the By provider page stand down while By work or Workflow is up |
| `Enter` | By work: on a row, open it; on a card, move the cursor to its first row |
| `Esc` | By work: from an item, back to the scope it was opened from; from a project or initiative, to All usage. On All usage, or on By provider, back to the Cockpit |

### Study

The Overview (progress, the Monday recap), Words (the notebook and its review cards), Read (the day's slow read,
`study:read`), Tips (the study tips and your mistake table) and Test (the monthly level check, `study:test`) tabs are
buttons; `←` / `→` on the tab strip step between them (`Home` / `End` jump to the first and last). Tips and Test have no
keys of their own: a tip opened from elsewhere (a link in Chat or on the rail, or the address `study:tips#<tip>`)
scrolls into view and is ringed once. The keys of the next table are live on the Words tab only, and not while the
search box or any text field has the focus; the Read tab's keys follow it. A click on a Study tab leaves them live, as it
does the Read tab's keys: the focus stays on the tab, and the strip keeps only its own `←` `→` `Home` `End`. `Space` on
a focused Study tab never presses the tab, so a second `Space` does not turn the card face down again.

| Keys | Action |
|---|---|
| `Space` | Show the answer of the card on top. After a Good or an Easy, while the card's "Use it in a sentence" box shows, it skips the box and goes to the next card. With the answer already showing and no box it passes, so a focused button still gets its Space (on a focused Study tab it is held instead, so it does not press the tab) |
| `1` / `2` / `3` / `4` | Grade the card Again / Hard / Good / Easy once its answer shows; each button names when the word would come back. Before the answer shows, and while the sentence box shows, they pass |
| `W` | Put the cursor in the sentence box that follows a Good or an Easy (the box is not focused until you do, or click it). Passes when no box is open or it was already answered |
| `V` | Show the Vietnamese under the English meaning of the card on top. The answer keeps it back until you press it (or tap Show the Vietnamese), so you think in English first. Passes before the answer shows, once the Vietnamese is out, and for a word with no Vietnamese to show |
| `Enter` | In the sentence box: send the sentence to be checked (`Shift`+`Enter` is a new line). Once the correction shows, `Enter` or `Space` goes to the next card |
| `Esc` in the sentence box | Leave the box without sending, so `Space` skips again; a second `Esc` goes back as below |
| `Esc` | Back to the surface you jumped from, else the Cockpit |

The Read tab (the day's one long reply, shown one part at a time) has its own keys, live there only and not while the
summary box or any other text field has the focus:

| Keys | Action |
|---|---|
| `Enter` / `Space` / `J` | The next part. After the last part it opens the summary step. `Enter` and `Space` stand down while a button has the focus, which presses itself (a tab of the strip does not count), so a click on Read still leaves the keys free |
| `K` | The part before. Passes on the first part |
| `L` | Listen to the part on show, or stop it. Passes when this machine has no voice (the button is greyed with the reason). Next and Back stop it; leaving the tab does not |
| `W` | Add the word or short phrase you selected in the text to your words, with its sentence (tagged "you added"). Passes with nothing selected |
| `Ctrl`+`Enter` (`⌘`+`Enter` on a Mac) | In the summary box: check the summary (3 to 60 words). A plain `Enter` is a new line |
| `Esc` | Back to the surface you jumped from, else the Cockpit |

While the Study tour shows (the first time the Study surface opens, or Tips' **Take the tour again**), only its own keys
act; the Jarvis tour's keys and these never meet, since each is gated on its own tour.

| Keys | Action |
|---|---|
| `→` / `Enter` | While the Study tour shows: next step (the last step's button reads Done) |
| `←` | While the Study tour shows: previous step |
| `Esc` | While the Study tour shows: end the tour; it is not offered again on its own |

### Setup: Instructions tab

| Keys | Action |
|---|---|
| `Mod`+`S` | Save the shared doc to every harness, from the shared editor (a key handler of the editor, not a binding) |

### Setup: Memory tab

A project opens one memory at a time (the queue strip and one card); a shared-folder or split project opens in
the table. **All changes as a table** and **Review one at a time** switch between them. The keys follow the view
the project is in:

| Keys | Action |
|---|---|
| `j` / `k` (or `↓` / `↑`) | Next / previous card in the queue, or change in the table. The decided cards sit below the open ones |
| `a` | Still true on a Review card, Apply on any other (when its button is enabled), then move to the next card or change to review |
| `d` | Delete the memory (card view, on an open Review), then move to the next card. The queue keeps it as `Deleted · Undo` |
| `x` | Keep the card or change as is, then move to the next one to review. On an agent's proposal: Back to review, which shows the Review again |
| `u` | Undo an applied change (a Delete's Undo brings its Review back), or review a kept one again |

### Route DAG (the orchestrator run's graph)

| Keys | Action |
|---|---|
| `j` / `k` | Next / previous task, in plan order |
| `←` / `→` | Follow an edge to the nearest dependency / dependent |
| `↑` / `↓` | Previous / next task in the same column |
| `Enter` (or double-click a task) | Open the task's worker in the Agent surface, or its child run once the session is gone |
| `f` | Fit the whole graph |
| `+` / `-` | Zoom in / out |
| `Esc` | Clear the selection; with nothing selected, close the graph |

Clicking a task opens its peek beside it: the title, its worker session, route, review, model, tokens,
description, Verify output and the actions it needs; a second click, a background click or `Esc` closes it.
Hovering only highlights the task. Drag a task to move it (its place is
kept for that run until Reset layout); drag empty canvas to pan. A dashed band marks a lane: tasks that merge as one.

### Final check viewer (a run's Final check screenshots, opened from its run sheet)

| Keys | Action |
|---|---|
| `↑` / `↓` | Previous / next scenario |
| `←` / `→` | Previous / next screenshot of the scenario |
| `z` | Fit / actual size |
| `s` | Show or hide the steps |
| `Esc` | Close the viewer; the run sheet stays open |

While the viewer is open these are the only cockpit keys: the surface underneath does not move.

### Image zoom (a markdown Preview image on Code, opened by clicking it)

| Keys | Action |
|---|---|
| Wheel | Zoom in or out around the pointer |
| `+` / `-` | Zoom in / out around the centre |
| Drag | Pan the zoomed image |
| `0` | Fit the image to the view again |
| `Esc` | Close the zoom view; Code stays open and focus returns to the Preview |

These are the zoom view's own keys, not cockpit bindings, so the cheat sheet does not list them; the surface
underneath takes no keys while it is open.

## Help

| Keys | Action |
|---|---|
| `?` (`Shift`+`/`) | Open the shortcut cheat sheet (Navigate posture) |
| Search → Commands → "Keyboard shortcuts" | Open the cheat sheet with the mouse, or while typing; a wide window also has a `?` button in the footer |
| `Ctrl`+`Alt`+`R` | Report an arcterm bug: capture the window, then a box takes a line of text; works inside the terminal (`Ctrl`+`Enter` sends, `Esc` closes). The box sits above the footer's bug button, or under the app bar's right end in a window with no footer |
| Search → Commands → "Báo lỗi arcterm" | Open the same box with the mouse, or while typing; a wide window also has a bug button in the footer |
| Search → Commands → "About arcterm" | Open What's new; the row shows the installed version (`v<version>`), which a wide window also draws at the footer's right end |
| Search → Commands → "Servers" | Open the Servers popover (every process listening on this machine, grouped by repo); it hangs from the footer's Servers chip in a wide window, from the warning chip when that shows servers with no owner, else from the app bar's right end |

---

*Not yet configurable.* Bindings are fixed in v1. User-remappable shortcuts
(`keybindings.json`) are a deferred enhancement — see the design spec.
