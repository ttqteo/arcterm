// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import {
    $createLineBreakNode,
    $createNodeSelection,
    $createParagraphNode,
    $createRangeSelection,
    $createTextNode,
    $getRoot,
    $getSelection,
    $isLineBreakNode,
    $isNodeSelection,
    $isRangeSelection,
    $isTextNode,
    $setSelection,
    createEditor,
    TextNode,
    type ElementNode,
    type LexicalNode,
} from "lexical";
import { describe, expect, it } from "vitest";
import { $deletePill, $leaveSelectedPill, $openPill, $settleTypedText } from "./chateditor";
import { CommandNode } from "./chateditorcmdpill";
import { segmentsOf, type Segment } from "./chateditormodel";
import {
    adjacentPill,
    breaksAfterQuote,
    buildLine,
    isBreak,
    linesText,
    placeOf,
    placeOffset,
    quoteAboveCaret,
    type EditorLine,
    type EditorPlace,
} from "./chateditornodes";
import { FileMentionNode } from "./chateditorpill";
import { $createQuoteNode, $isQuoteNode, QuoteNode } from "./chateditorquotepill";
import { RefMentionNode } from "./chateditorrefpill";

const text = (t: string): Segment => ({ kind: "text", text: t });
const pill = (path: string): Segment => ({ kind: "pill", path });
const ref = (raw: string): Segment => {
    const m = /(agent|tab|run|council):([0-9a-f-]+)/i.exec(raw)!;
    const k = m[1].toLowerCase();
    return {
        kind: "ref",
        ref: k === "tab" ? "agent" : (k as "agent" | "run" | "council"),
        id: m[2].toLowerCase(),
        raw,
    };
};
const BR = text("\n");

describe("buildLine", () => {
    it("is empty for an empty message", () => {
        expect(buildLine(segmentsOf(""))).toEqual([]);
    });

    it("keeps a line of text and a pill as they are", () => {
        expect(buildLine(segmentsOf("see @src/a.ts now", 0))).toEqual([text("see "), pill("src/a.ts"), text(" now")]);
    });

    it("splits a newline out of a text run into a break of its own", () => {
        expect(buildLine([text("ab\ncd")])).toEqual([text("ab"), BR, text("cd")]);
        expect(buildLine([text("\n")])).toEqual([BR]);
        expect(buildLine([text("a\n\nb\n")])).toEqual([text("a"), BR, BR, text("b"), BR]);
    });

    it("breaks lines around a pill", () => {
        expect(buildLine(segmentsOf("a\n@x/y.ts\nb", 0))).toEqual([text("a"), BR, pill("x/y.ts"), BR, text("b")]);
    });

    it("marks only a lone newline as a break", () => {
        expect(isBreak(BR)).toBe(true);
        expect(isBreak(text("a"))).toBe(false);
        expect(isBreak(pill("a/b.ts"))).toBe(false);
    });
});

describe("linesText", () => {
    it("writes each pill as the mention it came from, quoted when the path holds a space", () => {
        expect(linesText([[text("a "), pill("x/y.ts"), text(" b "), pill("My Files/a.md")]])).toBe(
            'a @x/y.ts b @"My Files/a.md"'
        );
    });

    it("joins separate lines with a newline", () => {
        expect(linesText([[text("a")], [], [pill("b/c.ts")]])).toBe("a\n\n@b/c.ts");
        expect(linesText([])).toBe("");
    });

    it("round-trips the text through the segments and back", () => {
        for (const t of [
            "",
            "plain",
            "see @src/a.ts now",
            "@a/b.ts",
            "@a/b.ts @c/d.ts",
            'quoted @"My Files/a b.md" mention',
            "two\nlines @x/y.ts\n\nand a third\n",
            "\n\n",
            "mail a@b.c and @alice here",
            "hỏi @agent:7cd99627, rồi run:071a8e3b",
            "agent:7cd99627\nrun:071a8e3b @x/y.ts\n(council:0c28ab12)",
        ]) {
            expect(linesText([buildLine(segmentsOf(t))])).toBe(t);
        }
    });

    it("writes a ref segment as it was written, `@` and case kept", () => {
        expect(linesText([[text("hỏi "), ref("@Agent:7CD99627"), text(", rồi "), ref("run:071a8e3b")]])).toBe(
            "hỏi @Agent:7CD99627, rồi run:071a8e3b"
        );
    });
});

describe("buildLine and references", () => {
    it("keeps a ref segment as it is, and breaks lines around it", () => {
        expect(buildLine(segmentsOf("a\nagent:7cd99627\nb"))).toEqual([
            text("a"),
            BR,
            ref("agent:7cd99627"),
            BR,
            text("b"),
        ]);
        expect(buildLine(segmentsOf("hỏi @agent:7cd99627, rồi run:071a8e3b"))).toEqual([
            text("hỏi "),
            ref("@agent:7cd99627"),
            text(", rồi "),
            ref("run:071a8e3b"),
        ]);
    });

    it("is not a line break", () => {
        expect(isBreak(ref("agent:7cd99627"))).toBe(false);
    });

    it("maps places beside a ref as beside a pill", () => {
        // "ab" [ref @run:071a8e3b = 13 chars] "cd"
        const line: EditorLine = [text("ab"), ref("@run:071a8e3b"), text("cd")];
        expect(linesText([line])).toBe("ab@run:071a8e3bcd");
        expect(placeOffset([line], { line: 0, index: 1, offset: 0 })).toBe(2);
        expect(placeOffset([line], { line: 0, index: 1, offset: 1 })).toBe(15);
        expect(placeOf([line], 2)).toEqual({ line: 0, index: 0, offset: 2 });
        expect(placeOf([line], 15)).toEqual({ line: 0, index: 1, offset: 1 });
        expect(placeOf([line], 7)).toEqual({ line: 0, index: 1, offset: 1 });
    });
});

describe("placeOffset and placeOf", () => {
    // "ab" [pill x/y.ts = 7 chars] "cd" ⏎ "ef"   →   "ab@x/y.tscd\nef"
    const line: EditorLine = [text("ab"), pill("x/y.ts"), text("cd"), BR, text("ef")];
    const textOf = linesText([line]);

    it("agrees with the text it was built from", () => {
        expect(textOf).toBe("ab@x/y.tscd\nef");
        expect(placeOffset([line], { line: 0, index: 0, offset: 0 })).toBe(0);
        expect(placeOffset([line], { line: 0, index: 0, offset: 2 })).toBe(2);
        expect(placeOffset([line], { line: 0, index: 1, offset: 0 })).toBe(2);
        expect(placeOffset([line], { line: 0, index: 1, offset: 1 })).toBe(9);
        expect(placeOffset([line], { line: 0, index: 2, offset: 1 })).toBe(10);
        expect(placeOffset([line], { line: 0, index: 3, offset: 1 })).toBe(12);
        expect(placeOffset([line], { line: 0, index: 4, offset: 2 })).toBe(14);
    });

    it("puts a boundary at the earlier segment", () => {
        expect(placeOf([line], 2)).toEqual({ line: 0, index: 0, offset: 2 }); // just before the pill
        expect(placeOf([line], 9)).toEqual({ line: 0, index: 1, offset: 1 }); // just after it
        expect(placeOf([line], 11)).toEqual({ line: 0, index: 2, offset: 2 }); // end of "cd", before the break
        expect(placeOf([line], 12)).toEqual({ line: 0, index: 3, offset: 1 }); // after the break
    });

    it("snaps a place inside a pill's text to its far side", () => {
        expect(placeOf([line], 5)).toEqual({ line: 0, index: 1, offset: 1 });
    });

    it("round-trips every offset of the text", () => {
        for (let plain = 0; plain <= textOf.length; plain++) {
            const place = placeOf([line], plain);
            const back = placeOffset([line], place);
            // an offset inside the pill's text snaps to the pill's far side; every other offset comes back as it was
            if (plain > 2 && plain < 9) {
                expect(back).toBe(9);
            } else {
                expect(back).toBe(plain);
            }
        }
    });

    it("clamps what is out of range", () => {
        expect(placeOf([line], -3)).toEqual({ line: 0, index: 0, offset: 0 });
        expect(placeOf([line], 99)).toEqual({ line: 0, index: 4, offset: 2 });
        expect(placeOffset([line], { line: 0, index: 9, offset: 0 })).toBe(14);
        expect(placeOffset([line], { line: 5, index: 0, offset: 0 })).toBe(14);
    });

    it("handles an empty message, a leading pill and a trailing one", () => {
        expect(placeOf([[]], 0)).toEqual({ line: 0, index: 0, offset: 0 });
        expect(placeOf([], 3)).toEqual({ line: 0, index: 0, offset: 0 });
        expect(placeOffset([[]], { line: 0, index: 0, offset: 0 })).toBe(0);
        const lead: EditorLine = [pill("a/b.ts"), text(" x")];
        expect(placeOf([lead], 0)).toEqual({ line: 0, index: 0, offset: 0 });
        expect(placeOf([lead], 7)).toEqual({ line: 0, index: 0, offset: 1 });
        const trail: EditorLine = [text("x "), pill("a/b.ts")];
        expect(placeOf([trail], 9)).toEqual({ line: 0, index: 1, offset: 1 });
    });

    it("counts the join between lines as one character, and finds an empty line", () => {
        const lines: EditorLine[] = [[text("ab")], [], [pill("c/d.ts"), text("e")]];
        expect(linesText(lines)).toBe("ab\n\n@c/d.tse");
        const cases: [number, EditorPlace][] = [
            [0, { line: 0, index: 0, offset: 0 }],
            [2, { line: 0, index: 0, offset: 2 }],
            [3, { line: 1, index: 0, offset: 0 }], // the empty line
            [4, { line: 2, index: 0, offset: 0 }], // before the pill that opens line 3
            [11, { line: 2, index: 0, offset: 1 }], // just after that pill
            [12, { line: 2, index: 1, offset: 1 }],
        ];
        for (const [plain, place] of cases) {
            expect(placeOf(lines, plain)).toEqual(place);
            expect(placeOffset(lines, place)).toBe(plain);
        }
        expect(placeOf(lines, 99)).toEqual({ line: 2, index: 1, offset: 1 });
    });
});

describe("adjacentPill", () => {
    // "ab" [pill] "cd" [pill] [pill] ⏎ [pill]
    const line: EditorLine = [
        text("ab"),
        pill("a/1.ts"),
        text("cd"),
        pill("b/2.ts"),
        pill("c/3.ts"),
        BR,
        pill("d/4.ts"),
    ];

    it("finds the pill a Backspace would take: the one just behind the caret", () => {
        expect(adjacentPill(line, 1, 1, true)).toBe(1); // after a pill
        expect(adjacentPill(line, 2, 0, true)).toBe(1); // at the start of the text that follows it
        expect(adjacentPill(line, 0, 2, true)).toBeNull(); // before a pill: nothing behind but text
        expect(adjacentPill(line, 2, 1, true)).toBeNull(); // inside text
        expect(adjacentPill(line, 4, 0, true)).toBe(3); // between two pills
        expect(adjacentPill(line, 4, 1, true)).toBe(4);
    });

    it("finds the pill a Delete would take: the one just ahead of the caret", () => {
        expect(adjacentPill(line, 0, 2, false)).toBe(1); // end of text, pill next
        expect(adjacentPill(line, 1, 0, false)).toBe(1); // before a pill
        expect(adjacentPill(line, 1, 1, false)).toBeNull(); // after a pill, text next
        expect(adjacentPill(line, 2, 2, false)).toBe(3);
        expect(adjacentPill(line, 3, 1, false)).toBe(4);
        expect(adjacentPill(line, 0, 1, false)).toBeNull(); // inside text
    });

    it("does not reach over a line break", () => {
        expect(adjacentPill(line, 6, 0, true)).toBeNull(); // the pill opening line two: only the break behind
        expect(adjacentPill(line, 4, 1, false)).toBeNull(); // the break ahead of the pill that closes line one
        expect(adjacentPill(line, 5, 1, false)).toBe(6); // after the break, the pill is ahead
    });

    it("is null in an empty line or past the segments", () => {
        expect(adjacentPill([], 0, 0, true)).toBeNull();
        expect(adjacentPill([], 0, 0, false)).toBeNull();
        expect(adjacentPill(line, 99, 0, true)).toBeNull();
    });

    it("finds a ref segment as it finds a pill", () => {
        // "ab" [ref] "cd" [ref] [pill]
        const mixed: EditorLine = [text("ab"), ref("agent:7cd99627"), text("cd"), ref("@run:071a8e3b"), pill("c/3.ts")];
        expect(adjacentPill(mixed, 1, 1, true)).toBe(1); // after a ref
        expect(adjacentPill(mixed, 2, 0, true)).toBe(1); // at the start of the text that follows it
        expect(adjacentPill(mixed, 0, 2, true)).toBeNull(); // before it: only text behind
        expect(adjacentPill(mixed, 4, 0, true)).toBe(3); // a pill right after a ref: the ref is behind it
        expect(adjacentPill(mixed, 0, 2, false)).toBe(1); // end of text, ref next
        expect(adjacentPill(mixed, 1, 0, false)).toBe(1); // before a ref
        expect(adjacentPill(mixed, 1, 1, false)).toBeNull(); // after it, text next
        expect(adjacentPill(mixed, 2, 2, false)).toBe(3);
        expect(adjacentPill(mixed, 3, 1, false)).toBe(4); // after a ref, a pill next
    });
});

describe("buildLine and quotes", () => {
    it("keeps a quote whole, its line breaks inside it, and writes it back", () => {
        const q: Segment = { kind: "quote", text: "> a\n> b" };
        const line = buildLine([q, text("\n\nwhy?")]);
        expect(line).toEqual([q, BR, BR, text("why?")]);
        expect(linesText([line])).toBe("> a\n> b\n\nwhy?");
        expect(placeOf([line], 7)).toEqual({ line: 0, index: 0, offset: 1 });
        expect(adjacentPill(line, 1, 0, true)).toBe(0);
    });
});

// The line breaks under a quote block that the box draws no line for (chateditor.tsx `QUOTE_BREAKS`): a key pressed under
// the block would otherwise take a break nobody sees. `quoteAboveCaret` finds the block such a key is meant for.
describe("quoteAboveCaret", () => {
    const q: Segment = { kind: "quote", text: "> a\n> b" };

    it("finds the block above the question Reply leaves under it: the quote, two breaks, the text", () => {
        const line: EditorLine = [q, BR, BR, text("why?")];
        expect(quoteAboveCaret(line, 3, 0)).toBe(0); // the start of the question, as Lexical reports it in the text
        expect(quoteAboveCaret(line, 2, 1)).toBe(0); // the same place as the far side of the second break
        expect(quoteAboveCaret(line, 1, 1)).toBe(0); // on the blank line between the two breaks, which draws nothing
    });

    it("finds the block above text typed against it, which has the one break", () => {
        const line: EditorLine = [q, BR, text("x")];
        expect(quoteAboveCaret(line, 2, 0)).toBe(0);
        expect(quoteAboveCaret(line, 1, 1)).toBe(0);
    });

    it("finds it with nothing after the breaks: the caret on the line Reply leaves under the block", () => {
        expect(quoteAboveCaret([q, BR, BR], 2, 1)).toBe(0);
        expect(quoteAboveCaret([q, BR], 1, 1)).toBe(0);
    });

    it("leaves a caret right after the block to adjacentPill, and one in the block's own line before a break", () => {
        const line: EditorLine = [q, BR, BR, text("why?")];
        expect(quoteAboveCaret(line, 0, 1)).toBeNull(); // right after it: no break between, nothing to cross
        expect(quoteAboveCaret(line, 1, 0)).toBeNull(); // the same place, before the first break
    });

    it("is null inside text, and past a third break, which draws a blank line a key may take", () => {
        const line: EditorLine = [q, BR, BR, text("why?")];
        expect(quoteAboveCaret(line, 3, 2)).toBeNull(); // inside the question
        expect(quoteAboveCaret([q, BR, BR, BR, text("why?")], 4, 0)).toBeNull();
        expect(quoteAboveCaret([text("a"), BR, BR, text("why?")], 3, 0)).toBeNull(); // no quote behind the breaks
        expect(quoteAboveCaret([BR, BR, text("why?")], 2, 0)).toBeNull(); // the line's start: nothing behind them
    });

    it("reaches the block through text typed before the breaks only when nothing but breaks lies between", () => {
        expect(quoteAboveCaret([q, text("m"), BR, BR, text("why?")], 4, 0)).toBeNull();
        expect(quoteAboveCaret([q, q, BR, text("why?")], 3, 0)).toBe(1); // the nearest block, not the one before it
    });

    it("is null for an empty line or a place past the segments", () => {
        expect(quoteAboveCaret([], 0, 0)).toBeNull();
        expect(quoteAboveCaret([q, BR], 99, 0)).toBeNull();
    });
});

describe("breaksAfterQuote", () => {
    const q: Segment = { kind: "quote", text: "> a" };

    it("counts the breaks that follow a block, two at most", () => {
        expect(breaksAfterQuote([q, BR, BR, text("why?")], 0)).toBe(2);
        expect(breaksAfterQuote([q, BR, text("why?")], 0)).toBe(1);
        expect(breaksAfterQuote([q, text("why?")], 0)).toBe(0);
        expect(breaksAfterQuote([q], 0)).toBe(0);
        expect(breaksAfterQuote([q, BR, BR, BR, text("why?")], 0)).toBe(2); // a third draws a blank line: it stays
    });
});

/** a headless editor that settles each text node as the box does, its one paragraph holding what `fill` makes */
function boxWith(fill: () => LexicalNode[]) {
    const editor = createEditor({
        namespace: "quote-test",
        nodes: [FileMentionNode, RefMentionNode, CommandNode, QuoteNode],
        onError: (error) => {
            throw error;
        },
    });
    editor.registerNodeTransform(TextNode, (node) => $settleTypedText(node, false));
    editor.update(
        () => {
            const paragraph = $createParagraphNode();
            paragraph.append(...fill());
            $getRoot().clear().append(paragraph);
        },
        { discrete: true }
    );
    const children = () => editor.read(() => ($getRoot().getFirstChild() as ElementNode).getChildren());
    return {
        editor,
        /** each child of the paragraph: "quote", "break", or its text */
        kinds: () =>
            editor.read(() =>
                children().map((n) =>
                    $isQuoteNode(n)
                        ? "quote"
                        : $isLineBreakNode(n)
                          ? "break"
                          : $isTextNode(n)
                            ? n.getTextContent()
                            : "?"
                )
            ),
        /** the box's text, which is what the agent receives */
        text: () => editor.read(() => $getRoot().getTextContent()),
    };
}

// The box's rule for text against a quote block (`$settleTypedText`, which the Bridge runs on every text node that changed),
// run on a Lexical editor with no root element: its updates and node transforms run, nothing is drawn.
describe("text typed against a quote block", () => {
    const QUOTE = "> a\n> b";

    it("puts a line break between a quote and the text typed right after it", () => {
        const box = boxWith(() => [$createQuoteNode(QUOTE), $createTextNode("why?")]);
        expect(box.kinds()).toEqual(["quote", "break", "why?"]);
        // the `> ` lines, then the question on its own line under them
        expect(box.text()).toBe("> a\n> b\nwhy?");
    });

    it("puts one between text typed right before a quote and the quote", () => {
        const box = boxWith(() => [$createTextNode("see"), $createQuoteNode(QUOTE)]);
        expect(box.kinds()).toEqual(["see", "break", "quote"]);
        expect(box.text()).toBe("see\n> a\n> b");
    });

    it("breaks around text typed between two quotes, and makes no space against either", () => {
        const box = boxWith(() => [$createQuoteNode("> one"), $createTextNode("q"), $createQuoteNode("> two")]);
        expect(box.kinds()).toEqual(["quote", "break", "q", "break", "quote"]);
        expect(box.text()).toBe("> one\nq\n> two");
    });

    it("leaves what Reply writes as it is: the quote, its blank line, then the question", () => {
        const box = boxWith(() => [
            $createQuoteNode(QUOTE),
            $createLineBreakNode(),
            $createLineBreakNode(),
            $createTextNode("why?"),
        ]);
        expect(box.kinds()).toEqual(["quote", "break", "break", "why?"]);
        expect(box.text()).toBe("> a\n> b\n\nwhy?");
    });

    it("puts no second break in when the text typed after a quote is typed on", () => {
        const box = boxWith(() => [$createQuoteNode(QUOTE), $createTextNode("w")]);
        box.editor.update(
            () => {
                const typed = ($getRoot().getFirstChild() as ElementNode).getLastChild();
                if ($isTextNode(typed)) {
                    typed.setTextContent("why?");
                }
            },
            { discrete: true }
        );
        expect(box.kinds()).toEqual(["quote", "break", "why?"]);
        expect(box.text()).toBe("> a\n> b\nwhy?");
    });
});

// The keys beside a quote block (chateditor.tsx `$deletePill`, `$openPill`, `$leaveSelectedPill`): each press under the block
// does something the person sees, though one or two of the breaks between it and the question are drawn as nothing. A
// window-less Lexical editor drops its selection when an update starts, so each test sets the caret and presses in one update.
describe("keys beside a quote block", () => {
    const QUOTE = "> a\n> b";
    // "> a\n> b" is 7 characters; the question starts after the breaks that follow
    const QUOTE_END = 7;

    const press = (k: string) =>
        ({
            key: k,
            shiftKey: false,
            altKey: false,
            ctrlKey: false,
            metaKey: false,
            preventDefault() {},
        }) as unknown as KeyboardEvent;
    const paragraph = () => $getRoot().getFirstChild() as ElementNode;
    /** the block, `breaks` line breaks, then the question: what Reply leaves for two, what typing under a bare quote leaves for one */
    const asked = (breaks: number) =>
        boxWith(() => [
            $createQuoteNode(QUOTE),
            ...Array.from({ length: breaks }, () => $createLineBreakNode()),
            $createTextNode("why?"),
        ]);

    /** the caret `offset` characters into the paragraph's child number `child` (a text) */
    function $caretInText(child: number, offset: number): void {
        const node = paragraph().getChildAtIndex(child) as TextNode;
        const selection = $createRangeSelection();
        selection.anchor.set(node.getKey(), offset, "text");
        selection.focus.set(node.getKey(), offset, "text");
        $setSelection(selection);
    }
    /** the caret between the paragraph's children, `child` of them before it (a click beside a block leaves it there) */
    function $caretBetween(child: number): void {
        const selection = $createRangeSelection();
        selection.anchor.set(paragraph().getKey(), child, "element");
        selection.focus.set(paragraph().getKey(), child, "element");
        $setSelection(selection);
    }
    /** the quote selected as a click on it, or Backspace beside it, leaves it */
    function $selectQuote(): void {
        const node = $createNodeSelection();
        node.add(paragraph().getFirstChildOrThrow().getKey());
        $setSelection(node);
    }
    /** the caret's offset in the box's text, or null with no caret */
    function $caretOffset(): number | null {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
            return null;
        }
        const { focus } = selection;
        let offset = 0;
        const children = paragraph().getChildren();
        if (focus.type === "element") {
            return children.slice(0, focus.offset).reduce((n, c) => n + c.getTextContentSize(), 0);
        }
        for (const child of children) {
            if (child.getKey() === focus.key) {
                return offset + focus.offset;
            }
            offset += child.getTextContentSize();
        }
        return null;
    }
    const boxText = () => $getRoot().getTextContent();

    it("Backspace at the question's start selects the block, and the next takes it with the breaks under it", () => {
        const box = asked(2);
        const seen: Record<string, unknown> = {};
        box.editor.update(
            () => {
                $caretInText(3, 0);
                seen.first = $deletePill(press("Backspace"), true);
                const selection = $getSelection();
                seen.selected = $isNodeSelection(selection) && selection.getNodes().every($isQuoteNode);
                seen.textAfterFirst = boxText();
                seen.second = $deletePill(press("Backspace"), true);
                seen.caret = $caretOffset();
            },
            { discrete: true }
        );
        expect(seen).toEqual({
            first: true,
            selected: true,
            textAfterFirst: "> a\n> b\n\nwhy?", // the first press changed nothing but the selection
            second: true,
            caret: 0,
        });
        expect(box.kinds()).toEqual(["why?"]);
        expect(box.text()).toBe("why?");
    });

    it("does the same under a block with the one break text typed under it has, and with the caret on the blank line", () => {
        const one = asked(1);
        const seen: Record<string, unknown> = {};
        one.editor.update(
            () => {
                $caretInText(2, 0);
                seen.first = $deletePill(press("Backspace"), true);
                seen.second = $deletePill(press("Backspace"), true);
            },
            { discrete: true }
        );
        expect(seen).toEqual({ first: true, second: true });
        expect(one.text()).toBe("why?");

        const two = asked(2);
        const onBlank: Record<string, unknown> = {};
        two.editor.update(
            () => {
                $caretBetween(2); // between the two breaks: the line the box draws nothing for
                onBlank.first = $deletePill(press("Backspace"), true);
                onBlank.selected = $isNodeSelection($getSelection());
            },
            { discrete: true }
        );
        expect(onBlank).toEqual({ first: true, selected: true });
    });

    it("takes the breaks under the block and none before it, and leaves the text around it", () => {
        const box = boxWith(() => [
            $createTextNode("q"),
            $createLineBreakNode(),
            $createLineBreakNode(),
            $createQuoteNode(QUOTE),
            $createLineBreakNode(),
            $createLineBreakNode(),
            $createTextNode("why?"),
        ]);
        box.editor.update(
            () => {
                $caretInText(6, 0);
                $deletePill(press("Backspace"), true);
                $deletePill(press("Backspace"), true);
            },
            { discrete: true }
        );
        expect(box.kinds()).toEqual(["q", "break", "break", "why?"]);
        expect(box.text()).toBe("q\n\nwhy?");
    });

    it("takes the block when nothing is under it: the box Reply leaves, the block and its breaks, empties", () => {
        const box = boxWith(() => [$createQuoteNode(QUOTE), $createLineBreakNode(), $createLineBreakNode()]);
        const seen: Record<string, unknown> = {};
        box.editor.update(
            () => {
                $caretBetween(3); // after both breaks, where Reply leaves the caret
                seen.first = $deletePill(press("Backspace"), true);
                seen.second = $deletePill(press("Backspace"), true);
            },
            { discrete: true }
        );
        expect(seen).toEqual({ first: true, second: true });
        expect(box.kinds()).toEqual([]);
        expect(box.text()).toBe("");
    });

    it("leaves Backspace to the editor inside the question, under a blank line the box draws, and with no block behind", () => {
        const seen: unknown[] = [];
        const inside = asked(2);
        inside.editor.update(
            () => {
                $caretInText(3, 2);
                seen.push($deletePill(press("Backspace"), true));
            },
            { discrete: true }
        );
        const third = boxWith(() => [
            $createQuoteNode(QUOTE),
            $createLineBreakNode(),
            $createLineBreakNode(),
            $createLineBreakNode(),
            $createTextNode("why?"),
        ]);
        third.editor.update(
            () => {
                $caretInText(4, 0); // a third break draws a blank line: Backspace takes it as it takes any
                seen.push($deletePill(press("Backspace"), true));
            },
            { discrete: true }
        );
        const plain = boxWith(() => [
            $createTextNode("a"),
            $createLineBreakNode(),
            $createLineBreakNode(),
            $createTextNode("b"),
        ]);
        plain.editor.update(
            () => {
                $caretInText(3, 0);
                seen.push($deletePill(press("Backspace"), true));
            },
            { discrete: true }
        );
        expect(seen).toEqual([false, false, false]);
    });

    it("Delete at the box's start selects the block, and the next takes it with the breaks under it", () => {
        const box = asked(2);
        const seen: Record<string, unknown> = {};
        box.editor.update(
            () => {
                $caretBetween(0);
                seen.first = $deletePill(press("Delete"), false);
                seen.selected = $isNodeSelection($getSelection());
                seen.second = $deletePill(press("Delete"), false);
            },
            { discrete: true }
        );
        expect(seen).toEqual({ first: true, selected: true, second: true });
        expect(box.text()).toBe("why?");
    });

    it("leaves Delete after the block to the editor: it does not reach back for it", () => {
        const box = asked(2);
        let took: boolean | null = null;
        box.editor.update(
            () => {
                $caretBetween(1); // right after the block, before its breaks
                took = $deletePill(press("Delete"), false);
            },
            { discrete: true }
        );
        expect(took).toBe(false);
    });

    it("← at the question's start opens the block, the caret one character back, on the blank line now drawn", () => {
        const box = asked(2);
        const seen: Record<string, unknown> = {};
        box.editor.update(
            () => {
                $caretInText(3, 0);
                seen.took = $openPill(press("ArrowLeft"));
                seen.text = boxText();
                seen.caret = $caretOffset();
            },
            { discrete: true }
        );
        expect(seen).toEqual({ took: true, text: "> a\n> b\n\nwhy?", caret: QUOTE_END + 1 });
        expect(box.editor.read(() => paragraph().getChildren().some($isQuoteNode))).toBe(false);
        expect(box.kinds()).toEqual(["> a", "break", "> b", "break", "break", "why?"]);
    });

    it("← opens it with the caret at the end of its last line when one break lay between", () => {
        const box = asked(1);
        const seen: Record<string, unknown> = {};
        box.editor.update(
            () => {
                $caretInText(2, 0);
                seen.took = $openPill(press("ArrowLeft"));
                seen.caret = $caretOffset();
            },
            { discrete: true }
        );
        expect(seen).toEqual({ took: true, caret: QUOTE_END });
        expect(box.text()).toBe("> a\n> b\nwhy?");
    });

    it("leaves → under the block, and ← past a blank line the box draws, to the editor", () => {
        const seen: unknown[] = [];
        const box = asked(2);
        box.editor.update(
            () => {
                $caretInText(3, 0);
                seen.push($openPill(press("ArrowRight")));
            },
            { discrete: true }
        );
        const third = boxWith(() => [
            $createQuoteNode(QUOTE),
            $createLineBreakNode(),
            $createLineBreakNode(),
            $createLineBreakNode(),
            $createTextNode("why?"),
        ]);
        third.editor.update(
            () => {
                $caretInText(4, 0);
                seen.push($openPill(press("ArrowLeft")));
            },
            { discrete: true }
        );
        expect(seen).toEqual([false, false]);
        expect(box.kinds()).toEqual(["quote", "break", "break", "why?"]);
    });

    it("→ from the selected block puts the caret at the start of the text under it, past the breaks it owns", () => {
        const seen: Record<string, unknown> = {};
        const two = asked(2);
        two.editor.update(
            () => {
                $selectQuote();
                seen.took = $leaveSelectedPill(press("ArrowRight"));
                seen.two = $caretOffset();
            },
            { discrete: true }
        );
        const one = asked(1);
        one.editor.update(
            () => {
                $selectQuote();
                $leaveSelectedPill(press("ArrowRight"));
                seen.one = $caretOffset();
            },
            { discrete: true }
        );
        const none = boxWith(() => [$createQuoteNode(QUOTE)]);
        none.editor.update(
            () => {
                $selectQuote();
                $leaveSelectedPill(press("ArrowRight"));
                seen.none = $caretOffset();
            },
            { discrete: true }
        );
        expect(seen).toEqual({ took: true, two: QUOTE_END + 2, one: QUOTE_END + 1, none: QUOTE_END });
    });

    it("← from the selected block still goes before it", () => {
        const box = boxWith(() => [
            $createTextNode("see"),
            $createLineBreakNode(),
            $createQuoteNode(QUOTE),
            $createLineBreakNode(),
        ]);
        let caret: number | null = null;
        box.editor.update(
            () => {
                const node = $createNodeSelection();
                node.add(paragraph().getChildAtIndex(2)!.getKey());
                $setSelection(node);
                $leaveSelectedPill(press("ArrowLeft"));
                caret = $caretOffset();
            },
            { discrete: true }
        );
        expect(caret).toBe(4); // "see" and the break
    });
});
