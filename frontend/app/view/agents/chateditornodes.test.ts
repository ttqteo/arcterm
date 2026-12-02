// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import {
    $createLineBreakNode,
    $createParagraphNode,
    $createTextNode,
    $getRoot,
    $isLineBreakNode,
    $isTextNode,
    createEditor,
    TextNode,
    type ElementNode,
    type LexicalNode,
} from "lexical";
import { describe, expect, it } from "vitest";
import { $settleTypedText } from "./chateditor";
import { CommandNode } from "./chateditorcmdpill";
import { segmentsOf, type Segment } from "./chateditormodel";
import {
    adjacentPill,
    buildLine,
    isBreak,
    linesText,
    placeOf,
    placeOffset,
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

// The box's rule for text against a quote block (`$settleTypedText`, which the Bridge runs on every text node that changed),
// run on a Lexical editor with no root element: its updates and node transforms run, nothing is drawn.
describe("text typed against a quote block", () => {
    const QUOTE = "> a\n> b";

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
