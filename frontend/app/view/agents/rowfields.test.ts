// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { AGENT_TREE_PX, DEFAULT_ROW_FIELDS, rowFieldsOf } from "./rowfields";

describe("AGENT_TREE_PX", () => {
    it("is one fixed 320px, whichever fields are on", () => {
        expect(AGENT_TREE_PX).toBe(320);
    });
});

describe("rowFieldsOf", () => {
    it("shows every field when nothing is stored", () => {
        expect(rowFieldsOf(undefined)).toEqual(DEFAULT_ROW_FIELDS);
        expect(rowFieldsOf(null)).toEqual(DEFAULT_ROW_FIELDS);
        expect(rowFieldsOf("model")).toEqual(DEFAULT_ROW_FIELDS);
    });

    it("keeps what was turned off and defaults the rest", () => {
        expect(rowFieldsOf({ tokens: false })).toEqual({
            model: true,
            branch: true,
            ram: true,
            tokens: false,
            age: true,
        });
        expect(rowFieldsOf({ model: false, age: false, branch: true, ram: false })).toEqual({
            model: false,
            branch: true,
            ram: false,
            tokens: true,
            age: false,
        });
    });

    it("ignores values that are not booleans and keys it does not know", () => {
        expect(rowFieldsOf({ model: "no", tokens: 0, cost: false })).toEqual(DEFAULT_ROW_FIELDS);
    });
});
