# The File tab's Diff of a markdown file, rendered

**Spec:** `docs/superpowers/specs/2026-12-21-md-rendered-diff-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs file-tab-md-diff agent-rail-tabs`
**Prototype:** .superpowers/design/md-file-readable/project

**Goal:** a markdown file's Diff in the agent panel's File tab shows the document rendered as Preview draws it, with
added parts tinted green, removed parts struck on red, changed words marked inside a modified part, and unchanged runs
folded into an "N unchanged lines" button.

**Architecture:** three pure modules with tests beside them (`mdparts.ts` splits a markdown text into its top-level
parts with file lines; `mddiff.ts` aligns two part lists and folds the unchanged runs; `mdwords.ts` writes a modified
part's new source with `<ins>`/`<del>` around changed words) and one thin view, `filetabmddiff.tsx`, that renders each
part with the existing `Markdown` element. `filetabdiff.tsx` picks the view for a markdown path; every other file keeps
Monaco. The alignment reuses `prosediff.ts`'s `align` and `interleave` (exported for it).

**Tech stack:** React 19, react-markdown 9 (`remark-parse` 11, `remark-gfm` 4, `unified` 11, already installed as its
dependencies), vitest, Tailwind 4 tokens.

**Decisions beyond the spec, with why**

1. `unified` and `remark-parse` are imported from `node_modules` as `frontend/app/element/remark-*.test.ts` already
   import them; `package.json` and `package-lock.json` do not change. **Never run `npm install` in a run worktree:** its
   `node_modules` is a junction to the main checkout's.
2. The type is `MdPart`, not `MdBlock`: `mdcomments.ts` already exports an `MdBlock`.
3. Above 4,000,000 cells (parts before × parts after, after the equal head and tail are cut) the part alignment gives up
   and draws everything removed then added; above 1,000,000 (tokens × tokens) a part's words are not marked. Both keep
   a rewritten 10,000-line file from allocating hundreds of MB.
4. Link reference definitions of a side are appended to every part rendered from that side, so `[x][ref]` still
   resolves when its part is rendered alone. A definition part itself is never drawn.
5. The part's bar is a 3px span in an 18px column, and the tint is on the body, as the canvas draws it (not
   `box-shadow`), so the bar runs the part's full height whatever its margins.
6. Final names `agent-rail-tabs` too: it opens `a.txt`'s Monaco Diff in the same File tab, which must not change.
7. The CHANGELOG line ends with `<!-- shot: none -->` when it lands, since `whatsnew.test.ts` needs the named picture to
   exist and only Final takes it: scenario step M1 calls `h.whatsnewShot("md-rendered-diff", { selector: "[data-md-diff]" })`,
   and the lead's wrap-up commit swaps `none` for the picture Final left in `public/whatsnew/`, as the /btw run did
   (commit `424a94d52`).
8. A frontmatter is drawn as Preview draws it, `FrontmatterCard` (`frontend/app/view/code/frontmattercard.tsx`) of
   `splitFrontmatter(...).fields`, never through `Markdown` as raw `---` lines (they render as a rule and a setext heading).
9. The prototype board's footer says "press c to comment": comments are out of scope (spec), so nothing of it is built.

Workers run no CDP (AGENTS.md): Final is the only live pass. Task 5 writes the scenario every UI task names; its steps'
text starts with the ids used below (`M1`…`M6`). Task 5 needs nothing of Task 4's code: the attribute names it checks
are the ones this plan fixes (`data-md-diff`, `data-md-diff-part`, `data-md-diff-fold`, `data-md-diff-new`).

### Task 1: A markdown text as its top-level parts
**Depends on:** none
**Files:** `frontend/app/view/agents/mdparts.ts`, `frontend/app/view/agents/mdparts.test.ts`, `frontend/app/view/agents/prosediff.ts`

**Step 1: Export what `mddiff.ts` and `mdwords.ts` reuse from `prosediff.ts`.** No behaviour change. Add `export` to
`type Pair` (line 97), `function align` (line 105), `interface Slot` (line 151), `function interleave` (line 159) and
`function dice` (line 404). Run `npx vitest run frontend/app/view/agents/prosediff.test.ts`: PASS as before.

**Step 2: Write the failing test** `frontend/app/view/agents/mdparts.test.ts`:

```ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { mdParts } from "./mdparts";

const kinds = (text: string) => mdParts(text).map((p) => `${p.kind}:${p.start}-${p.end}`);

describe("a markdown text as its top-level parts", () => {
    it("gives each block its file lines, and each list item a part of its own", () => {
        const text = "# Title\n\nA paragraph\nthat wraps.\n\n- one\n- two\n  - nested\n\n> quote\n";
        expect(kinds(text)).toEqual(["heading:1-1", "paragraph:3-4", "listItem:6-6", "listItem:7-8", "blockquote:10-10"]);
    });

    it("keeps a part's source as the file has it, and keys it without trailing spaces", () => {
        const [p] = mdParts("Some text  \nnext line\n");
        expect(p.source).toBe("Some text  \nnext line");
        expect(p.key).toBe("Some text\nnext line");
    });

    it("splits the frontmatter off as one part, with the body's lines counted from the file's top", () => {
        expect(kinds("---\ntitle: x\n---\n# Head\n\nBody.\n")).toEqual(["frontmatter:1-3", "heading:4-4", "paragraph:6-6"]);
    });

    it("names a heading by its text", () => {
        expect(mdParts("## The **plan** for `x`\n")[0].heading).toBe("The plan for x");
    });

    it("reads tables, code, rules and link definitions as their own kinds", () => {
        const text = "| a | b |\n|---|---|\n| 1 | 2 |\n\n~~~js\nx()\n~~~\n\n---\n\n[ref]: https://example.com\n";
        expect(kinds(text)).toEqual(["table:1-3", "code:5-7", "thematicBreak:9-9", "definition:11-11"]);
    });

    it("reads CRLF as LF", () => {
        expect(mdParts("# A\r\n\r\nB\r\n")).toEqual(mdParts("# A\n\nB\n"));
    });

    it("has no parts for an empty text", () => {
        expect(mdParts("")).toEqual([]);
    });
});
```

**Step 3:** `npx vitest run frontend/app/view/agents/mdparts.test.ts`. Expected: FAIL, `./mdparts` not found.

**Step 4: Write** `frontend/app/view/agents/mdparts.ts` (no `package.json` change: decision 1):

```ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A markdown text as its top-level parts, each with the file lines it spans: what the File tab's rendered diff
// (mddiff.ts, filetabmddiff.tsx) aligns and draws one at a time. A list is split into its items, so one added item is
// one added part; nested items stay inside theirs. The frontmatter is split off first, as Preview does, and is one
// part. Parsed by remark-parse + remark-gfm, the parser react-markdown renders with.

import { splitFrontmatter } from "@/app/view/code/codefrontmatter";
import type { Nodes, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { bodyOffset } from "./mdcomments";

export type MdPartKind =
    | "frontmatter"
    | "heading"
    | "paragraph"
    | "listItem"
    | "blockquote"
    | "code"
    | "table"
    | "html"
    | "thematicBreak"
    | "definition"
    | "other";

export interface MdPart {
    kind: MdPartKind;
    start: number; // first file line, 1-based
    end: number; // last file line, inclusive
    source: string; // those lines as the file has them
    key: string; // the source without trailing spaces on its lines: what "unchanged" compares
    heading?: string; // a heading's text, for the fold labels
}

const KINDS = new Set<string>(["heading", "paragraph", "blockquote", "code", "table", "html", "thematicBreak", "definition"]);

const parser = unified().use(remarkParse).use(remarkGfm);

export function mdParts(text: string): MdPart[] {
    const norm = text.replace(/\r\n?/g, "\n");
    if (norm.trim() === "") {
        return [];
    }
    const lines = norm.split("\n");
    const { body } = splitFrontmatter(norm);
    const offset = bodyOffset(norm, body);
    const parts: MdPart[] = [];
    const part = (kind: MdPartKind, start: number, end: number, heading?: string) => {
        const source = lines.slice(start - 1, end).join("\n");
        const key = source
            .split("\n")
            .map((l) => l.trimEnd())
            .join("\n");
        parts.push(heading == null ? { kind, start, end, source, key } : { kind, start, end, source, key, heading });
    };
    if (offset > 0) {
        part("frontmatter", 1, offset);
    }
    const add = (node: RootContent, kind: MdPartKind) => {
        const pos = node.position;
        if (pos == null) {
            return;
        }
        const heading = node.type === "heading" ? textOf(node).trim() : undefined;
        part(kind, pos.start.line + offset, pos.end.line + offset, heading);
    };
    for (const node of parser.parse(body).children) {
        if (node.type === "list") {
            node.children.forEach((item) => add(item, "listItem"));
        } else {
            add(node, KINDS.has(node.type) ? (node.type as MdPartKind) : "other");
        }
    }
    return parts;
}

function textOf(node: Nodes): string {
    if ("value" in node && typeof node.value === "string") {
        return node.value;
    }
    return "children" in node ? node.children.map((c) => textOf(c as Nodes)).join("") : "";
}
```

If `splitFrontmatter` needs a closing fence followed by a newline and the frontmatter test fails on that, read
`frontend/app/view/code/codefrontmatter.ts` and fix the test's text, not the module.

**Step 5:** `npx vitest run frontend/app/view/agents/mdparts.test.ts frontend/app/view/agents/prosediff.test.ts`.
Expected: PASS.

**Step 6: Commit**

```bash
git commit -m "feat(filetab): a markdown text as its top-level parts, for the rendered diff" -- frontend/app/view/agents/mdparts.ts frontend/app/view/agents/mdparts.test.ts frontend/app/view/agents/prosediff.ts
```

### Task 2: Two part lists aligned, and the unchanged runs folded
**Depends on:** Task 1 (uses mdParts and the align, interleave and dice it exports from prosediff.ts)
**Files:** `frontend/app/view/agents/mddiff.ts`, `frontend/app/view/agents/mddiff.test.ts`

**Step 1: Write the failing test** `frontend/app/view/agents/mddiff.test.ts`:

```ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { diffParts, diffRows, foldLabel, type DiffRow } from "./mddiff";
import { mdParts } from "./mdparts";

const ops = (before: string, after: string) =>
    diffParts(mdParts(before), mdParts(after)).map((c) => `${c.op}:${(c.after ?? c.before)!.source.split("\n")[0]}`);

const rowShape = (rows: DiffRow[]) =>
    rows.map((r) => (r.kind === "fold" ? `fold:${r.lines}:${r.headings.join("|")}` : `${r.change.op}:${r.change.after?.start ?? "-"}`));

describe("two markdown texts, part by part", () => {
    it("marks a paragraph that kept most of its words as modified", () => {
        expect(ops("# T\n\nThe cat sat on the mat.\n\nEnd.\n", "# T\n\nThe dog sat on the mat.\n\nEnd.\n")).toEqual([
            "same:# T",
            "modified:The dog sat on the mat.",
            "same:End.",
        ]);
    });

    it("marks an added list item as added", () => {
        expect(ops("- a\n- b\n", "- a\n- b\n- c\n")).toEqual(["same:- a", "same:- b", "added:- c"]);
    });

    it("draws a replaced paragraph removed, then added", () => {
        expect(ops("Alpha beta gamma.\n", "Something else entirely.\n")).toEqual([
            "removed:Alpha beta gamma.",
            "added:Something else entirely.",
        ]);
    });

    it("never pairs parts of different kinds", () => {
        expect(ops("Plan for today\n", "# Plan for today\n")).toEqual(["removed:Plan for today", "added:# Plan for today"]);
    });

    it("finds a change at either end of a long document", () => {
        const body = Array.from({ length: 300 }, (_, i) => `Para ${i}.`).join("\n\n");
        expect(ops(`Head one two.\n\n${body}\n`, `Head one three.\n\n${body}\n`)[0]).toBe("modified:Head one three.");
        expect(ops(`${body}\n\nTail.\n`, `${body}\n`).at(-1)).toBe("removed:Tail.");
    });
});

describe("the rows drawn", () => {
    const doc = (changeAt: number) =>
        Array.from({ length: 10 }, (_, i) => (i === 3 ? `## Section ${i}` : i === changeAt ? `Changed ${i}.` : `Para ${i}.`)).join(
            "\n\n"
        );

    it("keeps one unchanged part on each side of a change and folds the longer runs", () => {
        const rows = diffRows(diffParts(mdParts(doc(-1)), mdParts(doc(6))));
        // part 6 is replaced (removed + added): parts 5 and 7 stay as context, 0..4 and 8..9 fold
        expect(rowShape(rows)).toEqual(["fold:9:Section 3", "same:11", "removed:-", "added:13", "same:15", "fold:3:"]);
    });

    it("draws a run of one unchanged part instead of folding it", () => {
        const rows = diffRows(diffParts(mdParts("A.\n\nB.\n\nC.\n"), mdParts("A.\n\nB.\n\nC two.\n")));
        expect(rows.every((r) => r.kind === "part")).toBe(true);
    });

    it("labels a fold by its lines and the headings in it", () => {
        expect(foldLabel({ kind: "fold", id: 0, lines: 16, headings: [], changes: [] })).toBe("16 unchanged lines");
        expect(foldLabel({ kind: "fold", id: 0, lines: 1, headings: ["2. Data"], changes: [] })).toBe(
            "1 unchanged line: 2. Data"
        );
        expect(foldLabel({ kind: "fold", id: 0, lines: 30, headings: ["2. Data", "3. Runs", "4. Plan"], changes: [] })).toBe(
            "30 unchanged lines: 2. Data to 4. Plan"
        );
    });
});
```

The first rows test counts lines on the after side: parts 0..4 sit on lines 1, 3, 5, 7, 9 (fold of 9 lines, holding
"## Section 3"), part 5 on 11, the added part 6 on 13, part 7 on 15, parts 8..9 on 17 and 19 (fold of 3 lines). If
"Changed 6." and "Para 6." pair as modified instead (Dice of {changed, 6.} and {para, 6.} is 0.5, under 0.6, so they
should not), fix the expectation only after checking the Dice by hand.

**Step 2:** `npx vitest run frontend/app/view/agents/mddiff.test.ts`. Expected: FAIL, `./mddiff` not found.

**Step 3: Write** `frontend/app/view/agents/mddiff.ts`:

```ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Two markdown texts' parts (mdparts.ts) aligned for the File tab's rendered diff: equal parts pair first, then, between
// two equal ones, a removed and an added part of the same kind pair as modified when their words overlap as much as
// Doc review's modified sentences do (MODIFY_SIMILARITY, prosediff.ts). Then the rows drawn: every change, one
// unchanged part on each side of it, and each longer unchanged run as one fold.

import type { MdPart } from "./mdparts";
import { align, dice, interleave, MODIFY_SIMILARITY, type Pair } from "./prosediff";

export type PartOp = "same" | "added" | "removed" | "modified";

export interface PartChange {
    op: PartOp;
    before?: MdPart; // absent for added
    after?: MdPart; // absent for removed
}

export type DiffRow =
    | { kind: "part"; change: PartChange }
    | { kind: "fold"; id: number; lines: number; headings: string[]; changes: PartChange[] };

// past this many cells the alignment would allocate hundreds of MB: everything is drawn removed, then added
const MAX_CELLS = 4_000_000;

export function diffParts(b: MdPart[], a: MdPart[]): PartChange[] {
    // the equal head and tail first: most of a long document, and they need no alignment
    let lo = 0;
    while (lo < b.length && lo < a.length && b[lo].key === a[lo].key) {
        lo++;
    }
    let hi = 0;
    while (hi < b.length - lo && hi < a.length - lo && b[b.length - 1 - hi].key === a[a.length - 1 - hi].key) {
        hi++;
    }
    const same = (i: number, j: number): PartChange => ({ op: "same", before: b[i], after: a[j] });
    const head = Array.from({ length: lo }, (_, k) => same(k, k));
    const tail = Array.from({ length: hi }, (_, k) => same(b.length - hi + k, a.length - hi + k));
    return [...head, ...diffMiddle(b.slice(lo, b.length - hi), a.slice(lo, a.length - hi)), ...tail];
}

function diffMiddle(b: MdPart[], a: MdPart[]): PartChange[] {
    if (b.length * a.length > MAX_CELLS) {
        return [
            ...b.map((before): PartChange => ({ op: "removed", before })),
            ...a.map((after): PartChange => ({ op: "added", after })),
        ];
    }
    const same = align(b.length, a.length, (i, j) => (b[i].key === a[j].key ? 1 : null));
    const bBags = b.map(bagOf);
    const aBags = a.map(bagOf);
    const edits: Pair[] = [];
    let prev: Pair = [-1, -1];
    for (const next of [...same, [b.length, a.length] as Pair]) {
        const bs = range(prev[0] + 1, next[0]);
        const as = range(prev[1] + 1, next[1]);
        if (bs.length > 0 && as.length > 0) {
            const pairs = align(bs.length, as.length, (x, y) => {
                if (b[bs[x]].kind !== a[as[y]].kind) {
                    return null;
                }
                const s = dice(bBags[bs[x]], aBags[as[y]]);
                return s >= MODIFY_SIMILARITY ? s : null;
            });
            edits.push(...pairs.map(([x, y]): Pair => [bs[x], as[y]]));
        }
        prev = next;
    }
    const modified = new Set(edits.map(([i]) => i));
    return interleave(b.length, a.length, [...same, ...edits]).map((slot): PartChange => {
        if (slot.b === undefined) {
            return { op: "added", after: a[slot.a!] };
        }
        if (slot.a === undefined) {
            return { op: "removed", before: b[slot.b] };
        }
        return { op: modified.has(slot.b) ? "modified" : "same", before: b[slot.b], after: a[slot.a] };
    });
}

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);

// a part's words as a multiset, case folded
function bagOf(p: MdPart): Map<string, number> {
    const bag = new Map<string, number>();
    for (const w of p.key.toLowerCase().split(/\s+/)) {
        if (w !== "") {
            bag.set(w, (bag.get(w) ?? 0) + 1);
        }
    }
    return bag;
}

// every change, `context` unchanged parts on each side of it, and each longer unchanged run as one fold (a run of one
// is drawn: a button saying "1 unchanged part" takes the room of the part)
export function diffRows(changes: PartChange[], context = 1): DiffRow[] {
    const near = changes.map(() => false);
    changes.forEach((c, k) => {
        if (c.op !== "same") {
            for (let d = Math.max(0, k - context); d <= Math.min(changes.length - 1, k + context); d++) {
                near[d] = true;
            }
        }
    });
    const rows: DiffRow[] = [];
    let run: PartChange[] = [];
    let id = 0;
    const flush = () => {
        if (run.length >= 2) {
            const first = run[0].after!;
            const last = run[run.length - 1].after!;
            rows.push({
                kind: "fold",
                id: id++,
                lines: last.end - first.start + 1,
                headings: run.flatMap((c) => (c.after!.heading != null ? [c.after!.heading] : [])),
                changes: run,
            });
        } else {
            rows.push(...run.map((change): DiffRow => ({ kind: "part", change })));
        }
        run = [];
    };
    changes.forEach((c, k) => {
        if (c.op === "same" && !near[k]) {
            run.push(c);
        } else {
            flush();
            rows.push({ kind: "part", change: c });
        }
    });
    flush();
    return rows;
}

export function foldLabel(row: Extract<DiffRow, { kind: "fold" }>): string {
    const lines = `${row.lines} unchanged line${row.lines === 1 ? "" : "s"}`;
    const h = row.headings;
    if (h.length === 0) {
        return lines;
    }
    return h.length === 1 ? `${lines}: ${h[0]}` : `${lines}: ${h[0]} to ${h[h.length - 1]}`;
}
```

**Step 4:** `npx vitest run frontend/app/view/agents/mddiff.test.ts`. Expected: PASS.

**Step 5: Commit**

```bash
git commit -m "feat(filetab): two markdown texts aligned part by part, unchanged runs folded" -- frontend/app/view/agents/mddiff.ts frontend/app/view/agents/mddiff.test.ts
```

### Task 3: A modified part's changed words marked
**Depends on:** Task 1 (uses mdParts and the align and interleave it exports from prosediff.ts)
**Files:** `frontend/app/view/agents/mdwords.ts`, `frontend/app/view/agents/mdwords.test.ts`

**Step 1: Write the failing test** `frontend/app/view/agents/mdwords.test.ts`:

```ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { defaultSchema } from "rehype-sanitize";
import { describe, expect, it } from "vitest";
import { mdParts } from "./mdparts";
import { markWords } from "./mdwords";

const mark = (before: string, after: string) => markWords(mdParts(before)[0], mdParts(after)[0]);

describe("a modified part's changed words", () => {
    it("strikes the old word and tints the new one", () => {
        expect(mark("The cat sat.", "The dog sat.")).toBe("The <del>cat</del><ins>dog</ins> sat.");
    });

    it("keeps the spaces around an inserted run outside it", () => {
        expect(mark("a b", "a new b")).toBe("a <ins>new</ins> b");
    });

    it("marks a code span whole", () => {
        expect(mark("run `npm test` now", "run `npm ci` now")).toBe("run <del>`npm test`</del><ins>`npm ci`</ins> now");
    });

    it("leaves a changed link target unmarked", () => {
        expect(mark("see [x](a) here", "see [x](b) here")).toBe("see [x](b) here");
    });

    it("marks inside a heading, a list item and a table cell, never their markup", () => {
        expect(mark("## Old title", "## New title")).toBe("## <del>Old</del><ins>New</ins> title");
        expect(mark("- a\n  - b", "- a\n  - c")).toBe("- a\n  - <del>b</del><ins>c</ins>");
        expect(mark("| a | b |\n|---|---|\n| 1 | 2 |", "| a | b |\n|---|---|\n| 1 | 3 |")).toBe(
            "| a | b |\n|---|---|\n| 1 | <del>2</del><ins>3</ins> |"
        );
    });

    it("escapes an ampersand in a struck word", () => {
        expect(mark("Our R&D team.", "Our research team.")).toBe("Our <del>R&amp;D</del><ins>research</ins> team.");
    });

    it("gives up where marks would break the part", () => {
        expect(mark("~~~\nold\n~~~", "~~~\nnew\n~~~")).toBeNull(); // a code block
        expect(mark("| a |\n|---|\n| 1 |", "| a |\n|---|\n| 1 |\n| 2 |")).toBeNull(); // a table's rows changed
        expect(mark("| a |\n|---|", "| a | b |\n|---|---|")).toBeNull(); // the delimiter row changed
        expect(mark("A paragraph.", "# A paragraph.")).toBeNull(); // the kinds differ
    });

    it("relies on rehype-sanitize keeping ins and del", () => {
        expect(defaultSchema.tagNames).toEqual(expect.arrayContaining(["ins", "del"]));
    });
});
```

**Step 2:** `npx vitest run frontend/app/view/agents/mdwords.test.ts`. Expected: FAIL, `./mdwords` not found.

**Step 3: Write** `frontend/app/view/agents/mdwords.ts`:

```ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A modified part's new markdown with its changed words wrapped: <ins> around inserted words, <del> around deleted
// ones (rehype-raw makes them elements and rehype-sanitize's default schema keeps them). Only words and code spans
// are wrapped; markup (a list marker, `**`, `|`, a link's target, an HTML tag) is never inside a mark, and markup
// that changed is written as the new side has it. Null when marks could break the part: a kind with no inline text
// (code, HTML, a rule), a table whose rows changed, too many tokens, or a marked source that no longer parses as one
// part of the same kind. The caller then draws the old part removed and the new one added.

import { mdParts, type MdPart } from "./mdparts";
import { align, interleave } from "./prosediff";

type TokKind = "word" | "code" | "syntax" | "space" | "nl";

interface Tok {
    kind: TokKind;
    text: string;
}

const UNMARKABLE = new Set(["code", "html", "thematicBreak", "definition", "frontmatter", "other"]);

// past this many cells (tokens × tokens) the alignment is too big to run on a render
const MAX_CELLS = 1_000_000;

// a line's block markers: quote, heading, list item (with a task box), nested any number deep
const PREFIX = /(?:[ \t]*(?:>[ \t]?|#{1,6}[ \t]+|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+))+/y;
const SPACE = /[ \t]+/y;
const TICKS = /`+/y;
const LINK_DEST = /\]\([^)\n]*\)/y;
const TAG = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>\n]*)?\/?>|<[A-Za-z][A-Za-z0-9+.-]*:[^<>\s]*>/y;
const ESCAPE = /\\[^\n]/y;
const WORD = /[^\s`\]<\\*_~[|#>!]+/y;

function at(re: RegExp, s: string, i: number): string | null {
    re.lastIndex = i;
    const m = re.exec(s);
    return m == null || m[0] === "" ? null : m[0];
}

// the start of the next run of exactly n backticks from i, -1 for none
function closingTicks(s: string, i: number, n: number): number {
    for (let k = s.indexOf("`", i); k !== -1; ) {
        let e = k;
        while (s[e] === "`") {
            e++;
        }
        if (e - k === n) {
            return k;
        }
        k = s.indexOf("`", e);
    }
    return -1;
}

export function tokens(src: string): Tok[] {
    const out: Tok[] = [];
    let i = 0;
    let lineStart = true;
    const push = (kind: TokKind, text: string) => {
        out.push({ kind, text });
        i += text.length;
    };
    while (i < src.length) {
        let m: string | null;
        if (lineStart) {
            lineStart = false;
            if ((m = at(PREFIX, src, i)) != null) {
                push("syntax", m);
                continue;
            }
        }
        const c = src[i];
        if (c === "\n") {
            push("nl", c);
            lineStart = true;
        } else if ((m = at(SPACE, src, i)) != null) {
            push("space", m);
        } else if (c === "`") {
            const ticks = at(TICKS, src, i)!;
            const close = closingTicks(src, i + ticks.length, ticks.length);
            push(close === -1 ? "syntax" : "code", close === -1 ? ticks : src.slice(i, close + ticks.length));
        } else if ((m = at(LINK_DEST, src, i) ?? at(TAG, src, i)) != null) {
            push("syntax", m);
        } else if ((m = at(ESCAPE, src, i) ?? at(WORD, src, i)) != null) {
            push("word", m);
        } else {
            push("syntax", c);
        }
    }
    return out;
}

export function markWords(before: MdPart, after: MdPart): string | null {
    if (before.kind !== after.kind || UNMARKABLE.has(after.kind)) {
        return null;
    }
    const b = tokens(before.source);
    const a = tokens(after.source);
    if (b.length * a.length > MAX_CELLS) {
        return null;
    }
    const pairs = align(b.length, a.length, (i, j) => (b[i].text === a[j].text ? 1 : null));
    let out = "";
    let open: "ins" | "del" | null = null;
    // spaces inside an open mark, held until a word joins them to it or the mark closes before them
    let held = "";
    const close = () => {
        if (open != null) {
            out += `</${open}>`;
            open = null;
        }
        out += held;
        held = "";
    };
    const put = (op: "ins" | "del", text: string) => {
        if (open === op) {
            out += held;
            held = "";
        } else {
            close();
            out += `<${op}>`;
            open = op;
        }
        out += text;
    };
    for (const slot of interleave(b.length, a.length, pairs)) {
        const op = slot.a === undefined ? "del" : slot.b === undefined ? "ins" : "same";
        const tok = slot.a !== undefined ? a[slot.a] : b[slot.b!];
        if (op === "same") {
            close();
            out += tok.text;
        } else if (tok.kind === "nl") {
            if (after.kind === "table") {
                return null;
            }
            close();
            out += op === "ins" ? "\n" : "";
        } else if (tok.kind === "syntax") {
            close();
            out += op === "ins" ? tok.text : "";
        } else if (tok.kind === "space") {
            if (open === op) {
                held += tok.text;
            } else if (op === "ins") {
                close();
                out += tok.text;
            }
        } else {
            put(op, op === "del" && tok.kind === "word" ? tok.text.replace(/&/g, "&amp;") : tok.text);
        }
    }
    close();
    const back = mdParts(out);
    return back.length === 1 && back[0].kind === after.kind ? out : null;
}
```

If a test's expected string differs only in where a space falls around a mark, trace that case by hand through the
loop before touching either side: the expected strings above were traced against this code.

**Step 4:** `npx vitest run frontend/app/view/agents/mdwords.test.ts`. Expected: PASS.

**Step 5: Commit**

```bash
git commit -m "feat(filetab): a modified markdown part's changed words marked with ins and del" -- frontend/app/view/agents/mdwords.ts frontend/app/view/agents/mdwords.test.ts
```

### Task 4: The rendered diff in the File tab
**Depends on:** Task 2 (renders diffParts, diffRows and foldLabel), Task 3 (renders markWords' output)
**Files:** `frontend/app/view/agents/filetabmddiff.tsx`, `frontend/app/view/agents/filetabdiff.tsx`, `frontend/app/view/agents/filetab.tsx`, `frontend/tailwindsetup.css`, `CHANGELOG.md`

Shown by scenario `file-tab-md-diff` steps M1 (the rendered diff with its marks), M2 (a fold opened), M3 (no Wrap long
lines in the ⋯ menu), M4 (a new file: the bar, no tint), M5 (a deleted file: the whole document removed), M6 (a.txt
keeps its Monaco diff), and by `agent-rail-tabs` (a.txt keeps its Monaco diff).

**Step 1: Write** `frontend/app/view/agents/filetabmddiff.tsx`. Its parts, in this order:

- Header comment: "The File tab's Diff of a markdown file, rendered (docs/superpowers/specs/2026-12-21-md-rendered-diff-design.md):
  the document as Preview draws it, a part at a time, with what changed marked on it. What is shown is mdparts.ts,
  mddiff.ts and mdwords.ts; this file only draws it."
- `export function FileTabMdDiff({ fileRef, abs, before, after }: { fileRef: FileRef; abs: string; before: string; after: string })`.
- `resolveOpts`: `useMemo(() => ({ connName: "local", baseDir: abs.replace(/[\\/][^\\/]*$/, "") }), [abs])`, as
  `mddoccore.tsx:143` builds it.
- `const parts = useMemo(() => ({ before: mdParts(before), after: mdParts(after) }), [before, after])`.
- `const defs = useMemo(...)`: per side, the `source` of its `definition` parts joined with `"\n"` (decision 4).
- `const newFile = before === "" && after !== ""` and `const gone = after === "" && before !== ""` (`isNewFile` in
  `diffoptions.ts` for the first).
- `const rows = useMemo(() => (newFile || gone ? [] : diffRows(diffParts(parts.before, parts.after))), [...])`.
- `const marks = useMemo(...)`: a `Map<PartChange, string | null>` of `markWords(change.before, change.after)` for every
  row whose change is `modified`.
- `const [opened, setOpened] = useState<ReadonlySet<number>>(() => new Set())`, reset to an empty set in an effect on
  `[before, after]` (the tab rereads the file every second with the same text: equal strings do not rerun it).
- The scroller: `<div ref={scroller} data-md-diff={abs} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto bg-background outline-none">`
  with an `onScroll` that calls `saveScroll(refNow.current, "diff", e.currentTarget.scrollTop)` when
  `e.currentTarget.clientHeight > 0` (`refNow` is a ref kept on the latest `fileRef`, as `filetabdiff.tsx:67` does), and a
  `useLayoutEffect` on `[abs]` that sets `scrollTop` to `savedScroll(fileRef, "diff")` when it is not null.
- Inside it: `<div className="relative pb-10 pr-9 pl-3 pt-4">` (12px plus each row's 18px column is `MD_GUTTER`, 30px,
  so the text sits where Preview's does).
- `md(source, side)`: `<Markdown text={defs[side] === "" ? source : source + "\n\n" + defs[side]} scrollable={false}
  className="markdown-doc markdown-rail" contentClassName="p-0" fontSizeOverride={14} resolveOpts={resolveOpts}
  contentBlocks={false} />` — the props `mddoccore.tsx:295-307` passes, without the comment and task ones.
- `PartRow({ op, kind, children })`: `<div data-md-diff-part={op} data-kind={kind} className="md-diff-part grid grid-cols-[18px_minmax(0,1fr)]">`,
  its first cell a bar `<span aria-hidden className={cn("w-[3px] rounded-[2px]", BAR[op])} />` and its second cell the
  body `<div className={cn("min-w-0", BODY[op])}>`. With
  `BAR = { same: "", added: "bg-diff-added", modified: "bg-diff-added", removed: "bg-diff-removed" }` and
  `BODY = { same: "", modified: "", added: "rounded-md bg-[var(--diff-added-tint)] py-1.5 pr-2.5", removed: "md-diff-removed rounded-md bg-[var(--diff-removed-tint)] py-1.5 pr-2.5" }`
  (the canvas: the tint on the body, a 6px radius, `6px 10px 6px 0` padding).
- A part row of `same` renders `md(after.source, "after")`; `added` → `md(after.source, "after")`; `removed` →
  `md(before.source, "before")`; `modified` with a mark → `PartRow op "modified"` of `md(mark, "after")`; `modified`
  with a null mark → two rows, `removed` of the old source then `added` of the new one. A `definition` part renders
  nothing (return null for it in every op).
- A `frontmatter` part (decision 8), in every op, draws `fm(source)` in place of `md(...)`: `fm(source)` is
  `<FrontmatterCard fields={splitFrontmatter(source + "\n").fields} />` (the part's source has no newline after its
  closing fence). A modified frontmatter has no mark (`markWords` gives null for it), so it is the removed card, then the
  added one.
- A fold row that is not opened: `<div className="md-diff-part grid grid-cols-[18px_minmax(0,1fr)]"><span />` and
  `<button type="button" data-md-diff-fold={row.id} onClick={() => setOpened((s) => new Set(s).add(row.id))}
  className="flex h-7 w-full min-w-0 items-center gap-2 rounded-md bg-surface px-2.5 text-left text-[12px] text-muted hover:bg-surface-hover hover:text-ink-mid">`
  holding the up-down chevron (12px, the canvas's `m7 15 5 5 5-5M7 9l5-5 5 5` path, stroke 2) and
  `<span className="min-w-0 truncate">{foldLabel(row)}</span>`. An opened fold renders its `changes` as `same` rows.
- A new file: one `PartRow` with `op="modified"` (the bar, no tint: Doc review's rule for a new file) and
  `data-md-diff-new` on it, of `whole(after)`. A deleted file: one `PartRow op="removed"` of `whole(before)`. `whole(text)`
  draws the document as `mddoccore.tsx:139-142` and `:295-307` do: `const doc = splitFrontmatter(text)`, then
  `<Markdown text={doc.body} header={doc.fields.length > 0 ? <FrontmatterCard fields={doc.fields} /> : undefined} …/>`
  with the same other props as `md` (no definitions appended: the whole body holds them).
- Imports: `Markdown` from `@/app/element/markdown`, `cn` from `@/util/util`, `FileRef` (type) from `./agentrailtabs`,
  `splitFrontmatter` from `@/app/view/code/codefrontmatter`, `FrontmatterCard` from `@/app/view/code/frontmattercard`,
  `savedScroll`, `saveScroll` from `./filescroll`, `diffParts`, `diffRows`, `foldLabel`, `DiffRow`, `PartChange` from
  `./mddiff`, `mdParts` from `./mdparts`, `markWords` from `./mdwords`.

**Step 2: The CSS.** In `frontend/tailwindsetup.css`, after the `.diff-line-removed` rule (around line 491), add plain
CSS on the tokens (the file has no `@apply`); the values are what `INSERTED` and `DELETED` in `prosetokens.tsx`
resolve to — check those class names' tokens in the `@theme` block and use the same variables:

```css
/* The File tab's rendered diff of a markdown file (filetabmddiff.tsx). Its word marks tint as Doc review's Changes tab
   tints words (INSERTED, DELETED in prosetokens.tsx); a removed part's text is struck in the mid ink. */
[data-md-diff] ins {
    border-radius: 2px;
    background-color: color-mix(in oklab, var(--color-diff-added) 15%, transparent);
    color: var(--color-primary);
    text-decoration: none;
}
[data-md-diff] del,
.md-diff-removed .content {
    color: var(--color-ink-mid);
    text-decoration: line-through;
    text-decoration-color: var(--color-diff-removed);
}
[data-md-diff] del {
    border-radius: 2px;
    background-color: color-mix(in oklab, var(--color-diff-removed) 10%, transparent);
}
[data-md-diff] del + ins {
    margin-left: 0.25em;
}
.md-diff-part + .md-diff-part {
    margin-top: 14px;
}
.md-diff-part[data-kind="listItem"] + .md-diff-part[data-kind="listItem"] {
    margin-top: 4px;
}
/* (0,6,0): above markdown.scss's `.markdown.markdown-doc.markdown-rail .content .heading` / `.paragraph` (0,5,0),
   whose 1.6em top and 0.75em bottom margins would otherwise stay on each part */
.md-diff-part .markdown.markdown-doc.markdown-rail .content > :first-child {
    margin-top: 0;
}
.md-diff-part .markdown.markdown-doc.markdown-rail .content > :last-child {
    margin-bottom: 0;
}
```

The 14px between parts and 4px between list items are the prototype board's gaps.

If `--color-primary` or `--color-ink-mid` is not the variable behind `text-primary` / `text-ink-mid`, use the one that is.

**Step 3: Pick it for a markdown file** in `frontend/app/view/agents/filetabdiff.tsx`: import `isMarkdownPath` from
`@/app/view/code/codeclassify` and `FileTabMdDiff` from `./filetabmddiff`; in the returned JSX, inside
`<div className="min-h-0 flex-1">`, render `<FileTabMdDiff fileRef={fileRef} abs={abs} before={shown.before}
after={shown.after} />` when `isMarkdownPath(abs)`, and the `Suspense`/`MonacoDiffViewer` otherwise. Make that div
`flex min-h-0 flex-1 flex-col` so the scroller fills it. The "Committed in" line above stays for both. Add a sentence to
the file's header comment: a markdown file is drawn rendered by `filetabmddiff.tsx`.

**Step 4: The ⋯ menu.** In `frontend/app/view/agents/filetab.tsx:338`, "Wrap long lines" is not offered in a markdown
file's Diff: `if (!(diffable && markdown) && (diffable || (state.kind === "text" && !preview)))`. (In the Diff view
`preview` is false, so `state.kind === "text" && !preview` alone would still offer it.)

**Step 5: CHANGELOG.** Under `## Unreleased` → `### Added` (create the heading above `### Changed` if it is missing):

```markdown
- File tab: a markdown file's Diff shows the document rendered, as Preview draws it, with added parts in green, removed
  ones struck in red, changed words marked inside a paragraph, and unchanged stretches folded into one line you click
  to open. Other files keep the line diff. <!-- big --> <!-- shot: none -->
```

`shot: none` stands until the lead swaps in Final's picture (decision 7). Then run
`npx vitest run frontend/app/cockpit/whatsnew.test.ts`. If the release already holds 5 big lines, drop
`<!-- big --> <!-- shot: none -->`.

**Step 6:** `npx eslint` and `npx prettier --check` on the files this task touched (not `scripts/*.mjs`, not
`tailwindsetup.css` if prettier does not check CSS here), then `task check:ts` (in the background in a run worktree).
Expected: clean.

**Step 7: Commit**

```bash
git commit -m "feat(filetab): a markdown file's Diff opens rendered, with its changes marked on the document" -- frontend/app/view/agents/filetabmddiff.tsx frontend/app/view/agents/filetabdiff.tsx frontend/app/view/agents/filetab.tsx frontend/tailwindsetup.css CHANGELOG.md
```

### Task 5: The `file-tab-md-diff` scenario
**Depends on:** none
**Files:** `scripts/cdp/scenarios.mjs`, `docs/hand-checks.md`

The scenario reuses `agent-rail-tabs`'s fixture agent, project and teardown, with three markdown files added to its repo.
`agent-rail-tabs` itself must not change what it sees: without the new option its fixture is byte for byte what it is
today.

How a file reaches the rendered diff (read before writing the steps): only Overview's Files changed row
(`[data-rail-section="files"]`, `openChangedFile` in `agentdetailsrail.tsx:1307`) opens a file with a `diff`; a Cockpit
card's path link (`railTabsClickLink`, `openAgentPath` in `pathlinkroute.ts`) opens it with none, on Preview, where no
Diff view exists. The fixture agent is a Claude agent, so Files changed lists its own edits as the transcript rebuilds
them (`pkg/agentedits`, B..H): a `Write` record gives the file's post-image as written; an `Edit` whose `old_string` is
not in the file cannot apply, so the post-image is read from the working tree, where a deleted file is absent. The File
tab then diffs B..H, so no "Committed in" line shows.

**Step 1: The fixture.** Give `railTabsFixture(base)` (scenarios.mjs, `function railTabsFixture`) an optional second
argument `{ md = false } = {}`. With `md`:

- before the `seed` commit, write `notes.md` with BEFORE below and `gone.md` with `# Old page\n\nA page the agent
  removed.\n`, so both are in `seed`;
- after the `seed` commit (beside the `a.txt` rewrite), write `notes.md` with AFTER, delete `gone.md` (`rmSync`), and
  write the untracked `new.md` with `# New page\n\nA page the agent wrote.\n`;
- in the transcript, after the `e1` records, add with an `ok` result each: `tool("w1", "Write", { file_path:
  join(repo, "notes.md"), content: AFTER })`, `tool("w2", "Write", { file_path: join(repo, "new.md"), content: <new.md's
  text> })` and `tool("e2", "Edit", { file_path: join(repo, "gone.md"), old_string: "not in the file", new_string: "x" })`.

BEFORE (`notes.md`):

```markdown
# Notes

Intro paragraph that stays the same.

## Plan

The cat sat on the mat today, as planned.

- first item
- second item

Filler one.

Filler two.

Filler three.

## Data

| a | b |
|---|---|
| 1 | 2 |

Closing line to remove.
```

AFTER: the same with `cat` → `dog`, a `- third item` line after `- second item`, and the last paragraph and its
blank line before it removed. Its rows (Task 2's `diffRows`): a fold of `# Notes` and the intro ("…: Notes"), `## Plan`,
the modified paragraph, the three items (the third added), `Filler one.`, a fold of `Filler two.` to `## Data`
("…: Data"), the table, the removed closing line.

**Step 2: Split the arrange.** Move the body of `agentRailTabs.arrange(h)` into `async function railTabsArrange(h, opts = {})`
that calls `railTabsFixture(base, opts)`; `agentRailTabs.arrange` becomes `arrange: (h) => railTabsArrange(h)`. Keep
everything else in it as it is.

**Step 3: The scenario** `fileTabMdDiff = { name: "file-tab-md-diff", surface: "agent", arrange: (h) => railTabsArrange(h, { md: true }), assert, teardown: agentRailTabs.teardown }`,
registered beside `agentRailTabs` in the scenario list (scenarios.mjs, the list holding `agentRailTabs,`). Its
`assert(h, ctx)` starts as `agentRailTabs.assert` does (step 0: the rail is a tab strip; return when it is not), records
its steps with the same `rec`, and opens each file with one helper, `mdDiffOpen(name)`: click the strip's Overview tab
(`[role="tablist"][aria-label="Agent panel"] [role="tab"][aria-label="Overview"]` in `RAIL_TABS_ASIDE`), `polishWaitFor`
(10 s) until `[data-rail-section="files"]`'s text includes `name`, then click the button of that section whose text
includes `name`, as step 1b clicks `a.txt`'s. A `h.shot("cdp-shots/file-tab-md-diff-<step>.png")` per step that says so.

- **M1.** `mdDiffOpen("notes.md")`, then `polishWaitFor` until `${RAIL_TABS_ASIDE}?.querySelector("[data-md-diff]")`
  exists. Pass when: `[data-file-view="diff"]` has `aria-pressed="true"`; no `.monaco-diff-editor` is in the aside;
  `[data-md-diff] ins` holds `dog` and `[data-md-diff] del` holds `cat`; a `[data-md-diff-part="added"]` holds
  `third item`; a `[data-md-diff-part="removed"]` holds `Closing line to remove`; a `table` is inside `[data-md-diff]`.
  Shot. Then the What's new picture (decision 7): `await h.whatsnewShot("md-rendered-diff", { selector: "[data-md-diff]" })`
  in a try/catch that records its error in the step's detail, as `run-review`'s step does; it does not decide the step.
- **M2.** The `[data-md-diff-fold]` button whose text includes `Data` exists and its text matches
  `/^\d+ unchanged lines?/`; `Filler two.` is not in `[data-md-diff]` before the click; after a click that button is gone
  and `Filler two.` is in `[data-md-diff]`. Shot.
- **M3.** With `notes.md` still on show: `fileMenuJs(RAIL_TABS_ASIDE, "[data-file-wrap]", "has")` is `=== false` (null would mean the menu never opened) and
  `fileMenuJs(RAIL_TABS_ASIDE, "[data-file-open-diff]", "has")` is `=== true`. `fileMenuJs` closes each menu it opens.
- **M4.** `mdDiffOpen("new.md")`, wait for `[data-md-diff]` whose text includes `A page the agent wrote`. Pass when
  `[data-md-diff-new]` exists, holds `New page`, and there is no `[data-md-diff-part="added"]`, no `ins` and no
  `[data-md-diff-fold]` (the bar, no tint). Shot.
- **M5.** `mdDiffOpen("gone.md")`, wait for `[data-md-diff]` whose text includes `A page the agent removed`. Pass when
  exactly one `[data-md-diff-part]` exists, it is `[data-md-diff-part="removed"]`, and it holds both `Old page` and
  `A page the agent removed`. Shot.
- **M6.** `mdDiffOpen("a.txt")`: `[data-file-diff] .monaco-diff-editor` appears (`polishWaitFor`, 10 s) and
  `[data-md-diff]` is not in the aside. No shot needed.

The scroll place kept per file and a frontmatter part's card have no step: add `- [ ]` lines for them to
`docs/hand-checks.md` under today's date, "(arcterm) **A markdown file's rendered Diff keeps its scroll place when you
come back to it**" and "(arcterm) **A changed frontmatter in a markdown file's Diff shows as cards, not `---` lines**",
each naming `filetabmddiff.tsx` and what to open (a plan file an agent edited, from Overview's Files changed).

**Step 4:** `node --check scripts/cdp/scenarios.mjs`. Expected: no output. Do not run prettier on it.

**Step 5: Commit**

```bash
git commit -m "test(cdp): file-tab-md-diff opens a markdown file's rendered diff" -- scripts/cdp/scenarios.mjs docs/hand-checks.md
```
