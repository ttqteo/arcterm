import { describe, expect, it } from "vitest";
import { verifyUiPlan } from "./verify-ui.mjs";

describe("verifyUiPlan", () => {
    it("runs the scenarios on an app of their own by default", () => {
        const p = verifyUiPlan(["brief-surface", "run-queue"], {});
        expect(p.script).toBe("final-verify.mjs");
        expect(p.args).toEqual(["brief-surface", "run-queue"]);
        expect(p.live).toBe(false);
    });

    it("attaches to the running app with --live, which is not passed on as a scenario", () => {
        const p = verifyUiPlan(["--live", "brief-surface"], {});
        expect(p.script).toBe("verify.mjs");
        expect(p.args).toEqual(["brief-surface"]);
        expect(verifyUiPlan(["brief-surface", "--live"], {}).args).toEqual(["brief-surface"]);
    });

    it("attaches when CDP_PORT names an app", () => {
        expect(verifyUiPlan(["a"], { CDP_PORT: "9223" }).script).toBe("verify.mjs");
    });

    it("runs every scenario with no names either way", () => {
        expect(verifyUiPlan([], {}).args).toEqual([]);
        expect(verifyUiPlan(["--live"], {}).args).toEqual([]);
    });

    it("reports the task as the command to run again, unless one is set", () => {
        expect(verifyUiPlan(["--live", "a"], {}).env.ARC_VERIFY_COMMAND).toBe("task verify:ui -- --live a");
        expect(verifyUiPlan([], {}).env.ARC_VERIFY_COMMAND).toBe("task verify:ui");
        expect(verifyUiPlan(["a"], { ARC_VERIFY_COMMAND: "x" }).env).toEqual({});
    });
});
