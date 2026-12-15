// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The board pointers' marks over the canvas (boardpointers.ts): an outline on the shapes a hovered phrase in the Chat
// points at, a flash on the shapes a click just showed, and the marks on the shapes the drawer added or changed
// (boardmarks.ts): a blink, then a quieter outline with a "New" or "Changed" tag. Drawn over Excalidraw, never into the
// scene, so nothing is saved or undone; it follows every pan and pinch through the canvas's view store, as the part
// labels do, without re-rendering the canvas.

import { microFade, MOTION } from "@/app/element/motiontokens";
import { useAtomValue } from "jotai";
import { AnimatePresence, motion, MotionConfig, type Transition } from "motion/react";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { ShapeMark } from "./boardmarks";
import type { Viewport } from "./boardparts";
import { rectsBounds, shapeRects, type SceneRect } from "./boardpointers";
import { boardFlashAtom, boardGlowAtom, boardMarksAtom } from "./boardpointerstore";

interface ViewSource {
    subscribe: (fn: () => void) => () => void;
    get: () => Viewport | null;
}

type Elements = Parameters<typeof shapeRects>[0];

// how far the mark stands off the shape, in screen pixels
const PAD = 5;

// The one blink a click's flash and a set of marks both play: an accent box that pulses twice over 1.6 s and ends at
// nothing. Shared, so the two cannot drift apart.
const BLINK_CLASS = "absolute rounded-[8px] border-[3px] border-accent bg-accent/15";
const BLINK_ANIMATE = { opacity: [0, 1, 0.35, 1, 0] };
const BLINK_TRANSITION: Transition = { duration: 1.6, times: [0, 0.15, 0.45, 0.7, 1], ease: "easeInOut" };
// a blink cut short (a press clears the marks mid-blink) fades out instead of popping off
const BLINK_EXIT = { opacity: 0, transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid } };

// Read each time a set of marks arrives: motion's useReducedMotion reads it once, at mount, and MotionConfig's
// reducedMotion="user" keeps opacity animations, which the blink is made of.
function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function onView(r: SceneRect, vp: Viewport) {
    return {
        left: (r.x + vp.scrollX) * vp.zoom - PAD,
        top: (r.y + vp.scrollY) * vp.zoom - PAD,
        width: r.w * vp.zoom + PAD * 2,
        height: r.h * vp.zoom + PAD * 2,
    };
}

interface MarkBox {
    mark: ShapeMark;
    rect: SceneRect;
}

// Each mark's box on the board, around all its shapes that are still there; a mark with none left draws nothing. One
// pass over the scene for every mark, as this runs on each frame of a pan.
function markBoxes(elements: Elements, marks: readonly ShapeMark[]): MarkBox[] {
    const ids = marks.flatMap((m) => m.ids);
    const byId = new Map<string, SceneRect>(shapeRects(elements, ids).map((r) => [r.id, r]));
    const out: MarkBox[] = [];
    for (const mark of marks) {
        const b = rectsBounds(mark.ids.flatMap((id) => byId.get(id) ?? []));
        if (b != null) {
            out.push({ mark, rect: { id: mark.key, x: b.minX, y: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY } });
        }
    }
    return out;
}

export function PointerGlow({
    boardId,
    views,
    elements,
    onFlashDone,
}: {
    boardId: string;
    views: ViewSource;
    elements: () => Elements;
    onFlashDone: (ts: number) => void;
}) {
    const vp = useSyncExternalStore(views.subscribe, views.get);
    const glow = useAtomValue(boardGlowAtom(boardId));
    const flash = useAtomValue(boardFlashAtom(boardId));
    const marks = useAtomValue(boardMarksAtom(boardId));
    // the set of marks whose blink has ended: its outlines and tags fade in as it does
    const [blinked, setBlinked] = useState<number | null>(null);
    const marksTs = marks?.ts ?? null;
    const reduced = useMemo(() => marksTs != null && prefersReducedMotion(), [marksTs]);
    if (vp == null) {
        return null;
    }
    const lit = glow.length > 0 ? shapeRects(elements(), glow) : [];
    const flashed = flash != null ? shapeRects(elements(), flash.ids) : [];
    const boxes = marks != null ? markBoxes(elements(), marks.marks) : [];
    // under reduced motion there is no blink, and the outlines and tags show at once
    const settled = marks != null && (reduced || blinked === marks.ts);
    return (
        <MotionConfig reducedMotion="user">
            <div data-board-pointer-layer className="pointer-events-none absolute inset-0 z-[5]">
                <AnimatePresence>
                    {lit.map((r) => (
                        <motion.div
                            key={`glow-${r.id}`}
                            data-board-pointer-glow={r.id}
                            aria-hidden
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: MOTION.durMicro }}
                            className="absolute rounded-[8px] border-2 border-accent bg-accent/10"
                            style={onView(r, vp)}
                        />
                    ))}
                </AnimatePresence>
                {flash != null
                    ? flashed.map((r, i) => (
                          <motion.div
                              key={`flash-${flash.ts}-${r.id}`}
                              data-board-pointer-flash={r.id}
                              aria-hidden
                              initial={{ opacity: 0 }}
                              animate={BLINK_ANIMATE}
                              transition={BLINK_TRANSITION}
                              // one of them reports the end, so the flash goes once
                              onAnimationComplete={i === 0 ? () => onFlashDone(flash.ts) : undefined}
                              className={BLINK_CLASS}
                              style={onView(r, vp)}
                          />
                      ))
                    : null}
                {/* The marks: a blink, then outlines (and the tags on them) that fade in as it ends and out when the
                    set clears. A new ts is a new set, which blinks again. */}
                <AnimatePresence>
                    {marks != null && !reduced && !settled
                        ? boxes.map(({ mark, rect }) => (
                              <motion.div
                                  key={`mark-blink-${marks.ts}-${mark.key}`}
                                  data-board-mark-blink={mark.key}
                                  aria-hidden
                                  initial={{ opacity: 0 }}
                                  animate={BLINK_ANIMATE}
                                  transition={BLINK_TRANSITION}
                                  exit={BLINK_EXIT}
                                  // they all end together: the first to say so settles the set, the rest set the same
                                  onAnimationComplete={() => setBlinked(marks.ts)}
                                  className={BLINK_CLASS}
                                  style={onView(rect, vp)}
                              />
                          ))
                        : null}
                </AnimatePresence>
                <AnimatePresence>
                    {marks != null && settled
                        ? boxes.map(({ mark, rect }) => (
                              <motion.div
                                  key={`mark-${marks.ts}-${mark.key}`}
                                  data-board-mark={mark.key}
                                  aria-hidden
                                  variants={microFade}
                                  initial={reduced ? false : "initial"}
                                  animate="animate"
                                  exit="exit"
                                  className="absolute rounded-[8px] border-2 border-accent/70"
                                  style={onView(rect, vp)}
                              >
                                  {mark.tag != null ? (
                                      // in screen pixels, so it reads at any zoom; its bottom 2 px above the outline's
                                      // top-left corner (the box has a 2 px border, hence 4 px from its padding edge), and
                                      // a child of the outline, so it fades with it
                                      <span
                                          data-board-mark-tag={mark.key}
                                          className="absolute -left-[2px] bottom-[calc(100%+4px)] whitespace-nowrap rounded-[4px] bg-accent px-1.5 py-px text-[10.5px] font-semibold leading-[15px] text-background"
                                      >
                                          {mark.tag}
                                      </span>
                                  ) : null}
                              </motion.div>
                          ))
                        : null}
                </AnimatePresence>
            </div>
        </MotionConfig>
    );
}
