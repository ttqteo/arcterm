// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The hologram form of Jarvis (Settings → Jarvis → Form): what it shows and how fast it draws. Pure; the pixels are
// hologramscene.ts's and the corner it sits in is hologramview.tsx's.
//
// One form, the HUD (hologramhud.ts, the kaeltran16 fork's avatar). While an agent asks you something it dims, turns
// away and carries a marker in the asking colour on its rim. Gates, escalations and runs to land put nothing on it:
// they wait in Jarvis's queue and badge. While agents work the HUD breathes faster and pulses run in along its struts;
// when Jarvis speaks it turns square-on and sweeps.

import { activityLevel } from "./hologramhud";

export type PetForm = "sprout" | "hologram";

export const DEFAULT_PET_FORM: PetForm = "hologram";

// "sprout" is the stored value from before the characters; the form is any of them, so it reads Character
export const PET_FORM_NAME: Record<PetForm, string> = {
    sprout: "Character",
    hologram: "Hologram",
};

/** The form a window starts on before one is picked: Sprout where WebGL draws on the CPU (glprobe.ts), since the
 *  hologram took 2 to 3 cores there. */
export function defaultPetForm(softwareGl: boolean): PetForm {
    return softwareGl ? "sprout" : DEFAULT_PET_FORM;
}

/** A stored choice, or the hologram (the default) for anything that is not one of the two (a hand-edited value). */
export function petForm(value: unknown): PetForm {
    return value === "sprout" || value === "hologram" ? value : DEFAULT_PET_FORM;
}

// How big the hologram draws (Settings → Jarvis & Office → Hologram size). L is the study's corner size.
export type HologramSize = "s" | "m" | "l";

export const DEFAULT_HOLOGRAM_SIZE: HologramSize = "l";

export const HOLOGRAM_SIZE_PX: Record<HologramSize, number> = { s: 80, m: 104, l: 132 };

// How far the hologram sits above the window's bottom edge (hologramview.tsx, bottom-[40px])
export const HOLOGRAM_BOTTOM_PX = 40;
// The toast stack's bottom edge in the corner (notificationtoasts.tsx, the bottom-4 it had) and its gap over the hologram
const TOAST_EDGE_PX = 16;
const TOAST_GAP_PX = 8;

/**
 * Where the toast stack's bottom edge sits: in the corner, or, while the hologram of that size draws there, just above
 * it. The hologram never steps aside as Sprout does (data-pet-avoid), so the stack does instead.
 */
export function toastStackBottom(hologramPx: number | null): number {
    return hologramPx == null ? TOAST_EDGE_PX : HOLOGRAM_BOTTOM_PX + hologramPx + TOAST_GAP_PX;
}

/**
 * The room a scroll pane that ends at the window's foot keeps under its last row, so the row can be scrolled up clear of
 * the corner hologram: nothing while no hologram draws there, else the hologram's height and the gap it floats above the
 * foot. The hologram is a button that opens Jarvis's peek and takes any press in that corner, so a row left under it at
 * the end of the pane (an edit box's switch, say) could not be pressed at any scroll position.
 */
export function scrollRoomAboveHologram(hologramPx: number | null): number {
    return hologramPx == null ? 0 : HOLOGRAM_BOTTOM_PX + hologramPx;
}

/**
 * Whether Jarvis's peek drops down from the window's top right instead of rising from Jarvis: while Jarvis is the
 * hologram in the window's corner, shown or hidden. Risen from the corner, the panel stood at the window's foot, under
 * where the eye was; docked (a board on screen), in Float or in the office, the peek keeps its place by the button.
 */
export function peekFromTop(s: { hologram: boolean; floating: boolean; inOffice: boolean; docked: boolean }): boolean {
    return s.hologram && !s.floating && !s.inOffice && !s.docked;
}

export const HOLOGRAM_SIZE_NAME: Record<HologramSize, string> = { s: "S", m: "M", l: "L" };

/** A stored choice, or L for anything that is not one of the three. */
export function hologramSize(value: unknown): HologramSize {
    return value === "s" || value === "m" || value === "l" ? value : DEFAULT_HOLOGRAM_SIZE;
}

export interface HologramInputs {
    // agents asking you something (hologramview's useAskingCount)
    asking: number;
    // agents working (useWorkingCount)
    working: number;
    // a bubble is up
    speaking: boolean;
    peekOpen: boolean;
}

export interface HologramPose {
    // 1 while an agent asks you something: the target the marker's fade eases toward
    asking: 0 | 1;
    // agents work or Jarvis speaks: the form moves, so it draws at the live rate
    busy: boolean;
    // 0..1 load from the working count (hologramhud activityLevel)
    activity: number;
    // a bubble is up
    speaking: boolean;
    // faint: it sits over the corner of whatever is on screen, so it stays faint while agents work or ask (the form
    // and its motion say that) and is solid only under the pointer (hologramview) or while its peek is open
    quiet: boolean;
}

export function hologramPose(i: HologramInputs): HologramPose {
    const asking = i.asking > 0;
    const busy = i.working > 0 || i.speaking;
    return {
        asking: asking ? 1 : 0,
        busy,
        activity: activityLevel(i.working),
        speaking: i.speaking,
        quiet: !i.peekOpen,
    };
}

// How long the asking marker takes to come up or go, in ms: the body dims and turns as it does
export const HOLOGRAM_FADE_MS = 450;

/** One step of the marker's fade from `mix` toward `target`, linear, never past it. */
export function stepMix(mix: number, target: number, dtMs: number, fadeMs = HOLOGRAM_FADE_MS): number {
    const step = fadeMs <= 0 ? 1 : Math.max(0, dtMs) / fadeMs;
    if (mix < target) {
        return Math.min(target, mix + step);
    }
    return Math.max(target, mix - step);
}

/** The ease applied to the linear mix before the HUD reads it as its attention. */
export function easeMix(mix: number): number {
    const m = Math.min(1, Math.max(0, mix));
    return m * m * (3 - 2 * m);
}

// The startup loader (startuploader.tsx) builds the HUD before it turns: the core lights first, then the front ring,
// the blades, the struts and the outer ring (hologramhud HUD_PARTS), each fading and growing into place. Seconds on the scene's clock, which starts at its first frame.
export const ASSEMBLE_START_S = 0.1;
export const ASSEMBLE_STAGGER_S = 0.2;
export const ASSEMBLE_PART_S = 0.5;
// the HUD's layers (hologramhud HUD_PARTS)
export const ASSEMBLE_PARTS = 5;
export const ASSEMBLE_DONE_S = ASSEMBLE_START_S + (ASSEMBLE_PARTS - 1) * ASSEMBLE_STAGGER_S + ASSEMBLE_PART_S;

/** How far part `part` (0 the core, 1 to 4 the layers from the inside out) is into its entrance `t` seconds in: 0 not
 * shown yet, 1 in place, eased out so it settles rather than stops. */
export function assembleReveal(t: number, part: number): number {
    const p = (t - ASSEMBLE_START_S - part * ASSEMBLE_STAGGER_S) / ASSEMBLE_PART_S;
    if (!(p > 0)) {
        return 0;
    }
    return p >= 1 ? 1 : 1 - (1 - p) ** 3;
}

// Reduced motion holds the forms at this moment rather than at 0, where every ring starts aligned
export const HOLOGRAM_STILL_T = 12;

// Frames a second: a calm HUD (a slow sway and breath) needs few, with the marker up or not; a HUD at work and the
// marker's fade need more
export const HOLOGRAM_IDLE_FPS = 15;
export const HOLOGRAM_LIVE_FPS = 30;

export function hologramFps(pose: HologramPose, mix: number): number {
    const fading = mix !== pose.asking;
    return fading || pose.busy ? HOLOGRAM_LIVE_FPS : HOLOGRAM_IDLE_FPS;
}

// Out of the Jarvis surface, or in a window without focus, the hologram sits in a corner the person is not looking at.
// Each frame it draws makes the page produce one, which restyles every CSS animation on screen: idle, the dev app's main
// thread was busy 227 ms a second with motion on against 126 under reduced motion (2026-12-01), the hologram the largest
// part of the app's own code on the stack. So there it keeps only what tells something: a slow pace while agents work,
// and nothing at all while none do. A question waiting needs no frames: the marker is a still shape, drawn once.
export const HOLOGRAM_AMBIENT_FPS = 8;

// "full": at hologramFps. "ambient": at HOLOGRAM_AMBIENT_FPS. "frozen": held on its last frame, drawn again only when the
// form or the faint state changes.
export type HologramPace = "full" | "ambient" | "frozen";

/** How fast the loop draws. The marker's fade and a bubble always draw at the full rate: a fade at 8 fps would stutter,
 *  and a bubble is Jarvis speaking. */
export function hologramPace(pose: HologramPose, mix: number, watched: boolean): HologramPace {
    if (watched || mix !== pose.asking || pose.speaking) {
        return "full";
    }
    return pose.busy ? "ambient" : "frozen";
}

// How long the draw loop sleeps before it asks for its next animation frame. Asking for one at every refresh, and
// skipping the draw in most of them, still made the page produce a frame each time (69 a second measured on a 75 Hz
// screen, 2026-11-30, on every surface since the hologram is window chrome), and every such frame restyles each CSS
// animation on screen. So the loop sleeps until a draw is due: while nothing can draw (the window or the canvas is out of
// sight, or motion is reduced and the still frame is drawn) it looks again every HOLOGRAM_POLL_MS, and between two
// draws it sleeps the rest of the frame, less HOLOGRAM_VSYNC_SLACK_MS so the animation frame it then asks for is the
// one the draw is due in, not the one after.
export const HOLOGRAM_POLL_MS = 100;
export const HOLOGRAM_VSYNC_SLACK_MS = 8;

export function hologramWaitMs(state: "off" | "still" | "moving", fps: number, sinceDrawMs: number): number {
    if (state !== "moving") {
        return HOLOGRAM_POLL_MS;
    }
    return Math.max(0, 1000 / fps - sinceDrawMs - HOLOGRAM_VSYNC_SLACK_MS);
}

// A lost WebGL context (a GPU reset, or Chromium dropping the oldest of too many contexts: every terminal's xterm holds
// one too) takes the hologram away. Sprout stands in, and the hologram comes back on a fresh canvas after
// HOLOGRAM_RETRY_MS, as a terminal's WebGL comes back. HOLOGRAM_MAX_FAILS failures inside HOLOGRAM_FAIL_WINDOW_MS stop
// the retries, so a GPU that keeps failing (or no WebGL at all) cannot loop: Sprout stays until the form is picked again.
export const HOLOGRAM_RETRY_MS = 5_000;
export const HOLOGRAM_MAX_FAILS = 3;
export const HOLOGRAM_FAIL_WINDOW_MS = 120_000;

/** Pure: after a failure at `now`, the failures still inside the window and whether to try the hologram again. */
export function hologramRetry(fails: readonly number[], now: number): { fails: number[]; retry: boolean } {
    const kept = [...fails.filter((t) => now - t < HOLOGRAM_FAIL_WINDOW_MS), now];
    return { fails: kept, retry: kept.length < HOLOGRAM_MAX_FAILS };
}
