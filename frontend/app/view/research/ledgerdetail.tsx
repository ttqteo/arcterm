// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// One experiment. The host keys it by the row, so what is opened here closes when another is selected.

import { PaneReveal } from "@/app/element/panereveal";
import { cn } from "@/util/util";
import { Check, Clock, Minus, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { WarningLine } from "./ledgerlist";
import {
    absPath,
    entryErrors,
    entryLines,
    foldText,
    passageBlocks,
    resultLabel,
    ruleHeading,
    ruleVersions,
    showsQuotes,
    textBlocks,
    type RuleCheck,
} from "./ledgermodel";
import type { OpenLedgerFile } from "./ledgerpath";
import { PaperSentences } from "./papersentences";

const LINK =
    "cursor-pointer rounded-[4px] text-left text-[12px] text-accent hover:text-accenthover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const LABEL = "text-[12px] text-muted";

function TextLink({ children, onClick, ...hooks }: { children: ReactNode; onClick: () => void }) {
    return (
        <button type="button" {...hooks} onClick={onClick} className={LINK}>
            {children}
        </button>
    );
}

// the text as written, in the reading face; a table's lines keep their columns and scroll on their own
function Prose({ text }: { text: string }) {
    return textBlocks(text).map((block, i) =>
        block.table ? (
            <pre key={i} className="m-0 max-w-full overflow-x-auto font-mono text-[12px] leading-[1.5]">
                {block.text}
            </pre>
        ) : (
            <div key={i} className="leading-[1.55] whitespace-pre-wrap">
                {block.text}
            </div>
        )
    );
}

function FoldedProse({ text }: { text: string }) {
    const [open, setOpen] = useState(false);
    const { head, tail } = foldText(text);
    return (
        <div className="flex flex-col items-start gap-[4px]">
            <div className="w-full min-w-0">
                <Prose text={head} />
                {tail != null && (
                    <PaneReveal open={open}>
                        <Prose text={tail} />
                    </PaneReveal>
                )}
            </div>
            {tail != null && (
                <TextLink data-ledger-conclusion-toggle="" onClick={() => setOpen(!open)}>
                    {open ? "Show less" : "Show all"}
                </TextLink>
            )}
        </div>
    );
}

type PassageProps = { root: string; passages: ResearchPassage[]; folds?: boolean; onOpenFile: OpenLedgerFile };

function Passages({ root, passages, folds, onOpenFile }: PassageProps) {
    return passages.map((p, i) => (
        <div key={i} className="flex min-w-0 flex-col items-start gap-[4px]">
            <div className="flex flex-wrap items-baseline gap-x-[10px]">
                <span className={LABEL}>{p.where}</span>
                {p.file && !p.error && (
                    <TextLink onClick={() => onOpenFile(absPath(root, p.file), p.line || undefined)}>
                        Open in file
                    </TextLink>
                )}
            </div>
            {p.error ? (
                <WarningLine>{p.error}</WarningLine>
            ) : (
                <div className="w-full min-w-0 text-[13px] text-secondary">
                    {folds ? <FoldedProse text={p.text} /> : <Prose text={p.text} />}
                </div>
            )}
        </div>
    ));
}

const RESULT_PILL: Record<string, { icon: LucideIcon; className: string }> = {
    met: { icon: Check, className: "bg-success/15 text-success-soft" },
    not_met: { icon: X, className: "bg-errorbg text-error-soft" },
    described: { icon: Minus, className: "bg-pill text-secondary" },
    pending: { icon: Clock, className: "bg-pill text-muted" },
};

function ResultPill({ result }: { result: string }) {
    const { icon: Icon, className } = RESULT_PILL[result] ?? {
        icon: TriangleAlert,
        className: "bg-askingbg text-warning-soft",
    };
    return (
        <span
            className={cn(
                "inline-flex min-h-[20px] items-center gap-[4px] rounded-full px-[7px] text-[11.5px]",
                className
            )}
        >
            <Icon size={11} aria-hidden="true" className="flex-none" />
            {resultLabel(result).text}
        </span>
    );
}

const CHECK_MARK: Record<RuleCheck, { icon?: LucideIcon; className: string }> = {
    unchanged: { icon: Check, className: "text-success" },
    changed: { icon: TriangleAlert, className: "text-warning-soft" },
    unknown: { icon: TriangleAlert, className: "text-warning-soft" },
    unsigned: { className: "text-muted" },
    draft: { className: "text-muted" },
};

const COLUMNS = "grid gap-x-[18px] gap-y-[8px] @max-[480px]:grid-cols-1";
const THREE = "grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1.05fr)]";
const TWO = "grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]";

type QuestionRowProps = {
    question: ResearchQuestion;
    number: number | null;
    heading: string | null;
    experiment: ResearchExperiment;
    root: string;
    onOpenFile: OpenLedgerFile;
};

function QuestionRow({ question, number, heading, experiment, root, onOpenFile }: QuestionRowProps) {
    const [open, setOpen] = useState(false);
    // the columns' headings are gone when the cells stack, so each cell names itself then
    const stacked = cn(LABEL, "hidden @max-[480px]:block");
    return (
        <div
            data-ledger-question
            data-ledger-result={question.result}
            className="flex flex-col gap-[8px] border-t border-border py-[11px]"
        >
            <div className={cn(COLUMNS, heading ? THREE : TWO)}>
                <div className="flex min-w-0 flex-col gap-[2px]">
                    {number != null && <span className={LABEL}>Question {number}</span>}
                    <span className="leading-[1.4]">{question.ask}</span>
                </div>
                {heading && (
                    <div className="flex min-w-0 flex-col gap-[2px]">
                        {showsQuotes(question) && question.rule && (
                            <>
                                <span className={stacked}>{heading}</span>
                                <span data-ledger-quoted-rule className="leading-[1.45] text-secondary">
                                    {question.rule}
                                </span>
                            </>
                        )}
                    </div>
                )}
                <div className="flex min-w-0 flex-col items-start gap-[6px]">
                    <ResultPill result={question.result} />
                    {question.numbers && (
                        <span className="text-[12.5px] leading-[1.4] text-secondary tabular-nums">
                            {question.numbers}
                        </span>
                    )}
                </div>
            </div>
            {question.errors.map((error) => (
                <WarningLine key={error}>{error}</WarningLine>
            ))}
            {question.errors.length > 0 && experiment.rule.length > 0 && (
                <div className="flex flex-col items-start">
                    <TextLink onClick={() => setOpen(!open)}>
                        {open ? "Hide the passage" : "Show the whole passage"}
                    </TextLink>
                    <PaneReveal open={open} className="w-full">
                        <div className="flex flex-col gap-[10px] pt-[8px]">
                            <Passages
                                root={root}
                                passages={passageBlocks(experiment.rule, "signed")}
                                onOpenFile={onOpenFile}
                            />
                        </div>
                    </PaneReveal>
                </div>
            )}
        </div>
    );
}

function Section({ title, children }: { title: string | null; children: ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-[6px]">
            {title && <span className={LABEL}>{title}</span>}
            {children}
        </div>
    );
}

export type LedgerDetailProps = {
    ledger: ResearchLedger;
    experiment: ResearchExperiment;
    onOpenFile: OpenLedgerFile;
    refresh: () => void;
    /** selects another experiment */
    onSelect: (id: string) => void;
};

export function LedgerDetail({ ledger, experiment: e, onOpenFile, refresh, onSelect }: LedgerDetailProps) {
    const [ruleOpen, setRuleOpen] = useState(false);
    const { root } = ledger;
    const lines = entryLines(e);
    const mark = CHECK_MARK[lines.check];
    const heading = ruleHeading(e);
    const versions = ruleVersions(e);
    const allowed = e.questions.filter((q) => showsQuotes(q) && q.allowed).map((q) => q.allowed);
    const signedSection = e.signed ? e.rule.find((p) => p.file && !p.error) : undefined;
    const links = [
        { kind: "results", label: "Results", link: e.results },
        { kind: "labels", label: "Labels", link: e.labels },
    ].filter((l) => l.link);

    return (
        <div data-ledger-detail={e.id} className="flex flex-col gap-[18px] px-[18px] py-[16px]">
            <div className="flex flex-col gap-[7px]">
                <span className="text-[17px] leading-[1.35] font-semibold">
                    {e.id} {e.title}
                </span>
                <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px] text-[12px] text-muted tabular-nums">
                    {lines.signed && <span>{lines.signed}</span>}
                    {lines.read && <span>{lines.read}</span>}
                    {lines.pending && <span>{lines.pending}</span>}
                    <span
                        data-ledger-rule-check={lines.check}
                        className={cn("flex items-center gap-[5px]", mark.className)}
                    >
                        {mark.icon && <mark.icon size={12} aria-hidden="true" className="flex-none" />}
                        {lines.checkText}
                    </span>
                    {signedSection && (
                        <TextLink
                            onClick={() =>
                                onOpenFile(absPath(root, signedSection.file), signedSection.line || undefined)
                            }
                        >
                            Open the signed section
                        </TextLink>
                    )}
                </div>
                {entryErrors(e).map((error) => (
                    <WarningLine key={error} data-ledger-entry-error="">
                        {error}
                    </WarningLine>
                ))}
            </div>

            <div className="flex flex-col">
                {e.questions.length > 0 && (
                    <div className={cn(COLUMNS, heading ? THREE : TWO, "pb-[7px] @max-[480px]:hidden", LABEL)}>
                        <span>Question</span>
                        {heading && <span>{heading}</span>}
                        <span>Conclusion</span>
                    </div>
                )}
                {e.questions.map((q, i) => (
                    <QuestionRow
                        key={i}
                        question={q}
                        number={e.questions.length > 1 ? i + 1 : null}
                        heading={heading}
                        experiment={e}
                        root={root}
                        onOpenFile={onOpenFile}
                    />
                ))}
                {(allowed.length > 0 || e.forbidden.length > 0) && (
                    <div className="grid grid-cols-2 gap-[18px] border-t border-border pt-[13px] @max-[480px]:grid-cols-1">
                        {allowed.length > 0 && (
                            <Section title="May be written">
                                {allowed.map((sentence, i) => (
                                    <span key={i} data-ledger-allowed className="leading-[1.5]">
                                        “{sentence}”
                                    </span>
                                ))}
                            </Section>
                        )}
                        {e.forbidden.length > 0 && (
                            <Section title="Must not be written">
                                <div data-ledger-forbidden className="flex min-w-0 flex-col gap-[10px]">
                                    <Passages root={root} passages={e.forbidden} onOpenFile={onOpenFile} />
                                </div>
                            </Section>
                        )}
                    </div>
                )}
            </div>

            {e.limits.length > 0 && (
                <Section title="Limits">
                    <ul className="m-0 flex list-disc flex-col gap-[4px] pl-[18px] leading-[1.5]">
                        {e.limits.map((limit, i) => (
                            <li key={i} data-ledger-limit data-ledger-limit-from={limit.from || undefined}>
                                {limit.text}
                                {limit.from && (
                                    <>
                                        {" "}
                                        <TextLink onClick={() => onSelect(limit.from)}>From {limit.from}</TextLink>
                                    </>
                                )}
                            </li>
                        ))}
                    </ul>
                </Section>
            )}

            {versions.length > 0 && (
                <div className="flex flex-col items-start">
                    <TextLink data-ledger-rule-toggle="" onClick={() => setRuleOpen(!ruleOpen)}>
                        {ruleOpen ? "Hide the rule" : "Show the whole rule"}
                    </TextLink>
                    <PaneReveal open={ruleOpen} className="w-full">
                        <div className="flex flex-col gap-[14px] pt-[10px]">
                            {versions.map((version) => (
                                <div key={version.kind} data-ledger-rule-text={version.kind}>
                                    <Section title={version.label}>
                                        <Passages root={root} passages={version.passages} onOpenFile={onOpenFile} />
                                    </Section>
                                </div>
                            ))}
                        </div>
                    </PaneReveal>
                </div>
            )}

            {(e.conclusion.length > 0 || links.length > 0) && (
                <Section title={e.conclusion.length > 0 ? "Conclusion, word for word" : null}>
                    {e.conclusion.length > 0 && (
                        <div data-ledger-conclusion className="flex min-w-0 flex-col gap-[10px]">
                            <Passages root={root} passages={e.conclusion} folds onOpenFile={onOpenFile} />
                        </div>
                    )}
                    {links.map(({ kind, label, link }) =>
                        link.missing ? (
                            <span key={kind} data-ledger-link={kind} data-ledger-link-missing className={LABEL}>
                                {label}: {link.path}, not on this machine
                            </span>
                        ) : (
                            <div key={kind} className="flex">
                                <TextLink data-ledger-link={kind} onClick={() => onOpenFile(link.abs)}>
                                    {label}: {link.path}
                                </TextLink>
                            </div>
                        )
                    )}
                </Section>
            )}

            <PaperSentences ledger={ledger} experimentId={e.id} onOpenFile={onOpenFile} refresh={refresh} />
        </div>
    );
}
