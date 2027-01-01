import { describe, expect, it } from "vitest";
import {
    autoCleanLine,
    cpuLoad,
    disksFree,
    driveFigures,
    driveName,
    fmtDisk,
    fmtSize,
    jobsWord,
    levelWord,
    openAsk,
    optionOfKey,
    pageState,
    split,
    swapUsed,
} from "./trayformat";
import type { TrayWait } from "./traytypes";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const MB = 1000 * 1000;
const GB = 1000 * MB;

describe("fmtSize", () => {
    it("reads in binary units, one decimal under 100 GB, none when it is .0", () => {
        expect(fmtSize(12 * MIB)).toBe("12 MB");
        expect(fmtSize(0.05 * GIB)).toBe("51 MB");
        expect(fmtSize(0.3 * GIB)).toBe("0.3 GB");
        expect(fmtSize(0.8 * GIB)).toBe("0.8 GB");
        expect(fmtSize(1.2 * GIB)).toBe("1.2 GB");
        expect(fmtSize(16 * GIB)).toBe("16 GB");
        expect(fmtSize(127.4 * GIB)).toBe("127 GB");
    });
});

describe("fmtDisk", () => {
    it("reads in decimal units, as Finder and System Settings count a disk", () => {
        expect(fmtDisk(245.11 * GB)).toBe("245 GB");
        expect(fmtDisk(45.14 * GB)).toBe("45.1 GB");
        expect(fmtDisk(0.3 * GB)).toBe("0.3 GB");
        expect(fmtDisk(51 * MB)).toBe("51 MB");
    });
});

describe("disksFree", () => {
    const disk = (root: string, free: number) => ({ name: root, root, total: 500e9, free, arcBytes: 0 });
    it("reads one disk's free alone and several by drive", () => {
        expect(disksFree([disk("/", 127e9)])).toBe("127 GB free");
        expect(disksFree([disk("C:\\", 48e9), disk("D:\\", 480e9)])).toBe("C: 48 GB · D: 480 GB free");
    });
});

describe("several drives", () => {
    it("names a Windows drive by its letter and another by its volume", () => {
        expect(driveName({ name: "Local Disk (C:)", root: "C:\\" })).toBe("C:");
        expect(driveName({ name: "Backup", root: "/Volumes/Backup" })).toBe("Backup");
    });
    it("says the unit once when both figures share it", () => {
        expect(driveFigures({ free: 335e9, total: 511e9 })).toEqual({ free: "335", total: "511 GB" });
        expect(driveFigures({ free: 51e6, total: 511e9 })).toEqual({ free: "51 MB", total: "511 GB" });
    });
});

describe("jobsWord", () => {
    it("counts the running and the queued, and leaves out a zero", () => {
        const [run, wait] = [{ running: true }, { running: false }];
        expect(jobsWord([run, wait, wait])).toBe("1 running, 2 queued");
        expect(jobsWord([wait])).toBe("1 queued");
        expect(jobsWord([run])).toBe("1 running");
        expect(jobsWord([])).toBe("");
    });
});

describe("the question that is open", () => {
    const wait = (key: string, options: string[], sent: string | null = null) =>
        ({ key, options, sent }) as unknown as TrayWait;
    it("is the first that takes an answer, or the one picked", () => {
        const waits = [wait("gate", []), wait("a", ["x", "y"]), wait("b", ["z"])];
        expect(openAsk(waits, null)?.key).toBe("a");
        expect(openAsk(waits, "b")?.key).toBe("b");
        expect(openAsk(waits, "gone")?.key).toBe("a");
        expect(openAsk([wait("gate", [])], null)).toBeNull();
    });
    it("waits while an answer is on its way, so a second press never answers the next one", () => {
        const waits = [wait("a", ["x"], "x"), wait("b", ["z"])];
        expect(openAsk(waits, null)).toBeNull();
        expect(openAsk(waits, "a")).toBeNull();
        expect(openAsk(waits, "b")?.key).toBe("b");
    });
    it("takes a bare digit for its option, and no other key", () => {
        const w = wait("a", ["x", "y"]);
        expect(optionOfKey(w, "1")).toBe(0);
        expect(optionOfKey(w, "2")).toBe(1);
        expect(optionOfKey(w, "3")).toBeNull();
        expect(optionOfKey(w, "0")).toBeNull();
        expect(optionOfKey(w, "Enter")).toBeNull();
        expect(optionOfKey(null, "1")).toBeNull();
    });
});

describe("the memory card's words", () => {
    it("names each level, and none with no reading", () => {
        expect(levelWord("normal")).toBe("Normal");
        expect(levelWord("high")).toBe("High");
        expect(levelWord("critical")).toBe("Critical");
        expect(levelWord("unknown")).toBeNull();
    });
});

describe("swapUsed", () => {
    it("reads the swap in use, and none with no swap file", () => {
        expect(swapUsed(6.3 * GIB, 7 * GIB)).toBe("6.3 GB");
        expect(swapUsed(0, 2 * GIB)).toBe("0 MB");
        expect(swapUsed(0, 0)).toBe("none");
    });
});

describe("cpuLoad", () => {
    it("reads the last second's load whole, and a dash before the first reading", () => {
        expect(cpuLoad(37.6)).toBe("38%");
        expect(cpuLoad(0)).toBe("0%");
        expect(cpuLoad(null)).toBe("—");
    });
});

describe("bars", () => {
    it("split keeps arcterm's share inside the used part", () => {
        expect(split(245, 118, 16.4)).toEqual({ arc: 7, other: 41 });
        expect(split(100, 50, 80)).toEqual({ arc: 50, other: 0 });
        expect(split(0, 0, 5)).toEqual({ arc: 0, other: 0 });
    });
});

describe("pageState", () => {
    it("offline wins, then loading until the first snapshot", () => {
        expect(pageState(null, true)).toBe("offline");
        expect(pageState({}, true)).toBe("offline");
        expect(pageState(null, false)).toBe("loading");
        expect(pageState({}, false)).toBe("ready");
    });
});

describe("autoCleanLine", () => {
    const at = new Date(2026, 9, 15, 9, 12).getTime();
    const noon = new Date(2026, 9, 15, 12, 0).getTime();
    it("says today for today's clean and nothing for none", () => {
        expect(autoCleanLine({ bytes: 1.1 * GB, ts: at, error: "" }, noon)).toBe(
            "auto-clean took 1.1 GB today at 09:12"
        );
        expect(autoCleanLine(null, noon)).toBeNull();
    });
    it("names the date of an earlier clean and carries its error", () => {
        const next = new Date(2026, 9, 16, 8, 0).getTime();
        const line = autoCleanLine({ bytes: 12 * MB, ts: at, error: "trash busy" }, next);
        expect(line).toMatch(/^auto-clean took 12 MB .+ at 09:12 · trash busy$/);
        expect(line).not.toContain("today");
    });
});
