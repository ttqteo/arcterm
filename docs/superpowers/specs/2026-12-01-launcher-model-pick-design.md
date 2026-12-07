# New agent: pick the Claude model per launch

> **Update 2026-12-07:** the menu is now the chat footer's (`launchermodelpicker.tsx`, lists from
> `chatfootermodel.ts`): Default, the four current models by full id (1–4 while open, Alt+M cycles them), and Effort
> and More models as submenus. A pick adds `--model <id>` and `--effort <level>`; a held command's `--model <alias>`
> reads back as that family's current model. The panels are portaled out of the dialog, which clipped them.

## Intent

The New agent dialog gets a model picker. The model picked there applies to the agent being launched only. It never
changes the default model in `~/.claude/settings.json`, and the next launch starts from the default again.

## Today

- The launcher does not pass `--model` to `claude`, so Claude Code picks the model itself (its own default, or the
  `model` key of `~/.claude/settings.json`).
- The account picker in the title row (`AccountPicker`-style menu, `launchermodal.tsx:273`) is the precedent: one
  launch only, a click away from a menu of the others.
- `buildLaunchMeta` (`frontend/app/view/agents/launch.ts:199-222`) keeps every token of `startupCommand` after the
  command name as `agent:baseargs`, and a reopen runs `claude --resume <id> <baseargs>`. `extraArgs` are not kept in
  `baseargs`.

## Design

### Placement and how the model is passed

- A model menu sits beside the account menu ("Claude: …") in the dialog's title row, shown only when the picked agent
  is Claude Code. It shows even when there is only one account (the account menu hides then; the model menu does not).
- Its first entry is **Default**: no flag is added, Claude Code decides.
- Any other pick adds `--model <alias>` to the launch's startup command, before the task, so it lands in
  `agent:baseargs` and a reopened agent (`--resume`) keeps the same model.
- If the user already typed a `--model` (or `--model=`) in the Command field, their flag wins and the picker adds
  nothing. Agent's call.
- A resume (Alt+R / Resume…, `resumeLaunchSpec` in `launcherresume.ts:79-90`) applies the pick too:
  `claude --resume <id> --model <alias>`, so a past session continues on the picked model and the flag lands in that
  block's `agent:baseargs`. The menu and `Alt+M` work the same in the resume step. If the session's
  `resumecommand` already carries a `--model`, the pick replaces it (Default leaves it as it is).
- A held launch (machine busy, `holdAgentRow`, `launchermodal.tsx:984-1031`) carries the pick: `--model <alias>` is
  written into the held `command`, so the agent starts later on the picked model. "Edit in New" then shows the flag in
  the Command field, where it counts as typed. Agent's call.

### Models

Default, Opus, Sonnet, Haiku, Fable, passed as the aliases `opus`, `sonnet`, `haiku`, `fable`. No full model IDs, no
free-text field.

### Remembering

None. Each opening of the dialog starts on Default; the pick is for that launch only, like the account pick.

### Keyboard

`Alt+M` in the dialog cycles the model: Default → Opus → Sonnet → Haiku → Fable → Default. It does nothing when the
picked agent is not Claude Code. Handled in the dialog's own keydown beside `altR` (`launchermodal.tsx:1266`); `Alt+M`
is free there (`code:comment` binds it only on the Code surface). The menu's button shows the chord like the footer's
`Alt+R`.

## Left to the builder

- The model list and the cycle function live in a pure `.ts` file with a `.test.ts` beside it (frontend convention);
  `launchermodal.tsx` stays a thin consumer. Tests cover: cycling wraps, Default adds no flag, a pick adds
  `--model <alias>` into the startup tokens (so into `agent:baseargs`), a user-typed `--model`/`--model=` is kept and
  not doubled.
- Picking a non-Claude agent hides the menu; switching back keeps the dialog's current pick until it closes.
- `CHANGELOG.md`: one `Added` line in the top section, written for the user.
- `docs/keyboard-shortcuts.md`: add `Alt+M` under the New agent dialog.
- UI check over CDP: extend the launcher scenario in `scripts/cdp/scenarios.mjs` so it shows the model menu, an
  `Alt+M` cycle, and the launched block's `agent:baseargs` holding `--model opus`.
- `task check:ts` and `npx vitest run` on the new test file.
