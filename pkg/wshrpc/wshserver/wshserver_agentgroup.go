// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"log"

	"github.com/wavetermdev/waveterm/pkg/agentgroup"
	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// headlessRuntimeFn names the headless runtime and openRouterKeyFn says whether an OpenRouter key is stored; tests
// replace both, since one reads the config watcher and the other the secret store.
var (
	headlessRuntimeFn = consult.HeadlessRuntime
	openRouterKeyFn   = consult.OpenRouterKeyConfigured
)

// AgentGroupCommand puts the agents the rail could not anchor into labelled blocks (pkg/agentgroup). It never waits
// past agentgroup.CallTimeout, or past the caller's RPC timeout when that is shorter (5 s when the call names none,
// which no model call meets: the rail passes GROUPING_CALL_TIMEOUT_MS), and never errors: with nothing to place, a key that can't be read, a model that fails or
// a reply it can't read, it answers with an empty map and the rail leaves those agents unplaced. With the headless runtime on openrouter and no key stored it says so ("nokey"), so
// the rail shows that the feature is off instead of dropping every agent into Other in silence.
func (ws *WshServer) AgentGroupCommand(ctx context.Context, data wshrpc.CommandAgentGroupData) (*wshrpc.AgentGroupRtnData, error) {
	out := &wshrpc.AgentGroupRtnData{Labels: map[string]string{}}
	if len(data.Sessions) == 0 {
		return out, nil
	}
	if headlessRuntimeFn() == "openrouter" {
		hasKey, err := openRouterKeyFn()
		if err != nil {
			log.Printf("agentgroup: reading the OpenRouter key: %v\n", err)
			return out, nil
		}
		if !hasKey {
			out.Unavailable = "nokey"
			return out, nil
		}
	}
	out.Labels = agentgroup.Group(ctx, data.Sessions, data.Known)
	return out, nil
}
