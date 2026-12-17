// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    foldsIntoMore,
    freshHeaderFit,
    headerMetaText,
    headerState,
    headerSteps,
    headerWidth,
    initiativeTitle,
    modelShown,
    nameLack,
    nextHeaderFit,
    runLink,
    runMenuSections,
    type HeaderFit,
    type HeaderRead,
    type HeaderStateInput,
} from "./headermodel";

const RUN = "094a3c28-1111-2222-3333-444455556666";
const OTHER = "7f3e91aa-1111-2222-3333-444455556666";

describe("headerWidth", () => {
    it("reads wide or narrow from the header's width, 720px being the first wide one", () => {
        expect(headerWidth(1280)).toBe("wide");
        expect(headerWidth(720)).toBe("wide");
        expect(headerWidth(719)).toBe("narrow");
        expect(headerWidth(460)).toBe("narrow");
    });

    it("reads a header not laid out yet as wide", () => {
        expect(headerWidth(0)).toBe("wide");
    });
});

// Width-1: below 720px the model gives its short name and the three view buttons fold into the ⋯ menu
describe("step 1, narrow", () => {
    it("shows the model's family below wide", () => {
        expect(modelShown("opus 5.5", "wide")).toBe("opus 5.5");
        expect(modelShown("opus 5.5", "narrow")).toBe("opus");
        expect(modelShown("sonnet", "narrow")).toBe("sonnet");
    });

    it("keeps the version of a model the safeguards moved the session to at every width", () => {
        expect(modelShown("opus 4.8", "narrow", true)).toBe("opus 4.8");
    });

    it("folds Split, Float and Fullscreen into the ⋯ menu below wide", () => {
        expect(foldsIntoMore("wide")).toBe(false);
        expect(foldsIntoMore("narrow")).toBe(true);
    });
});

// what the header reads of its own box after a draw: its width, what its row runs past its edge, what its name has cut
// and how far the name is below its floor (it is cut past its floor by default: the lack is what the cut leaves short)
const read = (px: number, rowCut = 0, nameCut = 0, key = "a1", nameLack = 0): HeaderRead => ({
    px,
    rowCut,
    nameCut,
    nameLack,
    key,
});

describe("the steps past narrow", () => {
    const full = freshHeaderFit("a1", 900);

    it("starts as the full row: words, the whole name, model and context, Verify and servers with their words", () => {
        expect(full).toEqual({ width: "wide", needs: [], key: "a1" });
        expect(headerSteps(full)).toEqual({ icons: false, nameCut: false, noMeta: false, bare: false });
    });

    it("step 2: the words give way to icons as soon as the row runs past its edge, a cut name counting too", () => {
        const next = nextHeaderFit(full, read(900, 0, 40));
        expect(next.needs).toEqual([940]);
        expect(headerSteps(next)).toEqual({ icons: true, nameCut: false, noMeta: false, bare: false });
        // the row itself running past its edge is the same
        expect(nextHeaderFit(full, read(900, 12, 0)).needs).toEqual([912]);
    });

    it("keeps the words while everything fits, a sub-pixel overflow included", () => {
        expect(nextHeaderFit(full, read(900, 0, 0))).toBe(full);
        expect(nextHeaderFit(full, read(900, 0.4, 0))).toBe(full);
        expect(nextHeaderFit(full, read(900, 0, 0.4))).toBe(full);
    });

    it("step 3: the name is cut, down to its floor, once the icons are not enough", () => {
        const icons = nextHeaderFit(full, read(900, 0, 40));
        // with the icons the name is still cut: the next step lets it be
        const cut = nextHeaderFit(icons, read(900, 0, 25));
        expect(cut.needs).toEqual([940, 925]);
        expect(headerSteps(cut)).toEqual({ icons: true, nameCut: true, noMeta: false, bare: false });
        // a cut name, still as wide as its floor, is no overflow any more: it settles
        expect(nextHeaderFit(cut, read(900, 0, 60, "a1", 0))).toBe(cut);
    });

    it("step 4: model and context leave the row once the name is below its floor, or the row still runs past", () => {
        const cut: HeaderFit = { width: "wide", needs: [940, 925], key: "a1" };
        // the name is 20px short of its floor
        const next = nextHeaderFit(cut, read(900, 0, 80, "a1", 20));
        expect(next.needs).toEqual([940, 925, 920]);
        expect(headerSteps(next)).toEqual({ icons: true, nameCut: true, noMeta: true, bare: false });
    });

    it("step 5: Verify and servers become bare marks, the last step there is", () => {
        const noMeta: HeaderFit = { width: "wide", needs: [940, 925, 920], key: "a1" };
        const bare = nextHeaderFit(noMeta, read(900, 10));
        expect(bare.needs).toEqual([940, 925, 920, 910]);
        expect(headerSteps(bare)).toEqual({ icons: true, nameCut: true, noMeta: true, bare: true });
        // nothing more to give: the state, the asking buttons, the switch and the ⋯ stay, and it settles
        expect(nextHeaderFit(bare, read(900, 40))).toBe(bare);
    });

    it("takes the steps back in reverse order as room comes back, each with a pixel to spare", () => {
        // each step needs less than the one before it: it ran past its edge by less, with that step already taken
        const all: HeaderFit = { width: "wide", needs: [940, 930, 925, 910], key: "a1" };
        const one = nextHeaderFit(all, read(911));
        expect(one.needs).toEqual([940, 930, 925]);
        // 911 is not enough for the next one (925): it waits
        expect(nextHeaderFit(one, read(911))).toBe(one);
        const two = nextHeaderFit(one, read(926));
        expect(two.needs).toEqual([940, 930]);
        const three = nextHeaderFit(two, read(931));
        expect(three.needs).toEqual([940]);
        const none = nextHeaderFit(three, read(941));
        expect(none.needs).toEqual([]);
    });

    it("takes several back at once when the room comes back at once", () => {
        const all: HeaderFit = { width: "wide", needs: [940, 930, 925, 910], key: "a1" };
        expect(nextHeaderFit(all, read(1200)).needs).toEqual([]);
    });

    it("never flips at a width between two steps", () => {
        const icons: HeaderFit = { width: "wide", needs: [940], key: "a1" };
        // 940 is the width the words need: at it, and below it, nothing happens until a pixel is to spare
        expect(nextHeaderFit(icons, read(900))).toBe(icons);
        expect(nextHeaderFit(icons, read(940))).toBe(icons);
        expect(nextHeaderFit(icons, read(941)).needs).toEqual([]);
        // and with the words back on, that width holds them: nothing runs past, so nothing is taken again
        const back = nextHeaderFit(icons, read(941));
        expect(nextHeaderFit(back, read(941))).toBe(back);
    });

    it("starts again from the full row for another agent or a changed set of items", () => {
        const all: HeaderFit = { width: "wide", needs: [940, 925], key: "a1|ship" };
        const other = nextHeaderFit(all, read(900, 30, 0, "a2|ship"));
        expect(other).toEqual({ width: "wide", needs: [], key: "a2|ship" });
        // an item that came or went: the same agent, another key
        expect(nextHeaderFit(all, read(900, 0, 0, "a1|ship|verify")).needs).toEqual([]);
        // the draw after reads again, from the full row, and takes its steps one by one
        expect(nextHeaderFit(other, read(900, 30, 0, "a2|ship")).needs).toEqual([930]);
    });

    it("takes the width level from its own width, and keeps the steps", () => {
        const icons: HeaderFit = { width: "wide", needs: [800], key: "a1" };
        const narrow = nextHeaderFit(icons, read(600));
        expect(narrow).toEqual({ width: "narrow", needs: [800], key: "a1" });
        expect(nextHeaderFit(narrow, read(600))).toBe(narrow);
    });

    it("sets nothing while nothing changed, so a roster tick that draws the header again changes no state (error 185)", () => {
        expect(nextHeaderFit(full, read(900))).toBe(full);
        // a header not laid out yet
        expect(nextHeaderFit(full, read(0, 50, 50))).toBe(full);
        const noMeta: HeaderFit = { width: "wide", needs: [940, 930, 925, 910], key: "a1" };
        expect(nextHeaderFit(noMeta, read(900, 10, 10))).toBe(noMeta);
    });
});

describe("nameLack", () => {
    it("is how far the name is below 120px, or below itself when it is shorter", () => {
        expect(nameLack(300, 200)).toBe(0);
        expect(nameLack(300, 120)).toBe(0);
        expect(nameLack(300, 90)).toBe(30);
        expect(nameLack(300, 0)).toBe(120);
        // a short name needs no more than itself
        expect(nameLack(50, 50)).toBe(0);
        expect(nameLack(50, 30)).toBe(20);
    });
});

describe("initiativeTitle", () => {
    it("is the title alone, with no ◇ of its own (the header draws the icon)", () => {
        expect(initiativeTitle("some ai title", { title: "Curve trading" })).toBe("Curve trading");
    });

    it("says initiative when the title is the agent's name or not loaded", () => {
        expect(initiativeTitle("Curve trading", { title: "Curve trading" })).toBe("initiative");
        expect(initiativeTitle("x", undefined)).toBe("initiative");
    });
});

const live: HeaderStateInput = {
    ended: false,
    landed: false,
    failed: false,
    startError: undefined,
    resuming: false,
    asleep: false,
    waitingJudge: false,
    pausedPair: null,
    shown: "idle",
    liveText: "idle",
    asking: false,
};

describe("headerState", () => {
    it("reads the live word, grey", () => {
        expect(headerState({ ...live, shown: "working", liveText: "working" })).toEqual({
            text: "working",
            tone: "muted",
            dot: "working",
        });
        expect(headerState(live)).toEqual({ text: "idle", tone: "muted", dot: "idle" });
    });

    it("keeps asking's colour, and its label", () => {
        expect(headerState({ ...live, shown: "idle", liveText: "asking · 1 of 3", asking: true })).toEqual({
            text: "asking · 1 of 3",
            tone: "asking",
            dot: "idle",
        });
    });

    it("reads a sleeping agent as asleep, where an idle one reads idle", () => {
        expect(headerState({ ...live, asleep: true })).toMatchObject({ text: "asleep", tone: "muted" });
    });

    it("reads a failed start in red, with its error after it", () => {
        expect(headerState({ ...live, failed: true, startError: "[START ERROR]" })).toEqual({
            text: "failed to start",
            tone: "error",
            dot: "failed",
            error: "[START ERROR]",
        });
    });

    it("keeps the other words: resuming, waiting on judge, the pair's pause, landed and done (only the dot has colour)", () => {
        expect(headerState({ ...live, resuming: true }).text).toBe("resuming");
        expect(headerState({ ...live, waitingJudge: true }).text).toBe("waiting on judge");
        expect(headerState({ ...live, pausedPair: "paused: judge asks" }).text).toBe("paused: judge asks");
        expect(headerState({ ...live, ended: true })).toEqual({ text: "done", tone: "muted", dot: "ended" });
        expect(headerState({ ...live, ended: true, landed: true }).text).toBe("landed");
        // a sleeping agent keeps the words that say more than "asleep"
        expect(headerState({ ...live, asleep: true, resuming: true }).text).toBe("resuming");
    });

    it("leaves a working agent's word alone while asleep is set", () => {
        expect(headerState({ ...live, asleep: true, shown: "working", liveText: "working" }).text).toBe("working");
    });
});

describe("headerMetaText", () => {
    it("is the model and the context, the model's short name when narrow", () => {
        expect(headerMetaText({ model: "opus 5.5", runtime: "Claude Code" }, "wide")).toEqual({ model: "opus 5.5" });
        expect(headerMetaText({ model: "opus 5.5", runtime: "Claude Code" }, "narrow")).toEqual({ model: "opus" });
    });

    it("names the runtime where no model is known yet", () => {
        expect(headerMetaText({ model: "", runtime: "Codex" }, "wide")).toEqual({ model: "Codex" });
        expect(headerMetaText({ model: undefined, runtime: "Codex" }, "narrow")).toEqual({ model: "Codex" });
    });

    it("keeps the safeguards' model whole at every width, with its shield", () => {
        expect(headerMetaText({ model: "opus 4.8", runtime: "Claude Code", moved: true }, "narrow")).toEqual({
            model: "opus 4.8",
            moved: true,
        });
    });
});

describe("runLink", () => {
    it("is null for a session with no run", () => {
        expect(runLink({ started: [] })).toBeNull();
    });

    it("points a worker at its lead, and says so when the lead is not open", () => {
        expect(runLink({ lineage: { kind: "worker", leadName: "Schedule runs" }, started: [] })).toMatchObject({
            icon: "up",
            text: "Schedule runs",
            short: "lead",
            click: { kind: "lead" },
        });
        expect(runLink({ lineage: { kind: "stage", runTitle: "Ship it" }, started: [] })).toMatchObject({
            text: "Ship it",
            click: { kind: "none" },
        });
        expect(runLink({ lineage: { kind: "worker" }, started: [] })?.text).toBe("no lead");
    });

    it("shows a lead's own run id, even when it started runs, and opens the menu", () => {
        const link = runLink({ ownRunId: RUN, started: [{ oid: OTHER, status: "running" }] });
        expect(link).toMatchObject({
            icon: "workflow",
            text: "run 094a3c28",
            short: "094a3c28",
            mono: true,
            click: { kind: "menu" },
        });
    });

    it("opens the one run a plain session started", () => {
        expect(runLink({ started: [{ oid: RUN, goal: "Fix it", status: "running" }] })).toMatchObject({
            text: "run 094a3c28",
            short: "094a3c28",
            mono: true,
            click: { kind: "open", runId: RUN },
        });
    });

    it("counts several started runs and the active ones, and opens the menu", () => {
        const runs = [
            { oid: RUN, status: "running" },
            { oid: OTHER, status: "done" },
        ];
        expect(runLink({ started: runs })).toMatchObject({
            text: "2 runs · 1 active",
            short: "2",
            mono: false,
            click: { kind: "menu" },
        });
        expect(runLink({ started: runs.map((r) => ({ ...r, status: "done" })) })?.text).toBe("2 runs");
    });
});

describe("runMenuSections", () => {
    it("lists this run, the session it came from and the runs started, in that order", () => {
        const sections = runMenuSections(
            { oid: RUN, goal: "Schedule runs\nmore", status: "running" },
            { kind: "live", tabId: "tab-1", name: "Pull history" },
            [
                { oid: OTHER, goal: "Second", status: "running" },
                { oid: RUN, goal: "Schedule runs", status: "running" },
            ]
        );
        expect(sections.map((s) => s.head)).toEqual(["This run", "Started from", "Started runs"]);
        expect(sections[0].rows[0]).toEqual({
            label: "run 094a3c28 · Schedule runs",
            meta: "running",
            target: { kind: "run", runId: RUN },
        });
        expect(sections[1].rows[0]).toMatchObject({ label: "Pull history", meta: "session" });
        // its own run is not listed again among the ones it started
        expect(sections[2].rows.map((r) => r.label)).toEqual(["Second"]);
    });

    it("says a closed session without a way to it, and leaves empty sections out", () => {
        const sections = runMenuSections(null, { kind: "gone" }, []);
        expect(sections).toEqual([
            { head: "Started from", rows: [{ label: "a closed session", meta: "closed", target: null }] },
        ]);
        expect(runMenuSections(null, null, [])).toEqual([]);
    });
});
