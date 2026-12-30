// frontend/app/view/code/codeclassify.test.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    classifyFile,
    hasNulByte,
    hasPreview,
    HEAD_BINARY,
    HEAD_TOOLARGE,
    isHtmlPath,
    isImagePath,
    isMarkdownPath,
    languageForPath,
    lineAtOffset,
    MAX_IMAGE_BYTES,
    MAX_VIEW_BYTES,
    NOT_TRACKED,
    resolveViewMode,
    viewModesFor,
} from "./codeclassify";

describe("classifyFile", () => {
    it("treats an unrecognized (empty) mimetype as text, because Go and Rust land there", () => {
        expect(classifyFile(1000, "")).toBe("text");
    });

    it("accepts any text/* type", () => {
        expect(classifyFile(1000, "text/x-python")).toBe("text");
    });

    it("accepts the application/* types that are really text", () => {
        expect(classifyFile(1000, "application/json")).toBe("text");
        expect(classifyFile(1000, "application/javascript")).toBe("text");
    });

    it("reads as text the source files the backend's MIME table calls application/* (.sql, .php, .rb, .graphql…)", () => {
        for (const m of [
            "application/sql",
            "application/x-php",
            "application/x-ruby",
            "application/graphql",
            "application/liquid",
            "application/xml-dtd",
            "application/x-pem-file",
            "application/x-freemind", // the table's answer for .mm, which is Objective-C++ here
        ]) {
            expect(classifyFile(1000, m), m).toBe("text");
        }
    });

    it("reads any +json or +xml type as text, except an image the webview draws", () => {
        expect(classifyFile(1000, "application/geo+json")).toBe("text");
        expect(classifyFile(1000, "application/manifest+json")).toBe("text");
        expect(classifyFile(1000, "application/xslt+xml")).toBe("text");
        expect(classifyFile(1000, "image/svg+xml")).toBe("image");
        expect(classifyFile(MAX_VIEW_BYTES + 1, "application/geo+json")).toBe("toolarge");
    });

    it("keeps an Excel sheet and a SQLite database binary", () => {
        const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        expect(classifyFile(1000, xlsx)).toBe("binary");
        expect(classifyFile(1000, "application/vnd.sqlite3")).toBe("binary");
        expect(classifyFile(1000, "application/geopackage+sqlite3")).toBe("binary");
    });

    it("ignores a charset parameter on the mimetype", () => {
        expect(classifyFile(1000, "text/plain; charset=utf-8")).toBe("text");
    });

    it("calls a real binary type binary", () => {
        expect(classifyFile(1000, "image/tiff")).toBe("binary");
        expect(classifyFile(1000, "application/octet-stream")).toBe("binary");
    });

    it("lets the size gate win over a text mimetype", () => {
        expect(classifyFile(MAX_VIEW_BYTES + 1, "text/plain")).toBe("toolarge");
    });

    it("admits a file exactly at the cap", () => {
        expect(classifyFile(MAX_VIEW_BYTES, "text/plain")).toBe("text");
    });
});

describe("hasNulByte", () => {
    it("is false for ordinary source text", () => {
        expect(hasNulByte("package main\n\nfunc main() {}\n")).toBe(false);
    });

    it("is true when a NUL appears in the scanned head", () => {
        expect(hasNulByte("abc\u0000def")).toBe(true);
    });

    it("does not scan past the head window", () => {
        expect(hasNulByte("a".repeat(9000) + "\u0000")).toBe(false);
    });
});

describe("isMarkdownPath", () => {
    it("accepts .md and .markdown, case-insensitively, at any depth", () => {
        expect(isMarkdownPath("README.md")).toBe(true);
        expect(isMarkdownPath("docs/guide.markdown")).toBe(true);
        expect(isMarkdownPath("CHANGELOG.MD")).toBe(true);
        expect(isMarkdownPath("frontend/app/view/code/readme.md")).toBe(true);
    });

    it("rejects extensions that merely contain md", () => {
        expect(isMarkdownPath("file.md5")).toBe(false);
        expect(isMarkdownPath("file.mds")).toBe(false);
        expect(isMarkdownPath("foo.md.txt")).toBe(false);
        expect(isMarkdownPath("src/main.ts")).toBe(false);
        expect(isMarkdownPath("Makefile")).toBe(false);
    });
});

describe("classifyFile and images", () => {
    it("calls an image the webview draws image, past the text cap too: it is streamed, never read as text", () => {
        expect(classifyFile(1000, "image/png")).toBe("image");
        expect(classifyFile(1000, "image/jpeg")).toBe("image");
        expect(classifyFile(1000, "image/svg+xml")).toBe("image");
        expect(classifyFile(MAX_VIEW_BYTES * 5, "image/webp")).toBe("image");
    });

    it("calls an image too large past the image cap, which the webview would decode whole", () => {
        expect(classifyFile(MAX_IMAGE_BYTES, "image/png")).toBe("image");
        expect(classifyFile(MAX_IMAGE_BYTES + 1, "image/png")).toBe("toolarge");
    });
});

describe("classifyFile: the MIME is checked before the size (the fork's 19e16133d)", () => {
    it("calls a large font or archive binary, not too large: a bigger limit would not open it", () => {
        expect(classifyFile(MAX_VIEW_BYTES + 1, "font/woff2")).toBe("binary");
        expect(classifyFile(MAX_VIEW_BYTES * 20, "application/zip")).toBe("binary");
    });

    it("still calls a large text file too large", () => {
        expect(classifyFile(MAX_VIEW_BYTES + 1, "")).toBe("toolarge");
        expect(classifyFile(MAX_VIEW_BYTES + 1, "application/json")).toBe("toolarge");
    });
});

describe("isImagePath", () => {
    it("accepts the viewable image extensions, case-insensitively", () => {
        for (const p of ["a.png", "a/b.JPG", "x.jpeg", "x.gif", "x.webp", "x.svg", "x.bmp", "x.ico", "x.avif"]) {
            expect(isImagePath(p)).toBe(true);
        }
    });

    it("rejects other files", () => {
        expect(isImagePath("a.png.txt")).toBe(false);
        expect(isImagePath("png")).toBe(false);
        expect(isImagePath("a.woff2")).toBe(false);
    });
});

describe("the wording the Code surface and the terminal peek share", () => {
    it("keeps the strings the Code store already shows", () => {
        expect(NOT_TRACKED).toBe("Not a git repository — no change tracking");
        expect(HEAD_BINARY).toBe("The committed copy is a binary blob.");
        expect(HEAD_TOOLARGE).toBe("The committed copy is larger than the 2 MB view limit.");
    });
});

describe("classifyFile and PDFs", () => {
    it("calls a PDF pdf, whatever its size: it is streamed, never read whole", () => {
        expect(classifyFile(1000, "application/pdf")).toBe("pdf");
        expect(classifyFile(MAX_VIEW_BYTES * 10, "application/pdf")).toBe("pdf");
    });

    it("reads .latex and .tex mimetypes as text", () => {
        expect(classifyFile(1000, "application/x-latex")).toBe("text");
        expect(classifyFile(1000, "text/x-tex")).toBe("text");
    });
});

describe("classifyFile and decks", () => {
    const pptx = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    const ppsx = "application/vnd.openxmlformats-officedocument.presentationml.slideshow";

    it("calls a .pptx or .ppsx pptx at any size: the view checks its own limit", () => {
        expect(classifyFile(1000, pptx)).toBe("pptx");
        expect(classifyFile(1000, ppsx)).toBe("pptx");
        expect(classifyFile(500 * 1024 * 1024, pptx)).toBe("pptx");
    });

    it("keeps the old .ppt binary", () => {
        expect(classifyFile(1000, "application/vnd.ms-powerpoint")).toBe("binary");
    });
});

describe("classifyFile and Word documents", () => {
    it("calls a .docx docx at any size: the view checks its own limit", () => {
        const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        expect(classifyFile(1000, docx)).toBe("docx");
        expect(classifyFile(500 * 1024 * 1024, docx)).toBe("docx");
    });

    it("keeps the old .doc and a file with macros binary", () => {
        expect(classifyFile(1000, "application/msword")).toBe("binary");
        expect(classifyFile(1000, "application/vnd.ms-word.document.macroEnabled.12")).toBe("binary");
    });
});

describe("languageForPath", () => {
    it("names latex for the LaTeX family, .cls included (the backend calls it Apex)", () => {
        for (const p of ["main.tex", "acmart.cls", "x.sty", "a.ltx", "b.latex", "PAPER/Main.TEX"]) {
            expect(languageForPath(p)).toBe("latex");
        }
    });

    it("names bibtex for .bib", () => {
        expect(languageForPath("base.bib")).toBe("bibtex");
    });

    it("names jsonl for JSON Lines, which Monaco has no language for", () => {
        for (const p of ["audit_guard_partial.jsonl", "C:\\x\\events.NDJSON"]) {
            expect(languageForPath(p)).toBe("jsonl");
        }
    });

    it("leaves every other file to Monaco's own inference", () => {
        expect(languageForPath("main.go")).toBeUndefined();
        expect(languageForPath("notes.md")).toBeUndefined();
        expect(languageForPath("texfile.txt")).toBeUndefined();
        expect(languageForPath("src/environment.ts")).toBeUndefined();
        expect(languageForPath("tsconfig.json")).toBeUndefined();
        expect(languageForPath("config.yaml")).toBeUndefined();
        expect(languageForPath("Makefile")).toBeUndefined();
    });

    it("lends a language to the config files Monaco does not recognize", () => {
        const cases: [string, string][] = [
            [".env", "ini"],
            ["web/.env.example", "ini"],
            ["C:\\repo\\.env.local", "ini"],
            ["deploy/prod.env", "ini"],
            ["/x/.ENV", "ini"],
            ["src-tauri/Cargo.toml", "ini"],
            ["deploy/nginx.conf", "ini"],
            ["setup.cfg", "ini"],
            [".npmrc", "ini"],
            [".gitignore", "ini"],
            ["C:\\repo\\.dockerignore", "ini"],
            [".github/CODEOWNERS", "ini"],
            [".vscode/settings.jsonc", "json"],
            ["data.json5", "json"],
            ["Dockerfile.dev", "dockerfile"],
            ["deploy/Containerfile", "dockerfile"],
            ["install.zsh", "shell"],
            ["~/.zshrc", "shell"],
            [".bash_profile", "shell"],
            [".envrc", "shell"],
        ];
        for (const [p, lang] of cases) {
            expect(languageForPath(p), p).toBe(lang);
        }
    });
});

describe("isHtmlPath", () => {
    it("matches .html and .htm, any case", () => {
        expect(isHtmlPath("slides/slide.html")).toBe(true);
        expect(isHtmlPath("INDEX.HTM")).toBe(true);
    });

    it("rejects names that only contain html", () => {
        expect(isHtmlPath("page.html.txt")).toBe(false);
        expect(isHtmlPath("page.xhtml5")).toBe(false);
        expect(isHtmlPath("htmlfile")).toBe(false);
    });
});

describe("viewModesFor", () => {
    it("offers preview to markdown and .tex, pdf only to a .tex with a built PDF", () => {
        expect(viewModesFor("README.md", false)).toEqual(["preview", "source", "diff"]);
        expect(viewModesFor("main.tex", false)).toEqual(["preview", "source", "diff"]);
        expect(viewModesFor("main.tex", true)).toEqual(["preview", "source", "diff", "pdf"]);
    });

    it("offers preview to an HTML page", () => {
        expect(viewModesFor("slides/slide.html", false)).toEqual(["preview", "source", "diff"]);
        expect(viewModesFor("index.htm", true)).toEqual(["preview", "source", "diff"]);
    });

    it("offers source and diff to any other text file, PDF or not", () => {
        expect(viewModesFor("main.go", false)).toEqual(["source", "diff"]);
        expect(viewModesFor("main.go", true)).toEqual(["source", "diff"]);
        expect(viewModesFor("acmart.cls", true)).toEqual(["source", "diff"]);
    });
});

describe("resolveViewMode", () => {
    it("keeps a mode the file offers", () => {
        expect(resolveViewMode("main.tex", "pdf", true)).toBe("pdf");
        expect(resolveViewMode("main.go", "diff", false)).toBe("diff");
    });

    it("falls back to preview where there is one, else source", () => {
        expect(resolveViewMode("main.tex", "pdf", false)).toBe("preview");
        expect(resolveViewMode("main.go", "pdf", false)).toBe("source");
        expect(resolveViewMode("main.go", "preview", false)).toBe("source");
    });
});

describe("lineAtOffset", () => {
    it("counts lines from 1", () => {
        const text = "ab\ncd\n\nef";
        expect(lineAtOffset(text, 0)).toBe(1);
        expect(lineAtOffset(text, 2)).toBe(1);
        expect(lineAtOffset(text, 3)).toBe(2);
        expect(lineAtOffset(text, 7)).toBe(4);
    });

    it("clamps an offset past the end to the last line", () => {
        expect(lineAtOffset("a\nb", 99)).toBe(2);
    });
});

describe("view modes for a file with nothing to preview", () => {
    it("drops Preview, so the file opens on Source", () => {
        expect(viewModesFor("numbers.tex", true, false)).toEqual(["source", "diff", "pdf"]);
        expect(resolveViewMode("numbers.tex", "preview", false, false)).toBe("source");
    });

    it("keeps Preview when there is something to read", () => {
        expect(resolveViewMode("main.tex", "preview", false, true)).toBe("preview");
    });
});

describe("a ledger's views", () => {
    it("has a Preview, as a web page does, while a .yaml of another name is plain Source", () => {
        expect(viewModesFor(".arc/research.yaml", false)).toEqual(["preview", "source", "diff"]);
        expect(viewModesFor("C:\\repo\\.arc\\research.yaml", false)).toEqual(["preview", "source", "diff"]);
        expect(viewModesFor("research.yaml", false)).toEqual(["source", "diff"]);
        expect(viewModesFor(".arc/other.yaml", false)).toEqual(["source", "diff"]);
        expect(resolveViewMode("docs/research.yaml", "preview", false)).toBe("source");
        expect(hasPreview(".arc/research.yaml")).toBe(true);
        expect(hasPreview("paper.tex")).toBe(false);
    });
});
