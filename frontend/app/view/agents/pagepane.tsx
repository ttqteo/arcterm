// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The details rail's Page tab: the agent's localhost page beside its Chat, with its header (Back, Forward, Reload, the
// address with the port's dot, Open in browser). The frame is not drawn here but by AppFrames in the shell, over the
// slot left for it (apppane.tsx). The state is pagestore.ts's.

import { getApi } from "@/app/store/global";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ArrowLeft, ArrowRight, ExternalLink, RotateCw } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { AppSlotView } from "./apppane";
import { addressShown, hasFrame, pageFrameKey, pageHost, portDot, portTip, type Page } from "./pagemodel";
import {
    checkPagePort,
    openPageInBrowser,
    pageHistory,
    pagesAtom,
    reloadPage,
    submitPageAddress,
    trackPageAddress,
} from "./pagestore";
import { SWAP_BTN, SWAP_PRIMARY_BTN } from "./swapbar";
import { BUTTON } from "./terminalpaneheadview";

const PORT_CHECK_MS = 2000;
const ADDRESS_READ_MS = 1000;

const DOT = { checking: "bg-muted animate-pulse", up: "bg-success", down: "bg-muted" } as const;

// `active` false (the Agent surface or the rail out of sight): nothing is polled and the slot is not published
export function PagePane({ agentId, active }: { agentId: string; active: boolean }) {
    const page = useAtomValue(pagesAtom)[agentId];
    const host = page == null ? null : pageHost(page.url);
    useEffect(() => {
        if (!active || host == null) {
            return;
        }
        void checkPagePort(agentId);
        void trackPageAddress(agentId);
        const port = setInterval(() => void checkPagePort(agentId), PORT_CHECK_MS);
        const address = setInterval(() => void trackPageAddress(agentId), ADDRESS_READ_MS);
        return () => {
            clearInterval(port);
            clearInterval(address);
        };
    }, [agentId, active, host]);
    if (page == null) {
        return null;
    }
    return (
        <div data-page-pane={agentId} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <PageHeader agentId={agentId} page={page} />
            {hasFrame(page.port) ? (
                <AppSlotView tabId={pageFrameKey(agentId)} active={active} />
            ) : page.port === "never" ? (
                <NothingAnswers agentId={agentId} url={page.url} />
            ) : (
                <div className="min-h-0 flex-1" />
            )}
        </div>
    );
}

function PageHeader({ agentId, page }: { agentId: string; page: Page }) {
    // what is being typed; null shows the page's own address, which follows the page
    const [draft, setDraft] = useState<string | null>(null);
    const dot = portDot(page.port);
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
            e.preventDefault();
            submitPageAddress(agentId, e.currentTarget.value);
            setDraft(null);
        } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
        }
    };
    return (
        <div className="flex h-[40px] shrink-0 items-center gap-[4px] border-y border-border bg-surface pl-[10px] pr-[8px]">
            <button
                type="button"
                data-page-back
                aria-label="Back"
                title="Back"
                disabled={!hasFrame(page.port)}
                onClick={() => void pageHistory(agentId, -1)}
                className={BUTTON}
            >
                <ArrowLeft size={14} aria-hidden />
            </button>
            <button
                type="button"
                data-page-forward
                aria-label="Forward"
                title="Forward"
                disabled={!hasFrame(page.port)}
                onClick={() => void pageHistory(agentId, 1)}
                className={BUTTON}
            >
                <ArrowRight size={14} aria-hidden />
            </button>
            <button
                type="button"
                data-page-reload
                aria-label="Reload the page (Ctrl+R in it)"
                title="Reload the page (Ctrl+R in it)"
                onClick={() => void reloadPage(agentId)}
                className={BUTTON}
            >
                <RotateCw size={14} aria-hidden />
            </button>
            {/* Escape here drops what is typed: without this the cockpit's Escape would take it first */}
            <label
                data-owns-keys
                className="mx-[4px] flex h-[26px] min-w-0 flex-1 items-center gap-[7px] rounded-[7px] border border-border bg-background px-[10px] focus-within:border-accent"
            >
                <span
                    data-page-dot={dot}
                    title={portTip(page.port, pageHost(page.url))}
                    className={cn("h-[6px] w-[6px] shrink-0 rounded-full", DOT[dot])}
                />
                <input
                    data-page-address
                    aria-label="Address"
                    spellCheck={false}
                    value={draft ?? addressShown(page.url)}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onKeyDown}
                    onBlur={() => setDraft(null)}
                    className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[12.5px] text-primary outline-none"
                />
            </label>
            <button
                type="button"
                data-page-browser
                aria-label="Open this page in the browser"
                title="Open this page in the browser"
                onClick={() => void openPageInBrowser(agentId)}
                className={BUTTON}
            >
                <ExternalLink size={14} aria-hidden />
            </button>
        </div>
    );
}

// nothing has answered since the page opened: it opens by itself once the port does
function NothingAnswers({ agentId, url }: { agentId: string; url: string }) {
    return (
        <div data-page-card className="flex flex-1 items-center justify-center p-6">
            <div className="flex w-[380px] max-w-full flex-col gap-3 rounded-[8px] border border-edge-mid bg-surface-raised p-5">
                <div className="text-[14px] font-semibold text-primary">{portTip("never", pageHost(url))}</div>
                <div className="text-[12.5px] leading-[1.5] text-muted">
                    The page opens by itself when the port answers.
                </div>
                <div className="flex gap-2">
                    <button
                        type="button"
                        data-page-retry
                        onClick={() => void checkPagePort(agentId)}
                        className={SWAP_PRIMARY_BTN}
                    >
                        Try again
                    </button>
                    <button
                        type="button"
                        data-page-card-browser
                        onClick={() => getApi().openExternal(url)}
                        className={SWAP_BTN}
                    >
                        Open in browser
                    </button>
                </div>
            </div>
        </div>
    );
}
