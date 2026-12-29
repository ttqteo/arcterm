// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the slide view (pptxdeck.ts) and the Word view (docxfile.ts) share of reading an Office file.

import { fetch } from "@/util/fetchutil";
import { streamFileUrl } from "./pdfframe";

export const MAX_OFFICE_BYTES = 100 * 1024 * 1024;

export async function fetchOfficeFile(path: string, version: number, signal: AbortSignal): Promise<ArrayBuffer> {
    // The signal ends the read below and is not given to fetch: Tauri's http plugin keeps listening to it after the
    // body is read, and an abort then cancels a request the host has dropped, which rejects with nobody to catch it.
    const resp = await fetch(streamFileUrl(path, version), { cache: "no-store" });
    if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
    }
    return new Response(resp.body.pipeThrough(new TransformStream(), { signal })).arrayBuffer();
}

// a password-protected file is no ZIP but an OLE file that names an EncryptedPackage stream
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENCRYPTED_STREAM = Array.from("EncryptedPackage", (c) => [c.charCodeAt(0), 0]).flat();

export function isEncrypted(bytes: Uint8Array): boolean {
    if (!OLE_MAGIC.every((b, i) => bytes[i] === b)) {
        return false;
    }
    for (let at = bytes.indexOf(ENCRYPTED_STREAM[0]); at >= 0; at = bytes.indexOf(ENCRYPTED_STREAM[0], at + 1)) {
        if (ENCRYPTED_STREAM.every((b, i) => bytes[at + i] === b)) {
            return true;
        }
    }
    return false;
}
