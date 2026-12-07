// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A local image file read through wavesrv. A plain <img src> cannot carry the auth header the Tauri webview needs
// (fetchutil.ts), so the bytes are fetched and shown as a blob URL.

import { getWebServerEndpoint } from "@/util/endpoints";
import { fetch } from "@/util/fetchutil";
import { useEffect, useState } from "react";

export type LocalImageStatus = "loading" | "ok" | "missing" | "error";
export type LocalImage = {
    url: string | null;
    status: LocalImageStatus;
    httpStatus?: number;
    width?: number;
    height?: number;
};

export function localFileUrl(endpoint: string, path: string): string {
    return endpoint + "/wave/stream-local-file?path=" + encodeURIComponent(path);
}

export function imageStatus(httpStatus: number): Exclude<LocalImageStatus, "loading"> {
    if (httpStatus === 404) {
        return "missing";
    }
    return httpStatus >= 200 && httpStatus < 300 ? "ok" : "error";
}

// A bug report's folder <data>/reports/<id>/ moves to <data>/reports/done/<id>/ once the report is handled
// (pkg/bugreport, Done), so a picture an agent read from it is at this path afterwards. The id is the press time,
// YYYYMMDD-HHMMSS, with -N when two presses share a second. null for any other path, and for one already under done/.
const REPORT_PATH = /^(.*[\\/]reports)([\\/])(\d{8}-\d{6}(?:-\d+)?)([\\/].+)$/;

export function doneReportPath(path: string): string | null {
    const m = REPORT_PATH.exec(path);
    if (m == null) {
        return null;
    }
    const [, reports, sep, id, rest] = m;
    return `${reports}${sep}done${sep}${id}${rest}`;
}

// The Tauri http plugin's response hands back a blob with no type, whatever Content-Type wavesrv sent. An <img> sniffs
// a PNG or JPEG from its bytes but draws an SVG only from a blob typed image/svg+xml, so the type is put back.
export function typedBlob(b: Blob, contentType: string | null): Blob {
    const type = (contentType ?? "").split(";")[0].trim();
    return b.type !== "" || type === "" ? b : new Blob([b], { type });
}

// a file wavesrv serves, as a blob: URL for an <img>, null while its bytes come. The packaged app's CSP lets an <img>
// load 'self', data: and blob: only (the dev app applies none), so one pointed at wavesrv draws nothing there
export function useBlobSrc(url: string | null): { src: string | null; failed: boolean } {
    const [blob, setBlob] = useState<{ from: string; src: string | null; failed: boolean } | null>(null);
    useEffect(() => {
        if (url == null) {
            return;
        }
        let live = true;
        let made: string | null = null;
        fetch(url)
            .then((resp) =>
                resp.ok
                    ? resp.blob().then((b) => typedBlob(b, resp.headers.get("content-type")))
                    : Promise.reject(new Error(`HTTP ${resp.status}`))
            )
            .then((b) => {
                made = URL.createObjectURL(b);
                if (live) {
                    setBlob({ from: url, src: made, failed: false });
                } else {
                    URL.revokeObjectURL(made);
                }
            })
            .catch(() => live && setBlob({ from: url, src: null, failed: true }));
        return () => {
            live = false;
            if (made != null) {
                URL.revokeObjectURL(made);
            }
        };
    }, [url]);
    // the previous url's blob is revoked by now: it reads as still loading
    return blob?.from === url ? { src: blob.src, failed: blob.failed } : { src: null, failed: false };
}

// A picture read once, while something draws it and for a while after: a Chat drawn again (a switch back to its agent)
// shows its pictures at once instead of fetching and decoding each again, which held the main thread about 0.1 s on a
// switch to an agent with one (createImageBitmap, createObjectURL; 2026-12-06), and drew each a frame late, moving
// what was under it. The last `idle` no longer drawn stay, their blob URLs revoked as they go.
export type KeptImage = { url: string; width: number; height: number; refs: number };

export class ImageKeep {
    private readonly kept = new Map<string, KeptImage>();
    constructor(
        private readonly idle: number,
        private readonly revoke: (url: string) => void
    ) {}

    /** The picture kept for `path`, now held by one more reader; undefined when none is kept. */
    take(path: string): KeptImage | undefined {
        const k = this.kept.get(path);
        if (k != null) {
            k.refs++;
        }
        return k;
    }

    /** Keeps a picture just read, held by its reader; one another reader put meanwhile is taken instead (and `url`
     *  revoked). */
    put(path: string, image: Omit<KeptImage, "refs">): KeptImage {
        const had = this.take(path);
        if (had != null) {
            this.revoke(image.url);
            return had;
        }
        const k = { ...image, refs: 1 };
        this.kept.set(path, k);
        return k;
    }

    /** One reader of `path` let go of `k`; with none left it is the newest idle one, and the oldest past `idle` go. */
    release(path: string, k: KeptImage): void {
        k.refs = Math.max(0, k.refs - 1);
        if (k.refs > 0 || this.kept.get(path) !== k) {
            return;
        }
        this.kept.delete(path);
        this.kept.set(path, k);
        const idle = [...this.kept].filter(([, v]) => v.refs === 0);
        for (const [p, v] of idle.slice(0, Math.max(0, idle.length - this.idle))) {
            this.kept.delete(p);
            this.revoke(v.url);
        }
    }

    /** The picture kept for `path`, not held: what a first render shows before its effect takes it. */
    peek(path: string): KeptImage | undefined {
        return this.kept.get(path);
    }
}

const IDLE_IMAGES = 16;
const images = new ImageKeep(IDLE_IMAGES, (url) => URL.revokeObjectURL(url));
const LOADING: LocalImage = { url: null, status: "loading" };
const shown = (k: KeptImage): LocalImage => ({ url: k.url, status: "ok", width: k.width, height: k.height });

export function useLocalImage(path: string): LocalImage {
    // peeked, not taken: the effect below takes it, and a render React throws away holds nothing
    const [image, setImage] = useState<LocalImage>(() => {
        const k = images.peek(path);
        return k == null ? LOADING : shown(k);
    });
    useEffect(() => {
        let cancelled = false;
        let held: KeptImage | undefined = images.take(path);
        if (held != null) {
            const k = held;
            setImage((prev) => (prev.url === k.url ? prev : shown(k)));
            return () => images.release(path, k);
        }
        setImage(LOADING);
        (async () => {
            try {
                let resp = await fetch(localFileUrl(getWebServerEndpoint(), path));
                const moved = doneReportPath(path);
                if (imageStatus(resp.status) === "missing" && moved != null) {
                    resp = await fetch(localFileUrl(getWebServerEndpoint(), moved));
                }
                const status = imageStatus(resp.status);
                if (status !== "ok") {
                    if (!cancelled) {
                        setImage({ url: null, status, httpStatus: resp.status });
                    }
                    return;
                }
                const blob = await resp.blob();
                const bitmap = await createImageBitmap(blob);
                const { width, height } = bitmap;
                bitmap.close();
                if (cancelled) {
                    return;
                }
                held = images.put(path, { url: URL.createObjectURL(blob), width, height });
                setImage(shown(held));
            } catch (e) {
                console.error("final-shots: cannot load", path, e);
                if (!cancelled) {
                    setImage({ url: null, status: "error" });
                }
            }
        })();
        return () => {
            cancelled = true;
            if (held != null) {
                images.release(path, held);
            }
        };
    }, [path]);
    return image;
}
