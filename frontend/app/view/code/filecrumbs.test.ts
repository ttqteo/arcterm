// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { fileCrumbs } from "./filecrumbs";

describe("fileCrumbs", () => {
    it("shows every folder when they fit", () => {
        expect(fileCrumbs("frontend/app/", 3)).toEqual({
            folded: null,
            dirs: [
                { label: "frontend", path: "frontend" },
                { label: "app", path: "frontend/app" },
            ],
        });
    });

    it("folds the head, never the folders next to the file", () => {
        expect(fileCrumbs("harnesspov/results/study/", 2)).toEqual({
            folded: "harnesspov",
            dirs: [
                { label: "results", path: "harnesspov/results" },
                { label: "study", path: "harnesspov/results/study" },
            ],
        });
    });

    it("has no crumbs for a file at the root", () => {
        expect(fileCrumbs("", 2)).toEqual({ folded: null, dirs: [] });
    });

    it("reads backslashes and keeps an absolute path's drive", () => {
        expect(fileCrumbs("C:\\Users\\me\\", 1)).toEqual({
            folded: "C:/Users",
            dirs: [{ label: "me", path: "C:/Users/me" }],
        });
    });

    it("keeps a leading slash in every path", () => {
        expect(fileCrumbs("/tmp/out/", 5).dirs.map((d) => d.path)).toEqual(["/tmp", "/tmp/out"]);
        expect(fileCrumbs("/tmp/out/", 1).folded).toBe("/tmp");
    });

    it("folds everything when no folder fits", () => {
        expect(fileCrumbs("a/b/", 0)).toEqual({ folded: "a/b", dirs: [] });
    });
});
