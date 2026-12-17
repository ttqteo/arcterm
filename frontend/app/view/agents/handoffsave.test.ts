// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { BrainstormFile } from "./brainstormmodel";
import {
    handoffBrainstorm,
    handoffDesign,
    handoffSavedAnswer,
    handoffSaveDetail,
    handoffSavedLine,
    handoffSaveRow,
    savedInitiativeOf,
} from "./handoffsave";

describe("the words that answer the ask", () => {
    it("say the plan was saved in the initiative and is not to be built", () => {
        expect(handoffSavedAnswer("Parser work")).toBe(
            "Saved for later in “Parser work”. The plan is kept there and is not to be built now: write nothing, start nothing, and stop."
        );
    });

    it("read back as the initiative's name, whatever the name holds", () => {
        for (const name of [
            "Parser work",
            "Quote “inside” it",
            'say "hi"',
            "a. b: c",
            "tail”. The plan",
            "(x) [y] $z ^w",
        ]) {
            expect(savedInitiativeOf(handoffSavedAnswer(name))).toBe(name);
        }
    });

    it("read back from the answer as the transcript holds it, with its ends trimmed", () => {
        expect(savedInitiativeOf(`  ${handoffSavedAnswer("Parser work")}\n`)).toBe("Parser work");
    });

    it("are not read from any other typed answer, even one that starts the same", () => {
        expect(savedInitiativeOf("Saved for later in “Parser work”. Build it anyway.")).toBeNull();
        expect(savedInitiativeOf(`${handoffSavedAnswer("Parser work")} And one more thing.`)).toBeNull();
        expect(savedInitiativeOf("go with the engine")).toBeNull();
        expect(savedInitiativeOf("")).toBeNull();
        expect(savedInitiativeOf(undefined)).toBeNull();
    });

    it("are not read when the initiative's name is empty", () => {
        expect(savedInitiativeOf(handoffSavedAnswer("   "))).toBeNull();
        expect(savedInitiativeOf(handoffSavedAnswer(""))).toBeNull();
    });

    it("the ✓ row names the initiative", () => {
        expect(handoffSavedLine("Parser work")).toBe("Saved for later · Parser work");
    });
});

describe("handoffSaveDetail", () => {
    it("names the initiative the plan goes to", () => {
        expect(handoffSaveDetail("Parser work")).toBe(
            "Keeps the plan in Parser work. Nothing starts until you open it there."
        );
    });

    it("says an initiative you pick when the picker opens", () => {
        expect(handoffSaveDetail(null)).toBe(
            "Keeps the plan in an initiative you pick. Nothing starts until you open it there."
        );
    });
});

describe("handoffSaveRow", () => {
    const live = {
        state: "waiting" as const,
        sent: false,
        saving: false,
        path: "plan.md",
        abs: "/p/plan.md",
        target: "Parser work",
    };

    it("is on for a waiting card with a plan file whose folder is known", () => {
        expect(handoffSaveRow(live)).toEqual({ off: false, detail: handoffSaveDetail("Parser work") });
        expect(handoffSaveRow({ ...live, target: null }).detail).toBe(handoffSaveDetail(null));
    });

    it("is off for an agent that exited, once the ask is answered, and while a save runs, keeping its detail", () => {
        for (const over of [{ state: "static" as const }, { sent: true }, { saving: true }]) {
            expect(handoffSaveRow({ ...live, ...over })).toEqual({
                off: true,
                detail: handoffSaveDetail("Parser work"),
            });
        }
    });

    it("is off with its reason when the question names no plan file", () => {
        const row = handoffSaveRow({ ...live, path: null, abs: null });
        expect(row.off).toBe(true);
        expect(row.detail).toMatch(/names no plan file/);
    });

    it("is off with its reason when the folder is not known", () => {
        const row = handoffSaveRow({ ...live, abs: null });
        expect(row.off).toBe(true);
        expect(row.detail).toMatch(/folder is not known/);
    });
});

describe("handoffBrainstorm", () => {
    const file = (over: Partial<BrainstormFile> = {}) =>
        ({ v: 1, title: "T", spec: "s.md", done: true, run: null, ...over }) as unknown as BrainstormFile;
    const state = (f: BrainstormFile | null) => ({ path: "/p/brainstorm.json", file: f });

    it("carries the agent's brainstorm when it is done, has no run and is no kickoff", () => {
        expect(handoffBrainstorm("t1", state(file()))).toEqual({ tab: "t1", path: "/p/brainstorm.json" });
    });

    it("carries none for a brainstorm still open, with a run, or a kickoff", () => {
        expect(handoffBrainstorm("t1", state(file({ done: false })))).toBeUndefined();
        expect(handoffBrainstorm("t1", state(file({ run: "run-1" })))).toBeUndefined();
        expect(handoffBrainstorm("t1", state(file({ kickoff: {} as never })))).toBeUndefined();
    });

    it("carries none while a run is starting from it or queued", () => {
        expect(handoffBrainstorm("t1", state(file({ starting: true })))).toBeUndefined();
        expect(handoffBrainstorm("t1", state(file({ queued: true })))).toBeUndefined();
    });

    it("carries none for an agent with no brainstorm, or one whose file is not read", () => {
        expect(handoffBrainstorm("t1", null)).toBeUndefined();
        expect(handoffBrainstorm("t1", undefined)).toBeUndefined();
        expect(handoffBrainstorm("t1", state(null))).toBeUndefined();
    });
});

describe("handoffDesign", () => {
    it("keeps the plan by its title and absolute path, the project, and the orchestrator shape", () => {
        expect(
            handoffDesign({ planTitle: "Save an approved design", planPath: "/p/docs/plan.md", project: "arcterm" })
        ).toEqual({
            title: "Save an approved design",
            project: "arcterm",
            plan: "/p/docs/plan.md",
            shape: "orchestrator",
        });
    });

    it("takes the plan's file name when it has no title", () => {
        expect(handoffDesign({ planPath: "C:/p/docs/2026-12-17-plan.md" }).title).toBe("2026-12-17-plan.md");
        expect(handoffDesign({ planTitle: "   ", planPath: "/p/plan.md" }).title).toBe("plan.md");
    });

    it("carries the brainstorm when there is one, and leaves the project and the brainstorm off when there is none", () => {
        const brainstorm = { tab: "t1", path: "/p/brainstorm.json" };
        expect(handoffDesign({ planPath: "/p/plan.md", brainstorm }).brainstorm).toEqual(brainstorm);
        const bare = handoffDesign({ planPath: "/p/plan.md" });
        expect("brainstorm" in bare).toBe(false);
        expect("project" in bare).toBe(false);
    });
});
