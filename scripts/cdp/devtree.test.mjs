import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stopDevTree } from "./devtree.mjs";

describe("stopDevTree", () => {
    let dir;
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
        dir = undefined;
    });

    // each query is a PowerShell launch, seconds on a loaded machine: a stage whose dev app never built the slot's exe
    // paid one at every stop, which held final-verify.test.mjs past its time under a Verify's load (chunk 43)
    it("asks which processes run the slot's exe only when a file is at its path, and only on windows", () => {
        dir = mkdtempSync(join(tmpdir(), "devtree-"));
        const exe = join(dir, "wave-tauri.exe");
        const asked = [];
        const pids = (e) => {
            asked.push(e);
            return [];
        };

        stopDevTree([], exe, { platform: "win32", pids });
        expect(asked).toEqual([]);

        writeFileSync(exe, "");
        stopDevTree([], exe, { platform: "win32", pids });
        expect(asked).toEqual([exe]);

        // a posix dev command is a process group, stopped with its leader
        stopDevTree([], exe, { platform: "darwin", pids });
        stopDevTree([], undefined, { platform: "win32", pids });
        expect(asked).toEqual([exe]);
    });
});
