// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Final check's screenshots, every finished round (.superpowers/design/final-shots: Viewer and States
// boards). Opened from the run sheet; everything it shows is derived in finalshotsmodel.ts. The rail's Verify tile opens
// the same viewer (ShotsViewer) on its one round, from verifymodel.ts's verifyShots.

import { MOTION, microFade, springPop, springReveal } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { focusTrapTarget, takeModalFocus } from "@/app/modals/modalfocus";
import { registerModal } from "@/app/modals/modalstack";
import { globalStore } from "@/app/store/jotaiStore";
import { buildFinalShotsBindings } from "@/app/store/keybindings/bindings";
import { useKeybindings } from "@/app/store/keybindings/store";
import { cn } from "@/util/util";
import { Check, ChevronDown, ChevronRight, X } from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
    clampSelection,
    emptyRoundText,
    roundLabel,
    roundTally,
    scenarioTally,
    shotPath,
    shotRounds,
    stepShot,
    stepView,
    type ShotRound,
    type ShotScenario,
    type ShotVerdict,
    type StepView,
} from "./finalshotsmodel";
import { finalShotsViewerOpenAtom } from "./finalshotsstore";
import { useLocalImage } from "./localimage";

const MODAL_ID = "final-shots-viewer";
const FOCUSABLE_SELECTOR =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ROUND_DOT: Record<string, string> = { passed: "bg-success", failed: "bg-error", unverified: "bg-warning" };
export const VERDICT_DOT: Record<ShotVerdict, string> = {
    pass: "bg-success",
    fail: "bg-error",
    none: "border border-muted", // a plain listing entry has no verdict
};
const STEP_BADGE: Record<FinalShotStep["state"], { label: string; cls: string }> = {
    pass: { label: "PASS", cls: "border-success text-success-soft" },
    fail: { label: "FAIL", cls: "border-error text-error-soft" },
    skip: { label: "SKIP", cls: "border-warning text-warning-soft" },
};

// The steps drawer is a column beside the shot, so it opens its width (0 -> its own 360px, the aside's) on the spring and
// fades on the micro ease, and the shot beside it gives way as it grows. springReveal's height would grow it down from
// the top instead. The aside keeps its fixed width inside, so its text never rewraps while the box opens.
const stepsDrawer: Variants = {
    initial: { opacity: 0, width: 0 },
    animate: {
        opacity: 1,
        width: "auto",
        transition: { width: MOTION.spring, opacity: { duration: MOTION.durMicro, ease: MOTION.easeFluid } },
    },
    exit: {
        opacity: 0,
        width: 0,
        transition: { width: MOTION.spring, opacity: { duration: MOTION.durMicro, ease: MOTION.easeFluid } },
    },
};

function baseName(file: string): string {
    return file.slice(file.lastIndexOf("/") + 1);
}

function Dot({ cls, size = "size-[7px]" }: { cls: string; size?: string }) {
    return <span className={cn("flex-none rounded-full", size, cls)} aria-hidden="true" />;
}

function toggleBtn(on: boolean): string {
    return cn(
        "inline-flex cursor-pointer items-center gap-[7px] rounded-md border px-[11px] py-1.5 text-xs",
        on ? "border-accent bg-accentbg text-accent-soft" : "border-edge-mid bg-modalbg text-secondary"
    );
}

export function FinalShotsViewer({
    group,
    initial,
    onClose,
}: {
    group: TaskGroup;
    initial: { round: number; scenario?: string };
    onClose: () => void;
}): JSX.Element {
    const rounds = useMemo(() => shotRounds(group), [group]);
    return (
        <ShotsViewer
            title="Final check"
            rounds={rounds}
            initial={initial}
            emptyText={(r) =>
                emptyRoundText(
                    [...(group.pastfinals ?? []), group.final].find((f) => f != null && f.round === r?.round)
                )
            }
            onClose={onClose}
        />
    );
}

/** The viewer over rounds of screenshots from any source: the Final check's rounds, or the rail Verify tile's one
 * (`roundless`: a hand run of `task verify:ui` has no rounds, so the header names none). */
export function ShotsViewer({
    title,
    rounds,
    roundless = false,
    initial,
    emptyText,
    onClose,
}: {
    title: string;
    rounds: ShotRound[];
    roundless?: boolean;
    initial: { round: number; scenario?: string };
    emptyText: (round: ShotRound | undefined) => string;
    onClose: () => void;
}): JSX.Element {
    const [roundNo, setRoundNo] = useState(initial.round);
    const round = rounds.find((r) => r.round === roundNo) ?? rounds[rounds.length - 1];
    const [sel, setSel] = useState(() => ({
        s: Math.max(0, round?.scenarios.findIndex((x) => x.name === initial.scenario) ?? 0),
        k: 0,
    }));
    const [zoom, setZoom] = useState(false);
    // null: the drawer follows the scenario (open where a step failed) until the human toggles it
    const [stepsToggle, setStepsToggle] = useState<boolean | null>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const drawer = usePartMotion(stepsDrawer);
    // the scrim fades and the panel pops in; a caller that wraps the viewer in AnimatePresence gets them leaving too
    const scrim = usePartMotion(microFade);
    const pop = usePartMotion(springPop);

    // a dag update can shrink the round on screen
    const { s, k } = round ? clampSelection(round, sel.s, sel.k) : { s: 0, k: 0 };
    const scenario: ShotScenario | undefined = round?.scenarios[s];
    const file = scenario?.files[k];
    const stepsOpen = !!round?.manifest && !!scenario && (stepsToggle ?? scenario.verdict === "fail");

    const pickRound = (n: number) => {
        setRoundNo(n);
        setSel({ s: 0, k: 0 });
        setStepsToggle(null);
    };
    const pickScenario = (i: number) => {
        setSel({ s: i, k: 0 });
        setStepsToggle(null);
    };
    const handlers = {
        scenario: (d: 1 | -1) => {
            const next = s + d;
            if (round && next >= 0 && next < round.scenarios.length) {
                pickScenario(next);
            }
        },
        shot: (d: 1 | -1) => {
            const next = round ? stepShot(round, s, k, d) : null;
            if (next == null) {
                return;
            }
            setSel(next);
            if (next.s !== s) {
                setStepsToggle(null);
            }
        },
        zoom: () => setZoom((z) => !z),
        steps: () => {
            if (round?.manifest) {
                setStepsToggle(!stepsOpen);
            }
        },
        close: onClose,
    };
    // the bindings are registered once; they reach the current render's state through this ref
    const handlersRef = useRef(handlers);
    handlersRef.current = handlers;
    const bindings = useMemo(
        () =>
            buildFinalShotsBindings({
                scenario: (d) => handlersRef.current.scenario(d),
                shot: (d) => handlersRef.current.shot(d),
                zoom: () => handlersRef.current.zoom(),
                steps: () => handlersRef.current.steps(),
                close: () => handlersRef.current.close(),
            }),
        []
    );
    useKeybindings(bindings);

    useEffect(() => {
        globalStore.set(finalShotsViewerOpenAtom, true);
        // top of the modal stack, so the run sheet's shell underneath yields Escape
        const unregister = registerModal(MODAL_ID);
        const restore = takeModalFocus(panelRef.current, document.activeElement as HTMLElement | null);
        // Tab is not a cockpit binding: keep it inside the dialog the way the DAG modal does
        const onTab = (e: KeyboardEvent) => {
            if (e.key !== "Tab" || panelRef.current == null) {
                return;
            }
            e.preventDefault();
            const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
            (focusTrapTarget(focusables, document.activeElement, e.shiftKey) ?? panelRef.current).focus();
        };
        window.addEventListener("keydown", onTab);
        return () => {
            window.removeEventListener("keydown", onTab);
            globalStore.set(finalShotsViewerOpenAtom, false);
            unregister();
            restore();
        };
    }, []);

    const buttons = (
        <>
            <button type="button" onClick={handlers.zoom} aria-pressed={zoom} className={toggleBtn(zoom)}>
                {zoom ? "Actual size" : "Fit"}
            </button>
            {round?.manifest && scenario != null && (
                <button
                    type="button"
                    onClick={handlers.steps}
                    aria-expanded={stepsOpen}
                    className={toggleBtn(stepsOpen)}
                >
                    <Dot cls={VERDICT_DOT[scenario.verdict]} />
                    Steps {scenarioTally(scenario).short}
                </button>
            )}
        </>
    );

    // portaled: the run sheet's panel is transformed, which would make it the containing block of a fixed child
    return createPortal(
        <motion.div
            {...scrim}
            className="fixed inset-0 z-[70] bg-black/60"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                    onClose();
                }
            }}
        >
            <motion.div
                {...pop}
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-label={`${title} screenshots`}
                tabIndex={-1}
                data-final-shots-viewer=""
                className="absolute inset-4 flex flex-col overflow-hidden rounded-xl border border-edge-mid bg-modalbg text-foreground shadow-popover outline-none"
            >
                <ViewerHeader
                    title={title}
                    rounds={rounds}
                    round={round}
                    roundless={roundless}
                    onPick={pickRound}
                    onClose={onClose}
                />
                {round == null || round.scenarios.length === 0 ? (
                    <div
                        data-final-shots-empty=""
                        className="flex flex-1 items-center justify-center text-xs text-ink-mid"
                    >
                        {emptyText(round)}
                    </div>
                ) : (
                    <>
                        <ScenarioTabs round={round} current={s} onPick={pickScenario} />
                        <div className="flex min-h-0 flex-1">
                            <div className="flex min-w-0 flex-1 flex-col bg-surface-code">
                                {file == null ? (
                                    // a scenario that threw before its first screenshot
                                    <>
                                        <ShotToolbar buttons={buttons} />
                                        <Stage zoom={zoom}>
                                            <span className="text-xs text-ink-mid">No screenshot</span>
                                        </Stage>
                                    </>
                                ) : (
                                    <Shot
                                        key={shotPath(round, file)}
                                        path={shotPath(round, file)}
                                        file={file}
                                        pos={`${k + 1} of ${scenario.files.length}`}
                                        zoom={zoom}
                                        onToggleZoom={handlers.zoom}
                                        buttons={buttons}
                                    />
                                )}
                                <Filmstrip
                                    round={round}
                                    scenario={scenario}
                                    current={k}
                                    onPick={(i) => setSel({ s, k: i })}
                                />
                            </div>
                            <AnimatePresence initial={false}>
                                {stepsOpen && (
                                    <motion.div
                                        key="steps"
                                        data-final-shots-steps=""
                                        {...drawer}
                                        className="flex flex-none overflow-hidden"
                                    >
                                        <StepsDrawer key={scenario.name} scenario={scenario} />
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </>
                )}
            </motion.div>
        </motion.div>,
        document.body
    );
}

function ViewerHeader({
    title,
    rounds,
    round,
    roundless,
    onPick,
    onClose,
}: {
    title: string;
    rounds: ShotRound[];
    round: ShotRound | undefined;
    roundless: boolean;
    onPick: (n: number) => void;
    onClose: () => void;
}) {
    return (
        <div className="flex h-12 flex-none items-center gap-3 border-b border-edge-mid pl-4 pr-2.5">
            <span className="text-[13px] font-semibold">{title}</span>
            {roundless ? null : rounds.length > 1 ? (
                <div role="group" aria-label="Round" className="flex overflow-hidden rounded-md border border-edge-mid">
                    {rounds.map((r) => {
                        const on = r.round === round?.round;
                        return (
                            <button
                                key={r.round}
                                type="button"
                                aria-pressed={on}
                                onClick={() => onPick(r.round)}
                                className={cn(
                                    "inline-flex cursor-pointer items-center gap-[7px] px-[11px] py-1.5 text-xs",
                                    on ? "bg-surface-selected text-foreground" : "text-ink-mid"
                                )}
                            >
                                <Dot cls={ROUND_DOT[r.state] ?? "bg-warning"} size="size-1.5" />
                                {roundLabel(r)}
                            </button>
                        );
                    })}
                </div>
            ) : (
                round != null && (
                    <span className="inline-flex items-center gap-[7px] text-xs">
                        <Dot cls={ROUND_DOT[round.state] ?? "bg-warning"} size="size-1.5" />
                        {roundLabel(round)}
                    </span>
                )
            )}
            {round != null && <span className="text-xs text-ink-mid">{roundTally(round)}</span>}
            <span className="ml-auto text-[11.5px] text-ink-mid">
                ↑ ↓ scenario · ← → screenshot · z zoom · s steps · esc close
            </span>
            <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="flex size-8 cursor-pointer items-center justify-center rounded-md border border-edge-mid text-secondary"
            >
                <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                >
                    <path d="M6 6l12 12M18 6L6 18" />
                </svg>
            </button>
        </div>
    );
}

function ScenarioTabs({ round, current, onPick }: { round: ShotRound; current: number; onPick: (i: number) => void }) {
    const stripRef = useRef<HTMLDivElement>(null);
    // the keys move the selection past the strip's visible width (a plain listing is a tab per screenshot)
    useEffect(() => {
        stripRef.current
            ?.querySelector<HTMLElement>('[aria-selected="true"]')
            ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [current, round]);
    return (
        <div
            ref={stripRef}
            role="tablist"
            aria-label="Scenarios"
            className="flex flex-none gap-1.5 overflow-x-auto border-b border-edge-mid px-3 py-2"
        >
            {round.scenarios.map((sc, i) => {
                const on = i === current;
                const tally = scenarioTally(sc).short + (sc.files.length > 1 ? ` · ${sc.files.length} shots` : "");
                return (
                    <button
                        key={`${i}:${sc.name}`}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => onPick(i)}
                        className={cn(
                            "inline-flex flex-none cursor-pointer items-center gap-2 rounded-md border px-[11px] py-[7px]",
                            on ? "border-edge-strong bg-surface-selected" : "border-transparent"
                        )}
                    >
                        <Dot cls={VERDICT_DOT[sc.verdict]} />
                        <span className="text-xs text-foreground">
                            {sc.verdict === "none" && sc.files[0] ? baseName(sc.files[0]) : sc.name}
                        </span>
                        {tally && (
                            <span
                                className={cn(
                                    "text-[11.5px]",
                                    sc.verdict === "fail" ? "text-error-soft" : "text-ink-mid"
                                )}
                            >
                                {tally}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

function ShotToolbar({ meta, buttons }: { meta?: ReactNode; buttons: ReactNode }) {
    return (
        <div className="flex flex-none items-center gap-2.5 px-3 py-2">
            {meta}
            <div className="ml-auto flex gap-1.5">{buttons}</div>
        </div>
    );
}

function Stage({ zoom, children }: { zoom: boolean; children: ReactNode }) {
    return (
        <div
            className={cn(
                "mx-3 mb-3 flex min-h-0 flex-1 overflow-auto rounded-md border border-edge-mid bg-background",
                zoom ? "items-start justify-start" : "items-center justify-center"
            )}
        >
            {children}
        </div>
    );
}

// one fetch feeds both the toolbar's natural size and the stage
function Shot({
    path,
    file,
    pos,
    zoom,
    onToggleZoom,
    buttons,
}: {
    path: string;
    file: string;
    pos: string;
    zoom: boolean;
    onToggleZoom: () => void;
    buttons: ReactNode;
}) {
    const img = useLocalImage(path);
    const meta = (
        <>
            <span className="text-xs text-foreground">{baseName(file)}</span>
            <span className="text-xs text-ink-mid">
                {pos}
                {img.width != null && ` · ${img.width} × ${img.height}`}
            </span>
        </>
    );
    let body: ReactNode = null;
    if (img.status === "missing" || img.status === "error") {
        body = (
            <div className="flex flex-col items-center justify-center gap-2" data-final-shots-missing="">
                <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    className="text-muted"
                    aria-hidden="true"
                >
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <path d="M3 3l18 18" />
                </svg>
                <span className="text-xs text-secondary">
                    {img.status === "missing"
                        ? "No longer on disk"
                        : `Cannot load${img.httpStatus != null ? ` · HTTP ${img.httpStatus}` : ""}`}
                </span>
                <span className="text-[10.5px] text-muted">{path}</span>
            </div>
        );
    } else if (img.url != null) {
        body = (
            <img
                src={img.url}
                alt={baseName(file)}
                onClick={onToggleZoom}
                className={cn(
                    "block",
                    zoom ? "flex-none cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in object-contain"
                )}
            />
        );
    }
    return (
        <>
            <ShotToolbar meta={meta} buttons={buttons} />
            <Stage zoom={zoom}>{body}</Stage>
        </>
    );
}

function Filmstrip({
    round,
    scenario,
    current,
    onPick,
}: {
    round: ShotRound;
    scenario: ShotScenario;
    current: number;
    onPick: (i: number) => void;
}) {
    const file = scenario.files[current];
    return (
        <div className="flex flex-none items-center gap-2 border-t border-edge-mid bg-modalbg px-3 py-2">
            {scenario.files.map((f, i) => (
                <FilmThumb
                    key={`${i}:${f}`}
                    path={shotPath(round, f)}
                    file={f}
                    on={i === current}
                    onPick={() => onPick(i)}
                />
            ))}
            {file != null && (
                // right-aligned ellipsis keeps the file name end of a long path in view
                <span className="ml-auto min-w-0 max-w-[50%] overflow-hidden text-ellipsis whitespace-nowrap text-left text-[11px] text-muted [direction:rtl]">
                    {shotPath(round, file)}
                </span>
            )}
        </div>
    );
}

function FilmThumb({ path, file, on, onPick }: { path: string; file: string; on: boolean; onPick: () => void }) {
    const img = useLocalImage(path);
    return (
        <button
            type="button"
            aria-label={baseName(file)}
            aria-pressed={on}
            onClick={onPick}
            className={cn(
                "h-[55px] w-[92px] flex-none cursor-pointer overflow-hidden rounded-[5px] bg-background p-0",
                on ? "border-2 border-accent" : "border border-edge-mid"
            )}
        >
            {img.url != null && <img src={img.url} alt="" className="block size-full object-cover object-left-top" />}
        </button>
    );
}

const SUB_BTN =
    "inline-flex w-fit cursor-pointer items-center gap-1 rounded-[4px] text-[11px] text-muted outline-none hover:text-secondary focus-visible:ring-2 focus-visible:ring-accent";

// An opened step, most telling first: the checks that broke (what the scenario wanted, what it saw), the count of those
// that held, what the step claims, then the state it read. That state is a short table of its fields, open under a step
// with no checks to say what broke and folded under one that has them; Raw JSON shows the whole of it, indented.
function StepBody({ v, failed }: { v: StepView; failed: boolean }) {
    const part = usePartMotion(springReveal);
    const hasChecks = v.failedChecks.length > 0 || v.heldChecks > 0;
    const [stateOpen, setStateOpen] = useState(!hasChecks);
    const [raw, setRaw] = useState(false);
    const fieldCount = (v.fields?.length ?? 0) + v.moreFields;
    return (
        <div className="flex flex-col gap-1.5 pb-2 pl-[54px] pr-1.5 pt-0.5">
            {v.failedChecks.map((c, i) => (
                <div
                    key={i}
                    data-final-shots-check={c.name}
                    className="flex flex-col gap-0.5 rounded-md bg-error/10 px-2 py-1.5 text-[11px] leading-[1.45]"
                >
                    <span className="flex items-center gap-1.5 font-medium text-error-soft">
                        <X size={10} strokeWidth={3} aria-label="failed" className="flex-none" />
                        {c.name}
                    </span>
                    {c.want != null && (
                        <span className="break-words font-mono text-[10.5px] text-secondary">
                            <span className="text-muted">want </span>
                            {c.want}
                        </span>
                    )}
                    {c.got != null && (
                        <span className="break-words font-mono text-[10.5px] text-secondary">
                            <span className="text-muted">got&nbsp; </span>
                            {c.got}
                        </span>
                    )}
                </div>
            ))}
            {v.heldChecks > 0 && (
                <span className="flex items-center gap-1.5 text-[11px] text-muted">
                    <Check size={10} strokeWidth={3} aria-hidden className="flex-none text-success" />
                    {v.failedChecks.length > 0
                        ? `${v.heldChecks} other ${v.heldChecks === 1 ? "check" : "checks"} held`
                        : `${v.heldChecks} ${v.heldChecks === 1 ? "check" : "checks"} held`}
                </span>
            )}
            {v.claim !== "" && (
                <span className={cn("text-[12px] leading-normal", failed ? "text-secondary" : "text-ink-mid")}>
                    {v.claim}
                </span>
            )}
            {v.fields != null ? (
                <>
                    {hasChecks && (
                        <button
                            type="button"
                            aria-expanded={stateOpen}
                            onClick={() => setStateOpen((o) => !o)}
                            className={SUB_BTN}
                        >
                            {stateOpen ? <ChevronDown size={11} aria-hidden /> : <ChevronRight size={11} aria-hidden />}
                            State read · {fieldCount} {fieldCount === 1 ? "field" : "fields"}
                        </button>
                    )}
                    <AnimatePresence initial={false}>
                        {stateOpen && (
                            <motion.div key="state" {...part} className="overflow-hidden">
                                <div className="flex flex-col gap-1">
                                    {v.fields.length > 0 && (
                                        <dl
                                            data-final-shots-fields=""
                                            className="m-0 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-2 gap-y-0.5 rounded-md bg-background px-2 py-1.5 text-[10.5px] leading-[1.45]"
                                        >
                                            {v.fields.map((f) => (
                                                <div key={f.key} className="contents">
                                                    <dt className="truncate font-mono text-muted" title={f.key}>
                                                        {f.key}
                                                    </dt>
                                                    <dd
                                                        className="m-0 break-words text-secondary"
                                                        title={f.full !== f.value ? f.full : undefined}
                                                    >
                                                        {f.value}
                                                    </dd>
                                                </div>
                                            ))}
                                        </dl>
                                    )}
                                    <div className="flex items-center gap-3">
                                        {v.moreFields > 0 && (
                                            <span className="text-[11px] text-muted">+ {v.moreFields} more</span>
                                        )}
                                        <button
                                            type="button"
                                            aria-expanded={raw}
                                            onClick={() => setRaw((r) => !r)}
                                            className={SUB_BTN}
                                        >
                                            {raw ? (
                                                <ChevronDown size={11} aria-hidden />
                                            ) : (
                                                <ChevronRight size={11} aria-hidden />
                                            )}
                                            Raw JSON
                                        </button>
                                    </div>
                                    <AnimatePresence initial={false}>
                                        {raw && (
                                            <motion.div key="raw" {...part} className="overflow-hidden">
                                                <pre className="m-0 max-h-[220px] overflow-auto whitespace-pre-wrap break-words rounded-md bg-background px-2 py-1.5 font-mono text-[10.5px] leading-[1.45] text-muted">
                                                    {v.detail}
                                                </pre>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </>
            ) : (
                v.detail !== "" && (
                    <pre className="m-0 max-h-[220px] overflow-auto whitespace-pre-wrap break-words rounded-md bg-background px-2 py-1.5 font-mono text-[10.5px] leading-[1.45] text-muted">
                        {v.detail}
                    </pre>
                )
            )}
        </div>
    );
}

// Each step is one row: its badge and its name ("1. newest list"). What it checked and the state it read open under it
// on a press; a failed step starts open, so the drawer reads as the list of names with the failures spelled out.
function StepsDrawer({ scenario }: { scenario: ShotScenario }) {
    const part = usePartMotion(springReveal);
    // a row the person opened or closed, against its default; the drawer is keyed by its scenario, so this resets per tab
    const [toggled, setToggled] = useState<Record<number, boolean>>({});
    return (
        <aside aria-label="Steps" className="flex w-[360px] flex-none flex-col border-l border-edge-mid bg-modalbg">
            <div className="flex items-baseline gap-2 px-4 pb-1.5 pt-3">
                <span className="text-[13px] font-semibold">{scenario.name}</span>
                <span className="text-xs text-ink-mid">{scenarioTally(scenario).long}</span>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-auto px-2.5 pb-3.5">
                {scenario.steps.map((st, i) => {
                    const badge = STEP_BADGE[st.state] ?? STEP_BADGE.skip;
                    const failed = st.state === "fail";
                    const v = stepView(st);
                    const hasMore = v.claim !== "" || v.detail !== "" || v.failedChecks.length > 0 || v.heldChecks > 0;
                    const open = hasMore && (toggled[i] ?? failed);
                    const Chevron = open ? ChevronDown : ChevronRight;
                    return (
                        <div key={i} data-final-shots-step={i} className="border-b border-edge-mid py-[3px]">
                            <button
                                type="button"
                                aria-expanded={hasMore ? open : undefined}
                                disabled={!hasMore}
                                title={v.claim !== "" ? `${v.title}: ${v.claim}` : v.title}
                                onClick={() => setToggled((t) => ({ ...t, [i]: !(t[i] ?? failed) }))}
                                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-default disabled:hover:bg-transparent"
                            >
                                <span
                                    className={cn(
                                        "w-10 flex-none rounded border py-0.5 text-center text-[10.5px] tracking-[.04em]",
                                        badge.cls
                                    )}
                                >
                                    {badge.label}
                                </span>
                                <span
                                    className={cn(
                                        "min-w-0 flex-1 truncate text-[12.5px]",
                                        failed ? "font-semibold text-foreground" : "text-secondary"
                                    )}
                                >
                                    {v.title}
                                </span>
                                {hasMore && <Chevron size={12} aria-hidden className="flex-none text-muted" />}
                            </button>
                            <AnimatePresence initial={false}>
                                {open && (
                                    <motion.div key="open" {...part} className="overflow-hidden">
                                        <StepBody v={v} failed={failed} />
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    );
                })}
            </div>
        </aside>
    );
}
