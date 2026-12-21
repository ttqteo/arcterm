// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { ContextMenuModel } from "@/app/store/contextmenu";
import { openLink } from "@/app/store/global";
import { modalsModel } from "@/app/store/modalmodel";
import { FAINT_TEXT } from "@/app/view/jarvis/briefstyle";
import { cn } from "@/util/util";
import {
    ArrowUpRight,
    Ban,
    Check,
    ChevronDown,
    ChevronRight,
    Layers,
    Loader2,
    MessageSquare,
    Send,
    X,
} from "lucide-react";
import { AnimatePresence, animate, motion, useReducedMotion, type AnimationPlaybackControls } from "motion/react";
import { MOTION, composerReveal, shouldFadeEntry } from "@/app/element/motiontokens";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    burstRenderMode,
    conversationText,
    detailExceedsInline,
    formatTokens,
    groupTimeline,
    summarizeActions,
    type ActionDetail,
    type AgentActionEntry,
    type AgentEntry,
    type EditFile,
    type PeerMessage,
} from "./agentsviewmodel";
import { splitFenceInfo } from "./chatfences";
import { AttachedImage, PromptThumb } from "./chatlocalimage";
import { endQuotes } from "./chatmarks";
import { CommandOutput, ShellCommand } from "./commandtext";
import { userNeedsClamp } from "./compacttimeline";
import { splitAttachedImages } from "./launcherimages";
import { MarkdownMessage } from "./markdownmessage";
import { linkHost } from "./webresult";
import { PathLink } from "./pathlinkcontext";
import { PinnedPromptBar, usePinnedPrompt } from "./pinnedpromptbar";
import { highlightLine } from "./highlight";
import { namesCodeFile } from "./stepoutput";
import { formatDuration } from "./tooldetail";

// Handoff lane feed (Wave-cockpit-live.dc.html:211-247). message -> narration row
// (accent avatar + prose); user -> right-aligned bubble; action -> tool line
// (outcome chip + tool + summary + note). Bursts of >= CollapseRunThreshold
// consecutive actions fold into one summary line (groupTimeline) that expands on
// click; while `active`, the trailing run stays expanded. tool_result content is
// never present. Per-tool timestamps are omitted (not in AgentEntry).

// inline panels wrap long lines so a narrow card never scrolls sideways; the modal has room, so it keeps them unwrapped
function lineWrap(variant: "inline" | "modal"): string {
    return variant === "inline" ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre";
}

// exit null: the command never ran, so there is no code to show
function ExitChip({ exit }: { exit: number | null }) {
    return (
        <span
            className={cn(
                "rounded-[4px] px-[7px] py-px text-[10.5px] font-semibold uppercase tabular-nums tracking-[0.06em]",
                exit == null
                    ? "bg-surface-hover text-muted"
                    : exit
                      ? "bg-error/15 text-error"
                      : "bg-success/15 text-success"
            )}
        >
            {exit == null ? "not run" : `exit ${exit}`}
        </span>
    );
}

/** The clock in ms, re-read each second while `active`; a frozen read of it otherwise. */
export function useNow(active: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) {
            return;
        }
        setNow(Date.now());
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [active]);
    return now;
}

// "12s", "3m 5s": how long a running tool has gone, in whole seconds so it ticks without a decimal
function runningFor(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000));
    return s < 60 ? `${s}s` : s % 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s / 60}m`;
}

// a tool with no result yet: a spinner where the mark goes, no colour (it has neither passed nor failed)
function RunningSquare() {
    return (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-muted">
            <Loader2 size={12} strokeWidth={2.4} aria-hidden className="animate-spin motion-reduce:animate-none" />
        </span>
    );
}

// a tool with no result in a session that is not working: neither ✓ nor ✗, since nothing says how it ended
function SettledSquare() {
    return <span className="flex h-4 w-4 shrink-0 rounded-[4px] bg-surface-hover" aria-hidden />;
}

// a call refused before it ran: grey, so it reads as passed over rather than as a failure
function BlockedSquare() {
    return (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] bg-surface-hover text-muted">
            <Ban size={10} strokeWidth={2.6} aria-hidden />
        </span>
    );
}

function StatusSquare({ ok }: { ok: boolean }) {
    return (
        <span
            className={cn(
                "flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px]",
                ok ? "bg-success/15 text-success" : "bg-error/15 text-error"
            )}
        >
            {ok ? <Check size={10} strokeWidth={3} aria-hidden /> : <X size={10} strokeWidth={3} aria-hidden />}
        </span>
    );
}

function Affordance({ toModal, open }: { toModal: boolean; open: boolean }) {
    const Icon = toModal ? ArrowUpRight : open ? ChevronDown : ChevronRight;
    return (
        <span className="flex shrink-0 text-muted">
            <Icon size={12} strokeWidth={2.2} aria-hidden />
        </span>
    );
}

const TOOL_ROW = "flex items-center gap-2 rounded-[6px] px-1.5 py-[3px]";
const VERB = "min-w-[50px] shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted";
const TARGET = "min-w-0 truncate text-[11.5px] text-ink-mid";
// 30px = the row's 6px padding + the 16px status square + the 8px gap, so the panel sits under the target
const DETAIL_PANEL = "mb-1.5 ml-[30px] mt-1 overflow-hidden rounded-[8px] border border-edge-mid bg-surface-code";

// One option of an asked question. The check and the weight mark a picked one, so colour is not the only signal.
function AskOptionLine({
    label,
    description,
    picked,
    note,
}: {
    label: string;
    description?: string;
    picked: boolean;
    note?: string;
}) {
    return (
        <div className="flex items-start gap-2">
            <span
                className={cn(
                    "mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px]",
                    picked && "bg-accent/[0.12] text-accent-soft"
                )}
            >
                {picked ? <Check size={10} strokeWidth={3} aria-hidden /> : null}
            </span>
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <div className={cn("text-[12.5px]", picked ? "font-semibold text-primary" : "text-ink-mid")}>{label}</div>
                {description ? (
                    <div className={cn("text-[12px] leading-[1.5]", picked ? "text-ink-mid" : "text-muted")}>
                        {description}
                    </div>
                ) : null}
            </div>
            {note ? <span className={cn("shrink-0", FAINT_TEXT)}>{note}</span> : null}
        </div>
    );
}

// Shared per-kind detail renderer. Used inline (capped by max-height) and by the modal (uncapped).
// Tokens only — no raw hex. See Wave-transcript-feed.dc.html.
export function ToolDetailBody({ detail, variant }: { detail: ActionDetail; variant: "inline" | "modal" }) {
    const modal = variant === "modal";
    const pad = modal ? "px-4 py-3" : "px-[11px] py-[9px]";
    const wrap = lineWrap(variant);
    if (detail.kind === "grep") {
        return (
            <div className={pad}>
                {detail.matches.map((g, i) => (
                    <div key={i} className="flex gap-2.5 whitespace-pre font-mono text-[11.5px] leading-[1.65]">
                        <span className="shrink-0 text-muted">{g.loc}</span>
                        <span className="min-w-0 flex-1 truncate text-secondary">
                            {/* a match in a source file in its syntax colours; one in prose (a .md) plain */}
                            {namesCodeFile(g.loc)
                                ? highlightLine(g.code).map((tk, k) => (
                                      <span key={k} className={tk.cls}>
                                          {tk.t}
                                      </span>
                                  ))
                                : g.code}
                        </span>
                    </div>
                ))}
                {detail.more ? <div className={cn("pt-1.5", FAINT_TEXT)}>{detail.more}</div> : null}
            </div>
        );
    }
    if (detail.kind === "read") {
        // syntax-highlight the file body with the feed's lightweight tokenizer (same one CodeBlock uses).
        // Kept off shiki deliberately — the feed is on the cockpit boot path.
        return (
            <div className={cn(pad, modal && "overflow-x-auto")}>
                <div className={cn("font-mono text-[11.5px] leading-[1.7]", modal && "min-w-min")}>
                    {detail.snippet.split("\n").map((ln, i) => (
                        <div key={i} className={wrap}>
                            {highlightLine(ln).map((tk, k) => (
                                <span key={k} className={tk.cls}>
                                    {tk.t}
                                </span>
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        );
    }
    if (detail.kind === "bash") {
        return (
            <div>
                {detail.command ? (
                    <div
                        className={cn(
                            "flex gap-2 whitespace-pre-wrap font-mono text-[11.5px] leading-[1.6] text-secondary [overflow-wrap:anywhere]",
                            pad
                        )}
                    >
                        <span className="shrink-0 select-none text-accent">$</span>
                        <span>
                            <ShellCommand command={detail.command} />
                        </span>
                    </div>
                ) : null}
                {detail.output ? (
                    <pre
                        className={cn(
                            "m-0 font-mono text-[11.5px] leading-[1.7]",
                            wrap,
                            modal && "overflow-x-auto",
                            detail.command && "border-t border-edge-faint",
                            pad,
                            "text-ink-mid"
                        )}
                    >
                        {/* the program's colours, or the tones its text calls for (a failing line red) */}
                        <CommandOutput command={detail.command} output={detail.output} />
                    </pre>
                ) : null}
                {/* inline, the exit chip sits in the panel footer (ToolLine) so it never scrolls away */}
                {modal ? (
                    <div className="flex items-center gap-2 px-[13px] pb-[9px]">
                        <ExitChip exit={detail.exit} />
                    </div>
                ) : null}
            </div>
        );
    }
    if (detail.kind === "skill") {
        return (
            <div className={pad}>
                <div className="flex items-center gap-2 text-[11.5px]">
                    <span className="text-syntax-keyword">skill</span>
                    <span className="text-primary">{detail.name}</span>
                </div>
                {detail.args ? (
                    <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[1.6] text-secondary">
                        {detail.args}
                    </pre>
                ) : null}
            </div>
        );
    }
    if (detail.kind === "ask") {
        return (
            <div className="flex flex-col">
                {detail.questions.map((q, i) => (
                    <div key={i} className={cn("flex flex-col gap-[5px] border-b border-edge-faint last:border-b-0", pad)}>
                        {q.header ? <span className={FAINT_TEXT}>{q.header}</span> : null}
                        <div className="text-[12.5px] leading-[1.5] text-secondary">{q.question}</div>
                        {q.options.map((o, k) => (
                            <AskOptionLine
                                key={k}
                                label={o.label}
                                description={o.description}
                                picked={q.picked.includes(o.label)}
                            />
                        ))}
                        {q.typed ? <AskOptionLine label={q.typed} picked note="typed" /> : null}
                    </div>
                ))}
            </div>
        );
    }
    if (detail.kind === "web") {
        return (
            <div data-tool-web className={cn("flex flex-col gap-2", pad)}>
                {detail.links.length > 0 ? (
                    <div className="flex flex-col">
                        {detail.links.map((l, i) => (
                            <button
                                key={i}
                                type="button"
                                data-tool-web-link
                                title={l.url}
                                onClick={() => openLink(l.url)}
                                className="group flex min-w-0 cursor-pointer items-baseline gap-2 rounded-[4px] py-[2px] text-left text-[12px] leading-[1.6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            >
                                <span className="min-w-0 truncate text-primary group-hover:text-accent group-hover:underline">
                                    {l.title}
                                </span>
                                <span className="shrink-0 text-[11px] text-muted">{linkHost(l.url)}</span>
                            </button>
                        ))}
                    </div>
                ) : null}
                {detail.text !== "" ? (
                    <MarkdownMessage
                        text={detail.text}
                        className={cn(
                            "text-[12px] leading-[1.6] text-ink-mid",
                            detail.links.length > 0 && "border-t border-edge-faint pt-2"
                        )}
                    />
                ) : null}
            </div>
        );
    }
    // edit
    return (
        <div className="flex flex-col">
            {detail.files.map((f, i) => (
                <div key={i} className="border-b border-lane last:border-b-0">
                    <div className="flex items-center gap-2.5 bg-surface px-[11px] py-[7px]">
                        <span
                            className={cn(
                                "flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-[10.5px] font-bold",
                                f.badge === "A" ? "bg-success/15 text-success" : "bg-warning/15 text-warning"
                            )}
                        >
                            {f.badge}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-hi">{f.path}</span>
                        <span className="text-[10.5px] font-bold tabular-nums text-diff-added">+{f.adds}</span>
                        <span className="text-[10.5px] font-bold tabular-nums text-diff-removed">−{f.dels}</span>
                    </div>
                    <div className={cn("bg-surface-code py-1", modal && "overflow-x-auto")}>
                        <div className={modal ? "min-w-min" : undefined}>
                            {f.lines.map((l, k) => (
                                <div
                                    key={k}
                                    className={cn(
                                        "flex font-mono text-[11.5px] leading-[1.7]",
                                        wrap,
                                        l.sign === "+"
                                            ? "bg-diff-added/[0.09]"
                                            : l.sign === "-"
                                              ? "bg-diff-removed/[0.09]"
                                              : ""
                                    )}
                                >
                                    {/* the sign column stays put, so a wrapped line hangs under its own text */}
                                    <span
                                        className={cn(
                                            "w-[13px] shrink-0 text-center",
                                            l.sign === "+"
                                                ? "text-diff-added"
                                                : l.sign === "-"
                                                  ? "text-diff-removed"
                                                  : "text-ink-faint"
                                        )}
                                    >
                                        {l.sign}
                                    </span>
                                    <span
                                        className={cn(
                                            "min-w-0 pr-3.5",
                                            l.sign === "+"
                                                ? "text-diff-added"
                                                : l.sign === "-"
                                                  ? "text-diff-removed"
                                                  : "text-secondary"
                                        )}
                                    >
                                        {l.text}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}

// A single tool action row. Clickable when it carries detail: short detail expands inline, detail
// past the per-kind budget opens the viewport modal. The bare-line look is preserved when detail
// is absent (e.g. Codex actions, or Claude tools with no captured body).
// `inline` (chat): a long detail opens in place too, in a taller scroll box, and the full view is its button only
// `running`: its result has not landed in a working session (a spinner and the time since it started); `settled`: the
// session is not working, so a tool with no result draws neutral. Without either (the compact views) it draws as ever.
export function ToolLine({
    action,
    inline,
    running,
    settled,
}: {
    action: AgentActionEntry;
    inline?: boolean;
    running?: boolean;
    settled?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const now = useNow(!!running);
    const neutral = !running && !!settled && action.outcome == null;
    const ok = action.outcome !== "fail";
    const blocked = action.outcome === "blocked";
    const detail = action.detail;
    const long = detail ? detailExceedsInline(detail) : false;
    const toModal = long && !inline;
    const onClick = () => {
        // a drag that selected the row's text ends in a click too: it copies, it does not open the row
        const sel = window.getSelection();
        if (!detail || (sel != null && !sel.isCollapsed)) {
            return;
        }
        if (toModal) {
            modalsModel.pushModal("AgentToolDetailModal", { action });
        } else {
            setOpen((v) => !v);
        }
    };
    return (
        <div>
            <div
                onClick={onClick}
                data-tool-running={running ? "" : undefined}
                data-tool-settled={neutral ? "" : undefined}
                data-tool-blocked={blocked ? "" : undefined}
                className={cn(TOOL_ROW, detail && "cursor-pointer hover:bg-surface-hover")}
            >
                {running ? (
                    <RunningSquare />
                ) : neutral ? (
                    <SettledSquare />
                ) : blocked ? (
                    <BlockedSquare />
                ) : (
                    <StatusSquare ok={ok} />
                )}
                <span className={VERB}>{action.verb}</span>
                {action.path != null ? (
                    <PathLink path={action.path} className={TARGET}>
                        {action.target}
                    </PathLink>
                ) : (
                    <span className={cn(TARGET, detail?.kind === "bash" && "font-mono")}>{action.target}</span>
                )}
                {action.summary ? (
                    <span className={cn("shrink-0 text-[10.5px] tabular-nums", ok ? "text-muted" : "text-error")}>
                        {action.summary}
                    </span>
                ) : null}
                <div className="min-w-[6px] flex-1" />
                {running && action.startedAt != null ? (
                    <span className={cn("shrink-0 tabular-nums", FAINT_TEXT)}>
                        {runningFor(now - action.startedAt)}
                    </span>
                ) : action.durationMs && !blocked ? (
                    <span className={cn("shrink-0", FAINT_TEXT)}>{formatDuration(action.durationMs)}</span>
                ) : null}
                {detail ? <Affordance toModal={toModal} open={open} /> : null}
            </div>
            <AnimatePresence initial={false}>
                {detail && open && !toModal ? (
                    <motion.div
                        key="detail"
                        data-tool-panel
                        variants={composerReveal}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        className={DETAIL_PANEL}
                    >
                        <div className={cn(long ? "max-h-[320px]" : "max-h-[200px]", "overflow-auto")}>
                            <ToolDetailBody detail={detail} variant="inline" />
                        </div>
                        <div className="flex items-center gap-2 border-t border-edge-faint px-1.5 py-[3px]">
                            {detail.kind === "bash" ? <ExitChip exit={detail.exit} /> : null}
                            <div className="flex-1" />
                            <button
                                type="button"
                                aria-label="Open full view"
                                onClick={() => modalsModel.pushModal("AgentToolDetailModal", { action })}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-1.5 py-[3px] text-[10.5px] text-ink-mid hover:bg-lane hover:text-primary"
                            >
                                <ArrowUpRight size={12} strokeWidth={2.2} aria-hidden />
                                Open full view
                            </button>
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

// A folded run of consecutive edits (Wave-transcript-feed.dc.html burst). Summary row: "N files
// +adds −dels"; expands inline when the combined diff fits the edit budget, else opens the modal.
// a prompt you sent, as markdown (an engine's task prompt is headings and fenced code), its line breaks kept as typed;
// a long one shows its first six lines fading out, with Show more; folded, the whole card it sits in opens it (a cover
// fills its nearest positioned box, which every bubble holding it is: a real element, since a click that starts on a
// button's ::after lands its release on the box), and open, only Show less folds it again, so the text stays
// selectable. `mentions` draws an `@path` in it as a file pill (Chat's
// bubble and its pending copy pass it; the other transcripts draw the text as typed). Code typed on a fence's own line
// (```curl https://…) stays in the block instead of being read as its language (chatfences.ts splitFenceInfo)
// The fold springs its height (MOTION.spring) on the outer box, which clips only while it moves: Show more takes the clamp
// off and grows from the clamped height onto the whole text; Show less keeps the text whole while the box shrinks to six
// lines and puts the clamp (and its fade) back when it lands. A toggle mid-spring starts from where the box is. Reduced
// motion jumps. Both clip with overflow-clip, not -hidden: -hidden makes the box a scroller, and a code block's sticky
// head (codeblock.tsx) then pins below the pinned prompt's height inside it, over the block's first line.
const PROMPT_CLAMP_EM = 9.3;
export function PromptText({ text, mentions }: { text: string; mentions?: boolean }) {
    const clamp = userNeedsClamp(text);
    const [open, setOpen] = useState(false);
    // the clamp is on: folded and settled (a fold keeps it off until its spring lands)
    const [shut, setShut] = useState(true);
    const reduce = useReducedMotion();
    const box = useRef<HTMLDivElement>(null);
    const inner = useRef<HTMLDivElement>(null);
    const from = useRef<number | null>(null);
    const run = useRef<AnimationPlaybackControls | null>(null);
    const toggle = (next: boolean) => {
        from.current = box.current?.getBoundingClientRect().height ?? null;
        setOpen(next);
        if (next) {
            setShut(false);
        }
    };
    useLayoutEffect(() => {
        const el = box.current;
        const start = from.current;
        from.current = null;
        if (el == null || start == null) {
            return;
        }
        run.current?.stop();
        run.current = null;
        el.style.removeProperty("height");
        el.style.removeProperty("overflow");
        const whole = el.getBoundingClientRect().height;
        const em = parseFloat(getComputedStyle(inner.current ?? el).fontSize) || 14;
        const end = open ? whole : Math.min(whole, PROMPT_CLAMP_EM * em);
        if (reduce || end === start) {
            setShut(!open);
            return;
        }
        el.style.overflow = "clip";
        el.style.height = `${start}px`;
        const playing = animate(el, { height: [start, end] }, MOTION.spring);
        run.current = playing;
        // a spring stopped for a newer one must not clear the newer one's styles or put the clamp back under it
        const rest = () => {
            if (run.current === playing) {
                run.current = null;
                el.style.removeProperty("height");
                el.style.removeProperty("overflow");
                setShut(!open);
            }
        };
        void playing.finished.then(rest, rest);
    }, [open, reduce]);
    useEffect(() => () => run.current?.stop(), []);
    return (
        <>
            <div ref={box}>
                <div
                    ref={inner}
                    className={cn(
                        // six lines of the 1.55 leading, as USER_CLAMP_LINES in compacttimeline.ts says
                        clamp &&
                            !open &&
                            shut &&
                            "max-h-[9.3em] overflow-clip [mask-image:linear-gradient(to_bottom,black_60%,transparent)]"
                    )}
                >
                    <MarkdownMessage
                        text={splitFenceInfo(endQuotes(text))}
                        mentions={mentions}
                        className="[overflow-wrap:anywhere] [&_p]:whitespace-pre-wrap"
                    />
                </div>
            </div>
            {clamp && !open ? (
                <span
                    data-prompt-fold-cover
                    aria-hidden
                    onClick={() => toggle(true)}
                    className="absolute inset-0 cursor-pointer"
                />
            ) : null}
            {clamp ? (
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggle(!open)}
                    className="relative mt-1 cursor-pointer text-[11.5px] text-muted hover:text-secondary"
                >
                    {open ? "Show less" : "Show more"}
                </button>
            ) : null}
        </>
    );
}

// the images pasted with a prompt, as thumbnails; a click shows one at its full width, another click shrinks it back.
// `paths` are the images a launch attached by path (splitAttachedImages, launcherimages.ts), read from disk; one whose
// file is gone (a temp sweep, or Settings → Storage) is named in its place.
export function PromptImages({ images = [], paths = [] }: { images?: string[]; paths?: string[] }) {
    const [open, setOpen] = useState<string | null>(null);
    const toggle = (key: string) => setOpen((cur) => (cur === key ? null : key));
    return (
        <div data-prompt-images className="mt-1.5 flex flex-wrap gap-1.5">
            {images.map((src, i) => (
                <PromptThumb
                    key={`pasted:${i}`}
                    src={src}
                    alt={`Pasted image ${i + 1}`}
                    open={open === `pasted:${i}`}
                    onToggle={() => toggle(`pasted:${i}`)}
                />
            ))}
            {paths.map((path) => (
                <AttachedImage
                    key={`path:${path}`}
                    path={path}
                    open={open === `path:${path}`}
                    onToggle={() => toggle(`path:${path}`)}
                />
            ))}
        </div>
    );
}

export function CommandChip({ name, args, isSkill }: { name: string; args?: string; isSkill?: boolean }) {
    return (
        <div className="mt-2 flex justify-end">
            <span
                className={cn(
                    "inline-flex max-w-[88%] flex-wrap items-baseline rounded-lg border px-[11px] py-[5px]",
                    isSkill ? "border-skill/35 bg-skill/[0.08]" : "border-accent/35 bg-accent/[0.07]"
                )}
            >
                {isSkill ? <span className="mr-[7px] self-center text-[11px] text-skill">✦</span> : null}
                <span className={cn("text-[12px] font-semibold", isSkill ? "text-skill-soft" : "text-accent-soft")}>{name}</span>
                {args ? (
                    <span className={cn("ml-2 border-l pl-2 text-[12px] text-feed-summary", isSkill ? "border-skill/25" : "border-accent/25")}>
                        {args}
                    </span>
                ) : null}
            </span>
        </div>
    );
}

// Chat's mark where the agent compacted: one thin line with what it cut. The summary it kept is not drawn here; it
// opens in the rail's Summary tab (railcompactionline.tsx), so a long summary never sits in the conversation. With
// `onToggle` (Chat, for the last compaction) the pill is a button that opens and closes that tab; `open` says it is on.
export function CompactionDivider({
    trigger,
    preTokens,
    postTokens,
    onToggle,
    open,
}: {
    trigger?: string;
    preTokens?: number;
    postTokens?: number;
    onToggle?: () => void;
    open?: boolean;
}) {
    const stat = preTokens != null && postTokens != null ? `${formatTokens(preTokens)} → ${formatTokens(postTokens)} tokens` : null;
    const Pill = onToggle != null ? "button" : "span";
    return (
        <div className="mt-3.5 flex w-full items-center gap-2.5" data-compaction-divider>
            <span className="h-px flex-1 bg-edge-mid" />
            <Pill
                {...(onToggle != null
                    ? {
                          type: "button" as const,
                          onClick: onToggle,
                          "aria-pressed": !!open,
                          "data-compaction-toggle": "",
                          title: open ? "Hide the summary it kept" : "Show the summary it kept in the panel",
                      }
                    : {})}
                className={cn(
                    "inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10.5px] tabular-nums leading-[1.6]",
                    open ? "border-accent/60 bg-accent/[0.16]" : "border-accent/30 bg-accent/[0.07]",
                    onToggle != null &&
                        "cursor-pointer outline-none hover:border-accent/50 hover:bg-accent/[0.12] focus-visible:ring-2 focus-visible:ring-accent"
                )}
            >
                <span className="font-semibold uppercase tracking-[0.1em] text-accent-soft">Compacted</span>
                {stat ? (
                    <>
                        <span className="text-ink-faint">·</span>
                        <span className="text-ink-mid">{stat}</span>
                    </>
                ) : null}
                {trigger ? (
                    <>
                        <span className="text-ink-faint">·</span>
                        <span className="text-muted">{trigger}</span>
                    </>
                ) : null}
            </Pill>
            <span className="h-px flex-1 bg-edge-mid" />
        </div>
    );
}
function EditBurstRow({ files, adds, dels }: { files: EditFile[]; adds: number; dels: number }) {
    const [open, setOpen] = useState(false);
    const detail = { kind: "edit" as const, files };
    const toModal = detailExceedsInline(detail);
    const action = {
        kind: "action" as const,
        verb: "edited",
        target: `${files.length} file${files.length === 1 ? "" : "s"}`,
        detail,
    };
    const onClick = () => (toModal ? modalsModel.pushModal("AgentToolDetailModal", { action }) : setOpen((v) => !v));
    return (
        <div>
            <div onClick={onClick} className={cn(TOOL_ROW, "cursor-pointer hover:bg-surface-hover")}>
                <StatusSquare ok />
                <span className={VERB}>edited</span>
                <span className={TARGET}>{action.target}</span>
                <span className="shrink-0 text-[10.5px] tabular-nums text-diff-added">+{adds}</span>
                <span className="shrink-0 text-[10.5px] tabular-nums text-diff-removed">−{dels}</span>
                <div className="min-w-[6px] flex-1" />
                <Affordance toModal={toModal} open={open} />
            </div>
            <AnimatePresence initial={false}>
                {open && !toModal ? (
                    <motion.div
                        key="detail"
                        data-tool-panel
                        variants={composerReveal}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        className={DETAIL_PANEL}
                    >
                        <ToolDetailBody detail={detail} variant="inline" />
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

// The human interrupted the agent mid-turn. A thin centered marker, not a You bubble. With `dropped`, a prompt a hook
// dropped before the model saw it: "Not sent", in the warning tone, and the hook's reason under the line.
export function InterruptedDivider({ dropped }: { dropped?: string }) {
    const notSent = dropped != null;
    return (
        <div className="mt-3">
            <div className="flex items-center gap-2.5">
                <span className={cn("h-px flex-1", notSent ? "bg-warning/40" : "bg-edge-mid")} />
                <span
                    className={cn(
                        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border bg-surface px-2.5 py-0.5 text-[10.5px] font-semibold uppercase leading-[1.6] tracking-[0.1em]",
                        notSent ? "border-warning/50 text-warning" : "border-edge-strong text-ink-mid"
                    )}
                >
                    <Ban size={10} strokeWidth={2.4} aria-hidden />
                    {notSent ? "Not sent" : "Interrupted"}
                </span>
                <span className={cn("h-px flex-1", notSent ? "bg-warning/40" : "bg-edge-mid")} />
            </div>
            {notSent && dropped !== "" ? (
                <div className="mt-1.5 text-center text-[12px] leading-snug break-words text-ink-mid">{dropped}</div>
            ) : null}
        </div>
    );
}

// Open on a subagent's Agent step or its finish notice: its interior, in place of Chat, until Esc. A press does not reach
// the step row it sits in (which opens its output).
export function OpenSubagentButton({ subagentId, onOpen }: { subagentId: string; onOpen: () => void }) {
    return (
        <button
            type="button"
            data-subagent-open={subagentId}
            onClick={(e) => {
                e.stopPropagation();
                onOpen();
            }}
            onKeyDown={(e) => e.stopPropagation()}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-px text-[11px] text-muted hover:bg-surface-hover hover:text-secondary"
        >
            <ArrowUpRight size={12} strokeWidth={2.2} aria-hidden />
            Open
        </button>
    );
}

// A message between this agent and another session (SendMessage; a Claude Code or Claude Desktop session): who it came
// from or went to, and its text shown, not folded, since the talk is what the person follows. A long one scrolls in its
// box. A send that was refused says so. The purple label and the box's purple rail set it apart from the agent's own
// prose, from tool output (the plain surface box) and from the person's own prompt (the accent bubble).
export function PeerMessageRow({ peer, text }: { peer: PeerMessage; text?: string }) {
    const out = peer.dir === "out";
    const Icon = out ? Send : MessageSquare;
    return (
        <div data-peer-message={peer.dir} className="mt-2 flex gap-2.5">
            <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-skill/15 text-skill-soft">
                <Icon size={11} strokeWidth={2.2} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5 text-[12px] leading-5">
                    <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-skill-soft">
                        {out ? "Sent to" : "Message from"}
                    </span>
                    <span className="min-w-0 truncate font-medium text-primary">{peer.name ?? "another agent"}</span>
                    {peer.failed ? (
                        <span className="shrink-0 rounded-[4px] bg-warning/15 px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-[0.06em] text-warning">
                            Not sent
                        </span>
                    ) : null}
                </div>
                {text ? (
                    <div className="mt-1 max-h-80 overflow-y-auto rounded-[8px] border border-l-[3px] border-skill/25 border-l-skill bg-skill/6 px-3 py-2">
                        <MarkdownMessage
                            text={text}
                            className="min-w-0 break-words text-[13px] leading-[1.55] text-primary"
                        />
                    </div>
                ) : null}
            </div>
        </div>
    );
}

// A finished background Task/subagent (<task-notification>). Collapsed: a "Task" chip + summary +
// status pill; expands to the child's full result via MarkdownMessage (result can be large). `subagent`: the child the
// notice is of, when Chat links one, and the press that opens its interior (Open, beside the bar). With `peer`, the
// notice is a message between sessions, drawn by PeerMessageRow.
export function TaskNotificationRow({
    summary,
    status,
    result,
    subagent,
    peer,
}: {
    summary: string;
    status?: string;
    result?: string;
    subagent?: { id: string; onOpen: () => void };
    peer?: PeerMessage;
}) {
    if (peer != null) {
        return <PeerMessageRow peer={peer} text={result} />;
    }
    return <TaskNoticeRow summary={summary} status={status} result={result} subagent={subagent} />;
}

function TaskNoticeRow({
    summary,
    status,
    result,
    subagent,
}: {
    summary: string;
    status?: string;
    result?: string;
    subagent?: { id: string; onOpen: () => void };
}) {
    const [open, setOpen] = useState(false);
    const canExpand = !!result;
    const ok = status == null || status === "completed";
    return (
        <div data-task-notification className="mt-2 flex gap-2.5">
            <span
                className={cn(
                    "mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border text-[12px]",
                    ok ? "border-success/30 bg-success/[0.12] text-success" : "border-warning/30 bg-warning/[0.12] text-warning"
                )}
            >
                ⑃
            </span>
            <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        disabled={!canExpand}
                        onClick={() => setOpen((v) => !v)}
                        className={cn(
                            "flex min-w-0 flex-1 items-center gap-2 rounded-[8px] border border-edge-mid bg-surface px-2.5 py-1.5 text-left",
                            canExpand ? "cursor-pointer hover:border-edge-strong" : "cursor-default"
                        )}
                    >
                        <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-mid">
                            Task
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[12.5px] text-secondary">
                            {summary || "Subagent finished"}
                        </span>
                        {status ? (
                            <span
                                className={cn(
                                    "shrink-0 rounded-[4px] px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-[0.06em]",
                                    ok ? "bg-success/15 text-success" : "bg-warning/15 text-warning"
                                )}
                            >
                                {status}
                            </span>
                        ) : null}
                        {canExpand ? (
                            <span className="flex shrink-0 text-muted">
                                {open ? (
                                    <ChevronDown size={12} strokeWidth={2.2} aria-hidden />
                                ) : (
                                    <ChevronRight size={12} strokeWidth={2.2} aria-hidden />
                                )}
                            </span>
                        ) : null}
                    </button>
                    {subagent != null ? <OpenSubagentButton subagentId={subagent.id} onOpen={subagent.onOpen} /> : null}
                </div>
                <AnimatePresence initial={false}>
                    {open && result ? (
                        <motion.div
                            key="res"
                            variants={composerReveal}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            // -clip, not -hidden: a code block in the result pins its head to the transcript (codeblock.tsx)
                            className="mt-1.5 overflow-clip rounded-[8px] border border-edge-mid bg-surface-code px-3.5 py-3"
                        >
                            <MarkdownMessage text={result} />
                        </motion.div>
                    ) : null}
                </AnimatePresence>
            </div>
        </div>
    );
}

// grouped items kept in the DOM; card is stick-to-bottom so off-screen history is safe to drop
const TIMELINE_RENDER_CAP = 200;

export function NarrationTimeline({
    entries,
    accentLatest,
    active,
    pinBg,
    sections,
    className,
}: {
    entries: AgentEntry[];
    accentLatest?: boolean;
    active?: boolean;
    // the scroller's background: given, your prompt pins to the top once it scrolls away (pinnedpromptbar.tsx)
    pinBg?: string;
    // an agent's reply sets its sections apart (MarkdownMessage `sections`): the agent card and the lead's transcript
    // take it, the office dialog's step feed keeps its tight spacing
    sections?: boolean;
    className?: string;
}) {
    const [expanded, setExpanded] = useState<Set<number>>(new Set());
    const items = useMemo(() => groupTimeline(entries), [entries]);
    const visibleItems = items.length > TIMELINE_RENDER_CAP ? items.slice(items.length - TIMELINE_RENDER_CAP) : items;
    const rootRef = useRef<HTMLDivElement>(null);
    const pinned = usePinnedPrompt(rootRef);
    const prompts = visibleItems.flatMap((item) =>
        item.kind === "user" ? [splitAttachedImages(item.text).text || "Image"] : []
    );
    const copyMenu = (text: string) => (e: React.MouseEvent) =>
        ContextMenuModel.getInstance().showContextMenu(
            [
                { label: "Copy text", click: () => void navigator.clipboard.writeText(text) },
                { label: "Copy conversation", click: () => void navigator.clipboard.writeText(conversationText(entries)) },
            ],
            e,
            { compact: true }
        );

    let lastMessageIdx = -1;
    if (accentLatest) {
        for (let i = entries.length - 1; i >= 0; i--) {
            if (entries[i].kind === "message") {
                lastMessageIdx = i;
                break;
            }
        }
    }

    const expand = (startIndex: number) => setExpanded((prev) => new Set(prev).add(startIndex));

    return (
        <div ref={rootRef} className={cn("leading-relaxed", className)}>
            {pinBg ? (
                <PinnedPromptBar rootRef={rootRef} index={pinned} text={prompts[pinned]} prompts={prompts} bg={pinBg} />
            ) : null}
            <AnimatePresence initial={false}>
            {visibleItems.map((item, idx) => {
                if (item.kind === "message") {
                    return (
                        <motion.div
                            key={item.index}
                            className="mt-2 flex gap-2.5"
                            onContextMenu={copyMenu(item.text)}
                            initial={shouldFadeEntry("message") ? { opacity: 0 } : false}
                            animate={{ opacity: 1 }}
                            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                        >
                            <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border border-accent/30 bg-accent/[0.13]">
                                <span className="h-[7px] w-[7px] rounded-full bg-accent-soft" />
                            </span>
                            <div
                                className={cn(
                                    "min-w-0 flex-1 text-[13px] leading-[1.55]",
                                    item.index === lastMessageIdx ? "text-primary" : "text-secondary"
                                )}
                            >
                                <MarkdownMessage text={item.text} sections={sections} />
                            </div>
                        </motion.div>
                    );
                }
                if (item.kind === "user") {
                    const said = splitAttachedImages(item.text);
                    return (
                        <motion.div
                            key={item.index}
                            data-user-prompt
                            className="mt-2 flex justify-end pl-[30px]"
                            onContextMenu={copyMenu(item.text)}
                            initial={shouldFadeEntry("user") ? { opacity: 0 } : false}
                            animate={{ opacity: 1 }}
                            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                        >
                            <div className="relative max-w-[90%] rounded-[11px_11px_4px_11px] border border-accent/25 bg-accent/10 px-2.5 py-1.5">
                                <div className="mb-0.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-accent-soft">
                                    You
                                </div>
                                {said.text ? (
                                    <div className="text-[13px] leading-[1.55] text-primary">
                                        <PromptText text={said.text} />
                                    </div>
                                ) : null}
                                {item.images || said.paths.length > 0 ? (
                                    <PromptImages images={item.images} paths={said.paths} />
                                ) : null}
                            </div>
                        </motion.div>
                    );
                }
                if (item.kind === "command") {
                    return (
                        <motion.div
                            key={item.index}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                        >
                            <CommandChip name={item.name} args={item.args} isSkill={item.isSkill} />
                        </motion.div>
                    );
                }
                if (item.kind === "compaction") {
                    return (
                        <motion.div
                            key={item.index}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                        >
                            <CompactionDivider trigger={item.trigger} preTokens={item.preTokens} postTokens={item.postTokens} />
                        </motion.div>
                    );
                }
                if (item.kind === "notification") {
                    return (
                        <motion.div
                            key={item.index}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                        >
                            <TaskNotificationRow
                                summary={item.summary}
                                status={item.status}
                                result={item.result}
                                peer={item.peer}
                            />
                        </motion.div>
                    );
                }
                if (item.kind === "interrupted") {
                    return (
                        <motion.div
                            key={item.index}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                        >
                            <InterruptedDivider dropped={item.dropped} />
                        </motion.div>
                    );
                }
                if (item.kind === "action") {
                    return <ToolLine key={item.index} action={item.action} />;
                }
                if (item.kind === "edit-burst") {
                    return <EditBurstRow key={"eb" + item.startIndex} files={item.files} adds={item.adds} dels={item.dels} />;
                }
                const isTrailing = idx === visibleItems.length - 1;
                const mode = burstRenderMode({ userOpened: expanded.has(item.startIndex), autoOpen: !!active && isTrailing });
                if (mode !== "collapsed") {
                    const lines = item.actions.map((action, k) => (
                        <ToolLine key={item.startIndex + k} action={action} />
                    ));
                    // "reveal" (user expanded a historical burst) grows open; "open" (auto-open trailing
                    // burst during streaming) renders plain so the live run never strobes.
                    return mode === "reveal" ? (
                        <motion.div
                            key={"g" + item.startIndex}
                            variants={composerReveal}
                            initial="initial"
                            animate="animate"
                            className="overflow-hidden"
                        >
                            {lines}
                        </motion.div>
                    ) : (
                        <Fragment key={"g" + item.startIndex}>{lines}</Fragment>
                    );
                }
                const summary = summarizeActions(item.actions);
                return (
                    <button
                        key={"g" + item.startIndex}
                        type="button"
                        data-fold
                        onClick={() => expand(item.startIndex)}
                        className="my-1 flex w-full cursor-pointer items-center gap-2 rounded-[6px] border border-edge-mid px-[5px] py-[3px] text-left tabular-nums hover:bg-surface-hover"
                    >
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] bg-accent/[0.12] text-accent-soft">
                            <Layers size={11} strokeWidth={2.2} aria-hidden />
                        </span>
                        <span className="shrink-0 text-[11.5px] font-semibold text-secondary">{summary.total} tools</span>
                        <span className="min-w-0 truncate text-[10.5px] text-ink-mid">
                            {summary.byVerb.map((v) => `${v.count} ${v.verb}`).join(" · ")}
                        </span>
                        <div className="min-w-[6px] flex-1" />
                        {/* the word carries the outcome, so colour is never the only signal */}
                        {summary.failed > 0 ? (
                            <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] text-error">
                                <X size={10} strokeWidth={3} aria-hidden />
                                {summary.failed} failed
                            </span>
                        ) : (
                            <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] text-muted">
                                <Check size={10} strokeWidth={3} aria-hidden />
                                all ok
                            </span>
                        )}
                        <span className="flex shrink-0 text-muted">
                            <ChevronRight size={12} strokeWidth={2.2} aria-hidden />
                        </span>
                    </button>
                );
            })}
            </AnimatePresence>
        </div>
    );
}

