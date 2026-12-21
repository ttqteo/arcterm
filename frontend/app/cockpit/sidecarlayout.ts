// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which of Sidecar's two layouts the window shows, and what the S and pin buttons ask of the host (spec
// 2026-11-13-sidecar-design.md, section 1a; spec 2026-12-17-sidecar-simple-design.md): the width that splits the full
// window ("wall") from the small form, and the two buttons' changes. Pure; the page and the title bar use it.

import type { SidecarForm } from "./sidecartypes";

/** From this window width (CSS px) the full window shows; narrower, the small form. */
export const SMALL_BREAK_PX = 1100;
/** A window this close to its screen's whole width (CSS px) fills it: maximized or full screen. */
export const FILL_SLACK_PX = 16;

export type SidecarLayout = "wall" | "small";

/**
 * The layout for a window `width` CSS px wide on a screen `screenWidth` CSS px wide (its available width; unknown:
 * width alone). No hysteresis: a drag across the line just switches. A window that fills its screen shows the wall
 * whatever its width: a 1920 px screen at 175% is 1097 CSS px, and a maximized or full-screen Sidecar there is the wall
 * the person put on that screen, not the small form.
 */
export function layoutFor(width: number, screenWidth?: number): SidecarLayout {
    if (width >= SMALL_BREAK_PX) {
        return "wall";
    }
    const fills = screenWidth != null && screenWidth > 0 && width >= screenWidth - FILL_SLACK_PX;
    return fills ? "wall" : "small";
}

// The Resources column of a wide wall (spec 2026-12-17-sidecar-simple-design.md, "Resources", the 2026-12-21 change;
// board Wall.dc.html under .superpowers/design/sidecar-machine/). It draws the Resources view's own parts at their own px
// sizes, scaled up as one by `zoom`, so the column takes a share of the window's width without a second set of sizes.

/** The column's width before its zoom (CSS px): the parts of the Resources view fit it at their own sizes. */
export const RESOURCES_COLUMN_BASE_PX = 560;
/** The share of the window's width the column takes. */
const RESOURCES_COLUMN_SHARE = 0.34;
/** The column's largest zoom: on an ultra-wide window it stops growing and the agents' list takes the rest. */
const RESOURCES_COLUMN_MAX_ZOOM = 1.6;
/** The full form's left side, in its root font size (`w-[28.25em]` in sidecardashboard.tsx). */
const WALL_LEFT_EM = 28.25;
/** The room the agents' list keeps beside the column, in the full form's root font size. */
const WALL_LIST_MIN_EM = 24;

/** The full form's root font size for a window (CSS px): `clamp(14px, min(1.25vw, 2vh), 40px)`, as the dashboard sets it. */
export function wallRootPx(width: number, height: number): number {
    return Math.min(40, Math.max(14, Math.min(width * 0.0125, height * 0.02)));
}

export interface ResourcesColumn {
    width: number; // CSS px, as drawn
    zoom: number; // the scale its parts are drawn at; never under 1
}

/**
 * The Resources column for a wall window `width` x `height` CSS px, or null where it does not fit: a third of the width,
 * drawn at a zoom of at least 1 (so from about 1650 px wide), and only while the agents' list keeps its room beside the
 * left side. Callers pass only the wall's size: the small form never shows it.
 */
export function resourcesColumnFor(width: number, height: number): ResourcesColumn | null {
    const zoom = Math.min(RESOURCES_COLUMN_MAX_ZOOM, (width * RESOURCES_COLUMN_SHARE) / RESOURCES_COLUMN_BASE_PX);
    if (!(zoom >= 1)) {
        return null;
    }
    const col = Math.round(RESOURCES_COLUMN_BASE_PX * zoom);
    const root = wallRootPx(width, height);
    if (width - col - WALL_LEFT_EM * root < WALL_LIST_MIN_EM * root) {
        return null;
    }
    return { width: col, zoom: Math.round(zoom * 1000) / 1000 };
}

/** What the page asks of the host's `sidecar_form`; a field left out changes nothing. */
export interface FormChange {
    small?: boolean;
    pinned?: boolean;
}

/** The S button: the other form (the host shrinks and pins, or puts the frame back and unpins). */
export function smallButtonChange(form: SidecarForm): FormChange {
    return { small: !form.small };
}

/** The pin button: the pin alone, whichever form the window is in. */
export function pinButtonChange(form: SidecarForm): FormChange {
    return { pinned: !form.pinned };
}
