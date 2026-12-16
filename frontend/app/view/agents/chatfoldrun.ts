// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What touches the elements of a folded turn's members as their fold closes or opens (chatconversation.tsx Arriving; the
// calm spec's decision 10, and 2026-12-16-chat-fold-follow-ups-design.md decisions 3-8). The members whose fold changed in
// one commit are collected as their effects run and handled together by the conversation (moveFolds), from one reading of
// the open layout. Which of them move is chatfoldmotion.ts's choice, the numbers of one member's motion its span.

import { MOTION } from "@/app/element/motiontokens";
import { trackRun } from "@/app/element/pagehidden";
import { animateStyle } from "@/app/element/stylerun";
import { foldChoices, foldFrom, foldSpan, type FoldBox, type FoldFrom, type FoldView } from "./chatfoldmotion";

// the temporary inline styles a member's motion writes, all taken off when it ends
const MOTION_STYLES = ["height", "margin-top", "opacity", "overflow"];

/** A member of a folded turn (the part wrapper or row Arriving draws) in motion, or waiting hidden for the movers. */
export interface FoldRun {
    // the motion ended, by itself or because it was stopped: the member is at rest, so a press starts from rest and not
    // from where this run left off. A member that waits has no motion, so its hold is `over` from the start
    over: boolean;
    // takes the motion off at once and leaves the member as it is (the next one decides its display); a waiting member
    // is let go, and never drawn by the release
    stop: () => void;
}

/** A member whose fold changed in a commit, as its Arriving hands it to the conversation: `run` is the Arriving's own ref,
 *  holding the run an earlier commit left on it and taking the one this commit gives it. */
export interface FoldMember {
    el: HTMLElement;
    shut: boolean;
    gap: number;
    run: { current: FoldRun | null };
}

// Where the member is now, mid-motion (foldFrom reads it only while the run is still going)
function readFoldFrom(el: HTMLElement): FoldFrom {
    const style = getComputedStyle(el);
    const opacity = Number(style.opacity);
    const margin = parseFloat(style.marginTop);
    return {
        height: el.getBoundingClientRect().height,
        opacity: Number.isFinite(opacity) ? opacity : 1,
        margin: Number.isFinite(margin) ? margin : 0,
    };
}

// The movers of one commit and the members that wait for them: the last mover to be over draws the waiting ones, at once
interface Release {
    movers: number;
    waiting: Set<HTMLElement>;
}

function moverOver(release: Release): void {
    release.movers--;
    if (release.movers > 0) {
        return;
    }
    for (const el of release.waiting) {
        el.style.display = "";
    }
    release.waiting.clear();
}

// One member of a folded turn closing (`shut`) or opening, on the same spring and micro ease as a row arriving (Arriving):
// its height, its gap (a negative margin) and its opacity, then display: none once it is closed. The member is drawn, and
// `full` is its height in the open layout, read by moveFolds with every member of the commit; whether it moves at all was
// decided there from that reading (chatfoldmotion.ts foldChoices: only a member near the view springs, never one that a
// write to the member before it had left at the line's own place). `from` is where an earlier run was cut short, and it
// goes on from there. A tall member moves only over its last ARRIVAL_CAP_PX, as one arriving does, and the rest is there,
// or gone, at once: it opens from its rest height (arrivalFrom) and closes from at most ARRIVAL_CAP_PX down to nothing
// (chatfoldmotion.ts), as reviewlistview.tsx's FoldBody does, so it never ends a closing at a height that leaves a blank
// gap until display: none. `over` is called once, when the run is over: it ended or it was stopped (motion's stop() never
// settles `finished`, so that alone would never tell).
function moveFold(
    el: HTMLElement,
    shut: boolean,
    gap: number,
    full: number,
    from: FoldFrom | null,
    over: () => void
): FoldRun {
    const { height, margin, opacity } = foldSpan({ shut, full, gap, from });
    el.style.overflow = "hidden";
    el.style.height = `${height[0]}px`;
    el.style.marginTop = `${margin[0]}px`;
    el.style.opacity = String(opacity[0]);
    const runs = [
        trackRun(animateStyle(el, "height", height[0], height[1], MOTION.spring)),
        trackRun(animateStyle(el, "margin-top", margin[0], margin[1], MOTION.spring)),
        trackRun(
            animateStyle(
                el,
                "opacity",
                opacity[0],
                opacity[1],
                { duration: MOTION.durMicro, ease: MOTION.easeFluid },
                ""
            )
        ),
    ];
    const clear = () => {
        for (const prop of MOTION_STYLES) {
            el.style.removeProperty(prop);
        }
    };
    const run: FoldRun = {
        over: false,
        stop: () => {
            for (const r of runs) {
                r.stop();
            }
            if (!run.over) {
                run.over = true;
                clear();
                over();
            }
        },
    };
    // all three are over before the styles go: a spring still running would write its value back after them
    const end = () => {
        if (!run.over) {
            run.over = true;
            if (shut) {
                el.style.display = "none";
            }
            clear();
            over();
        }
    };
    void Promise.all(runs.map((r) => r.finished)).then(end, end);
    return run;
}

// A member hidden until the movers of its commit are over. It counts as over for foldFrom (nothing moves on it) and stopping
// it, a press that takes it over or its unmount, lets it go: the release no longer draws it.
function waitFold(el: HTMLElement, release: Release): FoldRun {
    el.style.display = "none";
    release.waiting.add(el);
    return { over: true, stop: () => void release.waiting.delete(el) };
}

/**
 * Handles the members whose fold changed in one commit, together and once (the spec's decision 3), from one reading of the
 * open layout, so a fold of a hundred members costs one layout and each member's choice sees the layout it will end in
 * (a member measured after the one before it had been set to height 0 read as in view, and every one of them sprang):
 *   1. read where each member in motion is, and whether each is drawn, before anything is written;
 *   2. stop the runs in motion and draw every member (one the closing left hidden stays so), the waiting ones first: a
 *      press that reverses a fold takes them over, and stopping a mover before them would let its release draw them;
 *   3. measure them all, and the view (`readView`, with every member drawn: a scroller that follows its tail reads its
 *      content height then);
 *   4. choose per member (foldChoices) and write: the movers start, the ones that wait are hidden until the last mover is
 *      over (stopped or ended), the others are drawn, or hidden, at once.
 * Hands each member's new run back through its `run` ref. Reads no layout for an empty list.
 */
export function moveFolds(members: readonly FoldMember[], readView: () => FoldView): void {
    if (members.length === 0) {
        return;
    }
    const was = members.map((m) => ({
        from: foldFrom(m.run.current, () => readFoldFrom(m.el)),
        drawn: m.el.style.display !== "none",
    }));
    // a run that is over holds no motion: a waiting hold, or one that ended by itself
    // a run that is over holds no motion: a waiting hold, or one that ended by itself
    for (const m of members) {
        if (m.run.current?.over) {
            m.run.current.stop();
        }
    }
    members.forEach((m, i) => {
        m.run.current?.stop();
        m.run.current = null;
        if (!m.shut || was[i].drawn) {
            m.el.style.display = "";
        }
    });
    const view = readView();
    const boxes = members.map((m, i): FoldBox => {
        const stays = m.shut && !was[i].drawn;
        const box = stays ? { top: 0, bottom: 0 } : m.el.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, shut: m.shut, drawn: was[i].drawn };
    });
    const choices = foldChoices(boxes, view);
    const release: Release = { movers: choices.filter((c) => c === "move").length, waiting: new Set() };
    members.forEach((m, i) => {
        if (choices[i] === "move") {
            m.run.current = moveFold(m.el, m.shut, m.gap, boxes[i].bottom - boxes[i].top, was[i].from, () =>
                moverOver(release)
            );
        } else if (choices[i] === "wait") {
            m.run.current = waitFold(m.el, release);
        } else {
            m.el.style.display = m.shut ? "none" : "";
        }
    });
}
