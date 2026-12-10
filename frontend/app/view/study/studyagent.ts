// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The study agent (spec 2026-12-10-study-five-features-design.md, decision 5): an English tutor that opens in No folder, so
// it cannot touch code, and is always in English mode. It is launched with STUDY_AGENT_ENV set to "1" in its block's
// cmd:env, which wavesrv reads (pkg/study StudyAgentEnv, Config.StudyAgent) where it decides who gets corrected. A stub
// until the launch is built.

import { pushToast } from "@/app/cockpit/notificationstore";
import type { AgentsViewModel } from "@/app/view/agents/agents";

/** The environment variable that marks a block as the study agent; pkg/study's StudyAgentEnv names the same one. */
export const STUDY_AGENT_ENV = "ARC_STUDY_AGENT";

/** Starts a study agent and answers its tab id, or null when none started. Not built yet: it says so and answers null. */
export async function startStudyAgent(model: AgentsViewModel): Promise<string | null> {
    void model;
    pushToast({ title: "Not built yet", message: "", level: "info" });
    return null;
}
