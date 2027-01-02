// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"runtime"
	"sync"
	"time"

	"github.com/joho/godotenv"
	"github.com/shirou/gopsutil/v4/mem"
	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/authkey"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/blocklogger"
	"github.com/wavetermdev/waveterm/pkg/claudeaccount"
	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/filestore"
	"github.com/wavetermdev/waveterm/pkg/gitexec"
	"github.com/wavetermdev/waveterm/pkg/harnessupdate"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jarvisvolunteer"
	"github.com/wavetermdev/waveterm/pkg/jobmeter"
	"github.com/wavetermdev/waveterm/pkg/jobpeaks"
	"github.com/wavetermdev/waveterm/pkg/jobqueue"
	"github.com/wavetermdev/waveterm/pkg/memgate"
	"github.com/wavetermdev/waveterm/pkg/memhygiene"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/projectactivity"
	"github.com/wavetermdev/waveterm/pkg/remote/fileshare/wshfs"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
	"github.com/wavetermdev/waveterm/pkg/runpause"
	"github.com/wavetermdev/waveterm/pkg/runprune"
	"github.com/wavetermdev/waveterm/pkg/runregulator"
	"github.com/wavetermdev/waveterm/pkg/secretstore"
	"github.com/wavetermdev/waveterm/pkg/service"
	"github.com/wavetermdev/waveterm/pkg/services"
	"github.com/wavetermdev/waveterm/pkg/sessionarchive"
	"github.com/wavetermdev/waveterm/pkg/sessiontrash"
	"github.com/wavetermdev/waveterm/pkg/sleepwatch"
	"github.com/wavetermdev/waveterm/pkg/stablewsh"
	"github.com/wavetermdev/waveterm/pkg/telebot"
	"github.com/wavetermdev/waveterm/pkg/util/envutil"
	"github.com/wavetermdev/waveterm/pkg/util/jobobject"
	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/util/sigutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wavevault"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/web"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshremote"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshserver"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
	"github.com/wavetermdev/waveterm/pkg/wstore"
	"github.com/wavetermdev/waveterm/pkg/xmastree"

	"net/http"
	_ "net/http/pprof"
)

// these are set at build time
var WaveVersion = "0.0.0"
var BuildTime = "0"

const TempAttachmentSweepInterval = 4 * time.Hour

var shutdownOnce sync.Once
var initConfigWatcher = wconfig.InitWatcher

// snapshotBootSkips names the boot-time calls a snapshot store (scripts/cdp/snapshot-dev.mjs) leaves out. The store is a
// copy of the user's packaged one, holding live runs, agents and a vault remote that belong to the packaged app, so a
// call that writes outside the copy, starts a process or talks to a remote stays off. Each name is the call as main
// writes it, and each call site asks snapshotSkips(name): a name that is listed but never asked, or asked but not
// listed, is caught by TestSnapshotSkipNamesMatchTheirCallSites. A boot call not here runs in a snapshot too; the ones a
// reviewer might wonder about are listed in docs/reference/surface-review.md.
var snapshotBootSkips = []string{
	"retryCleanupDebtAtStartup",
	"runTelebot",
	"xmastree.EnableVaultSync",
	"wavevault.StartSyncLoop",
	"harnessupdate.StartLoop",
	"sessiontrash.StartPurgeLoop",
	"sessionarchive.StartSweepLoop",
	"wshserver.StartSessionIdeasLoop",
	"wshserver.StartStorage",
	"wshserver.SweepCanvasFeedback",
	"orchestrate.SweepWorktreeRoot",
	"orchestrate.MarkInterruptedRuns",
	"orchestrate.ResumeInterruptedLeads",
	"runpause.ResumeAtBoot",
	"wshserver.ResumeBrainstormSessions",
	"orchestrate.StartWatchdog",
	"runregulator.Start",
	"services.Init",
	"wshserver.StartAgentSleepLoop",
	"jarvisvolunteer.StartLooseEndSweep",
	"memhygiene.StartSweep",
	"wshserver.StartCouncilRunner",
	"wshserver.StartPairManager",
	"wshserver.StartRunQueue",
	"wshserver.SyncHarnessAtBoot",
	"wshserver.StartStudySchedule",
	"wshserver.StartDumeLoop",
	"remotemode.Restore",
	"peer.Restore",
}

// snapshotSkips is whether the boot call name stays off: only in a snapshot store, and only for a name in
// snapshotBootSkips.
func snapshotSkips(name string) bool {
	return wavebase.IsSnapshot() && slices.Contains(snapshotBootSkips, name)
}

func init() {
	envFilePath := os.Getenv("WAVETERM_ENVFILE")
	if envFilePath != "" {
		log.Printf("applying env file: %s\n", envFilePath)
		_ = godotenv.Load(envFilePath)
	}
}

func doShutdown(reason string) {
	shutdownOnce.Do(func() {
		log.Printf("shutting down: %s\n", reason)
		ctx, cancelFn := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancelFn()
		blockcontroller.MarkShuttingDown()
		go blockcontroller.StopAllBlockControllersForShutdown()
		jobobject.KillKeptJobs() // a job holding a kept app (Docker Desktop) no longer kills its tree when this process exits
		// TODO deal with flush in progress
		clearTempFiles()
		filestore.WFS.FlushCache(ctx)
		watcher, err := wconfig.InitWatcher()
		if err == nil {
			watcher.Close()
		}
		time.Sleep(500 * time.Millisecond)
		log.Printf("shutdown complete\n")
		os.Exit(0)
	})
}

// watch stdin, kill server if stdin is closed
func stdinReadWatch() {
	defer func() {
		panichandler.PanicHandler("stdinReadWatch", recover())
	}()
	buf := make([]byte, 1024)
	for {
		_, err := os.Stdin.Read(buf)
		if err != nil {
			doShutdown(fmt.Sprintf("stdin closed/error (%v)", err))
			break
		}
	}
}

func startConfigWatcher() error {
	watcher, err := initConfigWatcher()
	if err != nil {
		return fmt.Errorf("initializing config watcher: %w", err)
	}
	watcher.Start()
	return nil
}

// devEndpoint is the address of a fake server a CDP scenario answers on, read from envVar. Only the test harnesses'
// dev app (ARC_DEV_NO_GLOBAL_INSTALL) reads it: a packaged build never does, so a stray variable cannot send an ask,
// a bot token or a Claude token anywhere but where it belongs. what names the endpoint in the log line.
func devEndpoint(envVar, what string) string {
	if !wavebase.NoGlobalInstall() {
		return ""
	}
	u := os.Getenv(envVar)
	if u != "" {
		log.Printf("%s is %s (%s)\n", what, u, envVar)
	}
	return u
}

// startTelebot builds the Telegram bot (pkg/telebot): it sends a pending ask to the paired chat and delivers the
// answer a tap or a reply gives, through the same agentask.DeliverAnswer the cockpit uses. It idles until
// telegram:enabled is on and a token is stored, and then connects only inside the time telegram:mode allows and while
// a question is open; ConfigHook and SetSecretsCommand poke it when either changes.
// Built before ConfigHook is set, so the hook never sees telebot.Default change; runTelebot starts it.
func startTelebot() {
	telebot.Default = telebot.New(telebot.Deps{
		Pending: func(ctx context.Context) map[string]agentask.PendingAsk {
			p, err := jarvis.LivePendingAsks(ctx)
			if err != nil {
				return nil
			}
			return p
		},
		Deliver: agentask.DeliverAnswer,
		Who: func(ctx context.Context, oref string) string {
			ch, _, source := jarvis.ResolveAskOwner(ctx, jarvis.ChannelOwnerORef(ctx, oref))
			if source == "" { // a standalone agent: no channel dispatched it
				source = "agent"
			}
			if ch != nil && ch.Name != "" {
				return source + " · " + ch.Name
			}
			return source
		},
		Settings: func() telebot.Settings {
			s := wconfig.GetWatcher().GetFullConfig().Settings
			id, _ := strconv.ParseInt(s.TelegramChatID, 10, 64)
			when, err := telebot.NewWhen(s.TelegramMode, s.TelegramSchedule, s.TelegramOnUntil)
			if err != nil {
				logBadTelegramSchedule(err)
			}
			return telebot.Settings{Enabled: s.TelegramEnabled != nil && *s.TelegramEnabled, ChatID: id, When: when}
		},
		Token: func() string {
			v, ok, err := secretstore.GetSecret(telebot.TokenSecretName)
			if err != nil || !ok {
				return ""
			}
			return v
		},
		SavePair: func(chatID int64, name string) error {
			return wconfig.SetBaseConfigValue(waveobj.MetaMapType{
				"telegram:chatid": strconv.FormatInt(chatID, 10), "telegram:chatname": name,
			})
		},
		APIBase: devEndpoint("ARC_TELEGRAM_API_BASE", "telegram: Bot API base"),
		Tick:    2 * time.Second,
	})
}

var (
	badTelegramScheduleMu  sync.Mutex
	badTelegramScheduleErr string
)

// logBadTelegramSchedule logs a telegram:schedule that does not parse once per value: the settings are read on every
// tick, and the bot reads the bad one as office hours.
func logBadTelegramSchedule(err error) {
	badTelegramScheduleMu.Lock()
	defer badTelegramScheduleMu.Unlock()
	if msg := err.Error(); msg != badTelegramScheduleErr {
		badTelegramScheduleErr = msg
		log.Printf("telegram: %v; reading it as office hours\n", err)
	}
}

// runTelebot starts the bot's loop. Its first pass reads telegram:* from the config, so it runs after the config
// watcher has loaded it.
func runTelebot() {
	go func() {
		defer func() {
			panichandler.PanicHandler("telebot.Run", recover())
		}()
		telebot.Default.Run(context.Background())
	}()
}

// sweeps stale channel-composer attachment temp dirs, canvas feedback pictures, final-stage screenshots, finished
// runs' worktree leftovers and the output of terminals idle for a month. First iteration runs
// immediately (startup sweep of files left by prior sessions), then periodically for very long-running sessions.
func tempAttachmentCleanupLoop() {
	defer func() {
		panichandler.PanicHandler("tempAttachmentCleanupLoop", recover())
	}()
	for {
		wshserver.SweepTempAttachments()
		if !snapshotSkips("wshserver.SweepCanvasFeedback") { // deletes inside the registered projects' real checkouts
			wshserver.SweepCanvasFeedback()
		}
		orchestrate.SweepFinalShots(time.Now())
		if !snapshotSkips("orchestrate.SweepWorktreeRoot") { // the worktrees under it belong to the packaged app's runs
			orchestrate.SweepWorktreeRoot(context.Background())
		}
		blockcontroller.SweepIdleTerminalOutput()
		time.Sleep(TempAttachmentSweepInterval)
	}
}

// retryCleanupDebtAtStartup sweeps worktree-cleanup debt left by a previous process (interrupted
// or failed merges/cancels) through the same idempotent helper the merge path uses, so an old
// locked worktree cannot strand a merged task forever. Best effort: a still-stuck tree stays on
// the dag as debt (digest attention) until the next startup or retry — startup never fails over
// cleanup, and the sweep never re-runs content integration.
func retryCleanupDebtAtStartup() {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	groups, err := wstore.GetDagsWithPendingCleanup(ctx)
	if err != nil {
		log.Printf("error loading cleanup debt at startup: %v\n", err)
		return
	}
	for _, g := range groups {
		// records and logs its own results
		orchestrate.RetryCleanupDebt(ctx, g.OID)
	}
}

// recoverRunsAtBoot settles what the last server left of the runs, in the order each step needs, then starts the
// watchdog and the RAM regulator, and once the listeners are up (listening closes) the run queue. It runs beside the
// rest of the startup, not before WAVESRV-ESTART: its steps scan the store, 600 ms of the 807 to listening on
// 2026-11-30, and the cockpit's first frame waits on that line. Meanwhile a run the last server left executing can
// read executing for a moment; each step publishes the runs it changes, so the cockpit catches up.
func recoverRunsAtBoot(listening <-chan struct{}) {
	defer func() {
		panichandler.PanicHandler("recoverRunsAtBoot", recover())
	}()
	ctx := context.Background()
	steps := newStartupSteps(time.Now)
	if !snapshotSkips("retryCleanupDebtAtStartup") {
		retryCleanupDebtAtStartup()
	}
	steps.mark("cleanupdebt")
	// a snapshot store's runs are the packaged app's: a resume would start workers and leads in real checkouts, and the
	// watchdog and regulator would advance, merge and pause them
	if !snapshotSkips("orchestrate.MarkInterruptedRuns") {
		orchestrate.MarkInterruptedRuns(ctx) // no worker survives a restart; the previous wavesrv's non-dag runs would otherwise read executing forever
	}
	steps.mark("interruptedruns")
	if !snapshotSkips("orchestrate.ResumeInterruptedLeads") {
		orchestrate.ResumeInterruptedLeads(ctx) // nor does a dag run's lead, and unlike its workers nothing else restarts it
	}
	steps.mark("resumeleads")
	if !snapshotSkips("runpause.ResumeAtBoot") {
		runpause.ResumeAtBoot(ctx) // a paused run resumes unless memory is already tight, then it stays paused for the regulator; before StartWatchdog, whose first tick is immediate
	}
	steps.mark("runpause")
	if !snapshotSkips("wshserver.ResumeBrainstormSessions") {
		wshserver.ResumeBrainstormSessions(ctx) // a brainstorm's builder check or judge was watched by a goroutine the restart ended
	}
	steps.mark("brainstorm")
	if !snapshotSkips("orchestrate.StartWatchdog") {
		orchestrate.StartWatchdog(ctx) // dag advance + stall detection tick
	}
	if !snapshotSkips("runregulator.Start") {
		runregulator.Start(ctx) // RAM regulator: pauses a run when memory stays tight, resumes it when memory is free again; after the watchdog
	}
	steps.mark("watchdog")
	log.Print(steps.format("run recovery: %d ms, beside the startup"))
	<-listening
	// last: its first evaluation can start a run, which spawns workers that dial back into the listeners, and reads
	// settings, so it waits for the config watcher, the block controller and the recovery above too
	if !snapshotSkips("wshserver.StartRunQueue") {
		wshserver.StartRunQueue(ctx)
	}
}

// publishNotice raises a backend notice (vault sync, a harness update) through the same event NotifyCommand publishes.
func publishNotice(title, message, level string) {
	wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_Notify, Data: wshrpc.NotifyCommandData{Title: title, Message: message, Level: level}})
}

// harnessUpdateCheckEnabled reads harness:updatecheck at each check, so turning it off in Settings takes effect without
// a restart; unset is on.
func harnessUpdateCheckEnabled() bool {
	v := wconfig.GetWatcher().GetFullConfig().Settings.HarnessUpdateCheck
	return v == nil || *v
}

// startStableWshWatch keeps the ~/.arc/bin/wsh every agent hook runs from this app's own wsh: on a Mac, macOS can
// start killing that one file mid-session, and the hooks would fail until the next launch's install-agent-hooks. A dev
// app that leaves the global hooks alone leaves this copy alone too.
func startStableWshWatch() {
	if wavebase.NoGlobalInstall() {
		return
	}
	src, err := shellutil.GetLocalWshBinaryPath(wavebase.WaveVersion, runtime.GOOS, runtime.GOARCH)
	if err != nil {
		log.Printf("stablewsh: no wsh to heal the hooks' copy from: %v\n", err)
		return
	}
	stablewsh.StartWatch(context.Background(), src, stablewsh.Path(wavebase.GetHomeDir()))
}

// startJobQueue builds the heavy-job queue every agent's shell hook and every engine run waits in, and publishes
// its state to the cockpit. The slot count, the mode and the pause are read on each evaluation, so a jobs:* change
// takes hold at the next one (ConfigHook pokes it), and a pause ends by itself at the next Tick past it. On macOS the
// memory pressure decides instead of the free RAM, which there leaves out the compressor and swap.
func startJobQueue() {
	jobqueue.Default = jobqueue.New(jobqueue.Config{
		Slots: func() int { return jobqueue.ClampSlots(wconfig.GetWatcher().GetFullConfig().Settings.JobsSlots) },
		Mode:  func() string { return wconfig.GetWatcher().GetFullConfig().Settings.JobsMode },
		PausedUntil: func() time.Time {
			if ms := wconfig.GetWatcher().GetFullConfig().Settings.JobsPauseUntil; ms != nil && *ms > 0 {
				return time.UnixMilli(*ms)
			}
			return time.Time{}
		},
		Held:     func() bool { return wconfig.GetWatcher().GetFullConfig().Settings.JobsHold },
		Pressure: jobqueue.ReadPressure,
		Available: func(ctx context.Context) (uint64, error) {
			vm, err := mem.VirtualMemoryWithContext(ctx)
			if err != nil {
				return 0, err
			}
			return vm.Available, nil
		},
		OnChange: func(s jobqueue.Snapshot) {
			wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_JobQueue, Data: wshserver.JobQueueData(s)})
		},
		Outside: wshserver.JobQueueOutside,
	})
	go func() {
		defer func() {
			panichandler.PanicHandler("jobqueue.Run", recover())
		}()
		jobqueue.Default.Run(context.Background())
	}()
}

// startJobPeaks opens the store of the RAM peaks wavesrv measured for each heavy command (jobpeaks.json in the data dir)
// and starts the meter that fills it: the queue then admits a command on what its last runs took, and queues an unknown
// one that turned out heavy. Only a wavesrv that installs the global hooks writes ~/.arc/jobslot-learned.json, which wsh
// reads to know which unknown commands take a slot: a dev app keeps what it learns to its own data dir, so the file does
// not flip between two wavesrvs.
func startJobPeaks() {
	learnedPath := ""
	if !wavebase.NoGlobalInstall() {
		learnedPath = memgate.LearnedPath(wavebase.GetHomeDir())
	}
	jobpeaks.Default = jobpeaks.Open(filepath.Join(wavebase.GetWaveDataDir(), "jobpeaks.json"), learnedPath, time.Now)
	// the RAM caps a measured figure (jobpeaks.RAMShare); with no reading nothing is capped
	if vm, err := mem.VirtualMemory(); err == nil {
		jobpeaks.Default.SetRAM(vm.Total)
	} else {
		log.Printf("jobpeaks: reading the RAM: %v", err)
	}
	go func() {
		defer func() {
			panichandler.PanicHandler("jobmeter.Run", recover())
		}()
		jobmeter.Run(context.Background(), wshserver.JobMeterConfig())
	}()
}

func createMainWshClient() {
	rpc := wshserver.GetMainRpcClient()
	wshutil.DomainLinkClosedHook = rpc.CancelRequestsForLink // a dead wsh's streams end with it (a held job slot)
	wshutil.DefaultRouter.RegisterTrustedLeaf(rpc, wshutil.DefaultRoute)
	wps.Broker.SetClient(wshutil.DefaultRouter)
	localInitialEnv := envutil.PruneInitialEnv(envutil.SliceToMap(os.Environ()))
	sockName := wavebase.GetDomainSocketName()
	remoteImpl := wshremote.MakeRemoteRpcServerImpl(nil, wshutil.DefaultRouter, wshclient.GetBareRpcClient(), true, localInitialEnv, sockName)
	localConnWsh := wshutil.MakeWshRpc(wshrpc.RpcContext{Conn: wshrpc.LocalConnName}, remoteImpl, "conn:local")
	wshutil.DefaultRouter.RegisterTrustedLeaf(localConnWsh, wshutil.MakeConnectionRouteId(wshrpc.LocalConnName))
	wshfs.RpcClient = localConnWsh
	wshfs.RpcClientRouteId = wshutil.MakeConnectionRouteId(wshrpc.LocalConnName)
}

func grabAndRemoveEnvVars() error {
	err := authkey.SetAuthKeyFromEnv()
	if err != nil {
		return fmt.Errorf("setting auth key: %v", err)
	}
	err = wavebase.CacheAndRemoveEnvVars()
	if err != nil {
		return err
	}
	// before the config hook's first ApplyEnv, so Default can put back what wavesrv was started with
	claudeaccount.CaptureInherited()
	// after CacheAndRemoveEnvVars, which fills the NoGlobalInstall cache the helper reads
	if u := devEndpoint("ARC_CLAUDE_TOKEN_CHECK_URL", "claude account: token check endpoint"); u != "" {
		claudeaccount.SetCheckEndpoint(u)
	}

	// Remove WAVETERM env vars that leak from prod => dev
	os.Unsetenv("WAVETERM_CLIENTID")
	os.Unsetenv("WAVETERM_WORKSPACEID")
	os.Unsetenv("WAVETERM_TABID")
	os.Unsetenv("WAVETERM_BLOCKID")
	os.Unsetenv("WAVETERM_CONN")
	os.Unsetenv("WAVETERM_JWT")
	os.Unsetenv("WAVETERM_VERSION")

	return nil
}

// clearTempFiles' failure ends startup, like EnsureInitialData's: at 2 s a loaded machine could outlast it (the
// rolled-back transaction fails its commit) and wavesrv did not start. 10 s outlasts sqlite's 5 s busy timeout and
// stays under the shell's 15 s wait for wavesrv's endpoints.
const clearTempFilesTimeout = 10 * time.Second

func clearTempFiles() error {
	ctx, cancelFn := context.WithTimeout(context.Background(), clearTempFilesTimeout)
	defer cancelFn()
	client, err := wstore.DBGetSingleton[*waveobj.Client](ctx)
	if err != nil {
		return fmt.Errorf("error getting client: %v", err)
	}
	filestore.WFS.DeleteZone(ctx, client.TempOID)
	return nil
}

func maybeStartPprofServer() {
	settings := wconfig.GetWatcher().GetFullConfig().Settings
	if settings.DebugPprofMemProfileRate != nil {
		runtime.MemProfileRate = *settings.DebugPprofMemProfileRate
		log.Printf("set runtime.MemProfileRate to %d\n", runtime.MemProfileRate)
	}
	if settings.DebugPprofPort == nil {
		return
	}
	pprofPort := *settings.DebugPprofPort
	if pprofPort < 1 || pprofPort > 65535 {
		log.Printf("[error] debug:pprofport must be between 1 and 65535, got %d\n", pprofPort)
		return
	}
	go func() {
		addr := fmt.Sprintf("localhost:%d", pprofPort)
		log.Printf("starting pprof server on %s\n", addr)
		if err := http.ListenAndServe(addr, nil); err != nil {
			log.Printf("[error] pprof server failed: %v\n", err)
		}
	}()
}

func main() {
	boot := newStartupSteps(time.Now)
	log.SetFlags(0) // disable timestamp since the tauri host's applog already timestamps each stderr line
	log.SetPrefix("[wavesrv] ")
	wavebase.WaveVersion = WaveVersion
	wavebase.BuildTime = BuildTime
	wshutil.DefaultRouter = wshutil.NewWshRouter()
	wshutil.DefaultRouter.SetAsRootRouter()
	// a ref read that only shows its answer (the cards, the rail, the Verify tile) takes one read this long before
	// instead of starting git again (pkg/gitexec)
	gitexec.SetReuseWindow(3 * time.Second)

	err := grabAndRemoveEnvVars()
	if err != nil {
		log.Printf("[error] %v\n", err)
		return
	}
	err = service.ValidateServiceMap()
	if err != nil {
		log.Printf("error validating service map: %v\n", err)
		return
	}
	err = wavebase.EnsureWaveDataDir()
	if err != nil {
		log.Printf("error ensuring wave home dir: %v\n", err)
		return
	}
	err = wavebase.EnsureWaveDBDir()
	if err != nil {
		log.Printf("error ensuring wave db dir: %v\n", err)
		return
	}
	err = wavebase.EnsureWaveConfigDir()
	if err != nil {
		log.Printf("error ensuring wave config dir: %v\n", err)
		return
	}

	err = wavebase.EnsureWaveCachesDir()
	if err != nil {
		log.Printf("error ensuring wave caches dir: %v\n", err)
		return
	}
	waveLock, err := wavebase.AcquireWaveLock()
	if err != nil {
		log.Printf("error acquiring wave lock (another instance of Wave is likely running): %v\n", err)
		return
	}
	defer func() {
		err = waveLock.Close()
		if err != nil {
			log.Printf("error releasing wave lock: %v\n", err)
		}
	}()
	log.Printf("wave version: %s (%s)\n", WaveVersion, BuildTime)
	log.Printf("wave data dir: %s\n", wavebase.GetWaveDataDir())
	log.Printf("wave config dir: %s\n", wavebase.GetWaveConfigDir())
	if wavebase.IsSnapshot() {
		log.Printf("snapshot store: boot work off: %s; a process starts only inside %s\n", strings.Join(snapshotBootSkips, ", "), wavebase.SnapshotScratchDir())
	}
	err = filestore.InitFilestore()
	if err != nil {
		log.Printf("error initializing filestore: %v\n", err)
		return
	}
	err = wstore.InitWStore()
	if err != nil {
		log.Printf("error initializing wstore: %v\n", err)
		return
	}
	boot.mark("db")
	// before anything writes a run: every run status and land change re-reads the run queue. A poke before the queue's
	// loop starts waits in its channel.
	wstore.RunChangedHook = wshserver.PokeRunQueue
	// before the first config read (the watcher inits lazily) and before the efforts, which resolve the vault from config
	wconfig.OnVaultLayerWrite = wavevault.Poke
	// before anything can finish a task, and before the vault sync loop, whose AfterPull it sets
	if !snapshotSkips("xmastree.EnableVaultSync") { // the copied settings may name the user's real vault
		xmastree.EnableVaultSync()
	}
	if err := wconfig.MigrateSettingsToVault(); err != nil {
		log.Printf("error migrating settings to the vault: %v\n", err)
	}
	if err := wconfig.MigrateCouncilRolesToVault(); err != nil {
		log.Printf("error migrating the council roles to the vault: %v\n", err)
	}
	if err := jarvis.MigrateGlobalProfile(); err != nil {
		log.Printf("error migrating the jarvis profile to the vault: %v\n", err)
	}
	if n, err := effortstore.MigrateFromDB(context.Background()); err != nil {
		log.Printf("error migrating efforts to the vault (moved %d): %v\n", n, err)
	} else if n > 0 {
		log.Printf("migrated %d efforts from the db to the vault\n", n)
	}
	boot.mark("migrate")
	go func() {
		defer func() {
			panichandler.PanicHandler("InitCustomShellStartupFiles", recover())
		}()
		err := shellutil.InitCustomShellStartupFiles()
		if err != nil {
			log.Printf("error initializing wsh and shell-integration files: %v\n", err)
		}
	}()
	firstLaunch, err := wcore.EnsureInitialData()
	if err != nil {
		log.Printf("error ensuring initial data: %v\n", err)
		return
	}
	if firstLaunch {
		log.Printf("first launch detected")
	}
	boot.mark("initdata")
	err = clearTempFiles()
	if err != nil {
		log.Printf("error clearing temp files: %v\n", err)
		return
	}
	boot.mark("cleartemp")
	err = wcore.InitMainServer()
	if err != nil {
		log.Printf("error initializing mainserver: %v\n", err)
		return
	}
	boot.mark("mainserver")

	err = shellutil.FixupWaveZshHistory()
	if err != nil {
		log.Printf("error fixing up wave zsh history: %v\n", err)
	}
	boot.mark("zshhistory")
	startJobPeaks() // before the queue: a first request already reads the store
	startJobQueue()
	boot.mark("jobqueue")
	startTelebot()
	boot.mark("telebot")
	createMainWshClient()
	boot.mark("wshclient")
	sigutil.InstallShutdownSignalHandlers(doShutdown)
	sigutil.InstallSIGUSR1Handler()
	if err := jarvis.MigrateTierPins(context.Background()); err != nil {
		log.Printf("error migrating route tier pins: %v\n", err)
	}
	boot.mark("tierpins")
	// a headless claude run (council, background AI) in a project tied to a Claude account runs on it
	consult.ExtraEnvFor = func(bin, cwd string) []string {
		return claudeaccount.HeadlessEnv(bin, cwd, wconfig.GetWatcher().GetFullConfig().Projects, wavebase.GetHomeDir())
	}
	wconfig.ConfigHook = func(fc wconfig.FullConfigType) {
		wshserver.SyncProjectChannels(context.Background(), fc.Projects)
		claudeaccount.ApplyEnv(fc.Settings.ClaudeActiveAccount)
		jobqueue.Poke()          // a changed jobs:* setting is effective at once, not at the queue's next tick
		wshserver.PokeRunQueue() // so is a changed runs:maxactive
		services.OnConfig(fc)    // a service added, changed or removed in tools.json
		if telebot.Default != nil {
			telebot.Default.Poke() // telegram:enabled and telegram:chatid
		}
	}
	err = startConfigWatcher()
	if err != nil {
		log.Printf("error starting config watcher: %v\n", err)
		return
	}
	boot.mark("configwatcher")
	if !snapshotSkips("runTelebot") { // the copied settings may hold a paired chat and its token
		runTelebot()
	}
	boot.mark("telebot.run")
	remotemode.AgentsHook = wshserver.RemoteAgents // wshserver imports remotemode, so remotemode reads the roster and transcripts through these; before Restore
	remotemode.TranscriptHook = wshserver.RemoteTranscript
	remotemode.TranscriptPageHook = wshserver.RemoteTranscriptPage
	remotemode.ProjectsHook = wshserver.RemoteProjects // the phone's New agent sheet: the projects and models it lists, and the start
	remotemode.NewAgentHook = wshserver.RemoteNewAgent
	// the phone's Approve and Deny answer the request they name by its id, as the chat's card does
	remotemode.PermissionAnswerHook = wshserver.RemoteAnswerPermission
	remotemode.SendHook = wshserver.RemoteSend
	remotemode.ManageHook = wshserver.RemoteManage
	remotemode.SessionsHook = wshserver.RemoteSessions
	remotemode.SessionPathHook = wshserver.RemoteSessionPath
	remotemode.SessionResumeHook = wshserver.RemoteSessionResume
	remotemode.MachinesHook = peer.PhoneMachines // peer imports remotemode: the other machines the phone page lists too
	remotemode.MachineProxyHook = peer.ServePhone
	if !snapshotSkips("remotemode.Restore") { // the copied store may hold remote mode on, which would start a tunnel
		go func() {
			defer func() {
				panichandler.PanicHandler("remotemode.Restore", recover())
			}()
			remotemode.Restore()
		}()
	}
	peer.ListHook = wshserver.PeerAgents // wshserver imports peer, so peer reads the roster and delivers a peer's send through these; before Restore
	peer.ReadHook = wshserver.PeerRead
	peer.ReceiveHook = wshserver.PeerReceive
	peer.AnswerHook = wshserver.PeerAnswer
	peer.FilesHook = wshserver.PeerFiles
	peer.PermitHook = wshserver.PeerPermit
	peer.ActHook = wshserver.PeerAct
	peer.AttachHook = wshserver.PeerAttach
	peer.FollowHook = wshserver.PeerFollow
	peer.StartOptionsHook = wshserver.PeerStartOptions
	peer.StartHook = wshserver.PeerStart
	peer.LiveHook = func(p wshrpc.PeerAgents) {
		wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_PeerAgents, Data: p})
	}
	wps.Observe = wshserver.NotePeerChange
	if !snapshotSkips("peer.Restore") { // the copied store may hold the peer port on, which would start a tailnet serve
		go func() {
			defer func() {
				panichandler.PanicHandler("peer.Restore", recover())
			}()
			peer.Restore()
		}()
	}
	// after the config watcher: each run resolves the vault path from config
	if !snapshotSkips("wavevault.StartSyncLoop") { // opening the copied vault (no .git) would git init it and sync it with the remote the copied settings name
		wavevault.StartSyncLoop(context.Background(), publishNotice)
	}
	boot.mark("vaultsync")
	if !snapshotSkips("harnessupdate.StartLoop") { // asks the npm registry for each installed harness's latest version
		harnessupdate.StartLoop(context.Background(), harnessUpdateCheckEnabled, publishNotice)
	}
	boot.mark("harnessupdate")
	maybeStartPprofServer()
	boot.mark("pprof")
	go stdinReadWatch()
	go tempAttachmentCleanupLoop()
	go func() {
		defer func() {
			panichandler.PanicHandler("jobobject:watch-kept-apps", recover())
		}()
		jobobject.WatchKeptApps() // a quit kills this server outright: a block's Docker Desktop must not go with it
	}()
	// trashed sessions older than 7 days are removed: now, then daily
	if !snapshotSkips("sessiontrash.StartPurgeLoop") { // the trash is the user's own, under their home
		sessiontrash.StartPurgeLoop(context.Background())
	}
	boot.mark("sessiontrash")
	// the sessions engine runs, temp folders and headless passes leave in ~/.claude/projects move to
	// ~/.arc/archive/claude-sessions, where Claude Desktop does not list them: now, then hourly
	if !snapshotSkips("sessionarchive.StartSweepLoop") { // it moves files in the user's own ~/.claude
		sessionarchive.StartSweepLoop(context.Background(), wshserver.SessionArchiveRules())
	}
	boot.mark("sessionarchive")
	// Session ideas: every 5 minutes, once the person has pressed Scan my sessions, scan the sessions 7 days from
	// deletion at once and those 10 days from it in a leftover 5h window
	if !snapshotSkips("wshserver.StartSessionIdeasLoop") { // it reads the real ~/.claude and calls a model per session
		wshserver.StartSessionIdeasLoop(context.Background())
	}
	boot.mark("sessionideas")
	// the daily token tally behind a project's Activity card: a scan after a short delay, then every 30 minutes
	projectactivity.StartLoop(context.Background())
	boot.mark("projectactivity")
	// open initiative chunks whose named files changed or went away since they were written: a scan two minutes
	// after start, then every 15 minutes (it also stamps a base on chunks that predate one)
	wshserver.StartEffortStaleLoop(context.Background())
	boot.mark("effortstale")
	// Settings → Storage: a scan after a short delay, then the daily auto-clean when storage:autoclean is on
	if !snapshotSkips("wshserver.StartStorage") { // its auto-clean removes worktrees, old sessions and package caches on the real machine
		wshserver.StartStorage(context.Background())
	}
	boot.mark("storage")
	// DUM-E: in the last hour of a 5h window with quota left, sonnet works the chunks owned by dum-e; dume:enabled is off by default
	if !snapshotSkips("wshserver.StartDumeLoop") { // it starts runs in real checkouts
		wshserver.StartDumeLoop(context.Background())
	}
	boot.mark("dume")
	// a week after an engine session (task, review, stage) ends, its stored prompt keeps only its first line: 5 min
	// after start, then daily
	runprune.StartLoop(context.Background())
	boot.mark("runprune")
	// the machine slept: the pet says so when agents were working through it, and the runs open through it keep the
	// sleep, so how long a builder check usually takes leaves it out
	sleepwatch.StartLoop(context.Background(), func(d baseds.SleptData) {
		wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_Slept, Data: d})
		if n, err := wstore.AddSleepToRuns(context.Background(), d.From, d.To); err != nil {
			log.Printf("sleepwatch: adding the sleep to runs: %v\n", err)
		} else if n > 0 {
			log.Printf("sleepwatch: the machine slept %s through %d open runs\n", time.Duration(d.To-d.From)*time.Millisecond, n)
		}
	})
	boot.mark("sleepwatch")
	orchestrate.SealRunEvidenceHook = wshserver.SealDoneRunEvidenceAsync // a run the engine closed itself gets the same evidence snapshot `wsh jarvis complete` produces; before StartWatchdog, whose first tick is immediate and can be the tick that closes one
	orchestrate.LaunchLeadHook = wshserver.LaunchPlanLead                // a run submitted with no lead gets one at its first judgment event; before StartWatchdog, whose first tick can deliver one
	orchestrate.RecoverAskHook = wshserver.RecoverWorkerAsk              // a worker's question its timed-out hook never registered is registered from its transcript; before StartWatchdog, whose first tick can find one
	// before the recovery below resumes leads and RestoreLiveAgents relaunches the agents an update killed, so they and every
	// agent wavesrv starts before the next desk launch get this build's skills; after the config watcher, which names the vault
	if !snapshotSkips("wshserver.SyncHarnessAtBoot") { // it writes every harness's skills and steering under the real home
		wshserver.SyncHarnessAtBoot()
	}
	boot.mark("harnesssync")
	// the runs the last server left, then the watchdog, the regulator and the run queue: beside the rest of the startup
	listening := make(chan struct{})
	go recoverRunsAtBoot(listening)
	agentask.AnswerHook = wshserver.RecordAskAnswered // one ask lifecycle row per delivered answer, whichever surface delivered it
	blocklogger.InitBlockLogger()
	blockcontroller.InitBlockController()
	boot.mark("blockcontroller")
	// each agent's CDP scenario results (the rail's Verify tile): sweeps old files, publishes verify:changed, forgets a closed block's
	wshserver.StartVerify()
	boot.mark("verify")
	// before the listeners, so the cockpit's first read of the workspace is the short list; an agent the last server
	// left running still carries agent:live here, so its tab stays for RestoreLiveAgents
	if parked, err := wcore.ParkEndedRunTabs(context.Background(), time.Now()); err != nil {
		log.Printf("parking ended runs' tabs: %v\n", err)
	} else if parked > 0 {
		log.Printf("parked %d tabs of runs that ended more than %s ago (wsh agents unpark brings them back)\n", parked, wcore.ParkAfter)
	}
	boot.mark("parktabs")
	blockcontroller.RestoreLiveAgents(context.Background()) // an update or a crash kills every agent, and nothing else restarts one; a snapshot store's relaunch is refused by ResyncController outside its scratch dir
	boot.mark("restoreagents")
	if !snapshotSkips("services.Init") {
		go services.Init(context.Background()) // pinned apps' servers: Boot sweeps leftovers and staggers the starts, so it must not hold up WAVESRV-ESTART
	}
	// idle agents sleep after a while, or early when RAM runs low
	if !snapshotSkips("wshserver.StartAgentSleepLoop") {
		wshserver.StartAgentSleepLoop(context.Background(), func(n wshrpc.NotifyCommandData) { publishNotice(n.Title, n.Message, n.Level) })
	}
	boot.mark("agentsleep")
	// the Mac stays out of idle sleep while agents, runs or heavy jobs work (power:keepawake)
	wshserver.StartKeepAwake(context.Background())
	boot.mark("keepawake")
	startStableWshWatch()
	boot.mark("stablewsh")
	// the tray icon's red dot when memory pressure turns critical (spec 2026-10-15-tray-popover-design.md)
	wshserver.StartMachineWatch(context.Background())
	boot.mark("machinewatch")
	if !snapshotSkips("jarvisvolunteer.StartLooseEndSweep") {
		jarvisvolunteer.StartLooseEndSweep(context.Background())
	}
	boot.mark("looseends")
	if !snapshotSkips("memhygiene.StartSweep") {
		memhygiene.StartSweep(context.Background())
	}
	boot.mark("memhygiene")
	// English study mode's hours: every minute the newest start or end of study:hours is applied to the shared English only
	// toggle, so it changes on time with Chat closed; after the config watcher, which holds the setting
	if !snapshotSkips("wshserver.StartStudySchedule") { // it writes the toggle in the vault, which a copied store's settings may point at the real one
		wshserver.StartStudySchedule(context.Background())
	}
	boot.mark("studyschedule")
	err = wcore.InitBadgeStore()
	if err != nil {
		log.Printf("error initializing badge store: %v\n", err)
		return
	}
	boot.mark("badges")
	go func() {
		defer func() {
			panichandler.PanicHandler("GetSystemSummary", recover())
		}()
		wavebase.GetSystemSummary()
	}()

	webListener, err := web.MakeTCPListener("web")
	if err != nil {
		log.Printf("error creating web listener: %v\n", err)
		return
	}
	wsListener, err := web.MakeTCPListener("websocket")
	if err != nil {
		log.Printf("error creating websocket listener: %v\n", err)
		return
	}
	go web.RunWebSocketServer(wsListener)
	unixListener, err := web.MakeUnixListener()
	if err != nil {
		log.Printf("error creating unix listener: %v\n", err)
		return
	}
	boot.mark("listen")
	log.Print(boot.line())
	go func() {
		if BuildTime == "" {
			BuildTime = "0"
		}
		// use fmt instead of log here to make sure it goes directly to stderr
		fmt.Fprintf(os.Stderr, "WAVESRV-ESTART ws:%s web:%s version:%s buildtime:%s\n", wsListener.Addr(), webListener.Addr(), WaveVersion, BuildTime)
	}()
	go wshutil.RunWshRpcOverListener(unixListener, nil)
	close(listening)
	// a council left running when wavesrv last quit has nothing running it, so it is marked stopped; one that already has
	// a run behind it is left alone, so the listeners above being up is no problem
	if !snapshotSkips("wshserver.StartCouncilRunner") {
		wshserver.StartCouncilRunner()
	}
	// a pair relays prompts to live agents, which a snapshot store never does; its hold on heavy commands and its turn-end
	// hook read the pair files on first use, so a pair that went quiet while wavesrv was down is picked up here
	if !snapshotSkips("wshserver.StartPairManager") {
		wshserver.StartPairManager()
	}
	web.RunWebServer(webListener) // blocking
	runtime.KeepAlive(waveLock)
}
