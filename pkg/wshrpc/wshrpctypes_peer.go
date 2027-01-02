// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/baseds"
)

// PeerCommands is the peer port: this machine's agents offered to, and read from, the person's other machines on the
// same tailnet (pkg/peer). The Agents commands reach another machine through this machine's wavesrv.
type PeerCommands interface {
	PeerStatusCommand(ctx context.Context) (*PeerStatusData, error)                                                               // whether the peer port is on, and how it is doing
	PeerOnCommand(ctx context.Context) (*PeerStatusData, error)                                                                   // turn the peer port on and remember it across launches
	PeerOffCommand(ctx context.Context) (*PeerStatusData, error)                                                                  // turn the peer port off
	PeerAgentsListCommand(ctx context.Context, data CommandPeerAgentsListData) (*CommandPeerAgentsListRtnData, error)             // the live agents on the other machines, one entry per machine
	PeerAgentsReadCommand(ctx context.Context, data CommandPeerAgentsReadData) (*CommandAgentsReadRtnData, error)                 // a live agent's state and last answer on another machine
	PeerAgentsSendCommand(ctx context.Context, data CommandPeerAgentsSendData) (*CommandAgentsSendRtnData, error)                 // hand a prompt to an agent on another machine
	PeerAgentsAnswerCommand(ctx context.Context, data CommandPeerAgentsAnswerData) error                                          // answer the question an agent on another machine is asking
	PeerAgentsFilesCommand(ctx context.Context, data CommandPeerAgentsFilesData) (*CommandPeerAgentsFilesRtnData, error)          // read the folder an agent on another machine works in
	PeerAgentsDownloadCommand(ctx context.Context, data CommandPeerAgentsDownloadData) (*CommandPeerAgentsDownloadRtnData, error) // save a file of an agent's folder on another machine in this machine's Downloads
	PeerAgentsPermitCommand(ctx context.Context, data CommandPeerAgentsPermitData) error                                          // allow once or deny what an agent on another machine asks permission for
	PeerAgentsActCommand(ctx context.Context, data CommandPeerAgentsActData) (*CommandPeerAgentsActRtnData, error)                // wake, put to sleep, rename, close, pin or mark an agent on another machine
	PeerAgentsAttachCommand(ctx context.Context, data CommandPeerAgentsAttachData) (*CommandPeerAgentsAttachRtnData, error)       // copy a file of this machine to another one, for a prompt to an agent there
	PeerStartOptionsCommand(ctx context.Context, machine string) (*PeerStartOptions, error)                                       // the projects and models another machine starts an agent with
	PeerAgentsStartCommand(ctx context.Context, data CommandPeerAgentsStartData) (*CommandPeerAgentsStartRtnData, error)          // start a Claude agent on another machine
	PeerAgentsFollowCommand(ctx context.Context, data CommandPeerAgentsReadData) chan RespOrErrorUnion[PeerTurn]                  // the turn an agent on another machine is in, again after each change
	PeerLiveCommand(ctx context.Context) ([]PeerAgents, error)                                                                    // the machines this one follows live, as last heard; peer:agents events carry each change after it
}

// PeerStatusData: Serve is "off", "starting", "up" or "down" (the remotemode.Tunnel* values) for the tailscale serve
// that puts the peer port on the tailnet; LastErr is serve's own last line when it is down. Known is the machine
// names that once answered on the peer port.
type PeerStatusData struct {
	On      bool     `json:"on"`
	Machine string   `json:"machine,omitempty"` // this machine's name as peers see it
	Serve   string   `json:"serve"`
	LastErr string   `json:"lasterr,omitempty"`
	Known   []string `json:"known,omitempty"`
}

// CommandPeerAgentsListData: Machine "" lists every peer.
type CommandPeerAgentsListData struct {
	Machine string `json:"machine,omitempty"`
}

// PeerAgents is one machine's agents. Err is set when the machine could not be reached, and Agents is then empty.
type PeerAgents struct {
	Machine string      `json:"machine"`
	Agents  []AgentInfo `json:"agents"`
	Err     string      `json:"err,omitempty"`
	// Live is set while the machine sends each change of its agents as it happens (pkg/peer live.go)
	Live bool `json:"live,omitempty"`
}

// CommandPeerAgentsAnswerData answers the ask AskId of the agent in Tab: an ask that was answered or replaced meanwhile
// takes nothing.
type CommandPeerAgentsAnswerData struct {
	Machine string                   `json:"machine"`
	Tab     string                   `json:"tab"`
	AskId   string                   `json:"askid"`
	Answers []baseds.AgentAnswerItem `json:"answers"`
}

// CommandPeerAgentsPermitData answers the permission request Id of the agent in Tab: one that is no longer the prompt its
// terminal shows takes nothing.
type CommandPeerAgentsPermitData struct {
	Machine string `json:"machine"`
	Tab     string `json:"tab"`
	Id      string `json:"id"`
	Allow   bool   `json:"allow"`
}

const (
	PeerAct_Wake   = "wake"
	PeerAct_Sleep  = "sleep"
	PeerAct_Rename = "rename" // Name "" goes back to the agent's own name
	PeerAct_Close  = "close"
	PeerAct_Pin    = "pin"
	PeerAct_Unpin  = "unpin"
	PeerAct_Later  = "later" // mark it for later; Ts dates the mark
	PeerAct_Done   = "done"  // clear its later mark
	PeerAct_Stop   = "stop"  // stop the turn it is in, as Esc in its terminal
)

// CommandPeerAgentsActData does one thing to the agent in Tab; Act is a PeerAct_ value. Force is a sleep's: stop its
// background tasks too (the person confirmed). Ts is a later mark's: when it was marked, UnixMilli, now when 0 (an Undo
// puts back the time it had).
type CommandPeerAgentsActData struct {
	Machine string `json:"machine"`
	Tab     string `json:"tab"`
	Act     string `json:"act"`
	Name    string `json:"name,omitempty"`
	Force   bool   `json:"force,omitempty"`
	Ts      int64  `json:"ts,omitempty"`
}

// CommandPeerAgentsAttachData is a file for a prompt to an agent on Machine: the one at Path on this machine, or FileName
// with its bytes in Data64 (a pasted one, which has no path).
type CommandPeerAgentsAttachData struct {
	Machine  string `json:"machine"`
	Path     string `json:"path,omitempty"`
	FileName string `json:"filename,omitempty"`
	Data64   string `json:"data64,omitempty"`
}

// CommandPeerAgentsAttachRtnData: Path is the copy's absolute path on that machine, for the prompt to name.
type CommandPeerAgentsAttachRtnData struct {
	Path string `json:"path"`
}

// CommandPeerAgentsActRtnData is what a sleep answers (CommandAgentsSleepRtnData), empty for the others.
type CommandPeerAgentsActRtnData struct {
	Sleep *CommandAgentsSleepRtnData `json:"sleep,omitempty"`
}

// PeerTurn is the turn an agent is in, as it stands: what was said in it (with the turn before it, as a page draws one),
// the text of the reply it is writing that the transcript does not hold yet, and the tool it is running with what that
// works on.
type PeerTurn struct {
	Messages []SessionPeekMessage `json:"messages"`
	Live     string               `json:"live,omitempty"`
	Tool     string               `json:"tool,omitempty"`
	ToolArg  string               `json:"toolarg,omitempty"`
}

// PeerStartProject is a project a machine starts an agent in. Model is the id of the model it starts with, "" for
// claude's own default.
type PeerStartProject struct {
	Name  string `json:"name"`
	Path  string `json:"path"`
	Model string `json:"model,omitempty"`
}

type PeerStartModel struct {
	Id    string `json:"id"`
	Label string `json:"label"`
}

// PeerStartOptions is what the New agent form for a machine offers; Quota is its usage note, "" when there is none.
type PeerStartOptions struct {
	Projects []PeerStartProject `json:"projects"`
	Models   []PeerStartModel   `json:"models"`
	Quota    string             `json:"quota,omitempty"`
}

// CommandPeerAgentsStartData: Path is a listed project's, Model a listed model's id or "" for the project's default.
type CommandPeerAgentsStartData struct {
	Machine string `json:"machine"`
	Path    string `json:"path"`
	Goal    string `json:"goal"`
	Model   string `json:"model,omitempty"`
}

type CommandPeerAgentsStartRtnData struct {
	Tab string `json:"tab"`
}

const (
	PeerFiles_Changes = "changes" // what the agent changed, with its patch
	PeerFiles_List    = "list"    // the files of its folder, and what git ignores there (a folder ignored as a whole is one entry)
	PeerFiles_Dir     = "dir"     // what is directly in one folder of it, for an ignored one the tree opens
	PeerFiles_File    = "file"    // one file's text
	PeerFiles_Raw     = "raw"     // one file's bytes, for a download
)

// CommandPeerAgentsFilesData reads the folder of the agent in Tab; What is a PeerFiles_ value, Path (for a file or a
// dir) is relative to that folder.
type CommandPeerAgentsFilesData struct {
	Machine string `json:"machine"`
	Tab     string `json:"tab"`
	What    string `json:"what"`
	Path    string `json:"path,omitempty"`
}

// CommandPeerAgentsFilesRtnData holds what was asked for: Changes and Patch, List, Dir, File, or Raw. Dir's paths are
// relative to the agent's folder, a folder's ending in "/".
type CommandPeerAgentsFilesRtnData struct {
	Cwd     string                      `json:"cwd"`
	Changes *CommandGitChangesRtnData   `json:"changes,omitempty"`
	Patch   *CommandGitPatchRtnData     `json:"patch,omitempty"`
	List    *CommandGitListFilesRtnData `json:"list,omitempty"`
	Dir     []string                    `json:"dir,omitempty"`
	File    *CommandGitFileAtRefRtnData `json:"file,omitempty"`
	Raw     []byte                      `json:"raw,omitempty"`
}

// CommandPeerAgentsDownloadData names a file of the folder the agent in Tab works in, by its path there.
type CommandPeerAgentsDownloadData struct {
	Machine string `json:"machine"`
	Tab     string `json:"tab"`
	Path    string `json:"path"`
}

// CommandPeerAgentsDownloadRtnData: Path is the copy's absolute path on this machine.
type CommandPeerAgentsDownloadRtnData struct {
	Path string `json:"path"`
}

type CommandPeerAgentsListRtnData struct {
	Peers []PeerAgents `json:"peers"`
}

// CommandPeerAgentsReadData names the agent by the machine and a tab id or unique prefix on it.
// Messages asks for a page of its prompts and answers too.
type CommandPeerAgentsReadData struct {
	Machine  string               `json:"machine"`
	Tab      string               `json:"tab"`
	Messages *AgentsMessagesQuery `json:"messages,omitempty"`
}

// CommandPeerAgentsSendData: FromORef is the sender's block oref, as for CommandAgentsSendData.
type CommandPeerAgentsSendData struct {
	Machine  string `json:"machine"`
	Tab      string `json:"tab"`
	Text     string `json:"text"`
	FromORef string `json:"fromoref"`
}
