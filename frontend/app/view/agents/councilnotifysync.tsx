// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Tells you when a council ends, in the always-mounted shell since that can happen while any surface shows: a toast that
// opens its Summary (when Settings → In-app toasts is on), and an unread dot on its row in the Agent tree
// (councilUnreadAtom, whatever that setting says). Nothing for a council you are looking at, in Agent's centre column or
// open in Library's Conversations, nor for those already done when the list first loads. councilnotify.ts decides what is
// said; the toast's open goes through openCouncil, which picks the host (Agent for a council the tree keeps). The list rows
// are brief, so a council that ends with no answer and a text (whose line may lie past the cut) is read whole before its
// toast; the dot does not wait for that read.

import { pushToast } from "@/app/cockpit/notificationstore";
import { getSettingsKeyAtom } from "@/app/store/global";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useRef } from "react";
import { libraryConvViewAtom, libraryCouncilSelAtom, libraryTabAtom, openCouncil } from "../library/librarystore";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import {
    endedBody,
    endedNotice,
    markRead,
    markUnread,
    noticeNeedsWhole,
    noticeRoute,
    viewingCouncil,
    type LibraryShown,
} from "./councilnotify";
import { councilSelAtom, councilUnreadAtom, councilViewAtom, useCouncils } from "./councilstore";

// The toast body from the whole council, for a row whose text may be cut before the line the toast reads (the list rows are
// brief: council.Brief). A failed read logs and answers the row's body, so the toast still fires, as it would have
// before the read.
async function wholeBody(id: string, rowBody: string): Promise<string> {
    try {
        const whole = await RpcApi.CouncilGetCommand(TabRpcClient, { id });
        return whole != null ? endedBody(whole) : rowBody;
    } catch (err) {
        console.error(`reading council ${id} for its ended toast failed`, err);
        return rowBody;
    }
}

export function CouncilNotifySync({ model }: { model: AgentsViewModel }): null {
    const councils = useCouncils("");
    const surface = useAtomValue(model.surfaceAtom);
    const center = useAtomValue(centerModeAtom);
    const view = useAtomValue(councilViewAtom);
    const selected = useAtomValue(councilSelAtom);
    const libraryTab = useAtomValue(libraryTabAtom);
    const libraryConv = useAtomValue(libraryConvViewAtom);
    const librarySelected = useAtomValue(libraryCouncilSelAtom);
    const [unread, setUnread] = useAtom(councilUnreadAtom);

    // the shown view at the moment of a change, through a ref so the list effect below runs on the list alone
    const toastsOn = (useAtomValue(getSettingsKeyAtom("notify:toast")) as boolean | undefined) ?? true;
    const library: LibraryShown = { tab: libraryTab, conv: libraryConv, selected: librarySelected };
    const shown = useRef({ surface, center, view, selected, library, toastsOn });
    shown.current = { surface, center, view, selected, library, toastsOn };

    // the last record of each council; null until the first list has loaded, which is only recorded
    const prev = useRef<Map<string, Council> | null>(null);
    useEffect(() => {
        if (councils == null) {
            return;
        }
        const before = prev.current;
        prev.current = new Map(councils.map((c) => [c.id, c]));
        if (before == null) {
            return;
        }
        for (const next of councils) {
            const at = shown.current;
            const notice = endedNotice(
                before.get(next.id),
                next,
                viewingCouncil(at.surface, at.center, at.view, at.selected, next.id, at.library)
            );
            const route = noticeRoute(notice, at.toastsOn);
            if (notice == null) {
                continue;
            }
            if (route.unread) {
                setUnread((set) => markUnread(set, next.id));
            }
            if (route.toast) {
                const toast = (body: string) =>
                    pushToast({
                        title: notice.title,
                        message: body,
                        level: next.state === "failed" ? "error" : "info",
                        onOpen: () => openCouncil(model, next.id, "summary"),
                    });
                if (noticeNeedsWhole(next)) {
                    void wholeBody(next.id, notice.body).then(toast);
                } else {
                    toast(notice.body);
                }
            }
        }
    }, [councils]);

    // a council in view is read, whichever of its views shows and whichever host (Agent's centre or Library) shows it
    useEffect(() => {
        for (const id of [selected, librarySelected]) {
            if (id != null && viewingCouncil(surface, center, view, selected, id, library)) {
                setUnread((set) => markRead(set, id));
            }
        }
    }, [surface, center, view, selected, libraryTab, libraryConv, librarySelected, unread]);
    return null;
}
