import { describe, expect, it } from "vitest";
import type { ProjectTreeRow } from "./agentsidebarmodel";
import { groupBoards } from "./boardgroups";

const group = (project: string): ProjectTreeRow => ({
    kind: "group",
    project,
    agents: 1,
    terminals: 0,
    services: 0,
    attn: 0,
    running: 0,
    open: true,
});
const board = (project: string, id: string): ProjectTreeRow => ({
    kind: "board",
    project,
    boardProject: project,
    boardId: id,
    name: id,
    chatId: "",
    chat: "",
    activets: 1,
});
const council = (project: string, id: string) => ({ kind: "council", project, id }) as unknown as ProjectTreeRow;

// a row as a short label: the fold's key and counts, a board's id (with > when drawn one level in), anything else its kind
function labels(rows: readonly ProjectTreeRow[]): string[] {
    return rows.map((r) => {
        switch (r.kind) {
            case "boards":
                return `[${r.key} ${r.shown}/${r.count}${r.open ? " open" : ""}]`;
            case "board":
                return `${r.group != null ? ">" : ""}${r.boardId}`;
            case "group":
                return `#${r.project}`;
            case "council":
                return `c:${(r as unknown as { id: string }).id}`;
            default:
                return r.kind;
        }
    });
}

const NONE = { leadKey: "flat", open: new Set<string>(), unread: new Set<string>() };

describe("groupBoards", () => {
    it("leaves a single board as a plain row", () => {
        const rows = [group("p"), council("p", "x"), board("p", "a")];
        expect(groupBoards(rows, NONE)).toEqual(rows);
    });

    it("folds two or more boards where the first was, and hides them while folded", () => {
        const rows = [group("p"), board("p", "a"), council("p", "x"), board("p", "b"), board("p", "c")];
        expect(labels(groupBoards(rows, NONE))).toEqual(["#p", "[project:p 0/3]", "c:x"]);
    });

    it("draws every board one level in once open, in their order", () => {
        const rows = [group("p"), council("p", "x"), board("p", "b"), board("p", "a")];
        expect(labels(groupBoards(rows, { ...NONE, open: new Set(["project:p"]) }))).toEqual([
            "#p",
            "c:x",
            "[project:p 2/2 open]",
            ">b",
            ">a",
        ]);
    });

    it("keeps the board on the stage and the unread ones while folded", () => {
        const rows = [group("p"), board("p", "a"), board("p", "b"), board("p", "c"), board("p", "d")];
        const out = groupBoards(rows, { ...NONE, shown: "p/c", unread: new Set(["p/a"]) });
        expect(labels(out)).toEqual(["#p", "[project:p 2/4]", ">a", ">c"]);
    });

    it("folds each folder apart, keyed by its project", () => {
        const rows = [group("p"), board("p", "a"), board("p", "b"), group("q"), board("q", "c"), board("q", "d")];
        const out = groupBoards(rows, { ...NONE, open: new Set(["project:q"]) });
        expect(labels(out)).toEqual(["#p", "[project:p 0/2]", "#q", "[project:q 2/2 open]", ">c", ">d"]);
    });

    it("keys By work's blocks by their block and the rows before any header by leadKey", () => {
        const divider: ProjectTreeRow = {
            kind: "divider",
            project: "",
            block: { key: "k1", label: "K1", count: 2, source: "hand" },
        };
        const rows = [board("p", "a"), board("q", "b"), divider, board("p", "c"), board("p", "d")];
        expect(labels(groupBoards(rows, { ...NONE, leadKey: "work" }))).toEqual([
            "[work 0/2]",
            "divider",
            "[block:k1 0/2]",
        ]);
    });

    it("hands the rows back untouched when there is no board", () => {
        const rows = [group("p"), council("p", "x")];
        expect(groupBoards(rows, NONE)).toBe(rows);
    });
});
