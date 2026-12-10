// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// Projects English only leaves alone: the toggle stays one flag for every agent, and a project on this list is the one
// exception, its agents treated as if the toggle were off (no context line, no corrections, no summaries). A project is
// named by its folder name, not its path, because the list is in state.json and syncs between machines whose paths
// differ. An agent is in the project when any folder of its working directory has that name, so an agent started in a
// subfolder (mit-thesis/paper) is in it too.

import (
	"fmt"
	"slices"
	"strings"
)

// ProjectName is the folder name a project is listed under: the last folder of a path, or the name itself, in lower case
// so a list made on Windows matches on a Mac. "" for a name with nothing in it.
func ProjectName(name string) string {
	name = strings.TrimRight(strings.TrimSpace(name), `/\`)
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	if name == "." || name == ".." {
		return ""
	}
	return strings.ToLower(name)
}

// OffProject is the listed project dir is in, "" when it is in none (or dir is ""). Pure.
func OffProject(dir string, off []string) string {
	if dir == "" || len(off) == 0 {
		return ""
	}
	for _, part := range strings.FieldsFunc(dir, func(r rune) bool { return r == '/' || r == '\\' }) {
		if p := strings.ToLower(part); slices.Contains(off, p) {
			return p
		}
	}
	return ""
}

// SetProjectOff adds the project to the list English only leaves alone (off) or takes it out. Setting what it already is
// changes nothing.
func (v Vault) SetProjectOff(name string, off bool) error {
	p := ProjectName(name)
	if p == "" {
		return fmt.Errorf("study: %q is not a project folder name", name)
	}
	vaultMu.Lock()
	defer vaultMu.Unlock()
	st := v.loadState()
	has := slices.Contains(st.OffProjects, p)
	if has == off {
		return nil
	}
	if off {
		st.OffProjects = append(st.OffProjects, p)
		slices.Sort(st.OffProjects)
	} else {
		st.OffProjects = slices.DeleteFunc(st.OffProjects, func(x string) bool { return x == p })
	}
	st.ChangedAt = v.now().UnixMilli()
	return v.saveState(st)
}

// englishFor is whether English only reaches the agent of this block: the toggle is on and the agent's folder is in no
// project the list leaves alone. The folder is looked up only while the toggle is on and the list has a project.
func (s *Service) englishFor(blockId string, st VaultState) bool {
	if !st.EnglishOnly {
		return false
	}
	if len(st.OffProjects) == 0 || s.blockDir == nil || blockId == "" {
		return true
	}
	return OffProject(s.blockDir(blockId), st.OffProjects) == ""
}
