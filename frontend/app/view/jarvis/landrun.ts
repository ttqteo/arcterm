// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Land again: the button form of `wsh runs land <run-id>`, the retry for a run whose branch the engine held
// instead of merging back. The peek, the Brief's queue and the run sheet all offer it, and all read its
// outcome through landOutcome, so the three cannot disagree about what a held retry says. A land held because
// the final stage failed is the one a retry can never clear (it reads the same failed stage), so there the
// button is Land anyway, the form of `wsh runs land <run-id> --force`, behind a confirm. A land held by another
// agent's unsaved edits to files the run changes gets Land anyway too, with the files as the press's carry
// (`--force --carry <files>`): it lands now and puts those edits back on top.

import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { loadAttention } from "@/app/view/agents/attentionstore";

// orchestrate.LandTimeout (a re-run of Check and Verify, 20 minutes each, plus 5 for the merge) and the same
// 10s of slack `wsh runs land` adds: the rpc layer's 5s default would give up on a land still re-running Verify.
export const LAND_RPC_TIMEOUT_MS = 45 * 60_000 + 10_000;

export interface LandOutcome {
    failed: boolean;
    // the retry went through but nothing landed yet: the land is in line, or a resolver is merging the base in
    pending?: boolean;
    text: string;
}

/** Pure: what one land retry reports. A held land is not an rpc error — the server answers with the reason —
 *  so it is read here as a failure, or the button would report success on a branch that is still not merged. A land
 *  put in line or handed to a resolver did not fail either, and it is not landed, so it says what happens next. */
export function landOutcome(land: RunLand | null | undefined): LandOutcome {
    if (land?.state === "landed") {
        return { failed: false, text: land.commit ? `Landed as ${land.commit.slice(0, 8)}.` : "Landed." };
    }
    if (land?.state === "held") {
        return { failed: true, text: `Still held: ${land.reason || "the engine gave no reason"}` };
    }
    if (land?.state === "queued") {
        return { failed: false, pending: true, text: "In line to land. It lands by itself when its turn comes." };
    }
    if (land?.state === "resolving") {
        const files = (land.conflicts ?? []).join(", ");
        return {
            failed: false,
            pending: true,
            text: `A resolver is merging the base in${files ? ` (${files})` : ""}. It lands by itself once that is done.`,
        };
    }
    return { failed: true, text: `The land ended ${land?.state || "without a state"}.` };
}

// Retries the land, then reloads the attention list so a landed run's row leaves now rather than on the next poll.
// force lands past a failed final stage: only ever on the person's click through confirmForceLand. carry is the files
// a Land anyway press on an overlap hold keeps (their unsaved edits are put back on top); the server refuses it
// without force, so it rides only with force, and an empty list is no carry.
export async function landAgain(
    channelId: string,
    runId: string,
    force = false,
    carry?: string[]
): Promise<LandOutcome> {
    const land = await RpcApi.LandRunCommand(
        TabRpcClient,
        {
            channelid: channelId,
            runid: runId,
            ...(force ? { force: true } : {}),
            ...(force && carry != null && carry.length > 0 ? { carry } : {}),
        },
        { timeout: LAND_RPC_TIMEOUT_MS }
    );
    await loadAttention();
    return landOutcome(land);
}

// Land anyway asks first, as Remove from queue does. On a failed final stage it merges work whose check failed into the
// base as it is (destructive). On a hold made by unsaved edits (`overlap` names the files) it lands now and every edit is
// kept, put back on top of the merged files, so it is not destructive and the text names the files.
export function confirmForceLand(what: string, overlap: string[] | undefined, onConfirm: () => void): void {
    const run = what ? `"${what}"` : "this run";
    const files = (overlap ?? []).join(", ");
    modalsModel.pushModal("ConfirmModal", {
        title: "Land anyway",
        message:
            files !== ""
                ? `Lands ${run} now. The unsaved edits to ${files} are kept and put back on top of the merged files. An edit that clashes stops the land.`
                : `The final stage failed on ${run}. Land its branch into the base as it is, without that check passing?`,
        confirmLabel: "Land anyway",
        destructive: files === "",
        onConfirm,
    });
}
