// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Each agent's localhost page, the Page tab's (pagemodel.ts holds the rules, pagepane.tsx draws it). In memory only: a
// restart closes the pages. Its slot, seen and loading state are the pinned apps' (appstore.ts), under pageFrameKey.

import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { invoke } from "@tauri-apps/api/core";
import { atom, type PrimitiveAtom } from "jotai";
import { openRailPage } from "./agentrailstore";
import type { AgentsViewModel } from "./agents";
import { appLoadingAtom, dropAppFrame, frameAction, historyStep, setAppLoading } from "./appstore";
import { jumpToAgent } from "./channelsprimitives";
import {
    hasFrame,
    keptAddress,
    movedPage,
    nextPortState,
    openedPages,
    pageFrameKey,
    pageFrameName,
    pageHost,
    pageHostPort,
    prunedPages,
    readTypedAddress,
    reloadsInPlace,
    steppedAcross,
    type Page,
} from "./pagemodel";

// agent id -> its page
export const pagesAtom = atom<Record<string, Page>>({}) as PrimitiveAtom<Record<string, Page>>;

function setPage(agentId: string, page: Page): void {
    globalStore.set(pagesAtom, { ...globalStore.get(pagesAtom), [agentId]: page });
}

function goToPage(agentId: string, url: string): void {
    globalStore.set(pagesAtom, openedPages(globalStore.get(pagesAtom), agentId, url));
}

// the kept address loaded afresh
function loadAgain(agentId: string): void {
    const page = globalStore.get(pagesAtom)[agentId];
    if (page != null) {
        setPage(agentId, { ...page, nav: page.nav + 1 });
    }
}

// Opens the agent's page at `url`: the agent on the Agent surface, its panel on the Page tab
export function openPage(model: AgentsViewModel, agentId: string, url: string): void {
    goToPage(agentId, url);
    openRailPage(agentId);
    jumpToAgent(model, agentId);
}

export function closePage(agentId: string): void {
    const pages = { ...globalStore.get(pagesAtom) };
    delete pages[agentId];
    globalStore.set(pagesAtom, pages);
    dropAppFrame(pageFrameKey(agentId));
}

// drops the pages of agents that are not in `live`
export function prunePages(live: ReadonlySet<string>): void {
    const pages = globalStore.get(pagesAtom);
    const next = prunedPages(pages, live);
    if (next === pages) {
        return;
    }
    globalStore.set(pagesAtom, next);
    for (const id of Object.keys(pages)) {
        if (next[id] == null) {
            dropAppFrame(pageFrameKey(id));
        }
    }
}

// Where the agent's frame is: null with no such live frame, off Windows, and when the host could not read it (logged)
export async function readPageAddress(agentId: string): Promise<string | null> {
    try {
        return await invoke<string | null>("app_frame_address", { name: pageFrameName(agentId) });
    } catch (e) {
        console.error("the page: its address could not be read", e);
        return null;
    }
}

// Keeps the address the frame is on. Not while a load is under way, when the frame may still hold the page before; nor
// is a read kept that a newer navigation overtook
export async function trackPageAddress(agentId: string): Promise<void> {
    const key = pageFrameKey(agentId);
    const before = globalStore.get(pagesAtom)[agentId];
    if (before == null || globalStore.get(appLoadingAtom)[key]) {
        return;
    }
    const read = await readPageAddress(agentId);
    const page = globalStore.get(pagesAtom)[agentId];
    if (page == null || page.nav !== before.nav || pageHost(page.url) !== pageHost(before.url)) {
        return;
    }
    const url = keptAddress(page.url, read);
    if (url !== page.url) {
        setPage(agentId, movedPage(page, url));
    }
}

// Asks whether anything answers on the page's port; a server back after it stopped loads the page again
export async function checkPagePort(agentId: string): Promise<void> {
    const before = globalStore.get(pagesAtom)[agentId];
    if (before == null) {
        return;
    }
    let answers: boolean;
    try {
        answers = await invoke<boolean>("port_answers", pageHostPort(before.url));
    } catch (e) {
        console.error("the page: its port could not be checked", e);
        return;
    }
    const page = globalStore.get(pagesAtom)[agentId];
    if (page == null || pageHost(page.url) !== pageHost(before.url)) {
        return;
    }
    const next = nextPortState(page.port, answers);
    if (next.state !== page.port) {
        setPage(agentId, { ...page, port: next.state, nav: next.loadAgain ? page.nav + 1 : page.nav });
    }
}

// Reload, and Ctrl+R in the page: the page where it is. A blocked page, and one the host cannot reach, loads the kept
// address instead
export async function reloadPage(agentId: string): Promise<void> {
    if (reloadsInPlace(await readPageAddress(agentId))) {
        setAppLoading(pageFrameKey(agentId), true);
        if (await frameAction(pageFrameName(agentId), "reload")) {
            return;
        }
    }
    loadAgain(agentId);
}

// Back and Forward: the frame's own pages first, then the page left on another port. With no frame yet the step would
// fall back to the window's history, which moves another page
export async function pageHistory(agentId: string, step: -1 | 1): Promise<void> {
    if (!hasFrame(globalStore.get(pagesAtom)[agentId]?.port ?? "checking")) {
        return;
    }
    // a link followed just now may not have been read yet
    await trackPageAddress(agentId);
    if (await historyStep(pageFrameName(agentId), step)) {
        return;
    }
    const page = globalStore.get(pagesAtom)[agentId];
    const across = page == null ? null : steppedAcross(page, step);
    if (across != null) {
        setPage(agentId, across);
    }
}

// Enter in the address box
export function submitPageAddress(agentId: string, typed: string): void {
    const page = globalStore.get(pagesAtom)[agentId];
    if (page == null) {
        return;
    }
    const read = readTypedAddress(typed, page.url);
    if (read?.to === "page") {
        goToPage(agentId, read.url);
    } else if (read?.to === "browser") {
        getApi().openExternal(read.url);
    }
}

export async function openPageInBrowser(agentId: string): Promise<void> {
    const read = await readPageAddress(agentId);
    const page = globalStore.get(pagesAtom)[agentId];
    if (page != null) {
        getApi().openExternal(keptAddress(page.url, read));
    }
}
