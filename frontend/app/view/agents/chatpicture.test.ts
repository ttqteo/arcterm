// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dataUrlPicture, pictureAt, saveName } from "./chatpicture";

const over = (attrs: Record<string, string> | null) => ({
    closest: (sel: string) =>
        sel === "img[data-chat-picture]" && attrs != null ? { getAttribute: (n: string) => attrs[n] ?? null } : null,
});

describe("pictureAt", () => {
    it("gives the name and path of the picture under the pointer, with no path for a pasted one", () => {
        const file = { "data-chat-picture": "shot.png", "data-chat-picture-path": "D:/a/shot.png" };
        expect(pictureAt(over(file))).toMatchObject({ name: "shot.png", path: "D:/a/shot.png" });
        expect(pictureAt(over({ "data-chat-picture": "Pasted image 1" }))).toMatchObject({ path: null });
    });

    it("gives none off a picture", () => {
        expect(pictureAt(over(null))).toBeNull();
        expect(pictureAt(null)).toBeNull();
        expect(pictureAt({})).toBeNull();
    });
});

describe("dataUrlPicture", () => {
    it("reads the bytes and the extension of a pasted image, and nothing from a blob: URL", () => {
        expect(dataUrlPicture("data:image/png;base64,iVBO")).toEqual({ data64: "iVBO", ext: "png" });
        expect(dataUrlPicture("data:image/jpeg;base64,/9j/")).toEqual({ data64: "/9j/", ext: "jpg" });
        expect(dataUrlPicture("data:image/svg+xml;charset=utf-8;base64,PHN2")).toEqual({ data64: "PHN2", ext: "svg" });
        expect(dataUrlPicture("blob:http://localhost/1")).toBeNull();
    });
});

describe("saveName", () => {
    it("keeps a file's own name and adds an extension to one without", () => {
        expect(saveName("fig.v2.PNG", "jpg")).toEqual({ file: "fig.v2.PNG", ext: "png" });
        expect(saveName("Pasted image 1", "jpg")).toEqual({ file: "Pasted image 1.jpg", ext: "jpg" });
        expect(saveName("", "png")).toEqual({ file: "image.png", ext: "png" });
    });
});
