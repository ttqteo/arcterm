// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Jarvis as a hologram (Settings → Jarvis → Form): fixed in the window's bottom-right corner, where Sprout would walk
// the footer. What it shows is hologrammodel.ts's, its pixels hologramscene.ts's, loaded only once this mounts. It
// opens the same peek and carries the same bubble as Sprout; PetView decides which of the two is shown. The frame loop
// is useHologramCanvas, which the startup loader (startuploader.tsx) draws its own hologram with.

import { MOTION } from "@/app/element/motiontokens";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { attentionAtom, cockpitWaitingCount, splitAttention } from "@/app/view/agents/attentionstore";
import { channelMessagesAtom } from "@/app/view/agents/channelsstore";
import { answeredAskIdsAcross } from "@/app/view/agents/jarvisderive";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { motion, type TargetAndTransition, type Transition } from "motion/react";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import {
    easeMix,
    HOLOGRAM_AMBIENT_FPS,
    hologramFps,
    hologramPace,
    hologramWaitMs,
    stepMix,
    type HologramPose,
} from "./hologrammodel";
import type { HologramScene, HudFrame } from "./hologramscene";
import { closePeek } from "./peekstore";

// Reduced motion holds the forms at this moment rather than at 0, where every ring starts aligned
const STILL_T = 12;

// Shown (a mount, or back from a hide) the projection switches on: a thin bright line opens out sideways, then up into
// the form, the glare settling as it does. Hidden it powers down the other way: the form draws into a line that flares,
// then shrinks to a point and goes. The sharp ease-in of the exit is the snap of a projector switched off.
const POWERED_OFF: TargetAndTransition = {
    opacity: 0,
    scaleX: 0.12,
    scaleY: 0.03,
    filter: "blur(4px) brightness(2.4)",
};
const POWER_ON: Transition = {
    opacity: { duration: 0.3 },
    scaleX: { duration: 0.24, ease: MOTION.easeFluid },
    scaleY: { delay: 0.18, duration: MOTION.durMacro, ease: MOTION.easeFluid },
    filter: { delay: 0.18, duration: 0.5, ease: MOTION.easeFluid },
};
const SNAP: [number, number, number, number] = [0.4, 0, 1, 1];
const POWER_DOWN: TargetAndTransition = {
    opacity: 0,
    scaleX: 0,
    scaleY: 0.03,
    filter: "blur(3px) brightness(2.4)",
    transition: {
        scaleY: { duration: 0.2, ease: SNAP },
        filter: { duration: 0.2 },
        scaleX: { delay: 0.17, duration: 0.18, ease: SNAP },
        opacity: { delay: 0.28, duration: 0.08 },
    },
};

/** The agents asking you something, as the Cockpit's badge counts them. Only a question turns the hologram to the
 * sphere: gates, runs to land and the rest of Jarvis's queue leave it on the HUD. */
export function useAskingCount(model: AgentsViewModel): number {
    const attention = useAtomValue(attentionAtom);
    const agents = useAtomValue(model.agentsAtom);
    const messages = useAtomValue(channelMessagesAtom);
    return useMemo(() => {
        const answered = answeredAskIdsAcross(Object.values(messages));
        return cockpitWaitingCount(splitAttention(attention).cockpit, agents, answered);
    }, [attention, agents, messages]);
}

function hudFrame(pose: HologramPose, still: boolean): HudFrame {
    return { activity: pose.activity, speaking: pose.speaking, quiet: pose.quiet, still };
}

export interface HologramCanvasInputs {
    sizePx: number;
    pose: HologramPose;
    reduce: boolean;
    // no GL context, or it was lost: the caller shows Sprout instead of an empty space
    onFail: () => void;
    // false while the canvas is not on screen (a surface kept mounted under display:none): no scene is built and
    // nothing draws until it is
    shown?: boolean;
    // build the HUD part by part from the first frame (hologramscene.ts) instead of showing it whole
    assemble?: boolean;
    // false when the person is not looking at it (another surface than Jarvis, or the window without focus): it then
    // draws at hologramPace's slower pace. Default true, the full rate.
    watched?: boolean;
}

// The size and `assemble` are read once, when the scene is built: a caller keys its canvas by the size, so a new size is
// a new canvas. The loop starts once per mount and reads the rest through a ref, so a pose change never rebuilds the GL
// context.
export function useHologramCanvas(canvasRef: RefObject<HTMLCanvasElement | null>, inputs: HologramCanvasInputs) {
    const live = useRef(inputs);
    live.current = inputs;

    useEffect(() => {
        let disposed = false;
        let mod: typeof import("./hologramscene") | null = null;
        let scene: HologramScene | null = null;
        let raf = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let t = 0;
        let lastDraw = -Infinity;
        let mix: number = live.current.pose.sphere;
        let stillKey = "";
        const fail = () => {
            if (!disposed) {
                live.current.onFail();
            }
        };
        // the next frame, after a sleep (hologrammodel.ts hologramWaitMs): never one at every refresh
        const next = (waitMs: number) => {
            if (waitMs <= 0) {
                raf = requestAnimationFrame(frame);
                return;
            }
            timer = setTimeout(() => {
                timer = undefined;
                raf = requestAnimationFrame(frame);
            }, waitMs);
        };
        const frame = (now: number) => {
            const { pose: p, reduce: still, shown = true } = live.current;
            const canvas = canvasRef.current;
            if (document.hidden || mod == null || canvas == null || !shown) {
                lastDraw = now;
                // a still frame is drawn again when it shows again
                stillKey = "";
                next(hologramWaitMs("off", 0, 0));
                return;
            }
            if (scene == null) {
                // the declaration is live, so a theme picked since still reads through on the next mount
                const rootStyle = getComputedStyle(document.documentElement);
                const colours = mod.readHologramColours((name) => rootStyle.getPropertyValue(name).trim());
                scene = mod.HologramScene.create(canvas, live.current.sizePx, colours, fail, live.current.assemble);
                if (scene == null) {
                    fail();
                    return;
                }
            }
            if (still) {
                // no motion: the form the pose asks for, drawn once per change
                mix = p.sphere;
                // the still HUD dims when quiet, so a change of either draws it again
                const key = `${p.sphere}|${p.quiet}`;
                if (key !== stillKey) {
                    stillKey = key;
                    scene.draw(STILL_T, hudFrame(p, true), mix);
                }
                next(hologramWaitMs("still", 0, 0));
                return;
            }
            const pace = hologramPace(p, mix, live.current.watched ?? true);
            if (pace === "frozen") {
                // held where it stands, not snapped to STILL_T: a switch off Jarvis must not make it jump. The clock
                // follows, so it moves on from here, not from a 100 ms step, when it draws again.
                lastDraw = now;
                const key = `frozen|${p.sphere}|${p.quiet}`;
                if (key !== stillKey) {
                    stillKey = key;
                    scene.draw(t, hudFrame(p, false), easeMix(mix));
                }
                next(hologramWaitMs("still", 0, 0));
                return;
            }
            stillKey = "";
            const fps = pace === "full" ? hologramFps(p, mix) : HOLOGRAM_AMBIENT_FPS;
            const dt = now - lastDraw;
            if (dt < 1000 / fps - 1) {
                // woken a refresh early: the next one is the draw's
                next(0);
                return;
            }
            lastDraw = now;
            const step = Math.min(dt, 1000 / HOLOGRAM_AMBIENT_FPS + 25);
            t += step / 1000;
            mix = stepMix(mix, p.sphere, step);
            scene.draw(t, hudFrame(p, false), easeMix(mix));
            next(hologramWaitMs("moving", pace === "full" ? hologramFps(p, mix) : HOLOGRAM_AMBIENT_FPS, 0));
        };
        import("./hologramscene")
            .then((loaded) => {
                if (disposed) {
                    return;
                }
                mod = loaded;
                raf = requestAnimationFrame(frame);
            })
            .catch(fail);
        return () => {
            disposed = true;
            cancelAnimationFrame(raf);
            clearTimeout(timer);
            scene?.dispose();
        };
    }, []);
}

// The size is read once, when the scene is built: PetView keys this view by it, so a new size is a new canvas. Inline
// (Float), it sits in the box it is drawn into, the ledge's Jarvis slot, instead of in the window's bottom-right corner.
export function HologramView({
    sizePx,
    inline = false,
    pose,
    unread,
    peekOpen,
    reduce,
    watched,
    setAnchor,
    openPeek,
    onFail,
}: {
    sizePx: number;
    inline?: boolean;
    pose: HologramPose;
    unread: boolean;
    peekOpen: boolean;
    reduce: boolean;
    // the person is looking at it: the Jarvis surface, in a window with focus (HologramCanvasInputs.watched)
    watched: boolean;
    setAnchor: (el: HTMLDivElement | null) => void;
    openPeek: () => void;
    // no GL context, or it was lost: PetView shows Sprout instead of an empty corner
    onFail: () => void;
}) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    useHologramCanvas(canvasRef, { sizePx, pose, reduce, watched, onFail });

    return (
        <motion.div
            ref={setAnchor}
            data-pet-hologram
            role="button"
            tabIndex={0}
            // the name Sprout carries (petview.tsx): the CDP harness and a screen reader find Jarvis by it
            aria-label="Jarvis condition"
            onClick={() => (peekOpen ? closePeek() : openPeek())}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openPeek();
                }
            }}
            initial={reduce ? false : POWERED_OFF}
            animate={{ opacity: pose.quiet ? 0.4 : 1, scaleX: 1, scaleY: 1, filter: "blur(0px) brightness(1)" }}
            exit={reduce ? { opacity: 0, transition: { duration: 0 } } : POWER_DOWN}
            whileHover={{ opacity: 1 }}
            whileFocus={{ opacity: 1 }}
            transition={reduce ? { duration: 0 } : POWER_ON}
            // round, so the corner of the terminal outside the form still takes clicks. In the corner the bottom is
            // HOLOGRAM_BOTTOM_PX: the toast stack stands above the form from it (toastStackBottom)
            className={cn(
                "cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent",
                inline ? "relative block" : "fixed bottom-[40px] right-[18px] z-[60]"
            )}
            style={{ width: sizePx, height: sizePx }}
        >
            <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />
            {/* the unread marker: a kind of thing happened, never how many; on the form's rim at every size */}
            {unread ? (
                <span
                    className="pointer-events-none absolute h-[9px] w-[9px] rounded-full border border-background bg-accent"
                    style={{ right: Math.round(sizePx * 0.14), top: Math.round(sizePx * 0.14) }}
                />
            ) : null}
        </motion.div>
    );
}
