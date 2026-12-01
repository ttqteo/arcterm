import { describe, expect, it } from "vitest";
import { clockTime } from "./monitortasks";
import { detachedPeekTask, rowDetached, type TreeDetached } from "./treedetached";

const MIN = 60_000;
const NOW = 1_800_000_000_000;

const launch = (pid: number, startms: number, o: Partial<TreeDetached> = {}): TreeDetached => ({
    pid,
    startms,
    cmd: `curl -o big.bin https://example.test/${pid}`,
    log: `C:\\tmp\\detached-${pid}.log`,
    owner: { tabid: "tab-a" },
    ...o,
});

describe("rowDetached", () => {
    it("attaches by tabid only: another tab's and an ownerless launch are left out", () => {
        const mine = launch(1, NOW - 5 * MIN);
        const other = launch(2, NOW - 5 * MIN, { owner: { tabid: "tab-b" } });
        const ownerless = launch(3, NOW - 5 * MIN, { owner: undefined });
        const noTab = launch(4, NOW - 5 * MIN, { owner: {} });
        expect(rowDetached([mine, other, ownerless, noTab], "tab-a", NOW).map((r) => r.launch.pid)).toEqual([1]);
        expect(rowDetached([mine, other, ownerless, noTab], "tab-b", NOW).map((r) => r.launch.pid)).toEqual([2]);
    });

    it("gives none before the first reading, nor for a tab that ran nothing", () => {
        expect(rowDetached(null, "tab-a", NOW)).toEqual([]);
        expect(rowDetached([], "tab-a", NOW)).toEqual([]);
        expect(rowDetached([launch(1, NOW)], "tab-none", NOW)).toEqual([]);
    });

    it("keys a row by pid and start time, so a reused pid is another row", () => {
        const rows = rowDetached([launch(7, 1000), launch(7, 2000)], "tab-a", NOW);
        expect(rows.map((r) => r.key)).toEqual(["detached:7:1000", "detached:7:2000"]);
    });

    it("orders by start time, oldest first, and the order does not change when one stops", () => {
        const old = launch(1, NOW - 30 * MIN);
        const mid = launch(2, NOW - 20 * MIN);
        const young = launch(3, NOW - 10 * MIN);
        expect(rowDetached([young, old, mid], "tab-a", NOW).map((r) => r.launch.pid)).toEqual([1, 2, 3]);
        const stopped = { ...mid, stopms: NOW - MIN };
        expect(rowDetached([young, old, stopped], "tab-a", NOW).map((r) => r.launch.pid)).toEqual([1, 2, 3]);
        const oldStopped = { ...old, stopms: NOW - 2 * MIN };
        expect(rowDetached([young, oldStopped, mid], "tab-a", NOW).map((r) => r.launch.pid)).toEqual([1, 2, 3]);
    });

    it("does not reorder the list it was given", () => {
        const input = [launch(2, 2000), launch(1, 1000)];
        rowDetached(input, "tab-a", NOW);
        expect(input.map((l) => l.pid)).toEqual([2, 1]);
    });

    it("reads a running launch as the command and `detached · running · 5m`", () => {
        const [row] = rowDetached([launch(1, NOW - 5 * MIN)], "tab-a", NOW);
        expect(row.label).toBe("curl -o big.bin https://example.test/1");
        expect(row.sub).toBe("detached · running · 5m");
        expect(row.stopped).toBe(false);
        expect(row.lastLine).toBeNull();
    });

    it("shows no last line while it runs, even when a tail is on the record", () => {
        const [row] = rowDetached([launch(1, NOW - MIN, { tail: ["left over"] })], "tab-a", NOW);
        expect(row.lastLine).toBeNull();
    });

    it("reads a launch under a minute old as `<1m`, and never a negative age", () => {
        expect(rowDetached([launch(1, NOW - 10_000)], "tab-a", NOW)[0].sub).toBe("detached · running · <1m");
        expect(rowDetached([launch(1, NOW + 5 * MIN)], "tab-a", NOW)[0].sub).toBe("detached · running · <1m");
    });

    it("reads a stopped launch as `detached · stopped · <clock time of stopms>` with the tail's last non-empty line", () => {
        const stopms = NOW - 3 * MIN;
        const [row] = rowDetached(
            [launch(1, NOW - 9 * MIN, { stopms, tail: ["  10%  1.7G", "100% 17.6G done", "", "   "] })],
            "tab-a",
            NOW
        );
        expect(row.sub).toBe(`detached · stopped · ${clockTime(stopms)}`);
        expect(row.stopped).toBe(true);
        expect(row.lastLine).toBe("100% 17.6G done");
    });

    it("has a null last line for a stopped launch with no tail, an empty one or only blank lines", () => {
        const stopms = NOW - MIN;
        expect(rowDetached([launch(1, NOW - 9 * MIN, { stopms })], "tab-a", NOW)[0].lastLine).toBeNull();
        expect(rowDetached([launch(1, NOW - 9 * MIN, { stopms, tail: [] })], "tab-a", NOW)[0].lastLine).toBeNull();
        expect(
            rowDetached([launch(1, NOW - 9 * MIN, { stopms, tail: ["", "  "] })], "tab-a", NOW)[0].lastLine
        ).toBeNull();
    });

    it("reads an empty or blank command as `detached command`", () => {
        expect(rowDetached([launch(1, NOW, { cmd: "" })], "tab-a", NOW)[0].label).toBe("detached command");
        expect(rowDetached([launch(1, NOW, { cmd: "  \n " })], "tab-a", NOW)[0].label).toBe("detached command");
        expect(rowDetached([launch(1, NOW, { cmd: undefined })], "tab-a", NOW)[0].label).toBe("detached command");
    });

    it("reads a command that spans lines as one line", () => {
        expect(
            rowDetached([launch(1, NOW, { cmd: "curl -o a.bin \\\n  https://x.test/a" })], "tab-a", NOW)[0].label
        ).toBe("curl -o a.bin \\ https://x.test/a");
    });
});

describe("detachedPeekTask", () => {
    it("names the launch by pid and start time, and points at its log", () => {
        const t = detachedPeekTask(launch(9, 1234, { cmd: "curl -o a.bin https://x.test/a" }));
        expect(t.toolUseId).toBe("detached:9:1234");
        expect(t.taskId).toBe("detached:9:1234");
        expect(t.outputFile).toBe("C:\\tmp\\detached-9.log");
        expect(t.status).toBe("running");
        expect(t.startMs).toBe(1234);
        expect(t.endMs).toBeUndefined();
        expect(t.command).toBe("curl -o a.bin https://x.test/a");
        expect(t.label).toBe("curl -o a.bin https://x.test/a");
        expect(t.monitor).toBeUndefined();
    });

    it("reads a stopped launch as stopped, with its stop time as the end", () => {
        const t = detachedPeekTask(launch(9, 1234, { stopms: 5678 }));
        expect(t.status).toBe("stopped");
        expect(t.endMs).toBe(5678);
        expect(t.startMs).toBe(1234);
    });

    it("has no output file when the launch has no log, and the empty command's label", () => {
        const t = detachedPeekTask(launch(9, 1234, { cmd: "", log: undefined }));
        expect(t.outputFile).toBeUndefined();
        expect(t.label).toBe("detached command");
        expect(t.command).toBeUndefined();
    });

    it("carries the same id the row's key does", () => {
        const l = launch(5, 99);
        expect(detachedPeekTask(l).taskId).toBe(rowDetached([l], "tab-a", NOW)[0].key);
    });
});
