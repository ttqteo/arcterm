import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({ BoardDeleteCommand: vi.fn() }));
const toasts = vi.hoisted(() => [] as unknown[]);

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: rpc }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (t: unknown) => toasts.push(t) }));
vi.mock("../agents/agentview", () => ({ setAgentView: () => {} }));
vi.mock("../agents/chatmodestore", () => ({ setChatMode: () => {} }));

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { centerModeAtom } from "../agents/agentcenter";
import { EMPTY_PROJECT_GRIDS } from "../agents/agentgrid";
import { projectGridsAtom } from "../agents/gridstore";
import { boardBubblesAtom, boardStageAtom } from "../boards/boardbubblesstore";
import { boardEntriesAtom, openBoardsAtom } from "../boards/boardentries";
import { hiddenBoardsAtom, openBoard, type BoardOpenModel } from "../boards/boardsplitstore";
import { boardNewShapesAtom, boardUnreadAtom } from "../boards/boardunreadstore";
import { deleteBoard } from "./boarddelete";
import { libraryBoardSelAtom } from "./librarystore";

function model(): BoardOpenModel {
    const focusIdAtom = atom<string | undefined>(undefined) as PrimitiveAtom<string | undefined>;
    return {
        focusIdAtom,
        agentsAtom: atom([{ id: "a1", blockId: "blk-a1", project: "arcterm" }]),
        terminalsAtom: atom([]),
        openTerminal: (id) => globalStore.set(focusIdAtom, id),
    };
}

const stored = new Map<string, string>();
const B1 = { project: "arcterm", boardId: "b1" };
const B2 = { project: "arcterm", boardId: "b2" };

beforeEach(() => {
    stored.clear();
    vi.stubGlobal("window", {
        localStorage: {
            getItem: (k: string) => stored.get(k) ?? null,
            setItem: (k: string, v: string) => void stored.set(k, v),
            removeItem: (k: string) => void stored.delete(k),
        },
    });
    toasts.length = 0;
    rpc.BoardDeleteCommand.mockReset();
    globalStore.set(projectGridsAtom, EMPTY_PROJECT_GRIDS);
    globalStore.set(boardEntriesAtom, []);
    globalStore.set(hiddenBoardsAtom, {});
    globalStore.set(centerModeAtom, "terminal");
    globalStore.set(boardBubblesAtom, {});
    globalStore.set(boardStageAtom, null);
    globalStore.set(libraryBoardSelAtom, null);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("deleteBoard", () => {
    it("lets go of everything that showed the board: its open entry, the stage it stood on, Library's open board", async () => {
        const m = model();
        openBoard(m, "a1", B2.project, B2.boardId);
        openBoard(m, "a1", B1.project, B1.boardId);
        expect(globalStore.get(boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "a1" });
        globalStore.set(libraryBoardSelAtom, B1);
        globalStore.set(hiddenBoardsAtom, { "arcterm/b1": 5 });
        globalStore.set(boardUnreadAtom, { "arcterm/b1": ["d1", "d2"], "arcterm/b2": ["d3"] });
        globalStore.set(boardNewShapesAtom, {
            "arcterm/b1": { d1: { added: ["s1"], changed: ["s2"] }, d2: { fresh: true, added: [], changed: [] } },
            "arcterm/b2": { d3: { added: ["s3"], changed: [] } },
        });
        rpc.BoardDeleteCommand.mockResolvedValue(undefined);

        expect(await deleteBoard(m, B1)).toBe(true);
        expect(rpc.BoardDeleteCommand).toHaveBeenCalledWith(expect.anything(), { project: "arcterm", boardid: "b1" });
        expect([...globalStore.get(openBoardsAtom).keys()]).toEqual(["arcterm/b2"]);
        expect(globalStore.get(boardStageAtom)).toBeNull();
        expect(globalStore.get(centerModeAtom)).toBe("terminal");
        expect(globalStore.get(libraryBoardSelAtom)).toBeNull();
        expect(globalStore.get(hiddenBoardsAtom)).toEqual({});
        // its unread drawings go with it, kept in localStorage that way; another board's stay
        expect(globalStore.get(boardUnreadAtom)).toEqual({ "arcterm/b2": ["d3"] });
        expect(JSON.parse(stored.get("board.unread") ?? "null")).toEqual({ "arcterm/b2": ["d3"] });
        // so do the shapes it was keeping to mark, in the atom and in localStorage
        const left = { "arcterm/b2": { d3: { added: ["s3"], changed: [] } } };
        expect(globalStore.get(boardNewShapesAtom)).toEqual(left);
        expect(JSON.parse(stored.get("board.newshapes") ?? "null")).toEqual(left);
    });

    it("leaves another board on the stage as it is", async () => {
        const m = model();
        openBoard(m, "a1", B2.project, B2.boardId);
        rpc.BoardDeleteCommand.mockResolvedValue(undefined);
        await deleteBoard(m, B1);
        expect(globalStore.get(boardStageAtom)).toEqual({ board: "arcterm/b2", holder: "a1" });
        expect([...globalStore.get(openBoardsAtom).keys()]).toEqual(["arcterm/b2"]);
    });

    it("on a refusal says why and keeps the board where it was", async () => {
        const m = model();
        openBoard(m, "a1", B1.project, B1.boardId);
        globalStore.set(libraryBoardSelAtom, B1);
        rpc.BoardDeleteCommand.mockRejectedValue(new Error("a turn is drawing on this board: stop it first"));
        expect(await deleteBoard(m, B1)).toBe(false);
        expect(toasts).toHaveLength(1);
        expect([...globalStore.get(openBoardsAtom).keys()]).toEqual(["arcterm/b1"]);
        expect(globalStore.get(boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "a1" });
        expect(globalStore.get(libraryBoardSelAtom)).toEqual(B1);
    });
});
