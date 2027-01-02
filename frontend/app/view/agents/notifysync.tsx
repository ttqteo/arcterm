// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Tells you when an agent needs you or finished, in the always-mounted shell since that can happen while any surface
// shows. notifyevents.ts decides what and where; this feeds it the roster, the attention list and `wsh notify`, holds a
// burst for COALESCE_MS, and delivers to the toast stack or to notify_os. A click on either lands through openref /
// openNeedsTarget, as the palette's Enter does.

import { pushToast } from "@/app/cockpit/notificationstore";
import { openNeedsTarget } from "@/app/cockpit/openneeds";
import { needsRows, needsTarget } from "@/app/cockpit/palette-needs";
import { atoms, getSettingsKeyAtom } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { openTarget } from "@/app/view/jarvis/openref";
import { pushPetEvent } from "@/app/view/jarvis/petstore";
import { fireAndForget } from "@/util/util";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useAtomValue } from "jotai";
import { useEffect, useRef } from "react";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { attentionAtom, attentionLoadedAtom } from "./attentionstore";
import { devRosterReadyAtom } from "./devmock";
import { floatMiniAtom, floatModeAtom } from "./floatstore";
import { agentGridAtom } from "./gridstore";
import {
    answerLine,
    coalesce,
    COALESCE_MS,
    diffEvents,
    FOLDED_OS_DELAY_MS,
    notifyEventOf,
    osText,
    parseTarget,
    petEventOf,
    routeNotify,
    saysOnSprout,
    stillWaiting,
    toastOf,
    type NotifyEvent,
    type NotifyRoute,
    type NotifySnapshot,
    type NotifyTarget,
    type RouteCtx,
} from "./notifyevents";
import { peerBoxId } from "./peerblock";
import {
    loadPeerMachines,
    onPeerNews,
    peerHiddenAtom,
    peerListAtom,
    peerSelAtom,
    showPeerAgent,
} from "./peerblockstore";
import { peerEvents } from "./peernotify";
import { outwardSnapshot, runWaitAtomsFor } from "./runwaits";
import { viewingIds } from "./unreadagents";
import { windowSize } from "./windowsize";

const ACTIVATED_EVENT = "os-notify-activated"; // notify.rs ACTIVATED_EVENT

function openNotifyTarget(model: AgentsViewModel, t: NotifyTarget): void {
    switch (t.kind) {
        case "agent":
            // through the one router, so an agent that has gone says so instead of opening nothing
            fireAndForget(() => openTarget(model, { kind: "agent", tabId: t.agentId }));
            return;
        case "peer": {
            const agent = peerAgent(t.machine, t.tab);
            if (agent == null) {
                pushToast({ title: `That agent is no longer open on ${t.machine}`, message: "", level: "info" });
                return;
            }
            showPeerAgent(model, t.machine, agent);
            return;
        }
        case "attention": {
            const item = globalStore.get(attentionAtom).find((i) => i.key === t.key);
            if (
                item == null ||
                !openNeedsTarget(model, needsTarget(needsRows([item], globalStore.get(model.agentsAtom))[0]))
            ) {
                globalStore.set(model.surfaceAtom, "cockpit");
            }
            return;
        }
        case "cockpit":
            globalStore.set(model.surfaceAtom, "cockpit");
            return;
        case "none":
            return;
    }
}

function peerAgent(machine: string, tab: string): AgentInfo | undefined {
    return globalStore.get(peerListAtom(machine)).agents.find((a) => a.tabid === tab);
}

// an answer read this long after it was written belongs to an earlier turn, not the one that just finished
const ANSWER_FRESH_MS = 2 * 60_000;

// the line of a finished agent's last answer its OS toast shows, "" for any other event or when it cannot be read
// within two seconds: the toast then keeps its own body
async function osAnswer(e: NotifyEvent): Promise<string> {
    const t = e.target;
    if (e.kind !== "reply" || (t.kind !== "agent" && t.kind !== "peer")) {
        return "";
    }
    try {
        const read =
            t.kind === "agent"
                ? await RpcApi.AgentsReadCommand(TabRpcClient, { tab: t.agentId }, { timeout: 2000 })
                : await RpcApi.PeerAgentsReadCommand(
                      TabRpcClient,
                      { machine: t.machine, tab: t.tab },
                      { timeout: 2000 }
                  );
        return read?.answer && Date.now() - read.answerts < ANSWER_FRESH_MS ? answerLine(read.answer) : "";
    } catch {
        return "";
    }
}

export function NotifySync({ model }: { model: AgentsViewModel }): null {
    const agents = useAtomValue(model.agentsAtom);
    // what is told is the outward list: a run's wait the session that started the run still has is not news until it is
    // yours (runwaits.ts). openNotifyTarget and stillWaiting read the whole list, since a wait that is open is open.
    const attention = useAtomValue(runWaitAtomsFor(model).outward);
    const attentionLoaded = useAtomValue(attentionLoadedAtom);
    // the gate runWaitAtomsFor holds waits on, so the outward list is a baseline until it is whole (outwardSnapshot)
    const rosterReady = useAtomValue(devRosterReadyAtom);
    const focused = useAtomValue(atoms.documentHasFocus);
    const floating = useAtomValue(floatModeAtom);
    const folded = useAtomValue(floatMiniAtom);
    const focusId = useAtomValue(model.focusIdAtom);
    const surface = useAtomValue(model.surfaceAtom);
    const center = useAtomValue(centerModeAtom);
    const grid = useAtomValue(agentGridAtom);
    const os = (useAtomValue(getSettingsKeyAtom("notify:os")) as boolean | undefined) ?? true;
    const toast = (useAtomValue(getSettingsKeyAtom("notify:toast")) as boolean | undefined) ?? true;
    const reply = (useAtomValue(getSettingsKeyAtom("notify:reply")) as boolean | undefined) ?? true;

    const peerSel = useAtomValue(peerSelAtom);

    // routing reads the state at the moment of the event, through a ref so the subscriptions below stay put
    const ctx = useRef<RouteCtx>(null);
    const viewing = viewingIds(focused, surface === "agent", center, focusId, grid);
    if (focused && surface === "agent" && center === "peer" && peerSel != null) {
        viewing.add(peerBoxId(peerSel.machine, peerSel.tab));
    }
    ctx.current = {
        focused,
        size: windowSize(floating, folded),
        viewing,
        settings: { os, toast, reply },
    };
    const buffer = useRef<{ route: NotifyRoute; event: NotifyEvent }[]>([]);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    // the "os-later" events a folded Sprout holds back from the OS, and when arcterm last came to the front: one you
    // brought it forward for since is one you saw
    const later = useRef(new Set<ReturnType<typeof setTimeout>>());
    const focusedAt = useRef(0);
    useEffect(() => {
        if (focused) {
            focusedAt.current = Date.now();
        }
    }, [focused]);

    const deliver = (route: NotifyRoute, e: NotifyEvent) => {
        if (route === "toast") {
            pushToast({
                ...toastOf(e),
                onOpen: e.target.kind === "none" ? undefined : () => openNotifyTarget(model, e.target),
            });
        } else if (route === "os") {
            void osAnswer(e).then((answer) =>
                invoke("notify_os", { ...osText(e, answer), target: JSON.stringify(e.target), loud: e.loud }).catch(
                    () => {}
                )
            );
        }
    };
    const flush = () => {
        timer.current = null;
        const held = buffer.current;
        buffer.current = [];
        for (const route of ["os", "toast"] as const) {
            for (const e of coalesce(held.filter((h) => h.route === route).map((h) => h.event))) {
                deliver(route, e);
            }
        }
    };
    const hold = (event: NotifyEvent) => {
        const heldAt = Date.now();
        const t = setTimeout(() => {
            later.current.delete(t);
            const waiting = stillWaiting(
                event,
                globalStore.get(model.agentsAtom),
                globalStore.get(attentionAtom),
                (machine, tab) => peerAgent(machine, tab)?.state === "asking"
            );
            if (!waiting || focusedAt.current >= heldAt || !ctx.current!.settings.os) {
                return;
            }
            buffer.current.push({ route: "os", event });
            if (timer.current == null) {
                timer.current = setTimeout(flush, COALESCE_MS);
            }
        }, FOLDED_OS_DELAY_MS);
        later.current.add(t);
    };
    const enqueue = (events: NotifyEvent[]) => {
        for (const event of events) {
            const route = routeNotify(event, ctx.current!);
            if (route === "os" || route === "toast") {
                buffer.current.push({ route, event });
            } else if (route === "os-later") {
                hold(event);
            }
            if (saysOnSprout(route, ctx.current!.size)) {
                // Sprout says a decision, a finished turn and a permission prompt in place of a toast (folded, beside
                // the OS's); its other avatar events come from its own sources
                const said = petEventOf(event, Date.now(), ctx.current!.size);
                if (said != null) {
                    pushPetEvent(said);
                }
            }
        }
        if (buffer.current.length > 0 && timer.current == null) {
            timer.current = setTimeout(flush, COALESCE_MS);
        }
    };

    const prev = useRef<NotifySnapshot | null>(null);
    useEffect(() => {
        // the outward list is a baseline until the roster is ready too: before it, a run wait naming an origin is held
        // without an owner, and the ones that are yours would all read as news at every launch
        const next = outwardSnapshot(agents, attention, attentionLoaded, rosterReady);
        enqueue(diffEvents(prev.current, next));
        prev.current = next;
    }, [agents, attention, attentionLoaded, rosterReady]);

    // the other machines' agents, those of a block switched off in the Sidebar panel left out
    useEffect(() => {
        loadPeerMachines();
        return onPeerNews((machine, before, now) => {
            if (!globalStore.get(peerHiddenAtom).includes(machine)) {
                enqueue(peerEvents(machine, before, now));
            }
        });
    }, []);

    useEffect(
        () =>
            waveEventSubscribeSingle({
                eventType: "notify",
                handler: (event) => {
                    const e = notifyEventOf(event?.data as NotifyCommandData | undefined);
                    if (e != null) {
                        enqueue([e]);
                    }
                },
            }),
        []
    );

    useEffect(() => {
        let unlisten: (() => void) | undefined;
        let live = true;
        listen<string>(ACTIVATED_EVENT, (e) => openNotifyTarget(model, parseTarget(e.payload)))
            .then((u) => (live ? (unlisten = u) : u()))
            .catch(() => {});
        return () => {
            live = false;
            unlisten?.();
            if (timer.current != null) {
                clearTimeout(timer.current);
            }
            for (const t of later.current) {
                clearTimeout(t);
            }
            later.current.clear();
        };
    }, [model]);

    return null;
}
