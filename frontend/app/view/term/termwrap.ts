// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { BlockNodeModel } from "@/app/block/blocktypes";
import { whileShown } from "@/app/element/pagehidden";
import { setBadge } from "@/app/store/badge";
import { getFileSubject } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { resyncController } from "@/app/view/agents/agentcontrollerstore";
import type { FileRef } from "@/app/view/agents/agentrailtabs";
import { openPathFromTerminal, touchedPathForBlock } from "@/app/view/agents/pathlinkroute";
import { isAgentSleeping, relaunchBlockedBy } from "@/app/view/agents/session-models/agentresumestore";
import { lastOutputLine } from "@/app/view/agents/terminaldock";
import { recordPastedImage } from "@/app/view/agents/uploadsingest";
import { pasteTextFor } from "@/app/view/agents/uploadsstore";
import {
    fetchWaveFile,
    getApi,
    getOverrideConfigAtom,
    getSettingsKeyAtom,
    globalStore,
    isDev,
    openLink,
    WOS,
} from "@/store/global";
import * as services from "@/store/services";
import { PLATFORM, PlatformMacOS } from "@/util/platformutil";
import { base64ToArray, fireAndForget } from "@/util/util";
import { FitAddon } from "@xterm/addon-fit";
import { ImageAddon } from "@xterm/addon-image";
import { SearchAddon } from "@xterm/addon-search";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import * as TermTypes from "@xterm/xterm";
import { Terminal } from "@xterm/xterm";
import debug from "debug";
import * as jotai from "jotai";
import { debounce } from "throttle-debounce";
import { hiddenStartSize, startsWhileHidden } from "./hiddenstart";
import { setCommandRunning, setLastCommand } from "./lastcommand";
import {
    handleOsc16162Command,
    handleOsc52Command,
    handleOsc7Command,
    type ShellIntegrationStatus,
} from "./osc-handlers";
import { isTermCovered, onTermCoverChange } from "./termcover";
import { formatFitDiag, isStaleFit } from "./termfitdiag";
import { nextMouseEncoding, withMouseEncoding } from "./termmodes";
import { registerTermHandle } from "./termpaste";
import { hintFor, makePathLinkProvider, trackForDev, type PeekAnchor, type PeekHit } from "./termpathlinks";
import { multiCharTextKey } from "./termtextkey";
import {
    bufferLinesToText,
    bufferRowsToText,
    createTempFileFromBlob,
    extractAllClipboardData,
    normalizeCursorStyle,
    trimTerminalSelection,
} from "./termutil";
import { readPlatformVersion, windowsPtyFor } from "./termwinpty";
import { releaseWebGlCanvases } from "./webglrelease";

const dlog = debug("wave:termwrap");

const TermFileName = "term";
const TermCacheFileName = "cache:term:full";
const MinDataProcessedForCache = 100 * 1024;
export const SupportsImageInput = true;
const MaxRepaintTransactionMs = 2000;
const WebglRetryDelayMs = 2000;
const WebglLossWindowMs = 30_000;
// how long a pane stays hidden before it gives its WebGL context back (see handleResize): long enough that flipping
// between agents does not rebuild a context each time
const WebGLParkDelayMs = 30_000;
// how long a pane shown under its Chat waits before it loads WebGL again or rebuilds the glyph atlas (termcover.ts): past
// the switch that showed it, which draws in about half a second
const CoveredShowDelayMs = 1500;
// how long redraw holds the PTY one column narrower: long enough that the TUI sees two size changes, not one it
// can skip as a no-op
const RedrawNudgeMs = 120;
// how often each visible pane's fit is checked (see auditFit), besides when the window comes back or takes focus
const FitAuditMs = 2000;
// a resize the ResizeObserver reported this recently still has its debounced fit to come, so the audit leaves it be
const FitAuditSettleMs = 1000;
// [termfit] lines one pane may write, so a pane whose fit keeps missing cannot flood waveapp.log
const MaxFitDiagLines = 20;

// the mounted terminal of each block, so a control outside the pane (the agent header's Redraw) can reach it
const liveTermWraps = new Map<string, TermWrap>();

let fitAuditStarted = false;

function auditAllFits(trigger: string) {
    for (const wrap of liveTermWraps.values()) {
        wrap.auditFit(trigger);
    }
}

// Every WebGL terminal draws from one glyph atlas (xterm's CharAtlasCache shares it between terminals of the same font
// and colors), and clearing it empties its pages for all of them while only the terminal that asked drops the glyph
// positions it drew with. A split's other pane kept drawing from positions that now held other glyphs, so its text came
// out as wrong characters as soon as a pane was shown or took focus. A rebuild is therefore every mounted terminal's: the
// first empties the atlas, and each one redraws its whole screen from it.
function rebuildGlyphAtlas() {
    for (const wrap of liveTermWraps.values()) {
        wrap.webglAddon?.clearTextureAtlas();
    }
}

// one timer and one pair of listeners for every mounted terminal, started by the first
function startFitAudit() {
    if (fitAuditStarted) {
        return;
    }
    fitAuditStarted = true;
    // a hidden page lays nothing out: the audit reads each terminal's box, which would force a layout per tick while the
    // window is minimized. It audits again as the page shows (below).
    whileShown(() => {
        const timer = setInterval(() => auditAllFits("timer"), FitAuditMs);
        return () => clearInterval(timer);
    });
    // the WebGL renderer keeps its glyphs in a GPU texture that can be lost with no context-loss event (Chromium after
    // sleep, or a GPU stall while the machine is short of RAM): backgrounds still draw and most text goes missing.
    // Rebuilding the atlas when the window comes back redraws the text.
    window.addEventListener("focus", () => {
        rebuildGlyphAtlas();
        auditAllFits("focus");
    });
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            rebuildGlyphAtlas();
            auditAllFits("visible");
        }
    });
}

// Redraw the block's terminal: see TermWrap.redraw. False when the block has no mounted terminal.
export function redrawTerminal(blockId: string): boolean {
    const wrap = liveTermWraps.get(blockId);
    if (wrap == null) {
        return false;
    }
    wrap.redraw();
    return true;
}

// What each mounted terminal holds, for the launch census (launchcensus.ts): its size, the lines in its buffer
// (scrollback included) and how it draws.
export function mountedTerminals(): { blockId: string; cols: number; lines: number; renderer: "webgl" | "dom" }[] {
    return [...liveTermWraps.entries()].map(([blockId, wrap]) => ({
        blockId,
        cols: wrap.terminal.cols,
        lines: wrap.terminal.buffer.normal.length,
        renderer: wrap.getTermRenderer(),
    }));
}

// The block whose mounted terminal holds the keyboard focus, so a key pressed in a terminal (the panel's, beside the
// agent's) acts on that one. Undefined when focus is outside every terminal.
export function focusedTerminalBlockId(): string | undefined {
    const active = document.activeElement;
    if (active == null) {
        return undefined;
    }
    for (const [blockId, wrap] of liveTermWraps) {
        if (wrap.connectElem.contains(active)) {
            return blockId;
        }
    }
    return undefined;
}

// The last line with text on the block's mounted terminal, which the folded terminal panel shows as its latest output
// (terminaldock.ts lastOutputLine). Undefined when the block has no mounted terminal or nothing is on its screen.
export function latestTerminalLine(blockId: string): string | undefined {
    const lines = liveTermWraps.get(blockId)?.recentLines(40);
    return lines == null ? undefined : lastOutputLine(lines);
}

// detect webgl support
function detectWebGLSupport(): boolean {
    try {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("webgl2");
        // a probe: hand the context back rather than hold one of Chromium's ~16 until a garbage collection
        ctx?.getExtension("WEBGL_lose_context")?.loseContext();
        return !!ctx;
    } catch (e) {
        return false;
    }
}

export const WebGLSupported = detectWebGLSupport();
let loggedWebGL = false;

type TermWrapOptions = {
    keydownHandler?: (e: KeyboardEvent) => boolean;
    useWebGl?: boolean;
    sendDataHandler?: (data: string) => void;
    nodeModel?: BlockNodeModel;
};

export class TermWrap {
    tabId: string;
    blockId: string;
    ptyOffset: number;
    dataBytesProcessed: number;
    terminal: Terminal;
    connectElem: HTMLDivElement;
    fitAddon: FitAddon;
    searchAddon: SearchAddon;
    serializeAddon: SerializeAddon;
    mainFileSubject: SubjectWithRef<WSFileEventData>;
    loaded: boolean;
    // where the shell is by the last prompt (A) or command (C) mark in the output replayed while loading
    replayPosition: "prompt" | "command" | null = null;
    heldData: Uint8Array[];
    handleResize_debounced: () => void;
    hasResized: boolean;
    // set while the pane is hidden, so showing it again rebuilds the WebGL glyph atlas (see handleResize)
    hiddenSinceShown = false;
    // set when output was replayed into a pane that was hidden, so it nudges the PTY when it shows (see initTerminal)
    nudgeOnShow = false;
    // how this pane's fit has gone since it mounted, for the [termfit] lines (termfitdiag.ts)
    fitDiag = {
        mountTs: Date.now(),
        roCalls: 0,
        lastRoTs: 0,
        resizeCalls: 0,
        hiddenSkips: 0,
        shownFits: 0,
        contextLosses: 0,
        sent: "",
        lines: 0,
    };
    sendDataHandler: (data: string) => void;
    onSearchResultsDidChange?: (result: { resultIndex: number; resultCount: number }) => void;
    toDispose: TermTypes.IDisposable[] = [];
    webglAddon: WebglAddon | null = null;
    private webglCanvases: HTMLCanvasElement[] = [];
    webglEnabledAtom: jotai.PrimitiveAtom<boolean>;
    // the renderer asked for (settings, the toggle, a lost context); a hidden pane may park WebGL without changing it
    wantWebGl = false;
    // a hidden pane's WebGL context was given back and comes back when the pane shows
    webglParked = false;
    webglParkTimer: ReturnType<typeof setTimeout> | null = null;
    // a pane shown under its Chat loads its renderer this long after (showRendererLater)
    private showLaterTimer: ReturnType<typeof setTimeout> | null = null;
    pasteActive: boolean = false;
    lastUpdated: number;
    promptMarkers: TermTypes.IMarker[] = [];
    shellIntegrationStatusAtom: jotai.PrimitiveAtom<ShellIntegrationStatus | null>;
    nodeModel: BlockNodeModel; // this can be null
    hoveredLinkUri: string | null = null;
    onLinkHover?: (uri: string | null, mouseX: number, mouseY: number, hint?: string) => void;
    // the terminal Code peek's host, when this terminal has one (codepeekhost.tsx): it takes a Ctrl+Shift+click on a path
    // link, and a link's hover hint names the gesture only while it is set
    peekHandler: ((hit: PeekHit) => void) | null = null;

    // Paste deduplication
    // xterm.js paste() method triggers onData event, which can cause duplicate sends
    lastPasteData: string = "";
    lastPasteTime: number = 0;

    // dev only (for debugging)
    recentWrites: { idx: number; data: string; ts: number }[] = [];
    recentWritesCounter: number = 0;

    // for repaint transaction scrolling behavior
    lastClearScrollbackTs: number = 0;
    lastMode2026SetTs: number = 0;
    lastMode2026ResetTs: number = 0;
    inSyncTransaction: boolean = false;
    inRepaintTransaction: boolean = false;
    // the mouse report encoding the program set, saved with the cache the serialize addon writes without it
    mouseEncoding: number | null = null;

    constructor(
        tabId: string,
        blockId: string,
        connectElem: HTMLDivElement,
        options: TermTypes.ITerminalOptions & TermTypes.ITerminalInitOnlyOptions,
        waveOptions: TermWrapOptions
    ) {
        this.loaded = false;
        this.tabId = tabId;
        this.blockId = blockId;
        liveTermWraps.set(blockId, this);
        this.sendDataHandler = waveOptions.sendDataHandler;
        this.nodeModel = waveOptions.nodeModel;
        this.ptyOffset = 0;
        this.dataBytesProcessed = 0;
        this.hasResized = false;
        this.lastUpdated = Date.now();
        this.promptMarkers = [];
        this.shellIntegrationStatusAtom = jotai.atom(null) as jotai.PrimitiveAtom<ShellIntegrationStatus | null>;
        this.webglEnabledAtom = jotai.atom(false) as jotai.PrimitiveAtom<boolean>;
        this.terminal = new Terminal({ ...options, windowsPty: windowsPtyFor(PLATFORM, null) });
        this.fitAddon = new FitAddon();
        this.serializeAddon = new SerializeAddon();
        this.searchAddon = new SearchAddon();
        this.terminal.loadAddon(this.searchAddon);
        this.terminal.loadAddon(this.fitAddon);
        this.terminal.loadAddon(this.serializeAddon);
        // Unicode 11 widths, as the TUIs measuring their own layout assume: the default v6 table counts many emoji
        // as one cell and misplaces everything after them on the line
        this.terminal.loadAddon(new Unicode11Addon());
        this.terminal.unicode.activeVersion = "11";
        // Sixel and iTerm inline images (imgcat, chafa). Each terminal keeps its decoded images in its own FIFO
        // store and the cockpit runs many terminals at once, so a quarter of the addon's 128 MB default
        this.terminal.loadAddon(new ImageAddon({ storageLimit: 32 }));
        this.terminal.loadAddon(
            new WebLinksAddon(
                (e, uri) => {
                    e.preventDefault();
                    switch (PLATFORM) {
                        case PlatformMacOS:
                            if (e.metaKey) {
                                fireAndForget(() => openLink(uri));
                            }
                            break;
                        default:
                            if (e.ctrlKey) {
                                fireAndForget(() => openLink(uri));
                            }
                            break;
                    }
                },
                {
                    hover: (e, uri) => {
                        this.hoveredLinkUri = uri;
                        this.onLinkHover?.(uri, e.clientX, e.clientY);
                    },
                    leave: () => {
                        this.hoveredLinkUri = null;
                        this.onLinkHover?.(null, 0, 0);
                    },
                }
            )
        );
        // file paths in the output: Ctrl+click opens one beside its agent (termpathlinks.ts). hoveredLinkUri stays a
        // URL's alone: the context menu offers "Open URL" for it, and a Windows path parses as a URL
        const pathHooks = {
            cwd: () => {
                const cwd = WOS.getObjectValue<Block>(WOS.makeORef("block", this.blockId))?.meta?.["cmd:cwd"];
                return typeof cwd === "string" && cwd !== "" ? cwd : null;
            },
            touched: (cwd: string | null, path: string) => touchedPathForBlock(this.blockId, cwd, path),
            activate: (ref: FileRef) => openPathFromTerminal(this.blockId, ref),
            peek: (ref: FileRef, at: PeekAnchor) => {
                if (this.peekHandler == null) {
                    return false;
                }
                this.peekHandler({ ref, ...at });
                return true;
            },
            hover: (e: MouseEvent, ref: FileRef) =>
                this.onLinkHover?.(ref.abs, e.clientX, e.clientY, hintFor(ref, this.peekHandler != null)),
            leave: () => this.onLinkHover?.(null, 0, 0),
        };
        this.toDispose.push(this.terminal.registerLinkProvider(makePathLinkProvider(this.terminal, pathHooks)));
        this.toDispose.push(trackForDev(this.blockId, this.terminal, pathHooks));
        this.setTermRenderer(WebGLSupported && waveOptions.useWebGl ? "webgl" : "dom");
        // Register OSC handlers
        this.terminal.parser.registerOscHandler(7, (data: string) => {
            try {
                return handleOsc7Command(data, this.blockId, this.loaded);
            } catch (e) {
                console.error("[termwrap] osc 7 handler error", this.blockId, e);
                return false;
            }
        });
        this.terminal.parser.registerOscHandler(52, (data: string) => {
            try {
                return handleOsc52Command(data, this.blockId, this.loaded, this);
            } catch (e) {
                console.error("[termwrap] osc 52 handler error", this.blockId, e);
                return false;
            }
        });
        this.terminal.parser.registerOscHandler(16162, (data: string) => {
            try {
                return handleOsc16162Command(data, this.blockId, this.loaded, this);
            } catch (e) {
                console.error("[termwrap] osc 16162 handler error", this.blockId, e);
                return false;
            }
        });
        this.toDispose.push(
            this.terminal.parser.registerCsiHandler({ final: "J" }, (params) => {
                if (params == null || params.length < 1) {
                    return false;
                }
                if (params[0] === 3) {
                    this.lastClearScrollbackTs = Date.now();
                    if (this.inSyncTransaction) {
                        console.log("[termwrap] repaint transaction starting");
                        this.inRepaintTransaction = true;
                    }
                }
                return false;
            })
        );
        this.toDispose.push(
            this.terminal.parser.registerCsiHandler({ prefix: "?", final: "h" }, (params) => {
                if (params == null || params.length < 1) {
                    return false;
                }
                this.mouseEncoding = nextMouseEncoding(this.mouseEncoding, params, true);
                if (params[0] === 2026) {
                    this.lastMode2026SetTs = Date.now();
                    this.inSyncTransaction = true;
                }
                return false;
            })
        );
        this.toDispose.push(
            this.terminal.parser.registerCsiHandler({ prefix: "?", final: "l" }, (params) => {
                if (params == null || params.length < 1) {
                    return false;
                }
                this.mouseEncoding = nextMouseEncoding(this.mouseEncoding, params, false);
                if (params[0] === 2026) {
                    this.lastMode2026ResetTs = Date.now();
                    this.inSyncTransaction = false;
                    const wasRepaint = this.inRepaintTransaction;
                    this.inRepaintTransaction = false;
                    if (wasRepaint && Date.now() - this.lastClearScrollbackTs <= MaxRepaintTransactionMs) {
                        setTimeout(() => {
                            console.log("[termwrap] repaint transaction complete, scrolling to bottom");
                            this.terminal.scrollToBottom();
                        }, 20);
                    }
                }
                return false;
            })
        );
        this.toDispose.push(
            this.terminal.onBell(() => {
                if (!this.loaded) {
                    return true;
                }
                console.log("BEL received in terminal", this.blockId);
                const bellIndicatorEnabled =
                    globalStore.get(getOverrideConfigAtom(this.blockId, "term:bellindicator")) ?? false;
                if (bellIndicatorEnabled) {
                    setBadge(this.blockId, { icon: "bell", color: "#fbbf24", priority: 1 });
                }
                return true;
            })
        );
        this.terminal.attachCustomKeyEventHandler((e: KeyboardEvent) => {
            const text = multiCharTextKey(e);
            if (text != null) {
                e.preventDefault();
                this.terminal.input(text, true);
                return false;
            }
            if (!waveOptions.keydownHandler) {
                return true;
            }
            return waveOptions.keydownHandler(e);
        });
        this.connectElem = connectElem;
        this.mainFileSubject = null;
        this.heldData = [];
        const handleResizeDebounced = debounce(50, this.handleResize.bind(this));
        this.handleResize_debounced = () => {
            this.fitDiag.roCalls++;
            this.fitDiag.lastRoTs = Date.now();
            handleResizeDebounced();
        };
        this.terminal.open(this.connectElem);
        // the Chat over the pane went away: it is seen now, so it shows at once (handleResize)
        this.toDispose.push({
            dispose: onTermCoverChange(this.blockId, () => {
                if (!isTermCovered(this.blockId)) {
                    this.handleResize_debounced();
                }
            }),
        });

        // native drag-drop is off so HTML5 drag works, and a dropped file carries no path in the webview. The
        // drop bubbles up to CockpitFocusPane, which copies the file and pastes its path (uploadsingest.ts);
        // here it is only kept from navigating the webview to the file.
        const dropGuard = (e: DragEvent) => e.preventDefault();
        this.connectElem.addEventListener("dragover", dropGuard);
        this.connectElem.addEventListener("drop", dropGuard);
        this.toDispose.push({
            dispose: () => {
                this.connectElem.removeEventListener("dragover", dropGuard);
                this.connectElem.removeEventListener("drop", dropGuard);
            },
        });
        this.logFit("mount");
        // a gpu reset paints a lost webgl canvas white (with a sad face) while the addon waits up to 3s
        // for a restore; drop to the dom renderer at once instead. the event doesn't bubble, so capture it.
        // webgl is retried once the gpu is back, unless losses keep coming, so a flaky gpu can't loop.
        let lastLossTs = 0;
        let retryTimer: ReturnType<typeof setTimeout> = null;
        const contextLostHandler = () => {
            const now = Date.now();
            const repeated = now - lastLossTs < WebglLossWindowMs;
            lastLossTs = now;
            this.fitDiag.contextLosses++;
            this.logFit("context-lost");
            this.setTermRenderer("dom");
            clearTimeout(retryTimer);
            if (!repeated) {
                retryTimer = setTimeout(() => {
                    if (this.isHidden()) {
                        // a hidden pane loads WebGL again when it shows (unparkWebGl)
                        this.wantWebGl = WebGLSupported;
                        this.webglParked = true;
                        return;
                    }
                    try {
                        this.setTermRenderer("webgl");
                    } catch (e) {
                        // chromium turns webgl off after repeated gpu crashes; the addon then throws
                        console.log("[termwrap] webgl retry failed, staying on dom", this.blockId, e);
                    }
                }, WebglRetryDelayMs);
            }
        };
        this.connectElem.addEventListener("webglcontextlost", contextLostHandler, true);
        this.toDispose.push({
            dispose: () => {
                clearTimeout(retryTimer);
                this.connectElem.removeEventListener("webglcontextlost", contextLostHandler, true);
            },
        });
        this.handleResize();
        startFitAudit();
        const pasteHandler = this.pasteHandler.bind(this);
        this.connectElem.addEventListener("paste", pasteHandler, true);
        this.toDispose.push({
            dispose: () => {
                this.connectElem.removeEventListener("paste", pasteHandler, true);
            },
        });
        // lets the cockpit paste into this terminal by block id (the path of a dropped or attached file).
        // handleTermData drops everything until the first load finishes, so a paste before then is refused.
        this.toDispose.push({
            dispose: registerTermHandle(this.blockId, {
                paste: (text) => {
                    if (!this.loaded) {
                        return false;
                    }
                    this.terminal.paste(text);
                    return true;
                },
                focus: () => this.terminal.focus(),
                lines: (count) => this.recentRows(count),
                ready: () => this.loaded,
                shape: () => {
                    const buffer = this.terminal.buffer.active;
                    return {
                        rows: this.terminal.rows,
                        cols: this.terminal.cols,
                        alt: buffer.type === "alternate",
                        length: buffer.length,
                        baseY: buffer.baseY,
                        viewportY: buffer.viewportY,
                        hidden: this.isHidden(),
                        bytes: this.dataBytesProcessed,
                    };
                },
            }),
        });
        // a lost glyph texture (see startFitAudit) also redraws when the terminal takes focus
        const refreshGlyphs = () => {
            if (document.visibilityState === "visible") {
                rebuildGlyphAtlas();
            }
        };
        this.terminal.textarea?.addEventListener("focus", refreshGlyphs);
        this.toDispose.push({
            dispose: () => {
                this.terminal.textarea?.removeEventListener("focus", refreshGlyphs);
            },
        });
    }

    getZoneId(): string {
        return this.blockId;
    }

    setCursorStyle(cursorStyle: string) {
        this.terminal.options.cursorStyle = normalizeCursorStyle(cursorStyle);
    }

    setCursorBlink(cursorBlink: boolean) {
        this.terminal.options.cursorBlink = cursorBlink ?? false;
    }

    setTermRenderer(renderer: "webgl" | "dom") {
        this.wantWebGl = renderer === "webgl" && WebGLSupported;
        this.webglParked = false;
        this.applyTermRenderer(renderer);
    }

    // Each WebGL terminal holds its own context in the GPU process, and every pane stays mounted while hidden, so a
    // pane hidden past WebGLParkDelayMs draws with the DOM renderer (xterm draws nothing while hidden anyway) and loads
    // WebGL again when it shows.
    private parkWebGlWhenHidden() {
        if (this.webglAddon == null || this.webglParkTimer != null) {
            return;
        }
        this.webglParkTimer = setTimeout(() => {
            this.webglParkTimer = null;
            if (this.webglAddon != null && this.isHidden()) {
                this.applyTermRenderer("dom");
                this.webglParked = true;
            }
        }, WebGLParkDelayMs);
    }

    // true when it loaded WebGL again, which starts from the current glyph atlas
    private unparkWebGl(): boolean {
        if (this.webglParkTimer != null) {
            clearTimeout(this.webglParkTimer);
            this.webglParkTimer = null;
        }
        if (!this.webglParked) {
            return false;
        }
        this.webglParked = false;
        if (!this.wantWebGl) {
            return false;
        }
        this.applyTermRenderer("webgl");
        return true;
    }

    private applyTermRenderer(renderer: "webgl" | "dom") {
        if (renderer === "webgl") {
            if (this.webglAddon != null) {
                return;
            }
            if (!WebGLSupported) {
                renderer = "dom";
            }
        } else {
            if (this.webglAddon == null) {
                return;
            }
        }
        this.disposeWebGl();
        if (renderer === "webgl") {
            const before = new Set(this.terminal.element?.querySelectorAll("canvas") ?? []);
            const addon = new WebglAddon();
            this.terminal.loadAddon(addon);
            // the canvases the addon added (its WebGL one and its link layer's 2D one), so disposeWebGl releases
            // exactly them and never calls getContext on a canvas with no context yet, which would make one
            this.webglCanvases = [...(this.terminal.element?.querySelectorAll("canvas") ?? [])].filter(
                (c) => !before.has(c)
            );
            this.webglAddon = addon;
            globalStore.set(this.webglEnabledAtom, true);
            if (!loggedWebGL) {
                console.log("loaded webgl!");
                loggedWebGL = true;
            }
        }
    }

    // The addon's dispose() only takes its canvas out of the DOM, so its context stayed live, one of Chromium's ~16,
    // until a garbage collection: every park, renderer switch and closed pane left one, and past the cap Chromium
    // dropped the Jarvis hologram's. Lost after the dispose, the event it fires reaches no listener (webglrelease.ts).
    private disposeWebGl() {
        if (this.webglAddon == null) {
            return;
        }
        const canvases = this.webglCanvases;
        this.webglCanvases = [];
        this.webglAddon.dispose();
        this.webglAddon = null;
        globalStore.set(this.webglEnabledAtom, false);
        releaseWebGlCanvases(canvases);
    }

    getTermRenderer(): "webgl" | "dom" {
        return this.webglAddon != null ? "webgl" : "dom";
    }

    isWebGlEnabled(): boolean {
        return this.webglAddon != null;
    }

    async initTerminal() {
        const copyOnSelectAtom = getSettingsKeyAtom("term:copyonselect");
        const trimTrailingWhitespaceAtom = getSettingsKeyAtom("term:trimtrailingwhitespace");
        this.toDispose.push(this.terminal.onData(this.handleTermData.bind(this)));
        this.toDispose.push(
            this.terminal.onSelectionChange(
                debounce(50, () => {
                    if (!globalStore.get(copyOnSelectAtom)) {
                        return;
                    }
                    // Don't copy-on-select when the search bar has focus — navigating
                    // search results changes the terminal selection programmatically.
                    const active = document.activeElement;
                    if (active != null && active.closest(".search-container") != null) {
                        return;
                    }
                    let selectedText = this.terminal.getSelection();
                    if (selectedText.length > 0) {
                        if (globalStore.get(trimTrailingWhitespaceAtom) !== false) {
                            selectedText = trimTerminalSelection(selectedText);
                        }
                        navigator.clipboard.writeText(selectedText);
                    }
                })
            )
        );
        if (this.onSearchResultsDidChange != null) {
            this.toDispose.push(this.searchAddon.onDidChangeResults(this.onSearchResultsDidChange.bind(this)));
        }

        this.mainFileSubject = getFileSubject(this.getZoneId(), TermFileName);
        this.mainFileSubject.subscribe(this.handleNewFileSubjectData.bind(this));

        try {
            const rtInfo = await RpcApi.GetRTInfoCommand(TabRpcClient, {
                oref: WOS.makeORef("block", this.blockId),
            });
            let shellState: ShellIntegrationStatus = null;
            setLastCommand(this.blockId, rtInfo?.["shell:lastcmd"]);
            setCommandRunning(this.blockId, rtInfo?.["shell:state"] === "running-command");

            if (rtInfo && rtInfo["shell:integration"]) {
                shellState = rtInfo["shell:state"] as ShellIntegrationStatus;
                globalStore.set(this.shellIntegrationStatusAtom, shellState || null);
            } else {
                globalStore.set(this.shellIntegrationStatusAtom, null);
            }
        } catch (e) {
            console.log("Error loading runtime info:", e);
        }
        // the Windows build decides whether xterm or ConPTY reflows a resized screen; set before any output is written
        const windowsPty = windowsPtyFor(PLATFORM, await readPlatformVersion());
        if (windowsPty != null) {
            this.terminal.options.windowsPty = windowsPty;
        }

        let replayed = false;
        try {
            replayed = await this.loadInitialTerminalData();
        } finally {
            this.loaded = true;
        }
        // the replayed output was drawn at whatever sizes the PTY had while it ran, and the PTY is already this pane's
        // size, so no resize would come to make a TUI repaint the lines that came out garbled: nudge one
        if (replayed) {
            if (this.isHidden()) {
                this.nudgeOnShow = true;
            } else {
                this.nudgePtySize();
            }
        }
        // a prompt replayed after the runtime info was read (a command that ended, or a shell started, while this
        // loaded) clears the running mark; a replayed command never sets it, since its shell may be gone
        if (this.replayPosition === "prompt") {
            setCommandRunning(this.blockId, false);
        }
        this.startIfHiddenLaunch(replayed);
        this.runProcessIdleTimeout();
    }

    // a new launch whose pane is hidden starts now, not when someone first opens it (hiddenstart.ts)
    private startIfHiddenLaunch(replayed: boolean) {
        if (!startsWhileHidden({ hidden: this.isHidden(), started: this.hasResized, replayed })) {
            return;
        }
        const onScreen = [...liveTermWraps.values()]
            .filter((w) => w !== this && w.loaded && !w.isHidden())
            .map((w) => ({ cols: w.terminal.cols, rows: w.terminal.rows }));
        const size = hiddenStartSize(onScreen, { cols: this.terminal.cols, rows: this.terminal.rows });
        if (size.cols !== this.terminal.cols || size.rows !== this.terminal.rows) {
            this.terminal.resize(size.cols, size.rows);
        }
        this.hasResized = true;
        // its first fit, when it shows, sends the PTY the pane's real size, and the TUI repaints whole at it
        this.logFit("hidden-start");
        this.resyncController("hidden launch");
    }

    dispose() {
        if (liveTermWraps.get(this.blockId) === this) {
            liveTermWraps.delete(this.blockId);
        }
        this.promptMarkers.forEach((marker) => {
            try {
                marker.dispose();
            } catch (_) {
                /* nothing */
            }
        });
        this.promptMarkers = [];
        if (this.webglParkTimer != null) {
            clearTimeout(this.webglParkTimer);
            this.webglParkTimer = null;
        }
        if (this.showLaterTimer != null) {
            clearTimeout(this.showLaterTimer);
            this.showLaterTimer = null;
        }
        this.disposeWebGl();
        this.terminal.dispose();
        this.toDispose.forEach((d) => {
            try {
                d.dispose();
            } catch (_) {
                /* nothing */
            }
        });
        this.mainFileSubject.release();
    }

    handleTermData(data: string) {
        if (!this.loaded) {
            return;
        }

        this.sendDataHandler?.(data);
    }

    addFocusListener(focusFn: () => void) {
        this.terminal.textarea.addEventListener("focus", focusFn);
    }

    setPeekHandler(handler: ((hit: PeekHit) => void) | null) {
        this.peekHandler = handler;
    }

    // a marker on a buffer row (0-based, from the top of the scrollback), which follows the row as the buffer scrolls and
    // trims; what the terminal Code peek's card and line band hang from
    markLine(bufferLine: number): TermTypes.IMarker | undefined {
        const buf = this.terminal.buffer.active;
        return this.terminal.registerMarker(bufferLine - (buf.baseY + buf.cursorY));
    }

    handleNewFileSubjectData(msg: WSFileEventData) {
        if (msg.fileop == "truncate") {
            this.terminal.clear();
            this.heldData = [];
        } else if (msg.fileop == "append") {
            const decodedData = base64ToArray(msg.data64);
            if (this.loaded) {
                this.doTerminalWrite(decodedData, null);
            } else {
                this.heldData.push(decodedData);
            }
        } else {
            console.log("bad fileop for terminal", msg);
            return;
        }
    }

    doTerminalWrite(data: string | Uint8Array, setPtyOffset?: number): Promise<void> {
        if (isDev() && this.loaded) {
            const dataStr = data instanceof Uint8Array ? new TextDecoder().decode(data) : data;
            this.recentWrites.push({ idx: this.recentWritesCounter++, ts: Date.now(), data: dataStr });
            if (this.recentWrites.length > 50) {
                this.recentWrites.shift();
            }
        }
        let resolve: () => void = null;
        const prtn = new Promise<void>((presolve, _) => {
            resolve = presolve;
        });
        this.terminal.write(data, () => {
            if (setPtyOffset != null) {
                this.ptyOffset = setPtyOffset;
            } else {
                this.ptyOffset += data.length;
                this.dataBytesProcessed += data.length;
            }
            this.lastUpdated = Date.now();
            resolve();
        });
        return prtn;
    }

    // Write saved output at the size it was drawn at, then give the pane its size back. xterm parses a write on a
    // later tick: resizing back before it lands parses the output at the current size.
    private async writeAtSize(data: Uint8Array, setPtyOffset: number, size: TermSize | null) {
        const cur: TermSize = { rows: this.terminal.rows, cols: this.terminal.cols };
        const resize = size?.rows > 0 && size?.cols > 0 && (size.rows != cur.rows || size.cols != cur.cols);
        if (resize) {
            console.log("terminal restore size mismatch, temp resize", size, cur);
            this.terminal.resize(size.cols, size.rows);
        }
        await this.doTerminalWrite(data, setPtyOffset);
        if (resize) {
            this.terminal.resize(cur.cols, cur.rows);
        }
    }

    // true when it wrote any saved output into the terminal
    async loadInitialTerminalData(): Promise<boolean> {
        const startTs = Date.now();
        const zoneId = this.getZoneId();
        const { data: cacheData, fileInfo: cacheFile } = await fetchWaveFile(zoneId, TermCacheFileName);
        let ptyOffset = 0;
        let replayed = false;
        if (cacheFile != null) {
            ptyOffset = cacheFile.meta["ptyoffset"] ?? 0;
            if (cacheData.byteLength > 0) {
                replayed = true;
                await this.writeAtSize(cacheData, ptyOffset, cacheFile.meta["termsize"]);
            }
        }
        const { data: mainData, fileInfo: mainFile } = await fetchWaveFile(zoneId, TermFileName, ptyOffset);
        console.log(
            `terminal loaded cachefile:${cacheData?.byteLength ?? 0} main:${mainData?.byteLength ?? 0} bytes, ${Date.now() - startTs}ms`
        );
        if (mainFile != null) {
            // the output after the cache was drawn at the PTY's size, which the block keeps from its last resize. A
            // worker the engine started runs with no pane, at the backend's 25x80, until one first shows it: written
            // at that pane's width, its TUI's cursor moves landed on the wrong rows and garbled the frame
            const block = WOS.getObjectValue<Block>(WOS.makeORef("block", this.blockId));
            const unshownWorker = block?.meta?.["agent:runid"] != null ? { rows: 25, cols: 80 } : null;
            await this.writeAtSize(mainData, null, block?.runtimeopts?.termsize ?? unshownWorker);
            replayed ||= mainData.byteLength > 0;
        }
        return replayed;
    }

    // why a remount must not relaunch this block, so its last frame stays up; null when the block may relaunch.
    // "sleeping": the agent was put to sleep and only Wake brings it back. Otherwise the status of the run an
    // engine worker belongs to when that run is over, or blocked on a stopped worker.
    async blockedFromRelaunch(): Promise<string | null> {
        const meta = WOS.getObjectValue<Block>(WOS.makeORef("block", this.blockId))?.meta;
        const runId = meta?.["agent:runid"];
        const run =
            typeof runId === "string" && runId && !isAgentSleeping(meta)
                ? await WOS.loadAndPinWaveObject<Run>(WOS.makeORef("run", runId)).catch(() => null)
                : null;
        return relaunchBlockedBy(meta, run?.status);
    }

    async resyncController(reason: string) {
        dlog("resync controller", this.blockId, reason);
        const runStatus = await this.blockedFromRelaunch();
        if (runStatus === "sleeping") {
            return; // the Wake card over the terminal says so; the old output stays up
        }
        if (runStatus != null) {
            const notice =
                runStatus === "blocked"
                    ? "this worker stopped; resume it from its run"
                    : "this worker's run is over; it was not relaunched";
            this.terminal.write(`\r\n\x1b[2m[arc] ${notice}\x1b[0m\r\n`);
            return;
        }
        const rtOpts: RuntimeOpts = { termsize: { rows: this.terminal.rows, cols: this.terminal.cols } };
        try {
            await resyncController({ tabid: this.tabId, blockid: this.blockId, rtopts: rtOpts });
        } catch (e) {
            console.log(`error controller resync (${reason})`, this.blockId, e);
            const message = e instanceof Error ? e.message : String(e);
            // red, unlike the dim [arc] notices: the terminal theme maps it to its error color
            this.terminal.write(`\r\n\x1b[31m[arc] could not start: ${message}\x1b[0m\r\n`);
        }
    }

    // A pane coming on screen loads WebGL again when it was parked, else rebuilds the glyph atlas: every WebGL terminal
    // shares one, which the visible ones grow and repack while this one is hidden; shown again, it drew from stale glyph
    // positions and its text came out garbled until a window focus rebuilt the atlas. Showing a pane (choosing its
    // agent) rebuilds it here, for every terminal (rebuildGlyphAtlas), or the panes already on screen beside it would
    // draw from the emptied atlas.
    private showRenderer() {
        if (this.showLaterTimer != null) {
            clearTimeout(this.showLaterTimer);
            this.showLaterTimer = null;
        }
        const reloadedWebGl = this.unparkWebGl();
        if (this.hiddenSinceShown) {
            this.hiddenSinceShown = false;
            if (!reloadedWebGl) {
                rebuildGlyphAtlas();
            }
        }
    }

    // showRenderer once the pane has stayed on screen under its Chat for CoveredShowDelayMs: a WebGL context and its
    // shaders cost the main thread about 0.1 s, which on the click that showed it was a stall as the new agent drew
    private showRendererLater() {
        if (this.showLaterTimer != null) {
            return;
        }
        this.showLaterTimer = setTimeout(() => {
            this.showLaterTimer = null;
            if (!this.isHidden()) {
                this.showRenderer();
                // the fit put off for this load (fitWaitsForWebGl) comes now, with WebGL's cells; one that already ran
                // with them finds the size unchanged and sends the PTY nothing
                this.fitAndSend();
            }
        }, CoveredShowDelayMs);
    }

    // A pane hidden past WebGLParkDelayMs draws with the DOM renderer, whose cells are a little wider than WebGL's (8.4
    // against 8.2 px on 2026-12-11). Fit while it is still parked and the PTY got 122 columns where WebGL fits 126,
    // then 126 again from the audit once WebGL had loaded: two resizes on each switch back to an agent under its Chat,
    // and a TUI repaints whole on each (Claude Code redrew its screen twice). A pane fit before waits for the load.
    private fitWaitsForWebGl(): boolean {
        return this.hasResized && this.webglParked && this.wantWebGl;
    }

    // display:none on the pane or an ancestor: offsetParent null, 0 size
    private isHidden(): boolean {
        return (
            this.connectElem.offsetParent == null ||
            this.connectElem.clientWidth === 0 ||
            this.connectElem.clientHeight === 0
        );
    }

    handleResize() {
        this.fitDiag.resizeCalls++;
        // skip while hidden/detached (display:none -> offsetParent null, 0 size) so we don't fit to a
        // 0-size box and shrink the PTY; the ResizeObserver fires again with real dims on re-show.
        if (this.isHidden()) {
            this.fitDiag.hiddenSkips++;
            this.hiddenSinceShown = true;
            if (this.showLaterTimer != null) {
                clearTimeout(this.showLaterTimer);
                this.showLaterTimer = null;
            }
            this.parkWebGlWhenHidden();
            return;
        }
        // under a Chat (termcover.ts) nothing of the pane is seen: what showing it costs waits until the switch that
        // brought it has drawn, and a pane passed over on the way to another agent never pays it
        if (isTermCovered(this.blockId)) {
            this.showRendererLater();
            if (this.fitWaitsForWebGl()) {
                return;
            }
        } else {
            this.showRenderer();
        }
        this.fitAndSend();
    }

    // Fits xterm to the pane and sends the PTY the size when it changed.
    private fitAndSend() {
        const oldRows = this.terminal.rows;
        const oldCols = this.terminal.cols;
        this.fitAddon.fit();
        if (oldRows !== this.terminal.rows || oldCols !== this.terminal.cols) {
            const termSize: TermSize = { rows: this.terminal.rows, cols: this.terminal.cols };
            console.log(
                "[termwrap] resize",
                `${oldRows}x${oldCols}`,
                "->",
                `${this.terminal.rows}x${this.terminal.cols}`
            );
            RpcApi.ControllerInputCommand(TabRpcClient, { blockid: this.blockId, termsize: termSize }).catch((e) =>
                console.error("terminal resize", this.blockId, e)
            );
            this.fitDiag.sent = `${termSize.cols}x${termSize.rows}`;
        }
        this.fitDiag.shownFits++;
        if (this.fitDiag.shownFits === 1) {
            this.logFit("first-fit", { from: `${oldCols}x${oldRows}` });
        } else if (this.fitAddon.proposeDimensions() == null) {
            this.logFit("fit-none");
        }
        dlog("resize", `${this.terminal.rows}x${this.terminal.cols}`, `${oldRows}x${oldCols}`, this.hasResized);
        if (!this.hasResized) {
            this.hasResized = true;
            this.resyncController("initial resize");
        }
        if (this.nudgeOnShow) {
            this.nudgeOnShow = false;
            this.nudgePtySize();
        }
    }

    // The pane's text can come out garbled: a lost glyph texture, or a TUI that drew for a size other than the pane's
    // and repaints only the lines it changes, so the stale ones stay. Fit to the pane, rebuild the glyphs and repaint
    // xterm, then narrow the PTY one column and give it back: a TUI repaints whole on a resize, at the right size.
    redraw() {
        this.logFit("redraw");
        if (this.isHidden()) {
            return;
        }
        this.fitAddon.fit();
        rebuildGlyphAtlas();
        this.terminal.refresh(0, this.terminal.rows - 1);
        this.nudgePtySize();
    }

    // A visible pane whose xterm is not the size its box fits missed a fit (termfitdiag.ts): log what its fit went
    // through, then fit it, which sends the PTY the size as the ResizeObserver's fit would have.
    auditFit(trigger: string) {
        // a renderer load still to come (showRendererLater) brings its own fit, with the cells it draws
        if (
            !this.loaded ||
            Date.now() - this.fitDiag.lastRoTs < FitAuditSettleMs ||
            this.isHidden() ||
            this.showLaterTimer != null
        ) {
            return;
        }
        if (!isStaleFit({ cols: this.terminal.cols, rows: this.terminal.rows }, this.fitAddon.proposeDimensions())) {
            return;
        }
        this.logFit("stale", { trigger });
        this.handleResize();
        this.logFit("refit", { trigger });
    }

    private logFit(event: string, extra: Record<string, string> = {}) {
        const diag = this.fitDiag;
        if (diag.lines >= MaxFitDiagLines) {
            return;
        }
        diag.lines++;
        const now = Date.now();
        const proposed = this.fitAddon.proposeDimensions();
        const cell = (this.terminal as any)._core?._renderService?.dimensions?.css?.cell;
        const meta = WOS.getObjectValue<Block>(WOS.makeORef("block", this.blockId))?.meta;
        getApi().sendLog(
            formatFitDiag(event, this.blockId, {
                ...extra,
                xterm: `${this.terminal.cols}x${this.terminal.rows}`,
                fits: proposed ? `${proposed.cols}x${proposed.rows}` : "?",
                box: `${this.connectElem.clientWidth}x${this.connectElem.clientHeight}`,
                hidden: this.isHidden(),
                page: document.visibilityState,
                focus: document.hasFocus(),
                renderer: this.getTermRenderer(),
                parked: this.webglParked,
                cell: cell ? `${cell.width.toFixed(1)}x${cell.height.toFixed(1)}` : null,
                worker: meta?.["agent:runid"] != null,
                age: now - diag.mountTs,
                ro: diag.roCalls,
                lastRo: diag.lastRoTs ? now - diag.lastRoTs : null,
                resizes: diag.resizeCalls,
                hiddenSkips: diag.hiddenSkips,
                shownFits: diag.shownFits,
                sent: diag.sent || null,
                losses: diag.contextLosses,
                loaded: this.loaded,
            })
        );
    }

    // Narrow the PTY one column and give it back, so a TUI repaints whole at the pane's size
    private nudgePtySize() {
        const rows = this.terminal.rows;
        const cols = this.terminal.cols;
        fireAndForget(() =>
            RpcApi.ControllerInputCommand(TabRpcClient, {
                blockid: this.blockId,
                termsize: { rows, cols: Math.max(cols - 1, 1) },
            })
        );
        setTimeout(() => {
            fireAndForget(() =>
                RpcApi.ControllerInputCommand(TabRpcClient, {
                    blockid: this.blockId,
                    termsize: { rows: this.terminal.rows, cols: this.terminal.cols },
                })
            );
        }, RedrawNudgeMs);
    }

    processAndCacheData() {
        if (this.dataBytesProcessed < MinDataProcessedForCache) {
            return;
        }
        const serializedOutput = withMouseEncoding(this.serializeAddon.serialize(), this.mouseEncoding);
        const termSize: TermSize = { rows: this.terminal.rows, cols: this.terminal.cols };
        console.log("idle timeout term", this.dataBytesProcessed, serializedOutput.length, termSize);
        fireAndForget(() =>
            services.BlockService.SaveTerminalState(this.blockId, serializedOutput, "full", this.ptyOffset, termSize)
        );
        this.dataBytesProcessed = 0;
    }

    runProcessIdleTimeout() {
        setTimeout(() => {
            window.requestIdleCallback(() => {
                this.processAndCacheData();
                this.runProcessIdleTimeout();
            });
        }, 5000);
    }

    async pasteHandler(e?: ClipboardEvent): Promise<void> {
        this.pasteActive = true;
        e?.preventDefault();
        e?.stopPropagation();

        try {
            const clipboardData = await extractAllClipboardData(e);
            let firstImage = true;
            for (const data of clipboardData) {
                if (data.image && SupportsImageInput) {
                    if (!firstImage) {
                        await new Promise((r) => setTimeout(r, 150));
                    }
                    const tempPath = await createTempFileFromBlob(data.image);
                    const screenBefore = this.recentLines();
                    this.terminal.paste(pasteTextFor(tempPath));
                    recordPastedImage(this.blockId, tempPath, data.image, screenBefore, () => this.recentLines());
                    firstImage = false;
                }
                if (data.text) {
                    this.terminal.paste(data.text);
                }
            }
        } catch (err) {
            console.error("Paste error:", err);
        } finally {
            setTimeout(() => {
                this.pasteActive = false;
            }, 30);
        }
    }

    // the bottom of the buffer, where a TUI draws its prompt
    recentLines(count = 200): string[] {
        const buffer = this.terminal?.buffer.active;
        if (!buffer) {
            return [];
        }
        return bufferLinesToText(buffer, Math.max(0, buffer.length - count), buffer.length);
    }

    // the bottom `count` rows of the buffer, one per screen row (bufferRowsToText): what the cockpit reads Claude Code's
    // dialogs, footer and input box off
    recentRows(count = 200): string[] {
        const buffer = this.terminal?.buffer.active;
        if (!buffer) {
            return [];
        }
        return bufferRowsToText(buffer, Math.max(0, buffer.length - count), buffer.length);
    }

    getScrollbackContent(): string {
        if (!this.terminal) {
            return "";
        }
        const buffer = this.terminal.buffer.active;
        const lines = bufferLinesToText(buffer, 0, buffer.length);
        return lines.join("\n");
    }
}
