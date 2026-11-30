// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { linkHost, parseWebFetch, parseWebSearch } from "./webresult";

const links = (l: { title?: string; url: string }[]) => `Links: ${JSON.stringify(l)}`;

describe("parseWebSearch", () => {
    it("reads the links and the answer, dropping the query line and the reminder", () => {
        const body = [
            'Web search results for query: "meta harness arxiv"',
            "",
            links([
                { title: "arxiv.org", url: "https://arxiv.org/abs/2603.28052" },
                { title: "Meta-Harness", url: "https://huggingface.co/papers/2603.28052" },
            ]),
            "",
            "The paper is **Meta-Harness**.",
            "",
            "- one finding",
            "",
            "",
            "REMINDER: You MUST include the sources above in your response to the user using markdown hyperlinks.",
        ].join("\n");
        expect(parseWebSearch(body)).toEqual({
            links: [
                { title: "arxiv.org", url: "https://arxiv.org/abs/2603.28052" },
                { title: "Meta-Harness", url: "https://huggingface.co/papers/2603.28052" },
            ],
            text: "The paper is **Meta-Harness**.\n\n- one finding",
        });
    });

    it("joins the links of several searches once each, and names an untitled link by its host", () => {
        const body = [
            links([{ title: "A", url: "https://a.dev/x" }]),
            links([{ url: "https://www.b.dev/y" }, { title: "A again", url: "https://a.dev/x" }]),
        ].join("\n");
        expect(parseWebSearch(body).links).toEqual([
            { title: "A", url: "https://a.dev/x" },
            { title: "b.dev", url: "https://www.b.dev/y" },
        ]);
    });

    it("keeps a Links line that is not JSON out of the links, and a body with none is its answer alone", () => {
        expect(parseWebSearch("Links: [not json]\nno results").links).toEqual([]);
        expect(parseWebSearch("No results found.")).toEqual({ links: [], text: "No results found." });
    });
});

describe("parseWebFetch", () => {
    it("is the answer, trimmed", () => {
        expect(parseWebFetch("\n**Title:** X\n\n\n\nbody\n")).toEqual({ links: [], text: "**Title:** X\n\nbody" });
    });
});

describe("linkHost", () => {
    it("is the host without www, or the text when it is no url", () => {
        expect(linkHost("https://www.example.com/a?b")).toBe("example.com");
        expect(linkHost("not a url")).toBe("not a url");
    });
});
