// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// One inline style of an element animated by hand: a motion value animation that writes the style in its own updates.
// Never `animate(el, { … })` for styles a caller clears once its runs are over: that binds the element to a motion visual
// element, which writes every value it holds whenever one of them changes. A WAAPI run (opacity) that finishes after a JS
// one (a height spring) sets its value on finishing, which writes them all a frame later: after the caller had cleared
// them, so the height came back without the overflow clip that went with it. A Chat row stayed at the height it opened to
// and a judge card that grew past it was drawn over the reply under it (2026-12-08). This run writes only in its updates,
// the last one before `finished` resolves, and nothing after.

import { animate, type Transition } from "motion/react";

/** Animates `prop` (a CSS property name, as `style.setProperty` takes it) of el from `from` to `to`, in `unit` ("" for
 *  none). Returns the run (complete, stop, finished), as `animate` does. */
export function animateStyle(
    el: HTMLElement,
    prop: string,
    from: number,
    to: number,
    transition: Transition,
    unit = "px"
) {
    return animate(from, to, {
        ...(transition as object),
        onUpdate: (v: number) => el.style.setProperty(prop, unit === "" ? String(v) : `${v}${unit}`),
    });
}
