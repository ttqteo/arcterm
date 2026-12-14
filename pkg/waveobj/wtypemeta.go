// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package waveobj

import (
	"strings"
)

const Entity_Any = "any"

// for typescript typing
type MetaTSType struct {
	// shared
	View       string   `json:"view,omitempty"`
	Controller string   `json:"controller,omitempty"`
	File       string   `json:"file,omitempty"`
	Connection string   `json:"connection,omitempty"`
	Edit       bool     `json:"edit,omitempty"`
	History    []string `json:"history,omitempty"`

	DisplayName  string  `json:"display:name,omitempty"`
	DisplayOrder float64 `json:"display:order,omitempty"`

	Icon string `json:"icon,omitempty"`

	CmdClear            bool     `json:"cmd:*,omitempty"`
	Cmd                 string   `json:"cmd,omitempty"`
	CmdInteractive      bool     `json:"cmd:interactive,omitempty"`
	CmdRunOnStart       bool     `json:"cmd:runonstart,omitempty"`
	CmdClearOnStart     bool     `json:"cmd:clearonstart,omitempty"`
	CmdRunOnce          bool     `json:"cmd:runonce,omitempty"`
	CmdCloseOnExit      bool     `json:"cmd:closeonexit,omitempty"`
	CmdCloseOnExitForce bool     `json:"cmd:closeonexitforce,omitempty"`
	CmdKeepOnExit       bool     `json:"cmd:keeponexit,omitempty"` // agent blocks close on exit unless they opt out
	CmdCloseOnExitDelay float64  `json:"cmd:closeonexitdelay,omitempty"`
	CmdNoWsh            bool     `json:"cmd:nowsh,omitempty"`
	CmdArgs             []string `json:"cmd:args,omitempty"`         // args for cmd (only if cmd:shell is false)
	CmdShell            bool     `json:"cmd:shell,omitempty"`        // shell expansion for cmd+args (defaults to true)
	CmdJwt              bool     `json:"cmd:jwt,omitempty"`          // force adding JWT to environment
	CmdFirstCommand     string   `json:"cmd:firstcommand,omitempty"` // typed into a shell block at its first prompt, then cleared
	CmdLowPriority      bool     `json:"cmd:lowpriority,omitempty"`  // the process tree runs below normal CPU priority (run agents)

	// these can be nested under "[conn]"
	CmdEnv            map[string]string `json:"cmd:env,omitempty"`
	CmdCwd            string            `json:"cmd:cwd,omitempty"`
	CmdInitScript     string            `json:"cmd:initscript,omitempty"`
	CmdInitScriptSh   string            `json:"cmd:initscript.sh,omitempty"`
	CmdInitScriptBash string            `json:"cmd:initscript.bash,omitempty"`
	CmdInitScriptZsh  string            `json:"cmd:initscript.zsh,omitempty"`
	CmdInitScriptPwsh string            `json:"cmd:initscript.pwsh,omitempty"`
	CmdInitScriptFish string            `json:"cmd:initscript.fish,omitempty"`

	// block: the record of a kept pre-session exit, so a wavesrv restart shows it exited instead of relaunching it
	CmdExitTs   int64 `json:"cmd:exitts,omitempty"`   // UnixMilli it ended; its presence marks the record
	CmdExitCode int   `json:"cmd:exitcode,omitempty"` // its exit code
	CmdStartTs  int64 `json:"cmd:startts,omitempty"`  // UnixMilli it started; none for a failed start

	ToolId      string `json:"tool:id,omitempty"`      // the library id (pkg/arctools) of a terminal opened as a tool
	ToolService bool   `json:"tool:service,omitempty"` // the block is a held service's (pkg/services): wavesrv starts and restarts it

	EditorClear               bool    `json:"editor:*,omitempty"`
	EditorMinimapEnabled      bool    `json:"editor:minimapenabled,omitempty"`
	EditorStickyScrollEnabled bool    `json:"editor:stickyscrollenabled,omitempty"`
	EditorWordWrap            bool    `json:"editor:wordwrap,omitempty"`
	EditorFontSize            float64 `json:"editor:fontsize,omitempty"`

	TermClear               bool     `json:"term:*,omitempty"`
	TermFontSize            int      `json:"term:fontsize,omitempty"`
	TermFontFamily          string   `json:"term:fontfamily,omitempty"`
	TermLocalShellPath      string   `json:"term:localshellpath,omitempty"` // matches settings
	TermLocalShellOpts      []string `json:"term:localshellopts,omitempty"` // matches settings
	TermScrollback          *int     `json:"term:scrollback,omitempty"`
	TermAllowBracketedPaste *bool    `json:"term:allowbracketedpaste,omitempty"`
	TermShiftEnterNewline   *bool    `json:"term:shiftenternewline,omitempty"`
	TermMacOptionIsMeta     *bool    `json:"term:macoptionismeta,omitempty"`
	TermCursor              string   `json:"term:cursor,omitempty"`
	TermCursorBlink         *bool    `json:"term:cursorblink,omitempty"`
	TermConnDebug           string   `json:"term:conndebug,omitempty"` // null, info, debug
	TermBellIndicator       *bool    `json:"term:bellindicator,omitempty"`
	TermOsc52               string   `json:"term:osc52,omitempty"`

	// for session sidebar (Wave Agent Sessions fork)
	SessionPinned          bool              `json:"session:pinned,omitempty"`          // tab
	SessionAgent           string            `json:"session:agent,omitempty"`           // tab
	SessionLabel           string            `json:"session:label,omitempty"`           // tab (user-set custom name; overrides the agent-derived row label)
	SessionProject         string            `json:"session:project,omitempty"`         // tab (launch-time project name; roster group + boot label below the ai-title)
	SessionEffort          string            `json:"session:effort,omitempty"`          // tab ("effort:<oid>": the initiative the session was launched from or picked in the header, else the first it read or wrote through `wsh effort`)
	SessionBrainstorm      string            `json:"session:brainstorm,omitempty"`      // tab (absolute path of the brainstorm.json the session's agent writes)
	SessionForkOf          string            `json:"session:forkof,omitempty"`          // tab (a Chat fork: the transcript it resumes, which Chat shows until the fork's own file is written at its first message)
	SessionForkedAt        int64             `json:"session:forkedat,omitempty"`        // tab (a Chat fork: when it was made, UnixMilli; a turn whose prompt is older is history it copied)
	SessionCollapsedGroups []string          `json:"session:collapsedgroups,omitempty"` // workspace
	SessionLater           map[string]int64  `json:"session:later,omitempty"`           // workspace (session id, its transcript's file stem -> when it was marked for later)
	SessionPins            map[string]int64  `json:"session:pins,omitempty"`            // workspace (session id -> when its agent was pinned: the top of its folder in the Agent tree, never in the asleep group)
	SessionGroups          map[string]any    `json:"session:groups,omitempty"`          // workspace (session id -> the block it was put in: {block, by, at})
	SessionHandBlocks      []string          `json:"session:handblocks,omitempty"`      // workspace (the keys of the blocks made by hand, "label:<name>": By work keeps such a block with one agent; written with session:groups, which it never outlives)
	SessionBlockParents    map[string]string `json:"session:blockparents,omitempty"`    // workspace (child block key -> the key of the block it sits in, "" for a block put at the top level by hand; an entry is also the mark of a block placed by hand, so it stands with one item; written with session:groups and session:handblocks)
	SessionHelper          bool              `json:"session:helper,omitempty"`          // tab (a short-lived helper terminal, e.g. the Claude sign-in dialog's; the sidebar skips it)
	SessionConductor       bool              `json:"session:conductor,omitempty"`       // tab (this tab is an initiative's conductor; session:effort names the initiative)

	CodePins map[string][]string `json:"code:pins,omitempty"` // workspace (the Code surface's pinned files: absolute project path -> repo-relative paths, in pin order; written whole, also by scripts through `wsh setmeta`)

	LaunchParked []ParkedLaunch `json:"launch:parked,omitempty"` // workspace (the New agent launches put off while the machine was busy, oldest first)

	// the builder check on a brainstorm (Arc launches the reviewer and owns its state on the agent's tab)
	BrainstormCheckState   string `json:"brainstorm:checkstate,omitempty"`   // tab ("reading" | "answered" | "failed")
	BrainstormCheckTs      int64  `json:"brainstorm:checkts,omitempty"`      // tab (UnixMilli of the last state change)
	BrainstormCheckRun     string `json:"brainstorm:checkrun,omitempty"`     // tab (id of the reviewer's run)
	BrainstormCheckChannel string `json:"brainstorm:checkchannel,omitempty"` // tab (id of the reviewer's channel)
	BrainstormCheckReason  string `json:"brainstorm:checkreason,omitempty"`  // tab (why the check failed)

	// the judge of a brainstorm's approach question (Arc launches it and owns its state on the agent's tab)
	BrainstormJudgeState   string `json:"brainstorm:judgestate,omitempty"`   // tab ("reading" | "answered" | "failed")
	BrainstormJudgeTs      int64  `json:"brainstorm:judgets,omitempty"`      // tab (UnixMilli of the last state change)
	BrainstormJudgeRun     string `json:"brainstorm:judgerun,omitempty"`     // tab (id of the judge's run)
	BrainstormJudgeChannel string `json:"brainstorm:judgechannel,omitempty"` // tab (id of the judge's channel)
	BrainstormJudgeReason  string `json:"brainstorm:judgereason,omitempty"`  // tab (why the judge failed)

	// for loom git client (Wave Agent Sessions fork)
	AppLoom bool `json:"app:loom,omitempty"` // block (marks the live loom block for toggle)

	// for agent hook-stamped metadata (Wave Agent Sessions fork)
	AgentTranscriptPath string `json:"agent:transcriptpath,omitempty"` // block (path to the running agent's transcript file)
	AgentLoginEmail     string `json:"agent:loginemail,omitempty"`     // block (a Default claude session's /login email at SessionStart, lowercased; its usage belongs to that account)
	AgentSleeping       int64  `json:"agent:sleeping,omitempty"`       // block (unix ms the agent was put to sleep; 0 or absent = awake)
	AgentSleepFreed     int64  `json:"agent:sleepfreed,omitempty"`     // block (bytes of RAM its sleep freed)
	AgentSleepAsking    bool   `json:"agent:sleepasking,omitempty"`    // block (the agent was put to sleep while it waited on the person, a question or a permission; its wake sends a nudge)
	AgentWakeFailed     string `json:"agent:wakefailed,omitempty"`     // block (why the last wake did not come back; the agent stays sleeping while it is set)

	// an agent worker: an agent another agent started with `wsh agents start` (pkg/agentworker)
	AgentParentTab  string `json:"agent:parenttab,omitempty"`  // tab (the tab id of the agent that started this worker with `wsh agents start`)
	AgentNoticeOwed int64  `json:"agent:noticeowed,omitempty"` // block (unix ms the parent handed this worker the turn its notice is owed for; 0 or absent = none owed)
	AgentNoticeTs   int64  `json:"agent:noticets,omitempty"`   // block (unix ms the last notice reached the parent; the hour close reads it)
	AgentTurnEnd    int64  `json:"agent:turnend,omitempty"`    // block (the status Ts of the worker's last finished turn, unix ms, stamped when the idle that ends it is published; the notice is due when it is newer than agent:noticeowed)
	AgentOrphanTs   int64  `json:"agent:orphants,omitempty"`   // block (unix ms the worker's answer became an orphan item, its parent's tab gone; cleared on Acknowledge)
	AgentOrphanLine string `json:"agent:orphanline,omitempty"` // block (the first line of that answer; cleared on Acknowledge)
	AgentOrphanAck  int64  `json:"agent:orphanack,omitempty"`  // block (unix ms the person acknowledged the orphan's answer; its hour close counts from it, as a worker's counts from agent:noticets)

	Count int `json:"count,omitempty"` // temp for cpu plot. will remove later
}

// ParkedLaunch is a New agent launch arcterm held because the machine was busy (memory pressure high, or the CPU
// pegged) when the person launched it: what the dialog held, so its row starts it as New would have. Written whole by the
// cockpit (parkedstore.ts) into the workspace's launch:parked.
type ParkedLaunch struct {
	Id          string   `json:"id"`
	Project     string   `json:"project"`               // the registered project's name, or "Home" for No folder
	ProjectPath string   `json:"projectpath,omitempty"` // the folder it starts in, as the dialog resolved it
	Runtime     string   `json:"runtime"`               // the agent row it was held from ("claude", "pi", ...)
	Command     string   `json:"command,omitempty"`     // the startup command with the dialog's flags, so Start now runs what New would have
	Branch      string   `json:"branch,omitempty"`      // the worktree branch it was to start on; empty starts in the project folder
	Args        []string `json:"args,omitempty"`        // an exact argv (pi's resume path), used in place of Command's words
	ResumeOf    string   `json:"resumeof,omitempty"`    // the transcript of the session it resumes; empty starts a new one
	ResumePath  string   `json:"resumepath,omitempty"`  // pi's session file, checked before the tab is made
	ResumeTitle string   `json:"resumetitle,omitempty"` // the resumed session's title, which names a held resume with no task
	Account     string   `json:"account,omitempty"`     // the dialog's Claude account pick (agent:claudeaccount), only when it moved the launch off its usual account
	Task        string   `json:"task"`
	Images      []string `json:"images,omitempty"` // the pasted or dropped images, kept under ~/.arc/attachments
	Files       []string `json:"files,omitempty"`  // the other attached files: a pasted or dropped one's kept copy, a picked one where it is
	Ts          int64    `json:"ts"`               // UnixMilli it was held
	Reason      string   `json:"reason,omitempty"` // why it was held ("Memory pressure is high")
}

// returns a clean copy of meta with mergeMeta merged in
// if mergeSpecial is false, then special keys will not be merged (like display:*)
func MergeMeta(meta MetaMapType, metaUpdate MetaMapType, mergeSpecial bool) MetaMapType {
	rtn := make(MetaMapType)
	for k, v := range meta {
		rtn[k] = v
	}
	// deal with "section:*" keys
	for k := range metaUpdate {
		if !strings.HasSuffix(k, ":*") {
			continue
		}
		if !metaUpdate.GetBool(k, false) {
			continue
		}
		prefix := strings.TrimSuffix(k, ":*")
		if prefix == "" {
			continue
		}
		// delete "[prefix]" and all keys that start with "[prefix]:"
		prefixColon := prefix + ":"
		for k2 := range rtn {
			if k2 == prefix || strings.HasPrefix(k2, prefixColon) {
				delete(rtn, k2)
			}
		}
	}
	// now deal with regular keys
	for k, v := range metaUpdate {
		if !mergeSpecial && strings.HasPrefix(k, "display:") {
			continue
		}
		if strings.HasSuffix(k, ":*") {
			continue
		}
		if v == nil {
			delete(rtn, k)
			continue
		}
		rtn[k] = v
	}
	return rtn
}
