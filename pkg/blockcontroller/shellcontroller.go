// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/blocklogger"
	"github.com/wavetermdev/waveterm/pkg/filestore"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/progstatus"
	"github.com/wavetermdev/waveterm/pkg/shellexec"
	"github.com/wavetermdev/waveterm/pkg/util/envutil"
	"github.com/wavetermdev/waveterm/pkg/util/fileutil"
	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/utilds"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	ConnType_Local = "local"
)

const (
	LocalConnVariant_GitBash = "gitbash"
)

type ShellController struct {
	Lock      *sync.Mutex
	StartLock *sync.Mutex // serializes setupAndStartShellProcess so two starts can't race one block

	// shared fields
	ControllerType string
	TabId          string
	BlockId        string
	ConnName       string
	BlockDef       *waveobj.BlockDef
	RunLock        *atomic.Bool
	ProcStatus     string
	ProcExitCode   int
	ProcStartTs    int64 // UnixMilli the current process started running; 0 for a start that failed
	ProcExitTs     int64 // UnixMilli it ended
	VersionTs      utilds.VersionTs

	// for shell/cmd
	ShellProc    *shellexec.ShellProc
	ShellInputCh chan *BlockInputUnion
	// the last resize sent while no input channel was attached: a terminal mounted while the process starts
	// sends its size once, and the process has already read its start size by then
	pendingTermSize *waveobj.TermSize
	// stopRequested is set when Stop ends a running process: a sleep, a restart (a wake, a Claude account switch's
	// resume), a close. Its exit is then no crash and no agent ending its work.
	stopRequested bool
	// destroyed is set by a destroying Stop. The controller is no longer registered, so a start still in flight must
	// not leave a process behind: nothing could reach or stop it.
	destroyed bool
}

// Constructor that returns the Controller interface
func MakeShellController(tabId string, blockId string, controllerType string, connName string) Controller {
	return &ShellController{
		Lock:           &sync.Mutex{},
		StartLock:      &sync.Mutex{},
		ControllerType: controllerType,
		TabId:          tabId,
		BlockId:        blockId,
		ConnName:       connName,
		ProcStatus:     Status_Init,
		RunLock:        &atomic.Bool{},
	}
}

// Implement Controller interface methods

func (sc *ShellController) Start(ctx context.Context, blockMeta waveobj.MetaMapType, rtOpts *waveobj.RuntimeOpts, force bool) error {
	// Get the block data
	blockData, err := wstore.DBMustGet[*waveobj.Block](ctx, sc.BlockId)
	if err != nil {
		return fmt.Errorf("error getting block: %w", err)
	}

	// Returns once the process runs or failed to start: a caller that reads the status next (a worker's start, a wake)
	// must not read a start in flight as stopped and start the block a second time. The process's read, input and wait
	// loops run on their own, so this holds only for the start itself.
	sc.run(ctx, blockData, blockData.Meta, rtOpts, force)
	return nil
}

func (sc *ShellController) Stop(graceful bool, newStatus string, destroy bool) {
	sc.Lock.Lock()
	defer sc.Lock.Unlock()
	if destroy {
		sc.destroyed = true
	}

	if sc.ShellProc == nil || sc.ProcStatus == Status_Done || sc.ProcStatus == Status_Init {
		if newStatus != sc.ProcStatus {
			sc.ProcStatus = newStatus
			sc.sendUpdate_nolock()
		}
		return
	}

	sc.stopRequested = true
	sc.ShellProc.Close()
	if graceful {
		doneCh := sc.ShellProc.DoneCh
		sc.Lock.Unlock() // Unlock before waiting
		<-doneCh
		sc.Lock.Lock() // Re-lock after waiting
	}

	// Update status
	sc.ProcStatus = newStatus
	sc.sendUpdate_nolock()
}

func (sc *ShellController) getRuntimeStatus_nolock() BlockControllerRuntimeStatus {
	var rtn BlockControllerRuntimeStatus
	rtn.Version = sc.VersionTs.GetVersionTs()
	rtn.BlockId = sc.BlockId
	rtn.ShellProcStatus = sc.ProcStatus
	rtn.ShellProcConnName = sc.ConnName
	rtn.ShellProcExitCode = sc.ProcExitCode
	rtn.ShellProcStartTs = sc.ProcStartTs
	rtn.ShellProcExitTs = sc.ProcExitTs
	rtn.LastOutputTs = blockLastOutputTs.Get(sc.BlockId)
	return rtn
}

func (sc *ShellController) GetRuntimeStatus() *BlockControllerRuntimeStatus {
	var rtn BlockControllerRuntimeStatus
	sc.WithLock(func() {
		rtn = sc.getRuntimeStatus_nolock()
	})
	return &rtn
}

func (sc *ShellController) GetConnName() string {
	return sc.ConnName
}

func (sc *ShellController) SendInput(inputUnion *BlockInputUnion) error {
	var err error
	sc.WithLock(func() {
		ch := sc.ShellInputCh
		if ch == nil {
			if inputUnion.TermSize != nil {
				size := *inputUnion.TermSize
				sc.pendingTermSize = &size
			}
			err = errNoShellInput
			return
		}
		// non-blocking, bounded send: the pty-read teardown nils ShellInputCh under this same
		// lock before closing the captured channel, so holding the lock here serializes the
		// send against the close and prevents a send-on-closed panic. A wedged input loop (stuck
		// pty) fills the channel; prefer surfacing an error over blocking this goroutine forever.
		select {
		case ch <- inputUnion:
		default:
			err = fmt.Errorf("shell input buffer full")
		}
	})
	return err
}

// attachInputCh makes ch the process's input, first queueing any resize that arrived before it: attaching under the
// lock SendInput holds means every resize either is held here or goes through ch.
func (sc *ShellController) attachInputCh(ch chan *BlockInputUnion, startSize waveobj.TermSize) {
	sc.WithLock(func() {
		pending := sc.pendingTermSize
		sc.pendingTermSize = nil
		if pending != nil && *pending != startSize {
			ch <- &BlockInputUnion{TermSize: pending}
		}
		sc.ShellInputCh = ch
	})
}

func (sc *ShellController) WithLock(f func()) {
	sc.Lock.Lock()
	defer sc.Lock.Unlock()
	f()
}

type RunShellOpts struct {
	TermSize waveobj.TermSize `json:"termsize,omitempty"`
}

// only call when holding the lock
func (sc *ShellController) sendUpdate_nolock() {
	rtStatus := sc.getRuntimeStatus_nolock()
	log.Printf("sending blockcontroller update %#v\n", rtStatus)
	wps.Broker.Publish(wps.WaveEvent{
		Event: wps.Event_ControllerStatus,
		Scopes: []string{
			waveobj.MakeORef(waveobj.OType_Tab, sc.TabId).String(),
			waveobj.MakeORef(waveobj.OType_Block, sc.BlockId).String(),
		},
		Data: rtStatus,
	})
}

func (sc *ShellController) UpdateControllerAndSendUpdate(updateFn func() bool) {
	var sendUpdate bool
	sc.WithLock(func() {
		sendUpdate = updateFn()
	})
	if sendUpdate {
		rtStatus := sc.GetRuntimeStatus()
		log.Printf("sending blockcontroller update %#v\n", rtStatus)
		wps.Broker.Publish(wps.WaveEvent{
			Event: wps.Event_ControllerStatus,
			Scopes: []string{
				waveobj.MakeORef(waveobj.OType_Tab, sc.TabId).String(),
				waveobj.MakeORef(waveobj.OType_Block, sc.BlockId).String(),
			},
			Data: rtStatus,
		})
	}
}

func (sc *ShellController) resetTerminalState(logCtx context.Context) {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	wfile, statErr := filestore.WFS.Stat(ctx, sc.BlockId, wavebase.BlockFile_Term)
	if statErr == fs.ErrNotExist {
		return
	}
	if statErr != nil {
		log.Printf("error statting term file: %v\n", statErr)
		return
	}
	if wfile.Size == 0 {
		return
	}
	blocklogger.Debugf(logCtx, "[conndebug] resetTerminalState: resetting terminal state\n")
	resetSeq := shellutil.GetTerminalResetSeq()
	resetSeq += "\r\n"
	err := HandleAppendBlockFile(sc.BlockId, wavebase.BlockFile_Term, []byte(resetSeq))
	if err != nil {
		log.Printf("error appending to blockfile (terminal reset): %v\n", err)
	}
}

func (sc *ShellController) writeMutedMessageToTerminal(msg string) {
	if sc.BlockId == "" {
		return
	}
	fullMsg := "\x1b[90m" + msg + "\x1b[0m\r\n"
	err := HandleAppendBlockFile(sc.BlockId, wavebase.BlockFile_Term, []byte(fullMsg))
	if err != nil {
		log.Printf("error writing muted message to terminal (blockid=%s): %v", sc.BlockId, err)
	}
}

func (sc *ShellController) DoRunShellCommand(logCtx context.Context, rc *RunShellOpts, blockMeta waveobj.MetaMapType) error {
	blocklogger.Debugf(logCtx, "[conndebug] DoRunShellCommand\n")
	shellProc, err := sc.setupAndStartShellProcess(logCtx, rc, blockMeta)
	if err != nil {
		return err
	}
	// none started: one already runs, or the controller was destroyed meanwhile
	if shellProc == nil {
		return nil
	}
	return sc.manageRunningShellProcess(shellProc, rc, blockMeta)
}

func (sc *ShellController) LockRunLock() bool {
	rtn := sc.RunLock.CompareAndSwap(false, true)
	if rtn {
		log.Printf("block %q run() lock\n", sc.BlockId)
	}
	return rtn
}

func (sc *ShellController) UnlockRunLock() {
	sc.RunLock.Store(false)
	log.Printf("block %q run() unlock\n", sc.BlockId)
}

func (sc *ShellController) run(logCtx context.Context, bdata *waveobj.Block, blockMeta map[string]any, rtOpts *waveobj.RuntimeOpts, force bool) {
	blocklogger.Debugf(logCtx, "[conndebug] ShellController.run() %q\n", sc.BlockId)
	ok := sc.LockRunLock()
	if !ok {
		log.Printf("block %q is already executing run()\n", sc.BlockId)
		return
	}
	defer sc.UnlockRunLock()
	curStatus := sc.GetRuntimeStatus()
	controllerName := bdata.Meta.GetString(waveobj.MetaKey_Controller, "")
	if controllerName != BlockController_Shell && controllerName != BlockController_Cmd {
		log.Printf("unknown controller %q\n", controllerName)
		return
	}
	runOnce := getBoolFromMeta(blockMeta, waveobj.MetaKey_CmdRunOnce, false)
	runOnStart := getBoolFromMeta(blockMeta, waveobj.MetaKey_CmdRunOnStart, true)
	if ((runOnStart || runOnce) && curStatus.ShellProcStatus == Status_Init) || force {
		if getBoolFromMeta(blockMeta, waveobj.MetaKey_CmdClearOnStart, false) {
			err := HandleTruncateBlockFile(sc.BlockId)
			if err != nil {
				log.Printf("error truncating term blockfile: %v\n", err)
			}
		}
		if runOnce {
			ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancelFn()
			metaUpdate := map[string]any{
				waveobj.MetaKey_CmdRunOnce:    false,
				waveobj.MetaKey_CmdRunOnStart: false,
			}
			_, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, sc.BlockId), metaUpdate, false)
			if err != nil {
				log.Printf("error updating block meta (in blockcontroller.run): %v\n", err)
				return
			}
		}
		defer func() {
			panichandler.PanicHandler("blockcontroller:run-shell-command", recover())
		}()
		// in the caller's call: DoRunShellCommand returns once the process runs (its loops run on their own) or failed
		// to start
		err := sc.DoRunShellCommand(logCtx, &RunShellOpts{TermSize: startTermSize(rtOpts, bdata)}, bdata.Meta)
		if err != nil {
			debugLog(logCtx, "error running shell: %v\n", err)
			sc.failStart(err)
		}
	}
}

// startShellProc is the step that creates the process, a var so tests start a stand-in with no shell.
var startShellProc = shellexec.StartLocalShellProc

// startFailedExitCode stands in for the exit code of a process that never existed: nonzero, so exit
// reconcilers treat the failed start as a failure.
const startFailedExitCode = -1

// failStart ends a launch that produced no process the way a process exit ends: the block shows why and
// the outcome hook hears it, so an agent worker's run fails instead of reading "starting" forever.
// DoRunShellCommand only errors before the process exists, so no real exit can follow this one.
func (sc *ShellController) failStart(err error) {
	sc.writeMutedMessageToTerminal("[failed to start: " + err.Error() + "]")
	sc.UpdateControllerAndSendUpdate(func() bool {
		sc.ProcStatus = Status_Done
		sc.ProcExitCode = startFailedExitCode
		// no process ran: an end, and no start
		sc.ProcStartTs = 0
		sc.ProcExitTs = time.Now().UnixMilli()
		return true
	})
	sc.recordExit()
	if hook := exitHook(); hook != nil {
		go hook(sc.BlockId, startFailedExitCode)
	}
	if hook := serviceExitHook(); hook != nil {
		go hook(sc.BlockId, startFailedExitCode)
	}
}

// [Include all the remaining private methods with bc replaced by sc]

type ConnUnion struct {
	ConnName   string
	ConnType   string
	WshEnabled bool
	ShellPath  string
	ShellOpts  []string
	ShellType  string
	HomeDir    string
}

func (bc *ShellController) getConnUnion(logCtx context.Context, remoteName string, blockMeta waveobj.MetaMapType) (ConnUnion, error) {
	rtn := ConnUnion{ConnName: remoteName}
	wshEnabled := !blockMeta.GetBool(waveobj.MetaKey_CmdNoWsh, false)
	if !isLocalConnName(remoteName) {
		return ConnUnion{}, fmt.Errorf("remote connections are not supported: %s", remoteName)
	}
	rtn.ConnType = ConnType_Local
	rtn.WshEnabled = wshEnabled
	err := rtn.getRemoteInfoAndShellType(blockMeta)
	if err != nil {
		return ConnUnion{}, err
	}
	return rtn, nil
}

func (bc *ShellController) setupAndStartShellProcess(logCtx context.Context, rc *RunShellOpts, blockMeta waveobj.MetaMapType) (*shellexec.ShellProc, error) {
	// serialize starts so two concurrent callers can't both pass the running-check below and race two
	// shell processes onto one block; the loser re-checks Status_Running and no-ops. (run()'s RunLock
	// already serializes the normal path; this hardens the function against any other entry.)
	bc.StartLock.Lock()
	defer bc.StartLock.Unlock()
	if bc.isDestroyed() {
		return nil, nil
	}
	// create a circular blockfile for the output
	ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelFn()
	fsErr := filestore.WFS.MakeFile(ctx, bc.BlockId, wavebase.BlockFile_Term, nil, wshrpc.FileOpts{MaxSize: DefaultTermMaxFileSize, Circular: true})
	if fsErr != nil && fsErr != fs.ErrExist {
		return nil, fmt.Errorf("error creating blockfile: %w", fsErr)
	}
	if fsErr == fs.ErrExist {
		// reset the terminal state
		bc.resetTerminalState(logCtx)
	}
	bcInitStatus := bc.GetRuntimeStatus()
	if bcInitStatus.ShellProcStatus == Status_Running {
		return nil, nil
	}
	// TODO better sync here (don't let two starts happen at the same times)
	remoteName := blockMeta.GetString(waveobj.MetaKey_Connection, "")
	connUnion, err := bc.getConnUnion(logCtx, remoteName, blockMeta)
	if err != nil {
		return nil, err
	}
	blocklogger.Infof(logCtx, "[conndebug] remoteName: %q, connType: %s, wshEnabled: %v, shell: %q, shellType: %s\n", remoteName, connUnion.ConnType, connUnion.WshEnabled, connUnion.ShellPath, connUnion.ShellType)
	var cmdStr string
	var cmdOpts shellexec.CommandOptsType
	if bc.ControllerType == BlockController_Shell {
		cmdOpts.Interactive = true
		cmdOpts.Login = true
		cmdOpts.Cwd = blockMeta.GetString(waveobj.MetaKey_CmdCwd, "")
		if cmdOpts.Cwd != "" {
			cwdPath, err := wavebase.ExpandHomeDir(cmdOpts.Cwd)
			if err != nil {
				return nil, err
			}
			cmdOpts.Cwd = cwdPath
		}
	} else if bc.ControllerType == BlockController_Cmd {
		var cmdOptsPtr *shellexec.CommandOptsType
		cmdStr, cmdOptsPtr, err = createCmdStrAndOpts(bc.BlockId, blockMeta, remoteName, connUnion.ShellType, connUnion.ShellPath)
		if err != nil {
			return nil, err
		}
		cmdOpts = *cmdOptsPtr
	} else {
		return nil, fmt.Errorf("unknown controller type %q", bc.ControllerType)
	}
	var shellProc *shellexec.ShellProc
	swapToken := makeSwapToken(logCtx, bc.BlockId, bc.TabId, blockMeta, remoteName, connUnion.ShellType)
	cmdOpts.SwapToken = swapToken
	blocklogger.Debugf(logCtx, "[conndebug] created swaptoken: %s\n", swapToken.Token)
	if connUnion.WshEnabled {
		sockName := wavebase.GetDomainSocketName()
		rpcContext := wshrpc.RpcContext{
			ProcRoute: true,
			SockName:  sockName,
			BlockId:   bc.BlockId,
		}
		jwtStr, err := wshutil.MakeClientJWTToken(rpcContext)
		if err != nil {
			return nil, fmt.Errorf("error making jwt token: %w", err)
		}
		swapToken.RpcContext = &rpcContext
		swapToken.Env[wshutil.WaveJwtTokenVarName] = jwtStr
	}
	cmdOpts.ShellPath = connUnion.ShellPath
	cmdOpts.ShellOpts = getLocalShellOpts(blockMeta)
	cmdOpts.BlockId = bc.BlockId
	shellProc, err = startShellProc(logCtx, rc.TermSize, cmdStr, cmdOpts, remoteName)
	if err != nil {
		return nil, err
	}
	if !bc.adoptStarted(shellProc) {
		return nil, nil
	}
	return shellProc, nil
}

func (bc *ShellController) isDestroyed() bool {
	bc.Lock.Lock()
	defer bc.Lock.Unlock()
	return bc.destroyed
}

// adoptStarted marks a just-started process running, or ends it when its controller was destroyed while it started:
// unregistered, it would run on where no stop reaches it, as a second agent beside the block's next one.
func (bc *ShellController) adoptStarted(shellProc *shellexec.ShellProc) bool {
	if bc.markRunning(shellProc) {
		return true
	}
	log.Printf("block %q: its controller was destroyed while its process started; ending that process\n", bc.BlockId)
	shellProc.Close()
	return false
}

// markRunning records a started process. False, with nothing recorded, on a destroyed controller.
func (bc *ShellController) markRunning(shellProc *shellexec.ShellProc) bool {
	marked := false
	bc.UpdateControllerAndSendUpdate(func() bool {
		if bc.destroyed {
			return false
		}
		bc.ShellProc = shellProc
		bc.ProcStatus = Status_Running
		// a restart's fresh start clears the previous run's exit stamp
		bc.ProcStartTs = time.Now().UnixMilli()
		bc.ProcExitTs = 0
		marked = true
		return true
	})
	return marked
}

// markExited records the end of a process: its exit code and stamp, and, when it ended the block's pre-session agent,
// the exit record a wavesrv restart brings it back from (recordExit leaves out the exits a stop caused).
func (bc *ShellController) markExited(exitCode int) {
	bc.UpdateControllerAndSendUpdate(func() bool {
		if bc.ProcStatus == Status_Running {
			bc.ProcStatus = Status_Done
		}
		bc.ProcExitCode = exitCode
		bc.ProcExitTs = time.Now().UnixMilli()
		return true
	})
	bc.recordExit()
}

// recordExit writes the controller's exit into its block's meta (recordKeptExit), unless the exit is no agent ending on
// its own: a stop (a restart, a sleep, a close) or a controller a restart already replaced, whose late exit would leave a
// record beside the agent that runs now.
func (bc *ShellController) recordExit() {
	var status BlockControllerRuntimeStatus
	var own bool
	bc.WithLock(func() {
		own = !bc.stopRequested && !bc.destroyed
		status = bc.getRuntimeStatus_nolock()
	})
	if own {
		recordKeptExit(bc.BlockId, status)
	}
}

func (bc *ShellController) manageRunningShellProcess(shellProc *shellexec.ShellProc, rc *RunShellOpts, blockMeta waveobj.MetaMapType) error {
	liveToken := markAgentLive(bc.BlockId, blockMeta)
	shellInputCh := make(chan *BlockInputUnion, 32)
	bc.attachInputCh(shellInputCh, rc.TermSize)
	// answers OSC 7501's probe on this process's input, as the first command is typed
	prog := newProgWatch(bc.BlockId, func() {
		bc.WithLock(func() {
			if bc.ShellInputCh != shellInputCh {
				return
			}
			select {
			case shellInputCh <- &BlockInputUnion{InputData: []byte(progstatus.Reply)}:
			default:
				log.Printf("block %s: shell input buffer full, program status probe not answered\n", bc.BlockId)
			}
		})
	})
	var typer *firstCommandTyper
	if bc.ControllerType == BlockController_Shell {
		if firstCmd := takeFirstCommand(bc.BlockId, blockMeta); firstCmd != "" {
			typer = newFirstCommandTyper(firstCommandSettle, firstCommandFallback, func() {
				bc.WithLock(func() {
					// a restart since put another shell on the block: the command was for this one
					if bc.ShellInputCh != shellInputCh {
						return
					}
					select {
					case shellInputCh <- &BlockInputUnion{InputData: []byte(firstCmd + "\r")}:
					default:
						log.Printf("block %s: shell input buffer full, first command not typed\n", bc.BlockId)
					}
				})
			})
		}
	}

	go func() {
		// handles regular output from the pty (goes to the blockfile and xterm)
		defer func() {
			panichandler.PanicHandler("blockcontroller:shellproc-pty-read-loop", recover())
		}()
		defer func() {
			log.Printf("[shellproc] pty-read loop done\n")
			prog.stop()
			if typer != nil {
				typer.stop()
			}
			shellProc.Close()
			bc.WithLock(func() {
				// so no other events are sent
				bc.ShellInputCh = nil
			})
			shellProc.Cmd.Wait()
			exitCode := shellProc.Cmd.ExitCode()
			blockData := bc.getBlockData_noErr()
			if blockData != nil && blockData.Meta.GetString(waveobj.MetaKey_Controller, "") == BlockController_Cmd {
				termMsg := fmt.Sprintf("\r\nprocess finished with exit code = %d\r\n\r\n", exitCode)
				HandleAppendBlockFile(bc.BlockId, wavebase.BlockFile_Term, []byte(termMsg))
			}
			// to stop the inputCh loop
			time.Sleep(100 * time.Millisecond)
			close(shellInputCh) // don't use bc.ShellInputCh (it's nil)
		}()
		buf := make([]byte, 4096)
		for {
			nr, err := shellProc.Cmd.Read(buf)
			if nr > 0 {
				err := HandleAppendBlockFile(bc.BlockId, wavebase.BlockFile_Term, buf[:nr])
				if err != nil {
					log.Printf("error appending to blockfile: %v\n", err)
				}
				prog.output(buf[:nr])
				if typer != nil {
					typer.output(buf[:nr])
				}
			}
			if err == io.EOF {
				break
			}
			if err != nil {
				log.Printf("error reading from shell: %v\n", err)
				break
			}
		}
	}()
	go func() {
		// handles input from the shellInputCh, sent to pty
		// use shellInputCh instead of bc.ShellInputCh (because we want to be attached to *this* ch.  bc.ShellInputCh can be updated)
		defer func() {
			panichandler.PanicHandler("blockcontroller:shellproc-input-loop", recover())
		}()
		for ic := range shellInputCh {
			if len(ic.InputData) > 0 {
				// a failed or short write loses typed input with no other trace (the RPC that queued it has returned)
				if nw, err := shellProc.Cmd.Write(ic.InputData); err != nil || nw < len(ic.InputData) {
					log.Printf("[input] block %s: pty write %d of %d bytes: %v\n", bc.BlockId, nw, len(ic.InputData), err)
				}
			}
			if ic.TermSize != nil {
				updateTermSize(shellProc, bc.BlockId, *ic.TermSize)
			}
		}
	}()
	go func() {
		defer func() {
			panichandler.PanicHandler("blockcontroller:shellproc-wait-loop", recover())
		}()
		// wait for the shell to finish
		var exitCode int
		defer func() {
			bc.markExited(exitCode)
			// after markExited, which publishes the done controller status before it returns: the exit's idle row follows
			// that status on the wire. Started earlier, its goroutine raced markExited, so a window could read the agent
			// idle before it knew the launch had ended and fire "Finished" for a dead launch.
			go emitAgentIdleOnExit(bc.BlockId)
			log.Printf("[shellproc] shell process wait loop done\n")
		}()
		waitErr := shellProc.Cmd.Wait()
		exitCode = shellProc.Cmd.ExitCode()
		shellProc.SetWaitErrorAndSignalDone(waitErr)
		bc.resetTerminalState(context.Background())
		exitSignal := shellProc.Cmd.ExitSignal()
		var baseMsg string
		if bc.ControllerType == BlockController_Shell {
			baseMsg = "shell terminated"
		} else {
			baseMsg = "command exited"
		}
		msg := baseMsg
		if exitSignal != "" {
			msg = fmt.Sprintf("%s (signal %s)", baseMsg, exitSignal)
		} else if exitCode != 0 {
			msg = fmt.Sprintf("%s (exit code %d)", baseMsg, exitCode)
		}
		bc.writeMutedMessageToTerminal("[" + msg + "]")
		var stopped bool
		bc.WithLock(func() { stopped = bc.stopRequested })
		// Windows ending the session killed it, ahead of telling arcterm: a quit's kill, which keeps the block and the
		// marks the next boot restores it from, and fails no run
		sessionEnd := !stopped && sessionEndExit(exitCode)
		if sessionEnd {
			log.Printf("block %s: its process was ended with the Windows session (exit code %#x); kept for the next boot\n", bc.BlockId, exitCode)
		}
		go func() {
			defer func() {
				panichandler.PanicHandler("blockcontroller:settle-exit", recover())
			}()
			if sessionEnd {
				return
			}
			// read before clearAgentLive drops the mark: a crash mid-turn wakes with a nudge to carry on
			inTurn := !stopped && inTurnAtExit(bc.BlockId)
			if crashSettlesFirst(exitCode, stopped) {
				// the live mark stays until the crash is settled (asleep, or closed): a server killed meanwhile, as a
				// machine restart kills it within the close delay, leaves the agent for its next boot to restore
				checkCloseOnExit(bc.BlockId, exitCode, bc, stopped, inTurn)
				clearAgentLive(bc.BlockId, liveToken)
				return
			}
			clearAgentLive(bc.BlockId, liveToken)
			checkCloseOnExit(bc.BlockId, exitCode, bc, stopped, inTurn)
		}()
		// a process stopped on purpose is no worker ending: a Claude account switch's resume restarted a run's lead
		// mid-plan, and its exit failed the run ("lead exited before submitting a plan") while the lead ran on
		if hook := exitHook(); hook != nil && !stopped && !sessionEnd {
			go hook(bc.BlockId, exitCode)
		}
		if hook := serviceExitHook(); hook != nil && !sessionEnd {
			go hook(bc.BlockId, exitCode)
		}
	}()
	return nil
}

func (union *ConnUnion) getRemoteInfoAndShellType(blockMeta waveobj.MetaMapType) error {
	if !union.WshEnabled {
		return nil
	}
	shellPath, err := getLocalShellPath(blockMeta)
	if err != nil {
		return err
	}
	union.ShellPath = shellPath
	union.HomeDir = wavebase.GetHomeDir()
	union.ShellType = shellutil.GetShellTypeFromShellPath(union.ShellPath)
	return nil
}

// idleOnExitEvent returns the retained idle status to publish when an agent-session block exits,
// or nil when the block is not an agent session (no session:agent tab meta). Pure: no I/O.
//
// The event carries the block meta's agent:transcriptpath when it holds one. This event is the block's one retained
// agent:status (Persist: 1), and after a reload the roster seeds each row from that single event alone, with no merge
// of the earlier ones that named the session. Without the path a block that kept its tab after its session (an
// orchestrator lead, cmd:keeponexit) would read as an agent that exited before it started one, the reading
// keptBeforeSession makes from the same meta key. A block with no path (a real pre-session exit) sends none.
func idleOnExitEvent(blockId string, blockMeta, tabMeta waveobj.MetaMapType, ts int64) *wps.WaveEvent {
	agent := tabMeta.GetString("session:agent", "")
	if agent == "" {
		return nil // not an agent session — do not promote a plain terminal to an idle "agent"
	}
	ev := AgentStatusEvent(blockId, baseds.AgentState_Idle, agent, ts)
	data := ev.Data.(baseds.AgentStatusData)
	// marked as an exit, so a reader can tell it from a turn's end: a worker killed mid-turn has stopped, not finished
	data.Hook = baseds.AgentHook_ProcessExit
	data.TranscriptPath = blockMeta.GetString(waveobj.MetaKey_AgentTranscriptPath, "")
	ev.Data = data
	return &ev
}

// AgentOutcomeHook, when set (by pkg/jarvis at init), posts a gone-worker outcome for an exited
// agent worker. Injected to keep blockcontroller free of a jarvis import (jarvis imports blockcontroller).
var AgentOutcomeHook func(blockId string, exitCode int)

// emitAgentIdleOnExit publishes idle for a run/agent worker whose process just exited, so the
// cockpit roster stops showing it as "working" even if the reporter hook never fires. No-op for
// non-agent blocks. Fire-and-forget: the shell-proc wait loop starts it after markExited, so this event follows the
// done controller status (a window that reads the row idle already knows the launch ended). It reads the block as well
// as the tab, for the transcript path the retained event names (idleOnExitEvent); a block it cannot read sends the
// event without one.
func emitAgentIdleOnExit(blockId string) {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	tabId, err := wstore.DBFindTabForBlockId(ctx, blockId)
	if err != nil {
		return // tab already gone: the roster row is gone too, so no stale "working" can persist
	}
	tab, err := wstore.DBMustGet[*waveobj.Tab](ctx, tabId)
	if err != nil {
		return
	}
	var blockMeta waveobj.MetaMapType
	if block, err := wstore.DBGet[*waveobj.Block](ctx, blockId); err == nil && block != nil {
		blockMeta = block.Meta
	}
	if ev := idleOnExitEvent(blockId, blockMeta, tab.Meta, time.Now().UnixMilli()); ev != nil {
		wps.Broker.Publish(*ev)
	}
}

// keptBeforeSession reports whether an exited agent-session block (tab meta session:agent) is kept because its agent
// exited before it ever had a session: the tab stays so Chat can say why it died and offer a restart, and only that
// restart (a forced resync) runs it again. No session is the test main's crash-sleep makes, plus the transcript path
// itself: crashSession reads that path for claude and pi only, and codex, agy and opencode stamp it on their first hook
// while their launch's cmd:args name no session, so a whole session would read as none. cmd:closeonexitforce overrides.
// A block with a session is never kept here: it goes on to crash-sleep and close. Pure: no I/O.
func keptBeforeSession(blockMeta waveobj.MetaMapType, tabMeta waveobj.MetaMapType) bool {
	return !blockMeta.GetBool(waveobj.MetaKey_CmdCloseOnExitForce, false) &&
		tabMeta.GetString(waveobj.MetaKey_SessionAgent, "") != "" &&
		blockMeta.GetString(waveobj.MetaKey_AgentTranscriptPath, "") == "" &&
		crashSession(blockMeta) == ""
}

// recordKeptExit writes an exit the keep rule keeps into its block's meta, so restoreKeptExit can bring it back
// exited after a wavesrv restart. Synchronous, so a Restart right after the exit cannot clear the record before it is
// written.
func recordKeptExit(blockId string, status BlockControllerRuntimeStatus) {
	// a quit kills an agent still starting: the next launch should start it again, not show it exited
	if shuttingDown.Load() {
		return
	}
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil || block == nil || !keptBeforeSession(block.Meta, blockTabMeta(ctx, blockId)) {
		return
	}
	record := waveobj.MetaMapType{
		waveobj.MetaKey_CmdExitTs:   status.ShellProcExitTs,
		waveobj.MetaKey_CmdExitCode: status.ShellProcExitCode,
		waveobj.MetaKey_CmdStartTs:  status.ShellProcStartTs,
	}
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, blockId), record, false); err != nil {
		log.Printf("block %s: recording the kept exit: %v\n", blockId, err)
	}
}

// restoreKeptExit registers a done controller from the exit recordKeptExit wrote, for a block a wavesrv restart left
// without one. False when the block holds no record or the keep rule no longer keeps it.
func restoreKeptExit(ctx context.Context, tabId string, blockId string, controllerName string, connName string, blockMeta waveobj.MetaMapType) bool {
	if !blockMeta.HasKey(waveobj.MetaKey_CmdExitTs) || !keptBeforeSession(blockMeta, blockTabMeta(ctx, blockId)) {
		return false
	}
	sc := MakeShellController(tabId, blockId, controllerName, connName).(*ShellController)
	registerController(blockId, sc)
	sc.UpdateControllerAndSendUpdate(func() bool {
		sc.ProcStatus = Status_Done
		// cmd:exitts marks the record: a clean exit's code 0 may be absent
		sc.ProcExitCode = blockMeta.GetInt(waveobj.MetaKey_CmdExitCode, 0)
		sc.ProcStartTs = int64(blockMeta.GetFloat(waveobj.MetaKey_CmdStartTs, 0))
		sc.ProcExitTs = int64(blockMeta.GetFloat(waveobj.MetaKey_CmdExitTs, 0))
		return true
	})
	return true
}

// clearKeptExit drops an exit record before its block runs again, so a later wavesrv restart relaunches it.
func clearKeptExit(ctx context.Context, blockId string, blockMeta waveobj.MetaMapType) error {
	if !blockMeta.HasKey(waveobj.MetaKey_CmdExitTs) {
		return nil
	}
	drop := waveobj.MetaMapType{waveobj.MetaKey_CmdExitTs: nil, waveobj.MetaKey_CmdExitCode: nil, waveobj.MetaKey_CmdStartTs: nil}
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, blockId), drop, false); err != nil {
		return fmt.Errorf("clearing the kept exit: %w", err)
	}
	return nil
}

// agentShouldCloseOnExit reports whether an exited block should be deleted. Agent-session
// blocks (tab meta session:agent) close on any exit code unless the block opts out with
// cmd:keeponexit, or keptBeforeSession keeps them. Non-agent blocks keep the historical
// opt-in semantics. Pure: no I/O.
func agentShouldCloseOnExit(blockMeta waveobj.MetaMapType, tabMeta waveobj.MetaMapType, exitCode int) bool {
	if keptBeforeSession(blockMeta, tabMeta) {
		return false
	}
	if blockMeta.GetBool(waveobj.MetaKey_CmdCloseOnExitForce, false) {
		return true
	}
	if tabMeta.GetString(waveobj.MetaKey_SessionAgent, "") != "" {
		return !blockMeta.GetBool(waveobj.MetaKey_CmdKeepOnExit, false)
	}
	closeOnExit := blockMeta.GetBool(waveobj.MetaKey_CmdCloseOnExit, false)
	return closeOnExit && exitCode == 0
}

// blockTabMeta is the meta of the tab holding a block, or empty meta when the tab cannot be read.
func blockTabMeta(ctx context.Context, blockId string) waveobj.MetaMapType {
	tabId, err := wstore.DBFindTabForBlockId(ctx, blockId)
	if err != nil {
		return waveobj.MetaMapType{}
	}
	tab, err := wstore.DBMustGet[*waveobj.Tab](ctx, tabId)
	if err != nil {
		return waveobj.MetaMapType{}
	}
	return tab.Meta
}

// stoppedOnPurpose reports whether the controller whose process exited is no longer the block's: a restart replaced
// it (a Resume after a Claude account switch, Enter on an exited terminal) or the block's close removed it. Either way
// the exit is not the agent ending, so the block stays.
func stoppedOnPurpose(blockId string, exited Controller) bool {
	return getController(blockId) != exited
}

// checkCloseOnExit closes a block whose process exited when its meta says so. stopped is an exit Stop asked for;
// inTurn is whether the agent was mid-turn when it exited. A tracked agent that crashed (any other non-zero exit) is put
// to sleep on its session instead (sleepCrashed), so its row stays for a Wake.
func checkCloseOnExit(blockId string, exitCode int, exited Controller, stopped, inTurn bool) {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	blockData, err := wstore.DBMustGet[*waveobj.Block](ctx, blockId)
	if err != nil {
		log.Printf("error getting block data: %v\n", err)
		return
	}
	if !agentShouldCloseOnExit(blockData.Meta, blockTabMeta(ctx, blockId), exitCode) {
		return
	}
	delayMs := blockData.Meta.GetFloat(waveobj.MetaKey_CmdCloseOnExitDelay, 2000)
	if delayMs < 0 {
		delayMs = 0
	}
	time.Sleep(time.Duration(delayMs) * time.Millisecond)
	if stoppedOnPurpose(blockId, exited) {
		return
	}
	// a quit's kills are the next boot's to restore (agent:live stays), and a forced close means close
	if !stopped && !shuttingDown.Load() && !blockData.Meta.GetBool(waveobj.MetaKey_CmdCloseOnExitForce, false) {
		// read again: the delay is long enough for a sleep or a close to have changed the block
		if block, err := wstore.DBGet[*waveobj.Block](context.Background(), blockId); err == nil && block != nil &&
			sleepCrashed(blockId, block.Meta, exitCode, inTurn) {
			return
		}
	}
	rpcClient := wshclient.GetBareRpcClient()
	err = wshclient.DeleteBlockCommand(rpcClient, wshrpc.CommandDeleteBlockData{BlockId: blockId}, nil)
	if err != nil {
		log.Printf("error deleting block data (close on exit): %v\n", err)
	}
}

func getLocalShellPath(blockMeta waveobj.MetaMapType) (string, error) {
	shellPath := blockMeta.GetString(waveobj.MetaKey_TermLocalShellPath, "")
	if shellPath != "" {
		return shellPath, nil
	}

	connName := blockMeta.GetString(waveobj.MetaKey_Connection, "")
	if strings.HasPrefix(connName, "local:") {
		variant := strings.TrimPrefix(connName, "local:")
		if variant == LocalConnVariant_GitBash {
			if runtime.GOOS != "windows" {
				return "", fmt.Errorf("connection \"local:gitbash\" is only supported on Windows")
			}
			fullConfig := wconfig.GetWatcher().GetFullConfig()
			gitBashPath := shellutil.FindGitBash(&fullConfig, false)
			if gitBashPath == "" {
				return "", fmt.Errorf("connection \"local:gitbash\": git bash not found on this system, please install Git for Windows or set term:localshellpath to specify the git bash location")
			}
			return gitBashPath, nil
		}
		return "", fmt.Errorf("unsupported local connection type: %q", connName)
	}

	settings := wconfig.GetWatcher().GetFullConfig().Settings
	if settings.TermLocalShellPath != "" {
		return settings.TermLocalShellPath, nil
	}
	return shellutil.DetectLocalShellPath(), nil
}

func getLocalShellOpts(blockMeta waveobj.MetaMapType) []string {
	if blockMeta.HasKey(waveobj.MetaKey_TermLocalShellOpts) {
		opts := blockMeta.GetStringList(waveobj.MetaKey_TermLocalShellOpts)
		return append([]string{}, opts...)
	}
	settings := wconfig.GetWatcher().GetFullConfig().Settings
	if len(settings.TermLocalShellOpts) > 0 {
		return append([]string{}, settings.TermLocalShellOpts...)
	}
	return nil
}

// for "cmd" type blocks
// quoteCmdArg quotes a single cmd:args value for the shell that will actually run the command.
// createCmdStrAndOpts's output is handed to `<shell> -c <cmdStr>`, so the quoting must match that
// shell: POSIX single-quote escaping corrupts args under PowerShell (an apostrophe splits the arg),
// so dispatch on the resolved shell type.
func quoteCmdArg(arg string, shellType string, shellPath string) string {
	switch shellType {
	case shellutil.ShellType_pwsh:
		if shellutil.IsWindowsPowerShell(shellPath) {
			return shellutil.HardQuoteWindowsPowerShellArg(arg)
		}
		return shellutil.HardQuotePowerShell(arg)
	case shellutil.ShellType_fish:
		return shellutil.HardQuoteFish(arg)
	default:
		return utilfn.ShellQuote(arg, false, -1)
	}
}

func createCmdStrAndOpts(blockId string, blockMeta waveobj.MetaMapType, connName string, shellType string, shellPath string) (string, *shellexec.CommandOptsType, error) {
	var cmdStr string
	var cmdOpts shellexec.CommandOptsType
	cmdStr = blockMeta.GetString(waveobj.MetaKey_Cmd, "")
	if cmdStr == "" {
		return "", nil, fmt.Errorf("missing cmd in block meta")
	}
	cmdOpts.Cwd = blockMeta.GetString(waveobj.MetaKey_CmdCwd, "")
	if cmdOpts.Cwd != "" {
		cwdPath, err := wavebase.ExpandHomeDir(cmdOpts.Cwd)
		if err != nil {
			return "", nil, err
		}
		cmdOpts.Cwd = cwdPath
	}
	useShell := blockMeta.GetBool(waveobj.MetaKey_CmdShell, true)
	if !useShell {
		if strings.Contains(cmdStr, " ") {
			return "", nil, fmt.Errorf("cmd should not have spaces if cmd:shell is false (use cmd:args)")
		}
		cmdArgs := restoreStartArgs(blockId, blockMeta, blockMeta.GetStringList(waveobj.MetaKey_CmdArgs))
		// the words as they are too, so a program that is an .exe can start without the shell (shellexec.directProgram)
		cmdOpts.Argv = append([]string{cmdStr}, cmdArgs...)
		// shell escape the args for the target shell
		for _, arg := range cmdArgs {
			cmdStr = cmdStr + " " + quoteCmdArg(arg, shellType, shellPath)
		}
	}
	cmdOpts.ForceJwt = blockMeta.GetBool(waveobj.MetaKey_CmdJwt, false)
	cmdOpts.LowPriority = blockMeta.GetBool(waveobj.MetaKey_CmdLowPriority, false)
	return cmdStr, &cmdOpts, nil
}

func (bc *ShellController) getBlockData_noErr() *waveobj.Block {
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	blockData, err := wstore.DBGet[*waveobj.Block](ctx, bc.BlockId)
	if err != nil {
		log.Printf("error getting block data (getBlockData_noErr): %v\n", err)
		return nil
	}
	return blockData
}

func resolveEnvMap(blockId string, blockMeta waveobj.MetaMapType, connName string) (map[string]string, error) {
	rtn := make(map[string]string)
	config := wconfig.GetWatcher().GetFullConfig()
	connKeywords := config.Connections[connName]
	ckEnv := connKeywords.CmdEnv
	for k, v := range ckEnv {
		rtn[k] = v
	}
	ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelFn()
	_, envFileData, err := filestore.WFS.ReadFile(ctx, blockId, wavebase.BlockFile_Env)
	if err == fs.ErrNotExist {
		err = nil
	}
	if err != nil {
		return nil, fmt.Errorf("error reading command env file: %w", err)
	}
	if len(envFileData) > 0 {
		envMap := envutil.EnvToMap(string(envFileData))
		for k, v := range envMap {
			rtn[k] = v
		}
	}
	cmdEnv := blockMeta.GetStringMap(waveobj.MetaKey_CmdEnv, true)
	for k, v := range cmdEnv {
		if v == waveobj.MetaMap_DeleteSentinel {
			delete(rtn, k)
			continue
		}
		rtn[k] = v
	}
	connEnv := blockMeta.GetConnectionOverride(connName).GetStringMap(waveobj.MetaKey_CmdEnv, true)
	for k, v := range connEnv {
		if v == waveobj.MetaMap_DeleteSentinel {
			delete(rtn, k)
			continue
		}
		rtn[k] = v
	}
	return rtn, nil
}

func getCustomInitScriptKeyCascade(shellType string) []string {
	if shellType == "bash" {
		return []string{waveobj.MetaKey_CmdInitScriptBash, waveobj.MetaKey_CmdInitScriptSh, waveobj.MetaKey_CmdInitScript}
	}
	if shellType == "zsh" {
		return []string{waveobj.MetaKey_CmdInitScriptZsh, waveobj.MetaKey_CmdInitScriptSh, waveobj.MetaKey_CmdInitScript}
	}
	if shellType == "pwsh" {
		return []string{waveobj.MetaKey_CmdInitScriptPwsh, waveobj.MetaKey_CmdInitScript}
	}
	if shellType == "fish" {
		return []string{waveobj.MetaKey_CmdInitScriptFish, waveobj.MetaKey_CmdInitScript}
	}
	return []string{waveobj.MetaKey_CmdInitScript}
}

func getCustomInitScript(logCtx context.Context, meta waveobj.MetaMapType, connName string, shellType string) string {
	initScriptVal, metaKeyName := getCustomInitScriptValue(meta, connName, shellType)
	if initScriptVal == "" {
		return ""
	}
	if !fileutil.IsInitScriptPath(initScriptVal) {
		blocklogger.Infof(logCtx, "[conndebug] inline initScript (size=%d) found in meta key: %s\n", len(initScriptVal), metaKeyName)
		return initScriptVal
	}
	blocklogger.Infof(logCtx, "[conndebug] initScript detected as a file %q from meta key: %s\n", initScriptVal, metaKeyName)
	initScriptVal, err := wavebase.ExpandHomeDir(initScriptVal)
	if err != nil {
		blocklogger.Infof(logCtx, "[conndebug] cannot expand home dir in Wave initscript file: %v\n", err)
		return fmt.Sprintf("echo \"cannot expand home dir in Wave initscript file, from key %s\";\n", metaKeyName)
	}
	fileData, err := os.ReadFile(initScriptVal)
	if err != nil {
		blocklogger.Infof(logCtx, "[conndebug] cannot open Wave initscript file: %v\n", err)
		return fmt.Sprintf("echo \"cannot open Wave initscript file, from key %s\";\n", metaKeyName)
	}
	if len(fileData) > MaxInitScriptSize {
		blocklogger.Infof(logCtx, "[conndebug] initscript file too large, size=%d, max=%d\n", len(fileData), MaxInitScriptSize)
		return fmt.Sprintf("echo \"initscript file too large, from key %s\";\n", metaKeyName)
	}
	if utilfn.HasBinaryData(fileData) {
		blocklogger.Infof(logCtx, "[conndebug] initscript file contains binary data\n")
		return fmt.Sprintf("echo \"initscript file contains binary data, from key %s\";\n", metaKeyName)
	}
	blocklogger.Infof(logCtx, "[conndebug] initscript file read successfully, size=%d\n", len(fileData))
	return string(fileData)
}

// returns (value, metakey)
func getCustomInitScriptValue(meta waveobj.MetaMapType, connName string, shellType string) (string, string) {
	keys := getCustomInitScriptKeyCascade(shellType)
	connMeta := meta.GetConnectionOverride(connName)
	if connMeta != nil {
		for _, key := range keys {
			if connMeta.HasKey(key) {
				return connMeta.GetString(key, ""), "blockmeta/[" + connName + "]/" + key
			}
		}
	}
	for _, key := range keys {
		if meta.HasKey(key) {
			return meta.GetString(key, ""), "blockmeta/" + key
		}
	}
	fullConfig := wconfig.GetWatcher().GetFullConfig()
	connKeywords := fullConfig.Connections[connName]
	connKeywordsMap := make(map[string]any)
	err := utilfn.ReUnmarshal(&connKeywordsMap, connKeywords)
	if err != nil {
		log.Printf("error re-unmarshalling connKeywords: %v\n", err)
		return "", ""
	}
	ckMeta := waveobj.MetaMapType(connKeywordsMap)
	for _, key := range keys {
		if ckMeta.HasKey(key) {
			return ckMeta.GetString(key, ""), "connections.json/" + connName + "/" + key
		}
	}
	return "", ""
}

// persistTermSize is a var so tests can record a kept size without a store.
var persistTermSize = setTermSizeInDB

func updateTermSize(shellProc *shellexec.ShellProc, blockId string, termSize waveobj.TermSize) {
	err := persistTermSize(blockId, termSize)
	if err != nil {
		log.Printf("error setting pty size: %v\n", err)
	}
	err = shellProc.Cmd.SetSize(termSize.Rows, termSize.Cols)
	if err != nil {
		log.Printf("error setting pty size: %v\n", err)
	}
}

func setTermSizeInDB(blockId string, termSize waveobj.TermSize) error {
	ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelFn()
	ctx = waveobj.ContextWithUpdates(ctx)
	bdata, err := wstore.DBMustGet[*waveobj.Block](ctx, blockId)
	if err != nil {
		return fmt.Errorf("error getting block data: %v", err)
	}
	if bdata.RuntimeOpts == nil {
		bdata.RuntimeOpts = &waveobj.RuntimeOpts{}
	}
	bdata.RuntimeOpts.TermSize = termSize
	err = wstore.DBUpdate(ctx, bdata)
	if err != nil {
		return fmt.Errorf("error updating block data: %v", err)
	}
	updates := waveobj.ContextGetUpdatesRtn(ctx)
	wps.Broker.SendUpdateEvents(updates)
	return nil
}
