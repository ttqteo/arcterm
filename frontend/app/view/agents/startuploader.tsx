// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the Agent and Cockpit surfaces show while the roster is read for the first time (rosterLoadPhase "loading"),
// in the form Jarvis takes (Settings → Jarvis → Form), and a line saying arcterm is setting up. It replaced skeleton
// panes, which after a reinstall sat blank long enough to read as a hang.
// - Sprout: the pet the person picked running back and forth over a floor line, drawn at 12fps by a timer, not a CSS
//   animation, which would hold the page at display rate (pulse.ts).
// - Hologram: Jarvis's HUD a size up from its corner, built layer by layer (the core, then the rings from the inside out),
//   then swaying with pulses running in along its struts until the roster is read. While it shows, the corner hologram stands down
//   (hologramLoadersShownAtom). Float's small window keeps Sprout for the loader, and so does a GL failure. A worker
//   draws it where the webview can hand a canvas to one, so it keeps moving while the page is busy loading
//   (hologramloaderloop.ts); elsewhere the page draws it, as the corner's.
// With reduced motion either stands still. While Jarvis is hidden (pethide.ts) neither shows, only the line, so a hidden
// Jarvis makes no WebGL context even at launch.

import { globalStore } from "@/app/store/jotaiStore";
import {
    HOLOGRAM_COLOUR_TOKENS,
    LOADING_POSE,
    type LoaderWorkerReply,
    type LoaderWorkerRequest,
} from "@/app/view/jarvis/hologramloaderloop";
import { petForm } from "@/app/view/jarvis/hologrammodel";
import { useHologramCanvas } from "@/app/view/jarvis/hologramview";
import { petCharacter } from "@/app/view/jarvis/petcharacter";
import { jarvisHiddenAtom } from "@/app/view/jarvis/pethidestore";
import { PET_GRID, spriteFor } from "@/app/view/jarvis/petsprite";
import { hologramLoadersShownAtom, petCharacterAtom, petFormAtom } from "@/app/view/jarvis/petstore";
import { SproutSvg } from "@/app/view/jarvis/sproutsvg";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useChristmasDecor } from "./christmasstore";
import { floatModeAtom } from "./floatstore";
import { RUN_FRAME_MS, runFrame } from "./startuprun";

// a size up from the folded pet's 3px cells: it is the only thing on an otherwise empty screen
const CELL_PX = 4;
const PET_PX = PET_GRID * CELL_PX;
const TRACK_PX = 440;
// a size up from the corner's largest (132 px), for the same reason
const HOLOGRAM_PX = 176;

function useReducedMotion(): boolean {
    const [reduce, setReduce] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    useEffect(() => {
        const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
        const onChange = () => setReduce(mq.matches);
        mq.addEventListener("change", onChange);
        return () => mq.removeEventListener("change", onChange);
    }, []);
    return reduce;
}

function useElapsed(running: boolean): number {
    const [elapsed, setElapsed] = useState(0);
    useEffect(() => {
        if (!running) {
            return;
        }
        const start = performance.now();
        const timer = setInterval(() => setElapsed(performance.now() - start), RUN_FRAME_MS);
        return () => clearInterval(timer);
    }, [running]);
    return elapsed;
}

function RunningPet() {
    const character = petCharacter(useAtomValue(petCharacterAtom));
    const outfit = useChristmasDecor() ? "santa-hat" : null;
    const reduce = useReducedMotion();
    const elapsed = useElapsed(!reduce);
    const sprites = useMemo(
        () => ({
            walk1: spriteFor("walk1", [], outfit, character),
            walk2: spriteFor("walk2", [], outfit, character),
            stand: spriteFor("stand", [], outfit, character),
        }),
        [character, outfit]
    );
    const frame = runFrame(elapsed, TRACK_PX, PET_PX, CELL_PX);
    const x = reduce ? Math.round((TRACK_PX - PET_PX) / 2) : frame.x;
    const flip = !reduce && frame.facing === "left";
    return (
        <div className="relative" style={{ width: TRACK_PX, height: PET_PX }}>
            <div
                className="absolute bottom-0 left-0"
                style={{ transform: `translate(${x}px, ${reduce ? 0 : -frame.lift}px)${flip ? " scaleX(-1)" : ""}` }}
            >
                <SproutSvg sprite={reduce ? sprites.stand : sprites[frame.pose]} cellPx={CELL_PX} />
            </div>
            <div className="absolute inset-x-0 -bottom-[3px] h-px bg-edge-mid" />
        </div>
    );
}

// Whether the element is on screen: false under display:none (the Agent surface kept mounted while another shows)
function useShown(ref: RefObject<HTMLElement | null>): boolean {
    const [shown, setShown] = useState(false);
    useEffect(() => {
        const el = ref.current;
        if (el == null) {
            return;
        }
        const observer = new IntersectionObserver(([entry]) => setShown(entry.isIntersecting));
        observer.observe(el);
        return () => observer.disconnect();
    }, [ref]);
    return shown;
}

// The page is in sight: a worker has no document to ask.
function usePageVisible(): boolean {
    const [visible, setVisible] = useState(() => !document.hidden);
    useEffect(() => {
        const onChange = () => setVisible(!document.hidden);
        document.addEventListener("visibilitychange", onChange);
        return () => document.removeEventListener("visibilitychange", onChange);
    }, []);
    return visible;
}

/** Whether this webview can hand a canvas to a worker that draws WebGL on it. */
function canDrawInWorker(): boolean {
    return (
        typeof Worker !== "undefined" &&
        typeof OffscreenCanvas !== "undefined" &&
        typeof HTMLCanvasElement !== "undefined" &&
        typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function"
    );
}

// The worker and its canvas live as long as the canvas element: a canvas hands its drawing over once, so the worker is
// started from the ref, not from an effect a re-run would start twice.
function useLoaderWorker(shown: boolean, reduce: boolean, onFail: () => void) {
    const worker = useRef<Worker | null>(null);
    const live = useRef({ shown, reduce, onFail });
    live.current = { shown, reduce, onFail };
    const setCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
        if (canvas == null) {
            worker.current?.postMessage({ type: "dispose" } satisfies LoaderWorkerRequest);
            worker.current = null;
            return;
        }
        try {
            const w = new Worker(new URL("../jarvis/hologramloader.worker.ts", import.meta.url), { type: "module" });
            w.onmessage = (ev: MessageEvent<LoaderWorkerReply>) => {
                if (ev.data.type === "fail" && worker.current === w) {
                    live.current.onFail();
                }
            };
            w.onerror = () => {
                if (worker.current === w) {
                    live.current.onFail();
                }
            };
            const offscreen = canvas.transferControlToOffscreen();
            const rootStyle = getComputedStyle(document.documentElement);
            const colours: Record<string, string> = {};
            for (const name of HOLOGRAM_COLOUR_TOKENS) {
                colours[name] = rootStyle.getPropertyValue(name).trim();
            }
            const init: LoaderWorkerRequest = {
                type: "init",
                canvas: offscreen,
                sizePx: HOLOGRAM_PX,
                dpr: window.devicePixelRatio || 1,
                colours,
                shown: live.current.shown,
                reduce: live.current.reduce,
            };
            w.postMessage(init, [offscreen]);
            worker.current = w;
        } catch {
            // no worker, or the canvas could not be handed over: Sprout stands in, as for a GL failure
            live.current.onFail();
        }
    }, []);
    useEffect(() => {
        worker.current?.postMessage({ type: "state", shown, reduce } satisfies LoaderWorkerRequest);
    }, [shown, reduce]);
    return setCanvas;
}

function useLoaderShownCount(shown: boolean) {
    // counted only while on screen, so a loader under a hidden surface leaves the corner hologram alone
    useEffect(() => {
        if (!shown) {
            return;
        }
        globalStore.set(hologramLoadersShownAtom, (n) => n + 1);
        return () => globalStore.set(hologramLoadersShownAtom, (n) => Math.max(0, n - 1));
    }, [shown]);
}

// Drawn by a worker: it keeps its pace while the page reads the roster and renders the cockpit behind it.
function WorkerHologram({ onFail }: { onFail: () => void }) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const reduce = useReducedMotion();
    const shown = useShown(canvasRef);
    const pageVisible = usePageVisible();
    const setWorkerCanvas = useLoaderWorker(shown && pageVisible, reduce, onFail);
    useLoaderShownCount(shown);
    const setCanvas = useCallback(
        (el: HTMLCanvasElement | null) => {
            canvasRef.current = el;
            setWorkerCanvas(el);
        },
        [setWorkerCanvas]
    );
    return (
        <canvas
            ref={setCanvas}
            aria-hidden="true"
            data-startup-hologram="worker"
            className="block"
            style={{ width: HOLOGRAM_PX, height: HOLOGRAM_PX }}
        />
    );
}

function AssemblingHologram({ onFail }: { onFail: () => void }) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const reduce = useReducedMotion();
    const shown = useShown(canvasRef);
    // the loop runs only while the canvas is on screen (useHologramCanvas); `shown` counts the loader for the corner
    useHologramCanvas(canvasRef, { sizePx: HOLOGRAM_PX, pose: LOADING_POSE, reduce, onFail, assemble: true });
    useLoaderShownCount(shown);
    return (
        <canvas
            ref={canvasRef}
            aria-hidden="true"
            data-startup-hologram
            className="block"
            style={{ width: HOLOGRAM_PX, height: HOLOGRAM_PX }}
        />
    );
}

function LoaderFigure() {
    const form = petForm(useAtomValue(petFormAtom));
    const floating = useAtomValue(floatModeAtom);
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [form]);
    if (form === "hologram" && !floating && !failed) {
        const Hologram = canDrawInWorker() ? WorkerHologram : AssemblingHologram;
        return <Hologram onFail={() => setFailed(true)} />;
    }
    return <RunningPet />;
}

export function StartupLoader({ className }: { className?: string }) {
    const hidden = useAtomValue(jarvisHiddenAtom);
    return (
        <div
            role="status"
            aria-live="polite"
            className={cn("flex h-full w-full flex-col items-center justify-center gap-5 bg-background", className)}
        >
            {hidden ? null : <LoaderFigure />}
            <div className="flex flex-col items-center gap-1 text-center">
                <span className="text-[14px] font-semibold text-primary">Setting up arcterm</span>
                <span className="text-[12.5px] text-muted">Loading your agents and terminals, just a moment…</span>
            </div>
        </div>
    );
}
