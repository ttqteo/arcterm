// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Overview's charts (board Dashboard.dc.html), drawn as inline SVG from tokens: mistakes per message by week (a line)
// and the level by week (a step line over the four levels), each one series on one axis, and under them, once there is a
// monthly test result, the test's level by month (one line per skill over A2-C1, the one chart with three series).
// Thin marks (2px line, round joins), a recessive hairline grid, the latest week ringed and a hover that names the week
// under the pointer; every number is also in a table a screen reader gets. The scales are studywords.ts's and, for the
// test, studytest.ts's.

import { cn } from "@/util/util";
import { useState, type MouseEvent, type ReactNode } from "react";
import { monthLabel, TEST_SKILLS, testChart, type TestSkill } from "./studytest";
import {
    chartLevelRows,
    chartTicks,
    levelSeries,
    lineSeries,
    niceMax,
    tickLabel,
    weekLabel,
    type ChartBox,
    type ChartPoint,
} from "./studywords";

const BOX: ChartBox = { width: 520, height: 150, left: 32, right: 8, top: 20, bottom: 40 };
// the level names are wider than a number, so that plot starts further right
const LEVEL_BOX: ChartBox = { ...BOX, left: 64 };

const AXIS_TEXT = "fill-muted text-[10px]";

function Figure({ id, title, note, children }: { id: string; title: string; note: string; children: ReactNode }) {
    return (
        <figure
            data-study-chart={id}
            className="m-0 flex min-w-0 flex-col gap-[8px] rounded-[12px] border border-border px-[16px] py-[14px]"
        >
            <figcaption className="flex justify-between gap-[8px] text-[12.5px]">
                <span>{title}</span>
                <span className="text-[11px] text-muted">{note}</span>
            </figcaption>
            {children}
        </figure>
    );
}

function Empty({ children }: { children: ReactNode }) {
    return (
        <div data-study-chart-empty className="flex h-[150px] items-center text-[12.5px] leading-[1.5] text-muted">
            {children}
        </div>
    );
}

// the week under the pointer: the plot is one transparent rect, so a point is found by its x, not by aiming at a mark
function useHover(points: ChartPoint[], box: ChartBox) {
    const [at, setAt] = useState<number | null>(null);
    const onMove = (e: MouseEvent<SVGRectElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (r.width === 0 || points.length === 0) {
            return;
        }
        const x = box.left + ((e.clientX - r.left) / r.width) * (box.width - box.right - box.left);
        let best = 0;
        for (let i = 1; i < points.length; i++) {
            if (Math.abs(points[i].x - x) < Math.abs(points[best].x - x)) {
                best = i;
            }
        }
        setAt(best);
    };
    return { at: at != null && at < points.length ? at : null, onMove, onLeave: () => setAt(null) };
}

// the tooltip sits over the figure at the point's place in the viewBox; near an edge it hangs inward so it is not cut
function Tip({ x, y, box, children }: { x: number; y: number; box: ChartBox; children: ReactNode }) {
    const side = x > box.width * 0.7 ? "-100%" : x < box.width * 0.3 ? "0%" : "-50%";
    return (
        <div
            data-study-chart-tip
            role="status"
            style={{
                left: `${(x / box.width) * 100}%`,
                top: `${(y / box.height) * 100}%`,
                transform: `translate(${side}, -130%)`,
            }}
            className="pointer-events-none absolute z-[1] whitespace-nowrap rounded-[6px] border border-edge-mid bg-surface-raised px-[8px] py-[4px] text-[11.5px] text-primary tabular-nums"
        >
            {children}
        </div>
    );
}

function A11yTable({ caption, head, rows }: { caption: string; head: [string, string]; rows: [string, string][] }) {
    return (
        <table className="sr-only">
            <caption>{caption}</caption>
            <thead>
                <tr>
                    <th>{head[0]}</th>
                    <th>{head[1]}</th>
                </tr>
            </thead>
            <tbody>
                {rows.map(([a, b]) => (
                    <tr key={a}>
                        <td>{a}</td>
                        <td>{b}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

export function MistakesChart({ weeks }: { weeks: StudyWeekPoint[] }) {
    const values = weeks.map((w) => w.mistakespermsg);
    const max = niceMax(Math.max(0, ...values));
    const series = lineSeries(values, BOX, max);
    const ticks = chartTicks(
        weeks.map((w) => w.week),
        BOX
    );
    const hover = useHover(series.points, BOX);
    const grid = [0, max / 2, max];
    const last = series.points.at(-1);
    const at = hover.at;
    return (
        <Figure id="mistakes" title="Mistakes per message, by week" note={weeks.length > 0 ? "lower is better" : ""}>
            {weeks.length === 0 ? (
                <Empty>Your first week of messages draws this line.</Empty>
            ) : (
                <div className="relative">
                    <svg
                        viewBox={`0 0 ${BOX.width} ${BOX.height}`}
                        width="100%"
                        height={BOX.height}
                        role="img"
                        aria-label={`Line chart of mistakes per message over ${weeks.length} ${weeks.length === 1 ? "week" : "weeks"}`}
                    >
                        <g className="stroke-border" strokeWidth={1}>
                            {grid.map((v) => {
                                const y = series.floor - (v / max) * (series.floor - series.top);
                                return <line key={v} x1={BOX.left} y1={y} x2={BOX.width - BOX.right} y2={y} />;
                            })}
                        </g>
                        <g className={AXIS_TEXT}>
                            {grid.map((v) => (
                                <text key={v} x={0} y={series.floor - (v / max) * (series.floor - series.top) + 4}>
                                    {tickLabel(v)}
                                </text>
                            ))}
                            {ticks.map((t, i) => (
                                <text
                                    key={t.label}
                                    x={t.x}
                                    y={series.floor + 24}
                                    textAnchor={
                                        i === 0 && ticks.length > 1
                                            ? "start"
                                            : i === ticks.length - 1
                                              ? "end"
                                              : "middle"
                                    }
                                >
                                    {t.label}
                                </text>
                            ))}
                        </g>
                        {series.points.length > 1 ? (
                            <polyline
                                points={series.path}
                                fill="none"
                                strokeWidth={2}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                                className="stroke-accent"
                            />
                        ) : null}
                        {at != null ? (
                            <line
                                x1={series.points[at].x}
                                x2={series.points[at].x}
                                y1={series.top}
                                y2={series.floor}
                                strokeWidth={1}
                                className="stroke-edge-strong"
                            />
                        ) : null}
                        {last != null ? (
                            <circle
                                cx={last.x}
                                cy={last.y}
                                r={4}
                                strokeWidth={2}
                                className="fill-accent stroke-background"
                            />
                        ) : null}
                        {at != null && series.points[at] !== last ? (
                            <circle
                                cx={series.points[at].x}
                                cy={series.points[at].y}
                                r={4}
                                strokeWidth={2}
                                className="fill-accent stroke-background"
                            />
                        ) : null}
                        <rect
                            x={BOX.left}
                            y={0}
                            width={BOX.width - BOX.right - BOX.left}
                            height={BOX.height}
                            fill="transparent"
                            onMouseMove={hover.onMove}
                            onMouseLeave={hover.onLeave}
                        />
                    </svg>
                    {at != null ? (
                        <Tip x={series.points[at].x} y={series.points[at].y} box={BOX}>
                            {weekLabel(weeks[at].week)} · {tickLabel(values[at])} per message
                        </Tip>
                    ) : null}
                    <A11yTable
                        caption="Mistakes per message, by week"
                        head={["Week", "Mistakes per message"]}
                        rows={weeks.map((w) => [w.week, tickLabel(w.mistakespermsg)])}
                    />
                </div>
            )}
        </Figure>
    );
}

export function LevelChart({ weeks }: { weeks: StudyWeekPoint[] }) {
    const levels = weeks.map((w) => w.level);
    const series = levelSeries(levels, LEVEL_BOX);
    const rows = chartLevelRows(LEVEL_BOX);
    const ticks = chartTicks(
        weeks.map((w) => w.week),
        LEVEL_BOX
    );
    // the points skip a week whose level is unknown, so a hover finds its week by the point's x
    const hover = useHover(series.points, LEVEL_BOX);
    const last = series.points.at(-1);
    const at = hover.at;
    const known = weeks.filter((w) => rows.some((r) => r.level === w.level));
    return (
        <Figure id="level" title="Level, by week" note={weeks.length > 0 ? "changes every Monday" : ""}>
            {series.points.length === 0 ? (
                <Empty>The level you wrote at each Monday draws this line.</Empty>
            ) : (
                <div className="relative">
                    <svg
                        viewBox={`0 0 ${LEVEL_BOX.width} ${LEVEL_BOX.height}`}
                        width="100%"
                        height={LEVEL_BOX.height}
                        role="img"
                        aria-label={`Step chart of the level over ${weeks.length} ${weeks.length === 1 ? "week" : "weeks"}`}
                    >
                        <g className="stroke-border" strokeWidth={1}>
                            {rows.map((r) => (
                                <line
                                    key={r.level}
                                    x1={LEVEL_BOX.left}
                                    y1={r.y}
                                    x2={LEVEL_BOX.width - LEVEL_BOX.right}
                                    y2={r.y}
                                />
                            ))}
                        </g>
                        <g className={AXIS_TEXT}>
                            {rows.map((r) => (
                                <text key={r.level} x={0} y={r.y + 4}>
                                    {r.level}
                                </text>
                            ))}
                            {ticks.map((t, i) => (
                                <text
                                    key={t.label}
                                    x={t.x}
                                    y={series.floor + 24}
                                    textAnchor={
                                        i === 0 && ticks.length > 1
                                            ? "start"
                                            : i === ticks.length - 1
                                              ? "end"
                                              : "middle"
                                    }
                                >
                                    {t.label}
                                </text>
                            ))}
                        </g>
                        {series.points.length > 1 ? (
                            <polyline
                                points={series.path}
                                fill="none"
                                strokeWidth={2}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                                className="stroke-accent"
                            />
                        ) : null}
                        {at != null ? (
                            <line
                                x1={series.points[at].x}
                                x2={series.points[at].x}
                                y1={series.top}
                                y2={series.floor}
                                strokeWidth={1}
                                className="stroke-edge-strong"
                            />
                        ) : null}
                        {last != null ? (
                            <circle
                                cx={last.x}
                                cy={last.y}
                                r={4}
                                strokeWidth={2}
                                className="fill-accent stroke-background"
                            />
                        ) : null}
                        {at != null && series.points[at] !== last ? (
                            <circle
                                cx={series.points[at].x}
                                cy={series.points[at].y}
                                r={4}
                                strokeWidth={2}
                                className="fill-accent stroke-background"
                            />
                        ) : null}
                        <rect
                            x={LEVEL_BOX.left}
                            y={0}
                            width={LEVEL_BOX.width - LEVEL_BOX.right - LEVEL_BOX.left}
                            height={LEVEL_BOX.height}
                            fill="transparent"
                            onMouseMove={hover.onMove}
                            onMouseLeave={hover.onLeave}
                        />
                    </svg>
                    {at != null ? (
                        <Tip x={series.points[at].x} y={series.points[at].y} box={LEVEL_BOX}>
                            {weekLabel(known[at]?.week ?? "")} · {known[at]?.level}
                        </Tip>
                    ) : null}
                    <A11yTable
                        caption="Level, by week"
                        head={["Week", "Level"]}
                        rows={weeks.map((w) => [w.week, w.level || "unknown"])}
                    />
                </div>
            )}
        </Figure>
    );
}

// The three skills tell apart by more than colour: each has its own mark, and the legend names them. Skills often land on
// the same level in a month, and drawn on one spot the last would hide the others: each is shifted `dx` sideways (a few
// pixels of the month's x, which the hover and the axis keep), so a tie shows three marks and three lines side by side.
const SKILL_MARK: Record<
    TestSkill,
    { stroke: string; fill: string; shape: "circle" | "square" | "diamond"; dx: number }
> = {
    writing: { stroke: "stroke-figure-1", fill: "fill-figure-1", shape: "circle", dx: -7 },
    reading: { stroke: "stroke-figure-2", fill: "fill-figure-2", shape: "square", dx: 0 },
    listening: { stroke: "stroke-figure-3", fill: "fill-figure-3", shape: "diamond", dx: 7 },
};

function Mark({
    shape,
    x,
    y,
    fill,
    ringed = true,
}: {
    shape: "circle" | "square" | "diamond";
    x: number;
    y: number;
    fill: string;
    ringed?: boolean;
}) {
    const cls = cn(fill, ringed ? "stroke-background" : "stroke-none");
    if (shape === "square") {
        return <rect x={x - 3.5} y={y - 3.5} width={7} height={7} strokeWidth={2} className={cls} />;
    }
    if (shape === "diamond") {
        return (
            <polygon
                points={`${x},${y - 5} ${x + 5},${y} ${x},${y + 5} ${x - 5},${y}`}
                strokeWidth={2}
                strokeLinejoin="round"
                className={cls}
            />
        );
    }
    return <circle cx={x} cy={y} r={4} strokeWidth={2} className={cls} />;
}

export function TestChart({ tests }: { tests: StudyTestResult[] }) {
    const chart = testChart(tests, BOX);
    const hover = useHover(
        chart.xs.map((x) => ({ x, y: chart.floor })),
        BOX
    );
    const at = hover.at;
    const n = chart.months.length;
    const ticks = [...new Set([0, Math.round((n - 1) / 2), n - 1])].filter((i) => i >= 0).sort((a, b) => a - b);
    // the tooltip hangs over the highest mark of the month under the pointer
    const tipY =
        at == null
            ? 0
            : Math.min(
                  ...chart.series.flatMap((s) => s.points.filter((p) => p.month === chart.months[at]).map((p) => p.y)),
                  chart.floor
              );
    return (
        <Figure id="test" title="Level on the monthly test" note="A rough level, not an official one">
            <ul
                data-study-chart-legend
                className="m-0 flex list-none flex-wrap gap-x-[14px] gap-y-[2px] p-0 text-[11.5px] text-secondary"
            >
                {TEST_SKILLS.map((s) => (
                    <li key={s.key} className="flex items-center gap-[5px]">
                        <svg width={12} height={12} aria-hidden>
                            <Mark
                                shape={SKILL_MARK[s.key].shape}
                                x={6}
                                y={6}
                                fill={SKILL_MARK[s.key].fill}
                                ringed={false}
                            />
                        </svg>
                        {s.label}
                    </li>
                ))}
            </ul>
            <div className="relative">
                <svg
                    viewBox={`0 0 ${BOX.width} ${BOX.height}`}
                    width="100%"
                    height={BOX.height}
                    role="img"
                    className="overflow-visible"
                    aria-label={`Line chart of the level on the monthly test over ${n} ${n === 1 ? "month" : "months"}, one line each for writing, reading and listening`}
                >
                    <g className="stroke-border" strokeWidth={1}>
                        {chart.rows.map((r) => (
                            <line key={r.level} x1={BOX.left} y1={r.y} x2={BOX.width - BOX.right} y2={r.y} />
                        ))}
                    </g>
                    <g className={AXIS_TEXT}>
                        {chart.rows.map((r) => (
                            <text key={r.level} x={0} y={r.y + 4}>
                                {r.level}
                            </text>
                        ))}
                        {ticks.map((i, k) => (
                            <text
                                key={chart.months[i]}
                                x={chart.xs[i]}
                                y={chart.floor + 24}
                                textAnchor={
                                    k === 0 && ticks.length > 1 ? "start" : k === ticks.length - 1 ? "end" : "middle"
                                }
                            >
                                {monthLabel(chart.months[i])}
                            </text>
                        ))}
                    </g>
                    {at != null ? (
                        <line
                            x1={chart.xs[at]}
                            x2={chart.xs[at]}
                            y1={chart.top}
                            y2={chart.floor}
                            strokeWidth={1}
                            className="stroke-edge-strong"
                        />
                    ) : null}
                    {chart.series.map((s) =>
                        s.points.length > 1 ? (
                            <polyline
                                key={s.key}
                                data-study-test-line={s.key}
                                points={s.path}
                                transform={`translate(${SKILL_MARK[s.key].dx} 0)`}
                                fill="none"
                                strokeWidth={2}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                                className={SKILL_MARK[s.key].stroke}
                            />
                        ) : null
                    )}
                    {chart.series.map((s) => (
                        <g key={s.key} transform={`translate(${SKILL_MARK[s.key].dx} 0)`}>
                            {s.points.map((p) => (
                                <Mark
                                    key={p.month}
                                    shape={SKILL_MARK[s.key].shape}
                                    x={p.x}
                                    y={p.y}
                                    fill={SKILL_MARK[s.key].fill}
                                />
                            ))}
                        </g>
                    ))}
                    <rect
                        x={BOX.left}
                        y={0}
                        width={BOX.width - BOX.right - BOX.left}
                        height={BOX.height}
                        fill="transparent"
                        onMouseMove={hover.onMove}
                        onMouseLeave={hover.onLeave}
                    />
                </svg>
                {at != null ? (
                    <Tip x={chart.xs[at]} y={tipY} box={BOX}>
                        {monthLabel(chart.months[at])} · Overall {chart.overall[at]}
                        {chart.series.map((s) => {
                            const p = s.points.find((q) => q.month === chart.months[at]);
                            return p == null ? "" : ` · ${s.label} ${p.level}`;
                        })}
                    </Tip>
                ) : null}
                <table className="sr-only">
                    <caption>Level on the monthly test, by month</caption>
                    <thead>
                        <tr>
                            <th>Month</th>
                            <th>Overall</th>
                            {TEST_SKILLS.map((s) => (
                                <th key={s.key}>{s.label}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {chart.months.map((m, i) => (
                            <tr key={m}>
                                <td>{monthLabel(m)}</td>
                                <td>{chart.overall[i]}</td>
                                {chart.series.map((s) => (
                                    <td key={s.key}>{s.points.find((p) => p.month === m)?.level ?? "unknown"}</td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Figure>
    );
}
