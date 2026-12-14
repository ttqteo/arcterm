// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { pathLinkMenuRows, type PathLinkRow } from "./pathlinkmenu";

const labels = (rows: PathLinkRow[]) => rows.map((r) => (r.kind === "separator" ? "---" : r.label));

describe("pathLinkMenuRows", () => {
    it("puts Zed's three rows after Show in Explorer and before the separator, when Zed is found", () => {
        expect(labels(pathLinkMenuRows("win32", true, true))).toEqual([
            "Open beside the agent",
            "Show in Explorer",
            "Open in Zed",
            "Open folder in Zed",
            "Show change in Zed",
            "---",
            "Copy path",
        ]);
    });

    it("names the file manager as the OS does", () => {
        expect(labels(pathLinkMenuRows("darwin", true, true))[1]).toBe("Reveal in Finder");
    });

    it("hides Zed's rows when Zed is not found: the menu is as it was", () => {
        expect(labels(pathLinkMenuRows("win32", false, true))).toEqual([
            "Open beside the agent",
            "Show in Explorer",
            "---",
            "Copy path",
        ]);
    });

    const change = (rows: PathLinkRow[]) => rows.find((r) => r.kind === "zed" && r.what === "change");

    it("greys Show change in Zed only for a file known to be outside any repository", () => {
        expect(change(pathLinkMenuRows("win32", true, false))).toMatchObject({
            enabled: false,
            title: "Not in a git repository",
        });
        expect(change(pathLinkMenuRows("win32", true, true))).toMatchObject({ enabled: true });
    });

    it("keeps Show change in Zed on while the repository check has not answered", () => {
        expect(change(pathLinkMenuRows("win32", true, null))).toMatchObject({ enabled: true });
    });

    it("keeps Open in Zed and Open folder in Zed on outside a repository", () => {
        const rows = pathLinkMenuRows("win32", true, false).filter((r) => r.kind === "zed" && r.what !== "change");
        expect(rows.map((r) => r.kind === "zed" && r.enabled)).toEqual([true, true]);
    });
});
