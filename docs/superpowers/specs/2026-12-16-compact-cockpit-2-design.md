# A compact cockpit, second pass: the 5h quota stays, the footer and the search go

Date: 2026-12-16. Brainstorm: `.superpowers/brainstorm/compact-cockpit-2/brainstorm.json`.
Follows `2026-12-16-compact-cockpit-design.md` (shipped in 1.18.36), and replaces its width split.

## Amended 2026-12-16, after 1.19.0: a wide window keeps its status and its footer

Seen on a maximized window, one layout at every width left too much empty. The person's call: from 1536 CSS px the full
app bar status (Jobs chip, free RAM, every plan meter) and the footer are back; the search box stays gone at every width.
This replaces section 4 and, for a wide window, sections 1 to 3, 6, 7 and 8; below 1536px everything here stands. The
warning chip is the narrow window's only: a wide one draws each of those warnings on the bar or in the footer.
`frontend/app/cockpit/widewindow.ts` is the one breakpoint. The palette rows stay at every width.

## Intent

After 1.18.36 the cockpit is still not compact enough. The person wants the quota in sight more, and finds the hints
footer and the search button in the middle of the app bar redundant. One layout at every window width.

## Context: what is drawn today

- App bar (`frontend/app/cockpit/app-bar.tsx` `CockpitAppBar`): the mark, the project filter and list mode, Review; in
  the middle a button "Search, or type a goal…" with a Ctrl+P chip (up to 360px), which only opens the palette; on the
  right `VersionMismatchPill`, `JobQueueChip`, `HeaderUsage` (free RAM and CPU, then each provider's 5h and wk meters),
  `CompactAlertChip`, New, Sidecar, the Jarvis slot, the window controls. Below 1536px (`WIDE_ONLY` / `NARROW_ONLY`)
  the Jobs chip and `HeaderUsage` hide and `CompactAlertChip` stands in at the red level.
- Hints footer (`frontend/app/cockpit/hints-footer.tsx`, 28px, mounted in `cockpit-root.tsx:245`): on the left the
  surface's shortcut chips at rest, every live chord while Ctrl or Alt is held, the continuations after a leader
  (Ctrl+G); on the right `FooterStatus` (`footerstatus.tsx`): `RemoteReadout`, `MachineServersChip`, the bug-report
  button, the Keyboard shortcuts button, `VersionTag`. Sprout walks its top edge (`data-pet-ledge`).
- The Cockpit surface draws its own hints bar instead (`frontend/app/view/agents/cockpithelp.tsx` `HintsBar`): its
  triage keys, the same status, also a `data-pet-ledge`.
- Chat already warns near the weekly and 5-hour limits: the limit strip above the composer
  (`frontend/app/view/agents/chatlimitstripview.tsx`, rules in `chatlimitstrip.ts`).

## Design

### 1. Quota: the 5h meter always shows

Each provider's 5h usage is always on the app bar, at every width. *Agent's call:* compact, as `FloatUsage` draws it:
the provider's logo and "5h 42%", no bar and no countdown; the countdown and the wk figure go in the tooltip. It takes
the usage tone it has today (`usageLevel`: amber above 60%, red above 85%). A click opens the Consumers panel ranked by
tokens, as today.

### 2. wk is never on the app bar

The weekly meter is never drawn at rest. For Claude, the Chat limit strip above the composer already warns near the
weekly limit, with the account switch and snooze. A provider that strip does not read (`chatlimitstrip.ts` reads only
Claude accounts: Codex and any other) raises the warning chip when its weekly window is above 85% (`usageLevel` =
`hot`), e.g. "▲ Codex wk 92%"; a click opens the Consumers panel ranked by tokens (builder question 2, the person's
answer).

### 3. RAM, Jobs and Arc busy show only when they warn

Free RAM and CPU (`WorkerCapacityChip`) and the Jobs chip are not drawn at rest. *Agent's call:* the warning chip
(`CompactAlertChip`, `compactalert.ts`) shows at every width, and its triggers narrow to free RAM below 512 MB
(`lowRam`), the job queue warning, and Arc busy (`busycpu` / `busymem`). Plan usage triggers it only as section 2 says
(a non-Claude provider's weekly window above 85%): the 5h meter turns red on its own, and Claude's wk is Chat's. Its order, tooltip, click target and fold motion stay as the first spec set
them. The Usage & RAM and Jobs palette commands stay.

The chip also carries the warnings that only the removed chips showed (builder question 1, the person's answer):

- servers with no owner (`MachineServersChip`, "· N no owner", `machineserverschip.tsx:70`): a click opens the
  Servers popover;
- the job queue held or paused (`JobQueueChip`'s "held" and pause countdown, which `queueWarns` leaves out today): a
  click opens the Jobs popover;
- the remote down (`RemoteReadout`, "Remote down"): a click opens Settings > Remote.

*Agent's call:* the order, heaviest first, is low RAM, remote down, the job warning, a non-Claude weekly window above
85%, the queue held or paused, Arc busy, servers with no owner. The tooltip lists every warning that holds, one per line, as today.

### 4. One layout at every width

The `WIDE_ONLY` / `NARROW_ONLY` pair and the 1536px breakpoint for the status chips go: the bar is the same at every
width. The 1200px step that drops the words (Review, the list's mode) stays. The `app-bar.tsx` comments that describe
the two-step give-way are rewritten to match.

*Agent's call (builder question 3):* the shortcut chips inside the bar's buttons (`HINT_FIT`, the New button's Ctrl+N)
go at every width; each button's title still names its chord. This follows answer 6 (no key list) and one layout.

### 5. The search button goes

The palette button in the middle of the app bar is removed. Ctrl+P opens the palette as today. The middle of the bar
stays empty and is window-drag room (`data-tauri-drag-region`).

### 6. The footer goes, at every width and on every surface

`HintsFooter` is no longer mounted: no shortcut chips at rest, no list of chords while Ctrl or Alt is held, no
continuation list after a leader. Every key still works. The row numbers the rail and the Active list show while Ctrl
is held stay: they are on the rail, not in the footer. *Agent's call:* the Cockpit surface's own `HintsBar` goes too,
for the same reason.

### 7. What the footer carried moves to the palette

The servers chip, the bug-report button, the Keyboard shortcuts button and the version tag leave the screen. Each is
reachable from the palette: **Servers** (what `MachineServersChip` opens), **Report a bug** (`global:bug-report`,
whose shortcut keeps working), **Keyboard shortcuts** (exists), and the version under an **About arcterm** command.
*Agent's call (builder question 4):* About arcterm opens What's new, as `VersionTag` does today, and its palette row
shows the version number.
`RemoteReadout` is left to the builder (see below).

### 8. What hung from the footer

- Sprout walks the window's bottom edge: `petledge.ts` already falls back to it when no `[data-pet-ledge]` box shows.
- A panel opened from code (no opener) hangs from the app bar's right end (`data-app-bar-end`, `appBarOpener`) instead
  of the footer's corner (`panelPlacement`, `consumerspanel.tsx`, the Jobs popover).
- Float keeps its own ledge (`float-ledge.tsx`); this spec does not change Float.

## Left to the builder

- `RemoteReadout` at rest leaves the screen; its "Remote down" warning is the warning chip's (section 3). If it shows a
  rest state worth reaching, give it a palette command like the others.
- `HintsBar` on the Cockpit surface also draws `OfficeFooterLine` when Office is on: if Office is still live in the
  tree, keep that line somewhere on the Cockpit surface rather than drop it, and say where in the PR.
- Delete the code that only served the footer (`hints-footer.tsx`, `footerstatus.tsx`, `footer-visible.ts`,
  `footerhints.ts` and their tests, if nothing else imports them: grep every import first, `import type` included).
  Keep the keybinding `when` machinery that other code reads.
- Tests: `compactalert.test.ts` covers each trigger of section 3 and their order; a Claude weekly window above 85% and
  any 5h window give no usage warning, a Codex weekly window above 85% does; palette tests cover the new commands.
- CDP: update `app-bar-narrow` (no status chip and no search button at 1240px and 1600px at rest; the 5h meter present
  at both; the warning chip with a stubbed low-RAM reading), and every scenario that reads `[data-hints-footer]`,
  `[data-cockpit-hints]` or the footer's chips (`scripts/cdp/scenarios.mjs`: the leader check near line 397, brief-layout,
  the peek-chip step near 3512, the Sprout ledge steps near 9235 and 9749).
- `docs/keyboard-shortcuts.md` and `docs/guide/` pages that mention the footer.
- `CHANGELOG.md`, one `Changed` line, e.g. "The app bar always shows your 5-hour quota, and the footer and the search box
  are gone: Ctrl+P opens the palette, and servers, bug report and shortcuts are in it."

## Builder decisions

Made by the run's agent (autonomous run, 2026-12-16) for what the sections above leave open. Each task follows them.

1. **The warning chip's rules** (`compactalert.ts`). `AlertInput` gains `remote: RemoteStatusData | null` and
   `serversNoOwner: number` (0 while unread). `CompactAlert.kind` is `"ram" | "remote" | "jobs" | "usage" | "held" |
   "busy" | "servers"`, in that order, heaviest first (section 3). `AlertOpen` is `"jobs" | "servers" | "remote" |
   ConsumersSort`. Every kind is in the `warn` tone but `usage`, which keeps `hot`. What each shows:
   - `remote`: "Remote down" when `remoteChip(status)?.tone === "down"`; its line carries `remoteChip`'s title (the
     tunnel error); opens Settings > Remote. Heading "Remote: click for Settings".
   - `usage`: only a weekly window (`short === "wk"`) above 85% of a provider other than `claude` (the only provider
     the Chat limit strip reads); a 5h window never warns, since the meter on the bar turns red by itself. The chip
     keeps the provider's logo, the muted "wk" and the percent; opens Consumers ranked by tokens.
   - `held`: the queue held (`queueHeld`) or paused (`pauseLeft != null` with no Protect job), value "Jobs " +
     `chipText` (so "Jobs held · 2 queued", "Jobs paused 42m"); opens the Jobs popover. The long-wait and bypass
     warning keeps the kind `jobs`; `queueWarns` stays as it is (a held queue never also raises `jobs`).
   - `servers`: "N no owner" (`1 server no owner`, `2 servers no owner`) from the Servers reading's `noOwnerCount`;
     opens the Servers popover. Heading "Servers: click for the list".
   Why: one pure function keeps the order and the tooltip in one place, and the tests read it without a render.
2. **The 5h meter** (`usagemeters.tsx` `HeaderUsage`). One button as today (`data-app-usage`, with `HeaderUsage`'s border),
   holding for each provider whose 5-hour window has a reading its logo, a muted "5h" and the
   percent in its `usageLevel` tone: no bar, no pace tick, no countdown, no RAM. The tooltip is "Token use by agent",
   a blank line, then every window's line the meters list today (5h and wk), the 5h line with its countdown appended.
   Nothing draws while no provider has a 5h reading. Why: the spec's "as FloatUsage draws it", plus the window's name
   so 5h is never read as the weekly figure.
3. **The Servers popover hangs from its opener**, as Consumers and Jobs do: `machineserversstore.ts` gains
   `machineServersOpenerAtom`; a new `frontend/app/view/agents/machineserversopen.ts` holds `openMachineServers(opener)`
   and `toggleMachineServers(opener)` (each closes Consumers and Jobs the way their own openers close Servers today).
   They are not in `machineserversstore.ts` because `consumersstore.ts` and `jobqueuestore.ts` import it: closing those
   two from there would be an import cycle. `MachineServersPanel` places itself with `usePanelPlacement`. Why: its chip
   was the footer's, so its fixed bottom-right spot hangs from nothing now.
4. **A panel opened with no opener hangs from the app bar's right end**: `usePanelPlacement` reads
   `[data-app-bar-end]` when its opener is null; in Float (no app bar) that is null too, and `panelPlacement` keeps the
   bottom-right corner there, by Float's ledge.
5. **One hook reads the Servers view**: `useMachineServersView(model)` (new `frontend/app/view/agents/usemachineservers.ts`)
   returns what `buildMachineServers` makes of the reading. It is null exactly while `reading.servers == null` (no
   reading yet, or only a failed first one); after a failed poll it keeps building from the last rows, as the panel
   does today. The panel and the warning chip use it. Why: the chip and the panel each built the same view from the
   same six atoms.
6. **Remote at rest gets no palette command.** Settings > Remote already shows on, off and starting; the one state that
   needs the person, down, raises the warning chip. `RemoteStatusPoller` stays in `remotereadout.tsx`; `RemoteReadout`
   goes. Why: YAGNI, and the palette already reaches Settings.
7. **Report a bug is the existing palette row** of `global:bug-report`, whose label stays "Báo lỗi arcterm": the
   bug-report spec (2026-11-19) set that label and its tests and the bug agent's name check it. No second row.
8. **About arcterm** is a chordless extra (`cmd:about`, group Help) that runs `openWhatsNew`; its row's meta is
   `v<version>` (`CommandItem` gains an optional `meta`, passed through to the palette row), none while the version is
   unknown. **Servers** is a chordless extra (`cmd:servers`, group Global) that runs
   `openMachineServers(appBarOpener('[data-app-alert="servers"]'))`, so it hangs from the warning chip when that shows
   the servers, else from the bar's right end.
9. **What goes with the footer**: `hints-footer.tsx`, `footerstatus.tsx`, `footer-visible.ts`, `footerhints.ts` and
   their tests, `versiontag.tsx`, `machineserverschip.tsx`, `RemoteReadout`, and `whenstate.ts` with
   `whenstate.test.ts` and `store.test.ts`'s two PREDICATE_ATOMS checks: `whenstate.ts` exists only so the footer
   re-renders on state a `when()` reads outside its context (its own header says so), nothing else reads
   `whenVersionAtom`, and the dispatcher re-evaluates every predicate per keydown. Comments that cite these files are
   reworded. `ctrlheld.ts`, `digithints.ts` and `activeLeaderAtom` stay: the rail, the tree, Jarvis and the dispatcher
   read them.
10. **Office keeps its line** (`OfficeFooterLine`, Office is live until its removal on or after 2 January 2027): the
    Cockpit surface draws a bar under the Office view only (`data-office-bar`, keeping `data-pet-ledge` so Sprout does
    not cover "m menu"), with no hints and no status. In Cards the surface draws nothing at its bottom.
11. **The app bar**: the search button and its Ctrl+P chip go, and the middle is a bare `flex-1` drag region with no
    padding rule; `WIDE_ONLY`, `NARROW_ONLY`, `HINT_FIT` and the New button's chip go (its title keeps the chord); the
    Jobs chip leaves the bar (Float's ledge keeps its compact one, and `JobQueueChip` loses its `className` prop). The
    Christmas lights lose the search as a post and swag from the left group to the first box on the right.
12. **CDP**: `app-bar-narrow` keeps its name. Scenario steps whose subject left the screen (the footer's chips, the RAM
    chip in the app bar) are rewritten to reach the same thing another way (the palette, a chord, Float's ledge, the
    warning chip), or removed when nothing of it is left to check, saying so in the commit.
13. **The bug box hangs under the app bar's right end** (`bugreportbox.tsx`): it hung above the footer's bug button,
    which is gone, and the chord and the palette row open it from code, so it follows section 8's rule for such a
    panel. Its right edge lines up with `[data-app-bar-end]`'s right edge through the existing `anchorRight`, and its
    top sits just under the app bar (origin top right). With no app bar (Float) it keeps today's bottom-right spot
    (`FALLBACK_RIGHT`, `bottom-9`).
14. **The hologram keeps its 40px** (`HOLOGRAM_BOTTOM_PX`, `bottom-[40px]` in `hologramview.tsx` and `petview.tsx`):
    it is measured from the window's bottom edge, not from the footer, and the toast stack and the scroll room it
    reserves (`toastStackBottom`, `scrollRoomAboveHologram`) are computed from the same constant, so they stay right.
    Moving it is a look change with nothing asking for it.
