// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Initiatives cross between machines through the vault, so each machine's list holds the others' due chunks, plans and
// finished reports too. This names the other machine an initiative runs on: the menu bar icon, its popover and Sprout
// leave those out, and the Brief labels them. A blocked chunk's row is built by the Brief from the initiative's summary,
// which carries the same name (jarvisstate.EffortSummaryOn).

package jarvis

import (
	"runtime"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/machineid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// otherMachine is the label when the other machine's OS says nothing: the same as this one's, or not known.
const otherMachine = "Other machine"

// ThisMachine is what an initiative's conductor is held against. ID is machineid.Self ("" when the OS does not say) and
// GOOS runtime.GOOS. HasProject says whether a project name is registered here; nil leaves that guess out. The zero
// value (a test, a caller that did not read it) calls nothing another machine's.
type ThisMachine struct {
	ID         string
	GOOS       string
	HasProject func(name string) bool
}

// ReadThisMachine is this machine as it stands, its projects read from the config.
func ReadThisMachine() ThisMachine {
	projects := wconfig.GetWatcher().GetFullConfig().Projects
	return ThisMachine{ID: machineid.Self(), GOOS: runtime.GOOS, HasProject: func(name string) bool {
		return strings.TrimSpace(projects[name].Path) != ""
	}}
}

// ElsewhereOf is the label of the other machine the initiative runs on, "" when it runs here or nothing says. A
// conductor started before its machine was recorded is guessed: its worktree's path is another OS's, or its project is
// not registered here, which its start requires of the machine it runs on. An initiative with no conductor belongs to
// no machine.
func ElsewhereOf(e *waveobj.Effort, self ThisMachine) string {
	if e == nil || e.Conductor == nil || self.GOOS == "" {
		return ""
	}
	c := e.Conductor
	if c.Machine != "" && self.ID != "" {
		if c.Machine == self.ID {
			return ""
		}
		return machineLabel(c.MachineOS, self.GOOS)
	}
	if c.MachineOS != "" {
		if c.MachineOS == self.GOOS {
			return ""
		}
		return machineLabel(c.MachineOS, self.GOOS)
	}
	if c.Worktree != "" && isDrivePath(c.Worktree) != (self.GOOS == "windows") {
		if isDrivePath(c.Worktree) {
			return machineLabel("windows", self.GOOS)
		}
		return otherMachine
	}
	if e.Project != "" && self.HasProject != nil && !self.HasProject(e.Project) {
		return otherMachine
	}
	return ""
}

func machineLabel(goos, selfOS string) string {
	if goos == selfOS {
		return otherMachine
	}
	switch goos {
	case "windows":
		return "Windows"
	case "darwin":
		return "Mac"
	case "linux":
		return "Linux"
	default:
		return otherMachine
	}
}

// isDrivePath reports whether p is a Windows drive path ("C:\trees\x").
func isDrivePath(p string) bool {
	return len(p) >= 3 && p[1] == ':' && strings.ContainsRune(`\/`, rune(p[2]))
}

// markElsewhere sets Elsewhere on the items read off an initiative that runs on another machine. Only the groups built
// from the initiatives go through it: a run, an ask or a queue entry is this machine's own even when it works for one.
func markElsewhere(efforts []*waveobj.Effort, self ThisMachine, groups ...[]wshrpc.AttentionItem) {
	labels := map[string]string{}
	for _, e := range efforts {
		if label := ElsewhereOf(e, self); label != "" {
			labels[e.OID] = label
		}
	}
	for _, g := range groups {
		for i := range g {
			g[i].Elsewhere = labels[g[i].EffortOID]
		}
	}
}
