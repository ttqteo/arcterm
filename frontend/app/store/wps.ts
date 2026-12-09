// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { WshClient } from "@/app/store/wshclient";
import { RpcApi } from "@/app/store/wshclientapi";
import { isPreviewWindow } from "@/app/store/windowtype";
import { isBlank } from "@/util/util";
import { Subject } from "rxjs";

let WpsRpcClient: WshClient;

function setWpsRpcClient(client: WshClient) {
    WpsRpcClient = client;
}

type WaveEventSubject<T extends WaveEventName = WaveEventName> = {
    handler: (event: Extract<WaveEvent, { event: T }>) => void;
    scope?: string;
};

type WaveEventSubjectContainer = {
    handler: (event: WaveEvent) => void;
    scope?: string;
    id: string;
};

type WaveEventSubscription<T extends WaveEventName = WaveEventName> = WaveEventSubject<T> & {
    eventType: T;
};

type WaveEventUnsubscribe = {
    id: string;
    eventType: string;
};

// key is "eventType" or "eventType|oref"
const fileSubjects = new Map<string, SubjectWithRef<WSFileEventData>>();
const waveEventSubjects = new Map<string, WaveEventSubjectContainer[]>();

function wpsReconnectHandler() {
    for (const eventType of waveEventSubjects.keys()) {
        updateWaveEventSub(eventType);
    }
}

function updateWaveEventSub(eventType: string) {
    if (isPreviewWindow()) {
        return;
    }
    const subjects = waveEventSubjects.get(eventType);
    if (subjects == null) {
        RpcApi.EventUnsubCommand(WpsRpcClient, eventType, { noresponse: true });
        return;
    }
    const subreq: SubscriptionRequest = { event: eventType, scopes: [], allscopes: false };
    for (const scont of subjects) {
        if (isBlank(scont.scope)) {
            subreq.allscopes = true;
            subreq.scopes = [];
            break;
        }
        subreq.scopes.push(scont.scope);
    }
    RpcApi.EventSubCommand(WpsRpcClient, subreq, { noresponse: true });
}

function waveEventSubscribeSingle<T extends WaveEventName>(subscription: WaveEventSubscription<T>): () => void {
    // console.log("waveEventSubscribeSingle", subscription);
    if (subscription.handler == null) {
        return () => {};
    }
    const id: string = crypto.randomUUID();
    let subjects = waveEventSubjects.get(subscription.eventType);
    if (subjects == null) {
        subjects = [];
        waveEventSubjects.set(subscription.eventType, subjects);
    }
    const subcont: WaveEventSubjectContainer = {
        id,
        handler: subscription.handler as (event: WaveEvent) => void,
        scope: subscription.scope,
    };
    subjects.push(subcont);
    updateWaveEventSub(subscription.eventType);
    return () => waveEventUnsubscribe({ id, eventType: subscription.eventType });
}

function waveEventUnsubscribe(...unsubscribes: WaveEventUnsubscribe[]) {
    const eventTypeSet = new Set<string>();
    for (const unsubscribe of unsubscribes) {
        const subjects = waveEventSubjects.get(unsubscribe.eventType);
        if (subjects == null) {
            continue;
        }
        const idx = subjects.findIndex((s) => s.id === unsubscribe.id);
        if (idx === -1) {
            continue;
        }
        subjects.splice(idx, 1);
        if (subjects.length === 0) {
            waveEventSubjects.delete(unsubscribe.eventType);
        }
        eventTypeSet.add(unsubscribe.eventType);
    }

    for (const eventType of eventTypeSet) {
        updateWaveEventSub(eventType);
    }
}

function fileSubjectKey(zoneId: string, fileName: string): string {
    return zoneId + "|" + fileName;
}

/** Takes a reference on the zone's file subject, making it if none is held: the holder (a terminal pane, the sign-in
 *  modal) calls release() once when it goes away. */
function getFileSubject(zoneId: string, fileName: string): SubjectWithRef<WSFileEventData> {
    const subjectKey = fileSubjectKey(zoneId, fileName);
    let subject = fileSubjects.get(subjectKey);
    if (subject == null) {
        subject = new Subject<any>() as any;
        subject.refCount = 0;
        subject.release = () => {
            subject.refCount--;
            if (subject.refCount === 0) {
                subject.complete();
                fileSubjects.delete(subjectKey);
            }
        };
        fileSubjects.set(subjectKey, subject);
    }
    subject.refCount++;
    return subject;
}

/** Hands a blockfile event to whoever holds its zone's subject, and to nobody when none does: it makes no subject and
 *  takes no reference. A Subject drops what it gets with no subscriber anyway, so nothing a pane listens for is lost. */
function publishFileEvent(data: WSFileEventData) {
    fileSubjects.get(fileSubjectKey(data.zoneid, data.filename))?.next(data);
}

function handleWaveEvent(event: WaveEvent) {
    // console.log("handleWaveEvent", event);
    const subjects = waveEventSubjects.get(event.event);
    if (subjects == null) {
        return;
    }
    for (const scont of subjects) {
        if (isBlank(scont.scope)) {
            scont.handler(event);
            continue;
        }
        if (event.scopes == null) {
            continue;
        }
        if (event.scopes.includes(scont.scope)) {
            scont.handler(event);
        }
    }
}

/** How many event types have subscribers, how many handlers they hold in all, and how many file subjects are open: a
 *  subscription never unsubscribed shows as a count that keeps growing in the periodic census (launchcensus.ts). */
function eventSubjectCounts(): { events: number; handlers: number; files: number } {
    let handlers = 0;
    for (const subs of waveEventSubjects.values()) {
        handlers += subs.length;
    }
    return { events: waveEventSubjects.size, handlers, files: fileSubjects.size };
}

export {
    eventSubjectCounts,
    getFileSubject,
    handleWaveEvent,
    publishFileEvent,
    setWpsRpcClient,
    waveEventSubscribeSingle,
    waveEventUnsubscribe,
    wpsReconnectHandler,
};
