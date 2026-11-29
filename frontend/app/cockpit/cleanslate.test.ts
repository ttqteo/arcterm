// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    cleanSlateConfirm,
    cleanSlateHeadline,
    cleanSlateResumeText,
    cleanSlateSections,
    cleanSlateStoppedText,
} from "./cleanslate";

describe("cleanSlateConfirm", () => {
    it("counts what the stop will stop, the questions it keeps and the turns it cancels", () => {
        const c = cleanSlateConfirm({ runs: 2, agents: 5, asking: 1, working: 2 });
        expect(c.message).toContain("Stop 2 runs and 5 agents?");
        expect(c.message).toContain("1 is asking you a question: it keeps its question for you.");
        expect(c.message).toContain("2 working turns are cancelled first.");
        expect(c.message).toContain("Services keep running.");
        expect(c.confirmLabel).toBe("Stop everything");
    });

    it("reads singular, leaves out what is zero, and says when it adds to a Clean Slate in force", () => {
        const c = cleanSlateConfirm({ runs: 0, agents: 1, asking: 0, working: 1, inforce: true });
        expect(c.message).toContain("Stop 1 agent?");
        expect(c.message).not.toMatch(/\bruns?\b/i);
        expect(c.message).not.toContain("asking");
        expect(c.message).toContain("1 working turn is cancelled first.");
        expect(c.message).toContain("already in force");
    });

    it("says only the queue is held when nothing runs", () => {
        expect(cleanSlateConfirm({ runs: 0, agents: 0, asking: 0, working: 0 }).message).toContain(
            "No run or agent is running"
        );
    });
});

const report: CleanSlateData = {
    stoppedts: 1,
    runs: [
        { channelid: "c", runid: "0123456789ab", goal: "Ship the card", heldbytes: 1 << 30 },
        { channelid: "c", runid: "r2", goal: "", waspausedby: "auto" },
    ],
    agents: [
        {
            tabid: "t1",
            blockid: "b1",
            name: "worker",
            harness: "claude",
            interrupted: true,
            freedbytes: 512 << 20,
            background: ["npm run watch"],
        },
        { tabid: "t2", blockid: "b2", name: "asker", harness: "claude", asking: true },
    ],
    heldqueue: true,
    queuedjobs: 2,
    trees: [{ path: "D:\\w\\arc", branch: "", changed: 3, owners: ["worker", "Ship the card"] }],
    failed: [{ kind: "agent", name: "codex one", reason: "cannot resume" }],
};

describe("cleanSlateSections", () => {
    it("lists what stopped, the dirty checkouts and what failed, leaving out an empty section", () => {
        const s = cleanSlateSections(report);
        expect(s.map((x) => x.id)).toEqual(["stopped", "trees", "failed"]);
        const stopped = s[0].lines;
        expect(stopped.map((l) => l.main)).toEqual(["Ship the card", "run r2", "worker", "asker", "Job queue held"]);
        expect(stopped[0].detail).toBe("run · paused, 1.0 GB freed");
        expect(stopped[1].detail).toBe("run · was paused by auto, now kept paused for you");
        expect(stopped[2].detail).toBe("agent · turn cancelled · 512 MB freed · ended npm run watch");
        expect(stopped[3].detail).toBe("agent · question kept");
        expect(stopped[4].detail).toBe("2 jobs waiting");
        expect(s[1].lines[0].detail).toBe("detached · 3 files · worker, Ship the card");
        expect(s[2].lines[0]).toMatchObject({ main: "codex one", detail: "agent · cannot resume" });
    });

    it("keeps the Stopped section even when nothing was stopped", () => {
        expect(cleanSlateSections({ stoppedts: 1 }).map((x) => x.id)).toEqual(["stopped"]);
    });
});

describe("headlines", () => {
    it("sums what the runs and agents freed", () => {
        expect(cleanSlateHeadline(report)).toBe("2 runs paused, 2 agents asleep, 1.5 GB freed");
        expect(cleanSlateStoppedText(report)).toBe("Stopped: 2 runs paused, 2 agents asleep");
        expect(cleanSlateHeadline({ stoppedts: 1 })).toBe("0 runs paused, 0 agents asleep");
    });
});

describe("cleanSlateResumeText", () => {
    it("says it is over when everything came back", () => {
        expect(cleanSlateResumeText({ runs: [report.runs![0]], agents: report.agents })).toEqual({
            ok: true,
            text: "Resumed 1 run, woke 2 agents. Clean Slate is over",
        });
    });

    it("names the first failure when the Clean Slate stays in force", () => {
        const r = cleanSlateResumeText({
            agents: [report.agents![0]],
            failed: [{ kind: "run", name: "Bad", reason: "its dag failed to resume" }],
            kept: true,
        });
        expect(r.ok).toBe(false);
        expect(r.text).toBe("Resumed 0 runs, woke 1 agent; 1 thing could not resume: Bad (its dag failed to resume)");
    });
});
