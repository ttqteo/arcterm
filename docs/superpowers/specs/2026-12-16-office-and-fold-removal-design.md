# Remove the Cockpit Office and the Sprout fold

**Status:** agreed, 2026-12-16. Nothing is removed yet.

## Why

- **Office** shows the same agents as Cards, as a pixel-art building. It is off by default (`DEFAULT_COCKPIT_VIEW` is
  `cards`). With its tests and CDP scenarios it is about 20,300 lines. Its last new feature was in November 2026.
- **The Sprout fold** ("float-mini": the window shrinks into Sprout) was for watching agents from another app. Sidecar
  does that now, and took the fold's app bar button on 2026-11-30 (`e469654f0`).

Usage of either was not measured. The case rests on overlap and upkeep cost, not on numbers.

## What stays

- **Cards**, which becomes the only Cockpit view.
- **Float** (`Shift+F`, one agent's terminal in a small window), with its pin, its tabs and its crossfade. Sidecar has no
  terminal, so nothing replaces it.
- **Sidecar**, unchanged.
- **Jarvis** in the main window: Sprout, Minion, Spider-Man and the hologram, with the peek, the bubble and Hide.
- **The Christmas theme**: lights, snow, hats, and the small static pine in the details rail.

## Order

| Phase | When                       | What                                            |
| ----- | -------------------------- | ----------------------------------------------- |
| 1     | Now                        | Minimize goes to the taskbar or Dock by default |
| 2     | On or after 2 January 2027 | Remove Office                                   |
| 3     | After phase 2 ships        | Remove the fold                                 |

Phase 2 waits because the Christmas tree stands in the Office hall. `pkg/xmastree` runs the season to 31 December, shows
the New Year state on 1 January, and turns off on 2 January.

Phases 2 and 3 are separate plans and separate merges. Each one must leave the app working by itself.

**Archive first.** Before each removal, tag the last commit that still has the feature: `archive/cockpit-office` (the
tree game included) before phase 2, and `archive/sprout-fold` before phase 3. The tag is the archive: no copy of the code
stays in `main`, and no branch is kept up to date.

## Phase 1: minimize goes to the taskbar

- The default of `window:minimize` becomes `dock`: in `pkg/wconfig/defaultconfig/settings.json`, in `minimizeChoice`
  (`windowsize.ts`, where an unset value means Sprout today), and in the comment in `settingsconfig.go`.
- Someone who set `sprout` by hand keeps it until phase 3.
- `window:autosprout` is already off by default, so it does not change.
- The Folding settings say that folding will be removed, and name Sidecar as the replacement.
- The Office setting card and the Cards | Office switch say the same about Office.

## Phase 2: remove Office

### Delete

- `frontend/app/view/office/` (the whole folder).
- `frontend/app/view/agents/`: `cockpitoffice.tsx`, `cockpitofficedevhooks.ts`, every `office*` file, and
  `officegba.worklet.js`.
- `public/office-music.mp3`.
- `scripts/cdp/cockpitofficescenarios.mjs`, `scripts/cdp/surfaces-spring/office.mjs`, and the Office fixtures in
  `scripts/cockpit-fixtures/scenarios.mjs`.
- The `--color-office-*` tokens in `frontend/tailwindsetup.css`. Then run `scripts/sync-remote-web.mjs`, which writes
  their copies in `pkg/remotemode/web/static/tokens.css`.

### Untangle

| File                                                                  | What goes                                                                                    |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `cockpitsurface.tsx`                                                  | The Cards / Office switch, every `view === "office"` branch, and the dialog and board wiring |
| `cockpitsurfacemodel.ts`                                              | The `CockpitView` type and the Office branch                                                 |
| `usecockpitkeyboard.ts`, `bindings.ts`, `cockpithelp.tsx`             | The `cockpit:office*` keys, the Office key layer and the Office menu                         |
| `consumerspanel.tsx`                                                  | The Office row                                                                               |
| `settingsmodel.ts`, `settingssurface.tsx`, `settingspages/jarvis.tsx` | The Office card: hours, animation, sound                                                     |
| `petview.tsx`, `petstore.ts`, `petsprite.ts`                          | The `petOffice*` atoms and the boss poses                                                    |
| `onscreen.test.ts`                                                    | Its import of the Office frame time                                                          |

The Idle section, the Needs you strip and the Background section show again without a condition.

### The Christmas tree game goes too

The tree lives in the Office hall, so it has no place to stand after this. Decided 2026-12-16: it is removed with Office.
Moving it to another surface was turned down.

- Frontend: every `xmastree*` file, and the `XmasTreeNotifier` mount in `cockpit-root.tsx`.
- Backend: `pkg/xmastree`, its RPC command (`wshrpctypes_xmastree.go`, `wshserver_xmastree.go`), its event in
  `pkg/wps/wpstypes.go`, the call in `pkg/orchestrate/engine.go`, and the startup call in `main-server.go`. Then run
  `task generate`.
- Database: a new migration drops the table that `000026_xmastask` made. Never edit or delete `000026` itself.
- Scenarios: `scripts/cdp/xmastreescenarios.mjs`.
- **Keep:** the season files in the vault (`xmastree/<season>/`), since they are the person's data, and every
  `christmas*` file, since they are the theme. `giftCount` and `GIFT_MAX` in `christmas.ts` go if only Office used them.

### Not Office, despite the name

A text search for "office" also finds these. They stay:

- the `office` deck in Study (`pkg/study/decks.go`) and its words;
- "office hours" in the Telegram schedule (`telegram:schedule`).

### Saved state

- `cockpit.view` and `cockpit.office.*` in localStorage have no reader after this. Remove them once at startup.
- A person whose saved view is `office` lands on Cards.

## Phase 3: remove the fold

### Delete

- `frontend/app/cockpit/sprout-mini.tsx`
- `miniclickthrough.ts` and `petmini.ts`, with their tests.

### Split

`floatstore.ts` holds both Float and the fold, so this is the risky part. Take the fold out and leave Float's behavior
as it is.

- **Goes:** `foldToSprout`, `restoreFromSprout`, `resizeMini`, `setSproutCorner`, `floatMiniAtom`, `foldOriginAtom`,
  `miniSidesAtom`, `miniResizingAtom`, `sproutSpotAtom`, the auto fold, and the fold's storage keys.
- **Stays:** `enterFloat`, `exitFloat`, `toggleFloat`, `setFloatPinned`, the crossfade, and `cloak_window`, which the
  Full and Float switch uses on Windows.
- **`windowsize.ts`** keeps two sizes, Full and Float. `floatwindow.ts` loses its Sprout geometry.
- **`minimizeRequested`** becomes a plain minimize. `Mod+M` keeps working and does that.

### Untangle

| File                                                                                                            | What changes                                                                                             |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `foldpause.ts`                                                                                                  | `pethide.ts` uses its time helpers for "Hide Jarvis". Move those to a neutral file, then delete the rest |
| `float-bar.tsx`, `app-bar.tsx`                                                                                  | The fold button, its menu and its tooltip                                                                |
| `traybridge.tsx`, `openref.ts`                                                                                  | The restore-from-fold step                                                                               |
| `cockpit-root.tsx`, `dispatcher.ts`, `petview.tsx`, `petsources.tsx`, `notifysync.tsx`, `christmassnowview.tsx` | Their `floatMiniAtom` checks                                                                             |
| Jarvis views                                                                                                    | The `data-mini-hit` attributes                                                                           |
| `macwindow.ts`, `macwindow.rs`                                                                                  | Sending the yellow button and `Cmd+M` to Sprout                                                          |
| `foreground.rs`                                                                                                 | `app_foreground`, `raise_topmost` and `watch_taskbar`, where nothing but the fold uses them              |
| `teleportstore.ts`, `petteleport*.ts`                                                                           | Office and the fold both use these. Delete what has no importer left                                     |

### Settings

Remove `window:minimize`, `window:autosprout` and `window:autosproutpauseuntil` from `settingsconfig.go` and the default
settings, then run `task generate`. An old `settings.json` that still has these keys must load with no error. Test that.

## Docs

- `docs/guide/` (`cockpit.md`, `settings.md`, `jarvis.md`, `features.md`, `diff.md`), `docs/keyboard-shortcuts.md` and
  `docs/reference/architecture.md` drop Office in phase 2 and the fold in phase 3.
- Open lines in `docs/hand-checks*.md` about a removed feature are deleted.
- `docs/open-issues.md`: close the Office and fold entries, the Office music row in "RAM watch" included.
- `docs/deferred.md` has an entry declined as "superseded by the Office". Its reason is no longer true, so look at it
  again.
- The old Office and fold specs stay, with a "Removed" status line that links here.
- `CHANGELOG.md` gets a `Changed` line in each phase. It names what to use instead.

## Release

`CHANGELOG.md` says a removed feature is a major bump, passed by hand. `BUMP=auto` never makes one. So the person picks
the version for the builds that carry phases 2 and 3.

## Checks

Each phase:

- `task check:ts`, `npm test`, and the Go tests of the packages it touched. Phase 3 adds the Rust tests.
- Before deleting a file, search for every import of it, `import type` and re-exports included.
- After deleting, a search for the removed names finds nothing outside old specs and the changelog.

In the running app:

| Phase | What to see                                                                                                           |
| ----- | --------------------------------------------------------------------------------------------------------------------- |
| 1     | With no setting, minimize goes to the taskbar. With `sprout` set, it still folds                                      |
| 2     | Cockpit opens on Cards when the saved view was `office`. Idle, Needs you and Background show. Jarvis is in its corner |
| 3     | Full to Float and back, from a normal and a maximized window. Pin, tabs, `Mod+M`, the tray and a toast click all work |

The macOS parts of phase 3 (the yellow button, `Cmd+M`, a Dock click) need a Mac. If none is at hand, add them to
`docs/hand-checks.md`.

## Risks

- **Float breaks while the fold is taken out.** They share window code with platform fixes in it. So phase 3 is alone in
  its merge and changes nothing about Float.
- **Someone used the fold to watch agents.** Phase 1 gives time to notice before phase 3.
- **Other branches touch `cockpitsurface.tsx`.** It changes often, so do phase 2 in one short worktree.
