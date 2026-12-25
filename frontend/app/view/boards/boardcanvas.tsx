// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The open board: plain Excalidraw over the board file, in view mode (drags pan, nothing is drawn) unless the board's
// Edit switch is on (boardEditingAtom). It loads the file, autosaves your edits under the rev it read, and takes the
// drawer's answers live (registerLiveBoard), so an answer landing while you edit goes through updateScene instead of
// overwriting the file under you, and one Ctrl+Z takes the whole turn back (so does History's or the Chat card's Undo,
// which the same registration answers, boardundo.ts). Excalidraw's runtime is ~2 MB, so it loads
// (React.lazy) only when a canvas first shows. It fills its nearest positioned ancestor.
// A sun/moon in its top-right corner turns every board light or dark (boardThemeAtom).
//
// A board is a row of drawings, each an Excalidraw frame (boarddrawings.ts). The canvas publishes the row, the drawing in
// view and the selection's drawing (boardDrawingsAtom), eases to a drawing the row picks (boardPickAtom), and follows
// the newest drawing: a new one landing while it is the one in view is fitted, else marked unread. A drawing the drawer
// adds or changes stays unread (boardunreadstore.ts) until a canvas a person sees has it in view: one under a hidden
// surface or in a window without the focus marks a landing unread even when following, and reads nothing. A board
// drawn before drawings is wrapped in one "Earlier drawings" frame as it opens. The strip's Copy view, Export, Delete
// and Model frame call this canvas directly (boardcommands.ts).
//
// A shape linked to another (boardlinks.ts) lights its target while the pointer is on it or on its link icon; a press
// eases to the target's drawing and flashes the target, and Back (or Backspace) eases back to the view it left. A shape
// linked to another board ("board:<project>/<boardId>") opens that board instead (onOpenBoard).
//
// The shapes the drawer added or changed in a drawing you had not seen are marked once it is in view (boardmarks.ts, drawn
// by PointerGlow): on a drawing with new shapes waiting (boardnewshapes.ts), once the view has stood still on it for a
// moment; on a History press (boardMarkAskAtom), once the view is at rest on the turn's drawing, with that turn's shapes.
// A press, the wheel, a key or a pinch on the canvas, another drawing coming into view and the canvas closing end them;
// the canvas's own eases (a fit, a pick, a part) never do.
//
// An answer box (boardanswerbox.ts) takes the person's words: a double-click on it, in view or Edit mode, opens a field over
// it (boardanswerinput.tsx) and keeps Excalidraw's own text editor shut. Leaving the field puts the words in the box (measured,
// so the box grows to hold them), saves, and sends them to the board's agent when they are not the words last sent; a send
// that fails shows under the box until the next commit, and the words stay unsent.
//
// A dense drawing fitted to the canvas shows its text at 6 or 7px, so it reads one part at a time (boardparts.ts): while
// the text is too small to read, the part under the pointer shows a Read label, and a click on it (or → and ←, or the
// parts pager at the canvas's foot, boardpager.tsx) eases the view to that part at a size its text reads at; Esc goes
// back to the whole drawing. A zoom of your own leaves the part.

import { pushToast } from "@/app/cockpit/notificationstore";
import { MOTION } from "@/app/element/motiontokens";
import { cubicBezier } from "@/app/element/pulse";
import { atoms, getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { boardCanvasesShownAtom } from "@/app/view/jarvis/petstore";
import { arrayToBase64 } from "@/util/util";
import type { ExcalidrawElement, ExcalidrawFrameElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useAtom, useAtomValue } from "jotai";
import { Moon, Sun } from "lucide-react";
import {
    lazy,
    Suspense,
    useEffect,
    useRef,
    useState,
    useSyncExternalStore,
    type KeyboardEvent,
    type MouseEvent as ReactMouseEvent,
    type PointerEvent as ReactPointerEvent,
} from "react";
import { answerBoxAt, commitAnswer, markSent, partUnder, type AnswerSend } from "./boardanswerbox";
import { AnswerInput, type AnswerError } from "./boardanswerinput";
import "./boardcanvas.css";
import {
    drawingAfterDelete,
    drawingIds,
    exportFileName,
    modelFrameElements,
    registerBoardCommands,
    setDeleted,
    type ExportKind,
} from "./boardcommands";
import { seenWidth } from "./boardcover";
import {
    afterLanding,
    drawingInView,
    drawingShapes,
    drawingsOf,
    drawingToFit,
    drawingViewport,
    isFollowing,
    movedOffFit,
    rowState,
    stepDrawing,
    type Drawing,
    type FittedView,
    type ViewRect,
} from "./boarddrawings";
import { wrapEarlierIfDrawn } from "./boardearlier";
import { boardKey } from "./boardentries";
import { BoardBack } from "./boardhistory";
import { goAt, linkDrawing, linkGo, linkHoverAt, sceneAt, type BackSpot, type LinkGo } from "./boardlinks";
import { marksToShow, type ShapeMark } from "./boardmarks";
import {
    facesToLoad,
    NUNITO,
    parseBoardFile,
    serializeBoard,
    spreadGrown,
    withReadableFont,
    type BoardScene,
} from "./boardmodel";
import {
    clearNewShapes,
    hasNewShapes,
    keepLiveNewShapes,
    landNewShapes,
    readNewShapes,
    takeNewShapes,
} from "./boardnewshapes";
import {
    boardParts,
    lerpViewport,
    needsParts,
    partOnView,
    partViewport,
    READ_ZOOM,
    stepPart,
    viewToScene,
    type BoardPart,
    type PartElement,
    type Viewport,
} from "./boardparts";
import { PointerGlow } from "./boardpointerglow";
import { pointAwaits, pointerShapes, pointPlan, rectsBounds, shapeRects } from "./boardpointers";
import {
    boardFlashAtom,
    boardMarkAskAtom,
    boardMarksAtom,
    boardPointAtom,
    boardPointerShapesAtom,
    glowBoard,
    unglowBoard,
    type BoardMarkAsk,
    type BoardPoint,
} from "./boardpointerstore";
import { copyBoardView } from "./boardshot";
import {
    boardBackAtom,
    boardDrawingsAtom,
    boardEditingAtom,
    boardPickAtom,
    boardSelectedAtom,
    boardThemeAtom,
    boardViewportAtom,
    goBack,
    loadBoardConvert,
    pointExcalidrawAtLocalFonts,
    registerLiveBoard,
    rememberBack,
    type BoardViewport,
} from "./boardstore";
import { landingOf } from "./boardstyle";
import { undoTurn } from "./boardundo";
import { addUnread, clearUnread, keepLive, turnDrawings } from "./boardunread";
import { boardNewShapesAtom, updateBoardNewShapes, updateBoardUnread } from "./boardunreadstore";

const AUTOSAVE_MS = 500;
const SAVE_TRIES = 3;
// how long the view stands still on a drawing with new shapes waiting before they are marked (decision 7)
const MARKS_STILL_MS = 400;

type ExcalidrawModule = typeof import("@excalidraw/excalidraw");

// set when the lazy chunk has loaded; read only once a canvas is ready, which is after it
// how long refitText waits before each new try when the faces had not loaded: about half a minute in all
const REFIT_RETRY_MS = [2000, 4000, 8000, 16000];

let excalidraw: ExcalidrawModule | undefined;

const LazyExcalidraw = lazy(async () => {
    pointExcalidrawAtLocalFonts();
    const [mod] = await Promise.all([import("@excalidraw/excalidraw"), import("@excalidraw/excalidraw/index.css")]);
    excalidraw = mod;
    return { default: mod.Excalidraw };
});

export interface BoardCanvasProps {
    project: string;
    boardId: string;
    // the part being read (an index into the parts), null for the whole board; left out, the canvas keeps its own
    part?: number | null;
    onPart?: (part: number | null) => void;
    // the board's parts, again each time they change
    onParts?: (parts: BoardPart[]) => void;
    // a press on a shape linked to another board: its router address, "board:<project>/<boardId>"
    onOpenBoard?: (address: string) => void;
}

const easeFluid = cubicBezier(...MOTION.easeFluid);

function reducedMotion(): boolean {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

// the view as Excalidraw last reported it, for the part labels: a store of its own, so a pinch re-renders the labels
// and never the canvas
class ViewStore {
    vp: Viewport | null = null;
    private listeners = new Set<() => void>();
    set(vp: Viewport): void {
        if (this.vp?.zoom === vp.zoom && this.vp.scrollX === vp.scrollX && this.vp.scrollY === vp.scrollY) {
            return;
        }
        this.vp = vp;
        this.listeners.forEach((fn) => fn());
    }
    subscribe = (fn: () => void): (() => void) => {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    };
    get = (): Viewport | null => this.vp;
}

function partsKey(parts: readonly BoardPart[]): string {
    return parts
        .map((p) => [p.id, p.label, Math.round(p.x), Math.round(p.y), Math.round(p.w), Math.round(p.h)].join(":"))
        .join("|");
}

// changes when an element is added, removed or edited; Excalidraw bumps version on every edit
function elementsSig(elements: readonly ExcalidrawElement[]): string {
    let sum = 0;
    for (const el of elements) {
        sum += el.version;
    }
    return `${elements.length}:${sum}`;
}

function selectedIds(appState: AppState): string[] {
    return Object.entries(appState.selectedElementIds)
        .filter(([, on]) => on)
        .map(([id]) => id);
}

interface Deferred {
    promise: Promise<void>;
    resolve: () => void;
    reject: (e: unknown) => void;
}

function deferred(): Deferred {
    let resolve: () => void = () => {};
    let reject: (e: unknown) => void = () => {};
    const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    promise.catch(() => {});
    return { promise, resolve, reject };
}

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// one Excalidraw per board: it reads its initial scene once, so another board is a new canvas, not new props
export function BoardCanvas(props: BoardCanvasProps) {
    // while a board shows, Jarvis stands on the app bar rather than in the window's corner over the board (PetView)
    useEffect(() => {
        globalStore.set(boardCanvasesShownAtom, (n) => n + 1);
        return () => globalStore.set(boardCanvasesShownAtom, (n) => Math.max(0, n - 1));
    }, []);
    return <OpenBoard key={`${props.project}/${props.boardId}`} {...props} />;
}

function OpenBoard({ project, boardId, part: partProp, onPart, onParts, onOpenBoard }: BoardCanvasProps) {
    const [initial, setInitial] = useState<BoardScene | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [ready, setReady] = useState(false);
    const [theme, setTheme] = useAtom(boardThemeAtom);
    const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
    // the file as last read or saved: its arc record, appState and files ride along with Excalidraw's elements
    const sceneRef = useRef<BoardScene | null>(null);
    const revRef = useRef("");
    const sigRef = useRef("");
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // the next try of a refit whose faces had not loaded (refitText)
    const refitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const savingRef = useRef<Promise<void>>(Promise.resolve());
    const selectionRef = useRef("");
    // a shape is selected: Excalidraw's style panel is open in the top-left corner, where a part's Read label lands
    const [selecting, setSelecting] = useState(false);
    // settles once the scene is in Excalidraw; an answer that arrives before then waits for it
    const readyRef = useRef<Deferred | null>(null);
    // The Edit switch, shared by every view of the board: off, Excalidraw is in view mode (drags pan, nothing is drawn).
    const editing = useAtomValue(boardEditingAtom(boardId));
    const editingRef = useRef(editing);
    // the row this board's canvases publish: its drawing in view is on the root for the scenarios
    const row = useAtomValue(boardDrawingsAtom(boardId));
    // a pick in the drawings row; one made before this canvas opened is not for it
    const pick = useAtomValue(boardPickAtom(boardId));
    const seenPickRef = useRef(pick);
    // a click on a board pointer in a Chat beside it (boardpointers.ts). One made just before this canvas opened is
    // still for it: a click in a Chat whose board is not on screen brings the board up and the canvas mounts after it
    // (chatbubblestore.ts showBoardBesideChat). An older one is of an earlier visit and the canvas opens where it was left.
    const point = useAtomValue(boardPointAtom(boardId));
    const seenPointRef = useRef(pointAwaits(point, Date.now()) ? null : point);
    // the scene the pointers' shapes were last published from (boardPointerShapesAtom)
    const pointerSigRef = useRef("");
    // The marks on new shapes. The timer starts a drawing's waiting shapes once the view has stood still on it
    // (armMarks); the drawing and view it last stood at are marksViewRef, whose change starts the wait again. A History
    // press's request is held until the view is at rest on its drawing. marksTsRef is the set this canvas started, so a
    // canvas closing takes down only its own.
    const marksTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const marksViewRef = useRef("");
    const heldAskRef = useRef<BoardMarkAsk | null>(null);
    const marksTsRef = useRef<number | null>(null);
    // the wrapper, which Copy view reads Excalidraw's canvas from
    const rootRef = useRef<HTMLDivElement>(null);
    // How the board opens, set as the file loads: fitted to one whole drawing (drawingToFit: the newest, or the earlier
    // one it was left on), pending until the view has a size; one left at a view moved by hand, or with no drawing, opens
    // at that view.
    const fitOnOpenRef = useRef<string | null>(null);
    // The drawing the opening fitted and the canvas size it fitted at: kept fitted as the canvas resizes (the right panel
    // closing as the board comes on the stage widens it) until the person moves the view (a press, the wheel, a key, a
    // pick).
    const openFitRef = useRef<{ id: string; width: number; height: number } | null>(null);
    // the last fit to a drawing: while the view stands where it put it, that drawing is the one in view (drawingInView)
    const fittedRef = useRef<FittedView | null>(null);
    const startViewRef = useRef<BoardViewport | null>(null);
    // the first frame has placed the view where the board opens; until then a change publishes nothing
    const openedRef = useRef(false);
    // The file was changed on opening, so it is saved once refitted: opened in another face than it was saved in
    // (withReadableFont), or wrapped in an Earlier drawings frame (wrapEarlierIfDrawn).
    const changedOnOpenRef = useRef(false);
    // as of the last change that was not mid-ease: the drawing in view, and whether it is the newest
    const inViewRef = useRef<string | null>(null);
    const followingRef = useRef(true);
    // the answer box whose field is open, and the send that failed (boardanswerinput.tsx)
    const [answering, setAnswering] = useState<string | null>(null);
    const [answerError, setAnswerError] = useState<AnswerError | null>(null);
    const [parts, setParts] = useState<BoardPart[]>([]);
    const partsKeyRef = useRef("");
    // the canvas size the parts were last computed at: needsParts reads it, so a resize recomputes them (syncView)
    const partsSizeRef = useRef<{ width: number; height: number } | null>(null);
    const onPartsRef = useRef(onParts);
    onPartsRef.current = onParts;
    // controlled by the split's header; Library's canvas keeps its own
    const [ownPart, setOwnPart] = useState<number | null>(null);
    const part = onPart != null ? (partProp ?? null) : ownPart;
    const setPart = onPart ?? setOwnPart;
    const partRef = useRef(part);
    partRef.current = part;
    const views = useRef(new ViewStore()).current;
    // the zoom a part was opened at, and whether the view is easing there: a zoom of the person's own leaves the part
    const partZoomRef = useRef<number | null>(null);
    const easingRef = useRef<number | null>(null);
    // where the ease under way is going
    const easeToRef = useRef<Viewport | null>(null);
    // the part was left by a move of the view's own (a zoom of the person's, a fit to a drawing): the view stays where
    // that took it, no easing back to the whole drawing
    const leftByZoomRef = useRef(false);
    const prevPartRef = useRef<number | null>(null);

    const ref = { project, boardid: boardId };
    // the board's key in the unread store
    const unreadKey = boardKey({ project, boardId });
    const focused = useAtomValue(atoms.documentHasFocus);

    function current(): BoardScene {
        const api = apiRef.current;
        const scene = sceneRef.current;
        if (api == null || scene == null) {
            throw new Error("the board is not open");
        }
        return { ...scene, elements: api.getSceneElementsIncludingDeleted(), files: api.getFiles() as BinaryFiles };
    }

    // one save at a time, in order; the canvas holds your edits, so a conflict takes the file's new rev and
    // writes again rather than dropping them (every answer reaches an open board through this canvas)
    function save(): Promise<void> {
        const run = savingRef.current.then(async () => {
            const scene = current();
            sigRef.current = elementsSig(scene.elements);
            const data = serializeBoard(scene);
            for (let i = 0; i < SAVE_TRIES; i++) {
                const saved = await RpcApi.BoardSaveCommand(TabRpcClient, { ...ref, data, baserev: revRef.current });
                if (!saved?.conflict) {
                    revRef.current = saved?.rev ?? revRef.current;
                    return;
                }
                console.warn(
                    "boards: the board file changed under the open canvas; saving the canvas over it",
                    boardId
                );
                const read = await RpcApi.BoardReadCommand(TabRpcClient, ref);
                revRef.current = read.rev;
            }
            throw new Error(`the board changed under ${SAVE_TRIES} saves in a row`);
        });
        savingRef.current = run.catch(() => {});
        return run;
    }

    // the text measured again once its faces have loaded (boardconvert's refitText), not as a step of its own to undo; the
    // version bump makes onChange save it. turnedOnOpen: the file was opened in another face, so save it either way.
    // Faces that have not loaded yet (a launch still busy, past loadFaces' deadline) are tried again while the board is
    // open, REFIT_RETRY_MS apart: WebKit fires no loadingdone for them, so nothing else would measure the text again, and
    // it would stay clipped to the fallback font's width until the board is opened again.
    async function refitText(turnedOnOpen: boolean, attempt = 0): Promise<void> {
        const api = apiRef.current;
        if (api == null || excalidraw == null) {
            return;
        }
        if (refitTimerRef.current != null) {
            clearTimeout(refitTimerRef.current);
            refitTimerRef.current = null;
        }
        const convert = await loadBoardConvert();
        const refit = await convert.refitText(api.getSceneElementsIncludingDeleted(), Date.now());
        if (apiRef.current !== api) {
            return;
        }
        if (!refit.loaded) {
            getApi().sendLog(`[boards] refit: faces not loaded board=${boardId} try=${attempt + 1}`);
            if (attempt < REFIT_RETRY_MS.length) {
                refitTimerRef.current = setTimeout(() => {
                    refitTimerRef.current = null;
                    refitText(turnedOnOpen, attempt + 1).catch((e) =>
                        console.warn("boards: refitting the text failed", boardId, e)
                    );
                }, REFIT_RETRY_MS[attempt]);
            } else if (turnedOnOpen) {
                await save();
            }
            return;
        }
        if (refit.elements != null) {
            getApi().sendLog(`[boards] refit: moved=${refit.moved} board=${boardId} try=${attempt + 1}`);
            api.updateScene({ elements: refit.elements, captureUpdate: excalidraw.CaptureUpdateAction.NEVER });
        } else if (turnedOnOpen) {
            await save();
        }
    }

    // the parts are read inside the drawing in view; with none in view there are none. A new list closes the part that
    // was open, since its index may point past the list (or into an empty one); the view stays where it is.
    function updateParts(): void {
        const api = apiRef.current;
        if (api == null) {
            return;
        }
        const inView = inViewRef.current;
        const found =
            inView == null
                ? []
                : boardParts(drawingShapes(api.getSceneElements(), inView) as unknown as readonly PartElement[]);
        const st = api.getAppState();
        partsSizeRef.current = { width: st.width, height: st.height };
        const next = needsParts(found, st.width, st.height) ? found : [];
        const key = partsKey(next);
        if (key === partsKeyRef.current) {
            return;
        }
        partsKeyRef.current = key;
        closePart();
        setParts(next);
        onPartsRef.current?.(next);
    }

    function applyView(vp: Viewport, easing: boolean): void {
        const api = apiRef.current;
        if (api == null || excalidraw == null) {
            return;
        }
        api.updateScene({
            appState: {
                zoom: { value: vp.zoom } as AppState["zoom"],
                scrollX: vp.scrollX,
                scrollY: vp.scrollY,
                // while easing, the shapes are scaled from their cache and drawn sharp once at the end
                shouldCacheIgnoreZoom: easing,
            },
            captureUpdate: excalidraw.CaptureUpdateAction.NEVER,
        });
    }

    function stopEasing(): void {
        if (easingRef.current != null) {
            cancelAnimationFrame(easingRef.current);
            easingRef.current = null;
        }
    }

    // eases the view to a part over durMacro on the Fluid curve; reduced motion jumps there
    function easeTo(to: Viewport): void {
        const api = apiRef.current;
        if (api == null) {
            return;
        }
        openFitRef.current = null;
        stopEasing();
        const st = api.getAppState();
        const from: Viewport = { zoom: st.zoom.value, scrollX: st.scrollX, scrollY: st.scrollY };
        if (reducedMotion()) {
            applyView(to, false);
            return;
        }
        easeToRef.current = to;
        const start = performance.now();
        const ms = MOTION.durMacro * 1000;
        const step = (now: number) => {
            const t = Math.min(1, (now - start) / ms);
            if (t >= 1) {
                easingRef.current = null;
                applyView(to, false);
                return;
            }
            applyView(lerpViewport(from, to, easeFluid(t), st.width, st.height), true);
            easingRef.current = requestAnimationFrame(step);
        };
        easingRef.current = requestAnimationFrame(step);
    }

    function wholeBoard(): void {
        const api = apiRef.current;
        if (api == null) {
            return;
        }
        stopEasing();
        const shapes = api.getSceneElements();
        if (shapes.length > 0) {
            api.scrollToContent(shapes, { fitToViewport: true, viewportZoomFactor: 0.9, animate: !reducedMotion() });
        }
    }

    // A fit to a drawing (a pick, a landing, the board opening) moves the view itself, so a part that was open closes and
    // the view stays where the fit put it.
    function closePart(): void {
        if (partRef.current == null) {
            return;
        }
        partZoomRef.current = null;
        leftByZoomRef.current = true;
        setPart(null);
    }

    // how much of the view's width is in sight from its left edge: a chat window floating over the board's right side
    // (chatbubble.ts, look "window") narrows it, read only when the view moves on its own (boardcover.ts)
    function seenW(width: number): number {
        const root = rootRef.current;
        const win = document.querySelector<HTMLElement>('[data-cell-look="window"]');
        if (root == null || win == null) {
            return width;
        }
        return Math.min(width, seenWidth(root.getBoundingClientRect(), win.getBoundingClientRect()));
    }

    // The view that shows a drawing whole, eased to (or jumped to when the board opens). A canvas with no size yet has
    // no view to fit: false, and the caller tries again at its next change.
    function fitDrawing(d: Drawing | undefined, jump: boolean): boolean {
        const api = apiRef.current;
        if (api == null || d == null) {
            return false;
        }
        const st = api.getAppState();
        if (st.width === 0 || st.height === 0) {
            return false;
        }
        closePart();
        const to = drawingViewport(d, seenW(st.width), st.height);
        fittedRef.current = { id: d.id, ...to };
        if (jump) {
            stopEasing();
            applyView(to, false);
        } else {
            easeTo(to);
        }
        return true;
    }

    // leaving a part: back to the whole drawing in view, to the whole board only when none is
    function wholeDrawing(): void {
        const api = apiRef.current;
        if (api == null) {
            return;
        }
        const inView = drawingsOf(api.getSceneElements()).find((d) => d.id === inViewRef.current);
        if (!fitDrawing(inView, false)) {
            wholeBoard();
        }
    }

    // a board opening fitted to a drawing is placed once its view has a size; the change that placing causes publishes
    // the row (syncView)
    function placeOpening(): void {
        const api = apiRef.current;
        const id = fitOnOpenRef.current;
        if (api == null || id == null) {
            return;
        }
        const drawings = drawingsOf(api.getSceneElements());
        const d = drawings.find((x) => x.id === id) ?? drawings.at(-1);
        if (d == null || fitDrawing(d, true)) {
            fitOnOpenRef.current = null;
            const st = api.getAppState();
            openFitRef.current = d == null ? null : { id: d.id, width: st.width, height: st.height };
        }
    }

    // the canvas resized while the opening's fit still stands: fit that drawing again at the new size. True when it did
    // (the change that causes publishes the row).
    function keepOpeningFit(elements: readonly ExcalidrawElement[], appState: AppState): boolean {
        const kept = openFitRef.current;
        if (kept == null || (kept.width === appState.width && kept.height === appState.height)) {
            return false;
        }
        const d = drawingsOf(elements).find((x) => x.id === kept.id);
        if (d == null || !fitDrawing(d, true)) {
            openFitRef.current = null;
            return false;
        }
        openFitRef.current = { id: d.id, width: appState.width, height: appState.height };
        return true;
    }

    // The drawings row, the drawing in view, the drawing the selection names and following, from the scene and view as
    // they are now: published only when something changed. Not mid-ease (the end of it publishes), and not on a view
    // with no size (a hidden canvas leaves them as the shown one set them).
    function syncView(elements: readonly ExcalidrawElement[], appState: AppState): void {
        if (!openedRef.current || easingRef.current != null || appState.width === 0 || appState.height === 0) {
            return;
        }
        if (fitOnOpenRef.current != null) {
            placeOpening();
            return;
        }
        if (keepOpeningFit(elements, appState)) {
            return;
        }
        const drawings = drawingsOf(elements);
        const view: ViewRect = {
            scrollX: appState.scrollX,
            scrollY: appState.scrollY,
            zoom: appState.zoom.value,
            width: appState.width,
            height: appState.height,
        };
        const inView = drawingInView(drawings, view, fittedRef.current);
        const moved = movedOffFit(view, fittedRef.current);
        const following = isFollowing(drawings, inView);
        const newest = drawings.at(-1)?.id ?? null;
        const drawingChanged = inView !== inViewRef.current;
        inViewRef.current = inView;
        followingRef.current = following;
        const vpAtom = boardViewportAtom(boardId);
        const vp = globalStore.get(vpAtom);
        if (
            vp?.scrollX !== appState.scrollX ||
            vp?.scrollY !== appState.scrollY ||
            vp?.zoom !== appState.zoom.value ||
            vp?.following !== following ||
            vp?.newest !== newest ||
            vp?.inView !== inView ||
            vp?.moved !== moved
        ) {
            globalStore.set(vpAtom, {
                scrollX: appState.scrollX,
                scrollY: appState.scrollY,
                zoom: appState.zoom.value,
                following,
                newest,
                inView,
                moved,
            });
        }
        const rowAtom = boardDrawingsAtom(boardId);
        const prev = globalStore.get(rowAtom);
        const next = rowState(prev, drawings, inView);
        if (next !== prev) {
            globalStore.set(rowAtom, next);
        }
        // a drawing gone from the board is no longer unread; the one in view is read once a person sees it
        const isSeen = seen();
        const ids = drawings.map((d) => d.id);
        updateBoardUnread((state) => {
            const live = keepLive(state, unreadKey, ids);
            return isSeen ? clearUnread(live, unreadKey, [inView]) : live;
        });
        // and its new shapes: a drawing gone loses them, and the read of a drawing that was new drops its entry (it has
        // nothing to mark); the shapes of an edited one wait for their marks
        updateBoardNewShapes((state) => {
            const live = keepLiveNewShapes(state, unreadKey, ids);
            return isSeen ? readNewShapes(live, unreadKey, inView) : live;
        });
        syncMarks(inView, appState);
        const sized = partsSizeRef.current;
        if (drawingChanged) {
            // another drawing in view reads from its own parts; a part open in the one left is closed, the view stays
            closePart();
            updateParts();
        } else if (sized?.width !== appState.width || sized?.height !== appState.height) {
            // the canvas was resized (Expand or Collapse, the grid, the window): whether a drawing needs its parts
            // depends on the size it is read at
            updateParts();
        }
    }

    // Whether a person sees this canvas: it is shown (no display:none above it, as the Agent surface has while another
    // surface shows) and its window has the focus (not behind another app, not minimized)
    function seen(): boolean {
        const root = rootRef.current;
        return root != null && root.getClientRects().length > 0 && globalStore.get(atoms.documentHasFocus);
    }

    // the drawing in view is read, when a person sees it; its waiting shapes start their wait for the marks
    function readInView(): void {
        if (seen()) {
            updateBoardUnread((state) => clearUnread(state, unreadKey, [inViewRef.current]));
            updateBoardNewShapes((state) => readNewShapes(state, unreadKey, inViewRef.current));
            armMarks(true);
        }
    }

    // The set of marks on the board, shown by PointerGlow. A newer set replaces the one showing (a new ts blinks again).
    function showMarks(drawingId: string, marks: ShapeMark[]): void {
        const atom = boardMarksAtom(boardId);
        const ts = Math.max(Date.now(), (globalStore.get(atom)?.ts ?? 0) + 1);
        marksTsRef.current = ts;
        globalStore.set(atom, { drawingId, marks, ts });
    }

    function clearMarks(): void {
        const atom = boardMarksAtom(boardId);
        if (globalStore.get(atom) != null) {
            globalStore.set(atom, null);
        }
    }

    // your press, wheel, key or pinch on the canvas: the marks showing go, and a History press's request still held is
    // dropped (the view is yours now). Shapes waiting for a drawing's marks stay: they start once the view is still again.
    function dropMarks(): void {
        heldAskRef.current = null;
        clearMarks();
    }

    // Starts the wait before a drawing's new shapes are marked: MARKS_STILL_MS with the canvas seen, nothing easing and
    // the drawing still in view. `restart` is a change of view or of drawing (or the canvas seen again), which waits anew;
    // without it a wait already running goes on, and one that fired while the view was easing is started again.
    function armMarks(restart: boolean): void {
        if (!restart && marksTimerRef.current != null) {
            return;
        }
        if (marksTimerRef.current != null) {
            clearTimeout(marksTimerRef.current);
            marksTimerRef.current = null;
        }
        const drawingId = inViewRef.current;
        // the lookup first: this runs on every change of the canvas, and seen() reads the layout
        if (
            drawingId == null ||
            easingRef.current != null ||
            !hasNewShapes(globalStore.get(boardNewShapesAtom), unreadKey, drawingId) ||
            !seen()
        ) {
            return;
        }
        marksTimerRef.current = setTimeout(() => {
            marksTimerRef.current = null;
            startMarks(drawingId);
        }, MARKS_STILL_MS);
    }

    // The wait is over: the drawing's waiting shapes are taken (they go whether or not any is left to show: a shape
    // deleted since is skipped) and shown. Nothing happens when the view moved on, or the canvas is not seen.
    function startMarks(drawingId: string): void {
        const api = apiRef.current;
        if (
            api == null ||
            inViewRef.current !== drawingId ||
            easingRef.current != null ||
            !seen() ||
            !hasNewShapes(globalStore.get(boardNewShapesAtom), unreadKey, drawingId)
        ) {
            return;
        }
        const { shapes } = takeNewShapes(globalStore.get(boardNewShapesAtom), unreadKey, drawingId);
        updateBoardNewShapes((state) => takeNewShapes(state, unreadKey, drawingId).state);
        if (shapes == null) {
            return;
        }
        const marks = marksToShow(api.getSceneElementsIncludingDeleted(), {
            added: shapes.added,
            changed: shapes.changed,
            untagged: [],
        });
        if (marks.length > 0) {
            showMarks(drawingId, marks);
        }
    }

    // As of a change that was not mid-ease (syncView): the marks of a drawing no longer in view go, then a History
    // press's request shows once its drawing is in view (so a pick to another drawing clears the old marks first), and a
    // change of view or drawing starts the wait for the drawing's waiting shapes anew.
    function syncMarks(inView: string | null, appState: AppState): void {
        const shown = globalStore.get(boardMarksAtom(boardId));
        if (shown != null && shown.drawingId !== inView) {
            clearMarks();
        }
        const ask = heldAskRef.current;
        const api = apiRef.current;
        if (ask != null && api != null && ask.drawingId === inView) {
            heldAskRef.current = null;
            const marks = marksToShow(api.getSceneElementsIncludingDeleted(), ask.req);
            if (marks.length > 0) {
                showMarks(ask.drawingId, marks);
            }
        }
        const at = `${inView ?? ""}|${appState.scrollX}|${appState.scrollY}|${appState.zoom.value}`;
        const moved = at !== marksViewRef.current;
        marksViewRef.current = at;
        armMarks(moved);
    }

    // → and ← step through the parts of a dense drawing, else from drawing to drawing (stopping at either end, eased as a
    // pick in the row is); Esc goes back to the whole drawing. Only while nothing is selected or being written, with the
    // select or hand tool, so Excalidraw's own keys (nudging a selection, leaving a tool) stay its own
    function onKeyDownCapture(e: KeyboardEvent<HTMLDivElement>): void {
        dropMarks();
        const api = apiRef.current;
        if (api == null || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
            return;
        }
        const back = e.key === "Backspace" && globalStore.get(boardBackAtom(boardId)).length > 0;
        const arrow = e.key === "ArrowRight" || e.key === "ArrowLeft";
        if (parts.length === 0 && !arrow && !back) {
            return;
        }
        const target = e.target as HTMLElement;
        if (target.closest("input, textarea, [contenteditable='true']") != null) {
            return;
        }
        const st = api.getAppState();
        const idle =
            !Object.values(st.selectedElementIds).some(Boolean) &&
            st.editingTextElement == null &&
            (st.activeTool.type === "selection" || st.activeTool.type === "hand");
        if (!idle) {
            return;
        }
        // Backspace goes back to the drawing a followed link left (nothing is selected, so it deletes nothing)
        if (back) {
            e.preventDefault();
            e.stopPropagation();
            goBack(boardId);
            return;
        }
        if (parts.length === 0) {
            const to = stepDrawing(row?.drawings ?? [], row?.inView ?? null, e.key === "ArrowRight" ? 1 : -1);
            if (to == null) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            globalStore.set(boardPickAtom(boardId), { drawingId: to, ts: Date.now() });
            return;
        }
        let next: number | null | undefined;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            next = stepPart(parts.length, part, e.key === "ArrowRight" ? 1 : -1);
        } else if (e.key === "Escape" && part != null) {
            next = null;
        }
        if (next === undefined) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        setPart(next);
    }

    // the view as it is now, as Back keeps it: mid-ease, where the ease is going (a second press cut short leaves no
    // in-between view on the Back stack)
    function viewNow(): BackSpot["view"] | null {
        if (easingRef.current != null && easeToRef.current != null) {
            return easeToRef.current;
        }
        const st = apiRef.current?.getAppState();
        return st == null ? null : { zoom: st.zoom.value, scrollX: st.scrollX, scrollY: st.scrollY };
    }

    // A link on the board (boardlinks.ts) eases to the drawing its target is in and flashes the target there; the view
    // left (the whole board included) is kept for Back
    function follow(target: string): void {
        const api = apiRef.current;
        if (api == null) {
            return;
        }
        const elements = api.getSceneElements();
        const to = linkDrawing(elements, target);
        const d = to == null ? undefined : drawingsOf(elements).find((x) => x.id === to);
        const st = api.getAppState();
        const from = viewNow();
        if (d == null || from == null || st.width === 0 || st.height === 0) {
            return;
        }
        const view = drawingViewport(d, seenW(st.width), st.height);
        rememberBack(boardId, { drawing: inViewRef.current, view: from }, view);
        unglowLink();
        closePart();
        fittedRef.current = { id: d.id, ...view };
        easeTo(view);
        globalStore.set(boardFlashAtom(boardId), { ids: [target], ts: Date.now() });
    }

    // A press on a link: a shape of this board is followed, another board opens
    function go(to: LinkGo): void {
        if (to.kind === "element") {
            follow(to.id);
            return;
        }
        unglowLink();
        onOpenBoard?.(to.address);
    }

    // A hover on a linked shape or its link icon outlines the shape the link goes to, where it is in view; let go as the
    // pointer leaves it, or the canvas
    const hoverLinkRef = useRef<string | null>(null);
    function unglowLink(): void {
        const was = hoverLinkRef.current;
        if (was != null) {
            hoverLinkRef.current = null;
            unglowBoard(boardId, [was]);
        }
    }
    // a canvas closed under the pointer leaves no outline behind
    useEffect(() => unglowLink, []);
    function onPointerMove(e: ReactPointerEvent<HTMLDivElement>): void {
        const api = apiRef.current;
        if (api == null || e.buttons !== 0 || easingRef.current != null) {
            return;
        }
        const st = api.getAppState();
        const at = sceneAt(e.clientX, e.clientY, st);
        const target = linkHoverAt(api.getSceneElements(), at.x, at.y, st.zoom.value);
        if (target === hoverLinkRef.current) {
            return;
        }
        unglowLink();
        if (target != null) {
            hoverLinkRef.current = target;
            glowBoard(boardId, [target]);
        }
    }

    // In view mode a press on a linked shape follows its link, not only one on its corner icon (Excalidraw's): a press
    // that did not move, so a drag that pans never does
    const pressRef = useRef<{ x: number; y: number } | null>(null);
    function onPointerDownCapture(e: ReactPointerEvent<HTMLDivElement>): void {
        dropMarks();
        openFitRef.current = null;
        pressRef.current = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    }
    function onPointerUpCapture(e: ReactPointerEvent<HTMLDivElement>): void {
        const press = pressRef.current;
        pressRef.current = null;
        const api = apiRef.current;
        if (editing || api == null || press == null || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) {
            return;
        }
        const at = sceneAt(e.clientX, e.clientY, api.getAppState());
        const to = goAt(api.getSceneElements(), at.x, at.y);
        if (to != null) {
            go(to);
        }
    }

    // A double-click on an answer box opens its field. Captured, so Excalidraw's own double-click (Edit mode: it opens the
    // text editor on the box's label; view mode attaches none) never sees it. Only a click on the drawing counts, not one on
    // Excalidraw's toolbar or panels over it, nor on the field (a double-click there selects a word).
    function onDoubleClickCapture(e: ReactMouseEvent<HTMLDivElement>): void {
        const api = apiRef.current;
        if (api == null || e.button !== 0 || !(e.target instanceof HTMLCanvasElement)) {
            return;
        }
        const at = sceneAt(e.clientX, e.clientY, api.getAppState());
        const box = answerBoxAt(api.getSceneElements(), at.x, at.y);
        if (box == null) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        setAnswering(box.id);
    }

    // The answer box's field was left with these words (boardanswerbox.ts commitAnswer). The box takes them, measured in the
    // face it shows them in so it grows to hold them, as one undo step, and the board saves. Then, when they are not the words
    // last sent, they go to the board's agent as an answer, and `sent` is set once the call returns: a failure shows under the
    // box, leaves `sent` as it was, and is cleared by the next commit.
    async function leaveAnswer(boxId: string, typed: string): Promise<void> {
        setAnswering(null);
        setAnswerError(null);
        const api = apiRef.current;
        const mod = excalidraw;
        if (api == null || mod == null) {
            return;
        }
        const fail = (message: string) => {
            if (apiRef.current === api) {
                setAnswerError({ id: boxId, message });
            }
        };
        let send: AnswerSend | null = null;
        try {
            const convert = await loadBoardConvert();
            const planned = commitAnswer(api.getSceneElementsIncludingDeleted(), boxId, typed, Date.now());
            if (planned.changed) {
                // the faces the new words are measured in, loaded first: a letter of theirs may not be in the subset yet
                await convert.loadFaces(facesToLoad(planned.elements.filter((el) => planned.textIds.includes(el.id))));
            }
            if (apiRef.current !== api) {
                return;
            }
            // the scene as it is now: an edit made while the faces loaded stays
            const done = commitAnswer(api.getSceneElementsIncludingDeleted(), boxId, typed, Date.now());
            send = done.send;
            if (done.changed) {
                const measured = spreadGrown(
                    done.elements,
                    convert.measureTexts(done.elements, done.textIds),
                    Date.now()
                );
                api.updateScene({ elements: measured, captureUpdate: mod.CaptureUpdateAction.IMMEDIATELY });
                save().catch((e) => console.warn("boards: saving the answer failed", boardId, e));
            }
        } catch (e) {
            console.warn("boards: the answer box could not take the words", boardId, e);
            fail(`the board did not take your words (${errorText(e)})`);
            return;
        }
        if (send == null) {
            return;
        }
        try {
            await RpcApi.BoardAnswerSendCommand(TabRpcClient, {
                project,
                boardid: boardId,
                shapeid: boxId,
                drawingid: api.getSceneElements().find((el) => el.id === boxId)?.frameId ?? undefined,
                question: send.question,
                words: send.words,
            });
        } catch (e) {
            console.warn("boards: sending the answer failed", boardId, e);
            fail(errorText(e));
            return;
        }
        if (apiRef.current !== api) {
            return;
        }
        // bookkeeping, not an edit of the person's: nothing to undo
        api.updateScene({
            elements: markSent(api.getSceneElementsIncludingDeleted(), boxId, send.words, Date.now()),
            captureUpdate: mod.CaptureUpdateAction.NEVER,
        });
        save().catch((e) => console.warn("boards: saving the sent answer failed", boardId, e));
    }

    useEffect(() => {
        let cancelled = false;
        const readyNow = deferred();
        readyRef.current = readyNow;
        // registered before the read, so no answer can reach the file between this read and the first save. The
        // whole answer is one updateScene, so one undo takes it back.
        const unregister = registerLiveBoard(project, boardId, {
            apply: async (answer) => {
                await readyNow.promise;
                const api = apiRef.current;
                if (api == null || excalidraw == null) {
                    throw new Error("the board is not open");
                }
                const { landAnswer, loadFaces } = await loadBoardConvert();
                // the faces it is measured in loaded first, so it lands at the size its text shows at (the clean face when
                // the drawing it draws or edits is clean); the scene is read after, so an edit made meanwhile is landed on
                await loadFaces(
                    facesToLoad(current().elements, answer.add, answer.graph, landingOf(current().elements, answer))
                );
                if (apiRef.current !== api) {
                    throw new Error("the board closed");
                }
                const before = current();
                // as the person left the view: landing a drawing changes which one is newest
                const beforeIds = drawingsOf(before.elements).map((d) => d.id);
                const following = followingRef.current;
                const inView = inViewRef.current;
                const { scene, shapeIds, marks, renamed, undo, spread, overlaps } = landAnswer(
                    before,
                    answer,
                    Date.now()
                );
                api.updateScene({
                    elements: scene.elements,
                    captureUpdate: excalidraw.CaptureUpdateAction.IMMEDIATELY,
                });
                // the view only moves (NEVER captured), so the landing stays one undo step
                const after = drawingsOf(scene.elements);
                const landed = afterLanding(beforeIds, following, inView, after, answer.drawingid, seen());
                if (landed.fit != null) {
                    const target = after.find((d) => d.id === landed.fit);
                    fitDrawing(target, false);
                }
                const unread = landed.unread;
                if (unread != null) {
                    updateBoardUnread((state) => addUnread(state, unreadKey, unread));
                    // a drawing the board did not have is new: kept fresh, with no shape to mark
                    const isNew = !beforeIds.includes(unread);
                    updateBoardNewShapes((state) => landNewShapes(state, unreadKey, unread, isNew, marks, renamed));
                }
                updateParts();
                await save();
                refitText(false).catch((e) => console.warn("boards: refitting the text failed", boardId, e));
                return { shapeIds, marks, undo, spread, overlaps };
            },
            // a drawn turn taken back (History's and the Chat card's Undo): one Excalidraw step, saved. A shape edited
            // since stays as it is, and the count of those comes back for the toast.
            undo: async (turn) => {
                await readyNow.promise;
                const api = apiRef.current;
                if (api == null || excalidraw == null) {
                    throw new Error("the board is not open");
                }
                const before = current().elements;
                const { elements, kept } = undoTurn(before, turn, Date.now());
                api.updateScene({ elements, captureUpdate: excalidraw.CaptureUpdateAction.IMMEDIATELY });
                // the drawings it took back are as you last saw them, and the ones it removed are gone
                const live = drawingsOf(elements).map((d) => d.id);
                const taken = turnDrawings(before, turn);
                updateBoardUnread((state) => clearUnread(keepLive(state, unreadKey, live), unreadKey, taken));
                // the new shapes follow the dots
                updateBoardNewShapes((state) =>
                    clearNewShapes(keepLiveNewShapes(state, unreadKey, live), unreadKey, taken)
                );
                updateParts();
                await save();
                return kept;
            },
        });
        (async () => {
            try {
                const read = await RpcApi.BoardReadCommand(TabRpcClient, ref);
                if (read?.info?.loaderror) {
                    throw new Error(read.info.loaderror);
                }
                const parsed = parseBoardFile(read.data);
                // a board the drawer drew on before drawings is wrapped in one Earlier drawings frame; saved once the
                // canvas has it. One only you drew on keeps your shapes loose.
                const wrapped = wrapEarlierIfDrawn(parsed, read.info, Date.now());
                // a board drawn before its hand-drawn text had one face (Excalifont) turns to it on opening
                const fonted = withReadableFont(wrapped.elements, Date.now());
                const scene = { ...wrapped, elements: fonted.elements };
                changedOnOpenRef.current = fonted.changed.length > 0 || wrapped !== parsed;
                if (cancelled) {
                    return;
                }
                const left = globalStore.get(boardViewportAtom(boardId));
                fitOnOpenRef.current = drawingToFit(drawingsOf(scene.elements), left);
                startViewRef.current = fitOnOpenRef.current != null ? null : left;
                revRef.current = read.rev;
                sceneRef.current = scene;
                setInitial(scene);
            } catch (e) {
                readyNow.reject(e);
                if (!cancelled) {
                    setError(errorText(e));
                }
            }
        })();
        return () => {
            cancelled = true;
            if (refitTimerRef.current != null) {
                clearTimeout(refitTimerRef.current);
                refitTimerRef.current = null;
            }
            if (timerRef.current != null) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
                save().catch((e) => console.warn("boards: autosave failed", boardId, e));
            }
            unregister();
            apiRef.current = null;
            selectionRef.current = "";
            globalStore.set(boardSelectedAtom(boardId), []);
            readyNow.reject(new Error("the board closed"));
        };
    }, [project, boardId]);

    // A trackpad pinch reaches WebKit (the Mac app) as gesture events, and Excalidraw's gesture path, unlike its wheel
    // and touch paths, never sets shouldCacheIgnoreZoom: every frame of the pinch drew each shape again at the new zoom,
    // so zooming stuttered. Held for the whole pinch, the cached shapes are scaled instead and drawn sharp once at its
    // end. Capture on document runs before Excalidraw's own listener there. A pinch on the canvas also ends the marks:
    // WebKit sends it as gesture events, never as a wheel.
    useEffect(() => {
        if (!ready) {
            return;
        }
        let held = false;
        const hold = (on: boolean) => {
            const api = apiRef.current;
            if (api == null || excalidraw == null || held === on) {
                return;
            }
            held = on;
            api.updateScene({
                appState: { shouldCacheIgnoreZoom: on },
                captureUpdate: excalidraw.CaptureUpdateAction.NEVER,
            });
        };
        const start = (e: Event) => {
            // a pinch elsewhere in the window is none of this canvas's
            const root = rootRef.current;
            if (root != null && (!(e.target instanceof Node) || root.contains(e.target))) {
                dropMarks();
            }
            hold(true);
        };
        const end = () => hold(false);
        document.addEventListener("gesturestart", start, true);
        document.addEventListener("gestureend", end, true);
        return () => {
            document.removeEventListener("gesturestart", start, true);
            document.removeEventListener("gestureend", end, true);
        };
    }, [ready]);

    // the part to read: eased to when another is chosen; the whole drawing in view again when it closes. An edit that
    // reshapes the open part does not move the view under the pen.
    const partId = part != null ? (parts[part]?.id ?? null) : null;
    useEffect(() => {
        if (!ready) {
            return;
        }
        const prev = prevPartRef.current;
        prevPartRef.current = part;
        const api = apiRef.current;
        if (api == null) {
            return;
        }
        if (part == null) {
            partZoomRef.current = null;
            if (prev != null && !leftByZoomRef.current) {
                wholeDrawing();
            }
            leftByZoomRef.current = false;
            return;
        }
        const at = parts[part];
        if (at == null) {
            setPart(null);
            return;
        }
        const st = api.getAppState();
        const to = partViewport(at, seenW(st.width), st.height);
        partZoomRef.current = to.zoom;
        easeTo(to);
    }, [ready, part, partId]);

    useEffect(() => stopEasing, []);

    // a canvas closed takes its wait and its held request down, and the marks it started (not another view's of the board)
    useEffect(
        () => () => {
            if (marksTimerRef.current != null) {
                clearTimeout(marksTimerRef.current);
                marksTimerRef.current = null;
            }
            heldAskRef.current = null;
            const atom = boardMarksAtom(boardId);
            if (marksTsRef.current != null && globalStore.get(atom)?.ts === marksTsRef.current) {
                globalStore.set(atom, null);
            }
        },
        []
    );

    // turning Edit off leaves nothing selected and no tool armed (Excalidraw drops the selection itself when its mode
    // flips, but not the tool)
    useEffect(() => {
        const was = editingRef.current;
        editingRef.current = editing;
        const api = apiRef.current;
        if (!was || editing || api == null || excalidraw == null) {
            return;
        }
        api.setActiveTool({ type: "selection" });
        api.updateScene({
            appState: { selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null },
            captureUpdate: excalidraw.CaptureUpdateAction.NEVER,
        });
    }, [editing]);

    // a pick in the drawings row: the view eases to that drawing, whole (a part that was open closes); Back's pick eases
    // to the view it kept, as it was
    useEffect(() => {
        const api = apiRef.current;
        if (!ready || api == null || pick == null || pick === seenPickRef.current) {
            return;
        }
        seenPickRef.current = pick;
        // A History press's request for its turn's marks came beside its pick (the same ts; one left by an earlier press
        // has another and is never used). It is held, before the view moves, until the view is at rest with its drawing in
        // view (syncMarks); a newer pick holds its own or none.
        const ask = globalStore.get(boardMarkAskAtom(boardId));
        const asked = ask != null && ask.ts === pick.ts;
        if (asked) {
            globalStore.set(boardMarkAskAtom(boardId), null);
        }
        heldAskRef.current = asked && pick.view == null ? ask : null;
        if (pick.view != null) {
            closePart();
            easeTo(pick.view);
            return;
        }
        const target = drawingsOf(api.getSceneElements()).find((d) => d.id === pick.drawingId);
        if (!fitDrawing(target, false)) {
            // the view goes nowhere, so there is no rest to show it at
            heldAskRef.current = null;
        }
    }, [ready, pick]);

    useEffect(() => {
        if (!ready || apiRef.current == null || point == null || point === seenPointRef.current) {
            return;
        }
        seenPointRef.current = point;
        showPointed(point);
    }, [ready, point]);

    // A board pointer's click: the view eases to its shapes in the drawing pointPlan picks (the one in view when it
    // holds some; the next on a second press), the drawing left goes on the Back stack, and the shapes flash once
    function showPointed(p: BoardPoint): void {
        const api = apiRef.current;
        if (api == null) {
            return;
        }
        const elements = api.getSceneElements();
        const drawings = drawingsOf(elements);
        const plan = pointPlan(
            elements,
            drawings.map((d) => d.id),
            p.ids,
            inViewRef.current,
            p.step
        );
        const bounds = plan != null ? rectsBounds(shapeRects(elements, plan.ids)) : null;
        const st = api.getAppState();
        if (plan == null || bounds == null || st.width === 0 || st.height === 0) {
            return;
        }
        const to = drawingViewport({ id: "", n: 0, title: "", bounds }, seenW(st.width), st.height);
        if (plan.drawing != null && plan.drawing !== inViewRef.current) {
            const from = viewNow();
            if (from != null) {
                rememberBack(boardId, { drawing: inViewRef.current, view: from }, to);
            }
        }
        closePart();
        easeTo(to);
        globalStore.set(boardFlashAtom(boardId), { ids: plan.ids, ts: p.ts });
    }

    // These shapes off the board as one undo step, saved, with a toast whose Undo brings them back (Ctrl+Z only reaches
    // Excalidraw in Edit). `moved` places the view once they are gone, `back` once Undo restored them.
    function deleteWithUndo(
        ids: ReadonlySet<string>,
        toast: { title: string; message: string },
        moved: () => void,
        back: () => void
    ): boolean {
        const api = apiRef.current;
        const mod = excalidraw;
        if (api == null || mod == null || ids.size === 0) {
            return false;
        }
        api.updateScene({
            elements: setDeleted(api.getSceneElementsIncludingDeleted(), ids, true, Date.now()),
            captureUpdate: mod.CaptureUpdateAction.IMMEDIATELY,
        });
        moved();
        save().catch((e) => console.warn("boards: saving the delete failed", boardId, e));
        pushToast({
            ...toast,
            level: "info",
            check: true,
            action: {
                label: "Undo",
                run: () => {
                    if (apiRef.current !== api) {
                        return;
                    }
                    api.updateScene({
                        elements: setDeleted(api.getSceneElementsIncludingDeleted(), ids, false, Date.now()),
                        captureUpdate: mod.CaptureUpdateAction.IMMEDIATELY,
                    });
                    back();
                    save().catch((e) => console.warn("boards: saving the undone delete failed", boardId, e));
                },
            },
        });
        return true;
    }

    // Delete on the strip: the drawing and everything in it, the view eased to the drawing before it
    function deleteDrawing(drawingId: string): boolean {
        const api = apiRef.current;
        if (api == null) {
            return false;
        }
        const before = api.getSceneElementsIncludingDeleted();
        const drawings = drawingsOf(before);
        const gone = drawings.find((d) => d.id === drawingId);
        if (gone == null) {
            return false;
        }
        return deleteWithUndo(
            drawingIds(before, drawingId),
            {
                title: "Drawing deleted",
                message: gone.title !== "" ? `${gone.n}. ${gone.title}` : `Drawing ${gone.n}`,
            },
            () => {
                fitDrawing(drawingAfterDelete(drawings, drawingId) ?? undefined, false);
                updateParts();
            },
            () => {
                fitDrawing(
                    drawingsOf(api.getSceneElements()).find((d) => d.id === drawingId),
                    false
                );
                updateParts();
            }
        );
    }

    // Delete on the header while a part is read: its shapes (boardparts.ts ids), the view back on the whole drawing
    function deletePart(p: BoardPart): boolean {
        const live = new Set(apiRef.current?.getSceneElements().map((el) => el.id) ?? []);
        const ids = new Set(p.ids.filter((id) => live.has(id)));
        const placeWhole = () => {
            closePart();
            updateParts();
            wholeDrawing();
        };
        return deleteWithUndo(ids, { title: "Part deleted", message: p.label }, placeWhole, placeWhole);
    }

    // Model frame on the strip: the drawing the board's model, or the board with none, as one undo step, saved
    function setModelFrame(drawingId: string, on: boolean): boolean {
        const api = apiRef.current;
        const mod = excalidraw;
        if (api == null || mod == null) {
            return false;
        }
        const next = modelFrameElements(api.getSceneElementsIncludingDeleted(), drawingId, on, Date.now());
        if (next == null) {
            return false;
        }
        api.updateScene({ elements: next, captureUpdate: mod.CaptureUpdateAction.IMMEDIATELY });
        save().catch((e) => console.warn("boards: saving the model frame failed", boardId, e));
        return true;
    }

    // Export on the strip: the drawing in view, cut to its frame, in the board's theme on its ground (PNG at twice its
    // size, SVG with its fonts inlined), to a file the person picks
    async function exportDrawing(drawingId: string, kind: ExportKind): Promise<string | null> {
        const api = apiRef.current;
        const mod = excalidraw;
        if (api == null || mod == null) {
            throw new Error("the board is not open");
        }
        const live = api.getSceneElements();
        const frame = live.find((el): el is ExcalidrawFrameElement => el.id === drawingId && el.type === "frame");
        const drawing = drawingsOf(live).find((d) => d.id === drawingId);
        if (frame == null || drawing == null) {
            throw new Error("that drawing is no longer on the board");
        }
        const { save: pickFile } = await import("@tauri-apps/plugin-dialog");
        const path = await pickFile({
            defaultPath: exportFileName(drawing, kind),
            filters: [{ name: kind === "png" ? "PNG image" : "SVG image", extensions: [kind] }],
        });
        if (path == null) {
            return null;
        }
        const elements = live.filter((el) => el.id === drawingId || el.frameId === drawingId);
        const files = api.getFiles() as BinaryFiles;
        const appState = {
            exportBackground: true,
            exportWithDarkMode: theme === "dark",
            viewBackgroundColor: "#ffffff",
        };
        let bytes: Uint8Array;
        if (kind === "png") {
            const blob = await mod.exportToBlob({
                elements,
                files,
                appState,
                exportingFrame: frame,
                mimeType: "image/png",
                getDimensions: (width, height) => ({ width: width * 2, height: height * 2, scale: 2 }),
            });
            bytes = new Uint8Array(await blob.arrayBuffer());
        } else {
            const svg = await mod.exportToSvg({ elements, files, appState, exportingFrame: frame });
            bytes = new TextEncoder().encode(new XMLSerializer().serializeToString(svg));
        }
        await RpcApi.FileWriteCommand(TabRpcClient, { info: { path }, data64: arrayToBase64(bytes) });
        return path;
    }

    // The drawing in view is read as the canvas comes into sight (the surface it is on shows again) or its window gets
    // the focus back: neither moves the view, so no change publishes it (syncView)
    useEffect(() => {
        const root = rootRef.current;
        if (!ready || root == null) {
            return;
        }
        readInView();
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) {
                readInView();
            }
        });
        io.observe(root);
        return () => io.disconnect();
    }, [ready, focused, unreadKey]);

    // the strip's Copy view, Export and Delete, answered by this canvas while it is the newest of its board's
    useEffect(() => {
        if (!ready) {
            return;
        }
        return registerBoardCommands(boardId, {
            copyView: () => {
                const root = rootRef.current;
                return root == null ? Promise.reject(new Error("the board is not open")) : copyBoardView(root);
            },
            exportDrawing,
            deleteDrawing,
            deletePart,
            setModelFrame,
        });
    }, [ready, boardId, theme]);

    function onApi(api: ExcalidrawImperativeAPI): void {
        apiRef.current = api;
        if (sceneRef.current == null) {
            return;
        }
        // Excalidraw hands the api over from its constructor, before it has restored the initial scene: until then the
        // scene is empty and isLoading is set. Placed any earlier, a board that opens fitted finds no drawing to fit,
        // and the restore then centres the whole board (scrollToContent), so a middle drawing showed instead of the
        // newest. Waited for frame by frame, as the mount can land a few frames after the constructor.
        let waited = 0;
        const opened = () => {
            if (apiRef.current !== api) {
                return;
            }
            if (api.getAppState().isLoading) {
                waited++;
                requestAnimationFrame(opened);
                return;
            }
            if (waited > 0) {
                getApi().sendLog(`[boards] open: scene restored ${waited} frame(s) late board=${boardId}`);
            }
            const scene = current();
            sigRef.current = elementsSig(scene.elements);
            const st = api.getAppState();
            views.set({ zoom: st.zoom.value, scrollX: st.scrollX, scrollY: st.scrollY });
            // places the view where the board opens (initialData's scrollToContent only centres at zoom 1, so a drawing
            // wider than the half cell would run off its edge) and publishes the row
            openedRef.current = true;
            syncView(scene.elements, st);
            readyRef.current?.resolve();
            setReady(true);
            refitText(changedOnOpenRef.current).catch((e) =>
                console.warn("boards: refitting the text failed", boardId, e)
            );
        };
        requestAnimationFrame(opened);
    }

    function onChange(elements: readonly ExcalidrawElement[], appState: AppState): void {
        const ids = selectedIds(appState);
        const selection = ids.join(",");
        if (selection !== selectionRef.current) {
            selectionRef.current = selection;
            setSelecting(ids.length > 0);
            globalStore.set(boardSelectedAtom(boardId), ids);
        }
        views.set({ zoom: appState.zoom.value, scrollX: appState.scrollX, scrollY: appState.scrollY });
        // a zoom of the person's own (a pinch, the + and −) leaves the part; a scroll reads on through it
        const partZoom = partZoomRef.current;
        if (
            partRef.current != null &&
            easingRef.current == null &&
            partZoom != null &&
            Math.abs(appState.zoom.value - partZoom) > 0.01
        ) {
            partZoomRef.current = null;
            leftByZoomRef.current = true;
            setPart(null);
        }
        syncView(elements, appState);
        const sig = elementsSig(elements);
        // what a Chat beside the board can point at, again each time the shapes change
        if (sig !== pointerSigRef.current) {
            pointerSigRef.current = sig;
            globalStore.set(boardPointerShapesAtom(boardId), pointerShapes(elements));
        }
        if (sigRef.current === "" || sig === sigRef.current || sceneRef.current == null) {
            sigRef.current = sigRef.current || sig;
            return;
        }
        sigRef.current = sig;
        if (timerRef.current != null) {
            clearTimeout(timerRef.current);
        }
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            updateParts();
            save().catch((e) => console.warn("boards: autosave failed", boardId, e));
        }, AUTOSAVE_MS);
    }

    if (error != null) {
        return (
            <div
                className="absolute inset-0 flex items-center justify-center p-6 text-center text-[12px] text-muted"
                data-board-error={boardId}
            >
                This board won't open: {error}
            </div>
        );
    }
    if (initial == null) {
        return null;
    }
    const viewport = startViewRef.current;
    return (
        <div
            ref={rootRef}
            className="arc-board absolute inset-0 overflow-hidden"
            data-board-canvas={boardId}
            data-board-ready={ready ? "true" : "false"}
            data-board-view-mode={editing ? "false" : "true"}
            data-board-in-view={row?.inView ?? ""}
            data-board-parts={parts.length}
            data-board-part={part ?? ""}
            onKeyDownCapture={onKeyDownCapture}
            onPointerDownCapture={onPointerDownCapture}
            // the wheel moves the view: the opening's fit no longer follows the canvas's size, and the marks go
            onWheelCapture={() => {
                openFitRef.current = null;
                dropMarks();
            }}
            onPointerUpCapture={onPointerUpCapture}
            onDoubleClickCapture={onDoubleClickCapture}
            onPointerMove={onPointerMove}
            onPointerLeave={unglowLink}
        >
            <Suspense fallback={null}>
                <LazyExcalidraw
                    excalidrawAPI={onApi}
                    onChange={onChange}
                    // a link to a shape or drawing of this board moves the view there, one to another board opens it,
                    // instead of opening a page
                    onLinkOpen={(element, event) => {
                        const to = linkGo(element.link);
                        if (to != null) {
                            event.preventDefault();
                            go(to);
                        }
                    }}
                    theme={theme}
                    // controlled, so only the Edit switch changes it (Excalidraw's own toggle is off)
                    viewModeEnabled={!editing}
                    initialData={{
                        elements: initial.elements as ExcalidrawElement[],
                        files: initial.files as BinaryFiles,
                        appState: {
                            // transparent: the dark theme inverts the canvas's own colour, so the board's `background`
                            // comes from boardcanvas.css instead
                            viewBackgroundColor: "transparent",
                            // a text you add is in the board's hand-drawn face (withReadableFont), not Excalifont
                            currentItemFontFamily: NUNITO,
                            ...(viewport != null
                                ? {
                                      scrollX: viewport.scrollX,
                                      scrollY: viewport.scrollY,
                                      zoom: { value: viewport.zoom },
                                  }
                                : {}),
                        } as Partial<AppState>,
                        scrollToContent: viewport == null,
                    }}
                    UIOptions={{
                        canvasActions: {
                            changeViewBackgroundColor: false,
                            clearCanvas: false,
                            export: false,
                            loadScene: false,
                            saveToActiveFile: false,
                            saveAsImage: false,
                            toggleTheme: false,
                        },
                    }}
                />
            </Suspense>
            <button
                type="button"
                data-board-theme={theme}
                aria-label={theme === "dark" ? "Light board" : "Dark board"}
                title={theme === "dark" ? "Light board" : "Dark board"}
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                className="absolute right-3 top-3 z-10 flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border border-edge-mid bg-surface-raised text-muted shadow-popover-line hover:bg-surface-hover hover:text-primary"
            >
                {theme === "dark" ? <Sun size={14} strokeWidth={2} /> : <Moon size={14} strokeWidth={2} />}
            </button>
            <BoardBack boardId={boardId} />
            {ready && part == null && !selecting ? (
                <PartHover
                    parts={parts}
                    views={views}
                    elements={() => apiRef.current?.getSceneElements() ?? []}
                    onPick={setPart}
                />
            ) : null}
            {ready ? (
                <PointerGlow
                    boardId={boardId}
                    views={views}
                    elements={() => apiRef.current?.getSceneElements() ?? []}
                    onFlashDone={(ts) => globalStore.set(boardFlashAtom(boardId), (f) => (f?.ts === ts ? null : f))}
                />
            ) : null}
            {ready ? (
                <AnswerInput
                    views={views}
                    elements={() => apiRef.current?.getSceneElements() ?? []}
                    openId={answering}
                    error={answerError}
                    onCommit={(id, words) =>
                        leaveAnswer(id, words).catch((e) => console.warn("boards: the answer failed", boardId, e))
                    }
                    onCancel={() => setAnswering(null)}
                />
            ) : null}
        </div>
    );
}

// While the board is too small to read, the part under the pointer gets a dashed outline and one label, Read <name>,
// inside its top-left corner (below the toolbar when its top is off the view); a click on the label opens it. One label
// at a time, so nothing piles up, and none while a button is held (drawing, dragging). It follows every pan and pinch
// through the view store, without re-rendering the canvas. Only the drawing itself (Excalidraw's canvas) or the label
// counts as over a part: over the toolbar, the zoom buttons or a shape's style panel the label would cover the control.
// While a shape is selected there is no label at all (BoardCanvas), as its style panel holds the corner it clamps to.
// Over a live answer box there is none either (partUnder): on a small box the label would cover it and take the
// double-click that opens its field, and its first press would ease the view away. The part stays readable from any other
// point of it, and by the arrow keys.
function PartHover({
    parts,
    views,
    elements,
    onPick,
}: {
    parts: readonly BoardPart[];
    views: ViewStore;
    elements: () => readonly ExcalidrawElement[];
    onPick: (part: number) => void;
}) {
    const vp = useSyncExternalStore(views.subscribe, views.get);
    const root = useRef<HTMLDivElement>(null);
    // the scene getter as of the last render, so the listeners below are not set again each time the canvas renders
    const sceneRef = useRef(elements);
    sceneRef.current = elements;
    const [hover, setHover] = useState<number | null>(null);
    const small = vp != null && parts.length > 0 && vp.zoom < READ_ZOOM * 0.95;
    useEffect(() => {
        const wrap = root.current?.parentElement;
        if (wrap == null || !small) {
            setHover(null);
            return;
        }
        const onMove = (e: PointerEvent) => {
            const at = views.get();
            const onDrawing =
                e.target instanceof HTMLCanvasElement ||
                (e.target instanceof Node && root.current?.contains(e.target) === true);
            if (at == null || e.buttons !== 0 || !onDrawing) {
                setHover(null);
                return;
            }
            const r = wrap.getBoundingClientRect();
            const p = viewToScene(at, e.clientX - r.left, e.clientY - r.top);
            setHover(partUnder(parts, sceneRef.current(), p.x, p.y));
        };
        const onLeave = () => setHover(null);
        wrap.addEventListener("pointermove", onMove, { passive: true });
        wrap.addEventListener("pointerleave", onLeave);
        return () => {
            wrap.removeEventListener("pointermove", onMove);
            wrap.removeEventListener("pointerleave", onLeave);
        };
    }, [parts, views, small]);
    const p = hover != null ? parts[hover] : undefined;
    const outline = small && p != null && vp != null ? partOnView(p, vp) : null;
    return (
        <div ref={root} data-board-part-hover-layer className="pointer-events-none absolute inset-0 z-[5]">
            {outline != null && hover != null ? (
                <>
                    <div
                        aria-hidden
                        className="absolute rounded-[8px] border-2 border-dashed border-ink-mid"
                        style={{
                            left: outline.left - 8,
                            top: outline.top - 8,
                            width: outline.width + 16,
                            height: outline.height + 16,
                        }}
                    />
                    <button
                        type="button"
                        data-board-part-hover={hover}
                        title="Read this part (→ ← step through them, Esc for the whole drawing)"
                        onClick={() => onPick(hover)}
                        className="pointer-events-auto absolute max-w-[240px] cursor-pointer truncate rounded-full border border-edge-mid bg-surface-raised px-2 py-0.5 text-[11.5px] text-secondary shadow-popover-line hover:bg-surface-hover hover:text-primary"
                        style={{ left: Math.max(8, outline.left), top: Math.max(64, outline.top + 4) }}
                    >
                        Read <span className="text-primary">{p!.label}</span>
                    </button>
                </>
            ) : null}
        </div>
    );
}
