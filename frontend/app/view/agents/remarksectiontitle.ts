// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Marks the blocks of a long reply that start a section with `data-md-section`, so the reply draws space above each, as
// Claude Desktop sets a reply's sections apart (tailwindsetup.css `.agent-md > [data-md-section]`). A section starts at
// a heading `#` to `####`, or at a top-level paragraph whose first line is one bold span, a colon after it allowed
// (`**Checks**`, `**Done:**`, `**Done**:`): agents write their titles as bold lines far more often than as headings. The
// first line of the bold one may have the text under it after a line break, which Chat draws as a line of its own. A
// bold line in a list item or a quote is no title, and neither is a paragraph with bold and plain words on one line.
// The first block of a reply is never marked: nothing above it to stand apart from.

import type { Heading, Paragraph, PhrasingContent, Root, RootContent } from "mdast";
import type { Plugin } from "unified";

/** True when the top-level block at `i` starts a section past the reply's first block. */
export function startsSection(blocks: RootContent[], i: number): boolean {
    if (i === 0) {
        return false;
    }
    const block = blocks[i];
    if (block?.type === "heading") {
        return (block as Heading).depth <= 4;
    }
    return block?.type === "paragraph" && boldFirstLine((block as Paragraph).children);
}

// one bold span, then on the same line nothing but a colon and spaces
function boldFirstLine(inline: PhrasingContent[]): boolean {
    if (inline[0]?.type !== "strong") {
        return false;
    }
    let line = "";
    for (const node of inline.slice(1)) {
        if (node.type === "break") {
            break;
        }
        if (node.type !== "text") {
            return false;
        }
        const nl = node.value.indexOf("\n");
        line += nl < 0 ? node.value : node.value.slice(0, nl);
        if (nl >= 0) {
            break;
        }
    }
    return /^\s*:?\s*$/.test(line);
}

const remarkSectionTitle: Plugin<[], Root> = function () {
    return (tree: Root) => {
        tree.children.forEach((block, i) => {
            if (startsSection(tree.children, i)) {
                block.data = {
                    ...block.data,
                    hProperties: { ...block.data?.hProperties, "data-md-section": "" },
                };
            }
        });
    };
};

export default remarkSectionTitle;
