// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Overview's two charts (board Dashboard.dc.html), each one series on one axis, drawn as inline SVG from tokens:
// mistakes per message by week (a line) and the level by week (a step line over the four levels). Thin marks (2px line,
// round joins), a recessive hairline grid, the latest week ringed and a hover that names the week under the pointer;
// every number is also in a table a screen reader gets. The scales are studywords.ts's.

import { useState, type MouseEvent, type ReactNode } from "react";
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
