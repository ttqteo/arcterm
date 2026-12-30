// frontend/app/view/code/codeclassify.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: decide how an opened file should be presented, from its stat and (as a backstop) its
// decoded content. Keeps the size and binary gates out of the store's IO path.

import { isLedgerPath } from "@/app/view/research/ledgerpath";

export const MAX_VIEW_BYTES = 2 * 1024 * 1024;

// the reason a git-only affordance gives for being disabled in a plain directory. The Code store keeps its own
// copy of these three strings; the terminal peek reads them here, so it never imports the store
export const NOT_TRACKED = "Not a git repository — no change tracking";

// why a committed copy cannot be shown, worded the same in the Code surface and the terminal peek
export const HEAD_BINARY = "The committed copy is a binary blob.";
export const HEAD_TOOLARGE = "The committed copy is larger than the 2 MB view limit.";

// READMEs and other prose read as documents; the viewer renders them with the app's markdown
// component. Extension-only: the backend maps unknown extensions to an empty mimetype (how Go and
// Rust files pass the text gate), so MIME would misclassify .md reliably.
const MARKDOWN_EXT = /\.(?:md|markdown)$/i;

export function isMarkdownPath(rel: string): boolean {
    return MARKDOWN_EXT.test(rel);
}

// a web page (an exported slide deck, a report) previews as the page itself, served from its folder so its
// relative images and styles load; Source stays one toggle away
const HTML_EXT = /\.html?$/i;

export function isHtmlPath(rel: string): boolean {
    return HTML_EXT.test(rel);
}

// application/* types that are really text, as the backend's table (pkg/util/fileutil/mimetypes.go) names them.
// Anything else outside text/* and the +json / +xml types is binary. A listed type can still hold a binary file (a
// DER .crt): hasNulByte catches it after the read.
const TEXTISH_MIME = new Set([
    "application/json",
    "application/javascript",
    "application/xml",
    "application/x-sh",
    "application/x-yaml",
    "application/yaml",
    "application/toml",
    "application/x-latex",
    "application/x-tex",
    "application/sql",
    "application/x-php",
    "application/x-ruby", // .rb and .erb
    "application/graphql",
    "application/liquid",
    "application/xml-dtd",
    "application/x-pem-file",
    "application/x-x509-ca-cert",
    "application/x-freemind", // .mm: a FreeMind map is XML, and Objective-C++ shares the extension
]);

// a type built on JSON or XML says so in its suffix (RFC 6839): .geojson, .webmanifest, .xsl, .xhtml
const TEXT_SUFFIX = /\+(?:json|xml)$/;

// the images WebView2 and WKWebView both draw in an <img>; a .tiff or .heic stays binary
const IMAGE_MIME = new Set([
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
    "image/bmp",
    "image/svg+xml",
    "image/x-icon",
    "image/vnd.microsoft.icon",
]);

// an image streams too, but the webview decodes it whole into memory: past this it shows as too large
export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;

const DECK_MIME = new Set([
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
]);

const WORD_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// pdf, image, pptx and docx are their own classes: their viewers stream them from /wave/stream-file, so they never meet
// the text size gate. An Office file has no size gate here: its view checks its own limit (officefile.ts).
export type FileClass = "text" | "binary" | "toolarge" | "pdf" | "image" | "pptx" | "docx";

// an empty mimetype means the backend did not recognize the extension — Go, Rust and most config
// files land there, so empty must be viewable or the surface would call this repo binary.
// The MIME is checked before the size: a large font or archive is binary, and "too large" would wrongly suggest a
// bigger limit would open it (the fork's 19e16133d). Only a text-like file can be too large for the text view.
export function classifyFile(size: number, mimeType: string): FileClass {
    const m = (mimeType ?? "").split(";")[0].trim().toLowerCase();
    if (m === "application/pdf") {
        return "pdf";
    }
    if (DECK_MIME.has(m)) {
        return "pptx";
    }
    if (m === WORD_MIME) {
        return "docx";
    }
    if (IMAGE_MIME.has(m)) {
        return size > MAX_IMAGE_BYTES ? "toolarge" : "image";
    }
    if (m === "" || m.startsWith("text/") || TEXTISH_MIME.has(m) || TEXT_SUFFIX.test(m)) {
        return size > MAX_VIEW_BYTES ? "toolarge" : "text";
    }
    return "binary";
}

const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;

// by name alone, for a message about a file that was never opened (the terminal peek's "Image — open it in Code")
export function isImagePath(path: string): boolean {
    return IMAGE_EXT.test(path);
}

const NUL_SCAN_CHARS = 8192;

// backstop for a wrong or absent mimetype: real source text contains no NUL.
export function hasNulByte(text: string): boolean {
    return text.slice(0, NUL_SCAN_CHARS).includes("\u0000");
}

// Monaco ships no LaTeX or BibTeX language; latexlang.ts registers both. The name is passed explicitly rather than
// left to extension inference because Monaco's Apex language also claims .cls (and the backend maps .cls to Apex).
const LATEX_EXT = /\.(?:tex|sty|cls|ltx|latex)$/i;
const BIB_EXT = /\.bib$/i;

// File names Monaco infers no language for, matched on the base name, each lent the closest language Monaco has.
// It has no dotenv, TOML or ignore-file language: ini reads their `# comment`, `[section]` and `key = value` lines.
// Comments in .jsonc (and tsconfig.json) are allowed for every JSON file in monaco-env.ts.
const NAME_LANGUAGES: [RegExp, string][] = [
    [/^\.env(?:\..+)?$|.\.env$/i, "ini"],
    [/\.(?:toml|conf|cfg)$|^\.npmrc$/i, "ini"],
    [/^\.(?:git|docker|npm|prettier|eslint)ignore$|^CODEOWNERS$/i, "ini"],
    [/\.(?:jsonc|json5)$/i, "json"],
    // jsonllang.ts: one JSON value per line, coloured like JSON with no "End of file expected" on every later line
    [/\.(?:jsonl|ndjson)$/i, "jsonl"],
    [/^(?:Dockerfile|Containerfile)(?:\..+)?$/i, "dockerfile"],
    [/\.(?:zsh|ksh)$|^\.(?:bashrc|bash_profile|bash_aliases|zshrc|zprofile|zshenv|profile|envrc)$/i, "shell"],
];

export function languageForPath(path: string): string | undefined {
    if (LATEX_EXT.test(path)) {
        return "latex";
    }
    if (BIB_EXT.test(path)) {
        return "bibtex";
    }
    const name = path.split(/[\\/]/).pop() ?? "";
    return NAME_LANGUAGES.find(([re]) => re.test(name))?.[1];
}

// The files whose Preview draws something other than their text: a document, a web page, a project's experiment ledger.
// The one test every place that offers a Preview asks. A .tex file is not one: it has a Preview only when it has prose.
export function hasPreview(path: string): boolean {
    return isMarkdownPath(path) || isHtmlPath(path) || isLedgerPath(path);
}

// the files that read as a document: a Preview and, with a built PDF, a PDF mode
export function isTexPath(path: string): boolean {
    return /\.tex$/i.test(path);
}

export type ViewMode = "preview" | "source" | "diff" | "pdf";

// `previewable` false: a .tex file with no title, heading or prose (a macros file, numbers.tex) has nothing for
// Preview to draw, so it offers none and opens on Source
export function viewModesFor(path: string, hasPdf: boolean, previewable = true): ViewMode[] {
    if (hasPreview(path)) {
        return ["preview", "source", "diff"];
    }
    if (isTexPath(path)) {
        const modes: ViewMode[] = previewable ? ["preview", "source", "diff"] : ["source", "diff"];
        return hasPdf ? [...modes, "pdf"] : modes;
    }
    return ["source", "diff"];
}

// The mode atom is one for every file, so a mode this file does not offer (PDF chosen on a .tex, then a .go opened)
// reads as its Preview, else its Source.
export function resolveViewMode(path: string, mode: ViewMode, hasPdf: boolean, previewable = true): ViewMode {
    const modes = viewModesFor(path, hasPdf, previewable);
    if (modes.includes(mode)) {
        return mode;
    }
    return modes.includes("preview") ? "preview" : "source";
}

// the 1-based line a character offset sits on, clamped to the text
export function lineAtOffset(text: string, offset: number): number {
    const end = Math.min(Math.max(offset, 0), text.length);
    let line = 1;
    for (let i = 0; i < end; i++) {
        if (text.charCodeAt(i) === 10) {
            line++;
        }
    }
    return line;
}
