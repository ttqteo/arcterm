// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dragPathsFor } from "./droppaths";

describe("dragPathsFor", () => {
    it("takes the pasteboard's paths when they name the dropped files", () => {
        const paths = ["/Users/a/Downloads/report.docx", "/Users/a/b.png"];
        expect(dragPathsFor(paths, ["b.png", "report.docx"])).toEqual(paths);
    });

    it("matches a Vietnamese name whichever Unicode form each side uses", () => {
        const nfd = "/Users/a/VHU - báo cáoTTTN.docx".normalize("NFD");
        expect(dragPathsFor([nfd], ["VHU - báo cáoTTTN.docx".normalize("NFC")])).toEqual([nfd]);
    });

    it("refuses another drag's paths, so the drop is copied", () => {
        expect(dragPathsFor(["/Users/a/old.pdf"], ["new.pdf"])).toBeNull();
        expect(dragPathsFor(["/Users/a/x.pdf"], ["x.pdf", "y.pdf"])).toBeNull();
        expect(dragPathsFor(["/Users/a/x.pdf", "/Users/a/y.pdf"], ["x.pdf"])).toBeNull();
    });

    it("refuses an empty pasteboard or a drop of promised files", () => {
        expect(dragPathsFor([], ["IMG_0001.heic"])).toBeNull();
        expect(dragPathsFor(["/Users/a/x.pdf"], [])).toBeNull();
    });

    it("lets a folder ride along that WebKit gave no File for", () => {
        const paths = ["/Users/a/src/", "/Users/a/notes.md"];
        expect(dragPathsFor(paths, ["notes.md"])).toEqual(paths);
        expect(dragPathsFor(paths, ["src", "notes.md"])).toEqual(paths);
    });

    it("counts files of the same name in different folders apart", () => {
        const paths = ["/a/README.md", "/b/README.md"];
        expect(dragPathsFor(paths, ["README.md", "README.md"])).toEqual(paths);
        expect(dragPathsFor(paths, ["README.md"])).toBeNull();
    });
});
