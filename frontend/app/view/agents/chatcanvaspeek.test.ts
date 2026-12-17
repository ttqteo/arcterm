// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { CanvasBoard } from "./canvasmodel";
import { canvasRevealed, peekBoards, peekPick, peekTitle, turnCanvas, turnReveal } from "./chatcanvaspeek";
import type { AgentPart } from "./chatmodel";

const f = (path: string) => ({ path, adds: 1, dels: 0 });
const board = (name: string, title?: string): CanvasBoard => ({ name, x: 0, y: 0, w: 1440, h: 900, title });

describe("turnCanvas", () => {
    it("names the canvas and its boards in the order the turn wrote them, once each", () => {
        const files = [
            f("D:\\p\\.superpowers\\design\\sidecar\\project\\Panel.dc.html"),
            f("D:\\p\\.superpowers\\design\\sidecar\\project\\Main.dc.html"),
            f("D:\\p\\.superpowers\\design\\sidecar\\project\\canvas.json"),
            f("D:\\p\\frontend\\x.tsx"),
        ];
        expect(turnCanvas(files, "D:\\p")).toEqual({
            topic: "sidecar",
            cwd: "D:\\p",
            boards: ["Panel.dc.html", "Main.dc.html"],
        });
    });

    it("reads a relative path against the agent's directory", () => {
        expect(turnCanvas([f(".superpowers/design/t/project/Main.dc.html")], "/home/me/p")).toEqual({
            topic: "t",
            cwd: "/home/me/p",
            boards: ["Main.dc.html"],
        });
    });

    it("is null for a turn that wrote no board, a board set aside, or a relative path with no directory", () => {
        expect(turnCanvas([f("/p/a.ts"), f("/p/.superpowers/design/t/project/canvas.json")], "/p")).toBeNull();
        expect(turnCanvas([f("/p/.superpowers/design/t/unchosen/B-x.dc.html")], "/p")).toBeNull();
        expect(turnCanvas([f(".superpowers/design/t/project/Main.dc.html")], null)).toBeNull();
    });

    it("takes the canvas the turn wrote more boards of, the first on a tie", () => {
        const files = [
            f("/p/.superpowers/design/a/project/Main.dc.html"),
            f("/p/.superpowers/design/b/project/Main.dc.html"),
            f("/p/.superpowers/design/b/project/Two.dc.html"),
        ];
        expect(turnCanvas(files, "/p")?.topic).toBe("b");
        expect(turnCanvas(files.slice(0, 2), "/p")?.topic).toBe("a");
    });

    it("takes the canvas the turn opened, with no boards when a script wrote them", () => {
        expect(turnCanvas([], "/p", { topic: "t" })).toEqual({ topic: "t", cwd: "/p", boards: [] });
        expect(turnCanvas([], "/p", { topic: "t", board: "A.dc.html" })?.boards).toEqual(["A.dc.html"]);
        expect(turnCanvas([], null, { topic: "t" })).toBeNull();
    });

    it("keeps the boards the edits wrote of the canvas it opened, over another one it wrote more of", () => {
        const files = [
            f("/p/.superpowers/design/a/project/Main.dc.html"),
            f("/p/.superpowers/design/b/project/Main.dc.html"),
            f("/p/.superpowers/design/b/project/Two.dc.html"),
        ];
        expect(turnCanvas(files, "/p", { topic: "a" })).toEqual({ topic: "a", cwd: "/p", boards: ["Main.dc.html"] });
    });
});

describe("canvasRevealed", () => {
    it("reads the canvas and the board a reveal names, wherever the call stands in the line", () => {
        expect(canvasRevealed("wsh ui reveal canvas:app-bar-quota")).toEqual({ topic: "app-bar-quota" });
        expect(
            canvasRevealed('node x.cjs && wc -c *.html && "/Users/me/.arc/bin/wsh" ui reveal canvas:t; git status')
        ).toEqual({
            topic: "t",
        });
        expect(canvasRevealed("wsh ui reveal canvas:t/Main")).toEqual({ topic: "t", board: "Main.dc.html" });
        expect(canvasRevealed("wsh ui reveal canvas:t/Main.dc.html")).toEqual({ topic: "t", board: "Main.dc.html" });
        expect(canvasRevealed("wsh ui reveal canvas:a\nwsh ui reveal canvas:b")).toEqual({ topic: "b" });
    });

    it("reads past a heredoc's own text", () => {
        const script = `python3 - <<'EOF'\nprint("it's", \`x)\nwsh ui reveal canvas:no\nEOF\n`;
        expect(canvasRevealed(`${script}cd /p && wsh ui reveal canvas:t; echo "exit $?"`)).toEqual({ topic: "t" });
        expect(canvasRevealed(`cat > a.cjs <<E && wsh ui reveal canvas:t\nit's\nE`)).toEqual({ topic: "t" });
        expect(canvasRevealed(script)).toBeNull();
    });

    it("is null for another command, another target, or a line that only mentions one", () => {
        expect(canvasRevealed("wsh ui reveal run:1")).toBeNull();
        expect(canvasRevealed("echo wsh ui reveal canvas:t")).toBeNull();
        expect(canvasRevealed('grep -rn "wsh ui reveal canvas:t" docs')).toBeNull();
    });
});

describe("turnReveal", () => {
    const work = (command: string, outcome?: string) =>
        ({
            kind: "work",
            work: {
                actions: [
                    { verb: "ran", target: command, outcome, detail: { kind: "bash", command, output: "", exit: 0 } },
                ],
            },
        }) as unknown as AgentPart;

    it("is the last canvas the turn opened, and none for a call that failed", () => {
        expect(turnReveal([work("wsh ui reveal canvas:a"), work("wsh ui reveal canvas:b"), work("ls")])).toEqual({
            topic: "b",
        });
        expect(turnReveal([work("wsh ui reveal canvas:a", "fail")])).toBeNull();
        expect(turnReveal([work("ls")])).toBeNull();
    });
});

describe("peekBoards", () => {
    it("keeps the boards the turn wrote, in canvas.json's order, and drops one canvas.json no longer lists", () => {
        const boards = [board("Main.dc.html"), board("Other.dc.html"), board("Panel.dc.html")];
        expect(peekBoards(boards, ["Panel.dc.html", "Main.dc.html", "Gone.dc.html"]).map((b) => b.name)).toEqual([
            "Main.dc.html",
            "Panel.dc.html",
        ]);
    });

    it("keeps every board when the turn named none", () => {
        expect(peekBoards([board("Main.dc.html"), board("Other.dc.html")], [])).toHaveLength(2);
    });
});

describe("peekTitle and peekPick", () => {
    it("names a board by its title, else its file name less the extension", () => {
        expect(peekTitle(board("Main.dc.html", "Cửa sổ lớn"))).toBe("Cửa sổ lớn");
        expect(peekTitle(board("Panel-wall.dc.html", "  "))).toBe("Panel-wall");
    });

    it("hands the modal rows with no letter, under the canvas's name", () => {
        expect(peekPick("sidecar", [board("Main.dc.html", "Main")])).toEqual({
            question: "sidecar",
            rows: [{ letter: "", title: "Main", board: "Main.dc.html" }],
        });
    });
});
