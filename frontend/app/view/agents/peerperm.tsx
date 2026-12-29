// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The permission prompt an agent on another machine shows in its terminal, on its page (peerpane.tsx): Allow, for this
// once, and Deny. The far side takes an answer only for the prompt named by its id, so one that was answered or replaced
// meanwhile is refused and says so. A prompt with choices of its own (a plan, an MCP tool) is allowed in the terminal
// there; Deny works on it from here too.

import { cn } from "@/util/util";
import { useState } from "react";
import { permitPeerAgent } from "./peerblockstore";
import { permissionSummaryLine, permissionTitle } from "./permissionmodel";

const BTN =
    "h-[30px] cursor-pointer rounded-[7px] px-[14px] text-[12.5px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-60";

/** Mount it with the request's id as its key: a new prompt starts unanswered. */
export function PeerPermission({
    machine,
    agent,
    perm,
}: {
    machine: string;
    agent: AgentInfo;
    perm: AgentPermissionRequest;
}) {
    const [sent, setSent] = useState<"allow" | "deny" | null>(null);
    const [err, setErr] = useState("");
    const answer = async (allow: boolean) => {
        setSent(allow ? "allow" : "deny");
        setErr("");
        try {
            await permitPeerAgent(machine, agent.tabid, perm.id, allow);
        } catch (e) {
            setSent(null);
            setErr(String(e).replace(/^Error:\s*/, ""));
        }
    };
    const title = permissionTitle(perm.toolname);
    return (
        <section
            data-peer-perm={perm.id}
            aria-label={title}
            className="rounded-[12px] border border-asking/45 bg-askingbg px-[14px] py-[12px]"
        >
            <div className="text-[12.5px] font-semibold text-primary">{title}</div>
            <div className="mt-2 max-h-[240px] overflow-auto whitespace-pre-wrap break-words rounded-[7px] bg-surface-code px-3 py-2 font-mono text-[12px] leading-[1.5] text-primary">
                {permissionSummaryLine(perm)}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
                {perm.answerable ? (
                    <button
                        type="button"
                        data-peer-perm-allow
                        disabled={sent != null}
                        title="Allow this once"
                        onClick={() => void answer(true)}
                        className={cn(BTN, "bg-accent text-background hover:bg-accenthover")}
                    >
                        {sent === "allow" ? "Allowed" : "Allow"}
                    </button>
                ) : null}
                <button
                    type="button"
                    data-peer-perm-deny
                    disabled={sent != null}
                    title="Deny this request; the agent's turn ends"
                    onClick={() => void answer(false)}
                    className={cn(
                        BTN,
                        "border border-edge-mid bg-surface-raised text-secondary hover:bg-surface-hover"
                    )}
                >
                    {sent === "deny" ? "Denied" : "Deny"}
                </button>
                {perm.answerable ? null : (
                    <span className="min-w-0 text-[12px] text-muted">To allow it, use its terminal on {machine}.</span>
                )}
            </div>
            {err !== "" ? (
                <div role="alert" data-peer-perm-err className="mt-2 text-[12px] text-error">
                    {err}
                </div>
            ) : null}
        </section>
    );
}
