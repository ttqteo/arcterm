import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    write: vi.fn(async (_client: unknown, data: { filename: string; data64: string }, _opts?: { timeout?: number }) => {
        return `/tmp/attach/${data.filename}`;
    }),
    client: { routeId: "tab" },
}));

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: { WriteTempFileCommand: mocks.write } }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: mocks.client }));

import { MAX_UPLOAD_BYTES, UploadError } from "@/app/view/agents/uploadfile";
import type * as TermTypes from "@xterm/xterm";
import {
    bufferLinesToText,
    bufferRowsToText,
    createTempFileFromBlob,
    createTempFileFromFile,
    ctrlCCopies,
    extractDataTransferItems,
} from "./termutil";

// the tests run in node, which has no FileReader; this one reads a Blob the way the real one hands bytes back
class FakeFileReader {
    result: ArrayBuffer | null = null;
    onload: (() => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;

    readAsArrayBuffer(blob: Blob) {
        blob.arrayBuffer().then(
            (buf) => {
                this.result = buf;
                this.onload?.();
            },
            (err) => this.onerror?.(err)
        );
    }
}

beforeAll(() => {
    vi.stubGlobal("FileReader", FakeFileReader);
});

afterEach(() => {
    mocks.write.mockClear();
});

const bytes = (n: number) => new Uint8Array(n);

describe("createTempFileFromFile", () => {
    it("sends the bytes under the cleaned name, with a timeout so a lost message cannot hang the caller", async () => {
        const f = new File([new Uint8Array([1, 2, 3])], "we:ird name.bin");
        await expect(createTempFileFromFile(f)).resolves.toBe("/tmp/attach/we_ird name.bin");
        expect(mocks.write).toHaveBeenCalledTimes(1);
        const [client, data, opts] = mocks.write.mock.calls[0];
        expect(client).toBe(mocks.client);
        expect(data).toEqual({ filename: "we_ird name.bin", data64: "AQID" });
        expect(opts?.timeout).toBeGreaterThan(0);
    });
    it("takes a file of exactly the cap", async () => {
        await createTempFileFromFile(new File([bytes(MAX_UPLOAD_BYTES)], "edge.bin"));
        expect(mocks.write).toHaveBeenCalledTimes(1);
    });
    it("refuses a file over the cap before anything is read or sent", async () => {
        const f = new File([bytes(MAX_UPLOAD_BYTES + 1)], "big.bin");
        await expect(createTempFileFromFile(f)).rejects.toMatchObject({
            code: "too-large",
            fileName: "big.bin",
            message: "big.bin is over 3.5 MB",
        });
        expect(mocks.write).not.toHaveBeenCalled();
    });
    it("turns a failed write into an UploadError that names the file", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.write.mockRejectedValueOnce(new Error("EC-TIME: timeout waiting for response"));
        const err = await createTempFileFromFile(new File([bytes(4)], "a.txt")).catch((e) => e);
        logged.mockRestore();
        expect(err).toBeInstanceOf(UploadError);
        expect(err).toMatchObject({ code: "error", fileName: "a.txt" });
    });
});

describe("createTempFileFromBlob", () => {
    it("writes a pasted image under a generated name, with the same timeout", async () => {
        const path = await createTempFileFromBlob(new Blob([bytes(4)], { type: "image/png" }));
        expect(path).toMatch(/^\/tmp\/attach\/waveterm_paste_\d+_[a-z0-9]+\.png$/);
        expect(mocks.write.mock.calls[0][2]?.timeout).toBeGreaterThan(0);
    });
    it("shares the cap with file copies", async () => {
        await createTempFileFromBlob(new Blob([bytes(MAX_UPLOAD_BYTES)], { type: "image/png" }));
        expect(mocks.write).toHaveBeenCalledTimes(1);
        const over = new Blob([bytes(MAX_UPLOAD_BYTES + 1)], { type: "image/png" });
        await expect(createTempFileFromBlob(over)).rejects.toThrow("Image too large (>3.5 MB)");
        expect(mocks.write).toHaveBeenCalledTimes(1);
    });
    it("still refuses a blob that is not an image", async () => {
        await expect(createTempFileFromBlob(new Blob([bytes(4)], { type: "text/plain" }))).rejects.toThrow(
            "Unsupported or invalid image type: text/plain"
        );
        expect(mocks.write).not.toHaveBeenCalled();
    });
});

describe("empty pasted images", () => {
    it("never writes an image with no bytes", async () => {
        await expect(createTempFileFromBlob(new Blob([], { type: "image/png" }))).rejects.toThrow("Image is empty");
        expect(mocks.write).not.toHaveBeenCalled();
    });
    it("drops an image item the paste event delivered empty", async () => {
        const item = (size: number) => ({
            kind: "file",
            type: "image/png",
            getAsFile: () => new File([bytes(size)], "image.png", { type: "image/png" }),
        });
        const items = [item(0), item(3)] as unknown as DataTransferItemList;
        const out = await extractDataTransferItems(items);
        expect(out.map((d) => d.image?.size)).toEqual([3]);
    });
});

// Windows Terminal's and VS Code's Ctrl+C: a copy while text is selected, else the interrupt it always is
describe("ctrlCCopies", () => {
    it("copies on Windows while text is selected", () => expect(ctrlCCopies(false, true)).toBe(true));
    it("interrupts on Windows with nothing selected", () => expect(ctrlCCopies(false, false)).toBe(false));
    it("always interrupts on a Mac, where ⌘C copies", () => {
        expect(ctrlCCopies(true, true)).toBe(false);
        expect(ctrlCCopies(true, false)).toBe(false);
    });
});

describe("bufferRowsToText", () => {
    // Claude Code 2.1.352's pause: the "❯ 1." row padded to the edge (128 columns), "2." run on into the next row, so
    // xterm marks that row a wrap of the one above
    const option1 = "  ❯ 1. Switch to Opus 4.8".padEnd(128, " ");
    const rows: [string, boolean][] = [
        ["  Details: `[cyber]`", false],
        ["", false],
        [option1, false],
        ["    2. Edit prompt and retry with Opus 5.5", true],
        ["".padEnd(128, " "), false],
        ["  enter to confirm · esc to cancel", true],
        ["", false],
        ["", false],
    ];
    const buffer = {
        length: rows.length,
        getLine: (i: number) => {
            const row = rows[i];
            return row == null ? undefined : { isWrapped: row[1], translateToString: () => row[0] };
        },
    } as unknown as TermTypes.IBuffer;
    it("gives one row per screen row, a row xterm marks as wrapped included", () => {
        expect(bufferRowsToText(buffer, 0, rows.length)).toEqual(rows.slice(0, 6).map(([text]) => text));
    });
    it("is what bufferLinesToText is not: there the two options are one line", () => {
        expect(bufferLinesToText(buffer, 0, rows.length)).toContain(
            option1 + "    2. Edit prompt and retry with Opus 5.5"
        );
    });
    it("keeps blank rows inside a range that ends above the buffer's end", () => {
        expect(bufferRowsToText(buffer, 0, 2)).toEqual(["  Details: `[cyber]`", ""]);
    });
});
