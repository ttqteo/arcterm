// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

type ChannelCommands interface {
	CreateChannelCommand(ctx context.Context, data CommandCreateChannelData) (*waveobj.Channel, error)
	DeleteChannelCommand(ctx context.Context, data CommandDeleteChannelData) error
	GetChannelsCommand(ctx context.Context) (*CommandGetChannelsRtnData, error)
	GetChannelRunsCommand(ctx context.Context, data CommandGetChannelRunsData) (*CommandGetChannelRunsRtnData, error)                   // row-backed run list for a channel (Phase-2 active-channel surface)
	GetChannelRunChangesCommand(ctx context.Context, data CommandGetChannelRunChangesData) (*CommandGetChannelRunChangesRtnData, error) // a channel's run ids, and the rows of the runs the caller does not hold at their current version
	GetRunCommand(ctx context.Context, data CommandGetRunData) (*CommandGetRunRtnData, error)                                           // one run by its id or the start of it, with its channel: what `wsh runs show` and the rest read instead of every channel's run list
	GetChannelMessagesCommand(ctx context.Context, data CommandGetChannelMessagesData) (*CommandGetChannelMessagesRtnData, error)       // row-backed message window for a channel (before/limit cursor)
	PostChannelMessageCommand(ctx context.Context, data CommandPostChannelMessageData) (*waveobj.ChannelMessage, error)
	SetChannelTierCommand(ctx context.Context, data CommandSetChannelTierData) error       // sets a channel's Jarvis autonomy tier (concierge|gatekeeper)
	SetChannelReadCommand(ctx context.Context, data CommandSetChannelReadData) error       // stamps a channel's last-read timestamp for unread counts
	SetChannelProfileCommand(ctx context.Context, data CommandSetChannelProfileData) error // write a channel's per-project profile override (empty clears it)
	GetAttentionCommand(ctx context.Context) (*CommandGetAttentionRtnData, error)          // everything waiting on the human across every channel: review gates, Gatekeeper escalations, blocked workers
}

type CommandCreateChannelData struct {
	Name        string `json:"name"`
	ProjectPath string `json:"projectpath,omitempty"`
}

type CommandDeleteChannelData struct {
	ChannelId string `json:"channelid"`
}

type CommandGetChannelsRtnData struct {
	Channels []*waveobj.Channel `json:"channels"`
}

type CommandGetChannelRunsData struct {
	ChannelId string `json:"channelid"`
	// OriginOnly keeps only the runs a session started with `wsh runs start` (OriginTabId set): the run-origin index
	// reads every channel at launch and keeps no other
	OriginOnly bool `json:"originonly,omitempty"`
	// GoalMax cuts each run's goal to this many runes, 0 keeping it whole: a list that names a run by its goal's first
	// line needs no plan of 240 KB pasted into one. A cut list also leaves out each run's report and its evidence's
	// sections, keeping the evidence's totals and verification (wshserver cutRun)
	GoalMax int `json:"goalmax,omitempty"`
	// LandLine keeps only the runs whose land is queued or pending: the project's line, which is all a land's place in
	// it reads (orchestrate.LandPlace) besides the run itself. OriginOnly and GoalMax still apply to what is kept.
	LandLine bool `json:"landline,omitempty"`
}

type CommandGetChannelRunsRtnData struct {
	Runs []*waveobj.Run `json:"runs"`
}

type CommandGetRunData struct {
	RunId string `json:"runid"` // the run's id, or at least its first 8 characters
}

type CommandGetRunRtnData struct {
	Run     *waveobj.Run     `json:"run,omitempty"`     // nil when no run has that id
	Channel *waveobj.Channel `json:"channel,omitempty"` // the channel that holds the run
}

type CommandGetChannelRunChangesData struct {
	ChannelId string         `json:"channelid"`
	Known     map[string]int `json:"known,omitempty"` // run id -> the version the caller holds
	// GoalMax cuts each returned run as a cut list does (CommandGetChannelRunsData.GoalMax: the goal to this many runes,
	// no report, no evidence sections), 0 returning them whole. A cut run keeps its version, so Known still works;
	// RunIds is the same either way.
	GoalMax int `json:"goalmax,omitempty"`
}

type CommandGetChannelRunChangesRtnData struct {
	RunIds []string       `json:"runids"` // every run in the channel, in no order
	Runs   []*waveobj.Run `json:"runs"`   // the runs that are new to the caller or changed, in createdts order
}

type CommandGetChannelMessagesData struct {
	ChannelId string `json:"channelid"`
	Before    int64  `json:"before,omitempty"` // ts cursor; 0 = latest
	Limit     int    `json:"limit,omitempty"`  // 0 = server default
}

type CommandGetChannelMessagesRtnData struct {
	Messages []*waveobj.ChannelMessage `json:"messages"`
}

type CommandPostChannelMessageData struct {
	ChannelId string `json:"channelid"`
	Kind      string `json:"kind"`
	Author    string `json:"author"`
	Text      string `json:"text"`
	RefORef   string `json:"reforef,omitempty"`
	Data      string `json:"data,omitempty"` // the message's JSON payload, stored as given
}

type CommandSetChannelTierData struct {
	ChannelId string `json:"channelid"`
	Tier      string `json:"tier"` // concierge | gatekeeper
}

type CommandSetChannelReadData struct {
	ChannelId string `json:"channelid"`
	Ts        int64  `json:"ts"`
}

type CommandSetChannelProfileData struct {
	ChannelId string                   `json:"channelid"`
	Override  *waveobj.ProfileOverride `json:"override"`
}

// AttentionItem is one thing waiting on the human, anywhere in the cockpit. Kind is "gate" |
// "escalation" | "ask". ChannelId/ChannelName are EMPTY for a standalone agent (one launched from the
// cockpit or Agent surface with no channel) — that is how the two nav-rail badges stay disjoint while
// coming from one source.
type AttentionItem struct {
	Kind        string `json:"kind"`
	Key         string `json:"key"` // stable across polls for the same waiting thing
	ChannelId   string `json:"channelid,omitempty"`
	ChannelName string `json:"channelname,omitempty"`
	RunId       string `json:"runid,omitempty"`
	Source      string `json:"source"` // the run's goal, or the worker's name
	Text        string `json:"text"`
	Reason      string `json:"reason,omitempty"` // the bare hold reason, set only for run-land-held (the phone page shows it)
	// Action is the label of the item's button: Review, Decide or Answer on run, gate and ask items; Acknowledge on a
	// worker-orphan (it clears the orphan's marks, AgentsAckOrphanCommand on the ORef tab) and on a finished initiative.
	// Other kinds name their own (Open, Start, Accept, Resume).
	Action       string `json:"action"`
	PhaseIdx     int    `json:"phaseidx"` // gate items only: the phase AdvanceRun must address to approve or send back
	WaitingSince int64  `json:"waitingsince"`
	// TaskId is the task a dag-gate approves or a dag-blocked item names; Retry says retrying it is the
	// right action (a circuit break), not a merge the human resolves by hand.
	TaskId string `json:"taskid,omitempty"`
	Retry  bool   `json:"retry,omitempty"`
	// ORef addresses the object an item is about when it is not reachable through a channel: a standalone agent's
	// ask (its tab), a worker-orphan (the orphaned worker's tab, tab:<id>, which its Acknowledge passes on), a due
	// chunk (its initiative) and a council. Channel-backed items leave it empty because ChannelId+RunId already
	// address them, and the frontend's rule is that an item naming no destination renders static.
	ORef string `json:"oref,omitempty"`
	// AskORef is the asking block's oref on an ask item, and on an escalation item the oref of the still-pending
	// ask it stands for: what lets a reader (the phone's list) turn either into the agent's question and join it
	// to its row without parsing a key. Empty on every other item.
	AskORef string `json:"askoref,omitempty"`
	// LearnID is the proposal a learn-proposal item decides (<target>#<key>), what LearnDecide takes.
	LearnID string `json:"learnid,omitempty"`
	// ProjectPath is the project folder of an item that names no channel to scope it by: a council's (its experts'
	// cwd) and an orphaned worker's (the main checkout of its folder). The cockpit's project filter maps it to a registry
	// name the way it maps a channel's path.
	ProjectPath string `json:"projectpath,omitempty"`
	// Project is the registry name of the project an item belongs to when it names no channel to scope it by: set on
	// every item read off an initiative (the conductor kinds, chunk-due, plan-review) from the initiative's own
	// project, which is already a registry name. The cockpit's project filter compares it as it is, with no path to
	// map. Empty for an unscoped initiative and for every item that has a channel.
	Project string `json:"project,omitempty"`

	// Elsewhere names the other machine an initiative's item belongs to ("Windows", "Mac", "Other machine"): the vault
	// carries initiatives between machines, so a due chunk, a plan or a finished report shows on each. Empty for
	// this machine's own and when nothing says. The menu bar icon and Sprout count only the empty ones.
	Elsewhere string `json:"elsewhere,omitempty"`

	// EffortOID/ChunkLabel are the initiative this waiting thing belongs to, read off the owning run's
	// EffortRef. Only the oid travels: the effort's title is already on the Brief, so joining it here
	// would be a second source for one fact. Empty when the run is not attributed to an initiative.
	EffortOID  string `json:"effortoid,omitempty"`
	ChunkLabel string `json:"chunklabel,omitempty"`
	// OriginTabId is the tab of the session that started the run an item names (the run's OriginTabId, set by
	// `wsh runs start`): what lets a reader tell whose turn a run's wait is without holding that run itself. Empty
	// on an item that names no run, and on a run the cockpit started.
	OriginTabId string `json:"origintabid,omitempty"`
	// ProposerORef is the session ("agent:<tabid>") that proposed a plan-review item's newest chunk, read off that
	// chunk's "proposed" note; empty when no session is known (a chunk proposed from outside a terminal).
	ProposerORef string `json:"proposeroref,omitempty"`

	// QueueId is the queue entry (pkg/runqueue) a blocked-entry item is about; empty for every other item.
	QueueId string `json:"queueid,omitempty"`
	// Why is the one sentence of context Text cannot carry: what else is done, what stays stopped. It is
	// composed from counts the server already holds, never model-generated prose — a queue row that
	// summarised its own item with a language model would be an unverifiable claim on the one surface
	// whose whole promise is that every number is derived.
	Why string `json:"why,omitempty"`
	// Cites are the concrete things the decision rests on — today the gated phase's recorded artifacts.
	// Plain strings because they render as numbered labels, not controls: the row itself is the button,
	// and a second control inside it is the affordance defect invariant 4 names. They share the item's
	// WaitingSince (one phase produced them all), so they carry no per-citation timestamp.
	Cites []string `json:"cites,omitempty"`
	// Overlap is the files whose unsaved edits in the checkout hold a land: RunLand.Overlap, copied onto the
	// run-land-held item. Set only on that kind of item and only when the hold is made by those edits; it is what
	// the UI reads to show Land anyway and to name the files in its confirm, so it never matches Reason's text.
	Overlap []string `json:"overlap,omitempty"`
}

type CommandGetAttentionRtnData struct {
	Items []AttentionItem `json:"items"`
}
