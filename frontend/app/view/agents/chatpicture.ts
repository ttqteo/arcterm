// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The picture a right-click in Chat landed on, for the menu's Copy image and Save image…. chatlocalimage.tsx's
// PromptThumb marks its <img> with the name to save it under and, for a file on this machine, its path.

export const PICTURE_NAME_ATTR = "data-chat-picture";
export const PICTURE_PATH_ATTR = "data-chat-picture-path";

export type ChatPicture = { img: HTMLImageElement; name: string; path: string | null };

type Closest = { closest(sel: string): Element | null };

export function pictureAt(target: unknown): ChatPicture | null {
    const el = target as Partial<Closest> | null;
    if (el == null || typeof el.closest !== "function") {
        return null;
    }
    const img = el.closest(`img[${PICTURE_NAME_ATTR}]`) as HTMLImageElement | null;
    if (img == null) {
        return null;
    }
    return { img, name: img.getAttribute(PICTURE_NAME_ATTR) ?? "", path: img.getAttribute(PICTURE_PATH_ATTR) };
}

const TYPE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/svg+xml": "svg" };

/** The base64 bytes of a data: URL and the extension of its type; null for any other src. */
export function dataUrlPicture(src: string): { data64: string; ext: string } | null {
    const m = /^data:(image\/[a-z0-9.+-]+)(?:;[^;,]*)*;base64,(.+)$/i.exec(src);
    if (m == null) {
        return null;
    }
    const type = m[1].toLowerCase();
    return { data64: m[2], ext: TYPE_EXT[type] ?? type.slice("image/".length) };
}

/** The file name the save dialog opens with, and its extension; `ext` is for a name that has none (a pasted image). */
export function saveName(name: string, ext: string): { file: string; ext: string } {
    const had = /[^.]\.([a-z0-9]{1,5})$/i.exec(name);
    if (had != null) {
        return { file: name, ext: had[1].toLowerCase() };
    }
    return { file: `${name || "image"}.${ext}`, ext };
}
