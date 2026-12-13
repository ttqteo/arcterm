// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jobqueue"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/sessiontrash"
	"github.com/wavetermdev/waveterm/pkg/storage"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// storageScanner backs Settings → Storage; StartStorage creates it when the server starts.
var storageScanner *storage.Scanner

var errStorageNotStarted = errors.New("storage is not started")

// keptAttachmentsDir is where WriteTempFileCommand puts a file it is asked to keep (the images sent with a new agent's
// task), and what Settings → Storage measures and empties.
func keptAttachmentsDir() string {
	return filepath.Join(wavebase.GetHomeDir(), ".arc", "attachments")
}

// StartStorage builds the scanner from the config, the store and the roster, and starts its loop: after
// storage.AutoCleanDelay, then daily, it auto-cleans when storage:autoclean allows it, else only rescans.
func StartStorage(ctx context.Context) {
	dataDir := wavebase.GetWaveDataDir()
	env := &storage.Env{
		Now:              time.Now,
		ProjectPaths:     configProjectPaths,
		AgentProjects:    storageAgentProjects,
		RunOfWorktree:    orchestrate.RunOfWorktree,
		RunState:         storageRunState,
		BusyProjects:     storageBusyProjects,
		LiveTranscripts:  openTabTranscripts,
		RemoveWorktree:   orchestrate.RemoveWorktreeKeepBranch,
		WorktreeRoot:     orchestrate.WorktreeRoot,
		DataDir:          dataDir,
		TrashDir:         sessiontrash.TrashDir(),
		AttachmentsDir:   keptAttachmentsDir(),
		SessionDirs:      sessiontrash.ProjectsDirs(),
		WebviewCacheDirs: webviewCacheDirsFor(runtime.GOOS, wavebase.IsDevMode(), wavebase.GetHomeDir(), dataDir),
		PackageCaches:    storage.PackageCacheDirs(runtime.GOOS, wavebase.GetHomeDir(), os.Getenv),
		BusyCaches:       storageBusyCaches,
	}
	storage.SessionUnscanned = sessionIdeasUnscanned
	storageScanner = storage.NewScanner(env, publishStorageScan)
	storageScanner.StartLoop(ctx, storageAutoCleanOn, storage.AutoCleanDelay, storage.AutoCleanEvery)
}

// webviewCacheDirsFor is the webview cache the Storage card may offer to clear. A Mac dev app shares the packaged
// app's ~/Library/Caches/dev.arc.app/WebKit, so it offers none: clearing it would clear the packaged app's cache.
func webviewCacheDirsFor(goos string, dev bool, home, dataDir string) []string {
	if goos == "darwin" && dev {
		return nil
	}
	return storage.WebviewCacheDirs(goos, home, dataDir)
}

// storageScanCoalesce is how long the storage:scan events of one scan are gathered into one. A scan publishes the whole
// report each time a category lands (six at launch within seconds, 0.9 MB each, items and all, since the nudge and the
// tray read the items), so the last report of a burst is the one worth sending. A report that answers a press on the
// Build output card (sizingTurned) goes out at once.
const storageScanCoalesce = 1500 * time.Millisecond

var storageScanPub = newCoalescer(storageScanCoalesce, func(r storage.StorageReport) {
	storageScanSent.mu.Lock()
	defer storageScanSent.mu.Unlock()
	wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_StorageScan, Data: storageScanSent.trim(r)})
}, sizingTurned)

// sizingTurned is whether next answers a press on the Build output card, against the report before it: the sizing
// started (Size all, a row open) or ended, or its total changed (a row open joined the queue, Stop sizing dropped the
// rest). Held 1.5 s, Size all still read Size all after the press and a walk of milliseconds never spun its row
// (settings-storage 7f, 2026-12-08). Progress within a queue (the next project, one more done) waits with its burst.
func sizingTurned(last, next storage.StorageReport) bool {
	if (last.Sizing == nil) != (next.Sizing == nil) {
		return true
	}
	return next.Sizing != nil && last.Sizing.Total != next.Sizing.Total
}

// storageScanSent keeps the items rev of each category the last storage:scan event carried. Sessions are almost all
// of a report (6,571 items, 2.9 MB of 3.0 on 2026-12-02), and every category landing or project sized resent them; an
// event now carries a category's items only when they changed since the event before. A page that missed that event
// (opened later, or a reconnect) holds another rev and reads the whole report (storagestore.ts).
var storageScanSent = &scanItemsSent{}

type scanItemsSent struct {
	mu   sync.Mutex // held across trim and Publish, so the revs kept are those of the last event out
	revs map[storage.StorageCategory]string
}

// trim is r as the event sends it: revs set, and the items left out (ItemsKept) of each category whose rev the last
// event carried. The caller holds mu.
func (s *scanItemsSent) trim(r storage.StorageReport) storage.StorageReport {
	r = storage.WithItemsRevs(r)
	next := make(map[storage.StorageCategory]string, len(r.Categories))
	for i, c := range r.Categories {
		next[c.Category] = c.ItemsRev
		if c.ItemsRev != "" && s.revs[c.Category] == c.ItemsRev {
			r.Categories[i].Items = nil
			r.Categories[i].ItemsKept = true
		}
	}
	s.revs = next
	return r
}

func publishStorageScan(r storage.StorageReport) {
	storageScanPub.send(r)
}

// coalescer sends the newest of the values given it within `wait` of the first, once: a burst becomes its last value.
// A value `now` (when set) calls urgent, given the value before it, goes out before send returns, in place of the burst
// held so far: each value is newer than the ones before it.
type coalescer[T any] struct {
	wait time.Duration
	out  func(T)
	now  func(last, next T) bool

	mu      sync.Mutex
	pending *T
	armed   bool
	last    T // the value send was last given; the zero T before the first

	outMu sync.Mutex // held across out, so the values go out in the order they were given
}

func newCoalescer[T any](wait time.Duration, out func(T), now func(last, next T) bool) *coalescer[T] {
	return &coalescer[T]{wait: wait, out: out, now: now}
}

func (c *coalescer[T]) send(v T) {
	c.mu.Lock()
	urgent := c.now != nil && c.now(c.last, v)
	c.last = v
	c.pending = &v
	arm := !urgent && !c.armed
	if arm {
		c.armed = true
	}
	c.mu.Unlock()
	if urgent {
		c.flush()
		return
	}
	if arm {
		time.AfterFunc(c.wait, func() {
			c.mu.Lock()
			c.armed = false
			c.mu.Unlock()
			c.flush()
		})
	}
}

// flush sends the value held now, if any. Taken under outMu, it is always the newest: one that waited for outMu while
// an older one went out finds the newer one held, or nothing when that flush already sent it.
func (c *coalescer[T]) flush() {
	c.outMu.Lock()
	defer c.outMu.Unlock()
	c.mu.Lock()
	v := c.pending
	c.pending = nil
	c.mu.Unlock()
	if v != nil {
		c.out(*v)
	}
}

func storageAutoCleanOn() bool {
	v := wconfig.GetWatcher().GetFullConfig().Settings.StorageAutoClean
	return v == nil || *v
}

// configProjectPaths is every project path in config, "~" expanded.
func configProjectPaths() []string {
	var paths []string
	for _, p := range wconfig.GetWatcher().GetFullConfig().Projects {
		if p.Path != "" {
			paths = append(paths, wavebase.ExpandHomeDirSafe(p.Path))
		}
	}
	sort.Strings(paths)
	return paths
}

// storageAgentProjects is every folder Claude Code has worked in, newest first, also one whose transcripts are gone:
// build output is looked for in the repos agents worked in, not only in the projects in config.
func storageAgentProjects() []storage.AgentProject {
	var out []storage.AgentProject
	for _, p := range agentsessions.ClaudeProjectFolders() {
		out = append(out, storage.AgentProject{Path: p.Path, LastActiveTs: p.LastActiveTs})
	}
	return out
}

// storageBusyCaches is why no package cache may go now: a build or an install holding a job slot may be reading one.
func storageBusyCaches() string {
	if jobqueue.Default == nil {
		return ""
	}
	for _, j := range jobqueue.Default.Snapshot().Jobs {
		if j.Running {
			return "a build or install is running"
		}
	}
	return ""
}

func storageRunState(ctx context.Context, runID string) (storage.RunState, error) {
	run, err := wstore.DBGet[*waveobj.Run](ctx, runID)
	if err != nil {
		return storage.RunState{}, err
	}
	return runStorageState(run), nil
}

// runStorageState is what a run says about its worktree. Finished is done or cancelled, but a done run whose branch
// has not landed is still landing: LandRun retries the merge and re-checks in LandPath, so the tree must stay. A
// blocked run is not finished either: its failed task can be retried.
func runStorageState(run *waveobj.Run) storage.RunState {
	if run == nil {
		return storage.RunState{}
	}
	switch run.Status {
	case jarvis.RunStatus_Done:
		if run.LandPath != "" && (run.Land == nil || run.Land.State != "landed") {
			return storage.RunState{Found: true, Finished: false, Status: "landing"}
		}
		return storage.RunState{Found: true, Finished: true, Status: run.Status}
	case jarvis.RunStatus_Cancelled:
		return storage.RunState{Found: true, Finished: true, Status: run.Status}
	}
	return storage.RunState{Found: true, Finished: false, Status: run.Status}
}

func storageBusyProjects(ctx context.Context) (map[string]string, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	var agents []wshrpc.AgentInfo
	for _, row := range buildAgentRoster(facts) {
		agents = append(agents, row.AgentInfo)
	}
	return busyProjectsOf(agents, facts.Runs), nil
}

// busyProjectsOf names the projects whose build output must stay now, with why: an agent working there, or a run of
// the project still going. A blocked run waits on a retry and builds nothing.
func busyProjectsOf(agents []wshrpc.AgentInfo, runs []*waveobj.Run) map[string]string {
	busy := map[string]string{}
	for _, r := range runs {
		switch r.Status {
		case jarvis.RunStatus_Planning, jarvis.RunStatus_AwaitingReview, jarvis.RunStatus_Executing:
			if r.ProjectPath != "" {
				busy[filepath.Clean(r.ProjectPath)] = "run in progress in this project"
			}
		}
	}
	for _, a := range agents {
		if a.State == baseds.AgentState_Working && a.ProjectPath != "" {
			busy[filepath.Clean(a.ProjectPath)] = "agent working in this project"
		}
	}
	return busy
}

func (ws *WshServer) GetStorageCommand(ctx context.Context) (*storage.StorageReport, error) {
	if storageScanner == nil {
		return nil, errStorageNotStarted
	}
	r := storage.WithItemsRevs(storageScanner.Report())
	return &r, nil
}

// GetStorageStateCommand is the scanner's report without its categories: no item hashing and no 3 MB answer for a
// caller that only waits on a scan or a sizing (`wsh storage scan --wait`).
func (ws *WshServer) GetStorageStateCommand(ctx context.Context) (*storage.StorageState, error) {
	if storageScanner == nil {
		return nil, errStorageNotStarted
	}
	s := storageScanner.Report().State()
	return &s, nil
}

func (ws *WshServer) RescanStorageCommand(ctx context.Context) error {
	if storageScanner == nil {
		return errStorageNotStarted
	}
	// not the RPC's context: the scan outlives the call
	storageScanner.Rescan(context.Background())
	return nil
}

func (ws *WshServer) SizeBuildOutputCommand(ctx context.Context, data wshrpc.CommandSizeBuildOutputData) error {
	if storageScanner == nil {
		return errStorageNotStarted
	}
	// not the RPC's context: the walk outlives the call
	return storageScanner.SizeBuildOutput(context.Background(), data.Projects, data.Force)
}

func (ws *WshServer) StopSizingBuildOutputCommand(ctx context.Context) error {
	if storageScanner == nil {
		return errStorageNotStarted
	}
	storageScanner.StopSizing()
	return nil
}

func (ws *WshServer) CleanStorageCommand(ctx context.Context, data wshrpc.CommandCleanStorageData) (*storage.StorageCleanResult, error) {
	if storageScanner == nil {
		return nil, errStorageNotStarted
	}
	// a removal half done must finish even if the caller stops waiting
	res, err := storageScanner.Clean(context.WithoutCancel(ctx), storage.StorageCategory(data.Category), data.ItemIds,
		storage.CleanOpts{OlderThanDays: data.OlderThanDays, AllowGuarded: data.AllowGuarded})
	if err != nil {
		return nil, err
	}
	return &res, nil
}

// ListCanvasesCommand reads the disk on every call and needs no scanner: the gallery asks once when it opens
func (ws *WshServer) ListCanvasesCommand(ctx context.Context) ([]storage.StorageCanvas, error) {
	return storage.ListCanvases(configProjectPaths()), nil
}

// SetCanvasLinkCommand writes the link; pkg/storage holds every guard
func (ws *WshServer) SetCanvasLinkCommand(ctx context.Context, data wshrpc.CommandSetCanvasLinkData) error {
	return storage.SetCanvasLink(configProjectPaths(), data.Dir, data.Replaces, data.NotReplaces)
}

// ListCanvasSessionsCommand reads the transcripts touched since the canvas's oldest file, once per change to each: the
// viewer asks when it opens
func (ws *WshServer) ListCanvasSessionsCommand(ctx context.Context, dir string) ([]wshrpc.SessionActivity, error) {
	found := agentsessions.CanvasSessions(dir)
	out := make([]wshrpc.SessionActivity, len(found))
	for i, s := range found {
		out[i] = sessionActivityToWire(s.SessionInfo)
	}
	return out, nil
}
