// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { createStore } from "jotai";
import { describe, expect, it } from "vitest";
import { lastOpenedPathAtom, linkLook } from "./pathlinkstate";

describe("linkLook", () => {
    it("is at rest for every link while none has been opened", () => {
        expect(linkLook("src/a.ts", null)).toBe("rest");
    });

    it("marks only the link whose path was opened last", () => {
        expect(linkLook("src/a.ts", "src/a.ts")).toBe("opened");
        expect(linkLook("src/b.ts", "src/a.ts")).toBe("rest");
    });

    it("compares the path as written: a different spelling is another link", () => {
        expect(linkLook("src/a.ts", "./src/a.ts")).toBe("rest");
    });
});

describe("lastOpenedPathAtom", () => {
    it("starts empty and holds the last path set", () => {
        const store = createStore();
        expect(store.get(lastOpenedPathAtom)).toBeNull();
        store.set(lastOpenedPathAtom, "src/a.ts");
        store.set(lastOpenedPathAtom, "src/b.ts");
        expect(store.get(lastOpenedPathAtom)).toBe("src/b.ts");
    });
});
