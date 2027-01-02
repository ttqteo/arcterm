// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Attachments on the New run goal, the chat box and the New agent's Task box: a pasted file is persisted to a wavesrv temp file via
// WriteTempFileCommand, a file picked in the native dialog is referenced where it is, and either reaches the run or the
// agent as a path in its text. Pure helpers below are unit-tested (composerattachments.test.ts); the
// useComposerAttachments hook (impure: RPC + object URLs) is verified over CDP by the new-run-attachments scenario.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { extractClipboardData, MIME_TO_EXT } from "@/app/view/term/termutil";
import { fireAndForget } from "@/util/util";
import base64 from "base64-js";
import { atom, useAtomValue } from "jotai";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from "react";
import type { Runtime } from "./launch";
import { composeTaskWithImages, type TaskWithImages } from "./launcherimages";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "./uploadfile";

// The pasted or dropped file travels base64 in one websocket message, so the cap is uploadfile.ts's (see the reason there).
export const MAX_ATTACHMENT_BYTES = MAX_UPLOAD_BYTES;
export const FILES_HEADER = "Attachments (read these files):"; // chatfiles.ts reads the block back under it

export type AttachmentKind = "image" | "file";
export type AttachmentStatus = "uploading" | "ready" | "error";

export interface Attachment {
    id: string;
    name: string;
    kind: AttachmentKind;
    status: AttachmentStatus;
    size?: number; // unknown for a picked file, which is never read
    path?: string; // absolute path: the temp copy once uploaded, or the picked file itself
    source?: string; // the picked file here, when `path` is its copy on another machine
    previewUrl?: string; // object URL for image thumbnails
    error?: string; // why it failed, shown on the chip
}

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "heic", "heif"]);

// image when the mime says so, else fall back to the extension (dragged/pasted files often have empty type).
export function classifyKind(file: { name: string; type: string }): AttachmentKind {
    if (file.type.startsWith("image/")) {
        return "image";
    }
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    return IMAGE_EXTS.has(ext) ? "image" : "file";
}

// at the cap is allowed; strictly over is rejected before any RPC.
export function isOversize(size: number): boolean {
    return size > MAX_ATTACHMENT_BYTES;
}

// Appends a trailing "read these files" block listing every ready attachment's absolute path. Returns
// `text` unchanged when nothing is ready; when the base text is blank, returns just the block.
export function appendAttachments(text: string, atts: Attachment[]): string {
    return appendFilePaths(
        text,
        readyOf(atts).map((a) => a.path)
    );
}

function readyOf(atts: Attachment[]): (Attachment & { path: string })[] {
    return atts.filter((a): a is Attachment & { path: string } => a.status === "ready" && !!a.path);
}

// the "read these files" block under `text` for these paths; `text` unchanged for none
export function appendFilePaths(text: string, paths: string[]): string {
    if (paths.length === 0) {
        return text;
    }
    const block = `${FILES_HEADER}\n` + paths.map((p) => `- ${p}`).join("\n");
    return text.trim() ? `${text}\n\n${block}` : block;
}

// the paths of the ready attachments, images apart from the other files
export function readyPaths(atts: Attachment[]): { images: string[]; files: string[] } {
    const ready = readyOf(atts);
    return {
        images: ready.filter((a) => a.kind === "image").map((a) => a.path),
        files: ready.filter((a) => a.kind !== "image").map((a) => a.path),
    };
}

// A new agent's first prompt with what rides it (the New dialog's launch, and a held agent's Start now): the other files
// as the "read these files" block, then the images as composeTaskWithImages puts them (codex starting fresh takes them as
// --image after the prompt, the rest as the "Attached images:" block)
export function composeLaunchTask(
    runtime: Runtime,
    task: string,
    images: string[],
    files: string[],
    resuming: boolean
): TaskWithImages {
    return composeTaskWithImages(runtime, appendFilePaths(task.trim(), files), images, resuming);
}

// A message to an agent with its attachments: other files as the "read these files" block (appendAttachments), and
// images last as the "Attached images:" block a launch's task carries (composeTaskWithImages), which chat draws as
// pictures in your bubble (splitAttachedImages reads it back only as the message's last lines). Ready ones only.
export function messageWithAttachments(text: string, atts: Attachment[]): string {
    const { images, files } = readyPaths(atts);
    return composeTaskWithImages("claude", appendFilePaths(text, files), images, false).task;
}

// Picked files are referenced in place, so they are ready at once and carry no size cap. A path already
// attached is skipped, and so is a repeat within the same pick.
export function attachmentsFromPaths(paths: string[], existing: Attachment[]): Attachment[] {
    const seen = new Set(existing.map((a) => a.source ?? a.path).filter((p) => p != null));
    const out: Attachment[] = [];
    for (const path of paths) {
        if (!path || seen.has(path)) {
            continue;
        }
        seen.add(path);
        const name =
            path
                .replace(/[\\/]+$/, "")
                .split(/[\\/]/)
                .pop() || path;
        out.push({ id: crypto.randomUUID(), name, kind: classifyKind({ name, type: "" }), status: "ready", path });
    }
    return out;
}

// The same paths for a box whose agent is on another machine: each is copied there first, so its chip is an upload until
// the copy's path is known, and `source` is the file here.
export function attachmentsToSend(paths: string[], existing: Attachment[]): (Attachment & { source: string })[] {
    return attachmentsFromPaths(paths, existing).map((a) => ({
        ...a,
        status: "uploading",
        path: undefined,
        source: a.path!,
    }));
}

// Why a launch must wait on its attachments, or null. appendAttachments lists only ready ones, so starting past
// an upload in flight or a failed one would drop that file from the goal without a word.
export function attachmentBlocker(atts: Attachment[]): string | null {
    if (atts.some((a) => a.status === "uploading")) {
        return "Attaching…";
    }
    if (atts.some((a) => a.status === "error")) {
        return "Retry or remove the failed attachment";
    }
    return null;
}

export interface UseComposerAttachments {
    attachments: Attachment[];
    addFiles: (files: FileList | File[]) => void; // dropped files, saved as temp copies like a paste
    addPaths: (paths: string[]) => void;
    remove: (id: string) => void;
    retry: (id: string) => void;
    onPaste: (e: ClipboardEvent) => void;
}

// A box given a `draftKey` (the chat box, keyed by its agent) keeps its chips here instead of in its own state, so
// switching to another agent or surface (which unmounts the box) and back finds them as they were; an upload that
// finishes meanwhile still lands on its chip. The Files kept for retry live beside them, by attachment id.
export const attachmentDraftsAtom = atom<ReadonlyMap<string, Attachment[]>>(new Map());
const draftFiles = new Map<string, File>();

type ListUpdate = Attachment[] | ((cur: Attachment[]) => Attachment[]);

function useAttachmentList(draftKey: string | undefined): [Attachment[], (u: ListUpdate) => void] {
    const [local, setLocal] = useState<Attachment[]>([]);
    const drafts = useAtomValue(attachmentDraftsAtom);
    const setDraft = useCallback(
        (u: ListUpdate) => {
            if (draftKey == null) {
                setLocal(u);
                return;
            }
            const all = globalStore.get(attachmentDraftsAtom);
            const next = typeof u === "function" ? u(all.get(draftKey) ?? []) : u;
            const m = new Map(all);
            if (next.length > 0) {
                m.set(draftKey, next);
            } else {
                m.delete(draftKey);
            }
            globalStore.set(attachmentDraftsAtom, m);
        },
        [draftKey]
    );
    return [draftKey == null ? local : (drafts.get(draftKey) ?? NO_ATTACHMENTS), setDraft];
}

const NO_ATTACHMENTS: Attachment[] = [];

/** A box's chips read from outside the box (the New dialog's launch and hold read the Task box's). */
export function draftAttachments(draftKey: string): Attachment[] {
    return globalStore.get(attachmentDraftsAtom).get(draftKey) ?? NO_ATTACHMENTS;
}

/** Puts these chips in a box's draft in place of what it held (a held agent opened in New brings its files back). */
export function setDraftAttachments(draftKey: string, atts: Attachment[]): void {
    clearDraftAttachments(draftKey);
    if (atts.length === 0) {
        return;
    }
    const m = new Map(globalStore.get(attachmentDraftsAtom));
    m.set(draftKey, atts);
    globalStore.set(attachmentDraftsAtom, m);
}

/** Patches one chip of a box's draft; a chip removed meanwhile is left gone. */
export function patchDraftAttachment(draftKey: string, id: string, patch: Partial<Attachment>): void {
    const cur = draftAttachments(draftKey);
    if (!cur.some((a) => a.id === id)) {
        return;
    }
    const m = new Map(globalStore.get(attachmentDraftsAtom));
    m.set(
        draftKey,
        cur.map((a) => (a.id === id ? { ...a, ...patch } : a))
    );
    globalStore.set(attachmentDraftsAtom, m);
}

/** Takes a box's chips off it for a message on its way, their previews kept: freeAttachments once it went, or
 *  putBackAttachments when it did not. */
export function takeDraftAttachments(draftKey: string): Attachment[] {
    const cur = draftAttachments(draftKey);
    const m = new Map(globalStore.get(attachmentDraftsAtom));
    m.delete(draftKey);
    globalStore.set(attachmentDraftsAtom, m);
    return cur;
}

/** The chips of a message that failed, back on the box ahead of the ones added since. */
export function putBackAttachments(draftKey: string, atts: Attachment[]): void {
    if (atts.length === 0) {
        return;
    }
    const m = new Map(globalStore.get(attachmentDraftsAtom));
    m.set(draftKey, [...atts, ...(m.get(draftKey) ?? [])]);
    globalStore.set(attachmentDraftsAtom, m);
}

/** Frees the previews and the Files kept for retry of chips that are off every box. */
export function freeAttachments(atts: Attachment[]): void {
    for (const a of atts) {
        if (a.previewUrl) {
            URL.revokeObjectURL(a.previewUrl);
        }
        draftFiles.delete(a.id);
    }
}

/** Empties a box's draft (a Clear, a launch): its previews are freed, and the Files kept for retry go. */
export function clearDraftAttachments(draftKey: string): void {
    const cur = globalStore.get(attachmentDraftsAtom).get(draftKey);
    if (cur == null) {
        return;
    }
    freeAttachments(cur);
    const m = new Map(globalStore.get(attachmentDraftsAtom));
    m.delete(draftKey);
    globalStore.set(attachmentDraftsAtom, m);
}

/** Where a box keeps its files when its agent is on another machine: each call copies one there and resolves with the
 *  copy's path on that machine. */
export interface AttachmentsElsewhere {
    sendFile(filename: string, data64: string): Promise<string>;
    sendPath(path: string): Promise<string>;
}

// Owns attachment state and its two sources: paste (a temp copy) and picked paths (referenced in place). `keep` writes
// the copies under ~/.arc/attachments, which no temp sweep removes: a chat message names the file, and its bubble shows
// the picture from there long after a sweep would have taken it. `draftKey` keeps the chips across an unmount
// (attachmentDraftsAtom); their image previews are then revoked only on remove, not on unmount. `elsewhere` copies both
// kinds to another machine instead (it must be the same object between renders).
export function useComposerAttachments({
    keep,
    draftKey,
    elsewhere,
}: { keep?: boolean; draftKey?: string; elsewhere?: AttachmentsElsewhere } = {}): UseComposerAttachments {
    const [attachments, setAttachments] = useAttachmentList(draftKey);
    const localFiles = useRef<Map<string, File>>(new Map()); // retained for retry(); not part of the serializable chip
    const filesRef = draftKey == null ? localFiles : { current: draftFiles };
    const previewsRef = useRef<Set<string>>(new Set()); // outstanding object URLs to revoke
    const keepPreviews = draftKey != null;
    const latest = useRef(attachments);
    latest.current = attachments;

    const update = useCallback(
        (id: string, patch: Partial<Attachment>) => {
            setAttachments((cur) => cur.map((a) => (a.id === id ? { ...a, ...patch } : a)));
        },
        [setAttachments]
    );

    const persist = useCallback(
        async (id: string, file: File) => {
            try {
                const buf = await file.arrayBuffer();
                const data64 = base64.fromByteArray(new Uint8Array(buf));
                const path =
                    elsewhere != null
                        ? await elsewhere.sendFile(file.name, data64)
                        : await RpcApi.WriteTempFileCommand(TabRpcClient, {
                              filename: file.name,
                              data64,
                              keep: keep || undefined,
                          });
                update(id, { status: "ready", path });
            } catch (e) {
                update(id, { status: "error", error: failedText(file.name, e, elsewhere != null) });
            }
        },
        [update, keep, elsewhere]
    );

    const sendPath = useCallback(
        async (id: string, name: string, source: string) => {
            try {
                update(id, { status: "ready", path: await elsewhere!.sendPath(source) });
            } catch (e) {
                update(id, { status: "error", error: failedText(name, e, true) });
            }
        },
        [update, elsewhere]
    );

    const add = useCallback(
        (files: FileList | File[]) => {
            for (const file of Array.from(files)) {
                const id = crypto.randomUUID();
                const kind = classifyKind(file);
                if (isOversize(file.size)) {
                    const error = `${file.name} is over ${MAX_UPLOAD_LABEL}`;
                    setAttachments((cur) => [
                        ...cur,
                        { id, name: file.name, kind, status: "error", size: file.size, error },
                    ]);
                    continue; // rejected before any RPC
                }
                const previewUrl = kind === "image" ? URL.createObjectURL(file) : undefined;
                if (previewUrl) {
                    previewsRef.current.add(previewUrl);
                }
                filesRef.current.set(id, file);
                setAttachments((cur) => [
                    ...cur,
                    { id, name: file.name, kind, status: "uploading", size: file.size, previewUrl },
                ]);
                fireAndForget(() => persist(id, file));
            }
        },
        [persist, setAttachments, filesRef]
    );

    const addPaths = useCallback(
        (paths: string[]) => {
            if (elsewhere == null) {
                setAttachments((cur) => [...cur, ...attachmentsFromPaths(paths, cur)]);
                return;
            }
            const added = attachmentsToSend(paths, latest.current);
            setAttachments((cur) => [...cur, ...added]);
            for (const a of added) {
                fireAndForget(() => sendPath(a.id, a.name, a.source));
            }
        },
        [setAttachments, elsewhere, sendPath]
    );

    const remove = useCallback(
        (id: string) => {
            setAttachments((cur) => {
                const target = cur.find((a) => a.id === id);
                if (target?.previewUrl) {
                    URL.revokeObjectURL(target.previewUrl);
                    previewsRef.current.delete(target.previewUrl);
                }
                return cur.filter((a) => a.id !== id);
            });
            filesRef.current.delete(id);
        },
        [setAttachments, filesRef]
    );

    const retry = useCallback(
        (id: string) => {
            const file = filesRef.current.get(id);
            const picked = latest.current.find((a) => a.id === id);
            if (!file && picked?.source == null) {
                return;
            }
            update(id, { status: "uploading", error: undefined });
            fireAndForget(() => (file ? persist(id, file) : sendPath(id, picked!.name, picked!.source!)));
        },
        [persist, sendPath, update, filesRef]
    );

    // revoke any outstanding object URLs on unmount, unless the chips outlive the box (a draftKey)
    useEffect(
        () => () => {
            if (keepPreviews) {
                return;
            }
            for (const url of previewsRef.current) {
                URL.revokeObjectURL(url);
            }
            previewsRef.current.clear();
        },
        [keepPreviews]
    );

    // only intercept when the clipboard carries files; plain text paste is left untouched. WebView2 can hand over a
    // pasted image with no bytes (termutil's extractDataTransferItems): such a paste reads its images again from the
    // Clipboard API, as the terminal's paste does
    const onPaste = useCallback(
        (e: ClipboardEvent) => {
            const files = filesFromClipboard(e);
            if (files.length === 0) {
                return;
            }
            e.preventDefault();
            const full = files.filter((f) => f.size > 0);
            if (full.length > 0) {
                add(full);
                return;
            }
            fireAndForget(async () => {
                const images = await clipboardImages();
                if (images.length > 0) {
                    add(images);
                }
            });
        },
        [add]
    );

    return { attachments, addFiles: add, addPaths, remove, retry, onPaste };
}

// what a chip whose file was not kept says; the far side's refusal is a sentence of its own
function failedText(name: string, e: unknown, sent: boolean): string {
    const why = String(e);
    return sent ? `Could not send ${name}: ${why.replace(/^(Error:\s*)+/, "")}` : `Could not save ${name}: ${why}`;
}

function filesFromClipboard(e: ClipboardEvent): File[] {
    const cd = e.clipboardData;
    if (!cd) {
        return [];
    }
    if (cd.files && cd.files.length > 0) {
        return Array.from(cd.files);
    }
    // fallback: some sources expose files only via items
    return Array.from(cd.items ?? [])
        .filter((i) => i.kind === "file")
        .map((i) => i.getAsFile())
        .filter((f): f is File => f != null);
}

// the clipboard's images read through the Clipboard API, named as a paste of the browser's own would be
async function clipboardImages(): Promise<File[]> {
    try {
        const out: File[] = [];
        for (const item of await navigator.clipboard.read()) {
            const data = await extractClipboardData(item);
            if (data?.image != null && data.image.size > 0) {
                const ext = MIME_TO_EXT[data.image.type] ?? "png";
                out.push(new File([data.image], `image.${ext}`, { type: data.image.type }));
            }
        }
        return out;
    } catch (err) {
        console.error("composer: clipboard read failed", err);
        return [];
    }
}
