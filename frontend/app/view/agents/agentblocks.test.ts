import { describe, expect, it } from "vitest";
import {
    applyBlockOrder,
    blockDropTarget,
    blockKeyOf,
    blockLabel,
    BOARDS_BLOCK,
    boardsBlockKey,
    cutBlocks,
    dropEmptyBlocks,
    isBoardsBlock,
    keepMade,
    knownLabels,
    mergeBlocks,
    moveBlock,
    moveChoices,
    OTHER_BLOCK,
    placeInBlock,
    prunePlaces,
    renameBlock,
    renameInMade,
    renameInOrder,
    ungrouped,
    type AgentBlock,
    type BlockItem,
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
        expect(dropEmptyBlocks(places, new Set(["open"]))).toBe(places);
    });

    it("drops every place of a block no live session is in", () => {
        const places = { open: hand("label:A"), gone1: model("label:B"), gone2: hand("label:B") };
        expect(dropEmptyBlocks(places, new Set(["open"]))).toEqual({ open: hand("label:A") });
    });

    it("drops them all when nothing is live, and the made list follows", () => {
        const places = { gone: hand("label:Mine") };
        const next = dropEmptyBlocks(places, new Set());
        expect(next).toEqual({});
        expect(keepMade(["label:Mine"], next)).toEqual([]);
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
        expect(blockDropTarget(loose, 2)).toEqual({ inside: null, before: "label:A" });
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
        expect(blockDropTarget(withBoards, 2)).toEqual({ inside: "label:A", before: BOARDS_BLOCK });
        for (const index of [3, 4]) {
            expect(blockDropTarget(withBoards, index)).toEqual({ inside: BOARDS_BLOCK, before: undefined });
        }
        expect(blockDropTarget(withBoards, 5)).toEqual({ inside: BOARDS_BLOCK, before: OTHER_BLOCK });
        expect(blockDropTarget(withBoards, withBoards.length)).toEqual({ inside: OTHER_BLOCK, before: null });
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
        expect(blockDropTarget(blocksOnly, blocksOnly.length)).toEqual({ inside: "label:B", before: null });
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
    it("is one key for By work and Flat and one per folder for By project, none a work block can take", () => {
        expect(boardsBlockKey()).toBe(BOARDS_BLOCK);
        expect(boardsBlockKey("arcterm")).toBe(`${BOARDS_BLOCK}:arcterm`);
        expect(isBoardsBlock(BOARDS_BLOCK)).toBe(true);
        expect(isBoardsBlock(boardsBlockKey("arcterm"))).toBe(true);
        for (const key of [OTHER_BLOCK, "label:*boards", "effort:x", "label:Boards", null, undefined]) {
            expect(isBoardsBlock(key)).toBe(false);
        }
    });
});
