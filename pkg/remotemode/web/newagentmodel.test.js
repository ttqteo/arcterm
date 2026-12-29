import { describe, expect, it } from "vitest";
import {
    MAX_GOAL_BYTES,
    canStart,
    filterProjects,
    goalTooLong,
    keepPick,
    modelCaption,
    modelFor,
    projectAge,
    projectsState,
    startOutcome,
    visibleProjects,
} from "./static/newagentmodel.js";

const project = (name, over = {}) => ({ name, path: `/work/${name}`, lastactive: 1000, model: "", ...over });
const many = (n) => Array.from({ length: n }, (_, i) => project(`p${i}`));
const names = (rows) => rows.map((p) => p.name);

const OPUS = { id: "claude-opus", label: "Opus" };
const SONNET = { id: "claude-sonnet", label: "Sonnet" };
const HAIKU = { id: "claude-haiku", label: "Haiku" };
const MODELS = [OPUS, SONNET, HAIKU];

describe("filterProjects", () => {
    const list = [project("arcterm"), project("ARC-vault"), project("mozox-api"), project("thesis")];

    it("keeps the whole list for an empty or blank query", () => {
        expect(filterProjects(list, "")).toEqual(list);
        expect(filterProjects(list, "   ")).toEqual(list);
        expect(filterProjects(list, undefined)).toEqual(list);
    });

    it("matches the name, ignoring case, and keeps the order", () => {
        expect(names(filterProjects(list, "arc"))).toEqual(["arcterm", "ARC-vault"]);
        expect(names(filterProjects(list, "ARC"))).toEqual(["arcterm", "ARC-vault"]);
        expect(names(filterProjects(list, "  api "))).toEqual(["mozox-api"]);
    });

    it("does not match the path, only the name", () => {
        expect(filterProjects(list, "work")).toEqual([]);
    });

    it("returns an empty list for a null list", () => {
        expect(filterProjects(null, "a")).toEqual([]);
    });
});

describe("visibleProjects", () => {
    it("shows all of 3 projects with no more button", () => {
        const list = many(3);
        expect(visibleProjects(list, list[0].path, false)).toEqual({ rows: list, more: 0 });
    });

    it("shows all of exactly 4 projects with no more button", () => {
        const list = many(4);
        expect(visibleProjects(list, list[0].path, false)).toEqual({ rows: list, more: 0 });
    });

    it("shows 4 of 13 projects and counts 9 more, until expanded", () => {
        const list = many(13);
        const folded = visibleProjects(list, list[0].path, false);
        expect(names(folded.rows)).toEqual(["p0", "p1", "p2", "p3"]);
        expect(folded.more).toBe(9);
        const open = visibleProjects(list, list[0].path, true);
        expect(open.rows).toEqual(list);
        expect(open.more).toBe(0);
    });

    it("keeps a picked project that is beyond the fourth, in list order, still 4 rows", () => {
        const list = many(13);
        const folded = visibleProjects(list, list[8].path, false);
        expect(names(folded.rows)).toEqual(["p0", "p1", "p2", "p8"]);
        expect(folded.more).toBe(9);
    });

    it("keeps the fourth row when the pick is within the first four", () => {
        const list = many(13);
        expect(names(visibleProjects(list, list[3].path, false).rows)).toEqual(["p0", "p1", "p2", "p3"]);
    });

    it("handles an empty list and a null list", () => {
        expect(visibleProjects([], "", false)).toEqual({ rows: [], more: 0 });
        expect(visibleProjects(null, "", false)).toEqual({ rows: [], more: 0 });
    });
});

describe("keepPick", () => {
    const list = many(5);

    it("keeps the pick while it is in the list", () => {
        expect(keepPick(list, list[3].path)).toBe(list[3].path);
    });

    it("falls to the first (newest) project when the pick left the list", () => {
        expect(keepPick(list.slice(0, 2), list[3].path)).toBe(list[0].path);
        expect(keepPick(list, "")).toBe(list[0].path);
    });

    it("is empty for an empty list", () => {
        expect(keepPick([], "/work/p0")).toBe("");
        expect(keepPick(null, "")).toBe("");
    });
});

describe("modelFor and modelCaption", () => {
    it("is the project's saved model when the catalog lists it", () => {
        expect(modelFor(project("arcterm", { model: OPUS.id }), MODELS)).toBe(OPUS.id);
    });

    it("is empty with no saved model, an unlisted one, no project or no catalog", () => {
        expect(modelFor(project("arcterm"), MODELS)).toBe("");
        expect(modelFor(project("arcterm", { model: "claude-ghost" }), MODELS)).toBe("");
        expect(modelFor(null, MODELS)).toBe("");
        expect(modelFor(project("arcterm", { model: OPUS.id }), [])).toBe("");
        expect(modelFor(project("arcterm", { model: OPUS.id }), null)).toBe("");
    });

    it("words the saved route with the project name and the model's label", () => {
        expect(modelCaption(project("arcterm", { model: OPUS.id }), MODELS)).toBe("arcterm's saved route is Opus.");
        expect(modelCaption(project("cuscofi-app", { model: SONNET.id }), MODELS)).toBe(
            "cuscofi-app's saved route is Sonnet."
        );
    });

    it("is empty when there is no model to name", () => {
        expect(modelCaption(project("arcterm"), MODELS)).toBe("");
        expect(modelCaption(project("arcterm", { model: "claude-ghost" }), MODELS)).toBe("");
        expect(modelCaption(null, MODELS)).toBe("");
    });
});

describe("projectAge", () => {
    // 2026-11-29 14:00, local time: the calendar-day words follow the phone's own clock
    const NOW = new Date(2026, 10, 29, 14, 0, 0).getTime();
    const MIN = 60 * 1000;
    const at = (...args) => new Date(...args).getTime();

    it("reads minutes inside the hour", () => {
        expect(projectAge(NOW - 30 * 1000, NOW)).toBe("just now");
        expect(projectAge(NOW - MIN, NOW)).toBe("1 min ago");
        expect(projectAge(NOW - 2 * MIN, NOW)).toBe("2 min ago");
        expect(projectAge(NOW - 59 * MIN, NOW)).toBe("59 min ago");
    });

    it("reads hours later the same day", () => {
        expect(projectAge(NOW - 60 * MIN, NOW)).toBe("1 hour ago");
        expect(projectAge(at(2026, 10, 29, 11, 0), NOW)).toBe("3 hours ago");
        expect(projectAge(at(2026, 10, 29, 0, 30), NOW)).toBe("13 hours ago");
    });

    it("reads a minute count across midnight, and yesterday for the day before", () => {
        const justAfterMidnight = at(2026, 10, 29, 0, 10);
        expect(projectAge(at(2026, 10, 28, 23, 50), justAfterMidnight)).toBe("20 min ago");
        expect(projectAge(at(2026, 10, 28, 23, 30), NOW)).toBe("yesterday");
        expect(projectAge(at(2026, 10, 28, 9, 0), NOW)).toBe("yesterday");
    });

    it("reads days up to six, then the date", () => {
        expect(projectAge(at(2026, 10, 26, 9, 0), NOW)).toBe("3 days ago");
        expect(projectAge(at(2026, 10, 23, 9, 0), NOW)).toBe("6 days ago");
        expect(projectAge(at(2026, 10, 22, 9, 0), NOW)).toBe("Nov 22");
        expect(projectAge(at(2026, 10, 2, 9, 0), NOW)).toBe("Nov 2");
    });

    it("adds the year for a date in another year", () => {
        expect(projectAge(at(2025, 10, 2, 9, 0), NOW)).toBe("Nov 2, 2025");
    });

    it("is blank without a time and 'just now' for one in the future", () => {
        expect(projectAge(0, NOW)).toBe("");
        expect(projectAge(undefined, NOW)).toBe("");
        expect(projectAge(Number.NaN, NOW)).toBe("");
        expect(projectAge(NOW + 5 * MIN, NOW)).toBe("just now");
    });
});

describe("canStart", () => {
    const ready = (over = {}) => ({
        kind: "ready",
        path: "/work/arcterm",
        goal: "fix it",
        starting: false,
        openTab: "",
        ...over,
    });

    it("is true with a project and a goal", () => {
        expect(canStart(ready())).toBe(true);
    });

    it("is false for a blank goal, with or without whitespace and newlines", () => {
        expect(canStart(ready({ goal: "" }))).toBe(false);
        expect(canStart(ready({ goal: "  \n\t " }))).toBe(false);
    });

    it("is false with no project picked", () => {
        expect(canStart(ready({ path: "" }))).toBe(false);
    });

    it("is false while the project list is loading, empty or failed", () => {
        for (const kind of ["loading", "empty", "failed"]) {
            expect(canStart(ready({ kind }))).toBe(false);
        }
    });

    it("is false while a start is in flight", () => {
        expect(canStart(ready({ starting: true }))).toBe(false);
    });

    it("is false once an agent was created but not opened, so a second one never starts", () => {
        expect(canStart(ready({ openTab: "fx-new-late" }))).toBe(false);
    });

    it("counts the goal in UTF-8 bytes against the server's 16 KiB", () => {
        expect(MAX_GOAL_BYTES).toBe(16 * 1024);
        expect(canStart(ready({ goal: "a".repeat(MAX_GOAL_BYTES) }))).toBe(true);
        expect(canStart(ready({ goal: "a".repeat(MAX_GOAL_BYTES + 1) }))).toBe(false);
        // "ế" is 3 bytes in UTF-8
        expect(canStart(ready({ goal: "ế".repeat(5461) }))).toBe(true);
        expect(canStart(ready({ goal: "ế".repeat(5462) }))).toBe(false);
    });
});

describe("goalTooLong", () => {
    it("is false up to 16 KiB of UTF-8 and true one byte past it", () => {
        expect(goalTooLong("")).toBe(false);
        expect(goalTooLong("a".repeat(MAX_GOAL_BYTES))).toBe(false);
        expect(goalTooLong("a".repeat(MAX_GOAL_BYTES + 1))).toBe(true);
        expect(goalTooLong("ế".repeat(5462))).toBe(true);
    });

    it("is false for a missing goal", () => {
        expect(goalTooLong(undefined)).toBe(false);
    });
});

describe("startOutcome", () => {
    it("is ready on a 200 whose agent can be opened", () => {
        expect(startOutcome(200, { tab: "fx-new-1", ready: true })).toEqual({
            kind: "ready",
            tab: "fx-new-1",
            message: "",
        });
    });

    it("is open on a 200 whose agent was created but cannot be opened yet, naming the reason", () => {
        const out = startOutcome(200, { tab: "fx-new-late", ready: false, reason: "its stream did not open in 60 s" });
        expect(out.kind).toBe("open");
        expect(out.tab).toBe("fx-new-late");
        expect(out.message).toContain("its stream did not open in 60 s");
        expect(out.message).toContain("The agent started");
    });

    it("is open without a reason too", () => {
        const out = startOutcome(200, { tab: "fx-new-late", ready: false });
        expect(out.kind).toBe("open");
        expect(out.message).toBe("The agent started, but the phone could not open it yet.");
    });

    it("is failed on a 200 with no tab", () => {
        expect(startOutcome(200, { ready: true }).kind).toBe("failed");
        expect(startOutcome(200, null).kind).toBe("failed");
    });

    it("is failed on a 400 with the server's error as the message", () => {
        expect(startOutcome(400, { error: "the goal is blank" })).toEqual({
            kind: "failed",
            tab: "",
            message: "the goal is blank",
        });
    });

    it("is failed on a 500 with the reason as the message", () => {
        const reason = "arcterm has no window open on the PC. Open a window there, then press Start agent again.";
        expect(startOutcome(500, { error: "not started", reason })).toEqual({
            kind: "failed",
            tab: "",
            message: reason,
        });
    });

    it("is failed on a 500 with no reason, saying what arcterm answered", () => {
        expect(startOutcome(500, { error: "not started" }).message).toBe("arcterm answered 500. Try again.");
        expect(startOutcome(502, null).message).toBe("arcterm answered 502. Try again.");
    });

    it("is failed on a 501 that this arcterm cannot start agents from the phone", () => {
        const out = startOutcome(501, null);
        expect(out.kind).toBe("failed");
        expect(out.message).toBe("This arcterm cannot start agents from the phone.");
    });

    it("is failed on a redirect to the login", () => {
        const out = startOutcome(0, null);
        expect(out.kind).toBe("failed");
        expect(out.message).toBe("The login expired. Reload the page, then try again.");
    });

    it("is failed with 'not reachable' on a network failure", () => {
        expect(startOutcome(null, null)).toEqual({
            kind: "failed",
            tab: "",
            message: "arcterm is not reachable. Try again.",
        });
    });
});

describe("projectsState", () => {
    it("is ready with the projects, models and quota the server sent", () => {
        const out = projectsState(200, {
            projects: [
                { name: "arcterm", path: "/work/arcterm", lastactive: 5000, model: OPUS.id },
                { name: "thesis", path: "/work/thesis", lastactive: 4000, model: "" },
            ],
            models: MODELS,
            quota: "5-hour window 72% used, resets at 18:40. This agent starts anyway.",
        });
        expect(out.kind).toBe("ready");
        expect(names(out.options.projects)).toEqual(["arcterm", "thesis"]);
        expect(out.options.projects[0]).toEqual({
            name: "arcterm",
            path: "/work/arcterm",
            lastactive: 5000,
            model: OPUS.id,
        });
        expect(out.options.models).toEqual(MODELS);
        expect(out.options.quota).toBe("5-hour window 72% used, resets at 18:40. This agent starts anyway.");
    });

    it("is empty for a 200 with no projects, keeping the models", () => {
        const out = projectsState(200, { projects: [], models: MODELS, quota: "" });
        expect(out.kind).toBe("empty");
        expect(out.options.projects).toEqual([]);
        expect(out.options.models).toEqual(MODELS);
    });

    it("is failed for a non-200, a missing answer or a body that is not the shape", () => {
        for (const [status, body] of [
            [500, { error: "x" }],
            [501, null],
            [0, null],
            [null, null],
            [200, null],
            [200, { projects: "nope" }],
            [200, {}],
        ]) {
            const out = projectsState(status, body);
            expect(out.kind).toBe("failed");
            expect(out.options).toEqual({ projects: [], models: [], quota: "" });
        }
    });

    it("drops a project with no path or name, and cleans odd field types", () => {
        const out = projectsState(200, {
            projects: [
                { name: "ok", path: "/work/ok", lastactive: "soon", model: 7 },
                { name: "", path: "/work/noname", lastactive: 1, model: "" },
                { name: "nopath", path: "", lastactive: 1, model: "" },
                null,
            ],
            models: [{ id: "claude-opus", label: "Opus" }, { id: "", label: "blank" }, { label: "no id" }, null],
            quota: 5,
        });
        expect(out.kind).toBe("ready");
        expect(out.options.projects).toEqual([{ name: "ok", path: "/work/ok", lastactive: 0, model: "" }]);
        expect(out.options.models).toEqual([OPUS]);
        expect(out.options.quota).toBe("");
    });

    it("is empty, not failed, when every project in the answer was unusable", () => {
        expect(projectsState(200, { projects: [null, { name: "", path: "" }], models: [], quota: "" }).kind).toBe(
            "empty"
        );
    });
});
