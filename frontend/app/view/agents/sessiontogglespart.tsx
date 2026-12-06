// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The MCP servers and Skills parts of the Agent rail's session breakdown, under Context: a live Claude agent's own MCP
// servers and skills, each with a switch. sessiontoggles.ts is the model (the snapshot's shape, when a toggle has
// landed, why a switch is blocked); this asks the session for its snapshot when the breakdown opens and on Refresh,
// then once a second while a switch waits on the session, and draws what the session reports. Mounted only while the
// breakdown is open, so nothing polls behind a folded tile.

import { foldReveal } from "@/app/element/motiontokens";
import { SkeletonLine } from "@/app/element/skeleton";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { cn, fireAndForget } from "@/util/util";
import { Globe } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { PART_BTN, PART_SECONDARY_BTN, PartHeading } from "./sectionlabel";
import {
    changeKey,
    everyProjectAsk,
    isPending,
    mcpOn,
    mcpSwitchBlock,
    NO_STREAM_REASON,
    NOT_SHOWN_NOTE,
    onCount,
    parseSessionSnapshot,
    partErrors,
    SESSION_ANSWER_MS,
    sessionView,
    settleChanges,
    skillOn,
    skillSwitchBlock,
    type RowChange,
    type SessionMcpServer,
    type SessionSkill,
    type SessionSnapshot,
    type SessionView,
    type ToggleAsk,
    type TogglePart,
} from "./sessiontoggles";
import { Toggle } from "./settingsui";

// how often a taken request re-reads wavesrv's copy while it waits on the mod
const POLL_MS = 400;
// how often a pending toggle asks for a fresh snapshot: a settings write reaches the session in about 3 s, so the
// first snapshot after a toggle can predate it
const TOGGLE_ASK_MS = 1000;
// the skills listed before "+N more": a session can have forty, and the rail is 300px wide
const SKILLS_SHOWN = 8;

const META = "flex-none text-[10.5px] text-muted";

type Request = { at: number; taken: boolean | null };
type Held = { ts: number; snapshot: SessionSnapshot | null };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readSnapshot(blockId: string): Promise<Held> {
    const got = await RpcApi.GetClaudeSessionCommand(TabRpcClient, { blockid: blockId });
    return { ts: got.ts, snapshot: got.ts > 0 ? parseSessionSnapshot(got.snapshot) : null };
}

const errorText = (e: unknown) => String((e as Error)?.message ?? e);

// one request per mount and per Refresh, and one a second while polling; the last snapshot wavesrv holds is drawn
// whatever the answer
function useSessionSnapshot(blockId: string, polling: boolean) {
    const [req, setReq] = useState<Request | null>(null);
    const [held, setHeld] = useState<Held>({ ts: 0, snapshot: null });
    const [now, setNow] = useState(() => Date.now());
    const [asks, setAsks] = useState(0);
    useEffect(() => {
        let live = true;
        const at = Date.now();
        setReq({ at, taken: null });
        // a poll that fails still ends the wait on time
        const deadline = setTimeout(() => live && setNow(Date.now()), SESSION_ANSWER_MS);
        const read = async (): Promise<number> => {
            const got = await readSnapshot(blockId);
            if (live && got.ts > 0) {
                setHeld(got);
            }
            return got.ts;
        };
        fireAndForget(async () => {
            // a request that fails reads as one the mod did not take; the last snapshot still draws
            let taken = false;
            try {
                taken = await RpcApi.RequestClaudeSessionCommand(TabRpcClient, { blockid: blockId });
            } catch (e) {
                console.error(`ask block ${blockId}'s session for a snapshot`, e);
            }
            if (live) {
                setReq({ at, taken });
            }
            let ts = await read();
            while (live && sessionView(at, taken, ts, Date.now()) === "waiting") {
                await sleep(POLL_MS);
                ts = live ? await read() : ts;
            }
            if (live) {
                setNow(Date.now());
            }
        });
        return () => {
            live = false;
            clearTimeout(deadline);
        };
    }, [blockId, asks]);
    // quietly, so the parts do not swap to waiting each second; the tick also moves the clock a toggle times out on
    useEffect(() => {
        if (!polling) {
            return;
        }
        let live = true;
        fireAndForget(async () => {
            while (live) {
                try {
                    await RpcApi.RequestClaudeSessionCommand(TabRpcClient, { blockid: blockId });
                    await sleep(TOGGLE_ASK_MS);
                    const got = await readSnapshot(blockId);
                    if (live && got.ts > 0) {
                        setHeld((prev) => (prev.ts === got.ts ? prev : got));
                    }
                } catch (e) {
                    console.error(`ask block ${blockId}'s session for a snapshot after a toggle`, e);
                    await sleep(TOGGLE_ASK_MS);
                }
                if (live) {
                    setNow(Date.now());
                }
            }
        });
        return () => {
            live = false;
        };
    }, [blockId, polling]);
    const view: SessionView =
        req == null || req.taken == null ? "waiting" : sessionView(req.at, req.taken, held.ts, now);
    return { view, held, taken: req?.taken ?? null, now, refresh: () => setAsks((n) => n + 1) };
}

type Toggles = {
    changes: Record<string, RowChange>;
    taken: boolean | null;
    // send resolves to the reason the toggle did not go out, or null when it did
    toggle: (ask: ToggleAsk, send: () => Promise<string | null>) => void;
};

// blockId: the live agent's terminal block, whose arc mod answers
export function SessionTogglesPart({ blockId }: { blockId: string }) {
    const [changes, setChanges] = useState<Record<string, RowChange>>({});
    const { view, held, taken, now, refresh } = useSessionSnapshot(blockId, isPending(changes));
    const snapshot = held.snapshot;
    useEffect(() => setChanges((prev) => settleChanges(prev, held.ts, held.snapshot, now)), [held, now]);
    const toggle = (ask: ToggleAsk, send: () => Promise<string | null>) => {
        const key = changeKey(ask.part, ask.name);
        setChanges((prev) => ({ ...prev, [key]: { phase: "pending", ask } }));
        fireAndForget(async () => {
            let failure: string | null;
            try {
                failure = await send();
            } catch (e) {
                console.error(`toggle ${key}`, e);
                failure = errorText(e);
            }
            if (failure != null) {
                setChanges((prev) => ({ ...prev, [key]: { phase: "failed", text: failure } }));
            }
        });
    };
    const toggles: Toggles = { changes, taken, toggle };
    return (
        <div data-rail-session-toggles data-session-view={view} className="flex flex-col">
            {snapshot == null ? (
                <NoSnapshot view={view} onRetry={refresh} />
            ) : (
                <>
                    <McpPart blockId={blockId} snapshot={snapshot} toggles={toggles} />
                    <SkillsPart snapshot={snapshot} toggles={toggles} />
                    <div className="mt-[4px] flex items-center gap-[6px] text-[10.5px] text-muted">
                        <span data-session-unanswered={view === "unanswered" || undefined} className="flex-1">
                            {view === "unanswered" ? "The session did not answer: its last report." : null}
                        </span>
                        <button
                            type="button"
                            data-session-refresh
                            disabled={view === "waiting"}
                            title="Ask the session for its skills and MCP servers again"
                            onClick={refresh}
                            className={cn(PART_BTN, "-mr-[6px]")}
                        >
                            {view === "waiting" ? "Asking…" : "Refresh"}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}

// before the session's first report: a skeleton while asking, else why there is none and Try again
function NoSnapshot({ view, onRetry }: { view: SessionView; onRetry: () => void }) {
    return (
        <>
            <PartHeading label="MCP servers · Skills" figure="" className="mb-[8px] mt-[18px]" />
            {view === "waiting" ? (
                <div data-session-waiting className="flex flex-col gap-[8px] py-[4px]">
                    <SkeletonLine className="h-[10px] w-3/4" />
                    <SkeletonLine className="h-[10px] w-1/2" />
                </div>
            ) : (
                <div data-session-unanswered className="flex flex-col items-start gap-[6px]">
                    <p className="text-[11px] leading-[1.5] text-muted">
                        The session's arcterm mod did not answer, so its skills and MCP servers are unknown.
                    </p>
                    <button type="button" data-session-retry onClick={onRetry} className={PART_SECONDARY_BTN}>
                        Try again
                    </button>
                </div>
            )}
        </>
    );
}

// what a toggled row says under it: why the change did not land, or that the session never showed it. it folds in
// and out as the breakdown's rows do
function ChangeNote({ change }: { change: RowChange | undefined }) {
    const text = change?.phase === "failed" ? change.text : change?.phase === "timedout" ? NOT_SHOWN_NOTE : null;
    return (
        <AnimatePresence initial={false}>
            {text != null ? (
                <motion.div key="note" variants={foldReveal} initial="initial" animate="animate" exit="exit">
                    <div
                        data-toggle-failed={change?.phase === "failed" || undefined}
                        data-toggle-timedout={change?.phase === "timedout" || undefined}
                        className={cn(
                            "whitespace-pre-wrap pb-[4px] text-[10.5px] leading-[1.45]",
                            change?.phase === "failed" ? "text-error" : "text-muted"
                        )}
                    >
                        {text}
                    </div>
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}

function PartErrors({ snapshot, part }: { snapshot: SessionSnapshot; part: TogglePart }) {
    const errors = partErrors(snapshot.errors, part);
    return errors.length > 0 ? (
        <p
            data-session-part-error={part}
            className="mb-[4px] whitespace-pre-wrap text-[10.5px] leading-[1.45] text-muted"
        >
            {errors.join("\n")}
        </p>
    ) : null;
}

// the switch shows the session's state, never the asked one: a pending row keeps it until the session reports
function RowSwitch({
    on,
    label,
    block,
    change,
    onToggle,
}: {
    on: boolean;
    label: string;
    block: string | null;
    change: RowChange | undefined;
    onToggle: () => void;
}) {
    const pending = change?.phase === "pending";
    return (
        <>
            {pending ? (
                <span data-toggle-pending className={META}>
                    pending
                </span>
            ) : null}
            <Toggle
                on={on}
                onToggle={onToggle}
                label={label}
                title={block ?? undefined}
                disabled={block != null || pending}
                data-session-switch
            />
        </>
    );
}

const ROW = "flex min-w-0 items-center gap-[7px] py-[4px]";

function McpPart({ blockId, snapshot, toggles }: { blockId: string; snapshot: SessionSnapshot; toggles: Toggles }) {
    const toggle = (server: string, on: boolean) =>
        toggles.toggle({ part: "mcp", name: server, on, at: Date.now() }, async () =>
            (await RpcApi.SetClaudeMcpServerCommand(TabRpcClient, { blockid: blockId, server, enable: on }))
                ? null
                : NO_STREAM_REASON
        );
    return (
        <div data-session-part="mcp" className="flex flex-col">
            <PartHeading label="MCP servers" figure={onCount(snapshot.mcp, mcpOn)} className="mb-[4px] mt-[18px]" />
            <PartErrors snapshot={snapshot} part="mcp" />
            {snapshot.mcp.map((s: SessionMcpServer) => {
                const toggleName = s.toggleName;
                const change = toggleName ? toggles.changes[changeKey("mcp", toggleName)] : undefined;
                const on = mcpOn(s);
                const tokens = s.tools.reduce((n, t) => n + t.tokens, 0);
                return (
                    <div
                        key={s.name}
                        data-session-mcp={s.name}
                        data-toggle-name={toggleName}
                        data-toggle-phase={change?.phase}
                        className="flex flex-col"
                    >
                        <div
                            className={ROW}
                            title={s.connected ? `${s.tools.length} tools · ${tokens} tokens` : s.message}
                        >
                            <span
                                aria-hidden
                                className={cn(
                                    "h-[6px] w-[6px] flex-none rounded-full",
                                    s.connected ? "bg-success" : "bg-ink-faint"
                                )}
                            />
                            <span
                                className={cn(
                                    "min-w-0 flex-1 truncate text-[11.5px] font-medium",
                                    on ? "text-secondary" : "text-muted"
                                )}
                            >
                                {s.name}
                            </span>
                            <span className={META}>{s.connected ? "connected" : (s.reason ?? "not connected")}</span>
                            <RowSwitch
                                on={on}
                                label={`${s.name} in this session`}
                                block={mcpSwitchBlock(toggles.taken, s)}
                                change={change}
                                onToggle={() => toggleName && toggle(toggleName, !on)}
                            />
                        </div>
                        <ChangeNote change={change} />
                    </div>
                );
            })}
        </div>
    );
}

// the switch writes this project's local settings; the globe writes the user settings, for every project
function SkillsPart({ snapshot, toggles }: { snapshot: SessionSnapshot; toggles: Toggles }) {
    const [showAll, setShowAll] = useState(false);
    const toggle = (skill: string, scope: "project" | "user", on: boolean) =>
        toggles.toggle({ part: "skills", name: skill, on, at: Date.now() }, async () => {
            await RpcApi.SetClaudeSkillOverrideCommand(TabRpcClient, { cwd: snapshot.cwd, skill, scope, on });
            return null;
        });
    const skills = snapshot.skills;
    const shown = showAll ? skills : skills.slice(0, SKILLS_SHOWN);
    return (
        <div data-session-part="skills" className="flex flex-col">
            <PartHeading label="Skills" figure={onCount(skills, skillOn)} className="mb-[4px] mt-[14px]" />
            <PartErrors snapshot={snapshot} part="skills" />
            {shown.map((s: SessionSkill) => {
                const change = toggles.changes[changeKey("skills", s.name)];
                const block = skillSwitchBlock(toggles.taken, s);
                const every = everyProjectAsk(s);
                const on = skillOn(s);
                return (
                    <div
                        key={s.name}
                        data-session-skill={s.name}
                        data-skill-state={s.state}
                        data-skill-scope={s.scope}
                        data-toggle-phase={change?.phase}
                        className="flex flex-col"
                    >
                        <div title={s.description || undefined} className={ROW}>
                            <span
                                className={cn(
                                    "min-w-0 flex-1 truncate text-[11.5px] font-medium",
                                    on ? "text-secondary" : "text-muted"
                                )}
                            >
                                {s.name}
                            </span>
                            <span
                                data-skill-scope-text={s.scope}
                                title={s.scope ? `Set in the ${s.scope} settings` : undefined}
                                className={cn(META, "max-w-[72px] truncate")}
                            >
                                {s.scope ?? s.plugin ?? s.source}
                            </span>
                            <button
                                type="button"
                                data-session-every-project={every.on ? "on" : "off"}
                                aria-label={every.title}
                                title={block ?? every.title}
                                disabled={block != null || change?.phase === "pending"}
                                onClick={() => toggle(s.name, "user", every.on)}
                                className="inline-flex h-[20px] w-[20px] flex-none cursor-pointer items-center justify-center rounded-[6px] text-muted hover:bg-surface-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent"
                            >
                                <Globe size={12} aria-hidden />
                            </button>
                            <RowSwitch
                                on={on}
                                label={`${s.name} in this project`}
                                block={block}
                                change={change}
                                onToggle={() => toggle(s.name, "project", !on)}
                            />
                        </div>
                        <ChangeNote change={change} />
                    </div>
                );
            })}
            {!showAll && skills.length > SKILLS_SHOWN ? (
                <button
                    type="button"
                    data-session-skills-more
                    onClick={() => setShowAll(true)}
                    className="mt-[2px] w-fit cursor-pointer text-[10.5px] font-semibold text-accent-soft"
                >
                    +{skills.length - SKILLS_SHOWN} more
                </button>
            ) : null}
        </div>
    );
}
