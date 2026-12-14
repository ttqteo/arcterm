import { describe, expect, it } from "vitest";
import {
    applyBlockOrder,
    blockDropTarget,
    blockKeyOf,
    blockLabel,
    BOARDS_BLOCK,
    boardsBlockKey,
    canPlaceBlock,
    cutBlocks,
    dropEmptyBlocks,
    isBoardsBlock,
    isInsideBlock,
    keepMade,
    knownLabels,
    liveBlockKeys,
    mergeBlocks,
    moveBlock,
    moveChoices,
    OTHER_BLOCK,
    placeInBlock,
    pruneParents,
    prunePlaces,
    refileParents,
    renameBlock,
    renameInMade,
    renameInOrder,
    rowBlock,
    ungrouped,
    walkBlocks,
    type AgentBlock,
    type BlockItem,
    type BlockParents,
    type BlockPlace,
    type BlockPlaces,
    type BlockRow,
} from "./agentblocks";

function item(key: string, over: Partial<BlockItem> = {}): BlockItem {
    return { key, sessionId: `s-${key}`, agentIds: [key], pinned: false, ...over };
}

function hand(block: string, at = 1): BlockPlace {
    return { block, by: "hand", at };
}

function model(block: string, at = 1): BlockPlace {
    return { block, by: "model", at };
}

const NO_TITLES: ReadonlyMap<string, string> = new Map();

function cut(
    items: BlockItem[],
    places: BlockPlaces = {},
    order: string[] = [],
    titles: ReadonlyMap<string, string> = NO_TITLES
): AgentBlock[] {
    return cutBlocks(items, { places, effortTitles: titles, order, now: 0 });
}

function keysOf(blocks: AgentBlock[]): string[] {
    return blocks.map((b) => b.key);
}

/** `cut` with a made list: the blocks a person called into being by hand. */
function cutMade(
    items: BlockItem[],
    places: BlockPlaces,
    made: readonly string[],
    order: readonly string[] = [],
    titles: ReadonlyMap<string, string> = NO_TITLES
): AgentBlock[] {
    return cutBlocks(items, { places, effortTitles: titles, order, now: 0, made: new Set(made) });
}

describe("blockKeyOf", () => {
    it("is undefined for an item with no initiative and no place", () => {
        expect(blockKeyOf(item("a"), {})).toBeUndefined();
    });

    it("is undefined for an item with no session id and no initiative", () => {
        expect(blockKeyOf(item("a", { sessionId: undefined }), { "s-a": model("label:X") })).toBeUndefined();
    });

    it("reads a model place when the item has no initiative", () => {
        expect(blockKeyOf(item("a"), { "s-a": model("label:Docs") })).toBe("label:Docs");
    });

    it("reads a hand place as well", () => {
        expect(blockKeyOf(item("a"), { "s-a": hand("label:Docs") })).toBe("label:Docs");
    });

    it("ignores the place of another session", () => {
        expect(blockKeyOf(item("a"), { "s-b": hand("label:Docs") })).toBeUndefined();
    });

    it("lets the initiative beat a model place", () => {
        expect(blockKeyOf(item("a", { effortId: "e1" }), { "s-a": model("label:Docs") })).toBe("effort:e1");
    });

    it("lets a hand place beat the initiative, out of it", () => {
        expect(blockKeyOf(item("a", { effortId: "e1" }), { "s-a": hand("label:Side") })).toBe("label:Side");
    });

    it("lets a hand place beat the initiative, into it", () => {
        expect(blockKeyOf(item("a"), { "s-a": hand("effort:e1") })).toBe("effort:e1");
    });
});

describe("blockLabel", () => {
    it("is the title of an initiative", () => {
        expect(blockLabel("effort:e1", new Map([["e1", "Luận văn"]]))).toBe("Luận văn");
    });

    it("is the oid when the initiative is not loaded, or has no title", () => {
        expect(blockLabel("effort:e1", NO_TITLES)).toBe("e1");
        expect(blockLabel("effort:e1", new Map([["e1", ""]]))).toBe("e1");
    });

    it("is the text after label:, colons and all", () => {
        expect(blockLabel("label:Fix: login", NO_TITLES)).toBe("Fix: login");
    });

    it("is Other for the catch-all", () => {
        expect(blockLabel(OTHER_BLOCK, NO_TITLES)).toBe("Other");
    });
});

describe("cutBlocks", () => {
    it("puts a lead and its workers carrying an initiative into the initiative's block, as one item", () => {
        const run = item("run:r1", { effortId: "e1", agentIds: ["lead", "w1", "w2"] });
        const solo = item("agent:b", { effortId: "e1" });
        const blocks = cut([run, solo], {}, [], new Map([["e1", "Luận văn"]]));
        expect(blocks).toHaveLength(1);
        expect(blocks[0]).toMatchObject({ key: "effort:e1", label: "Luận văn", count: 2, source: "effort" });
        expect(blocks[0].items).toEqual([run, solo]);
    });

    it("counts items, not agents: a run of six agents beside one other item is two items, not seven", () => {
        const run = item("run:r1", { agentIds: ["lead", "w1", "w2", "w3", "w4", "w5"] });
        const lone = item("agent:x");
        const blocks = cut([run, lone], { "s-run:r1": model("label:X"), "s-agent:x": model("label:Y") });
        // label:X and label:Y each hold one item, so both fall into Other
        expect(keysOf(blocks)).toEqual([OTHER_BLOCK]);
        expect(blocks[0].count).toBe(2);
    });

    it("keeps an agent dragged out of its initiative's block out of it", () => {
        const a = item("a", { effortId: "e1" });
        const b = item("b", { effortId: "e1" });
        const c = item("c", { effortId: "e1" });
        const d = item("d");
        const places = { "s-c": hand("label:Side"), "s-d": hand("label:Side") };
        const blocks = cut([a, b, c, d], places);
        expect(keysOf(blocks)).toEqual(["effort:e1", "label:Side"]);
        expect(blocks[0].items).toEqual([a, b]);
        expect(blocks[1].items).toEqual([c, d]);
    });

    it("keeps an agent dragged into an initiative's block in it", () => {
        const a = item("a", { effortId: "e1" });
        const b = item("b", { effortId: "e1" });
        const x = item("x");
        const blocks = cut([a, b, x], { "s-x": hand("effort:e1") });
        expect(keysOf(blocks)).toEqual(["effort:e1"]);
        expect(blocks[0].items).toEqual([a, b, x]);
    });

    it("sends a block of one item to Other, with the items that have no block at all, in input order", () => {
        const a1 = item("a1");
        const a2 = item("a2");
        const lone = item("lone");
        const free = item("free");
        const blocks = cut([a1, lone, a2, free], {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-lone": model("label:Lone"),
        });
        expect(keysOf(blocks)).toEqual(["label:A", OTHER_BLOCK]);
        expect(blocks[1]).toMatchObject({ label: "Other", count: 2, source: "other" });
        expect(blocks[1].items).toEqual([lone, free]);
    });

    it("emits no Other block when every item has a block of two or more", () => {
        const blocks = cut([item("a1"), item("a2")], { "s-a1": model("label:A"), "s-a2": model("label:A") });
        expect(keysOf(blocks)).toEqual(["label:A"]);
    });

    it("keeps Other last even when it holds the asking agent", () => {
        const a1 = item("a1");
        const a2 = item("a2");
        const asking = item("asking", { askingMs: 99_000 });
        const blocks = cut([asking, a1, a2], { "s-a1": model("label:A"), "s-a2": model("label:A") });
        expect(keysOf(blocks)).toEqual(["label:A", OTHER_BLOCK]);
        expect(blocks[1].items).toEqual([asking]);
    });

    it("puts Boards' place before Other until the person drags either, then where the stored order puts it", () => {
        const items = [item("a1"), item("a2"), item("b1"), item("b2"), item("free")];
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
        };
        const withBoards = (order: string[]) =>
            keysOf(cutBlocks(items, { places, effortTitles: NO_TITLES, order, now: 0, boards: true }));
        expect(withBoards(["label:A", "label:B"])).toEqual(["label:A", "label:B", BOARDS_BLOCK, OTHER_BLOCK]);
        expect(withBoards([OTHER_BLOCK, "label:A", BOARDS_BLOCK, "label:B"])).toEqual([
            OTHER_BLOCK,
            "label:A",
            BOARDS_BLOCK,
            "label:B",
        ]);
        expect(withBoards(["label:A", OTHER_BLOCK, "label:B"])).toEqual([
            "label:A",
            OTHER_BLOCK,
            "label:B",
            BOARDS_BLOCK,
        ]);
        const boards = cutBlocks(items, { places, effortTitles: NO_TITLES, order: [], now: 0, boards: true });
        expect(boards.find((b) => b.key === BOARDS_BLOCK)).toEqual({
            key: BOARDS_BLOCK,
            label: "Boards",
            count: 0,
            source: "boards",
            items: [],
            depth: 0,
            children: [],
        });
    });

    it("keeps a block that asks above an Other the person dragged to the top", () => {
        const items = [item("a1"), item("a2", { askingMs: 5_000 }), item("b1"), item("b2"), item("free")];
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
        };
        expect(keysOf(cut(items, places, [OTHER_BLOCK, "label:B", "label:A"]))).toEqual([
            "label:A",
            OTHER_BLOCK,
            "label:B",
        ]);
    });

    it("lifts a block whose worker, nested inside a run item, is asking", () => {
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-run:r1": model("label:B"),
        };
        const order = ["label:A", "label:B"];
        const quiet = [item("a1"), item("a2"), item("b1"), item("run:r1", { agentIds: ["lead", "w1"] })];
        expect(keysOf(cut(quiet, places, order))).toEqual(["label:A", "label:B"]);
        const asking = [
            item("a1"),
            item("a2"),
            item("b1"),
            item("run:r1", { agentIds: ["lead", "w1"], askingMs: 4000 }),
        ];
        expect(keysOf(cut(asking, places, order))).toEqual(["label:B", "label:A"]);
    });

    it("orders two asking blocks by the longest wait, longest first", () => {
        const items = [
            item("a1", { askingMs: 1000 }),
            item("a2"),
            item("b1", { askingMs: 9000 }),
            item("b2", { askingMs: 2000 }),
            item("c1"),
            item("c2"),
        ];
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
            "s-c1": model("label:C"),
            "s-c2": model("label:C"),
        };
        expect(keysOf(cut(items, places, ["label:C", "label:A", "label:B"]))).toEqual([
            "label:B",
            "label:A",
            "label:C",
        ]);
    });

    it("falls back to the stored order for two blocks that wait equally long", () => {
        const items = [item("a1", { askingMs: 5000 }), item("a2"), item("b1", { askingMs: 5000 }), item("b2")];
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
        };
        expect(keysOf(cut(items, places, ["label:B", "label:A"]))).toEqual(["label:B", "label:A"]);
    });

    it("does not lift a block for a pinned asking agent, which belongs to no block", () => {
        const pinnedAsking = item("a1", { pinned: true, askingMs: 50_000 });
        const a2 = item("a2");
        const a3 = item("a3");
        const b1 = item("b1");
        const b2 = item("b2");
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-a3": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
        };
        const blocks = cut([pinnedAsking, a2, a3, b1, b2], places, ["label:B", "label:A"]);
        expect(keysOf(blocks)).toEqual(["label:B", "label:A"]);
        expect(blocks[1].count).toBe(2);
        expect(blocks[1].items).toEqual([a2, a3]);
    });

    it("counts only what it draws: a pinned item neither counts nor keeps a block of two alive", () => {
        const pinned = item("a1", { pinned: true });
        const a2 = item("a2");
        const blocks = cut([pinned, a2], { "s-a1": model("label:A"), "s-a2": model("label:A") });
        expect(keysOf(blocks)).toEqual([OTHER_BLOCK]);
        expect(blocks[0]).toMatchObject({ count: 1 });
        expect(blocks[0].items).toEqual([a2]);
    });

    it("draws no divider for a block whose items are all pinned", () => {
        const items = [item("a1", { pinned: true }), item("a2", { pinned: true }), item("b1"), item("b2")];
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
        };
        expect(keysOf(cut(items, places))).toEqual(["label:B"]);
        // and the same for Other, which holds only a pinned item
        expect(keysOf(cut([item("x", { pinned: true })]))).toEqual([]);
    });

    it("puts a block the stored order does not hold in front, and keeps stored ones in their stored order", () => {
        const items = [item("a1"), item("a2"), item("b1"), item("b2"), item("c1"), item("c2")];
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
            "s-c1": model("label:C"),
            "s-c2": model("label:C"),
        };
        expect(keysOf(cut(items, places, ["label:C", "label:A"]))).toEqual(["label:B", "label:C", "label:A"]);
        expect(keysOf(cut(items, places, []))).toEqual(["label:A", "label:B", "label:C"]);
    });

    it("reads the source of a block from the places behind it", () => {
        const items = [item("a1"), item("a2"), item("b1"), item("b2"), item("c1"), item("c2")];
        const places = {
            "s-a1": hand("label:A"),
            "s-a2": hand("label:A"),
            "s-b1": hand("label:B"),
            "s-b2": model("label:B"),
            "s-c1": model("label:C"),
            "s-c2": model("label:C"),
        };
        const blocks = cut(items, places);
        expect(blocks.map((b) => b.source)).toEqual(["hand", "model", "model"]);
    });

    it("reads the source of a hand-built initiative block as effort", () => {
        const blocks = cut([item("a", { effortId: "e1" }), item("x")], { "s-x": hand("effort:e1") });
        expect(blocks[0].source).toBe("effort");
    });

    it("keeps each block's items in input order", () => {
        const a1 = item("a1");
        const b1 = item("b1");
        const a2 = item("a2");
        const b2 = item("b2");
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
        };
        const blocks = cut([a2, b1, a1, b2], places);
        expect(blocks[0].items).toEqual([a2, a1]);
        expect(blocks[1].items).toEqual([b1, b2]);
    });
});

describe("cutBlocks: a block made by hand", () => {
    const solo = item("a");
    const filler = [item("b1"), item("b2")];
    const places = { "s-a": hand("label:Mine"), "s-b1": model("label:B"), "s-b2": model("label:B") };

    it("is a block of its own with one item, where an unmade one falls into Other", () => {
        expect(keysOf(cut([solo, ...filler], places))).toEqual(["label:B", OTHER_BLOCK]);
        const made = cutMade([solo, ...filler], places, ["label:Mine"]);
        expect(keysOf(made)).toEqual(["label:Mine", "label:B"]);
        expect(made[0]).toMatchObject({ label: "Mine", count: 1, source: "hand", items: [solo] });
        // and Other is gone: its only item moved into the made block
        expect(keysOf(made)).not.toContain(OTHER_BLOCK);
    });

    it("exempts only the keys it lists: an unlisted block of one still falls into Other", () => {
        const two = item("c");
        const blocks = cutMade([solo, two, ...filler], { ...places, "s-c": hand("label:Other one") }, ["label:Mine"]);
        expect(keysOf(blocks)).toEqual(["label:Mine", "label:B", OTHER_BLOCK]);
        expect(blocks[2].items).toEqual([two]);
    });

    it("takes a made key that no item holds as no block at all", () => {
        expect(keysOf(cutMade(filler, places, ["label:Mine", "label:Gone"]))).toEqual(["label:B"]);
    });

    it("keeps every other rule: an all-pinned made block draws no divider, and its pinned item does not count", () => {
        const pinned = item("a", { pinned: true });
        expect(keysOf(cutMade([pinned, ...filler], places, ["label:Mine"]))).toEqual(["label:B"]);
        const withUnpinned = cutMade([pinned, item("a2")], { ...places, "s-a2": hand("label:Mine") }, ["label:Mine"]);
        expect(withUnpinned[0]).toMatchObject({ key: "label:Mine", count: 1 });
        expect(withUnpinned[0].items.map((i) => i.key)).toEqual(["a2"]);
    });

    it("sits in the stored block order like any other block", () => {
        expect(keysOf(cutMade([solo, ...filler], places, ["label:Mine"], ["label:B", "label:Mine"]))).toEqual([
            "label:B",
            "label:Mine",
        ]);
    });

    it("leaves the cut alone when no made set is given", () => {
        const items = [solo, ...filler];
        expect(cutBlocks(items, { places, effortTitles: NO_TITLES, order: [], now: 0, made: new Set() })).toEqual(
            cut(items, places)
        );
    });
});

describe("dropEmptyBlocks", () => {
    it("keeps a closed session's place while a live session shares its block", () => {
        const places = { open: hand("label:A"), closed: model("label:A") };
        expect(dropEmptyBlocks(places, new Set(["label:A"]))).toBe(places);
    });

    it("drops every place of a block no live session is in", () => {
        const places = { open: hand("label:A"), gone1: model("label:B"), gone2: hand("label:B") };
        expect(dropEmptyBlocks(places, new Set(["label:A"]))).toEqual({ open: hand("label:A") });
    });

    it("drops them all when nothing is live, and the made list follows", () => {
        const places = { gone: hand("label:Mine") };
        const next = dropEmptyBlocks(places, new Set());
        expect(next).toEqual({});
        expect(keepMade(["label:Mine"], next)).toEqual([]);
    });

    it("keeps a parent's places while a block inside it is live, at any depth", () => {
        const places = { p1: hand("label:Top"), p2: model("label:Mid"), gone: model("label:Dead") };
        const parents = { "label:Mid": "label:Top", "label:Leaf": "label:Mid" };
        expect(dropEmptyBlocks(places, new Set(["label:Leaf"]), parents)).toEqual({
            p1: hand("label:Top"),
            p2: model("label:Mid"),
        });
        // without the links the same live set keeps none of them
        expect(dropEmptyBlocks(places, new Set(["label:Leaf"]))).toEqual({});
    });

    it("lets an initiative child, which has no places, keep its label parent alive", () => {
        const places = { p1: hand("label:Top") };
        expect(dropEmptyBlocks(places, new Set(["effort:e1"]), { "effort:e1": "label:Top" })).toBe(places);
    });

    it("does not read a link as life: a parent whose child is dead goes too", () => {
        const places = { p1: hand("label:Top") };
        expect(dropEmptyBlocks(places, new Set(), { "label:Kid": "label:Top" })).toEqual({});
    });

    it("walks a cycle in the links once and ends", () => {
        const places = { p1: hand("label:A"), p2: hand("label:B") };
        const parents = { "label:A": "label:B", "label:B": "label:A" };
        expect(dropEmptyBlocks(places, new Set(["label:A"]), parents)).toBe(places);
    });
});

describe("keepMade", () => {
    it("keeps the keys some place still points at, in their order", () => {
        const places = { s1: hand("label:B"), s2: model("label:A"), s3: hand("label:A") };
        expect(keepMade(["label:A", "label:B", "label:C"], places)).toEqual(["label:A", "label:B"]);
    });

    it("drops a key whose last place moved away", () => {
        const before = { s1: hand("label:Mine", 1) };
        expect(keepMade(["label:Mine"], before)).toEqual(["label:Mine"]);
        const after = placeInBlock(before, "s1", "label:Other", "hand", 2);
        expect(keepMade(["label:Mine"], after)).toEqual([]);
    });

    it("keeps the key while one place of several is left behind", () => {
        const places = { s1: hand("label:Mine", 1), s2: hand("label:Mine", 2) };
        const after = placeInBlock(places, "s1", "label:Other", "hand", 3);
        expect(keepMade(["label:Mine"], after)).toEqual(["label:Mine"]);
    });

    it("drops a key whose places prunePlaces cut", () => {
        const places: Record<string, BlockPlace> = { old: hand("label:Mine", 1) };
        for (let i = 2; i <= 4; i++) {
            places[`s${i}`] = model("label:A", i);
        }
        expect(keepMade(["label:Mine"], places)).toEqual(["label:Mine"]);
        expect(keepMade(["label:Mine"], prunePlaces(places, 3))).toEqual([]);
    });

    it("lists a key once, and gives an empty list for an empty list or no places", () => {
        expect(keepMade(["label:A", "label:A"], { s1: hand("label:A") })).toEqual(["label:A"]);
        expect(keepMade([], { s1: hand("label:A") })).toEqual([]);
        expect(keepMade(["label:A"], {})).toEqual([]);
    });
});

describe("renameInMade", () => {
    it("carries the mark to the new key, where the old one stood", () => {
        expect(renameInMade(["label:A", "label:Old", "label:C"], "label:Old", "label:New")).toEqual([
            "label:A",
            "label:New",
            "label:C",
        ]);
    });

    it("does not mark a block that was not made: the list stays as it was", () => {
        expect(renameInMade(["label:A"], "label:Old", "label:New")).toEqual(["label:A"]);
    });

    it("drops the old key when the new one is made already, which keeps its own mark", () => {
        expect(renameInMade(["label:Old", "label:New"], "label:Old", "label:New")).toEqual(["label:New"]);
    });

    it("leaves the list alone for a rename to the same key", () => {
        expect(renameInMade(["label:A"], "label:A", "label:A")).toEqual(["label:A"]);
    });

    it("a merge does not carry it: the block folded away is dropped by keepMade, the target keeps its own state", () => {
        const places = { s1: hand("label:From", 1), s2: hand("label:Into", 2) };
        const merged = mergeBlocks(places, "label:From", "label:Into", 3);
        // both were made: only the target is left
        expect(keepMade(["label:From", "label:Into"], merged)).toEqual(["label:Into"]);
        // only the folded block was made: the target does not inherit it
        expect(keepMade(["label:From"], merged)).toEqual([]);
        // a rename of the same block carries it
        const renamed = renameBlock(places, "label:From", "label:New", 3);
        expect(keepMade(renameInMade(["label:From"], "label:From", "label:New"), renamed)).toEqual(["label:New"]);
    });
});

describe("moveChoices", () => {
    const places = {
        "s-a1": model("label:A"),
        "s-a2": model("label:A"),
        "s-b1": model("label:B"),
        "s-b2": model("label:B"),
        "s-m": hand("label:Mine"),
    };
    const opts = (over: Partial<Parameters<typeof cutBlocks>[1]> = {}) => ({
        places,
        effortTitles: NO_TITLES,
        order: ["label:B", "label:A", "label:Mine"],
        now: 0,
        made: new Set(["label:Mine"]),
        ...over,
    });
    const items = [item("a1"), item("a2"), item("b1"), item("b2"), item("m"), item("x")];

    it("lists the blocks in drawn order, Other last, and marks the one that holds the item", () => {
        expect(moveChoices(items, opts(), "a1")).toEqual([
            { key: "label:B", label: "B", current: false },
            { key: "label:A", label: "A", current: true },
            { key: "label:Mine", label: "Mine", current: false },
            { key: OTHER_BLOCK, label: "Other", current: false },
        ]);
        expect(moveChoices(items, opts(), "x").map((c) => c.key + (c.current ? "*" : ""))).toEqual([
            "label:B",
            "label:A",
            "label:Mine",
            "*other*",
        ]);
    });

    it("is the same list the rail draws when no item is pinned", () => {
        expect(moveChoices(items, opts(), "a1").map((c) => c.key)).toEqual(
            keysOf(cutMade(items, places, ["label:Mine"], opts().order))
        );
    });

    it("leaves Other out when no item falls into it, and marks nothing for a key no item has", () => {
        const noOther = items.filter((i) => i.key !== "x");
        const choices = moveChoices(noOther, opts(), "x");
        expect(choices.map((c) => c.key)).toEqual(["label:B", "label:A", "label:Mine"]);
        expect(choices.some((c) => c.current)).toBe(false);
    });

    it("lists a block whose items are all pinned, though the rail draws no divider for it", () => {
        const pinned = items.map((i) => (i.key === "m" ? { ...i, pinned: true } : i));
        expect(keysOf(cutMade(pinned, places, ["label:Mine"], opts().order))).not.toContain("label:Mine");
        expect(moveChoices(pinned, opts(), "a1").map((c) => c.key)).toEqual([
            "label:B",
            "label:A",
            "label:Mine",
            OTHER_BLOCK,
        ]);
    });

    it("marks the block of a pinned item as its current one", () => {
        const pinned = items.map((i) => (i.key === "a1" ? { ...i, pinned: true } : i));
        expect(moveChoices(pinned, opts(), "a1").find((c) => c.current)?.key).toBe("label:A");
    });

    it("keeps the drawn order: a pinned item that asks lifts no block", () => {
        const asking = items.map((i) => (i.key === "a1" ? { ...i, pinned: true, askingMs: 90_000 } : i));
        expect(moveChoices(asking, opts(), "x").map((c) => c.key)).toEqual([
            "label:B",
            "label:A",
            "label:Mine",
            OTHER_BLOCK,
        ]);
        // an unpinned one does, as the rail draws it
        const lifted = items.map((i) => (i.key === "a1" ? { ...i, askingMs: 90_000 } : i));
        expect(moveChoices(lifted, opts(), "x").map((c) => c.key)).toEqual([
            "label:A",
            "label:B",
            "label:Mine",
            OTHER_BLOCK,
        ]);
    });

    it("lists an unmade block of one under Other, as the rail does", () => {
        const choices = moveChoices(items, opts({ made: new Set() }), "x");
        expect(choices.map((c) => c.key)).toEqual(["label:B", "label:A", OTHER_BLOCK]);
        expect(choices.find((c) => c.current)?.key).toBe(OTHER_BLOCK);
    });

    it("gives an initiative's block its title", () => {
        const eff = [item("e1", { effortId: "f" }), item("e2", { effortId: "f" })];
        expect(
            moveChoices(eff, opts({ places: {}, made: new Set(), effortTitles: new Map([["f", "Release"]]) }), "e1")
        ).toEqual([{ key: "effort:f", label: "Release", current: true }]);
    });
});

describe("applyBlockOrder", () => {
    it("puts a key the order does not hold in front, in input order, and keeps stored keys in stored order", () => {
        expect(applyBlockOrder(["a", "b", "c", "d"], ["d", "x", "b"])).toEqual(["a", "c", "d", "b"]);
    });

    it("returns the keys as they came when nothing is stored", () => {
        expect(applyBlockOrder(["a", "b"], [])).toEqual(["a", "b"]);
    });
});

describe("moveBlock", () => {
    it("moves a block right before another", () => {
        expect(moveBlock(["a", "b", "c", "d"], "d", "b")).toEqual(["a", "d", "b", "c"]);
    });

    it("moves a block to the end with no target", () => {
        expect(moveBlock(["a", "b", "c"], "a", null)).toEqual(["b", "c", "a"]);
    });

    it("leaves the order alone when a block is dropped before itself", () => {
        expect(moveBlock(["a", "b", "c"], "b", "b")).toEqual(["a", "b", "c"]);
    });

    it("keeps keys the list does not show where they were", () => {
        expect(moveBlock(["a", "gone", "b", "c"], "c", "a")).toEqual(["c", "a", "gone", "b"]);
    });

    it("never changes the list it was given", () => {
        const stored = ["a", "b", "c"];
        moveBlock(stored, "c", "a");
        expect(stored).toEqual(["a", "b", "c"]);
    });

    it("lets a block be moved on a profile that stored nothing yet, given the keys as drawn", () => {
        // X, Y, Z are all unknown to the stored order and drawn in that order; moving Z before X must show Z first
        const stored = moveBlock([], "Z", "X", ["X", "Y", "Z"]);
        expect(applyBlockOrder(["X", "Y", "Z"], stored)).toEqual(["Z", "X", "Y"]);
    });

    it("seeds only the drawn keys the list lacks, in front, as applyBlockOrder reads them", () => {
        // drawn: new, a, b with stored [b, a]: shown order is new, b, a. Moving a before new gives a, new, b
        const stored = moveBlock(["b", "a"], "a", "new", ["new", "b", "a"]);
        expect(applyBlockOrder(["new", "b", "a"], stored)).toEqual(["a", "new", "b"]);
    });

    it("seeds Boards and Other where they are drawn, at the end, so a drag of another block leaves them there", () => {
        const shown = ["label:A", "label:B", BOARDS_BLOCK, OTHER_BLOCK];
        expect(moveBlock(["label:A", "label:B"], "label:B", "label:A", shown)).toEqual([
            "label:B",
            "label:A",
            BOARDS_BLOCK,
            OTHER_BLOCK,
        ]);
        expect(moveBlock(["label:A", "label:B"], OTHER_BLOCK, "label:A", shown)).toEqual([
            OTHER_BLOCK,
            "label:A",
            "label:B",
            BOARDS_BLOCK,
        ]);
    });
});

describe("blockDropTarget", () => {
    const row = (kind: string, block?: string): BlockRow =>
        block == null ? { kind } : { kind, block: { key: block } };
    // 0 pinned agent, 1 council, 2 [A], 3-4 agents, 5 [B], 6-7 agents, 8 [Other], 9 agent, 10 plain divider, 11 terminal
    const rows: BlockRow[] = [
        row("parent"),
        row("council"),
        row("divider", "label:A"),
        row("parent"),
        row("parent"),
        row("divider", "label:B"),
        row("parent"),
        row("parent"),
        row("divider", OTHER_BLOCK),
        row("parent"),
        row("divider"),
        row("terminal"),
    ];

    it("says a gap below a divider falls inside that divider's block", () => {
        expect(blockDropTarget(rows, 3).inside).toBe("label:A");
        expect(blockDropTarget(rows, 4).inside).toBe("label:A");
        expect(blockDropTarget(rows, 7).inside).toBe("label:B");
        expect(blockDropTarget(rows, 9).inside).toBe(OTHER_BLOCK);
    });

    it("says a gap right above a divider is the end of the block above it", () => {
        expect(blockDropTarget(rows, 5).inside).toBe("label:A");
        expect(blockDropTarget(rows, 8).inside).toBe("label:B");
    });

    it("says the gap above the plain divider is the end of the last block", () => {
        expect(blockDropTarget(rows, 10).inside).toBe(OTHER_BLOCK);
    });

    it("says a gap above the first divider, or below the plain divider, falls inside no block", () => {
        expect(blockDropTarget(rows, 0).inside).toBeNull();
        expect(blockDropTarget(rows, 1).inside).toBeNull();
        expect(blockDropTarget(rows, 2).inside).toBeNull();
        expect(blockDropTarget(rows, 11).inside).toBeNull();
        expect(blockDropTarget(rows, rows.length).inside).toBeNull();
    });

    it("says a divider dropped on the gap above a block's divider lands before that block", () => {
        expect(blockDropTarget(rows, 2).before).toBe("label:A");
        expect(blockDropTarget(rows, 5).before).toBe("label:B");
    });

    it("puts the loose councils above the blocks in no block, and right above the first divider before it", () => {
        const loose: BlockRow[] = [row("queuedentry"), row("council"), row("divider", "label:A"), row("parent")];
        expect(blockDropTarget(loose, 1)).toEqual({ inside: null, before: undefined });
        expect(blockDropTarget(loose, 2)).toEqual({ inside: null, before: "label:A", parent: null });
    });

    it("puts a gap among the boards inside the Boards block, which no divider lands in; right above it is before Boards", () => {
        // 0 [A], 1 agent, 2 [Boards], 3-4 boards, 5 [Other], 6 agent
        const withBoards: BlockRow[] = [
            row("divider", "label:A"),
            row("parent"),
            row("divider", BOARDS_BLOCK),
            row("board"),
            row("board"),
            row("divider", OTHER_BLOCK),
            row("parent"),
        ];
        expect(blockDropTarget(withBoards, 2)).toEqual({ inside: "label:A", before: BOARDS_BLOCK, parent: null });
        for (const index of [3, 4]) {
            expect(blockDropTarget(withBoards, index)).toEqual({ inside: BOARDS_BLOCK, before: undefined });
        }
        expect(blockDropTarget(withBoards, 5)).toEqual({ inside: BOARDS_BLOCK, before: OTHER_BLOCK, parent: null });
        expect(blockDropTarget(withBoards, withBoards.length)).toEqual({
            inside: OTHER_BLOCK,
            before: null,
            parent: null,
        });
        // a folder's Boards divider in By project: its gaps are inside it, up to the next folder
        const folder: BlockRow[] = [
            row("group"),
            row("parent"),
            row("divider", boardsBlockKey("p")),
            row("board"),
            row("group"),
            row("parent"),
        ];
        expect(blockDropTarget(folder, 2).inside).toBeNull();
        expect(blockDropTarget(folder, 3).inside).toBe(boardsBlockKey("p"));
        expect(blockDropTarget(folder, 4).inside).toBe(boardsBlockKey("p"));
        expect(blockDropTarget(folder, 5).inside).toBeNull();
    });

    it("says a divider dropped above Other lands before Other, and at the end of the last block at the end", () => {
        expect(blockDropTarget(rows, 8).before).toBe(OTHER_BLOCK);
        expect(blockDropTarget(rows, 10).before).toBeNull();
    });

    it("says a divider dropped at the end of the last block of a list with no Other lands at the end", () => {
        const blocksOnly = [row("divider", "label:A"), row("parent"), row("divider", "label:B"), row("parent")];
        expect(blockDropTarget(blocksOnly, blocksOnly.length)).toEqual({
            inside: "label:B",
            before: null,
            parent: null,
        });
    });

    it("says a divider may not land inside a block's rows, nor beside the rows that are no block's", () => {
        for (const index of [0, 1, 3, 4, 6, 7, 9, 11, rows.length]) {
            expect(blockDropTarget(rows, index).before).toBeUndefined();
        }
    });

    it("finds no block in a list with no block dividers", () => {
        const flat = [row("parent"), row("parent"), row("divider"), row("terminal")];
        for (let i = 0; i <= flat.length; i++) {
            expect(blockDropTarget(flat, i)).toEqual({ inside: null, before: undefined });
        }
    });
});

describe("placeInBlock", () => {
    it("files a session under a block, stamped with who put it there and when", () => {
        expect(placeInBlock({}, "s1", "label:A", "hand", 100)).toEqual({ s1: hand("label:A", 100) });
    });

    it("lets a hand place overwrite a model place", () => {
        const next = placeInBlock({ s1: model("label:A", 1) }, "s1", "label:B", "hand", 100);
        expect(next.s1).toEqual(hand("label:B", 100));
    });

    it("lets a hand place overwrite another hand place", () => {
        const next = placeInBlock({ s1: hand("label:A", 1) }, "s1", "label:B", "hand", 100);
        expect(next.s1).toEqual(hand("label:B", 100));
    });

    it("refuses a model place over a hand place, handing back the same map", () => {
        const places = { s1: hand("label:A", 1) };
        expect(placeInBlock(places, "s1", "label:B", "model", 100)).toBe(places);
    });

    it("refuses a model place over a model place: a placed session is frozen", () => {
        const places = { s1: model("label:A", 1) };
        expect(placeInBlock(places, "s1", "label:B", "model", 100)).toBe(places);
    });

    it("places a model place on a session with none, and leaves the others alone", () => {
        const places = { s2: hand("label:Z", 5) };
        expect(placeInBlock(places, "s1", "label:A", "model", 100)).toEqual({
            s2: hand("label:Z", 5),
            s1: model("label:A", 100),
        });
    });

    it("never changes the map it was given", () => {
        const places = { s1: model("label:A", 1) };
        placeInBlock(places, "s1", "label:B", "hand", 100);
        expect(places).toEqual({ s1: model("label:A", 1) });
    });
});

describe("renameBlock", () => {
    it("rewrites the key and restamps every place behind it as a hand place", () => {
        const places: BlockPlaces = {
            s1: model("label:Old", 1),
            s2: hand("label:Old", 2),
            s3: model("label:Other thing", 3),
        };
        expect(renameBlock(places, "label:Old", "label:New", 100)).toEqual({
            s1: hand("label:New", 100),
            s2: hand("label:New", 100),
            s3: model("label:Other thing", 3),
        });
    });

    it("hands back the same map when nobody is behind the key, or the name does not change", () => {
        const places = { s1: model("label:A", 1) };
        expect(renameBlock(places, "label:Nobody", "label:New", 100)).toBe(places);
        expect(renameBlock(places, "label:A", "label:A", 100)).toBe(places);
    });
});

describe("mergeBlocks", () => {
    it("folds the places of one label key into another, as hand places", () => {
        const places: BlockPlaces = {
            s1: model("label:From", 1),
            s2: model("label:Into", 2),
            s3: hand("label:From", 3),
        };
        expect(mergeBlocks(places, "label:From", "label:Into", 100)).toEqual({
            s1: hand("label:Into", 100),
            s2: model("label:Into", 2),
            s3: hand("label:Into", 100),
        });
    });

    it("can fold into an initiative's block", () => {
        const next = mergeBlocks({ s1: model("label:From", 1) }, "label:From", "effort:e1", 100);
        expect(next.s1).toEqual(hand("effort:e1", 100));
    });
});

// The contract the comments state (run 935e30b1, chunk 29): the pure functions move the places of any key, an
// initiative's hand places too; only the store (agentgroupstore.ts renameBlockLabels, mergeBlockLabels) limits rename
// and merge to label blocks, and its test holds that rule.
describe("renameBlock and mergeBlocks on an initiative's block", () => {
    const places: BlockPlaces = { dragged: hand("effort:e1", 1), other: model("label:A", 2) };

    it("move the hand places an initiative's block holds, like a label's", () => {
        expect(renameBlock(places, "effort:e1", "label:B", 100)).toEqual({
            dragged: hand("label:B", 100),
            other: model("label:A", 2),
        });
        expect(mergeBlocks(places, "effort:e1", "label:A", 100)).toEqual({
            dragged: hand("label:A", 100),
            other: model("label:A", 2),
        });
    });
});

describe("renameInOrder", () => {
    it("puts the new key where the old one stood", () => {
        expect(renameInOrder(["a", "label:Old", "c"], "label:Old", "label:New")).toEqual(["a", "label:New", "c"]);
    });

    it("drops the old key when the new one is already in the order, which keeps its own place", () => {
        expect(renameInOrder(["label:Old", "b", "label:New"], "label:Old", "label:New")).toEqual(["b", "label:New"]);
    });

    it("leaves an order that does not hold the old key as it was", () => {
        expect(renameInOrder(["a", "b"], "label:Old", "label:New")).toEqual(["a", "b"]);
    });
});

describe("prunePlaces", () => {
    it("keeps the newest cap entries and drops the rest", () => {
        const places: Record<string, BlockPlace> = {};
        for (let i = 0; i < 250; i++) {
            places[`s${i}`] = model("label:A", i);
        }
        const kept = prunePlaces(places, 200);
        expect(Object.keys(kept)).toHaveLength(200);
        expect(kept.s249).toBeDefined();
        expect(kept.s50).toBeDefined();
        expect(kept.s49).toBeUndefined();
        expect(kept.s0).toBeUndefined();
    });

    it("hands back the same map when it fits", () => {
        const places = { s1: model("label:A", 1), s2: model("label:A", 2) };
        expect(prunePlaces(places, 2)).toBe(places);
    });

    it("keeps nothing for a cap of zero", () => {
        expect(prunePlaces({ s1: model("label:A", 1) }, 0)).toEqual({});
    });
});

describe("ungrouped", () => {
    it("names the sessions with no initiative and no place, in input order", () => {
        const items = [item("a"), item("b"), item("c")];
        expect(ungrouped(items, {})).toEqual(["s-a", "s-b", "s-c"]);
    });

    it("never names a placed session, whoever placed it and however its title changed", () => {
        const items = [item("a"), item("b"), item("c")];
        const places = { "s-a": model("label:X", 1), "s-b": hand("label:Y", 2) };
        expect(ungrouped(items, places)).toEqual(["s-c"]);
    });

    it("skips an item with an initiative, one with no session id yet, and a session named twice", () => {
        const items = [
            item("a", { effortId: "e1" }),
            item("b", { sessionId: undefined }),
            item("c"),
            item("c-again", { sessionId: "s-c" }),
        ];
        expect(ungrouped(items, {})).toEqual(["s-c"]);
    });

    it("names a pinned item: it is filed, so it goes back to its block when unpinned", () => {
        expect(ungrouped([item("a", { pinned: true })], {})).toEqual(["s-a"]);
    });
});

describe("knownLabels", () => {
    it("holds the labels of the label blocks drawn, in drawn order", () => {
        const blocks = [
            { key: "label:Luận văn", label: "Luận văn", source: "model" as const },
            { key: "effort:e1", label: "Release", source: "effort" as const },
            { key: "label:Docs", label: "Docs", source: "hand" as const },
            { key: OTHER_BLOCK, label: "Other", source: "other" as const },
        ];
        expect(knownLabels(blocks)).toEqual(["Luận văn", "Docs"]);
    });

    it("takes what cutBlocks gives, unchanged", () => {
        const blocks = cut([item("a1"), item("a2"), item("x")], { "s-a1": model("label:A"), "s-a2": model("label:A") });
        expect(knownLabels(blocks)).toEqual(["A"]);
    });

    it("holds nothing when no block is drawn", () => {
        expect(knownLabels([])).toEqual([]);
    });
});

describe("the Boards block's key", () => {
    it("is one key for By work and No grouping and one per folder for By project, none a work block can take", () => {
        expect(boardsBlockKey()).toBe(BOARDS_BLOCK);
        expect(boardsBlockKey("arcterm")).toBe(`${BOARDS_BLOCK}:arcterm`);
        expect(isBoardsBlock(BOARDS_BLOCK)).toBe(true);
        expect(isBoardsBlock(boardsBlockKey("arcterm"))).toBe(true);
        for (const key of [OTHER_BLOCK, "label:*boards", "effort:x", "label:Boards", null, undefined]) {
            expect(isBoardsBlock(key)).toBe(false);
        }
    });
});

// ---- sub-blocks: a block inside a block (session:blockparents) ----

const THESIS = "label:thesis";
const EVO_POV = "label:evo-pov";
const EVO_READ = "label:evo-read";
const SIEM = "label:SIEM";

/** The board's tree: thesis (one own item, made) › evo-pov (two) › evo-read (one, made). */
function boardCase() {
    const items = [item("t1"), item("p1"), item("p2"), item("r1")];
    const places: BlockPlaces = {
        "s-t1": hand(THESIS),
        "s-p1": model(EVO_POV),
        "s-p2": model(EVO_POV),
        "s-r1": hand(EVO_READ),
    };
    const parents: BlockParents = { [EVO_POV]: THESIS, [EVO_READ]: EVO_POV };
    const made = new Set([THESIS, EVO_READ]);
    return { items, places, parents, made };
}

function cutTree(
    items: BlockItem[],
    places: BlockPlaces,
    parents: BlockParents,
    over: Partial<Parameters<typeof cutBlocks>[1]> = {}
): AgentBlock[] {
    return cutBlocks(items, { places, effortTitles: NO_TITLES, order: [], now: 0, parents, ...over });
}

const itemKeys = (b: AgentBlock) => b.items.map((i) => i.key);

describe("cutBlocks: a block inside a block", () => {
    it("cuts the board's tree: thesis > evo-pov > evo-read at depths 0, 1, 2, counting 4, 3, 1", () => {
        const { items, places, parents, made } = boardCase();
        const top = cutTree(items, places, parents, { made });
        expect(keysOf(top)).toEqual([THESIS]);
        const thesis = top[0];
        expect(thesis).toMatchObject({ depth: 0, count: 4, source: "hand" });
        expect(itemKeys(thesis)).toEqual(["t1"]);
        expect(keysOf(thesis.children)).toEqual([EVO_POV]);
        const pov = thesis.children[0];
        expect(pov).toMatchObject({ depth: 1, count: 3, source: "model" });
        expect(itemKeys(pov)).toEqual(["p1", "p2"]);
        expect(keysOf(pov.children)).toEqual([EVO_READ]);
        expect(pov.children[0]).toMatchObject({ depth: 2, count: 1, source: "hand", children: [] });
        expect(itemKeys(pov.children[0])).toEqual(["r1"]);
    });

    it("lists a parent before its children in walkBlocks, each subtree whole before the next sibling", () => {
        const { items, places, parents, made } = boardCase();
        const withSiem = cutTree([...items, item("s1")], { ...places, "s-s1": hand(SIEM) }, parents, {
            made: new Set([...made, SIEM]),
        });
        expect(keysOf(withSiem)).toEqual([THESIS, SIEM]);
        expect(keysOf(walkBlocks(withSiem))).toEqual([THESIS, EVO_POV, EVO_READ, SIEM]);
        expect(walkBlocks([])).toEqual([]);
    });

    it("stands a block of one item that has an entry: at depth 1 under its parent, at the top with an empty one", () => {
        const items = [item("a1"), item("a2"), item("x")];
        const places = { "s-a1": model("label:A"), "s-a2": model("label:A"), "s-x": hand("label:X") };
        const under = cutTree(items, places, { "label:X": "label:A" });
        expect(keysOf(under)).toEqual(["label:A"]);
        expect(under[0].children[0]).toMatchObject({ key: "label:X", depth: 1, count: 1 });
        expect(under[0].count).toBe(3);
        const top = cutTree(items, places, { "label:X": "" });
        expect(keysOf(top)).toEqual(["label:A", "label:X"]);
        expect(top[1]).toMatchObject({ depth: 0, count: 1, children: [] });
    });

    it("sends a block of one item with no entry to Other, while its neighbour with an entry stands inside a parent", () => {
        const items = [item("a1"), item("a2"), item("x"), item("y")];
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-x": hand("label:X"),
            "s-y": hand("label:Y"),
        };
        const top = cutTree(items, places, { "label:X": "label:A" });
        expect(keysOf(top)).toEqual(["label:A", OTHER_BLOCK]);
        expect(keysOf(top[0].children)).toEqual(["label:X"]);
        expect(itemKeys(top[1])).toEqual(["y"]);
    });

    it("keeps the one item of a parent with no mark while a standing child hangs under it", () => {
        const items = [item("p"), item("k1"), item("k2")];
        const places = { "s-p": model("label:P"), "s-k1": model("label:K"), "s-k2": model("label:K") };
        const top = cutTree(items, places, { "label:K": "label:P" });
        expect(keysOf(top)).toEqual(["label:P"]);
        expect(itemKeys(top[0])).toEqual(["p"]);
        expect(top[0]).toMatchObject({ count: 3, children: [expect.objectContaining({ key: "label:K" })] });
    });

    it("stands a block with no items of its own through a standing child: the hand mark for a label, the diamond for an initiative", () => {
        const items = [item("k1"), item("k2")];
        const places = { "s-k1": model("label:Kid"), "s-k2": model("label:Kid") };
        const label = cutTree(items, places, { "label:Kid": "label:Parent" });
        expect(keysOf(label)).toEqual(["label:Parent"]);
        expect(label[0]).toMatchObject({ label: "Parent", depth: 0, count: 2, source: "hand", items: [] });
        expect(keysOf(label[0].children)).toEqual(["label:Kid"]);
        const effort = cutTree(
            items,
            places,
            { "label:Kid": "effort:e1" },
            { effortTitles: new Map([["e1", "Release"]]) }
        );
        expect(effort[0]).toMatchObject({ key: "effort:e1", label: "Release", count: 2, source: "effort", items: [] });
    });

    it("does not stand a made block that has no items and no standing child", () => {
        expect(keysOf(cutTree([], {}, {}, { made: new Set([THESIS]) }))).toEqual([]);
        // a parent no child stands under is no block either
        expect(keysOf(cutTree([item("a1")], { "s-a1": model("label:A") }, { "label:Ghost": "label:Parent" }))).toEqual([
            OTHER_BLOCK,
        ]);
    });

    it("puts both blocks of a cycle at the top, and a block hanging off the cycle under the one it names", () => {
        const items = [item("a1"), item("a2"), item("b1"), item("b2"), item("c1"), item("c2")];
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
            "s-c1": model("label:C"),
            "s-c2": model("label:C"),
        };
        const top = cutTree(items, places, { "label:A": "label:B", "label:B": "label:A", "label:C": "label:A" });
        expect(keysOf(top)).toEqual(["label:A", "label:B"]);
        expect(top.map((b) => b.depth)).toEqual([0, 0]);
        expect(keysOf(top[0].children)).toEqual(["label:C"]);
        expect(top[1].children).toEqual([]);
    });

    it("puts a block whose entry names itself, Other, Boards or no block at the top", () => {
        const items = [item("a1"), item("a2"), item("b1"), item("b2")];
        const places = {
            "s-a1": model("label:A"),
            "s-a2": model("label:A"),
            "s-b1": model("label:B"),
            "s-b2": model("label:B"),
        };
        for (const link of ["label:A", OTHER_BLOCK, BOARDS_BLOCK, "junk", ""]) {
            const top = cutTree(items, places, { "label:A": link });
            expect(keysOf(top)).toEqual(["label:A", "label:B"]);
            expect(top.map((b) => b.depth)).toEqual([0, 0]);
            expect(top[0].children).toEqual([]);
        }
    });

    it("lifts, inside one parent, the child that holds the asking agent above its siblings", () => {
        const quiet = [item("k1a"), item("k1b"), item("k2a"), item("k2b")];
        const places = {
            "s-k1a": model("label:K1"),
            "s-k1b": model("label:K1"),
            "s-k2a": model("label:K2"),
            "s-k2b": model("label:K2"),
        };
        const parents = { "label:K1": "label:P", "label:K2": "label:P" };
        const order = ["label:P", "label:K1", "label:K2"];
        expect(keysOf(cutTree(quiet, places, parents, { order })[0].children)).toEqual(["label:K1", "label:K2"]);
        const asking = quiet.map((it) => (it.key === "k2b" ? { ...it, askingMs: 4000 } : it));
        expect(keysOf(cutTree(asking, places, parents, { order })[0].children)).toEqual(["label:K2", "label:K1"]);
    });

    it("lifts a top-level block by the longest wait anywhere in its subtree, longest first", () => {
        const items = [
            item("t1a"),
            item("t1b"),
            item("g1"),
            item("g2", { askingMs: 3000 }),
            item("t3a", { askingMs: 9000 }),
            item("t3b"),
        ];
        const places = {
            "s-t1a": model("label:T1"),
            "s-t1b": model("label:T1"),
            "s-g1": model("label:G"),
            "s-g2": model("label:G"),
            "s-t3a": model("label:T3"),
            "s-t3b": model("label:T3"),
        };
        // T2 holds no item: its grandchild G has the 3 s wait
        const parents = { "label:G": "label:C", "label:C": "label:T2" };
        const order = ["label:T1", "label:T2", "label:T3"];
        expect(keysOf(cutTree(items, places, parents, { order }))).toEqual(["label:T3", "label:T2", "label:T1"]);
        const quiet = items.map((it) => ({ ...it, askingMs: undefined }));
        expect(keysOf(cutTree(quiet, places, parents, { order }))).toEqual(["label:T1", "label:T2", "label:T3"]);
    });

    it("orders the children of a parent by the stored block order, a child it does not hold in front", () => {
        const items = [item("k1a"), item("k1b"), item("k2a"), item("k2b"), item("k3a"), item("k3b")];
        const places = Object.fromEntries(
            items.map((it) => [`s-${it.key}`, model(`label:K${it.key.charAt(1)}`)])
        ) as BlockPlaces;
        const parents = { "label:K1": "label:P", "label:K2": "label:P", "label:K3": "label:P" };
        expect(keysOf(cutTree(items, places, parents, { order: ["label:K3", "label:K1"] })[0].children)).toEqual([
            "label:K2",
            "label:K3",
            "label:K1",
        ]);
    });

    it("leaves the cut as it was with no links, and with links that name blocks nobody holds", () => {
        const items = [item("a1"), item("a2"), item("x")];
        const places = { "s-a1": model("label:A"), "s-a2": model("label:A") };
        expect(cutTree(items, places, {})).toEqual(cut(items, places));
        expect(cutTree(items, places, { "label:Z": "label:A", "label:Y": "" })).toEqual(cut(items, places));
    });

    it("carries an initiative's block into a parent, as one with no own title", () => {
        const items = [item("e1", { effortId: "f" }), item("e2", { effortId: "f" }), item("l1"), item("l2")];
        const places = { "s-l1": model("label:L"), "s-l2": model("label:L") };
        const top = cutTree(items, places, { "effort:f": "label:L" }, { effortTitles: new Map([["f", "Release"]]) });
        expect(keysOf(top)).toEqual(["label:L"]);
        expect(top[0].children[0]).toMatchObject({ key: "effort:f", label: "Release", source: "effort", depth: 1 });
        expect(top[0].count).toBe(4);
    });
});

describe("moveChoices over nested blocks", () => {
    it("lists every block of the tree, a parent before its children, marking the block that holds the item", () => {
        const { items, places, parents, made } = boardCase();
        const opts = { places, effortTitles: NO_TITLES, order: [], now: 0, made, parents };
        expect(moveChoices(items, opts, "r1")).toEqual([
            { key: THESIS, label: "thesis", current: false },
            { key: EVO_POV, label: "evo-pov", current: false },
            { key: EVO_READ, label: "evo-read", current: true },
        ]);
        expect(moveChoices(items, opts, "t1").map((c) => c.current)).toEqual([true, false, false]);
    });
});

describe("keepMade with links", () => {
    it("keeps a made key that some entry names as its parent, though no place points at it", () => {
        const parents = { "label:Kid": "label:Top" };
        expect(keepMade(["label:Top", "label:Gone"], { s1: hand("label:Kid") }, parents)).toEqual(["label:Top"]);
    });

    it("does not read an empty entry as a parent, and is as before with no links", () => {
        expect(keepMade(["label:Top"], {}, { "label:Kid": "" })).toEqual([]);
        expect(keepMade(["label:A", "label:B"], { s1: hand("label:A") })).toEqual(["label:A"]);
    });
});

describe("liveBlockKeys", () => {
    it("is the block of each agent on the roster: its place, or its initiative where a hand place does not win", () => {
        const places = {
            s1: hand("label:A"),
            s2: model("label:B"),
            s3: model("label:C"),
            s4: hand("label:D"),
        };
        const live = liveBlockKeys(
            [
                { sessionId: "s1" },
                { sessionId: "s2" },
                { sessionId: "s3", effortId: "e1" }, // the initiative beats a model place
                { sessionId: "s4", effortId: "e2" }, // a hand place beats the initiative
                { effortId: "e3" }, // no transcript yet
                { sessionId: "nobody" }, // no place, no initiative
                {},
            ],
            places
        );
        expect([...live].sort()).toEqual(["effort:e1", "effort:e3", "label:A", "label:B", "label:D"]);
    });

    it("is empty for an empty roster", () => {
        expect(liveBlockKeys([], { s1: hand("label:A") }).size).toBe(0);
    });
});

describe("isInsideBlock", () => {
    const parents = { b: "a", c: "b", top: "", loopA: "loopB", loopB: "loopA" };

    it("is true for the block itself and for a block anywhere below it", () => {
        expect(isInsideBlock(parents, "c", "c")).toBe(true);
        expect(isInsideBlock(parents, "c", "b")).toBe(true);
        expect(isInsideBlock(parents, "c", "a")).toBe(true);
    });

    it("is false for a block above it, a block beside it and a block put at the top", () => {
        expect(isInsideBlock(parents, "a", "c")).toBe(false);
        expect(isInsideBlock(parents, "b", "top")).toBe(false);
        expect(isInsideBlock(parents, "top", "a")).toBe(false);
        expect(isInsideBlock(parents, "unknown", "a")).toBe(false);
    });

    it("ends on a cycle in the links instead of looping", () => {
        expect(isInsideBlock(parents, "loopA", "loopB")).toBe(true);
        expect(isInsideBlock(parents, "loopA", "elsewhere")).toBe(false);
    });
});

describe("pruneParents", () => {
    const live = (...keys: string[]) => new Set(keys);

    it("drops a label child's entry when no live agent is in it or in a block below it", () => {
        const parents = { "label:Dead": "label:Top", "label:Alive": "label:Top" };
        expect(pruneParents(parents, live("label:Alive"))).toEqual({ "label:Alive": "label:Top" });
    });

    it("keeps an entry while a block below it is live, and the entries of the blocks between", () => {
        const parents = { "label:Mid": "label:Top", "label:Leaf": "label:Mid" };
        expect(pruneParents(parents, live("label:Leaf"))).toBe(parents);
    });

    it("drops the empty entry of a dead label too: a block put at the top by hand dies with its agents", () => {
        expect(pruneParents({ "label:Gone": "" }, live())).toEqual({});
        const parents = { "label:Here": "" };
        expect(pruneParents(parents, live("label:Here"))).toBe(parents);
    });

    it("keeps an initiative's entry with no live agent: a link outlives its initiative's block", () => {
        const parents = { "effort:e1": "label:Top" };
        expect(pruneParents(parents, live())).toBe(parents);
        expect(pruneParents(parents, live(), new Set(["e1"]))).toBe(parents);
    });

    it("drops an entry of an initiative the Brief does not hold, as child and as parent", () => {
        const parents = { "effort:gone": "label:Top", "label:Kid": "effort:gone", "effort:here": "label:Top" };
        expect(pruneParents(parents, live("label:Kid"), new Set(["here"]))).toEqual({ "effort:here": "label:Top" });
    });

    it("prunes no initiative's entry when it is given no set of initiatives", () => {
        const parents = { "effort:gone": "label:Top", "label:Kid": "effort:gone" };
        expect(pruneParents(parents, live("label:Kid"))).toBe(parents);
    });

    it("drops an entry that names itself, Other, Boards or a key that is no work block, and one whose child is none", () => {
        const parents = {
            "label:A": "label:A",
            "label:B": OTHER_BLOCK,
            "label:C": BOARDS_BLOCK,
            "label:D": "junk",
            junk: "label:Top",
            [OTHER_BLOCK]: "label:Top",
            "label:Ok": "label:Top",
        };
        const everyone = live("label:A", "label:B", "label:C", "label:D", "label:Ok");
        expect(pruneParents(parents, everyone)).toEqual({ "label:Ok": "label:Top" });
    });

    it("goes on until no entry hangs on one it dropped", () => {
        const parents = {
            "label:Leaf": "effort:gone",
            "effort:gone": "label:Mid",
            "label:Mid": "label:Root",
        };
        expect(pruneParents(parents, live("label:Leaf"), new Set())).toEqual({});
    });

    it("hands back the same object when nothing changes, and for no entries", () => {
        const parents = { "label:Kid": "label:Top" };
        expect(pruneParents(parents, live("label:Kid"))).toBe(parents);
        const none = {};
        expect(pruneParents(none, live())).toBe(none);
    });
});

describe("refileParents", () => {
    it("renames: the entry of the block moves to the new key and every child of it points at the new key", () => {
        const parents = { "label:Old": "label:P", "label:Kid": "label:Old", "label:Other": "label:P" };
        expect(refileParents(parents, "label:Old", "label:New", true)).toEqual({
            "label:New": "label:P",
            "label:Kid": "label:New",
            "label:Other": "label:P",
        });
    });

    it("renames a block put at the top by hand: the empty entry moves with it", () => {
        expect(refileParents({ "label:Old": "" }, "label:Old", "label:New", true)).toEqual({ "label:New": "" });
    });

    it("renames a parent with no entry of its own: only its children are repointed", () => {
        expect(refileParents({ "label:Kid": "label:Old" }, "label:Old", "label:New", true)).toEqual({
            "label:Kid": "label:New",
        });
    });

    it("renames into a key that has an entry already: that entry stays, the old one goes", () => {
        const parents = { "label:Old": "label:P", "label:New": "label:Q" };
        expect(refileParents(parents, "label:Old", "label:New", true)).toEqual({ "label:New": "label:Q" });
    });

    it("merges: the children of the block point at the target, its own entry goes, the target keeps its own", () => {
        const parents = {
            "label:From": "label:P",
            "label:Kid1": "label:From",
            "label:Kid2": "label:From",
            "label:Into": "label:Q",
        };
        expect(refileParents(parents, "label:From", "label:Into", false)).toEqual({
            "label:Kid1": "label:Into",
            "label:Kid2": "label:Into",
            "label:Into": "label:Q",
        });
    });

    it("merges into a block inside the merged one with no cycle: the target takes the entry of the merged block", () => {
        const parents = {
            "label:From": "label:Top",
            "label:Into": "label:From",
            "label:Kid": "label:From",
        };
        const next = refileParents(parents, "label:From", "label:Into", false);
        expect(next).toEqual({ "label:Into": "label:Top", "label:Kid": "label:Into" });
        expect(isInsideBlock(next, "label:Kid", "label:Top")).toBe(true);
        expect(isInsideBlock(next, "label:Top", "label:Kid")).toBe(false);
    });

    it("merges into a block deeper inside the merged one, and the merged block at the top leaves the target at the top", () => {
        const deep = refileParents(
            { "label:From": "label:Top", "label:Mid": "label:From", "label:Into": "label:Mid" },
            "label:From",
            "label:Into",
            false
        );
        expect(deep).toEqual({ "label:Into": "label:Top", "label:Mid": "label:Into" });
        const top = refileParents(
            { "label:Mid": "label:From", "label:Into": "label:Mid" },
            "label:From",
            "label:Into",
            false
        );
        expect(top).toEqual({ "label:Mid": "label:Into" });
    });

    it("hands back the same object when the block is in no entry, or the key does not change", () => {
        const parents = { "label:A": "label:B" };
        expect(refileParents(parents, "label:Nobody", "label:New", true)).toBe(parents);
        expect(refileParents(parents, "label:Nobody", "label:Into", false)).toBe(parents);
        expect(refileParents(parents, "label:A", "label:A", true)).toBe(parents);
    });

    it("never changes the map it was given", () => {
        const parents = { "label:Old": "label:P", "label:Kid": "label:Old" };
        refileParents(parents, "label:Old", "label:New", true);
        expect(parents).toEqual({ "label:Old": "label:P", "label:Kid": "label:Old" });
    });
});

describe("nested rows: rowBlock, blockDropTarget and canPlaceBlock", () => {
    const row = (kind: string, block?: string, depth = 0): BlockRow => ({
        kind,
        ...(block != null ? { block: { key: block } } : {}),
        ...(depth > 0 ? { blockDepth: depth } : {}),
    });
    // 0 council, 1 [thesis], 2 [evo-pov], 3 [evo-read], 4 its item, 5-6 evo-pov's own, 7 thesis's own, 8 [SIEM], 9 item,
    // 10 [Other], 11 item, 12 terminal
    const rows: BlockRow[] = [
        row("council"),
        row("divider", THESIS),
        row("divider", EVO_POV, 1),
        row("divider", EVO_READ, 2),
        row("parent", undefined, 2),
        row("parent", undefined, 1),
        row("parent", undefined, 1),
        row("parent"),
        row("divider", SIEM),
        row("parent"),
        row("divider", OTHER_BLOCK),
        row("parent"),
        row("terminal"),
    ];

    describe("rowBlock", () => {
        it("is a divider's own key", () => {
            expect(rowBlock(rows, 1)).toBe(THESIS);
            expect(rowBlock(rows, 3)).toBe(EVO_READ);
            expect(rowBlock(rows, 10)).toBe(OTHER_BLOCK);
        });

        it("reads a nested block's item from the divider at its own depth", () => {
            expect(rowBlock(rows, 4)).toBe(EVO_READ);
            expect(rowBlock(rows, 5)).toBe(EVO_POV);
            expect(rowBlock(rows, 6)).toBe(EVO_POV);
        });

        it("reads a parent's own item after its children as the parent's, not the last child's", () => {
            expect(rowBlock(rows, 7)).toBe(THESIS);
            expect(rowBlock(rows, 9)).toBe(SIEM);
            expect(rowBlock(rows, 11)).toBe(OTHER_BLOCK);
        });

        it("is null for a loose row above the blocks, a terminal, a plain divider, and a row out of range", () => {
            expect(rowBlock(rows, 0)).toBeNull();
            expect(rowBlock(rows, 12)).toBeNull();
            expect(rowBlock([row("divider", THESIS), row("divider"), row("parent")], 2)).toBeNull();
            expect(rowBlock(rows, 99)).toBeNull();
            expect(rowBlock(rows, -1)).toBeNull();
        });

        it("reads a flat list as before: the nearest divider above, up to a row that ends the blocks", () => {
            const flat = [row("divider", "label:A"), row("parent"), row("service"), row("parent")];
            expect(rowBlock(flat, 1)).toBe("label:A");
            expect(rowBlock(flat, 3)).toBeNull();
        });
    });

    describe("blockDropTarget", () => {
        it("gives the gap above a top divider the top level, and one above a child divider that divider's level", () => {
            expect(blockDropTarget(rows, 1)).toEqual({ inside: null, before: THESIS, parent: null });
            expect(blockDropTarget(rows, 2)).toEqual({ inside: THESIS, before: EVO_POV, parent: THESIS });
            expect(blockDropTarget(rows, 3)).toEqual({ inside: EVO_POV, before: EVO_READ, parent: EVO_POV });
        });

        it("gives the gap above a sibling child divider the level of the children", () => {
            const siblings = [
                row("divider", THESIS),
                row("divider", "label:a", 1),
                row("parent", undefined, 1),
                row("divider", "label:b", 1),
                row("parent", undefined, 1),
                row("parent"),
            ];
            expect(blockDropTarget(siblings, 3)).toEqual({ inside: "label:a", before: "label:b", parent: THESIS });
            expect(blockDropTarget(siblings, 5)).toEqual({ inside: "label:b", before: null, parent: THESIS });
        });

        it("gives the gap above a block's first own item after its child blocks the end of its children", () => {
            // evo-pov's own item follows evo-read's rows
            expect(blockDropTarget(rows, 5)).toEqual({ inside: EVO_READ, before: null, parent: EVO_POV });
            // thesis's own item follows evo-pov's
            expect(blockDropTarget(rows, 7)).toEqual({ inside: EVO_POV, before: null, parent: THESIS });
        });

        it("gives the outermost level where several end at one gap", () => {
            // evo-read's item, then thesis's own item: evo-read's and evo-pov's levels end here, thesis's children too
            const ends = [
                row("divider", THESIS),
                row("divider", EVO_POV, 1),
                row("divider", EVO_READ, 2),
                row("parent", undefined, 2),
                row("parent"),
                row("divider", SIEM),
                row("parent"),
            ];
            expect(blockDropTarget(ends, 4)).toEqual({ inside: EVO_READ, before: null, parent: THESIS });
            // and the next top divider: the top level takes the gap
            const topNext = [
                row("divider", THESIS),
                row("divider", EVO_POV, 1),
                row("parent", undefined, 1),
                row("divider", SIEM),
            ];
            expect(blockDropTarget(topNext, 3)).toEqual({ inside: EVO_POV, before: SIEM, parent: null });
            expect(blockDropTarget(rows, 8)).toEqual({ inside: THESIS, before: SIEM, parent: null });
        });

        it("gives no divider place among a block's own items, or right under its divider", () => {
            expect(blockDropTarget(rows, 4)).toEqual({ inside: EVO_READ, before: undefined });
            expect(blockDropTarget(rows, 6)).toEqual({ inside: EVO_POV, before: undefined });
            expect(blockDropTarget(rows, 9)).toEqual({ inside: SIEM, before: undefined });
        });

        it("gives the end of the top level at the end of the list, and before a services or terminals tail", () => {
            expect(blockDropTarget(rows, 12)).toEqual({ inside: OTHER_BLOCK, before: null, parent: null });
            const nestedEnd = [row("divider", THESIS), row("divider", EVO_POV, 1), row("parent", undefined, 1)];
            expect(blockDropTarget(nestedEnd, 3)).toEqual({ inside: EVO_POV, before: null, parent: null });
            expect(blockDropTarget(rows, rows.length)).toEqual({ inside: null, before: undefined });
        });

        it("names the child's block as `inside` for the gap after a child's rows", () => {
            expect(blockDropTarget(rows, 5).inside).toBe(EVO_READ);
            expect(blockDropTarget(rows, 7).inside).toBe(EVO_POV);
            expect(blockDropTarget(rows, 8).inside).toBe(THESIS);
        });
    });

    describe("canPlaceBlock", () => {
        const gap = (index: number) => blockDropTarget(rows, index);

        it("allows the dragged block's own level", () => {
            // evo-pov sits under thesis: above its own divider, and at the end of thesis's children
            expect(canPlaceBlock(rows, EVO_POV, gap(2))).toBe(true);
            expect(canPlaceBlock(rows, EVO_POV, gap(7))).toBe(true);
            // evo-read sits under evo-pov: above its divider, and at the end of evo-pov's children
            expect(canPlaceBlock(rows, EVO_READ, gap(3))).toBe(true);
            expect(canPlaceBlock(rows, EVO_READ, gap(5))).toBe(true);
        });

        it("allows an ancestor's level, and the top", () => {
            expect(canPlaceBlock(rows, EVO_READ, gap(7))).toBe(true); // thesis's children
            expect(canPlaceBlock(rows, EVO_READ, gap(2))).toBe(true); // thesis's children, above evo-pov
            expect(canPlaceBlock(rows, EVO_READ, gap(1))).toBe(true); // the top level, above thesis
            expect(canPlaceBlock(rows, EVO_POV, gap(8))).toBe(true); // the top level, above SIEM
            expect(canPlaceBlock(rows, THESIS, gap(8))).toBe(true);
        });

        it("refuses a gap inside the dragged block", () => {
            expect(canPlaceBlock(rows, THESIS, gap(2))).toBe(false); // above evo-pov, inside thesis
            expect(canPlaceBlock(rows, THESIS, gap(7))).toBe(false); // the end of thesis's children
            expect(canPlaceBlock(rows, EVO_POV, gap(3))).toBe(false); // above evo-read, inside evo-pov
            expect(canPlaceBlock(rows, EVO_POV, gap(5))).toBe(false);
        });

        it("refuses a gap among another block's children", () => {
            expect(canPlaceBlock(rows, SIEM, gap(2))).toBe(false);
            expect(canPlaceBlock(rows, SIEM, gap(3))).toBe(false);
            expect(canPlaceBlock(rows, SIEM, gap(7))).toBe(false);
        });

        it("refuses a gap that is no place for a divider", () => {
            expect(canPlaceBlock(rows, SIEM, gap(4))).toBe(false);
            expect(canPlaceBlock(rows, SIEM, gap(9))).toBe(false);
        });

        it("allows only the top level for a block the rows do not hold", () => {
            expect(canPlaceBlock(rows, "label:unseen", gap(8))).toBe(true);
            expect(canPlaceBlock(rows, "label:unseen", gap(2))).toBe(false);
        });
    });
});
