// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A file window's own page (src-tauri/src/filewindow.rs opens it as `file-window-<n>`, one per file): it reads and draws one
// file and boots no cockpit. Like Sidecar's page it never loads the store, badges, agent subscriptions or WOS objects, so
// the page's RAM stays that of a document viewer (docs/superpowers/specs/2026-12-14-file-window-design.md "How the window
// is built"). Unlike Sidecar it gets its data from wavesrv itself: it starts only the wsh RPC client, on a route of its
// own, never `bootWaveCore`. Keep that so: frontend/tauri/filewindowimports.test.ts fails when this page's static imports
// reach the agents view, the boot, Monaco or xterm.

import { PanelErrorBoundary } from "@/app/element/errorboundary";
import { renderErrorRootOptions } from "@/app/element/rendererror";
import { globalStore } from "@/app/store/jotaiStore";
import { initWshrpc } from "@/app/store/wshrpcutil";
import { FileWindowApp } from "@/app/view/filewindow/filewindowapp";
import { parseFileWindowQuery } from "@/app/view/filewindow/filewindowquery";
import { loadFonts } from "@/util/fontutil";
import { setPlatform } from "@/util/platformutil";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Provider } from "jotai";
import { createRoot } from "react-dom/client";
import { hlog, installTauriApi, type InitData } from "./api";
import { followZoom } from "./chrome";
import "./tailwind.css";

// WebKit's stack is frames only, without the message line Chromium's starts with.
window.addEventListener("error", (e) => {
    const stack: string | undefined = e.error?.stack;
    hlog("FILE WINDOW ERROR: " + (stack?.includes(e.message) ? stack : `${e.message}\n${stack ?? ""}`));
});
window.addEventListener("unhandledrejection", (e) =>
    hlog("FILE WINDOW UNHANDLED REJECTION: " + (e.reason?.stack ?? String(e.reason)))
);

// what the page says when it has nothing to show: why, in plain words
function Notice({ title, body }: { title: string; body: string }) {
    return (
        <div
            data-file-window-notice
            className="flex h-screen w-screen select-text flex-col items-center justify-center gap-2 bg-background px-10 text-center font-sans"
        >
            <div className="text-[13px] font-semibold text-ink-hi">{title}</div>
            <div className="text-[12px] leading-[1.5] text-ink-mid">{body}</div>
        </div>
    );
}

async function boot(): Promise<void> {
    const root = createRoot(document.getElementById("filewindow")!, renderErrorRootOptions("file window", hlog));
    try {
        const init = await invoke<InitData>("get_init");
        installTauriApi(init);
        setPlatform(init.platform as NodeJS.Platform);
        followZoom();
        loadFonts();
        const query = new URLSearchParams(window.location.search);
        const target = parseFileWindowQuery(window.location.search);
        if (target == null) {
            root.render(
                <Notice
                    title="No file to show"
                    body="This window was opened without a file. Close it and open one again."
                />
            );
            return;
        }
        if (!init.wsEndpoint || !init.webEndpoint) {
            root.render(
                <Notice
                    title="The file cannot be read"
                    body={
                        init.startupError
                            ? `arcterm's backend is not running: ${init.startupError}`
                            : "arcterm's backend has not reported its ports yet. Close this window and open the file again."
                    }
                />
            );
            return;
        }
        // the route is this window's alone: one window's client never answers for another's
        initWshrpc(`filewindow:${getCurrentWindow().label}`, init.authKey || undefined);
        // Under the store the cockpit renders under (cockpit-root.tsx): the shared pieces write `globalStore` (the ⋯ menu's
        // `useMenuButton` sets `contextMenuAtom` there), so a hook that fell back to jotai's default store would never see it.
        root.render(
            <Provider store={globalStore}>
                <PanelErrorBoundary name="This file window" fill="window">
                    <FileWindowApp
                        target={target}
                        pinned={query.get("pinned") === "1"}
                        mac={query.get("frame") === "mac"}
                    />
                </PanelErrorBoundary>
            </Provider>
        );
    } catch (e) {
        hlog("FILE WINDOW BOOT ERROR: " + ((e as Error)?.stack ?? String(e)));
        root.render(<Notice title="This window could not start" body={String((e as Error)?.message ?? e)} />);
    }
}

// the window never scrolls as a whole: the file's own view does
document.body.classList.add("overflow-hidden");
void boot();
