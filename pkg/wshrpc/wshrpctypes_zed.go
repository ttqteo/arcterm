// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// ZedCommands are a file link's Zed rows (pkg/zed, docs/superpowers/specs/2026-12-14-zed-file-view-design.md).
type ZedCommands interface {
	// where Zed's CLI is, "" when Zed is not installed and the rows hide; looked up once per wavesrv
	ZedFindCommand(ctx context.Context) (*CommandZedFindRtnData, error)
	// opens the file at its line in the window of the agent's folder, the folder, or the file's change in Zed's diff
	// view; Zed is started outside arcterm's job, so it stays open when arcterm quits
	ZedOpenCommand(ctx context.Context, data CommandZedOpenData) (*CommandZedOpenRtnData, error)
}

type CommandZedFindRtnData struct {
	Bin string `json:"bin"`
}

type CommandZedOpenData struct {
	Kind   string `json:"kind"`             // "file", "folder" or "change"
	Folder string `json:"folder,omitempty"` // the agent's folder, absolute
	Path   string `json:"path,omitempty"`   // the file, absolute
	Line   int    `json:"line,omitempty"`
}

// an open that did not start Zed, for a reason the person is told
type CommandZedOpenRtnData struct {
	NotRepo bool `json:"notrepo,omitempty"` // a change of a file outside any git repository
	Refused bool `json:"refused,omitempty"` // Zed could not start outside arcterm (another app's job refuses breakaway)
}
