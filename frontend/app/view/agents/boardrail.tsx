// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The right panel while a board owns it (docs/superpowers/specs/2026-12-12-board-panel-design.md; boardbubbles.ts
// panelBoard): the board on the stage with the focus on none of its live bubbles. The agent panel's frame, kept under the
// board's key (railowner.ts) instead of an agent id: the Files tab lists the root of the board's project, and a file opened
// there is a file tab resolved against that root, read-only toward agents (no quote, no comments, no agent's Diff). Nothing
// here writes the board's key into the focus. A project unregistered since has no root: one line says so, with no tab.

import { CollapsibleRail } from "@/app/element/collapsiblerail";
import { globalStore } from "@/app/store/jotaiStore";
import { parseBoardKey } from "@/app/view/boards/boardentries";
import { formatChordString } from "@/util/keysym";
import { useAtomValue } from "jotai";
import { ChevronLeft, FolderTree } from "lucide-react";
import { RailResizeGrip, RailTabStrip, useWideWidth } from "./agentrailpanel";
import { railPanelsAtom, selectRailTab } from "./agentrailstore";
import { activeFile, panelFor, RAIL_OVERVIEW_PX, shownTab } from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import { headerInBarAtom } from "./barheaderstore";
import { KeyTip } from "./keytip";
import { RailFilesView } from "./railfilesview";
import { RailJarvisSlot } from "./railjarvisslot";
import { boardOwnerKey, boardRailHas, boardRoot } from "./railowner";
import { railVisibleAtom } from "./railstore";
import { RailTreePane } from "./railtreepane";
import { projectRootsAtom } from "./worktreegonestore";

// `board`: the boardKey of the board that owns the panel
export function BoardRail({ model, board }: { model: AgentsViewModel; board: string }) {
    const owner = boardOwnerKey(board);
    const project = parseBoardKey(board)?.project ?? board;
    const root = boardRoot(board, useAtomValue(projectRootsAtom));
    const has = boardRailHas(root != null);
    const panel = panelFor(useAtomValue(railPanelsAtom), owner, "overview");
    const shown = shownTab(panel, has);
    const openTab = activeFile(panel);
    const fileRef = openTab?.current ?? null;
    // Files with a file open draws RailFilesView (the file beside the tree, the board's root) at the Files view's own dragged
    // width, as on an agent's panel; with none the tree alone at the panel's fixed 300px, so the board on the stage keeps
    // its width
    const onFile = root != null && shown === "tree" && openTab != null && fileRef != null;
    const wide = useWideWidth("files");
    const surface = useAtomValue(model.surfaceAtom);
    // the panel starts right under the app bar; while an agent's header is in the bar the bar draws no line of its own, so
    // the panel gets one on top, as the agent's panel does. Over a board with no live bubble in focus (the only time this
    // panel shows) the header is hidden and the bar's own line is there, so today this stays off: it follows the bar if
    // that ever changes
    const barHeader = useAtomValue(headerInBarAtom);
    const showFiles = () => {
        selectRailTab(owner, "tree", has);
        globalStore.set(railVisibleAtom, true);
    };

    return (
        <CollapsibleRail
            openAtom={railVisibleAtom}
            ariaLabel="Board panel"
            topLine={barHeader}
            sections={[]}
            width={onFile ? wide.width : RAIL_OVERVIEW_PX}
            title={root == null ? project : undefined}
            tabs={
                root != null ? (
                    <RailTabStrip
                        owner={owner}
                        panel={panel}
                        has={has}
                        council={null}
                        askDot={null}
                        brainstormDot={null}
                        initiativeDot={null}
                        decidedDot={null}
                        studyDot={null}
                    />
                ) : undefined
            }
            body={
                root == null ? (
                    <div
                        data-board-rail={board}
                        data-board-rail-missing
                        className="px-[18px] pt-[12px] text-[12.5px] leading-[1.5] text-ink-mid"
                    >
                        {`${project} is no longer a registered project, so this board has no folder to list.`}
                    </div>
                ) : (
                    <div data-board-rail={board} data-board-rail-root={root} className="flex min-h-0 flex-1 flex-col">
                        {onFile ? (
                            // the board's root as the tree: the joined view, drawn only once a file is open
                            <RailFilesView
                                model={model}
                                owner={owner}
                                agent={null}
                                panel={panel}
                                treeCwd={root}
                                cwd={root}
                                agentState={null}
                                width={wide.width}
                            />
                        ) : (
                            // keyed by owner and root: the pane's reload bookkeeping (railtreepane.tsx) belongs to one of each
                            <RailTreePane
                                key={`${owner}:${root}`}
                                model={model}
                                owner={owner}
                                cwd={root}
                                agentState={null}
                            />
                        )}
                    </div>
                )
            }
            edge={onFile ? <RailResizeGrip tab="files" width={wide.width} max={wide.max} /> : undefined}
            // Files: the root of the board's project, and the open files beside it (there is no icon of their own)
            stripTabs={
                root != null
                    ? [
                          {
                              key: "tree",
                              icon: <FolderTree size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Files",
                              onClick: showFiles,
                          },
                      ]
                    : []
            }
            foot={<RailJarvisSlot onScreen={surface === "agent"} />}
            strip={{
                content: (
                    <>
                        <span className="flex h-[18px] w-[18px] items-center justify-center">
                            <ChevronLeft size={18} aria-hidden />
                        </span>
                        <KeyTip id="agent:toggle-rail-alt" className="-right-[2px] -top-[2px]" />
                    </>
                ),
                title: `Board panel (${formatChordString("d")})`,
            }}
        />
    );
}
