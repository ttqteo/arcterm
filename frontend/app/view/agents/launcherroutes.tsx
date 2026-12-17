// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The two rows under the New launcher's card (docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md, section 6): the
// agent chips (Claude Code, Codex…, Terminal), and under them Resume…, a rule and the other ways to start (Quick run,
// Orchestrate, Tool, Council). With a run, a tool or a council picked the agent row goes and the route row starts with
// ‹ Agent instead of Resume…; the resume step also draws no agent row (its title row names the agent), and the route row
// then stands under the card with the larger gap. Their Alt keys are in the tooltips only: the keys work from anywhere in
// the dialog (the dialog's key handler), so none of these is a Tab stop.
//
// The Christmas decor keeps its places: a hat on each agent chip's mark and on each route's corner (RailSantaHat).

import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { ChevronLeft, Network, SquareTerminal, Users, Wrench, Zap } from "lucide-react";
import { RailSantaHat } from "./christmashat";
import type { StartRow, StartRowId } from "./launcher";
import { RuntimeMark } from "./runtimemark";

const altKey = (key: string) => (key ? formatChordString(`Alt:${key}`) : "");

// An agent's or route's mark: an icon for a kind with no brand of its own, the runtime's own mark otherwise.
export function StartMark({ id }: { id: StartRowId }) {
    if (id === "terminal") {
        return <SquareTerminal size={16} strokeWidth={1.8} className="text-ink-mid" />;
    }
    if (id === "quick") {
        return <Zap size={15} strokeWidth={1.8} className="text-ink-mid" />;
    }
    if (id === "orchestrator") {
        return <Network size={15} strokeWidth={1.8} className="text-ink-mid" />;
    }
    if (id === "tool") {
        return <Wrench size={15} strokeWidth={1.8} className="text-ink-mid" />;
    }
    if (id === "council") {
        return <Users size={15} strokeWidth={1.8} className="text-ink-mid" />;
    }
    return (
        <RuntimeMark
            runtime={id}
            className="text-[12px] font-bold text-accent-soft"
            imageClassName="h-4 w-4 rounded-[3px]"
        />
    );
}

// a route's button: grey when it is the pick, borderless
const route = (on: boolean) =>
    cn(
        "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] px-2 text-[12.5px] disabled:cursor-default disabled:opacity-50",
        on
            ? "bg-surface-selected font-semibold text-primary"
            : "text-muted enabled:hover:bg-surface-hover enabled:hover:text-primary"
    );

interface AgentRowProps {
    // the agent rows (kind "agent"), in digit order
    rows: StartRow[];
    // the agent the dialog is on, and whether an agent is the pick (a run or a tool picked leaves no chip on)
    runtime: string;
    isAgent: boolean;
    onPick: (row: StartRow) => void;
}

// The agents, a chip each, under the card. Alt+1–9 pick from anywhere in the dialog.
export function AgentRow({ rows, runtime, isAgent, onPick }: AgentRowProps) {
    return (
        <div data-launcher-agents className="flex min-w-0 shrink-0 items-center gap-0.5 px-3 pb-0.5 pt-2.5">
            <div role="radiogroup" aria-label="Agent" className="flex min-w-0 flex-wrap items-center gap-0.5">
                {rows.map((row) => {
                    const on = isAgent && row.id === runtime;
                    return (
                        <button
                            key={row.id}
                            type="button"
                            tabIndex={-1}
                            role="radio"
                            aria-checked={on}
                            data-start-row={row.id}
                            title={`${row.name}${row.key ? ` (${altKey(row.key)})` : ""}`}
                            onClick={() => onPick(row)}
                            className={cn(
                                "flex h-[30px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-[12.5px]",
                                on
                                    ? "bg-surface-selected font-semibold text-primary"
                                    : "text-muted hover:bg-surface-hover hover:text-primary"
                            )}
                        >
                            <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                                <StartMark id={row.id} />
                                {/* the Christmas decor's hat, as on the nav rail's icons; nothing off the theme */}
                                <RailSantaHat iconSize={16} />
                            </span>
                            {row.name}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

interface RouteRowProps {
    // every Start row; the routes are the ones that are no agent
    rows: StartRow[];
    // a New agent is the pick: the row starts with Resume…; otherwise with ‹ Agent
    isAgent: boolean;
    // the agent chips are drawn right above this row: it keeps the small gap under them, else the larger one under the card
    agentsAbove: boolean;
    // the Start row on show, which is grey
    selected: StartRowId;
    // the agent ‹ Agent goes back to
    agent: StartRow | undefined;
    resume: {
        // this agent has a session in this project
        offered: boolean;
        // the resume step shows
        shown: boolean;
        project: string;
        onOpen: () => void;
    };
    onPick: (row: StartRow) => void;
}

export function RouteRow({ rows, isAgent, agentsAbove, selected, agent, resume, onPick }: RouteRowProps) {
    return (
        // overflow-x only: a route's hat (Christmas decor) rises over the button's top edge
        <div
            data-launcher-routes
            className={cn(
                "flex min-w-0 shrink-0 items-center gap-0.5 overflow-x-clip px-3 pb-3",
                agentsAbove ? "pt-0.5" : "pt-2.5"
            )}
        >
            {isAgent ? (
                <button
                    type="button"
                    tabIndex={-1}
                    data-launcher-resume-open
                    disabled={!resume.offered || resume.shown}
                    title={
                        resume.offered
                            ? `Resume a session in ${resume.project || "this project"} (${altKey("r")})`
                            : "No session of this agent here yet"
                    }
                    onClick={resume.onOpen}
                    className={route(resume.shown)}
                >
                    Resume…
                </button>
            ) : agent != null ? (
                <button
                    type="button"
                    tabIndex={-1}
                    data-launcher-route="agent"
                    title={`Back to a new agent (${altKey(agent.key)})`}
                    onClick={() => onPick(agent)}
                    className={route(false)}
                >
                    <ChevronLeft size={13} strokeWidth={2.2} className="-mx-0.5" />
                    Agent
                </button>
            ) : null}
            <span aria-hidden className="mx-1 h-3.5 w-px shrink-0 bg-edge-mid" />
            {rows
                .filter((r) => r.kind !== "agent")
                .map((r) => (
                    <button
                        key={r.id}
                        type="button"
                        tabIndex={-1}
                        data-start-row={r.id}
                        role="radio"
                        aria-checked={r.id === selected}
                        title={`${r.desc != null ? `${r.name}: ${r.desc}` : r.name}${r.key ? ` (${altKey(r.key)})` : ""}`}
                        onClick={() => onPick(r)}
                        className={cn(route(r.id === selected), "relative")}
                    >
                        {/* a route has no mark of its own: the hat sits on the button's corner */}
                        <RailSantaHat iconSize={16} />
                        {r.name}
                    </button>
                ))}
        </div>
    );
}
