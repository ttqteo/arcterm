// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsleep"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// An agent's process that crashes is kept, asleep on its session, rather than closed with its tab. An agent tab closes
// once its process exits (agentShouldCloseOnExit), which is what /exit means; a crash meant the same until the machine
// ran out of memory on 2026-12-01 14:19: every claude.exe died at once (0xC0000409), and four agents the person was
// working with vanished from the tree mid-task, with nothing to resume them. A crashed agent now sleeps instead: its row
// stays, outside the asleep group, and Wake resumes its session, telling it to carry on when the crash cut a turn short.

// MetaKey_AgentCrashed holds the exit code of the process whose crash put the block to sleep. Set with agent:sleeping,
// cleared with it when the agent wakes.
const MetaKey_AgentCrashed = "agent:crashed"

// MetaKey_AgentCrashedInTurn is true when the crash cut a turn short: the wake tells the agent to carry on (CrashNudge).
const MetaKey_AgentCrashedInTurn = "agent:crashedinturn"

// CrashNudge is the first thing a woken agent hears when its crash cut a turn short.
func CrashNudge(exitCode int) string {
	return fmt.Sprintf("Your process crashed while you were working (exit code %d), and the person just woke you. "+
		"Check the working tree and your last steps, then carry on where you left off. Background commands you had "+
		"running died with it: start again what your work still needs. If you were waiting on the person, for a "+
		"permission or an answer, ask again.", exitCode)
}

// Pure: the session a crashed block resumes: Claude's transcript stem, pi's transcript path, else the session its
// cmd:args already resume (agy names its conversation only there); "" for none.
func crashSession(meta waveobj.MetaMapType) string {
	tpath := meta.GetString(waveobj.MetaKey_AgentTranscriptPath, "")
	switch meta.GetString(waveobj.MetaKey_Cmd, "") {
	case "claude":
		if i := strings.LastIndexAny(tpath, `/\`); i >= 0 {
			tpath = tpath[i+1:]
		}
		if s := strings.TrimSuffix(tpath, ".jsonl"); s != "" {
			return s
		}
	case "pi":
		if tpath != "" {
			return tpath
		}
	}
	return restoreSession(meta)
}

// The meta that puts an agent whose process is gone to sleep on its session, as a person's Sleep would (wshserver
// sleepAgent), and false for a block already asleep, a harness that cannot resume, or no session to resume yet. Pure
// but for a Claude session's transcript, read for the effort its /effort set (WithSessionEffort).
func sleepOnSessionMarks(meta waveobj.MetaMapType, now time.Time) (waveobj.MetaMapType, bool) {
	if agentAsleep(meta) || !tracksAgentLive(meta) {
		return nil, false
	}
	harness := meta.GetString(waveobj.MetaKey_Cmd, "")
	if !agentsleep.Harnesses[harness] {
		return nil, false
	}
	args, ok := ResumeArgs(harness, crashSession(meta), meta.GetStringList("agent:baseargs"))
	if !ok {
		return nil, false
	}
	if harness == "claude" {
		args = WithSessionEffort(args, meta.GetString(waveobj.MetaKey_AgentTranscriptPath, ""))
	}
	return waveobj.MetaMapType{
		waveobj.MetaKey_CmdArgs:       args,
		waveobj.MetaKey_AgentSleeping: now.UnixMilli(),
		// an earlier sleep's marks: nothing was freed by this one, no wake failed, it waited on nobody, and no crash
		// put it here unless the caller says so
		waveobj.MetaKey_AgentSleepFreed:  nil,
		waveobj.MetaKey_AgentWakeFailed:  nil,
		waveobj.MetaKey_AgentSleepAsking: nil,
		MetaKey_AgentCrashed:             nil,
		MetaKey_AgentCrashedInTurn:       nil,
	}, true
}

// Pure: the meta that puts a crashed agent to sleep on its session, and false when its exit closes the tab as before:
// a clean exit (/exit), a run's worker its run still owns (runOwnsBlock), or any refusal of sleepOnSessionMarks.
func crashSleepMarks(meta waveobj.MetaMapType, exitCode int, inTurn, runOwned bool, now time.Time) (waveobj.MetaMapType, bool) {
	if exitCode == 0 || runOwned {
		return nil, false
	}
	marks, ok := sleepOnSessionMarks(meta, now)
	if !ok {
		return nil, false
	}
	marks[MetaKey_AgentCrashed] = exitCode
	if inTurn {
		marks[MetaKey_AgentCrashedInTurn] = true
	}
	return marks, true
}

// windowsSessionEndExit is the exit code Windows gives a console process it ends with the session (a restart, a
// shutdown, a sign-out): DBG_TERMINATE_PROCESS. On 2026-12-11 17:24 a restart killed five agents with it 1.7 s before
// arcterm heard the session end, so wavesrv took the exits for the agents' own and dropped the marks the next boot
// restores them from: none came back.
const windowsSessionEndExit = 0x40010004

// Pure: whether a process's exit is Windows ending the session.
func sessionEndExit(exitCode int) bool {
	return exitCode == windowsSessionEndExit
}

// Pure: whether an exit's close or crash sleep is settled before its live mark is cleared: a crash (a non-zero exit
// nobody asked for), whose sleep waits out the close delay. A clean exit and a stop clear the mark first, as before.
func crashSettlesFirst(exitCode int, stopped bool) bool {
	return exitCode != 0 && !stopped
}

// inTurnAtExit reads whether a block's agent was mid-turn, before its exit clears the mark (clearAgentLive).
func inTurnAtExit(blockId string) bool {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil || block == nil {
		return false
	}
	return block.Meta.GetBool(MetaKey_AgentInTurn, false)
}

// sleepCrashed puts a crashed agent's block to sleep, and reports whether it did. Through SetMeta, so the cockpit hears
// the block change.
func sleepCrashed(blockId string, meta waveobj.MetaMapType, exitCode int, inTurn bool) bool {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	marks, ok := crashSleepMarks(meta, exitCode, inTurn, runOwnsBlock(ctx, meta), time.Now())
	if !ok {
		return false
	}
	data := wshrpc.CommandSetMetaData{ORef: waveobj.MakeORef(waveobj.OType_Block, blockId), Meta: marks}
	if err := setBlockMeta(data); err != nil {
		log.Printf("agent crash: putting block %s to sleep: %v; closing it as before\n", blockId, err)
		return false
	}
	log.Printf("agent crash: block %s exited with code %d (in turn %v); kept asleep on its session for a Wake\n", blockId, exitCode, inTurn)
	return true
}
