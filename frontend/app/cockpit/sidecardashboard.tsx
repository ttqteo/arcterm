// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Sidecar dashboard (spec 2026-12-17-sidecar-simple-design.md; boards Full and Small), in both of its forms: the full
// window, with the number and the urgent items on the left and the agents' list on the right, and the small form's one
// column. One component draws both by `layout`, so the selection, the keys, the opened slow items and the hidden strain
// band are one state, and a window dragged across the width that splits them keeps them. It draws the snapshot it is given
// and sends SidecarActs; every decision (the screen's state, the number, the lines, the keys) is in sidecarpagemodel.ts, so
// this file only draws. The page is storeless: only the types, the pure models, the motion tokens and React.
//
// Sizes. The full form has one root font size, `clamp(14px, min(1.25vw, 2vh), 40px)`, and every size inside it is in `em`:
// at 1280 x 800 that is 16 px, so the board's pixels are exact there, and names grow with the window. An `em` on an element
// that sets its own font size is of that size, so a padding there is written in it. The small form is board Small's own
// px. Colours are arcterm's tokens, so the dashboard follows the theme; there are no boxes round the two sides.
//
// Motion: a waiting card and its agent's dot ping (the one repeating motion), a new card arrives on `springReveal`, and the
// alert frame eases its colour. Reduced motion draws no ring.

import { springReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Fragment, memo, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { SidecarBand } from "./sidecarband";
import { ageText } from "./sidecarkeys";
import type { SidecarLayout } from "./sidecarlayout";
import { NeedButtons, NeedHead } from "./sidecarneedbuttons";
import {
    agentRow,
    agentSections,
    coreTone,
    dashKey,
    emptyListText,
    frameOf,
    heavyLine,
    needPings,
    needsCount,
    needTextSize,
    rowExtra,
    runsElsewhere,
    screenState,
    selectionAfter,
    splitNeeds,
    usageMeter,
    waitingIds,
    type AgentRow,
    type AlertFrame,
    type DashSel,
} from "./sidecarpagemodel";
import { bandShows, nextHidden } from "./sidecarstrainmodel";
import type {
    SidecarAct,
    SidecarHeavy,
    SidecarNeed,
    SidecarRunBox,
    SidecarSnapshot,
    SidecarTile,
    StrainLevel,
} from "./sidecartypes";

export interface SidecarDashboardProps {
    snap: SidecarSnapshot;
    // `receivedAt` and `clock` are both Date.now() on the Sidecar page, and only their difference is used: an age is
    // `snap.now + (clock - receivedAt) - since`. `receivedAt` is when `snap` arrived; `clock` is bumped every 30 s.
    receivedAt: number;
    clock: number;
    // "wall" draws the full form, "small" the one column
    layout: SidecarLayout;
    // false while Resources covers the dashboard: it takes no keys then, so 1-9 never answers a question nobody can see
    active: boolean;
    send: (act: SidecarAct) => void;
}

// ---- Tokens: a tone is a class, spelled out so Tailwind's scanner sees every one ----

type Tone = "error" | "warning" | "success" | "muted";

const TEXT: Record<Tone, string> = {
    error: "text-error",
    warning: "text-warning",
    success: "text-success",
    muted: "text-muted",
};
const BG: Record<Tone, string> = {
    error: "bg-error",
    warning: "bg-warning",
    success: "bg-success",
    muted: "bg-muted",
};
const BORDER: Record<Tone, string> = {
    error: "border-error",
    warning: "border-warning",
    success: "border-success",
    muted: "border-muted",
};

// the root font size of the full form (decision 2 of the plan): 16 px at 1280 x 800, never under 14 px
const FULL_ROOT_SIZE = "clamp(14px, min(1.25vw, 2vh), 40px)";

// The alert frame, an inset edge over the whole window (an outer one would fall off the screen), built from the tokens so a
// theme that recolours `error` recolours it. The full form's is 3 px and 4 px, the small form's 2 px; every state has the
// same number of shadows where it can, so the change between them is a 500 ms ease, not a jump.
const FRAME: Record<"full" | "small", Record<AlertFrame, string>> = {
    full: {
        none: "inset 0 0 0 0 transparent",
        warning: "inset 0 0 0 3px var(--color-warning)",
        error: "inset 0 0 0 4px var(--color-error), inset 0 0 120px color-mix(in srgb, var(--color-error) 22%, transparent)",
    },
    small: {
        none: "inset 0 0 0 0 transparent",
        warning: "inset 0 0 0 2px var(--color-warning)",
        error: "inset 0 0 0 2px var(--color-error), inset 0 0 40px color-mix(in srgb, var(--color-error) 35%, transparent)",
    },
};

const NO_NEEDS: SidecarNeed[] = [];

function sameSel(a: DashSel | null, b: DashSel | null): boolean {
    return a === b || (a != null && b != null && a.area === b.area && a.index === b.index && a.key === b.key);
}

// a plan window's meter: neutral while it is ok, amber and red as it fills (usageMeter), as the app bar's meters colour
const METER_FILL = { ok: "bg-muted", warn: "bg-warning", hot: "bg-error" } as const;
const METER_TEXT = { ok: "text-foreground", warn: "text-warning", hot: "text-error" } as const;

// One window at the foot: its short name, a bar, the percent. Sized in `em`, so the bar grows with the full form's text
// as the rest of the foot does; with no reading, a dash and no bar.
function UsageMeter({ label, pct }: { label: string; pct: number | undefined }) {
    const m = usageMeter(pct);
    return (
        <span data-sidecar-meter={label} className="inline-flex items-center gap-[0.45em]">
            <span>{label}</span>
            {m != null ? (
                <>
                    <span aria-hidden className="h-[0.4em] w-[4em] overflow-hidden rounded-full bg-surface-hover">
                        <span
                            className={cn("block h-full rounded-full", METER_FILL[m.tone])}
                            style={{ width: `${Math.min(100, Math.max(0, m.pct))}%` }}
                        />
                    </span>
                    <span className={METER_TEXT[m.tone]}>{Math.round(m.pct)}%</span>
                </>
            ) : (
                <span className="text-foreground">–</span>
            )}
        </span>
    );
}

// none of these may keep focus after a press: Enter and the arrows belong to the dashboard
const press = { type: "button" as const, tabIndex: -1, onMouseDown: (e: MouseEvent) => e.preventDefault() };

// memoized on its props: a sidecar:machine moves the page's machine figures alone, and only the parts that read them (the
// band's words) redraw, not the cards and the list
export const SidecarDashboard = memo(function SidecarDashboard({
    snap,
    receivedAt,
    clock,
    layout,
    active,
    send,
}: SidecarDashboardProps) {
    const small = layout === "small";
    const form = small ? "small" : "full";
    const reduce = useReducedMotion() === true;
    const tiles = snap.tiles;
    const sinceArrived = clock - receivedAt;
    const now = snap.now + Math.max(0, sinceArrived);
    const state = screenState(snap);
    const frame = frameOf(state);
    const waiting = useMemo(() => waitingIds(snap.needs), [snap.needs]);
    const { urgent, slow } = useMemo(() => splitNeeds(snap.needs ?? NO_NEEDS), [snap.needs]);

    // `can wait` opens the slow items under the urgent ones, and a second press closes them. When none is left the area
    // closes, so a slow item that comes later never opens unasked.
    const [slowOpen, setSlowOpen] = useState(false);
    if (slowOpen && slow.length === 0) {
        setSlowOpen(false);
    }
    const slowShown = slowOpen && slow.length > 0;
    const shown = useMemo(() => (slowShown ? [...urgent, ...slow] : urgent), [slowShown, urgent, slow]);

    // the strain band: the x hides it until its level differs from the one it was hidden at; `nextHidden` forgets the memory
    // once the level changes or goes
    const strain = snap.strain;
    const level = strain?.level ?? null;
    const [hidden, setHidden] = useState<StrainLevel | null>(null);
    const keptHidden = nextHidden(hidden, level);
    if (keptHidden !== hidden) {
        setHidden(keptHidden);
    }
    const showBand = strain != null && bandShows(level, keptHidden);
    const bandTone: "warning" | "error" = level === "red" ? "error" : "warning";
    const heavy = useMemo(
        () => new Map(showBand ? (strain?.heavy ?? []).map((h) => [h.id, h] as const) : []),
        [showBand, strain]
    );

    // The selection is a card's key or an agent's id, so it stays on its row when the lists change; a row that leaves hands
    // it to the one now at its index (selectionAfter). `picked` is what the person chose, `cur` that after the lists moved,
    // written back so the next change follows the row it landed on.
    const [picked, setPicked] = useState<DashSel | null>(null);
    const cur = useMemo(() => selectionAfter(picked, shown, tiles), [picked, shown, tiles]);
    useEffect(() => {
        if (!sameSel(cur, picked)) {
            setPicked(cur);
        }
    }, [cur, picked]);

    // the key handler reads the latest of these without being re-registered on each snapshot
    const live = useRef({ shown, tiles, sel: cur, send, active });
    live.current = { shown, tiles, sel: cur, send, active };
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.altKey || e.metaKey) {
                return;
            }
            const { shown, tiles, sel, send, active } = live.current;
            if (!active) {
                return;
            }
            const action = dashKey(e.key, sel, shown, tiles);
            if (action == null) {
                return;
            }
            e.preventDefault();
            if (action.kind === "select") {
                setPicked((prev) => (sameSel(prev, action.sel) ? prev : action.sel));
            } else if (!e.repeat) {
                // a held key sends once: a second Enter or answer would repeat what the first already did
                send(action);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    // a double click does what Enter does on that row
    const openRow = (area: DashSel["area"], index: number) => {
        const { shown, tiles, send } = live.current;
        const action = dashKey("Enter", { area, index }, shown, tiles);
        if (action != null && action.kind !== "select") {
            send(action);
        }
    };

    // the arrows keep the selected row in view when its list scrolls
    const rootRef = useRef<HTMLDivElement>(null);
    const selectedKey = cur == null ? null : `${cur.area}:${cur.key ?? cur.index}`;
    useEffect(() => {
        if (selectedKey != null) {
            rootRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: "nearest" });
        }
    }, [selectedKey]);

    const count = needsCount(snap.needs);
    const tone = coreTone(snap);
    const review = tiles.filter((t) => t.state === "review").length;
    const elsewhere = runsElsewhere(snap.runs, tiles);

    const band = showBand ? (
        <div className={small ? "shrink-0 pb-2" : "shrink-0 pb-[0.75em]"}>
            <SidecarBand strain={strain} now={now} form={form} onHide={() => setHidden(level)} send={send} />
        </div>
    ) : null;
    const cards = (
        <NeedCards
            needs={shown}
            sel={cur}
            small={small}
            reduce={reduce}
            snapNow={snap.now}
            sinceArrived={sinceArrived}
            onSelect={(i) => setPicked({ area: "needs", index: i, key: shown[i].key })}
            onOpen={(i) => openRow("needs", i)}
            send={send}
        />
    );
    const list = (
        <AgentList
            tiles={tiles}
            runs={snap.runs}
            waiting={waiting}
            heavy={heavy}
            bandTone={bandTone}
            sel={cur}
            small={small}
            idle={snap.counts.idle}
            snapNow={snap.now}
            sinceArrived={sinceArrived}
            onSelect={(i) => setPicked({ area: "agents", index: i, key: tiles[i].id })}
            onOpen={(i) => openRow("agents", i)}
        />
    );
    const bottom = (
        <Bottom
            small={small}
            snap={snap}
            review={review}
            slow={slow.length}
            slowOpen={slowShown}
            onSlow={() => setSlowOpen((o) => !o)}
            runs={elsewhere}
            onRuns={() => send({ kind: "run" })}
        />
    );

    return (
        <div
            ref={rootRef}
            data-sidecar-dashboard={form}
            data-sidecar-state={state}
            data-sidecar-frame={frame}
            className={cn("relative flex min-h-0 min-w-0 flex-1 select-none overflow-hidden", small && "flex-col")}
            style={small ? undefined : { fontSize: FULL_ROOT_SIZE }}
        >
            {/* the frame is over the whole window, the title bar too, and takes no clicks; it stays drawn over Resources */}
            <div
                aria-hidden="true"
                data-sidecar-frame-edge
                className="pointer-events-none visible fixed inset-0 z-50 rounded-[var(--sidecar-corner,0px)] transition-[box-shadow] duration-500 motion-reduce:transition-none"
                style={{ boxShadow: FRAME[form][frame] }}
            />
            {small ? (
                <>
                    <div className="shrink-0 px-4 pt-[18px]">
                        <Core small count={count} tone={tone} />
                    </div>
                    {/* the band, the cards and the agents scroll together; the number and the bottom text stay */}
                    <div
                        data-sidecar-scroll
                        className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-4 pt-3.5"
                    >
                        {band}
                        {cards}
                        {list}
                    </div>
                    {bottom}
                </>
            ) : (
                <>
                    {/* a fixed width: whatever arrives on the left never moves or resizes the list */}
                    <div
                        data-sidecar-left
                        className="flex w-[28.25em] shrink-0 flex-col gap-[2em] pb-[2.25em] pl-[3em] pt-[3.5em]"
                    >
                        <div className="shrink-0 pr-[2.25em]">
                            <Core small={false} count={count} tone={tone} />
                        </div>
                        <div
                            data-sidecar-scroll
                            className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden pr-[2.25em]"
                        >
                            {band}
                            {cards}
                        </div>
                        {bottom}
                    </div>
                    {list}
                </>
            )}
        </div>
    );
});

// ---- The number ----

// How many urgent things wait on you, in the colour that says how: `error` when one failed, `warning`, `muted` at 0. A word
// beside it, singular only at 1.
function Core(props: { small: boolean; count: number; tone: "error" | "muted" | "warning" }) {
    const { small, count, tone } = props;
    return (
        <div className={cn("flex items-end", small ? "gap-2.5" : "gap-[1.125em]")}>
            <span
                data-sidecar-core={count}
                data-core-tone={tone}
                className={cn(
                    "font-semibold leading-[0.9] tabular-nums transition-colors duration-500 motion-reduce:transition-none",
                    small ? "text-[64px]" : "text-[10.5em]",
                    TEXT[tone]
                )}
            >
                {count}
            </span>
            <span
                data-sidecar-core-word
                className={cn(
                    "transition-colors duration-500 motion-reduce:transition-none",
                    small ? "text-[16px]" : "pb-[0.3333em] text-[1.5em]",
                    TEXT[tone]
                )}
            >
                {count === 1 ? "needs you" : "need you"}
            </span>
        </div>
    );
}

// ---- Dots ----

// the status dot: it pings while it waits on you or failed, and the ring is gone under reduced motion
function Dot(props: { tone: Tone; ping: boolean; size: string; ring: string }) {
    return (
        <span aria-hidden="true" className={cn("relative shrink-0", props.size)}>
            {props.ping && (
                <span
                    className={cn(
                        "absolute inset-0 rounded-full opacity-0 animate-sidecar-ping motion-reduce:hidden",
                        props.ring,
                        BORDER[props.tone]
                    )}
                />
            )}
            <span
                className={cn(
                    "absolute inset-0 rounded-full transition-colors duration-500 motion-reduce:transition-none",
                    BG[props.tone]
                )}
            />
        </span>
    );
}

// ---- The items on the left ----

function NeedCards(props: {
    needs: SidecarNeed[];
    sel: DashSel | null;
    small: boolean;
    reduce: boolean;
    snapNow: number;
    sinceArrived: number;
    onSelect: (index: number) => void;
    onOpen: (index: number) => void;
    send: (act: SidecarAct) => void;
}) {
    const { needs, sel, small, reduce } = props;
    return (
        // the list stays mounted when empty, so the first card after a calm screen arrives on the spring too
        <div
            role="listbox"
            aria-label="Needs you"
            aria-hidden={needs.length === 0 ? true : undefined}
            className="flex shrink-0 flex-col"
        >
            {/* a card arrives on the spring and leaves at once: no exit is set */}
            <AnimatePresence initial={false}>
                {needs.map((need, i) => (
                    <motion.div
                        key={need.key}
                        role="presentation"
                        variants={springReveal}
                        initial={reduce ? false : "initial"}
                        animate="animate"
                        // the gap below a card is this wrapper's padding, since the reveal opens its height
                        className={cn("shrink-0 overflow-hidden", small ? "pb-2" : "pb-[0.75em]")}
                    >
                        <NeedCard
                            need={need}
                            small={small}
                            selected={sel?.area === "needs" && sel.index === i}
                            age={ageText(need.since, props.snapNow, props.sinceArrived)}
                            onSelect={() => props.onSelect(i)}
                            onOpen={() => props.onOpen(i)}
                            send={props.send}
                        />
                    </motion.div>
                ))}
            </AnimatePresence>
        </div>
    );
}

// A card: a `warning` border over `askingbg` while it waits on you, `error` over `errorbg` once it failed; a sent one and
// one that can wait are quiet (the plain border, no tint, no ping). The selection is an inset `accent` ring on any of them:
// an outer one would be clipped by the list.
function NeedCard(props: {
    need: SidecarNeed;
    small: boolean;
    selected: boolean;
    age: string;
    onSelect: () => void;
    onOpen: () => void;
    send: (act: SidecarAct) => void;
}) {
    const { need, small, selected } = props;
    const failed = need.failed === true && need.slow !== true;
    const ping = needPings(need);
    const tone: Tone = failed ? "error" : "warning";
    const big = needTextSize(need.text) === "big";
    return (
        <div
            role="option"
            aria-selected={selected}
            data-sidecar-need={need.key}
            data-need-kind={need.kind}
            data-need-failed={need.failed === true ? "true" : "false"}
            data-need-slow={need.slow === true ? "true" : undefined}
            data-selected={selected ? "true" : undefined}
            onClick={props.onSelect}
            onDoubleClick={props.onOpen}
            className={cn(
                "flex flex-col border",
                small
                    ? "gap-2 rounded-lg px-3.5 pb-3.5 pt-3"
                    : "gap-[0.75em] rounded-[0.5em] px-[1.375em] pb-[1.375em] pt-[1.25em]",
                failed ? "border-error bg-errorbg" : ping ? "border-warning bg-askingbg" : "border-border",
                selected && "ring-2 ring-inset ring-accent"
            )}
        >
            <div
                className={cn("flex items-baseline", small ? "gap-2 text-[12.5px]" : "gap-[0.6667em] text-[0.9375em]")}
            >
                <span className="flex shrink-0 items-center self-center">
                    <Dot
                        tone={tone}
                        ping={ping}
                        size={small ? "h-2 w-2" : "h-[0.6667em] w-[0.6667em]"}
                        ring={small ? "border-[1.5px]" : "border-2"}
                    />
                </span>
                <div className="min-w-0 flex-1">
                    <NeedHead need={need} age={props.age} />
                </div>
            </div>
            {/* the board's size up to 90 characters; a longer question is set smaller and cut, the whole of it in the title */}
            <span
                data-need-text
                className={cn(
                    "break-words font-medium",
                    small
                        ? big
                            ? "text-[18px] leading-[1.3]"
                            : "line-clamp-5 text-[15px] leading-[1.3]"
                        : big
                          ? "text-[1.875em] leading-[1.25]"
                          : "line-clamp-6 text-[1.375em] leading-[1.3]"
                )}
                title={need.text}
            >
                {need.text}
            </span>
            <NeedButtons need={need} send={props.send} small={small} />
        </div>
    );
}

// ---- The agents' list ----

function AgentList(props: {
    tiles: SidecarTile[];
    runs: SidecarRunBox[] | undefined;
    waiting: ReadonlySet<string>;
    heavy: ReadonlyMap<string, SidecarHeavy>;
    bandTone: "warning" | "error";
    sel: DashSel | null;
    small: boolean;
    idle: number;
    snapNow: number;
    sinceArrived: number;
    onSelect: (index: number) => void;
    onOpen: (index: number) => void;
}) {
    const { tiles, small } = props;
    const rows = tiles.map((t) => agentRow(t, props.runs, props.waiting, props.snapNow, props.sinceArrived));
    // the full form names each state once, over its group, so a line's name keeps the room its state word took; the small
    // form already has the state on a line of its own under the name
    const sections = small ? [] : agentSections(rows);
    return (
        <section
            role="listbox"
            aria-label="Agents"
            data-sidecar-list
            className={cn(
                "flex min-w-0 flex-col",
                small
                    ? "-mx-1.5 shrink-0"
                    : "flex-1 overflow-y-auto overflow-x-hidden pb-[2.25em] pl-[0.75em] pr-[2.25em] pt-[2.875em]"
            )}
        >
            {tiles.length === 0 && (
                <div
                    data-sidecar-empty
                    className={cn("text-muted", small ? "px-1.5 py-2 text-[13px]" : "px-[0.75em] text-[1.125em]")}
                >
                    {emptyListText(props.idle)}
                </div>
            )}
            {tiles.map((t, i) => {
                const h = props.heavy.get(t.id);
                const head = small ? undefined : sections.find((s) => s.start === i);
                return (
                    <Fragment key={t.id}>
                        {head != null && (
                            <div
                                data-sidecar-group={head.group}
                                className={cn(
                                    "flex shrink-0 items-baseline gap-[0.5em] px-[0.75em] pb-[0.125em] text-[1em] tabular-nums",
                                    head.start > 0 && "mt-[0.75em]",
                                    TEXT[head.tone]
                                )}
                            >
                                <span>{head.label}</span> <span className="text-muted">{head.count}</span>
                            </div>
                        )}
                        <AgentLine
                            tile={t}
                            row={rows[i]}
                            heavy={h != null ? heavyLine(h) : ""}
                            heavyTone={props.bandTone}
                            small={small}
                            selected={props.sel?.area === "agents" && props.sel.index === i}
                            onSelect={() => props.onSelect(i)}
                            onOpen={() => props.onOpen(i)}
                        />
                    </Fragment>
                );
            })}
        </section>
    );
}

// One line: dot, name, the run's bar (a lead's), what it adds to its group's state and the age; the small form puts the
// whole state and the age under the name. The selected line's name wraps whole. Hovering a lead's line shows its run's
// title. A heavy agent has a line of its own under that while the band shows.
function AgentLine(props: {
    tile: SidecarTile;
    row: AgentRow;
    heavy: string;
    heavyTone: "warning" | "error";
    small: boolean;
    selected: boolean;
    onSelect: () => void;
    onOpen: () => void;
}) {
    const { tile, row, small, selected } = props;
    const extra = rowExtra(row);
    return (
        <div
            role="option"
            aria-selected={selected}
            data-sidecar-agent={tile.id}
            data-agent-tone={row.tone}
            data-agent-state={row.state}
            data-selected={selected ? "true" : undefined}
            onClick={props.onSelect}
            onDoubleClick={props.onOpen}
            title={row.run != null ? row.run.title : tile.name}
            className={cn(
                "flex shrink-0 items-center rounded-md",
                small ? "min-h-[44px] gap-2.5 px-1.5" : "min-h-[4.5em] gap-[1.125em] px-[0.75em]",
                selected && "bg-accentbg"
            )}
        >
            <Dot
                tone={row.tone}
                ping={row.ping}
                size={small ? "h-2 w-2" : "h-[0.75em] w-[0.75em]"}
                ring={small ? "border-[1.5px]" : "border-2"}
            />
            <div className="flex min-w-0 flex-1 flex-col">
                {/* the selected line shows its whole name, the others cut it to one line */}
                <span
                    data-sidecar-agent-name
                    className={cn(
                        selected ? "whitespace-normal break-words" : "truncate",
                        small ? "text-[14px] leading-[19px]" : "text-[1.4375em] leading-[1.3]",
                        selected && !small && "py-[0.3em]"
                    )}
                >
                    {tile.name}
                </span>
                {small && (
                    <span className={cn("truncate text-[12px] leading-4 tabular-nums", TEXT[row.tone])}>
                        <span data-sidecar-agent-state>{row.state}</span>
                        {row.age !== "" && (
                            <>
                                {" · "}
                                <span data-sidecar-agent-age>{row.age}</span>
                            </>
                        )}
                    </span>
                )}
                {props.heavy !== "" && (
                    <span
                        data-sidecar-heavy-line
                        className={cn(
                            "truncate font-semibold tabular-nums",
                            small ? "text-[12px] leading-4" : "text-[0.875em] leading-[1.4]",
                            TEXT[props.heavyTone]
                        )}
                    >
                        {props.heavy}
                    </span>
                )}
            </div>
            {row.run != null && row.run.total > 0 && <RunBar run={row.run} small={small} />}
            {!small && (
                <>
                    {/* its group's heading says the state; the line keeps what it adds (`+944 −13`, `run · 7 of 9`) */}
                    {extra !== "" && (
                        <span
                            data-sidecar-agent-state
                            className={cn("shrink-0 text-[1.125em] tabular-nums", TEXT[row.tone])}
                        >
                            {extra}
                        </span>
                    )}
                    <span
                        data-sidecar-agent-age
                        className="w-[4em] shrink-0 text-right text-[1.125em] tabular-nums text-muted"
                    >
                        {row.age}
                    </span>
                </>
            )}
        </div>
    );
}

// the run's bar, one segment a task: the done ones dim, the one it is on bright (`error` once the run failed), the rest the
// border's. The gap between segments narrows with their number, so a long run never squeezes a segment to nothing.
function RunBar(props: { run: SidecarRunBox; small: boolean }) {
    const { run, small } = props;
    return (
        <span
            data-sidecar-run-bar={run.id}
            className={cn("flex shrink-0 pt-[3px]", small ? "w-16" : "w-[6em]")}
            style={{ gap: `min(3px, ${40 / run.total}%)` }}
        >
            {Array.from({ length: run.total }, (_, i) => (
                <span
                    key={i}
                    className={cn(
                        "h-[5px] flex-1 rounded-[1px]",
                        i < run.done
                            ? "bg-success/45"
                            : i === run.done
                              ? run.failed
                                  ? "bg-error"
                                  : "bg-success"
                              : "bg-border"
                    )}
                />
            ))}
        </span>
    );
}

// ---- The bottom text ----

// the counts, then `1 can wait` and `1 run` (each left out at 0), then the plan windows, a bar each. The full form gives
// each its own line; the small form puts the buttons after the counts. The buttons never keep focus: Enter belongs to the dashboard.
function Bottom(props: {
    small: boolean;
    snap: SidecarSnapshot;
    review: number;
    slow: number;
    slowOpen: boolean;
    onSlow: () => void;
    runs: number;
    onRuns: () => void;
}) {
    const { small, snap } = props;
    const link = "cursor-pointer p-0 text-foreground underline underline-offset-[3px] hover:text-accent";
    const canWait =
        props.slow > 0 ? (
            <button
                {...press}
                data-sidecar-canwait={props.slow}
                aria-expanded={props.slowOpen}
                onClick={props.onSlow}
                className={link}
            >
                {props.slow} can wait
            </button>
        ) : null;
    const runs =
        props.runs > 0 ? (
            <button {...press} data-sidecar-runs-elsewhere={props.runs} onClick={props.onRuns} className={link}>
                {props.runs === 1 ? "1 run" : `${props.runs} runs`}
            </button>
        ) : null;
    const counts = `${snap.counts.working} working · ${props.review} for review · ${snap.counts.idle} idle`;
    const usage = (
        <div data-sidecar-usage className="flex flex-wrap items-center gap-x-[1.2em]">
            <UsageMeter label="5h" pct={snap.usage?.fiveHourPct} />
            <UsageMeter label="Week" pct={snap.usage?.weekPct} />
        </div>
    );
    if (small) {
        return (
            <div
                data-sidecar-bottom
                className="shrink-0 px-4 pb-3 pt-3.5 text-[12px] leading-[18px] tabular-nums text-muted"
            >
                <div data-sidecar-counts>
                    {counts}
                    {canWait != null && <> · {canWait}</>}
                    {runs != null && <> · {runs}</>}
                </div>
                {usage}
            </div>
        );
    }
    return (
        <div data-sidecar-bottom className="shrink-0 pr-[2.25em]">
            <div className="text-[0.9375em] leading-[1.6] tabular-nums text-muted">
                <div data-sidecar-counts>{counts}</div>
                {canWait != null && <div>{canWait}</div>}
                {runs != null && <div>{runs}</div>}
                {usage}
            </div>
        </div>
    );
}
