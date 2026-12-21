// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { renameLogLine } from "./rowrenamelog";

const TAB = "53367e46-1188-46be-a0cd-09c7617b3946";

describe("renameLogLine", () => {
    it("names the outcome, the tab, the typed name and what it replaced", () => {
        expect(renameLogLine(TAB, "saved", "Nghiên cứu", "Chửi tục")).toBe(
            '[rename] saved tab=53367e46 name="Nghiên cứu" from="Chửi tục"'
        );
    });

    it("leaves out from when nothing was typed over it", () => {
        expect(renameLogLine(TAB, "unchanged", "Same", "Same")).toBe('[rename] unchanged tab=53367e46 name="Same"');
    });

    it("keeps a dropped draft, quotes and all, on one line", () => {
        expect(renameLogLine(TAB, "dropped", 'say "hi"', "old")).toBe(
            '[rename] dropped tab=53367e46 name="say \\"hi\\"" from="old"'
        );
    });
});
