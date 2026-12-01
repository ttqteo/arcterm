// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cardVariants, MOTION } from "@/app/element/motiontokens";
import { describe, expect, it } from "vitest";
import {
    asleepFoldKey,
    FOLD_IN_DELAY,
    foldedKeys,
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
