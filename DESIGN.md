---
version: alpha
name: arcterm Cockpit
description: Design system of the Tauri agent-cockpit frontend. Tokens mirror frontend/tailwindsetup.css @theme values (Claude default); prose explains how they are applied. The code is authoritative when this file disagrees.
colors:
  # core surfaces
  background: "#1f1e1d"
  surface: "#262624"
  surface-raised: "#30302e"
  surface-hover: "#363532"
  surface-code: "#141413"
  surface-selected: "#3d3c38"
  panel: "rgba(48, 48, 46, 0.6)"
  lane: "#141414"
  modalbg: "#30302e"
  # text (ink ramp)
  foreground: "#ece9e0"
  white: "#ece9e0"
  primary: "#ece9e0"
  secondary: "#c2c0b6"
  muted-foreground: "#c9c9c9"
  ink-hi: "#e3e3e3"
  ink-mid: "#a2a2a2"
  muted: "#a3a198"
  ink-faint: "#7b7972"
  # borders (edge ramp)
  border: "#2e2d2b"
  edge-mid: "#383734"
  edge-strong: "#4a4945"
  edge-faint: "#282725"
  # accent (Claude's clay, with its derived ramp)
  accent: "#d97757"
  accent-50: "#f7e4dd"
  accent-100: "#efc6b8"
  accent-200: "#e4a089"
  accent-300: "#de8a6f"
  accent-400: "#d97757"
  accent-500: "#b26247"
  accent-600: "#8f4f39"
  accent-700: "#713e2d"
  accent-800: "#522d21"
  accent-900: "#3d2118"
  accenthover: "#de8a6f"
  accent-soft: "#e4a089"
  accentbg: "rgba(217, 119, 87, 0.12)"
  # status
  error: "#ff6b80"
  error-soft: "#f0a9a4"
  warning: "#ffc107"
  asking: "#ffc107"
  warning-soft: "#f0d79f"
  success: "#4eba65"
  working: "#4eba65"
  success-soft: "#95d6a3"
  on-warning: "#1a1301"
  askingbg: "rgba(255, 193, 7, 0.12)"
  errorbg: "rgba(255, 107, 128, 0.14)"
  pill: "rgba(255, 255, 255, 0.05)"
  # identity (theme-agnostic by design)
  skill: "#c58cff"
  peer: "#5cc8d8"
  conn-1: "#53b4ea"
  conn-2: "#aa67ff"
  conn-3: "#fda7fd"
  conn-4: "#ef476f"
  conn-5: "#497bf8"
  conn-6: "#ffa24e"
  conn-7: "#dbde52"
  conn-8: "#58c142"
  graphlane-1: "#7c95ff"
  graphlane-2: "#54c79a"
  graphlane-3: "#e6b450"
  graphlane-4: "#c9a4ff"
  graphlane-5: "#e0726c"
  graphlane-6: "#5cc8d8"
  graphlane-fold: "#6b7178"
  rt-claude: "#ece9e0"
  rt-codex: "#ececec"
  rt-opencode: "#a78bfa"
  rt-pi: "#ececec"
  rt-terminal: "#9aa3ad"
  # neutral overlays (kept raw across themes)
  hover: "rgba(255, 255, 255, 0.1)"
  hoverbg: "rgba(255, 255, 255, 0.2)"
  highlightbg: "rgba(255, 255, 255, 0.2)"
  # syntax highlight for transcript code blocks
  syntax-keyword: "#aebfff"
  syntax-string: "#7fd6ab"
  syntax-number: "#e6b450"
  syntax-comment: "#6b7178"
  syntax-punct: "#8b939d"
  syntax-ident: "#cdd3da"
  code-inline: "#b1b9f9"
  # a file a council message cites
  link: "#1d9bd1"
  # git diff added/removed lines and +N/-N counts
  diff-added: "#3fb950"
  diff-removed: "#f85149"
  # the light matte under a note's image in the Doc review view
  imagematte: "#e9ecef"
typography:
  font-sans:
    fontFamily: "Google Sans Flex, system-ui, sans-serif"
  font-mono:
    fontFamily: "JetBrains Mono, monospace"
  text-xxs:
    fontSize: 10px
  text-xxxs:
    fontSize: 8.5px
  text-default:
    fontSize: 14px
  text-title:
    fontSize: 18px
  markdown-text:
    fontSize: 14px
  markdown-mono:
    fontSize: 12px
spacing:
  base: 4px
  appbar: 38px
  rail-wide: 78px
  rail-narrow: 56px
  stage-min: 640px
  container-w600: 600px
  container-w450: 450px
  container-w350: 350px
  container-xs: 300px
  container-xxs: 200px
  container-tiny: 120px
  # shadow scale (recipes tokenized from former hand-rolled classes; see Elevation & Depth)
  shadow-popover: "0 20px 56px rgba(0, 0, 0, 0.55)"
  shadow-popover-sm: "0 10px 28px rgba(0, 0, 0, 0.5)"
  shadow-popover-md: "0 12px 34px rgba(0, 0, 0, 0.5)"
  shadow-popover-lg: "0 14px 36px rgba(0, 0, 0, 0.5)"
  shadow-popover-xl: "0 18px 44px rgba(0, 0, 0, 0.55)"
  shadow-popover-2xl: "0 24px 56px rgba(0, 0, 0, 0.55)"
  shadow-popover-soft: "0 20px 50px rgba(0, 0, 0, 0.35)"
  shadow-popover-line: "0 1px 3px rgba(0, 0, 0, 0.4)"
  shadow-inset-highlight: "inset 0 1px 0 rgba(255, 255, 255, 0.28)"
  shadow-cta: "0 14px 34px color-mix(in srgb, accent 34%, transparent), shadow-inset-highlight"
rounded:
  sm: 6px
  md: 8px
  lg: 12px
  full: 9999px
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.background}"
    rounded: "{rounded.md}"
  button-primary-hover:
    backgroundColor: "{colors.accenthover}"
  panel:
    backgroundColor: "{colors.surface-raised}"
    borderColor: "{colors.edge-mid}"
    rounded: "{rounded.md}"
  status-working:
    color: "{colors.working}"
  status-asking:
    color: "{colors.asking}"
  status-error:
    color: "{colors.error}"
---

# Wave Terminal (arcterm fork) — Design System

## Overview

Wave Terminal's cockpit is a dark, dense, keyboard-first AI-agent workspace. It
is terminal-native: information density is high, chrome is thin, and every
interactive element answers to the keyboard before the mouse (the app is
designed to be operated entirely from the keyboard; the mouse is a fallback).

The visual identity is **Claude's palette**: claude.ai's warm greys, layered in a
tonal surface ramp so regions are separated by tone rather than by lines. Text
rides an ink ramp that steps from `ink-faint` through `muted` to a warm ivory.
The clay accent (`#d97757`) is used sparingly (the primary CTA, focus and
links) so it still reads as a signal, and never for status. Status is semantic and
never color-alone: amber = asking, green = working, red = error.

Typography is **Google Sans Flex** (the default sans; Inter is a choice) throughout the UI, with **JetBrains Mono** reserved for
the terminal, code and diff bodies, keycaps, and verbatim machine tokens (SHAs,
ids, config keys) — never for file paths, names or labels. Motion is functional-first: it exists only
to make state changes more legible, honors `prefers-reduced-motion`, and draws
exclusively from shared motion tokens.

The whole cockpit re-skins at runtime by overriding `--color-*` custom
properties on `<html>` — no component edits, no `.dark` class, no
ThemeProvider. `claude` is the default palette and is guaranteed to equal
the `@theme` literals in `frontend/tailwindsetup.css` (guarded by
`themes.test.ts`).

## Colors

All colors come from `@theme` tokens in `frontend/tailwindsetup.css`; **raw
hex/rgba never appears in component `className` or `style`**. Values below are
the Claude defaults, verbatim from that file.

### Surface ramp (layering, not shadows)

Backgrounds step from the app backdrop up to hovered/selected rows:

- **`background` `#1f1e1d`** — app canvas.
- **`surface` `#262624`** — base containers.
- **`surface-raised` `#30302e`** — cards, panels, modals, app-bar buttons.
- **`surface-hover` `#363532`** — hover state for raised elements.
- **`surface-code` `#141413`** — diff/terminal body, one step *below* surface.
- **`surface-selected` `#3d3c38`** — persistent selected row; a grey fill, not
  an accent tint.
- **`panel` `rgba(48,48,46,0.6)`** — translucent overlay panels.
- **`lane` `#141414`** — agent-card lane fill.

### Ink ramp (text)

Stepped for readability, with a documented contrast floor (see Do's and
Don'ts): `ink-faint 3.82:1 < muted 6.43:1 < secondary 9.12:1 < text 13.71:1`
against `background`; `muted` on a hovered row (`surface-hover`) is 4.74:1.

- **`foreground` / `primary` / `white` `#ece9e0`** — primary text.
- **`secondary` `#c2c0b6`** — secondary text; **`muted-foreground`
  `#c9c9c9`** is one of the untinted greys every theme shares.
- **`ink-hi` `#e3e3e3`** — high-emphasis body text.
- **`ink-mid` `#a2a2a2`** — tool badges, secondary button text.
- **`muted` `#a3a198`** — captions/meta; clears WCAG AA (4.5:1) on background
  and on a hovered row.
- **`ink-faint` `#7b7972`** — gutters/separators; clears the 3:1 non-text
  minimum but is not for body text.

### Edge ramp (borders)

- **`border` `#2e2d2b`**, **`edge-faint` `#282725`**, **`edge-mid` `#383734`**,
  **`edge-strong` `#4a4945`** — faint for dividers, strong for hover/focus
  outlines. Prefer a tone step over a border where the surface ramp already
  separates two regions.

### Accent ramp (clay, used sparingly)

- **`accent` `#d97757`** — the main accent: the primary CTA, focus rings,
  links. Selection and hover are grey, not accent, and so is no status: a
  working dot, bar or glyph is `working` green.
- **`accent-50…900`** — full ramp (`#f7e4dd` → `#3d2118`) for gradients and
  emphasis tiers.
- **`accenthover` `#de8a6f`**, **`accent-soft` `#e4a089`**, **`accentbg`
  `rgba(217,119,87,0.12)`** — hover, soft text on tinted backgrounds, and
  tinted fills.

### Status (semantic, never color alone)

- **`working` / `success` `#4eba65`** (green), **`asking` / `warning`
  `#ffc107`** (amber), **`error` `#ff6b80`** (red), each with a `-soft`
  variant for tinted fills; **`on-warning` `#1a1301`** for text on filled
  amber badges, **`askingbg` `rgba(255,193,7,0.12)`** for asking-tint fills
  (theme-derived like `accentbg`), **`errorbg` `rgba(255,107,128,0.14)`** for a
  failed row's tint (Sidecar's Needs you; theme-derived like `askingbg`), and
  **`pill` `rgba(255,255,255,0.05)`**
  for faint pill/chip overlays (preserved across themes with the neutral
  overlays). Status is always paired with an icon, label, or dot — color
  alone never carries meaning. `working` and `success` are one green, so what
  is at work pulses, and in a segment bar (a run's strip, an effort's bar) a
  done segment is the green dimmed (`bg-success/45`) beside the full green of
  the one at work.

### Identity palettes (theme-agnostic by design)

These stay at `@theme` defaults across all runtime themes so identity stays
recognizable: **commit graph lanes** `graphlane-1..6` + `graphlane-fold` (positional, never
identity), **a message between two agents** `peer` `#5cc8d8` (with `peer-soft`: the label, rail and tint of
its card, whichever tool carried it; `skill` purple is a skill's alone), **runtime accents** `rt-claude` `#d97757` (the one a theme may tint: the
Claude theme draws it in its ivory text, like the Codex and Pi marks, because its accent is that
clay; `CLAUDE_BRAND` in `themes.ts` holds the clay) / `rt-codex` `#ececec` /
`rt-opencode` `#a78bfa` / `rt-pi` `#ececec` / `rt-terminal` (with `-soft` and
`-line` variants), **memory note types** (`mem-project` blue, `mem-reference`
green, `mem-feedback` amber, `mem-user` purple), **jarvis graph node kinds**
(`graph-task/decision/memory/run/semantic`), **connection status icons**
(`conn-1..8`), **the council benchmark's variants** (`chart-1..4`: solo, council,
team, brainstorm; `docs/agents/council-chart-palette.md`), **the parts of one whole in a council report's Figures**
(`figure-1..6`, in fixed order, with `figure-ink` for a label inside a part; the same file), and **provider brand dots**
(`provider-*`). Neutral white overlays (`hover`, `hoverbg`, `highlightbg`,
`pill`) are also preserved across themes.

### Syntax + ANSI

- **Syntax tokens** (`syntax-keyword` `#aebfff`, `syntax-string` `#7fd6ab`,
  `syntax-number` `#e6b450`, `syntax-comment` `#6b7178`, `syntax-punct`,
  `syntax-ident`) color transcript code blocks. **`code-inline` `#b1b9f9`**
  (Claude Code's own inline-code lavender, so Chat reads as the terminal does and code stands apart from a skim
  highlight's warm ground) colors inline code in markdown and transcript narration. **`link` `#1d9bd1`**, a
  Slack-like blue, colors the files a council message cites (a small chip per file, its lines after it in
  `muted`, two at most and the rest folded into `+N files`), so a source reads apart from the clay a thread's reply
  link and the CTAs take; other links stay
  `accent`. Theme-agnostic like syntax.
- **Diff tokens** (`diff-added` `#3fb950`, `diff-removed` `#f85149`) color
  git diff bands, inline diff lines, and every `+N` / `−N` count. They are
  not `success` / `error`: a removed line is not a failure. Theme-agnostic
  like the syntax tokens.
- **`imagematte` `#e9ecef`** is the light matte a markdown note's image sits on
  in the Doc review view: a diagram exported with a transparent background and
  dark ink (Mermaid's default) is unreadable on the dark ground. Theme-agnostic,
  like the image it frames; not in `themes.ts`.
- **`--ansi-*`** literals are fallbacks only: `buildThemeVars` in
  `frontend/app/view/agents/themes.ts` derives ANSI + terminal palettes from
  the active theme at runtime so CSS and the live terminal cannot drift. ANSI
  blue is the accent unless the theme sets `ansiBlue` (the Claude theme's
  `#6a9bcc`, Anthropic's blue), so a clay accent does not turn `ls`'s folders
  orange. Do not edit the literals to change terminal colors.

### Runtime theming

`themes.ts` (`THEMES`: graphite (default), claude, midnight, slate, carbon, nocturne,
onedark, monokai) maps each base palette to the full `--color-*` override set and writes
them as inline styles on `document.documentElement` — highest specificity,
beats `:root`, re-skins everything with zero component edits. Subtle greys
(`muted-foreground`, `ink-mid`, `lane`, `feed-*`) and the identity palettes
stay at defaults, safe across all dark themes; the Claude mark is the one
exception (`claudeMark`, above). `DEFAULT_THEME_PRESET` in
`themes.ts` must equal the `@theme` literals for the surface, ink, edge and
status tokens and the Claude mark (guarded by `themes.test.ts`). All dark only — light mode
(Paper) was declined 2026-08-24 (see `docs/deferred.md`); an unknown preset
id falls back to the default. Someone who already picked a preset keeps it
(it is stored in localStorage), so a user who once reverted to an old
default stays on it (Midnight, Graphite before Claude took over, or Claude before Graphite came back as the
default in 1.1.2).

## Typography

- **`font-sans` — Google Sans Flex** (bundled; Inter, Hanken Grotesk and System UI are choices) for all UI: labels, headings, badges,
  buttons, names, and every number, count, cost, duration and timestamp. It is
  the body default, so most elements carry no font class at all. Falls back to
  `system-ui, sans-serif`. Rendered markdown uses it too.
- **`font-mono` — JetBrains Mono** (the variable full-charset file
  `public/fonts/jetbrains-mono-variable.woff2`) stays ONLY for:
  1. code and diff BODIES (code blocks, diff/patch lines, file-content snippets,
     grep match lines, shell command lines and their output, tool-detail bodies),
     the terminal, the code editor, and inline `code` inside rendered markdown;
  2. keycaps, `<kbd>` and shortcut hints;
  3. raw machine tokens meant to be copied verbatim and read character by
     character: git commit SHAs, UUID / run-id / session-id fragments, hashes,
     env var names and config keys shown as such, JSON / TOML / YAML snippets.

  Everything else is the sans face — simply carry no `font-mono`: file names and file
  PATHS in lists, rows, headers, breadcrumbs and chips, branch names, worktree
  names, model names, project names, runtime names, labels, counts, durations,
  timestamps, tab titles, verbs, badges and placeholders. A file path is mono only
  when it is part of a code line (a diff, grep or read body row); as a row title,
  header, chip or list item it is sans. A shell command (the `$ cmd` line, a bash
  tool's target) is mono; a non-shell tool's target (a file path, a pattern label)
  is sans. It is also the terminal default.
- **Numbers** in the sans face get `tabular-nums` wherever they align or update (usage
  meters, token and cost tables, durations, timestamps, diff stats) so columns do
  not jitter.

Fonts are registered via `FontFace` in `frontend/util/fontutil.ts`
(`loadFonts()` at boot). The settings font picker offers Google Sans Flex / Inter / Hanken
Grotesk / System UI (sans) and JetBrains Mono / Hack / Fira Code (mono);
`applyFontVars` re-fonts the whole app by overriding `--font-sans` /
`--font-mono` on the root. A bundled face must cover Vietnamese: the bundled
Hanken Grotesk, Hack and Fira Code do not.

Size tokens are sparse on purpose — most sizes are arbitrary values in
components: `text-xxxs` 8.5px (micro badges/eyebrows — the former
`text-[8px]`/`text-[8.5px]` tiers unified), `text-xxs` 10px, `text-default`
14px (the body size), `text-title` 18px; markdown text 14px with 12px mono.
Weights come from Tailwind defaults
(`font-medium/semibold/bold`); no weight or leading tokens exist — do not
invent them.

## Layout

Flexbox everywhere; grid only for card grids. The recurring chrome combo is
`flex flex-col min-h-0 flex-1 overflow-hidden`; content regions always carry
`min-w-0` so they can shrink. Fixed widths belong to rails and sidebars only;
content is always fluid.

**Compact by default.** A view opens with one pane in focus and its extras
folded (a strip, a switch in a header that already exists); a split, a second
pane or an open bottom panel is on demand, never the default. In a mockup or
spec, draw the compact default first and label the dense layout as the
on-demand case, and reuse an existing header control before adding a region.
(2026-10-13: an agent + lazygit split + open panel default was turned down as
"chiếm nhiều thứ quá"; the compact one was taken.)

- **App bar** — fixed 38px row, `data-tauri-drag-region` for window drag;
  left logo + switchers, a middle that is drag room (no search box: Ctrl+P
  opens the palette) and, with an agent on the Agent surface, the agent's
  header, then the primary CTA and window controls. The header is one row in the
  bar's slot (`barheader.ts`, `headerInBar`): the surface draws it there through a
  portal, so Chat has the height back. On the Agent surface with the sidebar open
  the bar is two columns: the left part is the nav rail plus the Agent list wide,
  on `bg-surface` with the sidebar's right border; the rest is `bg-background`,
  with no line under it while a header is in it, and the header starts 20px after
  the border. Folded, or with the sidebar not drawn, it is one piece on
  `bg-background`: the project box, a thin rule, the header. With no agent header
  in it (a split, an Overview, a terminal alone) a 1px line runs under the bar
  from the sidebar's edge. Another surface keeps the bar as it was, on
  `bg-surface` with its own border. The quota stands before New at every width:
  each provider's 5h and weekly bars, each with a pace tick, from 1536 CSS px
  (`widewindow.ts`; the person asked for the bars back, 2026-12-17), the 5h figure alone below it, where one warning chip joins it when something warns.
  Left of the quota, from 1200 CSS px at any width, stand the Jobs chip (only while the queue has something) and the
  machine's CPU and RAM as two percents, in one box with the quota (the person asked for them up from the footer,
  2027-01-01: at the default zoom a maximized window on a 13-inch Mac has no footer; and for one box, 2027-01-02: two that
  opened one panel looked like two things). Each figure is a button onto that panel, ranked by it. Each percent turns amber on its own, the CPU from 90%, the RAM under 512 MB
  free and never by its percent. Below 1200px these go and the bar drops its words.
- **Hints footer** — 28px, from 1536 CSS px only: live key hints on the left;
  on the right remote, servers, bug report, shortcuts and version. The figures
  are the app bar's. Short of room, the key hints give way first. A narrower
  window ends at the surface.
- **Nav rail** — fixed 78px wide (56px on narrow windows via
  `navRailCollapsed(windowWidth)` in `navrailwidth.ts`).
- **Agent surface tree** — a "Conversation History" row and a "Canvas gallery" row
  under it (New agent is the app bar's, not repeated here), then three sections (Active, Terminals, Conversations), each a counted header
  that folds it, holding collapsible project folder rows of one-line rows
  (status dot or mark, name, meta). The selected row is a grey fill
  (`bg-surface-selected`). Asking is a word in the row, not a filled row: an
  amber fill would make the list shout.
- **Details rail** — the tab strip counts the agent's lists after its tabs,
  past a short `edge-strong` rule and in `muted`, so the tabs lead; an icon
  and a number each in one fixed order (Subagents, Artifacts, Uploads, Servers,
  Background tasks), drawn only when there is something to count; a count opens
  its section, and an empty Uploads attaches, away from Chat only (its box has +).
  The changed files' number is on the Changes tab. One thing has one icon on
  screen: no icon stands both in the header and in the strip under it. The body opens on the session block, shown whole on a `surface-raised`
  tile that sets it apart from the lists under it: the context (a ring with
  its percent and tokens, on a row of its own that only a live turn fills,
  so it is left out asleep or after a restart rather than drawn empty), the
  session's total tokens, their bar and its spend on one row, its facts
  (project · branch · model on one unlabelled line, then tools), the agent's
  state and cache with Resume or Stop, then Compact and Clear when offered.
  The context and tokens rows are the breakdown's toggle, a chevron at the
  tokens row's end; the breakdown is the one part that folds. Then Needs
  you, the counted sections that hold something, and Run/Task. The rail has
  no footer. It starts under the app bar; while an agent's header is in the bar
  (which draws no line of its own then) the panel, its folded strip and a
  board's or the brainstorm's rail get a 1px line on their top. Each figure shows once: while Overview is open the agent header
  drops its model and context. In a window that would leave Chat under 700px
  beside it (`railNarrow` in `railnarrow.ts`) the rail starts folded and keeps
  an open or folded choice of its own.
- **Warnings over Chat's box** — one row. Two at once share it: the one every
  turn pays for (context) stands, with a +1 that opens the other
  (`chatwarnings.ts`).
- **Surfaces** — absolutely stacked (`absolute inset-0`) under a
  `relative min-w-0 flex-1` shell; each surface is `flex flex-col bg-background`.
  The Agent surface stays mounted-but-hidden across nav switches so its xterm
  never remounts; other surfaces unmount on switch.
- **Modals** — `fixed inset-0 z-[70]` overlay with backdrop; focus is
  trapped (`modalfocus.ts`). Toasts sit above them at `z-[72]`, so an error
  raised from inside a dialog shows; popovers that open over a dialog take `z-[80]`.
- **Z-index** — tokenized: `--z-window-drag: 100`; legacy `--zindex-*` vars
  remapped for old SCSS modules.

Spacing uses the Tailwind default scale (4px basis: `px-1` … `gap-4` …) plus
occasional arbitrary values (`px-[7px]`, `gap-[10px]`) — there is no custom
spacing scale, and one should not be introduced. Container widths are
tokenized (`container-w600` 600px, `w450` 450px, `w350` 350px, `xs` 300px,
`xxs` 200px, `tiny` 120px).

## Elevation & Depth

Depth is **tonal, not shadow-based**: hierarchy comes from the surface ramp
(`surface` → `surface-raised` → `surface-hover`) and edge-ramp borders.
Shadows are reserved for floating chrome and come from the tokenized popover
scale: `shadow-popover` (the default recipe, `0 20px 56px rgba(0,0,0,0.55)`)
plus `shadow-popover-sm/md/lg/xl/2xl` (lighter popovers), `shadow-popover-soft`
(diffuse), `shadow-popover-line` (1px micro-shadows), and
`shadow-inset-highlight` (the white top-edge highlight on filled CTAs), and
`shadow-cta` (an empty state's primary CTA: an accent glow over that
highlight). Do not hand-roll new shadow recipes in `className`/`style` — reuse the scale.

## Shapes

Radius tokens: `rounded` 8px (default), `rounded-sm` 6px, `rounded-lg` 12px,
`full` for pills/avatars. Note `rounded-md` (widely used) is the Tailwind
default (6px), not a theme token. Arbitrary radii 5–14px are pervasive in
components; small radii on small elements are accepted. The shape language is
softly rounded — not pill-heavy, not sharp.

## Components

All primitives are built in-house in `frontend/app/element/` (button, toggle,
input, modal, popover, tooltip, segmented, skeleton, collapsiblerail,
errorboundary) — **no shadcn components** (only its vendored `cn()` helper).
Icons are `lucide-react` named imports (size 20, `strokeWidth 1.8` in nav);
runtime logos stay image assets, and so do file-type icons — the Material Icon
Theme set, via `element/fileicon.tsx` (`<FileIcon path dir expanded />`).

- **Buttons** — primary = `bg-accent text-background hover:bg-accenthover`;
  secondary = `bg-surface-raised border-edge-mid text-muted hover:border-edge-strong
  hover:bg-surface-hover` (see `cockpit/app-bar.tsx`).
- **Tooltips** — give the control a `title`, with its shortcut in trailing
  parentheses (`Hide the review (Esc)`). `element/titletiphost.tsx` shows a
  control's name immediately in the app's own chip, the shortcut muted at the right,
  revealed in 90 ms from the side facing the control (`tooltipReveal`) and gone
  at once; a detail (a sentence, several lines) shows immediately too, with no
  delay. `data-tip-placement` overrides where it opens. Put a detail's `title` on
  the small thing it explains, never on a row as wide as the text under it.
  A title with a blank line in it is a heading and its detail: the first
  paragraph medium-weight, the rest quieter under a rule; a detail line with a
  tab is a key and a one-line value in two columns (`3 servers running in the
  background\n\n:5180\tvite …`), so a list lines up instead of wrapping a path.
  Color only where it carries meaning: the element keeps a plain `title` and adds
  `data-tip`, the same text with tone marks written by `tipTone` / `tipDot`
  (`element/titletip.ts`): a port in the server green, an agent's state with its
  dot's color, a meter's percent in its level's color. A shortcut shows as keycaps.
  Every tip, the title tip, `<Tooltip>`, the terminal's link tip and chart tips,
  wears the one chip `TOOLTIP_SURFACE` (`element/tooltip.tsx`).
- **Shortcut labels** — on Windows a shortcut is spelled out in words joined by
  `+`, each key capitalized: `Ctrl+Enter`, `Ctrl+Shift+P`, `Alt+Backspace`, `Esc`.
  No key symbols there (`⏎`, `↵`, `^`, `⌫`, `⌃`, `⇧`): a Windows user does not
  read them. The Mac glyphs (`⌘⇧P`) stay on a Mac only. Every label goes through
  `util/keysym.ts`, never a glyph typed into a component — and never a key name
  either: a string that spells `"Alt+C"`, `"Ctrl+Enter"` or `"Shift+N"` in a
  `title`, a `<kbd>`, a hint or a toast shows a Mac user a key their keyboard does
  not label that way (a Mac has no Alt key; it is ⌥). Write the chord and label it when drawn:
  `formatChordString("Alt:c")`. Prose kept as a constant (a tour step, a hint
  line) writes `{Alt:ArrowUp}` and renders through `fillKeys`, which runs at render
  because the platform is only known after boot. Label the chord the handler
  really reads: `Mod` (⌘ on a Mac, Ctrl elsewhere) when it takes `ctrlKey ||
  metaKey` or a `Mod:` binding, `Ctrl` (⌃ on a Mac) when only Control works. Only
  a control drawn on one platform alone (an `isWindows()` branch) may name that
  platform's key in words.
- **Keys a Vietnamese input method rewrites** — the person types with Telex, which
  turns `[` into `ơ` and `]` into `ư` before the app sees them, so a bracket
  binding reads as broken. Lead a shortcut with keys Telex leaves alone (arrows,
  `Esc`, `Enter`, `Ctrl`/`Alt` chords); a bracket may stay only as a second
  binding, never the only one and never the one a hint shows (the canvas viewer's
  `←` `→` with `[` `]` beside them, `docs/keyboard-shortcuts.md`).
- **Status indicators** — dot + color + pulse (`pulse-dot` on `bg-working`/`bg-asking`;
  `pulse-dot-slow`, `pulse-soft` for the slower curves); status is never color alone.
  The pulse is drawn at 12fps by `element/pulsedriver.tsx`, not a CSS animation:
  an infinite CSS animation holds the page at display rate while it is on screen.
- **Panels/cards** — `bg-surface-raised border-edge-mid rounded-md`; selected
  rows `bg-surface-selected` (grey, never an accent tint).
- **Focus** — a prominent accent ring on the active region + highlighted
  cursor row; the keyboard replaces the mouse, so focus must be visible.
- **Motion** — `motion/react` only; shared variants/timing from
  `element/motiontokens.ts` (`MOTION.durMacro` ~360ms on
  `cubic-bezier(0.22,1,0.36,1)`, micro ~140ms, exits ~280ms); card entrances
  animate opacity + scale, never x/y (a cockpit card may slide to its new place on
  the layout spring); `MotionConfig reducedMotion="user"`, which drops only
  transform and layout animations, so a spring site also spreads `usePartMotion`
  (`element/springbatch.ts`) to mount at its end state under reduced motion.
  **Anything that changes shape** (a box's height, a panel's scale, a row
  opening or folding) rides the no-bounce spring `MOTION.spring`
  (`visualDuration` 0.35s, ~`durMacro`) instead of a tween, through `springReveal`
  (height 0 → auto), `springPop` (scale 0.97 → 1, from the anchored edge) or
  `springSheet` (a drawer's x): a spring keeps its velocity when its target moves
  mid-way, so a fast change never stalls or jumps. Opacity stays on the Fluid ease
  at `durMicro`, never on the spring (it would overshoot 1). Chat, the Cockpit,
  Jarvis, Diff and Setup use the spring for anything that changes shape, and a batch
  change (first load, a filter switch, 3+ items at once) shows at once
  (`element/springbatch.ts`); other surfaces keep their tweens until they are moved
  on purpose.
- **Sidecar** (the second window, `cockpit/sidecardashboard.tsx` in its full and small
  forms) makes one exception to "motion only for a change": it is read from across the
  room, so a waiting item pings (a 1.8 s ring, `animate-sidecar-ping`) until it is
  answered. It is a CSS animation of `transform` and `opacity` only, so the compositor
  draws it and nothing repaints, and it draws no ring under reduced motion. No other
  repeating motion in Sidecar, and no radar sweep (it kept the GPU busy on a screen that
  had not changed). The rest of Sidecar follows the rules here: it wears the theme the
  person picked (`background`, `surface-raised`, `border`, `accent`, `foreground`,
  `muted`, and `warning`, `error`, `success` for state), in the sans face with
  `tabular-nums` for figures, with large type, read from across the room, and no boxes
  round its two sides. Glow is never a `filter`, `blur`, `drop-shadow` or a large
  `box-shadow` on an element that changes; the one `box-shadow` it keeps is the window's
  alert frame, which repaints only when the state changes. A chart line may ease to its
  new value but never loops: the ping stays the only repeating motion.
- **Chat's floating box** (the message box and conversation of an agent's Chat)
  makes three deliberate exceptions, and only there:
  - the box is a floating pill at **radius 22px** with `shadow-popover-soft`,
    where depth is otherwise tonal and the radius scale stops at `rounded-lg`;
  - a **functional fade** (a gradient from transparent to `--color-background`,
    built with `color-mix`, never a hex) sits under the box over the last lines
    of the conversation, so text scrolls under it without a hard edge. It is a
    gradient but not a wash: it carries no colour of its own;
  - the slash / @ suggestion panel has a **16px radius** on `shadow-popover-soft`
    and enters and leaves on `springPop`. Its fill is the overlay rule below, no
    longer Chat's alone.
- **Overlays** (the command palette's panel, context menus, popovers, menus
  with the picker dropdowns, and toasts) are **frosted**: the `frost` utility
  (`tailwindsetup.css`) is `--color-panel` with a *static* 18px `backdrop-filter`
  blur, and it takes the place of the panel's `bg-surface-raised`, `bg-surface`
  or `bg-modalbg`. Radius, border, shadow and motion stay as each site has them.
  - The blur is never animated (animating it is a perf trap: WebView2 re-blurs
    the window every frame anything under it moves).
  - `--color-panel` is the theme's `surfaceRaised` at an alpha `themes.ts`
    computes per theme, the lowest at which muted text keeps 4.5:1 over the
    blur, so a frosted panel meets the same text floor as a solid one.
  - A hovered or selected row on a frosted panel **lifts by translucent white**
    (7% and 10%), never the opaque `surface-hover` / `surface-selected`: over a
    bright backdrop the panel turns lighter than those, and the row would read
    darker than the panel or vanish. `frost` remaps the hover, selected, muted
    and secondary tokens inside the panel, so a row keeps writing
    `bg-surface-hover` / `text-muted`. Muted and secondary text there take the
    theme's panel colours, nudged toward the text just enough to keep 4.5:1 on
    the selected lift; a theme whose text itself is near the floor (One Dark)
    gets a smaller selected lift and more panel.
  - `frost` goes on the panel's **outermost element**. An ancestor with opacity
    below 1, a `filter`, a `backdrop-filter`, a mask or a `clip-path` is a
    backdrop root: a blur inside it samples only what that ancestor paints, so
    the frost would be nominal. A panel nested in another frosted panel (a
    submenu in its menu) therefore renders outside its parent, as a sibling or
    in a portal, and each level frosts what is behind it.
  - A card, sheet, strip or button that only carries `shadow-popover*` is not an
    overlay and stays solid; so do the tray menu and the folded Sprout window's
    bubble, peek and stay menu (`sprout-mini.tsx`), each drawn in an OS window of
    its own with nothing of the app behind it.
  - Two exceptions: the **palette keeps the dialog scrim** (black 60% with
    `backdrop-blur-sm`, see Modals), and **tooltips and the hover title tip stay
    solid** `surface-raised` chips.
- **Modals** — `modalshell.tsx` with `role="dialog"` + `aria-modal`, Escape
  to close, focus trap; rendered centrally via `ModalsRenderer`. The command
  palette passes `frosted`: its scrim is then a sibling layer behind the panel
  instead of its parent, so the panel's `frost` blurs the dimmed cockpit and not
  the scrim's black (the scrim's own `backdrop-filter` would make it a backdrop
  root). Every other dialog keeps the parent scrim and its solid `bg-modalbg` panel.
- **Accessibility** — `aria-label` on every icon-only control; `aria-live`
  on feed/result regions; `focus-visible` treatment on every interactive
  control.

## Do's and Don'ts

- Do use `@theme` token utilities (`bg-surface-raised`, `text-accent`,
  `border-edge-mid`, …) for every color. Never raw hex/rgba in
  `className`/`style`; when a token is missing, add `--color-*` to
  `frontend/tailwindsetup.css` first, then use the generated utility.
- Do keep `@theme` the single source of truth. No parallel token namespaces,
  no token renames, no new SCSS (Tailwind only; surviving SCSS is legacy).
- Don't invent new color tokens without an actual reason — reuse the
  existing vocabulary (`accent`, `surface-*`, `ink-*`, `edge-*`, status,
  identity palettes) first. When a new token is genuinely needed, add it to
  `@theme` with a "why" comment documenting the reason, and mirror it in
  `themes.ts` if it must re-skin.
- Don't edit the `--ansi-*` / `--color-syntax-*` literals to change terminal
  colors — they are fallbacks overridden at runtime by `buildThemeVars`.
- Do respect the contrast floor: text ≥ 4.5:1 (WCAG AA), non-text ≥ 3:1
  against its background; keep the ink ramp stepping `ink-faint < muted <
  secondary < text`.
  - Two reading modes go under it on purpose, each one the person turns on:
    Focus read dims the blocks around the lit one to 32%, and Chat's Spotlight
    fades the regions around Chat to 35%. Both keep what needs the person full
    (an agent that asks never fades), and a faded region is back at 100% as the
    pointer or the focus enters it.
  - The fade sits on the parts inside a region (`data-spot`), never on the
    region, and a region is full while a menu opened from it is open: an
    ancestor below opacity 1 would make a frosted panel's blur nominal (see
    Overlays).
- Do keep status semantic: pair amber/green/red with an icon, label, or dot.
  Never color alone.
- Do use the accent sparingly: the single most important action per screen
  (the primary CTA is `bg-accent` on `background`-toned text), focus and
  links. Separate regions by tone, and mark selection and hover in grey, not
  accent. Never draw a status in the accent: in a theme whose accent is a blue,
  a working dot in it reads as focus.
- Do keep identity palettes (avatar, graphlane, rt-*) at `@theme` defaults —
  they must survive any theme.
- Do keep the keyboard first: visible focus ring, roving cursor, regions;
  never shadow the terminal's own keys.
- Do extract testable logic into pure `.ts` with `.test.ts` beside it; keep
  `.tsx` thin. No jsdom render/snapshot tests — verify visually with
  `task verify:ui -- <scenario>`.
- Do draw motion from `element/motiontokens.ts`; a candidate animation must
  make a state change more legible or it does not ship. Reduced motion is
  not optional. No entrance cascades; no cross-surface container
  transitions.
- Don't introduce a new design vocabulary per surface — reuse tokens,
  motion moments, and patterns; add a new primitive to the token module
  first.
- Do comment "why", never "what"; lowercase; minimal. KISS/YAGNI/DRY;
  single source of truth.
- Don't hand-edit generated files (`store/wshclientapi.ts`,
  `types/gotypes.d.ts`, …) — edit Go, run `task generate`.

## Copy

- A button says exactly what happens ("Save changes", not "Submit"), and an action keeps
  its verb through the flow: "Publish" produces a "Published" toast.
- Name things by what the user manages, not how the system is built.
- Errors say what happened and how to fix it; they don't apologize and are never vague.
- Sentence case, plain verbs, no filler; each piece of text does one job.

## Mockups (prototypes)

UI changes get a validated high-fidelity HTML mockup before implementation — prototype
first, always. The mockup is the design proposal; it must be seen and approved before
code is written.

- **Every new design designs its motion**, as part of the proposal, not as polish added
  after the code: list each change the UI goes through (appear and leave, open and fold,
  select, a value updating, loading to done, reorder) and give each its motion from
  `element/motiontokens.ts` (`springReveal`, `springPop`, the Fluid ease, the durations
  above), or say why it stays still (a keyboard action, something seen a hundred times a
  day). The mockup plays it live in the artboard, so it is approved with the rest, and
  the plan names the motion each task builds, so it is not dropped in implementation.
  The Motion rules above still decide what ships: motion makes a change legible, keeps
  reduced motion, and never cascades.
- Build it with the `arc:design` Claude Code skill: a `.dc.html` canvas under the gitignored
  `.superpowers/design/<topic>/`, which arcterm serves and shows on the Agent surface. This file is its design system — every rule
  above applies to the mockup as it will to the code.
- Token values come from `frontend/tailwindsetup.css` `@theme`, never from memory or an
  older canvas.
- A mockup is scaffolding, never committed: once its feature ships the code is the design, but
  the topic folder stays unless Settings → Storage → Agents delete a canvas when its feature ships
  is on, until the person deletes it or picks it from the list an agent offers when asked to tidy
  up (`arc:design` skill, "Cleaning up"). The canvases already under `docs/prototype/` predate this rule and
  stay only because code comments and specs cite them.

## Architecture & Patterns

The cockpit's structural conventions (state, component shape, theming
engine):

- **Pure logic + thin render.** Testable logic lives in pure `.ts` files
  (`agentsviewmodel.ts`, `cardgridlayout.ts`, `difflayout.ts`,
  `navrailwidth.ts`) with `.test.ts` beside them; `.tsx` components render.
  169 test files, zero render/snapshot tests. Files carry a react-freedom
  header comment ("Pure view-model logic … No React, no Wave runtime
  imports").
- **State: jotai + WOS + event bus.** One global store
  (`store/jotaiStore.ts`, `<Provider store={globalStore}>`); global atoms in
  `store/global-atoms.ts`; backend objects cached via the Wave Object Store
  (`store/wos.ts`, `useWaveObjectValue`, version-staleness-guarded updates);
  server events via `store/wps.ts` subscriptions.
- **ViewModel pattern.** A `ViewModel` class owns a cluster of atoms and is
  passed down as a `model` prop (`AgentsViewModel` in `view/agents/agents.tsx`);
  components read with `useAtomValue(model.x)` and write through model
  methods. Orchestration reads/writes go through `globalStore`.
- **Persistence.** `atomWithStorage` (jotai/utils) for localStorage-backed
  atoms: `themePresetAtom`, cockpit prefs, rail state.
- **Keybindings.** Registry in `store/keybindings/` is the single source of
  truth (`docs/keyboard-shortcuts.md` mirrors it and is stale when they
  disagree); two postures from focus (Navigate vs Type), leader `g` chords
  with a which-key hint bar, `?` cheat sheet.
- **Theming.** Tailwind v4 `@theme` tokens → `var(--color-*)` utilities →
  `themes.ts` `buildThemeVars` inline overrides on `<html>`. The default
  (Claude) must equal the `@theme` literals (golden-tested). ANSI/terminal derived from the
  same palette.
- **File organization.** `view/<family>/` holds everything for a surface
  (flat); `element/` shared primitives; `modals/` global overlays; `store/`
  atoms + wshrpc client + WOS; lowercase filenames, PascalCase named exports,
  one component family per file. Legacy terminal-era subsystems (`block/`,
  `monaco/`, parts of `element/`) keep their old conventions —
  new code follows the `view/agents/` style.

## Authoritative Sources

| Concern | File |
|---|---|
| Color/type/radius/spacing tokens | `frontend/tailwindsetup.css` (`@theme` block) |
| Runtime theming engine | `frontend/app/view/agents/themes.ts` (+ `themes.test.ts`) |
| Theme persistence/apply | `frontend/app/view/agents/themestore.ts` |
| Motion tokens | `frontend/app/element/motiontokens.ts` (+ test), `docs/reference/motion-system.md` |
| Keybinding registry | `frontend/app/store/keybindings/` (`bindings.ts`) |
| Keyboard design spec | `docs/superpowers/specs/2026-07-03-keyboard-operability-design.md` |
| Fonts | `frontend/util/fontutil.ts`, `frontend/app/view/agents/fonts.ts` |
| Repo working rules | `AGENTS.md` |
