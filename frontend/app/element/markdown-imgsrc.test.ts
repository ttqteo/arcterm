// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { describe, expect, it } from "vitest";
import { imgSrcStep } from "./markdown-util";

// the src each <img> keeps after the Preview's raw + sanitize pass (markdown.tsx's rehypePlugins, schema trimmed to
// what decides an img's src)
function imgSrcs(md: string): (string | undefined)[] {
    const processor = unified()
        .use(remarkParse)
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeRaw)
        .use(rehypeSanitize, defaultSchema);
    const tree = processor.runSync(processor.parse(md));
    const srcs: (string | undefined)[] = [];
    visit(tree as any, "element", (node: any) => {
        if (node.tagName === "img") {
            srcs.push(node.properties?.src);
        }
    });
    return srcs;
}

describe("the Preview's sanitize pass", () => {
    it("drops an image's src whose scheme is not http(s): MarkdownImg gets src undefined", () => {
        expect(imgSrcs("![a](D:/shots/a.png)")).toEqual([undefined]);
        expect(imgSrcs("![a](file:///C:/a.png)")).toEqual([undefined]);
        expect(imgSrcs('<img alt="no src">')).toEqual([undefined]);
        expect(imgSrcs("![a](shots/a.png)")).toEqual(["shots/a.png"]);
    });
});

describe("imgSrcStep", () => {
    it("draws the placeholder for an img the sanitizer left without a src or srcset", () => {
        expect(imgSrcStep(undefined, undefined, true)).toBe("none");
        expect(imgSrcStep("", undefined, true)).toBe("none");
        expect(imgSrcStep(undefined, undefined, false)).toBe("none");
    });

    it("still resolves an img that has only a srcset", () => {
        expect(imgSrcStep(undefined, "a.png 1x, b.png 2x", true)).toBe("resolve");
    });

    it("keeps the other steps as they were", () => {
        expect(imgSrcStep("data:image/png;base64,AAAA", undefined, true)).toBe("data");
        expect(imgSrcStep("shots/a.png", undefined, false)).toBe("text");
        expect(imgSrcStep("shots/a.png", undefined, true)).toBe("resolve");
        expect(imgSrcStep("https://x.dev/a.png", undefined, true)).toBe("resolve");
    });
});
