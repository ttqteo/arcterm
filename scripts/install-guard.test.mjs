import { describe, expect, it } from "vitest";
import { finalsCutOff, guardMessage } from "./install-guard.mjs";

const show = (final, extra = {}) => ({
    run: { id: "7d966e4f-0075-4308-a9fe-93b177accf1c", goal: "Back on a long agent\nmore", ...extra },
    dag: { group: { final } },
});

describe("finalsCutOff", () => {
    it("names a run whose final stage is running and the step it is on", () => {
        expect(finalsCutOff([show({ state: "checking", step: "verify" })])).toEqual([
            { id: "7d966e4f", goal: "Back on a long agent", at: "Verify" },
        ]);
        expect(finalsCutOff([show({ state: "final", step: "final" })])[0].at).toBe("Final");
        expect(finalsCutOff([show({ state: "verifying" })])[0].at).toBe("the verifier");
    });

    it("leaves out a stage not started or ended, and a run with no dag", () => {
        const ended = ["", "passed", "unverified", "failed"].map((state) => show({ state }));
        expect(finalsCutOff([...ended, show(undefined), { run: { id: "x" } }])).toEqual([]);
    });
});

describe("guardMessage", () => {
    it("says what would be cut off and how to install anyway", () => {
        const msg = guardMessage([{ id: "7d966e4f", goal: "Back on a long agent", at: "Verify" }]);
        expect(msg).toContain("7d966e4f is at Verify: Back on a long agent");
        expect(msg).toContain("task install FORCE=1");
    });
});
