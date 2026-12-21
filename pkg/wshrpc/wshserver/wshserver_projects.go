// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/claudeaccount"
	"github.com/wavetermdev/waveterm/pkg/gitexec"
	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// noFolderChannelName is the name of the channel at the No folder, the one Jarvis's Ask consults in.
const noFolderChannelName = "No folder"

// EnsureNoFolderCommand creates the No folder and its channel, and returns both: the launcher reads the path, the
// pet's Ask the channel id.
func (ws *WshServer) EnsureNoFolderCommand(ctx context.Context) (wshrpc.CommandEnsureNoFolderRtnData, error) {
	path, err := jarvis.EnsureNoFolder()
	if err != nil {
		return wshrpc.CommandEnsureNoFolderRtnData{}, err
	}
	ch, err := wstore.EnsureChannelAtPath(ctx, noFolderChannelName, path)
	if err != nil {
		return wshrpc.CommandEnsureNoFolderRtnData{}, fmt.Errorf("the No folder channel: %w", err)
	}
	return wshrpc.CommandEnsureNoFolderRtnData{Path: path, ChannelId: ch.OID}, nil
}

func (ws *WshServer) CreateProjectCommand(ctx context.Context, data wshrpc.CommandCreateProjectData) error {
	return registerProject(ctx, data.Name, data.Path)
}

// registerProject registers the folder at path as the project name and makes its channel: what the New project
// picker does, and what the phone's New agent does for a listed folder that is not registered yet.
func registerProject(ctx context.Context, rawName, rawPath string) error {
	name := strings.TrimSpace(rawName)
	if name == "" {
		return fmt.Errorf("project name is required")
	}
	path := strings.TrimSpace(rawPath)
	if path == "" {
		return fmt.Errorf("project path is required")
	}
	if strings.HasPrefix(path, "~") {
		home, err := os.UserHomeDir()
		if err != nil {
			return fmt.Errorf("cannot resolve home directory: %w", err)
		}
		path = filepath.Join(home, path[1:])
	}
	info, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("path does not exist: %s", path)
	}
	if !info.IsDir() {
		return fmt.Errorf("path is not a directory: %s", path)
	}
	// two names at one path leave the frontend's path->project resolution picking an arbitrary winner, so a
	// channel files under whichever registration happens to come first. Refuse the duplicate here rather
	// than teaching the resolver a tie-break for data that should not exist. Re-registering the same
	// project at its own path stays an update — the launcher does that on first launch.
	if other, ok := wconfig.ProjectNameAtPath(path); ok && other != name {
		return fmt.Errorf("path is already registered as project %q: %s", other, path)
	}
	if err := wconfig.SetProjectConfigValue(name, waveobj.MetaMapType{"path": path}); err != nil {
		return err
	}
	// the caller (the launcher, a CDP arrange) reads the config next and must find the project there
	wconfig.GetWatcher().Reload()
	// the config watcher would make the channel too, but asynchronously; the caller refreshes its channel
	// list as soon as this returns and must find the new project's channel there
	if _, err := wstore.EnsureChannelAtPath(ctx, name, path); err != nil {
		return fmt.Errorf("registered project %q, but creating its channel failed: %w", name, err)
	}
	return nil
}

func (ws *WshServer) DeleteProjectCommand(ctx context.Context, data wshrpc.CommandDeleteProjectData) error {
	name := strings.TrimSpace(data.Name)
	if name == "" {
		return fmt.Errorf("project name is required")
	}
	if err := wconfig.DeleteProjectConfigValue(name); err != nil {
		return err
	}
	wconfig.GetWatcher().Reload()
	return nil
}

// SetProjectClaudeAccountCommand ties a registered project to a Claude account, so what launches into it from now on
// runs on that account; "" unties it. Running agents keep the account they started on.
func (ws *WshServer) SetProjectClaudeAccountCommand(ctx context.Context, data wshrpc.CommandSetProjectClaudeAccountData) error {
	name := strings.TrimSpace(data.Name)
	if name == "" {
		return fmt.Errorf("project name is required")
	}
	if _, ok := wconfig.GetWatcher().GetFullConfig().Projects[name]; !ok {
		return fmt.Errorf("no project %q", name)
	}
	account := strings.TrimSpace(data.Account)
	if account == "" {
		return wconfig.SetProjectConfigValue(name, waveobj.MetaMapType{"claudeaccount": nil})
	}
	if account == claudeaccount.DefaultPick {
		// the /login account: the project stays on it while another account is the active one
		return wconfig.SetProjectConfigValue(name, waveobj.MetaMapType{"claudeaccount": account})
	}
	list, err := claudeaccount.List()
	if err != nil {
		return fmt.Errorf("listing claude accounts: %w", err)
	}
	for _, a := range list {
		if a.Id == account {
			return wconfig.SetProjectConfigValue(name, waveobj.MetaMapType{"claudeaccount": account})
		}
	}
	return fmt.Errorf("no claude account %q", account)
}

// SetProjectDisplayCommand sets the name the switcher shows for a project and the group it files it under. The key is
// left alone: it is the project's identity for agents, channels and efforts.
func (ws *WshServer) SetProjectDisplayCommand(ctx context.Context, data wshrpc.CommandSetProjectDisplayData) error {
	name := strings.TrimSpace(data.Name)
	if name == "" {
		return fmt.Errorf("project name is required")
	}
	if _, ok := wconfig.GetWatcher().GetFullConfig().Projects[name]; !ok {
		return fmt.Errorf("no project %q", name)
	}
	merge := waveobj.MetaMapType{"label": nil, "group": nil}
	if label := strings.TrimSpace(data.Label); label != "" && label != name {
		merge["label"] = label
	}
	if group := strings.TrimSpace(data.Group); group != "" {
		merge["group"] = group
	}
	if err := wconfig.SetProjectConfigValue(name, merge); err != nil {
		return err
	}
	// the switcher reads the config next and must find the new label there
	wconfig.GetWatcher().Reload()
	return nil
}

func (ws *WshServer) CreateWorktreeCommand(ctx context.Context, data wshrpc.CommandCreateWorktreeData) (wshrpc.CommandCreateWorktreeRtnData, error) {
	wt, err := gitinfo.CreateWorktree(ctx, data.ProjectPath, data.Branch)
	if err != nil {
		return wshrpc.CommandCreateWorktreeRtnData{}, err
	}
	return wshrpc.CommandCreateWorktreeRtnData{WorktreePath: wt}, nil
}

func (ws *WshServer) ListBranchesCommand(ctx context.Context, data wshrpc.CommandListBranchesData) (wshrpc.CommandListBranchesRtnData, error) {
	branches, err := gitinfo.ListBranches(ctx, data.ProjectPath, data.IncludeRemotes)
	if err != nil {
		return wshrpc.CommandListBranchesRtnData{}, err
	}
	rtn := wshrpc.CommandListBranchesRtnData{Branches: make([]wshrpc.BranchInfo, 0, len(branches))}
	for _, b := range branches {
		rtn.Branches = append(rtn.Branches, wshrpc.BranchInfo{Name: b.Name, Age: b.Age, Remote: b.Remote})
	}
	// A repo with no resolvable default is not an error here — DefaultBranch returns "" and the
	// picker's base field just opens empty.
	rtn.Default, _ = gitinfo.DefaultBranch(ctx, data.ProjectPath)
	// degrades to false like Default: the surface just offers no fetch
	rtn.HasRemote, _ = gitinfo.HasRemote(ctx, data.ProjectPath)
	return rtn, nil
}

func (ws *WshServer) GitChangesCommand(ctx context.Context, data wshrpc.CommandGitChangesData) (*wshrpc.CommandGitChangesRtnData, error) {
	// the cards, the rail, the Diff surface and the commit panel show what this reads, and ask it of one checkout
	// many times over: its ref reads may take an answer read moments before (gitexec.AllowReuse)
	ctx = gitexec.AllowReuse(ctx)
	ref := data.Ref
	baseBranch := ""
	if data.BranchBase {
		// the whole branch: from where it left the default branch; no base degrades to the live HEAD diff.
		var mb string
		baseBranch, mb, _ = gitinfo.BranchBase(ctx, data.Cwd)
		if mb == "" {
			baseBranch = ""
		}
		ref = mb
		if data.BaseOnly {
			// a merge base was found, so the folder is a repository; none leaves no branch view to offer
			branch, _ := gitinfo.CurrentBranch(ctx, data.Cwd)
			return &wshrpc.CommandGitChangesRtnData{Branch: branch, IsRepo: mb != "", Ref: mb, BaseBranch: baseBranch}, nil
		}
	} else if data.SessionStartTs != 0 {
		// the commit that was HEAD when the agent's session began; "" degrades to the live HEAD diff.
		ref, _ = gitinfo.CommitBefore(ctx, data.Cwd, "HEAD", data.SessionStartTs)
	}
	changes := gitinfo.GetChanges
	if data.BranchBase && data.ListOnly {
		changes = gitinfo.GetChangesList
	}
	if data.End != "" && ref != "" && data.CountsOnly {
		end := data.End
		changes = func(ctx context.Context, cwd, ref string) (*gitinfo.Changes, error) {
			return gitinfo.GetRangeChanges(ctx, cwd, ref, end)
		}
	} else if data.End != "" && ref != "" {
		// a compare bounded at End lists only ref..End, but still reports the checkout's branch and head
		end := data.End
		changes = func(ctx context.Context, cwd, ref string) (*gitinfo.Changes, error) {
			return gitinfo.GetChangesTo(ctx, cwd, ref, end)
		}
	}
	ch, err := changes(ctx, data.Cwd, ref)
	if err != nil {
		return nil, fmt.Errorf("git changes: %w", err)
	}
	return &wshrpc.CommandGitChangesRtnData{Branch: ch.Branch, StatusZ: ch.StatusZ, Numstat: ch.Numstat, IsRepo: ch.IsRepo, Ref: ref, Head: ch.Head, BaseBranch: baseBranch,
		Upstream: ch.Upstream, UpstreamAhead: ch.UpstreamAhead, UpstreamBehind: ch.UpstreamBehind, NumstatError: ch.NumstatError}, nil
}
