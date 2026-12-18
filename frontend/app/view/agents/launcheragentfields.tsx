// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New launcher's card for an agent (docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md, section 3). From
// top to bottom, inside LauncherCard (launchercard.tsx): the task's text, the chips (attachments, long pastes, flags), the
// branch row with Worktree on, the command strip with Command on, the status line, and the button row (Attach, Flags,
// Worktree, Command; then a busy machine's words, the account and the model label; then Launch). A terminal has no task: the card says what it opens and holds the
// command strip, shown at once. The flag list and the branch list are popovers (CardPopover); whether either is open lives
// in launcherstore, so the dialog's one key handler closes the open one on Escape wherever focus is, and the dialog stays.
// The command shows only while Command is open, which is this component's state, so every opening of the dialog starts
// folded.
//
// The task field is the editor Chat's box draws its text in (chateditor.tsx), with the core they share (promptbox.ts): an
// `@` lists the project's files and the agents, runs, councils, conversations and initiatives it can name, a `/` (for
// claude) Claude Code's commands, and a file pasted, dropped or picked (the paperclip, or Ctrl+U / Cmd+U) is a chip under
// the text, the same chips Chat's box shows (composerattachments.ts, kept under LAUNCHER_DRAFT). A long paste folds into a
// "Pasted text" chip under it, as in Chat's box (chatpastes.ts, chatpastechips.tsx). The editor stays mounted while the
// resume step opens and closes, so its caret and draft survive.

import { springReveal } from "@/app/element/motiontokens";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { formatChordString } from "@/util/keysym";
import { isMacOS } from "@/util/platformutil";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Check, ChevronDown, Flag, GitBranch, Paperclip, SquareTerminal, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AttachmentTray } from "./attachmenttray";
import { ChatEditor, type EditorLike } from "./chateditor";
import { PasteChips } from "./chatpastechips";
import { joinPastes, splitPastes, unfoldPaste, withoutPaste, withPaste } from "./chatpastes";
import { useComposerAttachments } from "./composerattachments";
import {
    RUNTIME_FLAGS,
    runtimeShowsTask,
    runtimeStartupCommand,
    runtimeSupportsWorktree,
    worktreeOutcome,
    type Runtime,
} from "./launch";
import type { StatusLine } from "./launcher";
import { CardPopover, LauncherCard } from "./launchercard";
import { resumeLaunchSpec } from "./launcherresume";
import {
    LAUNCHER_DRAFT,
    launcherBranchAtom,
    launcherBranchListAtom,
    launcherCommandAtom,
    launcherFlagMenuAtom,
    launcherTaskAtom,
    launcherWorktreeAtom,
} from "./launcherstore";
import { MentionRoots } from "./mentionlabel";
import { naFlagsAtom, naRememberFlagsAtom } from "./naflagsstore";
import { usePromptBox } from "./promptbox";

// the text's editor: three lines when empty (15px at the editor's 1.9 line height is about 28px a line), about eight before
// it scrolls. In the resume step with the session's messages above the card it asks for one line: they take the room.
const TASK_MIN_H = 92;
const TASK_MIN_H_COMPACT = 30;
const TASK_MAX_H = 240;

export const LAUNCHER_LABEL = "text-[10px] font-semibold uppercase tracking-[0.1em] text-muted";

// The project's branches, newest first, for the worktree field, and its checked-out branch for the field's default
// and the footer. A project that is not a repo reads as no branches and no current branch.
export function useProjectBranches(
    open: boolean,
    projectPath: string,
    wantList: boolean
): { currentBranch: string; branches: BranchInfo[] } {
    const [currentBranch, setCurrentBranch] = useState("");
    const [branches, setBranches] = useState<BranchInfo[]>([]);
    useEffect(() => {
        if (!open || !wantList || !projectPath) {
            setBranches([]);
            return;
        }
        let cancelled = false;
        RpcApi.ListBranchesCommand(TabRpcClient, { projectpath: projectPath })
            .then((rtn) => {
                if (!cancelled) {
                    setBranches(rtn.branches ?? []);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setBranches([]);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [open, wantList, projectPath]);
    useEffect(() => {
        if (!open || !projectPath) {
            setCurrentBranch("");
            return;
        }
        let cancelled = false;
        RpcApi.GitChangesCommand(TabRpcClient, { cwd: projectPath })
            .then((rtn) => {
                if (!cancelled) {
                    setCurrentBranch(rtn?.branch ?? "");
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setCurrentBranch("");
                }
            });
        return () => {
            cancelled = true;
        };
    }, [open, projectPath]);
    return { currentBranch, branches };
}

// an icon of the button row: a square, grey until it is on or open (the boards' `.ib.lit`)
const iconButton = (lit: boolean) =>
    cn(
        "relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px]",
        lit ? "bg-accentbg text-accent-soft" : "text-ink-mid hover:bg-surface-hover hover:text-primary"
    );

interface AgentFieldsProps {
    runtime: Runtime;
    currentBranch: string;
    branches: BranchInfo[];
    // the session picked to resume in the Session column (null: a new session)
    resume: SessionInfo | null;
    // the resume step reads the session's messages above the card, which takes the room: the text asks for one line
    compact: boolean;
    // started in No folder, outside any project: no worktree to make
    home: boolean;
    // the picked project's folder, whose files an `@` in the task lists; empty in Home (too big to walk) or with none
    filesRoot: string;
    // the picked project's name, which orders the runs, councils and initiatives an `@` can name; empty in Home
    projectName: string;
    // a letter typed in the project list moves focus here
    taskRef: RefObject<EditorLike | null>;
    // the card's own slots, as launchercard.tsx names them
    status: StatusLine | null;
    blocker?: string;
    busy?: { short: string; full: string } | null;
    // the account and model labels (a claude launch), and the resume step's Back
    picker?: ReactNode;
    back?: ReactNode;
    primary: ReactNode;
}

export function AgentFields({
    runtime,
    currentBranch,
    branches,
    resume,
    compact,
    home,
    filesRoot,
    projectName,
    taskRef,
    status,
    blocker,
    busy,
    picker,
    back,
    primary,
}: AgentFieldsProps) {
    const reduce = useReducedMotion();
    // a long paste folds out of the text into a chip over the box, as in Chat's (chatpastes.ts): the atom holds the whole
    // draft, the editor its typed text, and the launch writes the pastes out (launchermodal.tsx)
    const fullTask = useAtomValue(launcherTaskAtom);
    const { body: task, pastes } = splitPastes(fullTask);
    const setTask = (t: string) => globalStore.set(launcherTaskAtom, (cur) => joinPastes(t, splitPastes(cur).pastes));
    const frameRef = useRef<HTMLDivElement>(null);
    const flagButtonRef = useRef<HTMLButtonElement>(null);
    const branchFieldRef = useRef<HTMLDivElement>(null);
    // the chips are a draft under LAUNCHER_DRAFT: a close keeps them, and the launch reads them (launchermodal.tsx)
    const att = useComposerAttachments({ keep: true, draftKey: LAUNCHER_DRAFT });
    // the core Chat's box shares (promptbox.ts): `@` for files and the agents, runs, councils, conversations and
    // initiatives, `/` for Claude Code's commands, and the attachments' paste, drop and file dialog
    const box = usePromptBox({
        text: task,
        setText: setTask,
        name: "launcher",
        editorRef: taskRef,
        att,
        filesRoot,
        cwd: filesRoot || undefined,
        projectName,
        projectPath: filesRoot,
        // no agent yet for the list to leave out
        selfId: "",
        // the commands are Claude Code's; a pick puts `/name ` in the task, which the agent runs as its first prompt
        slash: { off: runtime !== "claude" },
    });
    const commands = useAtomValue(launcherCommandAtom);
    const naFlags = useAtomValue(naFlagsAtom);
    const remember = useAtomValue(naRememberFlagsAtom);
    const worktreeOn = useAtomValue(launcherWorktreeAtom);
    const branchPick = useAtomValue(launcherBranchAtom);
    const flagMenuOpen = useAtomValue(launcherFlagMenuAtom);
    const branchListOpen = useAtomValue(launcherBranchListAtom);
    const setFlagMenuOpen = (open: boolean) => globalStore.set(launcherFlagMenuAtom, open);
    const setBranchListOpen = (open: boolean) => globalStore.set(launcherBranchListAtom, open);
    // Command is folded on every opening: the dialog unmounts this component when it closes
    const [commandOpen, setCommandOpen] = useState(false);
    // another runtime has other flags and maybe no worktree: start it with both popovers shut
    useEffect(() => {
        globalStore.set(launcherFlagMenuAtom, false);
        globalStore.set(launcherBranchListAtom, false);
    }, [runtime]);
    const setStartup = (value: string) =>
        globalStore.set(launcherCommandAtom, (prev) => ({ ...prev, [runtime]: value }));
    // flag state is per runtime: read and write only the picked runtime's record
    const flagCatalog = RUNTIME_FLAGS[runtime];
    const runtimeFlags = naFlags[runtime] ?? {};
    // a resume runs the session's own command, which the field previews and does not take edits to
    const startup = resume
        ? resumeLaunchSpec(resume, runtime, runtimeFlags).startupCommand
        : (commands[runtime] ?? runtimeStartupCommand(runtime));
    const enabledFlags = flagCatalog.filter((f) => runtimeFlags[f.id]);
    const setFlag = (id: string, on: boolean) =>
        globalStore.set(naFlagsAtom, (prev) => ({ ...prev, [runtime]: { ...prev[runtime], [id]: on } }));
    // the field shows the project's checked-out branch until one is typed or picked
    const effectiveBranch = branchPick ?? currentBranch;
    const branchNames = branches.map((b) => b.name);
    // the long hint is the text's tooltip; what shows in the empty box is short
    const taskHint =
        (resume ? "optional · sent as the next message · " : "optional · sent as the first prompt · ") +
        `${formatChordString("Shift:Enter")} for a new line · paste or drop files · @ to mention` +
        (runtime === "claude" ? " · / for commands" : "");
    const placeholder = resume ? "Write the next message, or leave it empty" : "What should the agent do?";
    const showTask = runtimeShowsTask(runtime);
    const showWorktree = runtimeSupportsWorktree(runtime) && resume == null && !home;
    const outcome = worktreeOutcome({ branch: effectiveBranch, currentBranch, branchNames });
    // a terminal has no text to hold the toggle, so its command is always shown
    const showCommand = !showTask || commandOpen;
    const branchRowShown = showWorktree && worktreeOn;
    const branchPopover = branchRowShown && branchListOpen && branches.length > 0;
    const flagPopover = flagMenuOpen && flagCatalog.length > 0;
    const hasChips = showTask && (enabledFlags.length > 0 || att.attachments.length > 0 || pastes.length > 0);
    // the card's own reveals: a row opens on the spring, and is there at once under reduced motion
    const reveal = {
        variants: springReveal,
        initial: reduce ? (false as const) : ("initial" as const),
        animate: "animate",
        exit: "exit",
        className: "shrink-0 overflow-hidden",
    };

    const tools = showTask ? (
        // the buttons are tabIndex -1, for the pointer: Tab goes from the text to the projects
        <>
            <button
                type="button"
                tabIndex={-1}
                data-launcher-attach
                aria-label="Attach files"
                title={`Attach files (${formatChordString("Mod:u")})`}
                onClick={box.attach}
                className={iconButton(false)}
            >
                <Paperclip size={14} strokeWidth={1.9} />
            </button>
            {flagCatalog.length > 0 ? (
                <button
                    ref={flagButtonRef}
                    type="button"
                    tabIndex={-1}
                    aria-expanded={flagMenuOpen}
                    aria-label={enabledFlags.length > 0 ? `Add a flag (${enabledFlags.length} on)` : "Add a flag"}
                    title="Add a flag"
                    onClick={() => setFlagMenuOpen(!flagMenuOpen)}
                    className={iconButton(flagMenuOpen || enabledFlags.length > 0)}
                >
                    <Flag size={14} strokeWidth={1.9} />
                    {enabledFlags.length > 0 ? (
                        <span className="absolute right-0 top-px flex h-[13px] min-w-[13px] items-center justify-center rounded-full bg-accent-700 px-[3px] text-[9px] font-semibold tabular-nums text-primary">
                            {enabledFlags.length}
                        </span>
                    ) : null}
                </button>
            ) : null}
            {showWorktree ? (
                <button
                    type="button"
                    tabIndex={-1}
                    role="switch"
                    aria-checked={worktreeOn}
                    aria-label="Worktree"
                    title="Run in an isolated git worktree"
                    onClick={() => globalStore.set(launcherWorktreeAtom, (v) => !v)}
                    className={iconButton(worktreeOn)}
                >
                    <GitBranch size={14} strokeWidth={1.9} />
                </button>
            ) : null}
            <button
                type="button"
                tabIndex={-1}
                data-launcher-command-toggle
                aria-expanded={commandOpen}
                aria-label="Command"
                title="Show the command it runs"
                onClick={() => setCommandOpen((v) => !v)}
                className={iconButton(commandOpen)}
            >
                <SquareTerminal size={14} strokeWidth={1.9} />
            </button>
        </>
    ) : undefined;

    return (
        <>
            <LauncherCard
                frameRef={frameRef}
                status={status}
                tools={tools}
                blocker={blocker}
                busy={busy}
                picker={picker}
                back={back}
                primary={primary}
                drop={showTask ? box.dropProps : undefined}
                dragging={showTask && box.dragging}
            >
                {showTask ? (
                    <>
                        {/* a click in the blank room under the text puts the caret in it. Enter launches: the dialog's key
                        handler, which the key goes on to, does it */}
                        <div
                            data-launcher-task-hint={taskHint}
                            title={taskHint}
                            onClick={(e) => {
                                if (e.target === e.currentTarget) {
                                    taskRef.current?.focus();
                                }
                            }}
                            className="min-w-0 shrink-0 grow px-4 pb-3 pt-3.5"
                        >
                            <MentionRoots roots={[filesRoot]}>
                                <ChatEditor
                                    ref={taskRef}
                                    value={task}
                                    outsideCaret={box.outsideCaret.current}
                                    minHeight={compact ? TASK_MIN_H_COMPACT : TASK_MIN_H}
                                    maxHeight={TASK_MAX_H}
                                    placeholder={placeholder}
                                    className="text-[15px] text-primary"
                                    dataAttrs={{ id: "launcher-task", "data-launcher-task": "" }}
                                    onChange={(t) => {
                                        if (t !== box.told.current) {
                                            box.told.current = t;
                                            setTask(t);
                                        }
                                        const ed = taskRef.current;
                                        if (ed != null) {
                                            box.onCaret(ed);
                                        }
                                    }}
                                    onPasteFiles={box.onPasteFiles}
                                    onLongPaste={(p) => globalStore.set(launcherTaskAtom, (cur) => withPaste(cur, p))}
                                    onKeyDown={(e) => {
                                        box.menuKeys(e);
                                        if (e.defaultPrevented || e.nativeEvent.isComposing) {
                                            return;
                                        }
                                        // Ctrl+U (Cmd+U on a Mac) is Add files, as in Chat's box
                                        if (
                                            e.key.toLowerCase() === "u" &&
                                            !e.altKey &&
                                            !e.shiftKey &&
                                            (isMacOS() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)
                                        ) {
                                            e.preventDefault();
                                            box.attach();
                                            return;
                                        }
                                        // Enter (and Mod+Enter) launches, which the dialog does: the editor must not take it
                                        // as a new line. Shift+Enter is the new line.
                                        if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
                                            e.preventDefault();
                                        }
                                    }}
                                />
                            </MentionRoots>
                        </div>
                        {box.slash.list}
                        {box.mention.list}
                    </>
                ) : (
                    <div className="min-h-[78px] shrink-0 grow px-4 py-3.5 text-[13px] leading-normal text-muted">
                        {home
                            ? "A plain shell in No folder, an empty folder of its own. A command typed below runs in it when it opens."
                            : "A plain shell in the project folder. A command typed below runs in it when it opens."}
                    </div>
                )}
                {hasChips ? (
                    <div className="flex min-w-0 shrink-0 flex-col gap-1.5 px-3 pb-2.5">
                        {enabledFlags.length > 0 ? (
                            <div data-launcher-flag-chips className="flex min-w-0 flex-wrap gap-1.5">
                                {enabledFlags.map((f) => (
                                    <span
                                        key={f.id}
                                        data-launcher-flag-chip={f.flag}
                                        title={`${f.flag} · ${f.desc}`}
                                        className="flex h-6 min-w-0 max-w-[260px] items-center gap-1.5 rounded-[6px] bg-surface-hover pl-[9px] pr-1 font-mono text-[11px] text-secondary"
                                    >
                                        <span className="min-w-0 truncate">{f.flag}</span>
                                        <button
                                            type="button"
                                            tabIndex={-1}
                                            aria-label={`Remove ${f.flag}`}
                                            onClick={() => setFlag(f.id, false)}
                                            className="flex shrink-0 cursor-pointer items-center p-[3px] text-muted hover:text-primary"
                                        >
                                            <X size={11} strokeWidth={2.2} aria-hidden />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        ) : null}
                        {att.attachments.length > 0 ? (
                            <AttachmentTray items={att.attachments} onRemove={att.remove} onRetry={att.retry} />
                        ) : null}
                        {pastes.length > 0 ? (
                            <div data-launcher-pastes>
                                <PasteChips
                                    pastes={pastes}
                                    frame={frameRef}
                                    onRemove={(i) => globalStore.set(launcherTaskAtom, (cur) => withoutPaste(cur, i))}
                                    onUnfold={(i) => {
                                        globalStore.set(launcherTaskAtom, (cur) => unfoldPaste(cur, i));
                                        taskRef.current?.focus();
                                    }}
                                />
                            </div>
                        ) : null}
                    </div>
                ) : null}
                <AnimatePresence initial={false}>
                    {branchRowShown ? (
                        <motion.div key="branch" {...reveal}>
                            <div
                                data-launcher-branch-row
                                className="flex min-w-0 items-center gap-2 px-4 pb-2.5 text-[12px] text-muted"
                            >
                                <label htmlFor="launcher-branch" className="shrink-0">
                                    Branch
                                </label>
                                {/* the field stays one you can type in; its list opens under it, or over it when there is no room */}
                                <div
                                    ref={branchFieldRef}
                                    className="relative flex h-7 w-[220px] flex-none items-center rounded-[7px] border border-edge-mid bg-modalbg focus-within:border-accent-700"
                                >
                                    <input
                                        id="launcher-branch"
                                        aria-label="Branch"
                                        value={effectiveBranch}
                                        onChange={(e) => globalStore.set(launcherBranchAtom, e.target.value)}
                                        onFocus={() => setBranchListOpen(true)}
                                        placeholder={currentBranch || "feat/new-agent"}
                                        className="min-w-0 flex-1 bg-transparent px-2.5 text-[12.5px] text-secondary outline-none"
                                    />
                                    {branches.length > 0 ? (
                                        <button
                                            type="button"
                                            tabIndex={-1}
                                            aria-label="Show branches"
                                            aria-expanded={branchPopover}
                                            onClick={() => setBranchListOpen(!branchListOpen)}
                                            className="flex h-full cursor-pointer items-center px-2.5 text-muted hover:text-primary"
                                        >
                                            <ChevronDown size={12} strokeWidth={1.9} />
                                        </button>
                                    ) : null}
                                </div>
                                <span data-launcher-branch-hint title={outcome} className="min-w-0 truncate">
                                    {outcome}
                                </span>
                            </div>
                        </motion.div>
                    ) : null}
                </AnimatePresence>
                <AnimatePresence initial={false}>
                    {showCommand ? (
                        <motion.div key="command" {...reveal}>
                            {/* the input is only as wide as its text, so a click anywhere on the strip's own surface focuses it */}
                            <div
                                data-launcher-command
                                onMouseDown={(e) => {
                                    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.cmdPrompt) {
                                        return;
                                    }
                                    e.preventDefault();
                                    const input = e.currentTarget.querySelector("input");
                                    input?.focus();
                                    input?.setSelectionRange(input.value.length, input.value.length);
                                }}
                                className="mx-2 mb-2 flex min-h-[34px] min-w-0 cursor-text flex-wrap items-center gap-1.5 rounded-[8px] border border-transparent bg-surface-code py-1 pl-3 pr-1.5 focus-within:border-accent-700"
                            >
                                {/* the prompt and the input never part: a command wider than the strip shrinks the input on
                                the prompt's line (it scrolls inside) instead of wrapping the input onto a row of its own */}
                                <span
                                    data-cmd-prompt="1"
                                    className="flex min-w-0 max-w-full shrink items-center gap-2 font-mono text-[12px]"
                                >
                                    <span data-cmd-prompt="1" className="shrink-0 font-semibold text-success">
                                        ›
                                    </span>
                                    <input
                                        id="launcher-cmd"
                                        aria-label="Command"
                                        value={startup}
                                        readOnly={resume != null}
                                        onChange={(e) => setStartup(e.target.value)}
                                        placeholder={
                                            runtime === "terminal" ? "default shell" : runtimeStartupCommand(runtime)
                                        }
                                        style={{
                                            width: `${Math.max(startup.length + 1, runtime === "terminal" && !startup ? 14 : 4)}ch`,
                                        }}
                                        className="min-w-0 shrink bg-transparent text-secondary outline-none"
                                    />
                                </span>
                            </div>
                        </motion.div>
                    ) : null}
                </AnimatePresence>
            </LauncherCard>
            <CardPopover
                open={flagPopover}
                anchorRef={flagButtonRef}
                width={452}
                label="Flags"
                name="flags"
                onClose={() => setFlagMenuOpen(false)}
                restoreFocus={() => taskRef.current?.focus()}
            >
                {flagCatalog.map((f) => {
                    const on = !!runtimeFlags[f.id];
                    return (
                        <label
                            key={f.id}
                            className={cn(
                                "flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-[13px] text-primary hover:bg-surface-hover",
                                on && "bg-surface-selected"
                            )}
                        >
                            <input
                                type="checkbox"
                                checked={on}
                                onChange={() => setFlag(f.id, !on)}
                                className="m-0 h-[13px] w-[13px] shrink-0 cursor-pointer accent-accent"
                            />
                            <span className="shrink-0 font-mono text-[11.5px]">{f.flag}</span>
                            <span className="min-w-0 flex-1 truncate text-right text-[11.5px] text-muted">
                                {f.desc}
                            </span>
                        </label>
                    );
                })}
                <div className="mx-2 my-[5px] h-px bg-edge-mid" />
                <label className="flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 py-1.5 text-[12px] text-muted hover:bg-surface-hover">
                    <input
                        type="checkbox"
                        checked={remember}
                        onChange={() => globalStore.set(naRememberFlagsAtom, (v) => !v)}
                        className="m-0 h-[13px] w-[13px] shrink-0 cursor-pointer accent-accent"
                    />
                    <span>Remember these flags for the next agent</span>
                </label>
            </CardPopover>
            <CardPopover
                open={branchPopover}
                anchorRef={branchFieldRef}
                width={280}
                role="listbox"
                label="Branches"
                name="branches"
                onClose={() => setBranchListOpen(false)}
                restoreFocus={() => taskRef.current?.focus()}
            >
                {branches.map((b) => {
                    const on = b.name === effectiveBranch;
                    return (
                        <button
                            key={b.name}
                            type="button"
                            role="option"
                            aria-selected={on}
                            tabIndex={-1}
                            onClick={() => {
                                globalStore.set(launcherBranchAtom, b.name);
                                setBranchListOpen(false);
                            }}
                            className={cn(
                                "flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[12.5px] text-primary hover:bg-surface-hover",
                                on && "bg-surface-selected"
                            )}
                        >
                            <span className="min-w-0 flex-1 truncate">{b.name}</span>
                            {b.age ? (
                                <span className="shrink-0 text-[11.5px] tabular-nums text-muted">{b.age}</span>
                            ) : null}
                            <span className="flex w-[14px] shrink-0 justify-center">
                                {on ? <Check size={13} aria-hidden className="text-primary" /> : null}
                            </span>
                        </button>
                    );
                })}
            </CardPopover>
        </>
    );
}
