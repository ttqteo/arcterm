// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { isLedgerPath, LEDGER_REL, ledgerAbs, ledgerRoot } from "./ledgerpath";

describe("isLedgerPath", () => {
    it.each([
        ".arc/research.yaml",
        ".arc\\research.yaml",
        "D:/work/my-study/.arc/research.yaml",
        "D:\\work\\my-study\\.arc\\research.yaml",
        "/home/me/repo/.arc/research.yaml",
        "sub/.arc\\research.yaml",
    ])("takes %s", (path) => {
        expect(isLedgerPath(path)).toBe(true);
    });

    it.each([
        "research.yaml",
        "docs/research.yaml",
        ".arc/research.yml",
        ".arc/verify.json",
        ".arc/sub/research.yaml",
        "x.arc/research.yaml",
        "arc/research.yaml",
        ".ARC/research.yaml",
        ".arc/my-research.yaml",
        "",
    ])("leaves %j", (path) => {
        expect(isLedgerPath(path)).toBe(false);
    });
});

describe("ledgerRoot and ledgerAbs", () => {
    it("names the ledger under a root, whatever the root ends with", () => {
        expect(ledgerAbs("D:/repo")).toBe(`D:/repo/${LEDGER_REL}`);
        expect(ledgerAbs("D:\\repo\\")).toBe(`D:\\repo/${LEDGER_REL}`);
        expect(ledgerAbs("/")).toBe(`/${LEDGER_REL}`);
    });

    it("gives the folder holding .arc, in the path's own spelling", () => {
        expect(ledgerRoot("D:/a/repo/.arc/research.yaml")).toBe("D:/a/repo");
        expect(ledgerRoot("D:\\a\\repo\\.arc\\research.yaml")).toBe("D:\\a\\repo");
        expect(ledgerRoot("/home/me/repo/.arc/research.yaml")).toBe("/home/me/repo");
    });

    it("keeps the separator of a ledger at a filesystem or drive root", () => {
        expect(ledgerRoot("/.arc/research.yaml")).toBe("/");
        expect(ledgerRoot("D:\\.arc\\research.yaml")).toBe("D:\\");
    });
});
