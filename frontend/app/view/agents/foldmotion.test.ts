// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cardVariants, MOTION } from "@/app/element/motiontokens";
import { describe, expect, it } from "vitest";
import {
    asleepFoldKey,
    boardFoldKey,
    FOLD_IN_DELAY,
    foldedKeys,
    foldHas,
    foldVariants,
    newlyOpened,
    rowFolds,
    rowProjects,
} from "./foldmotion";

type Resolver = (custom: unknown) => Record<string, unknown>;
const resolve = (v: unknown, custom: unknown) => (typeof v === "function" ? (v as Resolver)(custom) : v);

describe("rowProjects", () => {
    it("gives each row the folder above it, and none before the first folder", () => {
        const rows = [
            { kind: "parent" },
            { kind: "group", project: "thesis" },
            { kind: "parent" },
            { kind: "split", project: "thesis" },
            { kind: "divider", project: "thesis" },
            { kind: "group", project: "vietvan" },
            { kind: "terminal" },
        ];
        expect(rowProjects(rows)).toEqual([undefined, "thesis", "thesis", "thesis", "thesis", "vietvan", "vietvan"]);
    });
});

describe("the asleep group's fold", () => {
    it("moves a sleeper inside an open group with its group, every other row with its folder", () => {
        const rows = [
            { kind: "group", project: "thesis" },
            { kind: "parent", project: "thesis" },
            { kind: "asleep", project: "thesis" },
            { kind: "parent", project: "thesis", asleep: true as const },
        ];
        expect(rowFolds(rows)).toEqual(["thesis", "thesis", "thesis", asleepFoldKey("thesis")]);
    });
    it("moves every row of a folder of sleepers only with the group its folder row stands for", () => {
        const rows = [
            { kind: "group", project: "solo", sleepers: { count: 2 } },
            { kind: "parent", project: "solo" },
            { kind: "parent", project: "solo" },
            { kind: "group", project: "next" },
            { kind: "parent", project: "next" },
        ];
        expect(rowFolds(rows)).toEqual(["solo", asleepFoldKey("solo"), asleepFoldKey("solo"), "next", "next"]);
        // its folder row reading folded folds that group, so its rows fade with it
        expect(foldedKeys([{ kind: "group", project: "solo", open: false }], [])).toEqual([asleepFoldKey("solo")]);
    });
    it("folds a group whose row reads folded, and every group of a folded folder", () => {
        const rows = [
            { kind: "group", project: "a", open: true },
            { kind: "asleep", project: "a", open: false },
            { kind: "group", project: "b", open: false },
            { kind: "group", project: "c", open: true },
            { kind: "asleep", project: "c", open: true },
        ];
        expect(foldedKeys(rows, ["b"])).toEqual(["b", asleepFoldKey("a"), asleepFoldKey("b")]);
        // a group opening is newly opened, as a folder is
        expect(newlyOpened(foldedKeys(rows, ["b"]), ["b", asleepFoldKey("b")])).toEqual([asleepFoldKey("a")]);
    });
});

describe("the Flat list's asleep rows' fold", () => {
    it("moves each project's line with the * group and its sleepers with the line", () => {
        const rows = [
            { kind: "parent" },
            { kind: "asleep", project: "*" },
            { kind: "asleep", project: "*:a" },
            { kind: "parent", asleep: true as const },
            { kind: "asleep", project: "*:b" },
            { kind: "divider", project: "" },
        ];
        expect(rowFolds(rows)).toEqual([
            undefined,
            undefined,
            asleepFoldKey("*"),
            asleepFoldKey("*:a"),
            asleepFoldKey("*"),
            undefined,
        ]);
    });
    it("folds a * or * line group whose row reads folded", () => {
        const rows = [
            { kind: "asleep", project: "*", open: true },
            { kind: "asleep", project: "*:a", open: false },
            { kind: "asleep", project: "*:b", open: true },
        ];
        expect(foldedKeys(rows, [])).toEqual([asleepFoldKey("*:a")]);
        expect(foldedKeys([{ kind: "asleep", project: "*", open: false }], [])).toEqual([asleepFoldKey("*")]);
    });
    it("holds a line and its sleepers in the * group while it is folded", () => {
        const folded = [asleepFoldKey("*")];
        expect(foldHas(folded, asleepFoldKey("*"))).toBe(true);
        expect(foldHas(folded, asleepFoldKey("*:a"))).toBe(true);
        expect(foldHas([], asleepFoldKey("*:a"))).toBe(false);
        expect(foldHas([asleepFoldKey("*:b")], asleepFoldKey("*:a"))).toBe(false);
        expect(foldHas(folded, undefined)).toBe(false);
        expect(foldHas(folded, "a")).toBe(false);
        // so a line leaving as the * group folds fades on the fold's exit
        const exit = foldVariants(asleepFoldKey("*:a")).exit;
        expect(resolve(exit, { collapsed: folded, opened: [] })).toMatchObject({ opacity: 0 });
    });
});

describe("a board's fold", () => {
    const board = { kind: "board", project: "thesis", boardProject: "thesis", boardId: "b1" };
    it("moves the bubbles nested under a board with the board, and the rows after them with their folder", () => {
        const rows = [
            { kind: "group", project: "thesis" },
            board,
            { kind: "parent", project: "thesis", depth: 1 },
            { kind: "check", depth: 2 },
            { kind: "parent", project: "thesis", depth: 2 },
            { kind: "parent", project: "thesis", depth: 1 },
            { kind: "parent", project: "thesis" },
            { kind: "parent", project: "thesis", depth: 1 },
        ];
        const key = boardFoldKey("thesis", "thesis", "b1");
        expect(rowFolds(rows)).toEqual(["thesis", "thesis", key, key, key, key, "thesis", "thesis"]);
    });
    it("gives a board in the Flat list, with no folder above it, a key of its own", () => {
        const rows = [board, { kind: "parent", project: "thesis", depth: 1 }];
        expect(rowFolds(rows)).toEqual([undefined, boardFoldKey(undefined, "thesis", "b1")]);
    });
    it("folds a board whose row reads folded, and opens it when the row no longer does", () => {
        const key = boardFoldKey("thesis", "thesis", "b1");
        const rows = [
            { kind: "group", project: "thesis", open: true },
            { ...board, folded: true as const },
        ];
        expect(foldedKeys(rows, [])).toEqual([key]);
        expect(newlyOpened(foldedKeys(rows, []), foldedKeys([rows[0], board], []))).toEqual([key]);
    });
    it("holds a board's bubbles in their folder's fold, folding or opening", () => {
        const key = boardFoldKey("thesis", "thesis", "b1");
        expect(foldHas(["thesis"], key)).toBe(true);
        expect(foldHas(["other"], key)).toBe(false);
        expect(foldHas([], boardFoldKey(undefined, "thesis", "b1"))).toBe(false);
        // the bubbles fade out on the fold's short exit, not the card's shrink
        expect(resolve(foldVariants(key, cardVariants).exit, { collapsed: [key], opened: [] })).toEqual({
            opacity: 0,
            transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
        });
    });
});

describe("newlyOpened", () => {
    it("names the folders that left the folded list", () => {
        expect(newlyOpened(["a", "b"], ["b"])).toEqual(["a"]);
        expect(newlyOpened(["a"], ["a", "c"])).toEqual([]);
        expect(newlyOpened([], [])).toEqual([]);
    });
});

describe("foldVariants", () => {
    it("fades a row of a folder being folded on the short exit, whatever its own exit", () => {
        const v = foldVariants("thesis", cardVariants);
        expect(resolve(v.exit, { collapsed: ["thesis"], opened: [] })).toEqual({
            opacity: 0,
            transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
        });
        const plain = foldVariants("thesis");
        expect(resolve(plain.exit, { collapsed: ["thesis"], opened: [] })).toMatchObject({ opacity: 0 });
    });

    it("keeps a row's own exit when its folder stays open (an agent closed, a terminal ended)", () => {
        expect(resolve(foldVariants("thesis", cardVariants).exit, { collapsed: ["other"], opened: [] })).toEqual(
            cardVariants.exit
        );
        // a row with no exit of its own still has none
        expect(resolve(foldVariants("thesis").exit, { collapsed: [], opened: [] })).toEqual({});
        expect(resolve(foldVariants(undefined, cardVariants).exit, undefined)).toEqual(cardVariants.exit);
    });

    it("fades a row of a folder being opened in once the rows below have moved out of its way", () => {
        const shown = resolve(foldVariants("thesis", cardVariants).animate, { collapsed: [], opened: ["thesis"] });
        expect(shown).toMatchObject({ opacity: 1, transition: { delay: FOLD_IN_DELAY } });
        expect(resolve(foldVariants("thesis").animate, { collapsed: [], opened: ["thesis"] })).toMatchObject({
            opacity: 1,
            transition: { delay: FOLD_IN_DELAY },
        });
        expect(foldVariants("thesis").foldIn).toEqual({ opacity: 0 });
    });

    it("keeps a row's own entrance otherwise", () => {
        expect(resolve(foldVariants("thesis", cardVariants).animate, { collapsed: [], opened: [] })).toEqual(
            cardVariants.animate
        );
        expect(resolve(foldVariants("thesis").animate, { collapsed: [], opened: [] })).toEqual({ opacity: 1 });
    });
});
