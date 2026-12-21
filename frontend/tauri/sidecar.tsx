// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Sidecar window's own page (src-tauri/src/sidecar.rs opens it as the "sidecar" window): it draws the
// SidecarSnapshot the main window's bridge emits as sidecar:snapshot and emits each click as sidecar:act. Like the tray
// popover's page (tray.tsx) it never boots the cockpit, the wsh client, WOS or a store: the main window owns all of
// them, and a second copy here would cost its RAM again. Spec 2026-11-13-sidecar-design.md, section 2.

import { installSidecarCensus, noteSidecarSnapshot } from "@/app/cockpit/sidecarcensus";
import { SidecarDashboard } from "@/app/cockpit/sidecardashboard";
import {
    layoutFor,
    resourcesColumnFor,
    type FormChange,
    type ResourcesColumn,
    type SidecarLayout,
} from "@/app/cockpit/sidecarlayout";
import { SidecarMachineContext } from "@/app/cockpit/sidecarmachine";
import { coreTone, frameOf, frameReason, screenState, waitingLine, waitingText } from "@/app/cockpit/sidecarpagemodel";
import { barMachine, resourcesFor, resourcesLost } from "@/app/cockpit/sidecarresources";
import {
    SidecarResourcesColumn,
    SidecarResourcesPanel,
    type ResourcesNotice,
} from "@/app/cockpit/sidecarresourcespanel";
import { NATIVE_MAC_FRAME, SidecarTitleBar, toggleSidecarFullscreen } from "@/app/cockpit/sidecartitlebar";
import {
    SIDECAR_ACT_EVENT,
    SIDECAR_MACHINE_EVENT,
    SIDECAR_SNAPSHOT_EVENT,
    type SidecarAct,
    type SidecarForm,
    type SidecarMachine,
    type SidecarResources,
    type SidecarSnapshot,
} from "@/app/cockpit/sidecartypes";
import { PanelErrorBoundary } from "@/app/element/errorboundary";
import { renderErrorRootOptions } from "@/app/element/rendererror";
import { useApplyCockpitTheme } from "@/app/view/agents/themestore";
import { loadFonts } from "@/util/fontutil";
import { cn } from "@/util/util";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { hlog } from "./api";
import "./tailwind.css";

// the main window may start after this page (a reopened Sidecar loads first): until a snapshot arrives the page asks
// again, so either launch order shows the dashboard
const HELLO_RETRY_MS = 2000;
// ages are minutes and hours: a redraw every 30 s keeps them honest at no other cost
const CLOCK_TICK_MS = 30_000;
// while the resource panel is open the host is asked again which processes draw the page: a renderer that crashed and
// came back is a new pid
const PIDS_REFRESH_MS = 15_000;

function send(act: SidecarAct): void {
    emit(SIDECAR_ACT_EVENT, act).catch((err) => console.error("sidecar: could not send", act.kind, err));
}

interface Heard {
    snap: SidecarSnapshot;
    at: number; // Date.now() when it arrived
}

// the form the page shows until the host has answered: the full Sidecar, unpinned
const FULL_FORM: SidecarForm = { small: false, pinned: false };

// The layout follows the window's width against its screen's (one pure rule, no hysteresis), so a drag across the line
// just switches and nothing reloads: the same snapshot feeds the full form (the "wall" layout) and the small one, which
// are one component and so keep one selection. The screen is read again on each resize, since a move to a screen of
// another scale resizes the page. A wide wall also has its Resources column (`resourcesColumnFor`), from the window's
// width and height, which set the full form's root font size.
interface PageLayout {
    layout: SidecarLayout;
    column: ResourcesColumn | null;
}

function readLayout(): PageLayout {
    const layout = layoutFor(window.innerWidth, window.screen?.availWidth);
    const column = layout === "wall" ? resourcesColumnFor(window.innerWidth, window.innerHeight) : null;
    return { layout, column };
}

function samePageLayout(a: PageLayout, b: PageLayout): boolean {
    return a.layout === b.layout && a.column?.width === b.column?.width && a.column?.zoom === b.column?.zoom;
}

function useLayout(): PageLayout {
    const [layout, setLayout] = useState<PageLayout>(readLayout);
    useEffect(() => {
        const onResize = () => {
            const next = readLayout();
            setLayout((prev) => (samePageLayout(prev, next) ? prev : next));
        };
        window.addEventListener("resize", onResize);
        onResize();
        return () => window.removeEventListener("resize", onResize);
    }, []);
    return layout;
}

// The host's form (the S button's small form, the pin) is the host's to keep: the page reads it once at load and takes the
// host's answer to each change. A failure is logged and the state left as it was: a read that fails reads as the full
// Sidecar, a press that fails changes nothing.
function useSidecarForm(): [SidecarForm, (change: FormChange) => void] {
    const [form, setForm] = useState<SidecarForm>(FULL_FORM);
    useEffect(() => {
        let live = true;
        invoke<SidecarForm>("sidecar_form", { change: null })
            .then((f) => live && setForm(f))
            .catch((err) => console.error("sidecar: reading the window's form failed", err));
        return () => {
            live = false;
        };
    }, []);
    const change = useCallback((change: FormChange) => {
        invoke<SidecarForm>("sidecar_form", { change })
            .then(setForm)
            .catch((err) => console.error("sidecar: changing the window's form failed", err));
    }, []);
    return [form, change];
}

// The resources: closed at first, in both forms. While Resources is open (the title bar's figures press it) the page tells
// the main window's bridge (which then polls the Resource Manager) with the pids the host says draw this page, and again
// as they change; once it is closed, it tells the bridge to stop. A pid read that fails leaves Sidecar's own row
// unmeasured, the rest as it is. It stays as it is when the window changes form or width, and never closes by itself.
// The page asks only once it has heard its first snapshot (`answered`): the bridge answers a hello by shutting the
// resource panel ("a reloaded page starts with its panel shut", sidecarbridge.tsx), so an open act that reaches it before
// the hello is wiped. A snapshot heard means the page's hello was answered; the panel still shows at once (measuring)
// from the page's own state, whatever the bridge has heard. The bridge also says hello on its own when it mounts with
// Sidecar open, which can land after the open act: a later snapshot with no resources asks again (`resourcesLost`). Each
// opening is numbered (`session`), the bridge sends the number back on the resources, and the page draws only the
// resources of its current opening (`resourcesFor`): a snapshot sent before the bridge heard the last close still holds
// the closed panel's history. A wide wall's Resources column (`column`) wants the readings as the open view does, so
// while it shows the page asks for them with no click: the view opened over it is the same opening, not a new one.
function useResourcesPanel(
    heard: Heard | null,
    visible: boolean,
    column: boolean
): [boolean, () => void, () => void, SidecarResources | undefined] {
    const [open, setOpen] = useState(false);
    // a hidden page asks for no readings: the panel (or the column) stays and asks again once it shows
    const want = (open || column) && heard != null && visible;
    // a new number the render `want` turns on, so that render already measures instead of drawing the last opening's
    const [session, setSession] = useState(0);
    const [wanted, setWanted] = useState(false);
    if (want !== wanted) {
        setWanted(want);
        if (want) {
            setSession((s) => s + 1);
        }
    }
    // the last open act: its pids, to ask again with, and when it went
    const asked = useRef<{ pids: number[]; at: number }>({ pids: [], at: 0 });
    const ask = useCallback(
        (pids: number[]) => {
            asked.current = { pids, at: Date.now() };
            send({ kind: "resources", open: true, pids, ask: session });
        },
        [session]
    );
    useEffect(() => {
        if (!want) {
            return;
        }
        let live = true;
        let last = "";
        const tell = () => {
            invoke<number[]>("sidecar_pids")
                .catch((err) => {
                    console.error("sidecar: reading the page's processes failed", err);
                    return [] as number[];
                })
                .then((pids) => {
                    const key = pids.join(",");
                    if (live && key !== last) {
                        last = key;
                        ask(pids);
                    }
                });
        };
        // the panel shows at once (measuring) while the pids are read
        ask([]);
        tell();
        const timer = setInterval(tell, PIDS_REFRESH_MS);
        return () => {
            live = false;
            clearInterval(timer);
            send({ kind: "resources", open: false, pids: [] });
        };
    }, [want, ask]);
    useEffect(() => {
        if (heard != null && resourcesLost(want, heard.snap, heard.at, asked.current.at)) {
            ask(asked.current.pids);
        }
    }, [heard, want, ask]);
    const toggle = useCallback(() => setOpen((o) => !o), []);
    const close = useCallback(() => setOpen(false), []);
    return [open, toggle, close, want ? resourcesFor(heard?.snap.resources, session) : undefined];
}

function readVisible(): boolean {
    return document.visibilityState !== "hidden";
}

// Whether the page shows: WebKit and WebView2 call it hidden when the window is minimized, on another Space or desktop,
// or covered whole. Hidden, the page tells the bridge, which then sends it nothing: each snapshot is parsed and drawn
// here, and Sidecar's heap climbs with them. It tells only once a snapshot has come (the hello has been answered, and
// the hello is what makes the bridge treat the page as shown).
function useVisible(answered: boolean): boolean {
    const [visible, setVisible] = useState(readVisible);
    useEffect(() => {
        const onChange = () => setVisible(readVisible());
        document.addEventListener("visibilitychange", onChange);
        return () => document.removeEventListener("visibilitychange", onChange);
    }, []);
    // what the bridge holds: shown, from the hello on; it hears only a change
    const told = useRef(true);
    useEffect(() => {
        if (answered && visible !== told.current) {
            told.current = visible;
            send({ kind: "visible", visible });
        }
    }, [answered, visible]);
    return visible;
}

// End task on an other app's row, once the row has asked
function endApp(name: string): void {
    send({ kind: "endapp", name });
}

// why the alert frame is up, for the Resources view that covers the dashboard showing it
function alertOf(snap: SidecarSnapshot): ResourcesNotice | null {
    const frame = frameOf(screenState(snap));
    const text = frameReason(snap);
    return frame === "none" || text == null ? null : { key: "alert", tone: frame, text };
}

// why the number says something waits, for the Resources view that covers it: `1 needs you · <who>`, the agent (or the
// item's source) that has waited longest. A slow need and an ask already answered make no line; a failed need makes it red.
function needsNoticeOf(snap: SidecarSnapshot): ResourcesNotice | null {
    const line = waitingLine(snap.needs);
    if (line == null) {
        return null;
    }
    return { key: "needs", tone: coreTone(snap) === "error" ? "error" : "warning", text: waitingText(line) };
}

// the lines above Resources: the alert's, then `needs you`; two lines when both hold
function noticesOf(snap: SidecarSnapshot | undefined): ResourcesNotice[] {
    if (snap == null) {
        return [];
    }
    return [alertOf(snap), needsNoticeOf(snap)].filter((n): n is ResourcesNotice => n != null);
}

function SidecarRoot() {
    useApplyCockpitTheme();
    const [heard, setHeard] = useState<Heard | null>(null);
    // the machine figures, apart: a snapshot sets them, and so does a sidecar:machine between two (sidecarmachine.ts)
    const [machine, setMachine] = useState<SidecarMachine | undefined>(undefined);
    const { layout, column } = useLayout();
    const wall = layout === "wall";
    const [form, changeForm] = useSidecarForm();
    const visible = useVisible(heard != null);
    const [resourcesOpen, toggleResources, closeResources, resources] = useResourcesPanel(
        heard,
        visible,
        column != null
    );
    // Date.now() too: the dashboard adds (clock - heard.at) to the snapshot's own `now`, so the two must share one clock
    const [clock, setClock] = useState(() => Date.now());

    useEffect(() => {
        let live = true;
        let answered = false;
        let retry: ReturnType<typeof setInterval> | undefined;
        const unlisten = listen<SidecarSnapshot>(SIDECAR_SNAPSHOT_EVENT, (e) => {
            answered = true;
            noteSidecarSnapshot(e.payload);
            const at = Date.now();
            setHeard({ snap: e.payload, at });
            setMachine(e.payload.machine);
            // a snapshot's arrival is an age reading too, or the age would lag by up to a tick
            setClock(at);
        });
        const unlistenMachine = listen<SidecarMachine>(SIDECAR_MACHINE_EVENT, (e) => setMachine(e.payload));
        // the hello goes out once the listener is registered, so its answer cannot arrive before anything hears it
        unlisten
            .then(() => {
                if (!live) {
                    return;
                }
                const hello = () => {
                    if (answered) {
                        clearInterval(retry);
                        return;
                    }
                    send({ kind: "hello" });
                };
                hello();
                retry = setInterval(hello, HELLO_RETRY_MS);
            })
            .catch((err) => console.error("sidecar: cannot listen for snapshots", err));
        const tick = setInterval(() => setClock(Date.now()), CLOCK_TICK_MS);
        return () => {
            live = false;
            clearInterval(retry);
            clearInterval(tick);
            void unlisten.then((off) => off()).catch(() => {});
            void unlistenMachine.then((off) => off()).catch(() => {});
        };
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "F11") {
                return;
            }
            e.preventDefault();
            toggleSidecarFullscreen().catch((err) => console.error("sidecar: toggling full screen failed", err));
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    return (
        // the only motion is the dashboard's own (the spec's Motion section: a waiting item's ping, a row's reveal, the
        // frame's and the number's colour); the base layer's button transitions go, so a button never moves on its own.
        // Nothing in Sidecar is text to copy (it has no input either), so no drag or Cmd+A paints a selection over it.
        <div className="relative flex h-screen w-screen select-none flex-col overflow-hidden bg-background font-sans text-primary [&_button]:transition-none">
            {/* while Resources is open the bar's CPU is the chart's own latest reading, so the two figures on screen match;
                the dashboard below keeps the machine as GetMachineStats said it */}
            <SidecarTitleBar
                machine={barMachine(machine, resources)}
                strain={heard?.snap.strain}
                layout={layout}
                form={form}
                onForm={changeForm}
                resourcesOpen={resourcesOpen}
                onResources={toggleResources}
            />
            {/* the body under the bar: Resources covers it as a tab would, in both forms, while the dashboard stays
                mounted under it (its alert frame, fixed over the whole window, keeps showing). A wide wall has the
                Resources column on the dashboard's right; the open view covers it too. */}
            <div className="relative flex min-h-0 flex-1">
                {/* under the Resources view the dashboard is not drawn (visibility: hidden), only kept mounted: drawn, it
                    held a full-window layer of its own on a Retina screen, ~8 MB more of WebKit's graphics. Its alert
                    frame sets itself visible, so it still shows over the view. It takes no keys while covered
                    (`active`): 1-9 must never answer a question the person cannot see. */}
                <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", resourcesOpen && "invisible")}>
                    <SidecarMachineContext.Provider value={machine}>
                        {heard == null ? (
                            <div data-sidecar-waiting role="status" className="flex flex-1 items-center justify-center">
                                <span className="text-[13px] text-muted">Waiting for arcterm…</span>
                            </div>
                        ) : (
                            <SidecarDashboard
                                snap={heard.snap}
                                receivedAt={heard.at}
                                clock={clock}
                                layout={layout}
                                active={!resourcesOpen}
                                send={send}
                            />
                        )}
                    </SidecarMachineContext.Provider>
                </div>
                {column != null && heard != null && !resourcesOpen && (
                    <SidecarResourcesColumn
                        resources={resources}
                        width={column.width}
                        zoom={column.zoom}
                        onEnd={endApp}
                    />
                )}
                {resourcesOpen && (
                    <SidecarResourcesPanel
                        resources={resources}
                        wide={wall}
                        notices={noticesOf(heard?.snap)}
                        onClose={closeResources}
                        onEnd={endApp}
                    />
                )}
            </div>
        </div>
    );
}

// The alert frame (an inset edge over the whole window) is rounded, never sharp: it takes `--sidecar-corner` as its
// radius, so its stroke follows the window's own corners. A native Mac window's
// radius is the host's to read (`sidecar_corner`, AppKit's own: 16px on macOS 26 and later, where a 12px frame left the
// window's rounder corner cutting its stroke away); 12px until it answers, or when it cannot. On Windows (10 and 11
// alike) the frame is 8px whatever the window's state, a maximized or full-screen one included, so nothing reads the
// window or listens to its resizes for it.
const MAC_CORNER = "12px";
const WIN_CORNER = "8px";

function setCorner(px: string): void {
    document.documentElement.style.setProperty("--sidecar-corner", px);
}

loadFonts();
setCorner(NATIVE_MAC_FRAME ? MAC_CORNER : WIN_CORNER);
if (NATIVE_MAC_FRAME) {
    invoke<number | null>("sidecar_corner")
        .then((r) => r != null && r > 0 && setCorner(`${r}px`))
        .catch((err) => console.error("sidecar: reading the window's corner failed", err));
}
// the window never scrolls: the dashboard is drawn to fit it, and its left side and its list scroll inside themselves
document.body.classList.add("overflow-hidden");
installSidecarCensus();
createRoot(document.getElementById("sidecar")!, renderErrorRootOptions("sidecar", hlog)).render(
    <PanelErrorBoundary name="Sidecar" fill="window">
        <SidecarRoot />
    </PanelErrorBoundary>
);
