// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    blankPageNumbers,
    breakPages,
    continuedLists,
    hasUndrawn,
    joinCounters,
    unwrapText,
    type DocNode,
} from "./docxtree";

describe("unwrapText", () => {
    it("keeps the number of a caption written as a simple field", () => {
        const xml = `<w:p><w:r><w:t>Hình </w:t></w:r><w:fldSimple w:instr=" SEQ Hình \\* ARABIC "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p>`;
        expect(unwrapText(xml)).toBe("<w:p><w:r><w:t>Hình </w:t></w:r><w:r><w:t>1</w:t></w:r></w:p>");
    });

    it("keeps moved text and custom XML, and an attribute's own >", () => {
        expect(unwrapText(`<w:moveTo w:id="1"><w:r/></w:moveTo>`)).toBe("<w:r/>");
        expect(unwrapText(`<w:customXml w:element="a>b"><w:p/></w:customXml>`)).toBe("<w:p/>");
    });

    it("leaves tags that only start alike", () => {
        const xml = `<w:moveToRangeStart w:id="1"/><w:customXmlPr/><w:moveFrom w:id="2"/>`;
        expect(unwrapText(xml)).toBe(xml);
    });
});

describe("hasUndrawn", () => {
    it.each([
        `<c:chart r:id="rId5"/>`,
        `<dgm:relIds r:dm="rId6"/>`,
        `<w:object w:dxaOrig="1"><v:shape/></w:object>`,
        `<w:altChunk r:id="rId7"/>`,
    ])("%s", (xml) => expect(hasUndrawn(`<w:p>${xml}</w:p>`)).toBe(true));

    it("is false for text, tables and pictures", () => {
        expect(hasUndrawn(`<w:tbl><w:p><w:drawing><pic:pic/></w:drawing></w:p></w:tbl>`)).toBe(false);
    });
});

describe("list counters", () => {
    const list = (id: string, abstractId: string | undefined, start?: number) => ({
        id,
        abstractId,
        overrides: start == null ? [] : [{ start }],
    });

    it("goes on from the first list of the same definition, unless a list starts again", () => {
        const lists = [list("1", "5", 1), list("2", "5"), list("3", "6"), list("4", "5"), list("5", "5", 1)];
        expect(Array.from(continuedLists(lists))).toEqual([["4", "2"]]);
        expect(continuedLists([list("1", undefined), list("2", undefined)]).size).toBe(0);
    });

    it("moves a continued list's counters and leaves its class", () => {
        const css = `p.docx-num-4-0:before { content: "counter(docx-num-4-0, decimal)."; counter-increment: docx-num-4-0; }
p.docx-num-4-0 { counter-set: docx-num-4-1 0; } .docx-wrapper { counter-reset: docx-num-2-0 0 docx-num-4-0 0 docx-num-40-0 0; }`;
        expect(joinCounters(css, new Map([["4", "2"]])))
            .toBe(`p.docx-num-4-0:before { content: "counter(docx-num-2-0, decimal)."; counter-increment: docx-num-2-0; }
p.docx-num-4-0 { counter-set: docx-num-2-1 0; } .docx-wrapper { counter-reset: docx-num-2-0 0 docx-num-2-0 0 docx-num-40-0 0; }`);
    });
});

const run = (...children: DocNode[]): DocNode => ({ type: "run", children });
const text = (t: string): DocNode => ({ type: "text", text: t });
const field = (charType: string): DocNode => run({ type: "complexField", charType });
const code = (t: string): DocNode => run({ type: "instruction", text: t });
const words = (n: DocNode): string => (n.text ?? "") + (n.children ?? []).map(words).join("");

describe("blankPageNumbers", () => {
    it("empties a page number and keeps every other field and the text around", () => {
        const footer: DocNode = {
            type: "footer",
            children: [
                run(text("Trang ")),
                field("begin"),
                code(" PA"),
                code("GE  \\* MERGEFORMAT "),
                field("separate"),
                run(text("2")),
                field("end"),
                run(text(" / ")),
                field("begin"),
                code(" NUMPAGES "),
                field("separate"),
                run(text("12")),
                field("end"),
            ],
        };
        blankPageNumbers(footer);
        // the instructions are never drawn: only what follows them is compared
        expect(words({ children: footer.children.filter((c) => c.children[0].type === "text") })).toBe("Trang  / 12");
    });

    it("keeps a page reference", () => {
        const p: DocNode = {
            type: "paragraph",
            children: [field("begin"), code("PAGEREF _Toc1"), field("separate"), run(text("7")), field("end")],
        };
        blankPageNumbers(p);
        expect(p.children[3].children[0].text).toBe("7");
    });
});

describe("breakPages", () => {
    const soft: DocNode = { type: "break", break: "lastRenderedPageBreak" };
    const hard: DocNode = { type: "break", break: "page" };
    const p = (...children: DocNode[]): DocNode => ({ type: "paragraph", children: [run(...children)] });
    const t = text;
    const A4 = { pageSize: { width: "595pt", height: "842pt" } };
    const WIDE = { pageSize: { width: "842pt", height: "595pt" } };

    // the body after breakPages, a "|" for each page break put in
    const pages = (children: DocNode[], props = A4 as DocNode["sectionProps"], styles: string[] = []) => {
        const body = { children, props };
        breakPages(body, (name) => styles.includes(name));
        return body.children.map((n) => (n.cssStyle?.display === "none" ? "|" : words(n) || "-")).join(" ");
    };

    it("breaks before a paragraph Word started a page with, and takes the mark out of it", () => {
        const second = p(soft, t("b"));
        expect(pages([p(t("a")), second])).toBe("a | b");
        expect(second.children[0].children).toEqual([t("b")]);
    });

    it("breaks after a paragraph that runs over the page, never inside it", () => {
        expect(pages([p(t("a"), soft, t("a2")), p(t("b"))])).toBe("aa2 | b");
    });

    it("makes one page of a hard break and Word's own mark after it", () => {
        expect(pages([p(t("a"), hard), p(soft, t("b"))])).toBe("a b");
        expect(pages([p(t("a")), p(hard), p(), p(soft, t("b"))])).toBe("a - - b");
    });

    it("starts no page at the top of the document", () => {
        expect(pages([p(soft, t("a")), p(t("b"))])).toBe("a b");
    });

    it("leaves empty lines at the foot of a page on it", () => {
        expect(pages([p(t("a")), p(soft), p(), p(t("b"))])).toBe("a - - | b");
    });

    it("breaks around a table", () => {
        const table = (...cells: DocNode[]): DocNode => ({ type: "table", children: cells });
        expect(pages([p(t("a")), table(p(soft, t("b"))), p(t("c"))])).toBe("a | b c");
        expect(pages([table(p(t("a")), p(soft, t("b"))), p(t("c"))])).toBe("ab | c");
    });

    it("leaves a paragraph that starts a page by itself to the library", () => {
        expect(pages([p(t("a")), { ...p(soft, t("b")), pageBreakBefore: true }])).toBe("a b");
        expect(pages([p(t("a")), { ...p(soft, t("b")), styleName: "Chuong" }], A4, ["Chuong"])).toBe("a b");
    });

    it("breaks at a new section, but for a continuous one of the same page size", () => {
        const end = (sectionProps: DocNode["sectionProps"]) => ({ ...p(t("a")), sectionProps });
        expect(pages([end(A4), p(t("b"))])).toBe("a | b");
        expect(pages([end(A4), p(soft, t("b"))])).toBe("a | b");
        expect(pages([end(A4), p(t("b"))], { ...A4, type: "continuous" })).toBe("a b");
        expect(pages([end(A4), p(t("b"))], { ...WIDE, type: "continuous" })).toBe("a | b");
    });
});
