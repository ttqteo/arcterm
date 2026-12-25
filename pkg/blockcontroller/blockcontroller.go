// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"maps"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/agentsleep"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/blocklogger"
	"github.com/wavetermdev/waveterm/pkg/claudeaccount"
	"github.com/wavetermdev/waveterm/pkg/filestore"
	"github.com/wavetermdev/waveterm/pkg/shellexec"
	"github.com/wavetermdev/waveterm/pkg/util/ds"
	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	BlockController_Shell = "shell"
	BlockController_Cmd   = "cmd"
)

const (
	Status_Running = "running"
	Status_Done    = "done"
	Status_Init    = "init"
)

const (
	DefaultTermMaxFileSize = 2 * 1024 * 1024
	DefaultHtmlMaxFileSize = 256 * 1024
	MaxInitScriptSize      = 50 * 1024
)

const DefaultTimeout = 2 * time.Second
const DefaultGracefulKillWait = 400 * time.Millisecond

// AgentStatusEvent builds the retained agent:status event the roster keys off. Shared by the
// run-worker spawn emit (working) and the process-exit emit (idle) so their shape cannot drift.
// Persist:1 so a late-subscribing frontend replays the last state.
func AgentStatusEvent(blockId, state, agent string, ts int64) wps.WaveEvent {
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId).String()
	return wps.WaveEvent{
		Event:   wps.Event_AgentStatus,
		Scopes:  []string{oref},
		Persist: 1,
		Data: baseds.AgentStatusData{
			ORef:  oref,
			State: state,
			Agent: agent,
			Ts:    ts,
		},
	}
}

type BlockInputUnion struct {
	InputData []byte            `json:"inputdata,omitempty"`
	SigName   string            `json:"signame,omitempty"`
	TermSize  *waveobj.TermSize `json:"termsize,omitempty"`
}

type BlockControllerRuntimeStatus struct {
	BlockId           string `json:"blockid"`
	Version           int64  `json:"version"`
	ShellProcStatus   string `json:"shellprocstatus,omitempty"`
	ShellProcConnName string `json:"shellprocconnname,omitempty"`
	ShellProcExitCode int    `json:"shellprocexitcode"`
	ShellProcStartTs  int64  `json:"shellprocstartts,omitempty"` // UnixMilli the current process started running
	ShellProcExitTs   int64  `json:"shellprocexitts,omitempty"`  // UnixMilli it ended; a failed start has no start stamp
	LastOutputTs      int64  `json:"lastoutputts,omitempty"`
}

// Controller interface that all block controllers must implement
type Controller interface {
	Start(ctx context.Context, blockMeta waveobj.MetaMapType, rtOpts *waveobj.RuntimeOpts, force bool) error
	Stop(graceful bool, newStatus string, destroy bool)
	GetRuntimeStatus() *BlockControllerRuntimeStatus // does not return nil
	GetConnName() string
	SendInput(input *BlockInputUnion) error
}

// Registry for all controllers
var (
	controllerRegistry  = make(map[string]Controller)
	registryLock        sync.RWMutex
	blockResyncMutexMap = ds.MakeSyncMap[*sync.Mutex]()
)

// blockLastOutputTs is the most recent time (ms) each block appended terminal output — always
// current, read by the runtime-status getters. blockLastPublishAt is the last time that output was
// actually broadcast, which outputPublishDue throttles against; the two differ because output arrives
// far more often than we want to wake every subscriber.
var (
	blockLastOutputTs  = ds.MakeSyncMap[int64]()
	blockLastPublishAt = ds.MakeSyncMap[int64]()
)

// outputPublishInterval bounds how stale a working agent's published last-output time can be. It sits far under
// the frontend's hung threshold, so continuous output never reads as silence.
const outputPublishInterval = 30 * time.Second

// outputPublishDue reports whether a block's newest output is worth republishing: its first output, or the first
// after outputPublishInterval since the last publish.
func outputPublishDue(lastPublished, now int64) bool {
	return lastPublished == 0 || now-lastPublished >= outputPublishInterval.Milliseconds()
}

// recordAndMaybePublishOutput stamps a block's last-output time and, throttled to outputPublishInterval,
// broadcasts its runtime status so the frontend can tell a silent terminal from one that never had a
// controller in the first place. No-op if the block has no registered controller.
func recordAndMaybePublishOutput(blockId string, now int64) {
	blockLastOutputTs.Set(blockId, now)
	if !outputPublishDue(blockLastPublishAt.Get(blockId), now) {
		return
	}
	blockLastPublishAt.Set(blockId, now)
	controller := getController(blockId)
	if controller == nil {
		return
	}
	status := controller.GetRuntimeStatus()
	scopes := []string{waveobj.MakeORef(waveobj.OType_Block, blockId).String()}
	if tabId, err := wstore.DBFindTabForBlockId(context.Background(), blockId); err == nil && tabId != "" {
		scopes = append([]string{waveobj.MakeORef(waveobj.OType_Tab, tabId).String()}, scopes...)
	}
	wps.Broker.Publish(wps.WaveEvent{
		Event:  wps.Event_ControllerStatus,
		Scopes: scopes,
		Data:   *status,
	})
}

func getBlockResyncMutex(blockId string) *sync.Mutex {
	return blockResyncMutexMap.GetOrCreate(blockId, func() *sync.Mutex {
		return &sync.Mutex{}
	})
}

// Registry operations
func getController(blockId string) Controller {
	registryLock.RLock()
	defer registryLock.RUnlock()
	return controllerRegistry[blockId]
}

func registerController(blockId string, controller Controller) {
	var existingController Controller

	registryLock.Lock()
	existing, exists := controllerRegistry[blockId]
	if exists {
		existingController = existing
	}
	controllerRegistry[blockId] = controller
	registryLock.Unlock()

	if existingController != nil {
		existingController.Stop(false, Status_Done, true)
		wstore.DeleteRTInfo(waveobj.MakeORef(waveobj.OType_Block, blockId))
	}
}

func deleteController(blockId string) {
	registryLock.Lock()
	defer registryLock.Unlock()
	delete(controllerRegistry, blockId)
}

func getAllControllers() map[string]Controller {
	registryLock.RLock()
	defer registryLock.RUnlock()
	// Return a copy to avoid lock issues
	result := make(map[string]Controller)
	for k, v := range controllerRegistry {
		result[k] = v
	}
	return result
}

func InitBlockController() {
	rpcClient := wshclient.GetBareRpcClient()
	rpcClient.EventListener.On(wps.Event_BlockClose, handleBlockCloseEvent)
	wshclient.EventSubCommand(rpcClient, wps.SubscriptionRequest{
		Event:     wps.Event_BlockClose,
		AllScopes: true,
	}, nil)
}

func handleBlockCloseEvent(event *wps.WaveEvent) {
	blockId, ok := event.Data.(string)
	if !ok {
		log.Printf("[blockclose] invalid event data type")
		return
	}
	go func() {
		DestroyBlockController(blockId)
		stopLeftovers(blockId)
	}()
}

// Public API Functions

func ResyncController(ctx context.Context, tabId string, blockId string, rtOpts *waveobj.RuntimeOpts, force bool) error {
	if tabId == "" || blockId == "" {
		return fmt.Errorf("invalid tabId or blockId passed to ResyncController")
	}

	mu := getBlockResyncMutex(blockId)
	mu.Lock()
	defer mu.Unlock()

	blockData, err := wstore.DBMustGet[*waveobj.Block](ctx, blockId)
	if err != nil {
		return fmt.Errorf("error getting block: %w", err)
	}

	// A sleeping agent has no process on purpose. Only a wake, which forces the restart, starts it again: not the
	// boot's restore, nor a pane mounting.
	if !force && agentAsleep(blockData.Meta) {
		return nil
	}

	controllerName := blockData.Meta.GetString(waveobj.MetaKey_Controller, "")
	connName := blockData.Meta.GetString(waveobj.MetaKey_Connection, "")

	// Get existing controller
	existing := getController(blockId)

	// Check for connection change FIRST - always destroy on conn change
	if existing != nil {
		existingConnName := existing.GetConnName()
		if existingConnName != connName {
			log.Printf("stopping blockcontroller %s due to conn change (from %q to %q)\n", blockId, existingConnName, connName)
			DestroyBlockController(blockId)
			time.Sleep(100 * time.Millisecond)
			existing = nil
		}
	}

	// If no controller needed, stop existing if present
	if controllerName == "" {
		if existing != nil {
			DestroyBlockController(blockId)
		}
		return nil
	}

	// Check if we need to morph controller type
	if existing != nil {
		_, isShell := existing.(*ShellController)
		needsReplace := !isShell || (controllerName != BlockController_Shell && controllerName != BlockController_Cmd)

		if needsReplace {
			log.Printf("stopping blockcontroller %s due to controller type change\n", blockId)
			DestroyBlockController(blockId)
			time.Sleep(100 * time.Millisecond)
			existing = nil
		}
	}

	// A restart runs the block again: drop a kept pre-session exit's record first, so a later wavesrv restart relaunches
	// it instead of showing the old exit
	if force {
		if err := clearKeptExit(ctx, blockId, blockData.Meta); err != nil {
			return fmt.Errorf("block %s: %w", blockId, err)
		}
	}

	// Force restart if requested
	if force && existing != nil {
		DestroyBlockController(blockId)
		time.Sleep(100 * time.Millisecond)
		existing = nil
	}

	// Destroy done controllers before restarting
	if existing != nil {
		status := existing.GetRuntimeStatus()
		if status.ShellProcStatus == Status_Done {
			// a terminal's first layout resyncs without force: a pre-session exit stays exited until Restart forces it
			if keptBeforeSession(blockData.Meta, blockTabMeta(ctx, blockId)) {
				return nil
			}
			log.Printf("destroying blockcontroller %s with done status before restart\n", blockId)
			DestroyBlockController(blockId)
			time.Sleep(100 * time.Millisecond)
			existing = nil
		}
	}

	// a wavesrv restart leaves no controller: a recorded pre-session exit comes back exited, not relaunched
	isShellController := controllerName == BlockController_Shell || controllerName == BlockController_Cmd
	if existing == nil && !force && isShellController && restoreKeptExit(ctx, tabId, blockId, controllerName, connName, blockData.Meta) {
		return nil
	}

	// Create or restart controller
	var controller Controller
	if existing != nil {
		controller = existing
	} else {
		// Create new controller based on type
		switch controllerName {
		case BlockController_Shell, BlockController_Cmd:
			controller = MakeShellController(tabId, blockId, controllerName, connName)
			registerController(blockId, controller)

		default:
			return fmt.Errorf("unknown controller type %q", controllerName)
		}
	}

	// Check if we need to start/restart
	status := controller.GetRuntimeStatus()
	if status.ShellProcStatus == Status_Init {
		if (controllerName == BlockController_Shell || controllerName == BlockController_Cmd) && !isLocalConnName(connName) {
			err := fmt.Errorf("cannot start shellproc: remote connections are not supported (%q)", connName)
			log.Printf("block %s: %v\n", blockId, err)
			return err
		}
		// a snapshot store (scripts/cdp/snapshot-dev.mjs) is a copy: the cwds it holds are real checkouts that live agents
		// and runs of the user's own app work in, and RestoreLiveAgents would relaunch one at boot
		if err := snapshotStartRefusal(wavebase.IsSnapshot(), wavebase.SnapshotScratchDir(), blockData.Meta.GetString(waveobj.MetaKey_CmdCwd, "")); err != nil {
			log.Printf("block %s: %v\n", blockId, err)
			return err
		}

		// Start controller
		err = controller.Start(ctx, blockData.Meta, rtOpts, force)
		if err != nil {
			err = fmt.Errorf("error starting controller: %w", err)
			log.Printf("block %s: %v\n", blockId, err)
			return err
		}
	}

	return nil
}

// snapshotStartRefusal is why a snapshot app may not start a process in cwd, or nil when it may: only the snapshot's
// scratch dir qualifies, and a cwd that is empty (the shell then defaults to the home dir), relative or climbs out of it
// does not. Always nil outside a snapshot.
func snapshotStartRefusal(snapshot bool, scratch, cwd string) error {
	if !snapshot {
		return nil
	}
	if filepath.IsAbs(cwd) {
		rel, err := filepath.Rel(scratch, cwd)
		if err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return nil
		}
	}
	return fmt.Errorf("snapshot store: not starting a process in %q, only inside %s", cwd, scratch)
}

func GetBlockControllerRuntimeStatus(blockId string) *BlockControllerRuntimeStatus {
	controller := getController(blockId)
	if controller == nil {
		return nil
	}
	return controller.GetRuntimeStatus()
}

// GetBlockControllerPid is the OS pid of a block's local shell process, or 0 when there is none to read
// (remote and wsl blocks, or a block that has not started).
func GetBlockControllerPid(blockId string) int {
	sc, ok := getController(blockId).(*ShellController)
	if !ok || sc == nil {
		return 0
	}
	sc.Lock.Lock()
	defer sc.Lock.Unlock()
	if sc.ShellProc == nil {
		return 0
	}
	cw, ok := sc.ShellProc.Cmd.(shellexec.CmdWrap)
	if !ok || cw.Cmd == nil || cw.Cmd.Process == nil {
		return 0
	}
	return cw.Cmd.Process.Pid
}

func DestroyBlockController(blockId string) {
	controller := getController(blockId)
	if controller == nil {
		return
	}
	controller.Stop(true, Status_Done, true)
	wstore.DeleteRTInfo(waveobj.MakeORef(waveobj.OType_Block, blockId))
	deleteController(blockId)
	blockLastOutputTs.Delete(blockId)
	blockLastPublishAt.Delete(blockId)
}

// "local:<shell>" names pick a local shell variant; every other connection name is a remote host.
func isLocalConnName(connName string) bool {
	return strings.HasPrefix(connName, "local:") || connName == "local" || connName == ""
}

var errNoController = errors.New("no controller found for block")

// errNoShellInput is a shell controller whose process has not attached its input yet (it is starting) or has gone.
// A resize in that window is held for the shell (pendingTermSize). The text stays: chatpending.ts reads it.
var errNoShellInput = errors.New("no shell input chan")

func SendInput(blockId string, inputUnion *BlockInputUnion) error {
	err := sendInput(blockId, inputUnion)
	if err == nil && strings.ContainsRune(string(inputUnion.InputData), '\r') {
		// a prompt typed and submitted, or a dialog answered: the block's agent is in use (agentctl.NoteSubmit)
		agentctl.NoteSubmit(blockId, time.Now())
	}
	if err != nil && inputUnion.TermSize != nil {
		// no process took the resize: keep it, so the next one starts at the terminal's size
		perr := persistTermSize(blockId, *inputUnion.TermSize)
		if perr != nil {
			log.Printf("error keeping term size for block %s: %v\n", blockId, perr)
		}
		// a resize alone to a block with nothing running is kept, not a failure: a terminal resizes before its
		// process starts, with no controller yet or one whose shell has not attached its input (which holds the size
		// for it). A resize that could not be kept is still reported
		if (errors.Is(err, errNoController) || errors.Is(err, errNoShellInput)) && isResizeOnly(inputUnion) {
			return perr
		}
	}
	return err
}

func isResizeOnly(inputUnion *BlockInputUnion) bool {
	return inputUnion.TermSize != nil && len(inputUnion.InputData) == 0 && inputUnion.SigName == ""
}

func sendInput(blockId string, inputUnion *BlockInputUnion) error {
	controller := getController(blockId)
	if controller == nil {
		return fmt.Errorf("%w %s", errNoController, blockId)
	}
	noteInput(blockId, inputUnion.InputData, time.Now())
	return controller.SendInput(inputUnion)
}

// shuttingDown is set once the server starts stopping every controller: a quit kills every worker, and that is
// not a worker failure for any exit reconciler to act on.
var shuttingDown atomic.Bool

// exitHook is the outcome hook an exited block should run, or nil while the server shuts down.
func exitHook() func(blockId string, exitCode int) {
	if shuttingDown.Load() {
		return nil
	}
	return AgentOutcomeHook
}

// MarkShuttingDown sets shuttingDown ahead of anything at shutdown that kills an agent's process, so its exit keeps
// the marks the next boot restores it from.
func MarkShuttingDown() {
	shuttingDown.Store(true)
}

// only call this on shutdown
func StopAllBlockControllersForShutdown() {
	shuttingDown.Store(true)
	controllers := getAllControllers()
	for blockId, controller := range controllers {
		status := controller.GetRuntimeStatus()
		if status != nil && status.ShellProcStatus == Status_Running {
			go func(id string, c Controller) {
				c.Stop(true, Status_Done, false)
				wstore.DeleteRTInfo(waveobj.MakeORef(waveobj.OType_Block, id))
			}(blockId, controller)
		}
	}
}

func getBoolFromMeta(meta map[string]any, key string, def bool) bool {
	ival, found := meta[key]
	if !found || ival == nil {
		return def
	}
	if val, ok := ival.(bool); ok {
		return val
	}
	return def
}

// startTermSize is the size a block's process starts at: the caller's when it names one, else the size the
// block's terminal last reported. A worker is started with no terminal attached and names none; drawn for
// the 24x80 default inside a larger mounted terminal, its frame lands wrapped over the top rows.
func startTermSize(rtOpts *waveobj.RuntimeOpts, bdata *waveobj.Block) waveobj.TermSize {
	if rtOpts != nil && rtOpts.TermSize.Rows > 0 && rtOpts.TermSize.Cols > 0 {
		return rtOpts.TermSize
	}
	return getTermSize(bdata)
}

func getTermSize(bdata *waveobj.Block) waveobj.TermSize {
	if bdata.RuntimeOpts != nil {
		return bdata.RuntimeOpts.TermSize
	} else {
		return waveobj.TermSize{
			Rows: 25,
			Cols: 80,
		}
	}
}

// HandleAppendBlockFile stores data and publishes it to the block's live subscribers. The publish happens even
// when the store append fails (a slow sqlite reload can outlast DefaultTimeout under load): the chunk is then
// missing from the scrollback, but dropping it from the live terminal too would lose it everywhere. The store
// error is still returned, so a non-nil error does not mean nothing was published.
func HandleAppendBlockFile(blockId string, blockFile string, data []byte) error {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	var rtnErr error
	if err := filestore.WFS.AppendData(ctx, blockId, blockFile, data); err != nil {
		rtnErr = fmt.Errorf("error appending to blockfile %s:%s (chunk published, not stored): %w", blockId, blockFile, err)
	}
	if blockFile == wavebase.BlockFile_Term {
		recordAndMaybePublishOutput(blockId, time.Now().UnixMilli())
	}
	wps.Broker.Publish(wps.WaveEvent{
		Event: wps.Event_BlockFile,
		Scopes: []string{
			waveobj.MakeORef(waveobj.OType_Block, blockId).String(),
		},
		Data: &wps.WSFileEventData{
			ZoneId:   blockId,
			FileName: blockFile,
			FileOp:   wps.FileOp_Append,
			Data64:   base64.StdEncoding.EncodeToString(data),
		},
	})
	return rtnErr
}

func HandleTruncateBlockFile(blockId string) error {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	err := filestore.WFS.WriteFile(ctx, blockId, wavebase.BlockFile_Term, nil)
	if err == fs.ErrNotExist {
		return nil
	}
	if err != nil {
		return fmt.Errorf("error truncating blockfile: %w", err)
	}
	err = filestore.WFS.DeleteFile(ctx, blockId, wavebase.BlockFile_Cache)
	if err == fs.ErrNotExist {
		err = nil
	}
	if err != nil {
		log.Printf("error deleting cache file (continuing): %v\n", err)
	}
	wps.Broker.Publish(wps.WaveEvent{
		Event:  wps.Event_BlockFile,
		Scopes: []string{waveobj.MakeORef(waveobj.OType_Block, blockId).String()},
		Data: &wps.WSFileEventData{
			ZoneId:   blockId,
			FileName: wavebase.BlockFile_Term,
			FileOp:   wps.FileOp_Truncate,
		},
	})
	return nil

}

// A session tab is kept for good and so was its terminal output, up to 2 MB each: 426 MB across 342 terminals,
// 264 MB of it not written to for over a month. The tab and the agent's transcript outlive the output.
const TermOutputRetention = 30 * 24 * time.Hour

// SweepIdleTerminalOutput deletes the stored output of terminals that have printed nothing for
// TermOutputRetention and are not running. Such a terminal opens empty, as a new one does.
func SweepIdleTerminalOutput() {
	ctx, cancelFn := context.WithTimeout(context.Background(), time.Minute)
	defer cancelFn()
	running := func(blockId string) bool {
		status := GetBlockControllerRuntimeStatus(blockId)
		return status != nil && status.ShellProcStatus == Status_Running
	}
	cutoff := time.Now().Add(-TermOutputRetention)
	cleared, err := filestore.WFS.DeleteIdleFiles(ctx, wavebase.BlockFile_Term, []string{wavebase.BlockFile_Cache}, cutoff, running)
	if err != nil {
		log.Printf("SweepIdleTerminalOutput: %v\n", err)
	}
	if cleared > 0 {
		log.Printf("SweepIdleTerminalOutput: cleared the output of %d idle terminals\n", cleared)
	}
}

func debugLog(ctx context.Context, fmtStr string, args ...interface{}) {
	blocklogger.Infof(ctx, "[conndebug] "+fmtStr, args...)
	log.Printf(fmtStr, args...)
}

// MetaKey_ClaudeAccount is the Claude account a block was launched on from the New dialog's account pick: an account id,
// or claudeaccount.DefaultPick for Default. It stays on the block, so a respawn (a resume, a restart) keeps the account.
const MetaKey_ClaudeAccount = "agent:claudeaccount"

// swapped by tests
var projectLaunchEnv = claudeaccount.ProjectLaunchEnv

// how long makeSwapToken's own reads may take. A clock of their own: they once shared the start's 2 s one, which the steps
// before them had used up on a slow machine (2026-12-25), so the tab was not found and the launch lost its account
const swapTokenReadTimeout = 5 * time.Second

// makeSwapToken builds the environment a block's process starts with. knownTabId is the tab its controller was made for,
// which stands in when the store does not answer.
func makeSwapToken(logCtx context.Context, blockId string, knownTabId string, blockMeta waveobj.MetaMapType, remoteName string, shellType string) *shellutil.TokenSwapEntry {
	ctx, cancelFn := context.WithTimeout(context.Background(), swapTokenReadTimeout)
	defer cancelFn()
	token := &shellutil.TokenSwapEntry{
		Token: uuid.New().String(),
		Env:   make(map[string]string),
		Exp:   time.Now().Add(5 * time.Minute),
	}
	token.Env["TERM_PROGRAM"] = "waveterm"
	token.Env["WAVETERM_BLOCKID"] = blockId
	token.Env["WAVETERM_VERSION"] = wavebase.WaveVersion
	token.Env["WAVETERM"] = "1"
	tabId, err := wstore.DBFindTabForBlockId(ctx, blockId)
	if err != nil {
		log.Printf("error finding tab for block %s, starting it with the tab it was made for (%q): %v\n", blockId, knownTabId, err)
		tabId = knownTabId
	}
	if tabId != "" {
		token.Env["WAVETERM_TABID"] = tabId
		wsId, err := wstore.DBFindWorkspaceForTabId(ctx, tabId)
		if err != nil {
			log.Printf("error finding workspace for tab: %v\n", err)
		} else {
			token.Env["WAVETERM_WORKSPACEID"] = wsId
		}
	}
	token.Env["WAVETERM_CLIENTID"] = wstore.GetClientId()
	token.Env["WAVETERM_CONN"] = remoteName
	if isLocalConnName(remoteName) {
		// a project tied to a Claude account runs its agents and terminals on it; the block's own cmd:env, applied
		// below, still wins
		// (the tab's launch-time project, else the project holding the block's folder, so a launch whose tab cannot be
		// read still finds its account)
		project := ""
		if tabId != "" {
			tab, err := wstore.DBGet[*waveobj.Tab](ctx, tabId)
			if err != nil {
				log.Printf("error reading tab %s for block %s, taking its project from its folder: %v\n", tabId, blockId, err)
			} else if tab != nil {
				project = tab.Meta.GetString(waveobj.MetaKey_SessionProject, "")
			}
		}
		cwd := blockMeta.GetString(waveobj.MetaKey_CmdCwd, "")
		projects := wconfig.GetWatcher().GetFullConfig().Projects
		// an account picked for this launch in the New dialog (MetaKey_ClaudeAccount) wins over the project's
		env := claudeaccount.PickedLaunchEnv(blockMeta.GetString(MetaKey_ClaudeAccount, ""))
		if env == nil {
			env = projectLaunchEnv(project, cwd, projects, wavebase.GetHomeDir())
		}
		maps.Copy(token.Env, env)
	}
	if isLocalConnName(remoteName) {
		// claude starts fullscreen when its settings say so, which a Windows block kill otherwise trips off (claudetui.go)
		cwd := wavebase.ExpandHomeDirSafe(blockMeta.GetString(waveobj.MetaKey_CmdCwd, ""))
		maps.Copy(token.Env, claudeTuiEnv(os.LookupEnv, claudeConfigDir(), cwd))
		// Claude Code's own idle compaction starts at the person's threshold: it compacts an awake agent before its
		// cache goes cold, and arcterm compacts only the one it puts to sleep (agentsleep/config.go)
		sleepSettings := agentsleep.FromConfig(wconfig.GetWatcher().GetFullConfig().Settings)
		maps.Copy(token.Env, agentsleep.IdleCompactEnv(sleepSettings, os.LookupEnv))
	}
	envMap, err := resolveEnvMap(blockId, blockMeta, remoteName)
	if err != nil {
		log.Printf("error resolving env map: %v\n", err)
	}
	for k, v := range envMap {
		token.Env[k] = v
	}
	token.ScriptText = getCustomInitScript(logCtx, blockMeta, remoteName, shellType)
	return token
}
