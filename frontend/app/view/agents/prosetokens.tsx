// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A prose sentence's tokens as React elements, never an HTML string, so the word diff and the view share one
// model: a code token edited inside a sentence keeps its code styling. Adjacent tokens of one kind and one diff op
// draw as one element, so `wsh ask` is one code chip and a run of inserted words one tint. Math renders with KaTeX
// into its own node.

import { cn } from "@/util/util";
import katex from "katex";
// here rather than in one view, so every view that renders math gets the styles
import "katex/dist/katex.min.css";
import { Fragment, useLayoutEffect, useRef, type ReactNode } from "react";
import type { ProseToken, TokenKind } from "./docprose";

export type TokenOp = "same" | "insert" | "delete";

export interface OpToken {
    token: ProseToken;
    op: TokenOp;
    was?: string; // a link's target before the change (prosediff.ts WordChange)
}

// the diff tints: inserted words on diff-added, struck ones on diff-removed in the mid ink
export const INSERTED = "rounded-[2px] bg-diff-added/15 text-primary";
export const DELETED = "rounded-[2px] bg-diff-removed/10 text-ink-mid line-through decoration-diff-removed";

// the note beside something that changed without its words changing
export const CHANGE_NOTE = "text-[10.5px] text-diff-added";

const OP_CLASS: Record<TokenOp, string> = { same: "", insert: INSERTED, delete: DELETED };

// kinds a run of words can share one element in; math, images and placeholders are one token each
const MERGES = new Set<TokenKind>(["text", "em", "strong", "code", "ref", "cite", "link"]);

interface Run {
    kind: TokenKind;
    op: TokenOp;
    text: string;
    href?: string;
    display?: boolean;
    was?: string;
}

function runsOf(tokens: OpToken[]): Run[] {
    const runs: Run[] = [];
    for (const { token, op, was } of tokens) {
        const last = runs[runs.length - 1];
        if (
            last &&
            MERGES.has(token.kind) &&
            last.kind === token.kind &&
            last.op === op &&
            last.href === token.href &&
            last.was === was
        ) {
            last.text += token.text;
            continue;
        }
        runs.push({ kind: token.kind, op, text: token.text, href: token.href, display: token.display, was });
    }
    return runs;
}

// output "html": KaTeX's default also writes a hidden MathML copy, and WebKit's selection text reads both, one MathML
// part a line, so a Reply or a copy of `$+5$` gave "+\n5\n+5" (Chat, 2026-11-28). The formula's TeX is its label instead.
export function MathToken({ tex, display }: { tex: string; display?: boolean }) {
    const ref = useRef<HTMLSpanElement>(null);
    useLayoutEffect(() => {
        if (ref.current != null) {
            katex.render(tex, ref.current, { displayMode: !!display, throwOnError: false, output: "html" });
        }
    }, [tex, display]);
    return <span ref={ref} role="math" aria-label={tex} className={display ? "block overflow-x-auto" : undefined} />;
}

function Link(p: { href: string; onLink: (href: string) => void; children: ReactNode }) {
    return (
        <a
            href={p.href}
            title={p.href}
            onClick={(e) => {
                e.preventDefault();
                p.onLink(p.href);
            }}
            className="cursor-pointer text-accent-soft hover:underline"
        >
            {p.children}
        </a>
    );
}

function runBody(run: Run, text: string, onLink: (href: string) => void, image: (run: Run) => ReactNode): ReactNode {
    switch (run.kind) {
        case "em":
            return <em>{text}</em>;
        case "strong":
            return <strong className="font-semibold text-primary">{text}</strong>;
        case "code": {
            const code = <code className="font-mono text-[13px]">{text}</code>;
            return run.href != null ? (
                <Link href={run.href} onLink={onLink}>
                    {code}
                </Link>
            ) : (
                code
            );
        }
        case "ref":
        case "cite":
            return <span className={cn("font-mono text-[12.5px]", run.op === "same" && "text-muted")}>{text}</span>;
        case "link":
            return (
                <Link href={run.href ?? ""} onLink={onLink}>
                    {text}
                </Link>
            );
        case "math":
            return <MathToken tex={run.text} display={run.display} />;
        case "image":
            return image(run);
        case "placeholder":
            return <span className="italic text-muted">{text}</span>;
        default:
            return text;
    }
}

// Each run's trailing space sits outside its element, so a code chip or a tint ends at its last character; the
// space keeps the op's tint only between two words of one run.
export function ProseTokens({
    tokens,
    onLink,
    image,
}: {
    tokens: OpToken[];
    onLink: (href: string) => void;
    image: (alt: string, src: string) => ReactNode;
}) {
    const runs = runsOf(tokens);
    return (
        <>
            {runs.map((run, i) => {
                const text = run.text.trimEnd();
                const space = run.text.slice(text.length);
                const body = runBody(run, text, onLink, (r) => image(r.text, r.href ?? ""));
                const next = runs[i + 1];
                // a struck word followed straight by its replacement reads as one word without a gap
                const gap = space === "" && run.op === "delete" && next?.op === "insert" ? " " : space;
                return (
                    <Fragment key={i}>
                        {run.op === "same" ? body : <span className={OP_CLASS[run.op]}>{body}</span>}
                        {run.was != null ? (
                            <span
                                data-link-changed
                                title={`Was: ${run.was}\nNow: ${run.href ?? ""}`}
                                className={cn("ml-[5px] select-none", CHANGE_NOTE)}
                            >
                                link changed
                            </span>
                        ) : null}
                        {gap}
                    </Fragment>
                );
            })}
        </>
    );
}
