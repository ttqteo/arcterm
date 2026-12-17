// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The two ends of the agent header's place in the app bar (barheader.ts holds the rules). The bar owns an empty slot, and
// the Agent surface draws its AgentHeader into it with a portal, so the header keeps its React parent and its handlers, as
// the Jarvis button does (appBarJarvisSlotAtom in petstore.ts). The surface writes what it drew in a layout effect, so the
// bar's grounds and line change in the frame the header does.

import { atom, type PrimitiveAtom } from "jotai";

/** The slot in the app bar the header is portaled into (`[data-bar-header-slot]`): set by the bar's ref, null before it is
 *  mounted and in Float, which has no app bar. */
export const barHeaderSlotAtom = atom<HTMLDivElement | null>(null) as PrimitiveAtom<HTMLDivElement | null>;

export interface BarScene {
    // the agent's header is in the bar (headerInBar)
    header: boolean;
    // the terminal's fullscreen with the terminal in the centre: the tree is not drawn (barSidebarPx)
    fullscreenAtRest: boolean;
}

export const NO_BAR_SCENE: BarScene = { header: false, fullscreenAtRest: false };

/** What the Agent surface draws that the bar's look depends on. Written by the surface in a layout effect (and reset when
 *  it unmounts), read by the bar, the rails' top line and the Christmas lights. */
export const barSceneAtom = atom<BarScene>(NO_BAR_SCENE) as PrimitiveAtom<BarScene>;

/** Whether a header is in the bar now: the rails below it draw a 1px line on top only then (else the bar's own line is
 *  there, and two would touch). */
export const headerInBarAtom = atom((get) => get(barSceneAtom).header);
