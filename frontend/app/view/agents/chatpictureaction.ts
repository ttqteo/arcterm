// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Copy image and Save image… on a picture in Chat: a copy is a PNG of the picture at its own size, a save is the
// file's own bytes at the place the person picks.

import { pushToast } from "@/app/cockpit/notificationstore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { doneReportPath, localFileUrl } from "@/app/view/jarvis/localimage";
import { getWebServerEndpoint } from "@/util/endpoints";
import { fetch } from "@/util/fetchutil";
import { arrayToBase64 } from "@/util/util";
import { dataUrlPicture, pictureAt, saveName, type ChatPicture } from "./chatpicture";

function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

function toPng(img: HTMLImageElement): Promise<Blob> {
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (ctx == null || canvas.width === 0 || canvas.height === 0) {
        return Promise.reject(new Error("the picture has no size"));
    }
    ctx.drawImage(img, 0, 0);
    return new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b != null ? resolve(b) : reject(new Error("the picture came out empty"))), "image/png")
    );
}

export async function copyPicture(pic: ChatPicture): Promise<void> {
    try {
        if (typeof ClipboardItem === "undefined" || navigator.clipboard?.write == null) {
            throw new Error("this webview can't copy images");
        }
        // the item takes the promise, so the write starts inside the click's user activation
        await navigator.clipboard.write([new ClipboardItem({ "image/png": toPng(pic.img) })]);
    } catch (e) {
        pushToast({ title: "Couldn't copy the image", message: errText(e), level: "error" });
    }
}

/** The picture's own group at the top of a message's context menu; empty when the right-click was not on a picture. */
export function pictureMenuItems(target: unknown): ContextMenuItem[] {
    const pic = pictureAt(target);
    if (pic == null) {
        return [];
    }
    return [
        { label: "Copy image", click: () => void copyPicture(pic) },
        { label: "Save image…", click: () => void savePicture(pic) },
        { type: "separator" },
    ];
}

async function readFile64(path: string): Promise<string> {
    let resp = await fetch(localFileUrl(getWebServerEndpoint(), path));
    const moved = doneReportPath(path);
    if (resp.status === 404 && moved != null) {
        resp = await fetch(localFileUrl(getWebServerEndpoint(), moved));
    }
    if (!resp.ok) {
        throw new Error(resp.status === 404 ? "the file is no longer on disk" : `HTTP ${resp.status}`);
    }
    return arrayToBase64(new Uint8Array(await resp.arrayBuffer()));
}

export async function savePicture(pic: ChatPicture): Promise<void> {
    try {
        const pasted = pic.path == null ? dataUrlPicture(pic.img.src) : null;
        if (pic.path == null && pasted == null) {
            throw new Error("the picture has no file to save");
        }
        const { file, ext } = saveName(pic.name, pasted?.ext ?? "png");
        const { save } = await import("@tauri-apps/plugin-dialog");
        const to = await save({ defaultPath: file, filters: [{ name: "Image", extensions: [ext] }] });
        if (to == null) {
            return;
        }
        const data64 = pasted?.data64 ?? (await readFile64(pic.path!));
        await RpcApi.FileWriteCommand(TabRpcClient, { info: { path: to }, data64 });
        pushToast({ title: "Image saved", message: to, level: "info", check: true });
    } catch (e) {
        pushToast({ title: "Couldn't save the image", message: errText(e), level: "error" });
    }
}
