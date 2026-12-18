// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Runtime theming engine. Themes are expressed in the cockpit's own --color-* vocabulary (NOT the
// mockup's --wv-*): buildThemeVars maps a per-theme base palette to the full --color-* override set,
// which useApplyCockpitTheme (themestore.ts) writes onto document.documentElement. Because the whole
// cockpit renders through Tailwind v4 var(--color-*) utilities, overriding those custom properties
// re-skins everything with no component edits.

import { colord } from "colord";

// The base roles we theme. A deliberately small set: the identity-carrying "chrome". Subtle greys
// (muted-foreground, ink-mid, lane, feed-*) and identity colors (mem/rt) are left at their
// tailwindsetup.css @theme defaults — safe across all dark themes (light mode was declined; see
// docs/deferred.md). The one exception is the Claude runtime mark, which claudeMark can tint.
export interface ThemePalette {
    bg: string;
    surface: string;
    surfaceRaised: string;
    surfaceHover: string;
    surfaceSelected: string;
    code: string;
    border: string;
    edgeMid: string;
    edgeStrong: string;
    edgeFaint: string;
    text: string;
    secondary: string;
    muted: string;
    inkFaint: string;
    accent: string;
    success: string;
    warning: string;
    error: string;
    // The terminal's blue slot, for a theme whose accent is not a blue; left out, ANSI blue is the accent.
    ansiBlue?: string;
    // The Claude runtime mark, for a theme whose accent is Claude's own clay: the mark sits on every Claude row, so
    // in clay it would read as the accent. Left out, the mark keeps the brand clay (CLAUDE_BRAND).
    claudeMark?: string;
}

// Claude's trademark clay (claude-color.svg #D97757): the Claude runtime mark in every theme without a claudeMark.
export const CLAUDE_BRAND = "#d97757";

// Roles the "Custom colors" card can override; buildThemeVars merges {...palette, ...overrides}.
export type OverrideRole = "accent" | "success" | "warning" | "error";

export interface ThemeDef {
    id: string;
    name: string;
    palette: ThemePalette;
}

// The preset a user who never picked one sees. It must equal the @theme literals in tailwindsetup.css (first
// paint) — guarded by themes.test.ts — and be THEMES[0], which activePalette falls back to.
export const DEFAULT_THEME_PRESET = "graphite";

export const THEMES: ThemeDef[] = [
    {
        id: "graphite",
        name: "Graphite",
        // Neutral greys after Antigravity's agent manager (re-measured 2026-11-12): regions separated by tone, not
        // lines; #111 canvas, #171717 sidebar, #1c1c1c composer, code cells a raised #1a1a1a card above the canvas
        // rather than an inset well, and near-white #ebebeb text. surfaceSelected stays a step above its #262626 so a
        // selected row still parts from a hovered one, and muted and inkFaint are lifted above Antigravity's #6e6e6e
        // to the DESIGN.md contrast floor.
        palette: {
            bg: "#111111",
            surface: "#171717",
            surfaceRaised: "#1c1c1c",
            surfaceHover: "#252525",
            surfaceSelected: "#2d2d2d",
            code: "#1a1a1a",
            border: "#232323",
            edgeMid: "#2a2a2a",
            edgeStrong: "#3d3d3d",
            edgeFaint: "#1a1a1a",
            text: "#ebebeb",
            secondary: "#bdbdbd",
            muted: "#8e8e8e",
            inkFaint: "#666666",
            accent: "#5e9cff",
            success: "#54c79a",
            warning: "#e6b450",
            error: "#e0726c",
        },
    },
    {
        id: "claude",
        name: "Claude",
        // Claude's own dark palette, as the Claude desktop app draws it since late 2026: neutral greys (#191919 canvas,
        // #1f1f1f sidebar, #252525 cards and input, #303030 dividers, #404040 the selected row), #efefef text and
        // #9c9c9c meta, the clay #d97757 accent, and Claude Code's dark-theme status colors. The steps between are
        // interpolated to the DESIGN.md contrast floor. The terminal keeps a real blue (Anthropic's #6a9bcc), and
        // the Claude mark is drawn in the text color, as the Codex and Pi marks are, so the clay stays the accent.
        palette: {
            bg: "#191919",
            surface: "#1f1f1f",
            surfaceRaised: "#252525",
            surfaceHover: "#2e2e2e",
            surfaceSelected: "#404040",
            code: "#141414",
            border: "#2a2a2a",
            edgeMid: "#303030",
            edgeStrong: "#474747",
            edgeFaint: "#222222",
            text: "#efefef",
            secondary: "#c4c4c4",
            muted: "#9c9c9c",
            inkFaint: "#7a7a7a",
            accent: "#d97757",
            success: "#4eba65",
            warning: "#ffc107",
            error: "#ff6b80",
            ansiBlue: "#6a9bcc",
            claudeMark: "#efefef",
        },
    },
    {
        id: "midnight",
        name: "Midnight",
        // An earlier default: authored to the tailwindsetup.css values of its day (not the mockup's Midnight),
        // when it reproduced the shipped look exactly.
        palette: {
            bg: "#0c0e11",
            surface: "#0e1116",
            surfaceRaised: "#13171d",
            surfaceHover: "#171c22",
            surfaceSelected: "#1a222c",
            code: "#0b0d10",
            border: "#1c2128",
            edgeMid: "#20262e",
            edgeStrong: "#2a313a",
            edgeFaint: "#161a20",
            text: "#e6e9ed",
            secondary: "#cfd5db",
            muted: "#7f858b",
            inkFaint: "#646a72",
            accent: "#5e9cff",
            success: "#54c79a",
            warning: "#e6b450",
            error: "#e0726c",
        },
    },
    {
        id: "slate",
        name: "Slate",
        palette: {
            bg: "#0d1117",
            surface: "#111722",
            surfaceRaised: "#161d2b",
            surfaceHover: "#1b2434",
            surfaceSelected: "#1e2942",
            code: "#0a0e15",
            border: "#1f2733",
            edgeMid: "#28323f",
            edgeStrong: "#374252",
            edgeFaint: "#19212c",
            text: "#dbe2ec",
            secondary: "#9fb0c3",
            muted: "#7f8e9e",
            inkFaint: "#69707b",
            accent: "#4d9fff",
            success: "#3fb98f",
            warning: "#e0aa3e",
            error: "#e46b6b",
        },
    },
    {
        id: "carbon",
        name: "Carbon",
        palette: {
            bg: "#0e0e0d",
            surface: "#141412",
            surfaceRaised: "#1b1b18",
            surfaceHover: "#212120",
            surfaceSelected: "#282824",
            code: "#0b0b0a",
            border: "#232320",
            edgeMid: "#2d2d29",
            edgeStrong: "#3a3a34",
            edgeFaint: "#1c1c19",
            text: "#e5e3db",
            secondary: "#b3b0a4",
            muted: "#8c8a83",
            inkFaint: "#6f6d69",
            accent: "#e08a4f",
            success: "#5fb98a",
            warning: "#d9b24a",
            error: "#e0726c",
        },
    },
    {
        id: "nocturne",
        name: "Nocturne",
        palette: {
            bg: "#0d0b12",
            surface: "#131019",
            surfaceRaised: "#191527",
            surfaceHover: "#201a2e",
            surfaceSelected: "#241d38",
            code: "#0a0810",
            border: "#221d30",
            edgeMid: "#2c2640",
            edgeStrong: "#3a3352",
            edgeFaint: "#1b1728",
            text: "#e4dff0",
            secondary: "#b0a6c6",
            muted: "#89819e",
            inkFaint: "#6b657a",
            accent: "#b57cff",
            success: "#54c79a",
            warning: "#e6b450",
            error: "#e0726c",
        },
    },
    {
        id: "onedark",
        name: "One Dark",
        palette: {
            bg: "#282c34",
            surface: "#21252b",
            surfaceRaised: "#2f343d",
            surfaceHover: "#3a4048",
            surfaceSelected: "#3e4451",
            code: "#1e2228",
            border: "#3a3f4b",
            edgeMid: "#454b58",
            edgeStrong: "#565d6b",
            edgeFaint: "#2c313a",
            text: "#abb2bf",
            secondary: "#9298a4",
            muted: "#a6abb3",
            inkFaint: "#888c95",
            accent: "#61afef",
            success: "#98c379",
            warning: "#e5c07b",
            error: "#e06c75",
        },
    },
    {
        id: "monokai",
        name: "Monokai",
        palette: {
            bg: "#272822",
            surface: "#2d2e28",
            surfaceRaised: "#33342d",
            surfaceHover: "#3e4038",
            surfaceSelected: "#494b40",
            code: "#1d1e19",
            border: "#3e4035",
            edgeMid: "#4d4f43",
            edgeStrong: "#62654f",
            edgeFaint: "#2f302a",
            text: "#cfd0c2",
            secondary: "#a8aa98",
            muted: "#adaa9d",
            inkFaint: "#8a8a83",
            accent: "#66d9ef",
            success: "#a6e22e",
            warning: "#e6db74",
            error: "#f92672",
        },
    },
    {
        id: "spider",
        name: "Spider",
        // Claude's warm greys of before 2026-12 (the claude.ai #1f1e1d sidebar, #262624 canvas; the Claude theme moved to
        // the app's neutral greys) with Spider-Man's blue as the accent: the suit's (--color-spidey-blue #1f4aa8, 2.06:1 on bg)
        // lifted to read as link text (6.12:1). A red accent (#f05252) glared across the whole UI, so the suit's red
        // stays in the decor only (the app-bar spider logo, the small spiders' bodies, the pet). The error stays pink so a failure never reads as
        // the red decor. No claudeMark: the accent is not Claude's clay, so the Claude mark keeps the brand clay as in
        // every other theme. The terminal's blue is the suit's lifted to 5.12:1.
        palette: {
            bg: "#1f1e1d",
            surface: "#262624",
            surfaceRaised: "#30302e",
            surfaceHover: "#363532",
            surfaceSelected: "#3d3c38",
            code: "#141413",
            border: "#2e2d2b",
            edgeMid: "#383734",
            edgeStrong: "#4a4945",
            edgeFaint: "#282725",
            text: "#ece9e0",
            secondary: "#c2c0b6",
            muted: "#a3a198",
            inkFaint: "#7b7972",
            accent: "#7a9ce6",
            success: "#4eba65",
            warning: "#ffc107",
            error: "#ff6b9a",
            ansiBlue: "#5b8cf0",
        },
    },
    {
        id: "christmas",
        name: "Christmas",
        // A forest ground with moss edges and an antique-gold accent, lifted from the reference #b27f49 (4.39:1 on
        // the surface) to read as text. Red stays in the decor (bulbs, hats, gifts, the wreath: --color-xmas-*),
        // never the accent, and the error keeps the familiar red-pink so a failure never reads as decor. No
        // claudeMark: the accent is not Claude's clay. The terminal's blue is a soft sky blue, since gold is no blue.
        palette: {
            bg: "#0a100d",
            surface: "#0f1814",
            surfaceRaised: "#16241d",
            surfaceHover: "#1a2a22",
            surfaceSelected: "#21342a",
            code: "#070b09",
            border: "#1a2922",
            edgeMid: "#22362b",
            edgeStrong: "#32493a",
            edgeFaint: "#14211a",
            text: "#f2ead9",
            secondary: "#d2cbb8",
            muted: "#a8b3a4",
            inkFaint: "#86958a",
            accent: "#d4a26a",
            success: "#7cc98e",
            warning: "#f0904a",
            error: "#ff6f7d",
            ansiBlue: "#88b4dc",
        },
    },
    {
        id: "jarvis",
        name: "Jarvis",
        // A HUD look: a deep navy ground, regions parted by blue-tinted steps, edges that read as faint cyan lines,
        // ice-white text and a cyan accent, after the "Jarvis command center" dashboards. Cyan is the accent, so the
        // terminal's blue is a softer azure that still parts from it; the status colours are lifted to clear 4.5:1 on
        // the navy. No claudeMark: the accent is not Claude's clay.
        palette: {
            bg: "#060b14",
            surface: "#0a1320",
            surfaceRaised: "#0f1b2c",
            surfaceHover: "#132236",
            surfaceSelected: "#182b44",
            code: "#050911",
            border: "#13243a",
            edgeMid: "#183049",
            edgeStrong: "#22476a",
            edgeFaint: "#0f1c2d",
            text: "#dcf2ff",
            secondary: "#b3cfe2",
            muted: "#7f9db5",
            inkFaint: "#5c7890",
            accent: "#3fd0ff",
            success: "#3ee0a4",
            warning: "#ffc24a",
            error: "#ff6b86",
            ansiBlue: "#6a9cff",
        },
    },
];

// Accent quick-picks for the Custom colors card (ports the mockup accentPalette; the first
// entry tracks the current default accent, Graphite's blue).
export const ACCENT_SWATCHES: string[] = [
    "#5e9cff",
    "#d97757",
    "#4d9fff",
    "#66d9ef",
    "#2fb8a0",
    "#a6e22e",
    "#e6b450",
    "#f92672",
    "#b57cff",
    "#e0726c",
];

export function activePalette(presetId: string): ThemePalette {
    return (THEMES.find((t) => t.id === presetId) ?? THEMES[0]).palette;
}

export function colorOf(
    palette: ThemePalette,
    overrides: Partial<Record<OverrideRole, string>>,
    role: OverrideRole
): string {
    return overrides[role] ?? palette[role];
}

// ---- color math (ports the mockup's helpers) ----
function clampByte(n: number): number {
    return Math.max(0, Math.min(255, Math.round(n)));
}
function toHex(n: number): string {
    return clampByte(n).toString(16).padStart(2, "0");
}
function parseHex(h: string): [number, number, number] {
    let s = h.replace("#", "");
    if (s.length === 3) {
        s = s
            .split("")
            .map((c) => c + c)
            .join("");
    }
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function mix(a: string, b: string, t: number): string {
    const [ar, ag, ab] = parseHex(a);
    const [br, bg, bb] = parseHex(b);
    return "#" + toHex(ar + (br - ar) * t) + toHex(ag + (bg - ag) * t) + toHex(ab + (bb - ab) * t);
}
function lighten(h: string, t: number): string {
    return mix(h, "#ffffff", t);
}
function darken(h: string, t: number): string {
    return mix(h, "#000000", t);
}
function rgba(h: string, a: number): string {
    const [r, g, b] = parseHex(h);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
}
// WCAG 2.1 relative luminance and contrast ratio, on 0-255 channels that are not rounded to bytes (a blur and a
// composite blend in floating point, so panelAlpha must not round its intermediate colours).
type Rgb = [number, number, number];
function luminanceOf([r, g, b]: Rgb): number {
    const lin = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrastOf(a: Rgb, b: Rgb): number {
    const la = luminanceOf(a);
    const lb = luminanceOf(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function blendRgb(a: Rgb, b: Rgb, t: number): Rgb {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// ---- ANSI derivation ----
// The 16 terminal color slots, derived from roles the palette already defines. Two consumers:
// buildThemeVars (--ansi-* custom properties) and deriveTermTheme (the live xterm palette), so the
// CSS side and the terminal cannot drift.
export interface AnsiPalette {
    black: string;
    red: string;
    green: string;
    yellow: string;
    blue: string;
    magenta: string;
    cyan: string;
    white: string;
    brightBlack: string;
    brightRed: string;
    brightGreen: string;
    brightYellow: string;
    brightBlue: string;
    brightMagenta: string;
    brightCyan: string;
    brightWhite: string;
}

const AnsiBrighten = 0.25; // bright-slot lift; large enough that every pair separates in all 6 themes

// Magenta and cyan are the only slots with no cockpit role. Their hue is pinned to the slot's
// canonical position and only saturation/lightness follow the accent — rotating the accent's own hue
// produces a GREEN magenta on Carbon (accent #d7a95c) and a RED cyan, which is worse than ignoring
// the theme. Floors keep a desaturated accent from yielding a grey "magenta" and a dark one from
// yielding an illegible slot.
const MagentaHue = 302;
const CyanHue = 186;
const HueSatFloor = 55;
const HueLightMin = 58;
const HueLightMax = 72;

// What marks a finished turn you have not read (the tree's count, the folded strip's dot, the nav rail's Agent badge):
// a blue in every theme, as a chat app's unread mark is. The theme's own blue slot when it has one, else its accent when
// that is already a blue, else the accent turned to blue, keeping its saturation and lightness.
const UnreadHue = 216;
const BlueHueMin = 200;
const BlueHueMax = 245;

export function unreadColor(palette: ThemePalette): string {
    if (palette.ansiBlue != null) {
        return palette.ansiBlue;
    }
    const { h } = colord(palette.accent).toHsl();
    return h >= BlueHueMin && h <= BlueHueMax ? palette.accent : atHue(palette.accent, UnreadHue);
}

function atHue(base: string, h: number): string {
    const hsl = colord(base).toHsl();
    return colord({
        h,
        s: Math.max(hsl.s, HueSatFloor),
        l: Math.min(Math.max(hsl.l, HueLightMin), HueLightMax),
    }).toHex();
}

// `secondary` is deliberately unmapped: white comes from `text` so the grey ramp
// black < brightBlack < white < brightWhite stays monotonic even on One Dark, which defines `muted`
// lighter than `secondary`.
export function deriveAnsi(palette: ThemePalette): AnsiPalette {
    const magenta = atHue(palette.accent, MagentaHue);
    const cyan = atHue(palette.accent, CyanHue);
    return {
        black: palette.inkFaint,
        brightBlack: palette.muted,
        red: palette.error,
        brightRed: lighten(palette.error, AnsiBrighten),
        green: palette.success,
        brightGreen: lighten(palette.success, AnsiBrighten),
        yellow: palette.warning,
        brightYellow: lighten(palette.warning, AnsiBrighten),
        blue: palette.ansiBlue ?? palette.accent,
        brightBlue: lighten(palette.ansiBlue ?? palette.accent, AnsiBrighten),
        magenta,
        brightMagenta: lighten(magenta, AnsiBrighten),
        cyan,
        brightCyan: lighten(cyan, AnsiBrighten),
        white: palette.text,
        brightWhite: lighten(palette.text, AnsiBrighten),
    };
}

// The alpha of --color-panel, the fill of a frosted overlay panel (the `frost` class, DESIGN.md "Overlays"): the
// smallest one from today's 0.6 up, in steps of 0.02, at which muted text on the panel clears 4.5:1 once the panel is
// composited over the blurred backdrop. The backdrop is the worst case a terminal can put behind an overlay: the
// theme's terminal background with its brightest terminal colour covering 20% of the blur. A theme whose muted text
// passes at 0.6 keeps 0.6; a darker, bluer one gets more panel and less show-through. The theme's text must also clear
// 4.5:1 on a hovered row (below), which only One Dark, whose text sits near the floor, needs more panel for. Capped at 1
// for a muted colour that cannot reach the floor on its own surface.
const PanelAlphaFloor = 60; // hundredths, so the steps are exact: 60, 62, ... and 0.7 never prints as 0.7000000000000001
const PanelAlphaStep = 2;
const PanelMutedContrast = 4.5;
const PanelBackdropCoverage = 0.2;

// A row highlighted on a frosted panel is lifted by translucent white, not filled with the opaque surfaceHover /
// surfaceSelected: over a bright backdrop the panel turns lighter than those, and an opaque highlight would read darker
// than the panel or vanish (initiative chunk 27 measured 1.01-1.07:1). The `frost` class maps the two tokens to these
// lifts inside the panel (tailwindsetup.css), and every theme in THEMES is dark, so white suits them all. The selected
// lift is the largest up to PanelSelectedLift at which the theme's text still clears 4.5:1 (panelLift).
export const PanelHoverLift = 0.07;
export const PanelSelectedLift = 0.1;
const White: Rgb = [255, 255, 255];

function panelBackdrop(palette: ThemePalette): Rgb {
    const brightest = [palette.text, ...Object.values(deriveAnsi(palette))]
        .map(parseHex)
        .reduce((a, b) => (luminanceOf(b) > luminanceOf(a) ? b : a));
    return blendRgb(parseHex(palette.bg), brightest, PanelBackdropCoverage);
}

export function panelAlpha(palette: ThemePalette): number {
    const backdrop = panelBackdrop(palette);
    const raised = parseHex(palette.surfaceRaised);
    const muted = parseHex(palette.muted);
    const text = parseHex(palette.text);
    for (let hundredths = PanelAlphaFloor; hundredths < 100; hundredths += PanelAlphaStep) {
        const panel = blendRgb(backdrop, raised, hundredths / 100);
        if (
            contrastOf(muted, panel) >= PanelMutedContrast &&
            contrastOf(text, blendRgb(panel, White, PanelHoverLift)) >= PanelMutedContrast
        ) {
            return hundredths / 100;
        }
    }
    return 1;
}

function panelOverBackdrop(palette: ThemePalette): Rgb {
    return blendRgb(panelBackdrop(palette), parseHex(palette.surfaceRaised), panelAlpha(palette));
}

export function panelLift(palette: ThemePalette, want: number): number {
    const panel = panelOverBackdrop(palette);
    const text = parseHex(palette.text);
    for (let hundredths = Math.round(want * 100); hundredths > 0; hundredths--) {
        if (contrastOf(text, blendRgb(panel, White, hundredths / 100)) >= PanelMutedContrast) {
            return hundredths / 100;
        }
    }
    return 0;
}

// The colour muted (or secondary) text takes inside a frosted panel: the role's own colour moved toward the theme's
// text, by the least that keeps 4.5:1 on the panel's strongest lift (the selected row) over the worst backdrop. The
// palette keeps muted at the floor on its opaque surfaceHover, so on a lift, which is lighter, it falls short (4.0-4.4)
// unless it is raised a little; it stays dimmer than the text, so a row keeps its hierarchy. A role that already
// passes keeps its colour.
export function panelTextColor(palette: ThemePalette, role: "muted" | "secondary"): string {
    const lifted = blendRgb(panelOverBackdrop(palette), White, panelLift(palette, PanelSelectedLift));
    const base = parseHex(palette[role]);
    const text = parseHex(palette.text);
    for (let hundredths = 0; hundredths <= 100; hundredths += PanelAlphaStep) {
        const rgb = blendRgb(base, text, hundredths / 100).map(Math.round) as Rgb;
        if (contrastOf(rgb, lifted) >= PanelMutedContrast) {
            return colord({ r: rgb[0], g: rgb[1], b: rgb[2] }).toHex();
        }
    }
    return palette.text;
}

// The terminal's palette. Structurally assignable to xterm's ITheme; declared locally so the theme
// engine takes no dependency on @xterm/xterm. `background` is OPAQUE on purpose: xterm's own
// stylesheet paints .xterm-viewport #000, and the previous transparent-background behavior is what
// let that show through as a black seam inside a themed cockpit.
export interface TermPalette extends AnsiPalette {
    background: string;
    foreground: string;
    cursor: string;
    cursorAccent: string;
    selectionBackground: string;
}

export function deriveTermTheme(palette: ThemePalette, overrides: Partial<Record<OverrideRole, string>>): TermPalette {
    const p = { ...palette, ...overrides };
    return {
        background: p.bg,
        foreground: p.text,
        cursor: p.accent,
        cursorAccent: p.bg,
        selectionBackground: p.surfaceSelected,
        ...deriveAnsi(p),
    };
}

// Build the full --color-* override map from a base palette + user overrides. Only the themed "chrome"
// tokens are emitted; everything else keeps its @theme default.
export function buildThemeVars(
    palette: ThemePalette,
    overrides: Partial<Record<OverrideRole, string>>
): Record<string, string> {
    const p = { ...palette, ...overrides };
    const ansi = deriveAnsi(p);
    const claudeMark = p.claudeMark ?? CLAUDE_BRAND;
    return {
        // surfaces
        "--color-background": p.bg,
        "--color-surface": p.surface,
        "--color-surface-raised": p.surfaceRaised,
        "--color-surface-hover": p.surfaceHover,
        "--color-surface-selected": p.surfaceSelected,
        "--color-surface-code": p.code,
        "--color-panel": rgba(p.surfaceRaised, panelAlpha(p)),
        "--color-panel-hover": `rgba(255, 255, 255, ${panelLift(p, PanelHoverLift)})`,
        "--color-panel-selected": `rgba(255, 255, 255, ${panelLift(p, PanelSelectedLift)})`,
        "--color-panel-muted": panelTextColor(p, "muted"),
        "--color-panel-secondary": panelTextColor(p, "secondary"),
        "--color-modalbg": p.surfaceRaised,
        // text
        "--color-foreground": p.text,
        "--color-white": p.text,
        "--color-primary": p.text,
        "--color-secondary": p.secondary,
        "--color-muted": p.muted,
        "--color-ink-faint": p.inkFaint,
        // borders
        "--color-border": p.border,
        "--color-edge-mid": p.edgeMid,
        "--color-edge-strong": p.edgeStrong,
        "--color-edge-faint": p.edgeFaint,
        // accent + ramp
        "--color-accent": p.accent,
        "--color-unread": unreadColor(p),
        "--color-accent-400": p.accent,
        "--color-accenthover": lighten(p.accent, 0.14),
        "--color-accent-300": lighten(p.accent, 0.14),
        "--color-accent-soft": lighten(p.accent, 0.3),
        "--color-accent-200": lighten(p.accent, 0.3),
        "--color-accent-100": lighten(p.accent, 0.58),
        "--color-accent-50": lighten(p.accent, 0.8),
        "--color-accent-500": darken(p.accent, 0.18),
        "--color-accent-600": darken(p.accent, 0.34),
        "--color-accent-700": darken(p.accent, 0.48),
        "--color-accent-800": darken(p.accent, 0.62),
        "--color-accent-900": darken(p.accent, 0.72),
        "--color-accentbg": rgba(p.accent, 0.12),
        // status
        "--color-success": p.success,
        "--color-working": p.success,
        "--color-success-soft": lighten(p.success, 0.4),
        "--color-warning": p.warning,
        "--color-asking": p.warning,
        "--color-on-warning": darken(p.warning, 0.9),
        "--color-askingbg": rgba(p.warning, 0.12),
        "--color-error": p.error,
        "--color-errorbg": rgba(p.error, 0.14),
        // the Claude runtime mark — always emitted, so leaving a theme that tints it puts the clay back
        "--color-rt-claude": claudeMark,
        "--color-rt-claude-soft": rgba(claudeMark, 0.13),
        "--color-rt-claude-line": rgba(claudeMark, 0.34),
        // ANSI palette — same derivation the terminal uses (deriveTermTheme), so the CSS side and the
        // live xterm palette cannot drift. Names are lowercase to match the @theme declarations in
        // tailwindsetup.css, which these override.
        "--ansi-black": ansi.black,
        "--ansi-red": ansi.red,
        "--ansi-green": ansi.green,
        "--ansi-yellow": ansi.yellow,
        "--ansi-blue": ansi.blue,
        "--ansi-magenta": ansi.magenta,
        "--ansi-cyan": ansi.cyan,
        "--ansi-white": ansi.white,
        "--ansi-brightblack": ansi.brightBlack,
        "--ansi-brightred": ansi.brightRed,
        "--ansi-brightgreen": ansi.brightGreen,
        "--ansi-brightyellow": ansi.brightYellow,
        "--ansi-brightblue": ansi.brightBlue,
        "--ansi-brightmagenta": ansi.brightMagenta,
        "--ansi-brightcyan": ansi.brightCyan,
        "--ansi-brightwhite": ansi.brightWhite,
    };
}

// Write the computed vars onto a root element's inline style (highest specificity — beats the @theme
// :root rule). Kept tiny + injectable so it's unit-testable without a DOM.
export function applyThemeVars(root: HTMLElement, vars: Record<string, string>): void {
    for (const [k, v] of Object.entries(vars)) {
        root.style.setProperty(k, v);
    }
}
