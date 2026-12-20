// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { projectOnFirstLine, type SecondLineParts } from "./rowprojectinline";

const NONE: SecondLineParts = {
    moved: false,
    drafted: false,
    ask: false,
    compacting: false,
    waitsFor: false,
    origin: false,
    brainstorm: false,
    model: false,
    branch: false,
    checks: false,
    subagents: false,
    tasks: false,
    inCouncil: false,
    review: false,
    plan: false,
    queued: false,
    done: false,
    cols: false,
};

describe("projectOnFirstLine", () => {
    it("moves a project that is the line's only part", () => {
        expect(projectOnFirstLine({ project: "arcterm" }, NONE)).toBe(true);
        expect(projectOnFirstLine({ project: "no folder", home: true }, NONE)).toBe(true);
    });

    it("keeps two lines when there is no project to move", () => {
        expect(projectOnFirstLine(undefined, NONE)).toBe(false);
        expect(projectOnFirstLine({ project: "" }, NONE)).toBe(false);
    });

    it("keeps two lines for a board's bubble, whose board link needs the room", () => {
        const board = { project: "arcterm", boardId: "b1", name: "Plan" };
        expect(projectOnFirstLine({ project: "arcterm", board }, NONE)).toBe(false);
    });

    it("keeps two lines when any other part is shown", () => {
        for (const key of Object.keys(NONE) as (keyof SecondLineParts)[]) {
            expect(projectOnFirstLine({ project: "arcterm" }, { ...NONE, [key]: true }), key).toBe(false);
        }
    });
});
