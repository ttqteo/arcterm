// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Tests card of the Final stage pane: what a step's test output came to, drawn above the output itself. Counts of
// what passed, failed and was skipped, then a row per failure with its name, its place and its message. The parse is
// testoutput.ts's; this only draws it. Output that does not parse as test output gets no card (OutputTestCard).

import { cn } from "@/util/util";
import { useMemo, useState } from "react";
import { failureLabel, parseTestOutput, type TestSummary } from "./testoutput";

// failures the card lists before its "N more", and lines of a failure's message before it is cut
const SHOWN_FAILURES = 5;
const MESSAGE_LINES = 6;

const RUNNER_LABEL: Record<TestSummary["runner"], string> = {
    go: "go test",
    vitest: "vitest",
    "final-verify": "final-verify",
};

function Count({ n, word, tone }: { n: number; word: string; tone: string }) {
    return <span className={n > 0 ? tone : "text-muted"}>{`${n} ${word}`}</span>;
}

function FailureRow({
    runner,
    failure,
    expanded,
}: {
    runner: TestSummary["runner"];
    failure: TestSummary["failures"][number];
    expanded: boolean;
}) {
    const label = failureLabel(runner, failure);
    return (
        <div data-test-failure className="flex flex-col gap-[3px] px-3 py-1.5">
            {/* the name takes the width; the place yields, cut from its left so a line number stays */}
            <div className="flex min-w-0 items-baseline gap-2.5">
                <span className="flex-none text-[10.5px] font-semibold text-error">FAIL</span>
                <span
                    data-test-name
                    title={label.name}
                    className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-ink-hi"
                >
                    {label.name}
                </span>
                {label.where ? (
                    <span
                        data-test-where
                        dir="rtl"
                        title={label.whereFull}
                        className="min-w-0 max-w-[40%] truncate text-left text-[10.5px] text-muted"
                    >
                        <bdi dir="ltr">{label.where}</bdi>
                    </span>
                ) : null}
            </div>
            {failure.message ? (
                <div
                    data-test-message
                    className={cn(
                        "whitespace-pre-wrap break-words font-mono text-[10.5px] leading-[1.55] text-secondary",
                        !expanded && "line-clamp-6"
                    )}
                >
                    {failure.message}
                </div>
            ) : null}
        </div>
    );
}

// Collapsed, the card lists the first failures with their messages cut to a few lines; "N more" opens every failure
// with its whole message.
export function TestCard({ summary }: { summary: TestSummary }) {
    const [expanded, setExpanded] = useState(false);
    const { failures } = summary;
    const hidden = Math.max(0, failures.length - SHOWN_FAILURES);
    const cutMessage = failures.slice(0, SHOWN_FAILURES).some((f) => f.message.split("\n").length > MESSAGE_LINES);
    const shown = expanded ? failures : failures.slice(0, SHOWN_FAILURES);
    return (
        <div
            data-test-card={summary.runner}
            className="flex flex-none flex-col overflow-hidden rounded-[8px] border border-edge-mid bg-surface-raised"
        >
            <div
                className={cn(
                    "flex items-center gap-2.5 px-3 py-[7px]",
                    failures.length > 0 && "border-b border-edge-faint"
                )}
            >
                <span className="text-[12px] font-semibold text-ink-hi">Tests</span>
                <span className="text-[10.5px] text-muted">{RUNNER_LABEL[summary.runner]}</span>
                <span className="flex-1" />
                <span data-test-counts className="flex items-center gap-2 text-[11px] font-medium tabular-nums">
                    {summary.unit === "package" ? <span className="text-muted">packages</span> : null}
                    <Count n={summary.pass} word="passed" tone="text-success" />
                    <Count n={summary.fail} word="failed" tone="text-error" />
                    {summary.skip > 0 ? <Count n={summary.skip} word="skipped" tone="text-muted" /> : null}
                </span>
            </div>
            {failures.length > 0 ? (
                <div className="sc flex max-h-[260px] flex-col overflow-y-auto">
                    {shown.map((f, i) => (
                        <FailureRow key={i} runner={summary.runner} failure={f} expanded={expanded} />
                    ))}
                    {hidden > 0 || cutMessage ? (
                        <button
                            type="button"
                            data-test-more
                            aria-expanded={expanded}
                            onClick={() => setExpanded(!expanded)}
                            className="cursor-pointer self-start px-3 py-1.5 text-[10.5px] font-semibold text-accent-soft hover:text-accent"
                        >
                            {expanded ? "show less" : hidden > 0 ? `${hidden} more` : "whole messages"}
                        </button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

// The card for an output, or nothing when the output is not test output (or a run that counted nothing).
export function OutputTestCard({ output }: { output: string }) {
    const summary = useMemo(() => parseTestOutput(output), [output]);
    if (summary == null || summary.pass + summary.fail + summary.skip + summary.failures.length === 0) {
        return null;
    }
    return <TestCard summary={summary} />;
}
