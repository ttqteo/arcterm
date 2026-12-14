// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The cockpit's side of a file window's Open in Code (docs/superpowers/specs/2026-12-14-file-window-design.md, decision 8):
// the window's page has no Code surface, so it emits `filewindow:open-code` to the main window with the file and its line, and
// this bridge opens it the way the File tab's Open in Code does (openRefInCode), then raises the main window, as the Sidecar
// bridge does after an open. Mounted once, in the cockpit shell.

import { pushToast } from "@/app/cockpit/notificationstore";
import { showMain } from "@/app/cockpit/traybridge";
import { openRefInCode } from "@/app/view/agents/agentrailstore";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { FILE_WINDOW_OPEN_CODE_EVENT, type FileWindowOpenCode } from "@/app/view/filewindow/filewindowquery";
import { fireAndForget } from "@/util/util";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";

// a failure is logged and shown: the press was in another window, which has nothing to say about it
function failed(abs: string, err: unknown): void {
    console.error("file window: opening", abs, "in Code failed", err);
    pushToast({ title: "Could not open the file in Code", message: String(err), level: "error" });
}

async function openInCode(model: AgentsViewModel, open: FileWindowOpenCode): Promise<void> {
    try {
        await openRefInCode(model, {
            abs: open.abs,
            root: open.root,
            ...(open.line != null ? { line: open.line } : {}),
        });
    } catch (err) {
        failed(open.abs, err);
    }
    await showMain(model);
}

export function FileWindowBridge({ model }: { model: AgentsViewModel }) {
    useEffect(() => {
        const unlisten = listen<FileWindowOpenCode>(FILE_WINDOW_OPEN_CODE_EVENT, (e) => {
            const open = e.payload;
            if (open == null || typeof open.abs !== "string" || open.abs === "") {
                console.error("file window: Open in Code came with no file", open);
                return;
            }
            fireAndForget(() => openInCode(model, open));
        });
        unlisten.catch((err) => console.error("file window: cannot listen for Open in Code", err));
        return () => {
            void unlisten.then((off) => off()).catch(() => {});
        };
    }, [model]);
    return null;
}
