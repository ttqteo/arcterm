import { invoke } from "@tauri-apps/api/core";
import { useEffect, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import "./tailwind.css";
import { bootWaveCore } from "@/app/boot/boot-core";
import { CockpitRoot } from "@/app/cockpit/cockpit-root";
import { BUILD_COMMIT, deriveVersionInfo, versionInfoAtom } from "@/app/cockpit/versioninfo";
import { PanelErrorBoundary } from "@/app/element/errorboundary";
import { installHiddenMotion } from "@/app/element/pagehidden";
import { renderErrorRootOptions } from "@/app/element/rendererror";
import { globalStore } from "@/app/store/jotaiStore";
import { installVaultSyncTriggers } from "@/app/store/vaultsync";
import { setServiceProbe } from "@/app/store/wos";
import { setWSRecvProbe } from "@/app/store/ws";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { installChatDrafts } from "@/app/view/agents/chatdraftsstore";
import { hlog, installTauriApi, type InitData } from "./api";
import { installChromeListeners } from "./chrome";
import { resolveBootIds } from "./bootids";
import {
    framesCover,
    launchFrame,
    launchLine,
    longFrameLine,
    longTaskLine,
    pageNow,
    type LaunchFrame,
    type LongTask,
} from "./launchmarks";
import { trafficLine, wsLabel, type TrafficRecord } from "./launchtraffic";
import { installStallWatch, type LongFrame } from "./stallwatch";
import { probeWebGL } from "@/app/view/jarvis/glprobe";
import { loadFonts } from "@/util/fontutil";

// WebKit (the macOS webview) has no requestIdleCallback; termwrap's terminal-state cache runs on it.
if (!window.requestIdleCallback) {
    window.requestIdleCallback = (cb) =>
        window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 0 }), 1) as unknown as number;
    window.cancelIdleCallback = (id) => window.clearTimeout(id);
}

// React's dev build logs every component render as a performance.measure entry, and the page keeps them all: a dev
// app up 59 hours held 8.58M of them, 1.1 GB of Blink heap and 3.8 GB of renderer working set (2026-11-09). A
// DevTools Performance recording reads the trace, not this buffer, so clearing it loses nothing.
if (import.meta.env.DEV) {
    window.setInterval(() => performance.clearMeasures(), 60_000);
}

// WebKit's stack is frames only, without the message line Chromium's starts with.
window.addEventListener("error", (e) => {
    const stack: string | undefined = e.error?.stack;
    hlog("WINDOW ERROR: " + (stack?.includes(e.message) ? stack : `${e.message}\n${stack ?? ""}`));
});
window.addEventListener("unhandledrejection", (e) => hlog("UNHANDLED REJECTION: " + (e.reason?.stack ?? String(e.reason))));

// The webview's own drag-drop is off (tauri.conf.json), so a file dropped where no drop zone takes it would make the
// webview open the file in place of the cockpit. These run last (bubbling, on window): a drag of files no zone accepted
// is refused here, with the no-drop cursor, and a drop no zone took is cancelled.
const dragHoldsFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
window.addEventListener("dragover", (e) => {
    if (!e.defaultPrevented && dragHoldsFiles(e) && e.dataTransfer != null) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "none";
    }
});
window.addEventListener("drop", (e) => {
    if (!e.defaultPrevented && dragHoldsFiles(e)) {
        e.preventDefault();
    }
});

// the page's launch marks, epoch ms: when the webview began loading the page, then when this module ran
const pageMarks: [string, number][] = [
    ["page", performance.timeOrigin],
    ["script", pageNow()],
];

// the main thread's long tasks until the first frame, to tell a heavy first render from a thread busy with something
// else; WebKit has no longtask entries (null)
const longTasks: LongTask[] | null = PerformanceObserver.supportedEntryTypes?.includes("longtask") ? [] : null;
const addLongTasks = (entries: PerformanceEntryList) => {
    for (const e of entries) {
        longTasks?.push([performance.timeOrigin + e.startTime, e.duration]);
    }
};
const longTaskObserver = longTasks && new PerformanceObserver((list) => addLongTasks(list.getEntries()));
longTaskObserver?.observe({ type: "longtask", buffered: true });

// the long animation frames until the first frame: they also count the style, layout and paint a long task leaves out
const longFrames: LaunchFrame[] | null = PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")
    ? []
    : null;
// called after each batch of long frames that comes in, while the launch waits for the first frame's entry
let onLongFrames: (() => void) | null = null;
const addLongFrames = (entries: PerformanceEntryList) => {
    for (const e of entries) {
        longFrames?.push(launchFrame(e as unknown as LongFrame, performance.timeOrigin));
    }
    onLongFrames?.();
};
const longFrameObserver = longFrames && new PerformanceObserver((list) => addLongFrames(list.getEntries()));
longFrameObserver?.observe({ type: "long-animation-frame", buffered: true });

// what wavesrv sent the page until the first frame, to tell a main thread full of messages from one full of rendering
const traffic: TrafficRecord[] = [];
// a launch that never paints (a window hidden for hours) stops counting here
const TRAFFIC_RECORDS_MAX = 50_000;
const keepTraffic = (r: TrafficRecord) => {
    if (traffic.length < TRAFFIC_RECORDS_MAX) traffic.push(r);
};
setWSRecvProbe((msg, chars, start, ms) =>
    keepTraffic({
        at: performance.timeOrigin + start,
        kind: "ws",
        label: wsLabel(msg, (reqid) => TabRpcClient?.openRpcs.get(reqid)?.command),
        bytes: chars,
        ms,
    })
);
setServiceProbe((method, start, ms) =>
    keepTraffic({ at: performance.timeOrigin + start, kind: "service", label: method, bytes: 0, ms })
);
const stopTraffic = () => {
    setWSRecvProbe(null);
    setServiceProbe(null);
};

// the most the long frames line waits for the first frame's entry: a first frame under 50 ms never has one
const FIRST_FRAME_ENTRY_WAIT_MS = 2000;

// an observer's callback runs a task after the entries are queued: the ones queued just before the first frame are
// still in its buffer, and takeRecords hands them over before the disconnect drops them
const stopLongTasks = () => {
    if (longTaskObserver) {
        addLongTasks(longTaskObserver.takeRecords());
        longTaskObserver.disconnect();
    }
};
const stopLongFrames = () => {
    onLongFrames = null;
    if (longFrameObserver) {
        addLongFrames(longFrameObserver.takeRecords());
        longFrameObserver.disconnect();
    }
};

// Calls `done` once one of the long frames ran through `raf`, or after FIRST_FRAME_ENTRY_WAIT_MS. Chromium hands over
// the first frame's entry some time after the task that marks the frame (two launches on 2026-11-30 logged a 457 and a
// 572 ms long task in that frame and no frame entry for it), so the line written at the frame would leave it out.
const whenFirstFrameEntry = (raf: number, done: () => void) => {
    if (longFrameObserver) addLongFrames(longFrameObserver.takeRecords());
    if (longFrames == null || framesCover(longFrames, raf)) {
        done();
        return;
    }
    let called = false;
    const once = () => {
        if (called) return;
        called = true;
        window.clearTimeout(timer);
        onLongFrames = null;
        done();
    };
    const timer = window.setTimeout(once, FIRST_FRAME_ENTRY_WAIT_MS);
    onLongFrames = () => {
        if (framesCover(longFrames, raf)) once();
    };
};

// Once, after the frame that shows the cockpit's first commit is painted: the layout effect runs as React commits
// (CockpitRoot, rendered before it, is committed by then), the rAF before that frame paints and the task it queues
// after. A window that starts hidden paints nothing, so its mark waits until it shows.
function FirstFrame({ onCommit, onFrame }: { onCommit: () => void; onFrame: (raf: number) => void }) {
    useLayoutEffect(onCommit, []);
    useEffect(() => {
        const id = requestAnimationFrame(() => {
            const raf = pageNow();
            window.setTimeout(() => onFrame(raf), 0);
        });
        return () => cancelAnimationFrame(id);
    }, []);
    return null;
}

// the boot's phase for a CDP check (bootmark.ts)
const markBoot = (phase: "started" | "rendered" | "failed", error?: string) => {
    if (window.__arcBoot) {
        window.__arcBoot.phase = phase;
        if (error) window.__arcBoot.error = error;
    }
};

async function boot() {
    markBoot("started");
    try {
        const init = await invoke<InitData>("get_init");
        pageMarks.push(["init", pageNow()]);
        installTauriApi(init);
        installChromeListeners();
        loadFonts(); // register the bundled fonts (fonts swap in on load)
        hlog("init: ws=" + init.wsEndpoint + " web=" + init.webEndpoint + " version=" + init.version);
        // a slow machine's report says from this line whether its webview draws on a GPU (glprobe.ts)
        const gl = probeWebGL();
        hlog(`webgl: ${gl.renderer || "(name withheld)"}${gl.software ? " (software: Jarvis starts as Sprout)" : ""}`);

        const version = deriveVersionInfo(init.appVersion, init.version, init.buildTime, init.platform, BUILD_COMMIT);
        globalStore.set(versionInfoAtom, version);
        if (version.mismatch) {
            // not fatal: an old wavesrv boots fine and only fails once the frontend calls a command
            // it doesn't have. Say so here and in the app bar so the cause isn't a mystery later.
            hlog(
                `VERSION MISMATCH: app ${version.app} vs wavesrv ${version.server} — dist/bin is stale, run \`task build:backend\``
            );
        }
        if (!init.webEndpoint && init.startupError) {
            throw new Error("backend unavailable: " + init.startupError);
        }
        if (!init.webEndpoint) {
            // wavesrv never reported its endpoints; without this an empty endpoint builds
            // http:///wave/service, which the URL parser rewrites to host "wave" and the
            // http scope rejects with a misleading "url not allowed" error.
            throw new Error("backend endpoints unavailable: wavesrv did not report its ports (startup timed out)");
        }

        const ids = await resolveBootIds();
        hlog("bootIds: " + JSON.stringify(ids));

        await bootWaveCore({
            tabId: ids.tabId,
            clientId: ids.clientId,
            windowId: ids.windowId,
            activate: true,
        } as WaveInitOpts);

        installVaultSyncTriggers();
        installStallWatch(hlog);
        // what the webview holds three minutes in, beside wavesrv's launch-load summary (launchcensus.ts); loaded after
        // boot, so the stores it reads are not pulled into the boot's import order
        void import("@/app/cockpit/launchcensus").then((m) => m.installLaunchCensus(hlog), (e) => hlog(`[census] not loaded: ${String(e)}`));
        // the drafts being written to agents, kept across a close or reload: back in place before the first render
        installChatDrafts();
        // a hidden window (display asleep while agents run) animates nothing, and showing it again ends what was mid-way
        installHiddenMotion();
        const rendered = pageNow();
        pageMarks.push(["render", rendered]);
        let logged = false;
        // a reload (Ctrl+R, a full HMR reload) runs this again with the shell's old marks and creation time, which would
        // read as a launch tens of seconds long: only the page's first load writes the line
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        let committed = 0;
        const onFirstFrame = (raf: number) => {
            const frame = pageNow();
            stopLongTasks();
            stopTraffic();
            if (logged || (nav && nav.type !== "navigate")) {
                stopLongFrames();
                return;
            }
            logged = true;
            pageMarks.push(["commit", committed], ["raf", raf], ["frame", frame]);
            hlog(launchLine(init.launch, pageMarks));
            const tasks = longTaskLine(init.launch, pageMarks, longTasks, frame);
            if (tasks) hlog(tasks);
            whenFirstFrameEntry(raf, () => {
                stopLongFrames();
                const frames = longFrameLine(init.launch, pageMarks, longFrames, frame, raf);
                if (frames) hlog(frames);
                hlog(
                    trafficLine(traffic, [
                        ["boot", pageMarks[1][1], rendered],
                        ["render-commit", rendered, committed],
                        ["commit-raf", committed, raf],
                        ["raf-frame", raf, frame],
                    ])
                );
                traffic.length = 0;
            });
        };
        createRoot(document.getElementById("main"), renderErrorRootOptions("main", hlog)).render(
            <>
                <PanelErrorBoundary name="arcterm's window" fill="window">
                    <CockpitRoot />
                </PanelErrorBoundary>
                <FirstFrame onCommit={() => (committed = pageNow())} onFrame={onFirstFrame} />
            </>
        );
        hlog("cockpit rendered");
        markBoot("rendered");
    } catch (e: any) {
        hlog("BOOT ERROR: " + (e?.stack ?? e?.message ?? String(e)));
        markBoot("failed", String(e?.message ?? e));
        const el = document.getElementById("main") ?? document.body;
        el.innerHTML = "<pre style='color:#f88;padding:20px'>BOOT ERROR: " + String(e) + "</pre>";
    }
}

boot();
