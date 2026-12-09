// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/council"
	"github.com/wavetermdev/waveterm/pkg/council/bench"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// councilRunner runs every council in wavesrv, through the real claude caller. A test replaces it with a fake caller,
// with no Outside: a test council never reads a real transcript.
var councilRunner = withOutside(newCouncilRunner(council.ConsultCaller{}))

// withOutside lets r read what the person did outside a council after its report (council.Runner.Outside).
func withOutside(r *council.Runner) *council.Runner {
	r.Outside = councilOutsideTurns
	return r
}

// councilOutsideTurns are the prompts and closing answers of the claude session that started council c (its SessionId,
// `wsh council start` run in that agent) after since, oldest first, at most the transcript's last 20. A council started
// from the app, or by a session whose transcript is gone, has none.
func councilOutsideTurns(c *council.Council, since int64) []council.OutsideTurn {
	if c == nil || c.SessionId == "" {
		return nil
	}
	path := agentsessions.TranscriptForSession(agentsessions.SessionRoot("claude"), "claude", c.Project, c.SessionId)
	if path == "" {
		return nil
	}
	msgs, _, err := agentsessions.ClaudeTailMessages(path, 20)
	if err != nil {
		return nil
	}
	var out []council.OutsideTurn
	for _, m := range msgs {
		if m.Ts > since && strings.TrimSpace(m.Text) != "" {
			out = append(out, council.OutsideTurn{Role: m.Role, Text: m.Text, Ts: m.Ts})
		}
	}
	return out
}

func newCouncilRunner(caller council.Caller) *council.Runner {
	// Trees: the verify commands run in a detached tree of the council's snapshot, which only pkg/orchestrate can make
	return &council.Runner{Caller: caller, Agents: council.AgentCaller{Link: liveAgentLink{}}, Trees: orchestrate.CouncilTrees{}, OnChange: publishCouncilChanged}
}

// publishCouncilChanged tells the cockpit and `wsh council wait` that a council was saved.
func publishCouncilChanged(c *council.Council) {
	wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_CouncilChanged, Data: wshrpc.CouncilChangedData{Id: c.Id, Project: c.Project}})
	noteCouncilDoc(c) // what it settled may have changed: its project's instruction file follows
}

// StartCouncilRunner is called once at startup: a council left running when wavesrv last quit has no run behind it, so
// it is marked stopped. A council with a live run is left alone. A verify tree a council left when wavesrv was killed
// mid-verify is removed, before any council can start one again. A council that was queued when wavesrv quit stays
// queued, and the oldest one starts now. Then the councils folder is watched, so a council synced in from another
// machine, or a file changed or removed by hand, shows in the cockpit without waiting for an unrelated change, and each
// project's instruction file gets what its councils settled (startCouncilDocs).
func StartCouncilRunner() {
	councilRunner.MarkStale()
	orchestrate.SweepCouncilTrees(context.Background())
	stopQueuedBenchCouncils()
	councilRunner.StartNext()
	startCouncilWatch()
	startCouncilDocs()
}

// startCouncilWatch watches the councils folder for the life of wavesrv, publishing council:changed for each file
// that appears, changes or goes away there. A save of the runner's own publishes at most once more. The council
// tests replace it with a no-op, so a watch never adds events to the ones a test counts.
var startCouncilWatch = func() {
	dir := council.Dir()
	err := council.Watch(context.Background(), dir, func(id, project string, deleted bool) {
		wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_CouncilChanged, Data: wshrpc.CouncilChangedData{Id: id, Project: project, Deleted: deleted}})
	})
	if err != nil {
		log.Printf("[council] the councils folder is not watched, so a synced council shows only after the next change: %v", err)
	}
}

// stopQueuedBenchCouncils stops the bench councils left queued when wavesrv last quit. The bench that queued them ended
// with it, so one started now would spend a panel's tokens with nothing to score it and nobody to read it.
func stopQueuedBenchCouncils() {
	list, err := council.List("")
	if err != nil {
		log.Printf("[council-bench] queued bench councils not stopped: %v", err)
		return
	}
	for _, c := range list {
		if !c.Bench || c.State != council.StateQueued {
			continue
		}
		if _, err := councilRunner.Stop(c.Id); err != nil {
			log.Printf("[council-bench] council %s not stopped: %v", c.Id, err)
		}
	}
}

// councilPanel is the experts of a new council: the ones named, else the panel of the group (the coordinator last).
// An unknown group is an error.
func councilPanel(group string, experts []council.CouncilExpert) ([]council.CouncilExpert, error) {
	if len(experts) > 0 {
		return experts, nil
	}
	if strings.TrimSpace(group) == "" {
		return nil, errors.New("a council needs a group or a list of experts")
	}
	return council.ExpertsFor(group)
}

// CouncilStartCommand starts a council and returns it as saved: the rounds run in the background, so the council it
// returns is running at round 1 (or not-run), and the council:changed events carry the rest. Id alone starts the saved
// not-run council of that id. Agents are live tabs to seat, in front of the panel (see councilAgentSeats); a tab that
// cannot be seated fails the start before anything is saved.
func (ws *WshServer) CouncilStartCommand(ctx context.Context, data wshrpc.CommandCouncilStartData) (*council.Council, error) {
	// the rounds outlive this request, so they get their own context: Stop is what ends them
	if data.Id != "" {
		return councilRunner.StartSaved(context.Background(), data.Id)
	}
	if data.Mode != "" && data.Mode != council.ModeReview && data.Mode != council.ModeBrainstorm {
		return nil, fmt.Errorf("unknown council mode %q: use %s or %s", data.Mode, council.ModeReview, council.ModeBrainstorm)
	}
	experts, err := councilPanel(data.Group, data.Experts)
	if err != nil {
		return nil, err
	}
	// the tabs named sit in front of the role experts, the coordinator last
	seats, err := councilAgentSeats(ctx, data.Agents)
	if err != nil {
		return nil, err
	}
	c := &council.Council{
		Project:          data.Project,
		Feature:          data.Feature,
		Question:         data.Question,
		Files:            data.Files,
		Screenshots:      data.Screenshots,
		Group:            data.Group,
		Mode:             data.Mode,
		ModeWhy:          data.ModeWhy,
		Experts:          append(seats, experts...),
		PauseAfterRound1: data.Pause,
		Rounds:           data.Rounds,
		SessionId:        data.SessionId,
		ByAgent:          data.ByAgent,
		RepeatOf:         data.RepeatOf,
		RepeatDoc:        data.RepeatDoc,
		RepeatWhy:        data.RepeatWhy,
		RepeatEvidence:   data.RepeatEvidence,
	}
	if data.NotRun {
		return councilRunner.Record(c)
	}
	return councilRunner.Start(context.Background(), c)
}

// CouncilListCommand is the cockpit's list, so it leaves out the councils the benchmark started: they raise no notice,
// tree row or Needs you item. The queue reads council.List itself and still sees them; CouncilGetCommand still loads one.
// With Brief each council is answered as council.Brief cuts it (a new value: the councils List returns are shared and
// never modified), which is what a list that shows state, feature and times needs.
func (ws *WshServer) CouncilListCommand(ctx context.Context, data wshrpc.CommandCouncilListData) ([]*council.Council, error) {
	all, err := council.List(data.Project)
	if err != nil {
		return nil, err
	}
	shown := make([]*council.Council, 0, len(all))
	for _, c := range all {
		if c.Bench {
			continue
		}
		if data.Brief {
			c = council.Brief(c)
		}
		shown = append(shown, c)
	}
	return shown, nil
}

func (ws *WshServer) CouncilGetCommand(ctx context.Context, data wshrpc.CommandCouncilIdData) (*council.Council, error) {
	if data.Id == "" {
		return nil, errors.New("a council id is required")
	}
	return council.Load(data.Id)
}

// checkCouncilAttachments says every path in paths is a file the composer kept, so that no reply makes a seat read
// anything else: an absolute path to an existing regular file whose parent folder sits directly in root, which is
// root/<folder>/<name> (WriteTempFileCommand with Keep gives each kept file a folder of its own). Symlinks are resolved
// before the comparison, and it ignores case on Windows. The first path that fails refuses all of them, and the error
// names it.
func checkCouncilAttachments(root string, paths []string) error {
	if len(paths) == 0 {
		return nil
	}
	realRoot, rootErr := filepath.EvalSymlinks(root)
	for _, p := range paths {
		refuse := func(why string) error {
			return fmt.Errorf("attachment %q %s: a reply attaches only an image the composer kept in a folder under %s", p, why, root)
		}
		switch {
		case !filepath.IsAbs(p):
			return refuse("is not an absolute path")
		case strings.ContainsAny(p, "\r\n"):
			return refuse("has a line break in its name")
		case rootErr != nil:
			return refuse("has no kept folder to sit in")
		}
		resolved, err := filepath.EvalSymlinks(p)
		if err != nil {
			return refuse("is not there")
		}
		if info, err := os.Stat(resolved); err != nil || !info.Mode().IsRegular() {
			return refuse("is not a file")
		}
		if !samePath(filepath.Dir(filepath.Dir(resolved)), realRoot) {
			return refuse("is not directly in one of its folders")
		}
	}
	return nil
}

// samePath compares two paths that name a folder already resolved, ignoring case on Windows.
func samePath(a, b string) bool {
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

// CouncilReplyCommand posts the person's reply; the runner checks the proposal and the parent exist and answers it. The
// chats it names (Agents) are resolved first, as a start's are (see councilAgentSeats): a tab that is gone, ambiguous or
// cannot be seated fails the command with the live tabs listed, and nothing is posted or seated. The runner seats them in
// the save that posts the reply. Its Attachments are checked first (checkCouncilAttachments): one that is not a file the
// composer kept refuses the whole reply, and the runner stores a reply that has any with Tools on.
func (ws *WshServer) CouncilReplyCommand(ctx context.Context, data wshrpc.CommandCouncilReplyData) error {
	if err := checkCouncilAttachments(keptAttachmentsDir(), data.Attachments); err != nil {
		return err
	}
	seats, err := councilAgentSeats(ctx, data.Agents)
	if err != nil {
		return err
	}
	_, err = councilReplyWith(councilRunner, data.Id, council.ReplyIn{
		ProposalId: data.ProposalId, ParentId: data.ParentId, Text: data.Text, Tools: data.Tools, ToolsAuto: data.ToolsAuto,
		Seats: seats, Attachments: data.Attachments,
	})
	return err
}

// councilReplyWith is the call CouncilReplyCommand makes on the runner. A test swaps it to read what the command hands
// ReplyWith, ToolsAuto among it, which the runner stores nowhere a test could read it back.
var councilReplyWith = func(r *council.Runner, id string, in council.ReplyIn) (*council.Council, error) {
	return r.ReplyWith(id, in)
}

// CouncilAskTooCommand is Ask <seat> too: it reopens a routed whole-council reply for one more seat. The runner refuses
// a reply that is not the person's, not routed, still pending, or a seat that is not on the panel or already in To.
func (ws *WshServer) CouncilAskTooCommand(ctx context.Context, data wshrpc.CommandCouncilAskTooData) error {
	_, err := councilRunner.AskToo(data.Id, data.ReplyId, data.ExpertId)
	return err
}

func (ws *WshServer) CouncilContinueCommand(ctx context.Context, data wshrpc.CommandCouncilContinueData) error {
	_, err := councilRunner.Continue(data.Id, data.Cut, data.Question)
	return err
}

// CouncilDraftCommand sends, edits or drops one held draft; the runner checks the council, the item and the action.
func (ws *WshServer) CouncilDraftCommand(ctx context.Context, data wshrpc.CommandCouncilDraftData) error {
	_, err := councilRunner.Draft(data.Id, data.ItemId, data.Action, data.Text)
	return err
}

func (ws *WshServer) CouncilSummarizeCommand(ctx context.Context, data wshrpc.CommandCouncilIdData) error {
	_, err := councilRunner.Summarize(data.Id)
	return err
}

// CouncilStopCommand returns once the run has saved the council as stopped, which waits for the calls in flight to be
// cancelled: 15 seconds at the longest.
func (ws *WshServer) CouncilStopCommand(ctx context.Context, data wshrpc.CommandCouncilIdData) error {
	_, err := councilRunner.Stop(data.Id)
	return err
}

// CouncilDeleteCommand removes an ended council from the list; the runner refuses one still running, waiting on the
// person or queued.
func (ws *WshServer) CouncilDeleteCommand(ctx context.Context, data wshrpc.CommandCouncilIdData) error {
	c, err := councilRunner.Delete(data.Id)
	if err != nil {
		return err
	}
	wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_CouncilChanged, Data: wshrpc.CouncilChangedData{Id: c.Id, Project: c.Project, Deleted: true}})
	councilDocs.forget(c)
	return nil
}

// CouncilPinCommand pins or unpins a council; the runner publishes council:changed.
func (ws *WshServer) CouncilPinCommand(ctx context.Context, data wshrpc.CommandCouncilPinData) error {
	_, err := councilRunner.SetPinned(data.Id, data.Pinned)
	return err
}

func (ws *WshServer) CouncilRetryCommand(ctx context.Context, data wshrpc.CommandCouncilRetryData) error {
	if data.All {
		_, err := councilRunner.RetryAll(data.Id, data.Models)
		return err
	}
	_, err := councilRunner.RetryOn(data.Id, data.ExpertId, data.Model)
	return err
}

// CouncilSuggestCommand makes the one claude call behind Setup's suggestion. It answers the request, so it ends with it.
func (ws *WshServer) CouncilSuggestCommand(ctx context.Context, data wshrpc.CommandCouncilSuggestData) (*council.CouncilSuggestion, error) {
	s, err := councilRunner.Suggest(ctx, data.Project, data.Feature, data.Question, data.Files)
	if err != nil {
		return nil, err
	}
	return &s, nil
}

// CouncilAutoGenerateCommand writes Setup's topic, question and mode from the seated agents' recent conversations: one
// no-tools haiku call over what each seat's transcript holds. Nothing is sent into any agent. It answers the request, so
// it ends with it.
func (ws *WshServer) CouncilAutoGenerateCommand(ctx context.Context, data wshrpc.CommandCouncilAutoGenerateData) (*council.CouncilAutoGenerate, error) {
	convs := gatherConversations(ctx, data.Agents)
	if len(convs) == 0 {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		return nil, errors.New("none of the seated agents has a conversation to read")
	}
	g, err := councilRunner.AutoGenerate(ctx, data.Project, convs)
	if err != nil {
		return nil, err
	}
	return &g, nil
}

func (ws *WshServer) CouncilEstimateCommand(ctx context.Context, data wshrpc.CommandCouncilEstimateData) (*wshrpc.CouncilEstimateRtnData, error) {
	var est council.CouncilEstimate
	switch {
	case data.Id != "" && data.Routed:
		// a whole-council message the router would take: one router call and one to two of the saved council's seats, as
		// a range (CallsMax and TokensMax). The router picks among the council's own seats, so no tab is resolved.
		c, err := council.Load(data.Id)
		if err != nil {
			return nil, err
		}
		est = council.EstimateRouted(c, data.Tools, data.ToolsAuto)
	case data.Id != "" && (data.Followup > 0 || len(data.Agents) > 0):
		// a follow-up: Followup counts the role experts that answer, Agents the chats, each priced at the context the
		// roster reads for it. A chat that cannot be resolved fails the estimate; the cockpit then shows no figure.
		seats, err := councilAgentSeats(ctx, data.Agents)
		if err != nil {
			return nil, err
		}
		// a file the person attached earlier in the Discussion keeps the answers' tools on, whatever the composer says
		tools := data.Tools
		if c, err := council.Load(data.Id); err == nil && council.DiscussionReads(c) {
			tools = true
		}
		est = council.EstimateFollowup(data.Followup, seats, tools)
	case data.Id != "":
		c, err := council.Load(data.Id)
		if err != nil {
			return nil, err
		}
		est = council.EstimateRemaining(c)
	default:
		seats, err := councilAgentSeats(ctx, data.Agents)
		if err != nil {
			return nil, err
		}
		est = council.Estimate(append(seats, data.Experts...), councilFileBytes(data.Project, data.Files), data.Rounds)
		// an expert-only start is priced from the newest finished councils of every project (Calibration); a
		// council that seats a chat keeps the formula, which prices each chat at its own context
		if len(seats) == 0 {
			if all, err := council.List(""); err == nil {
				est = council.CalibrationFrom(all).Calibrated(est)
			}
		}
	}
	return &wshrpc.CouncilEstimateRtnData{
		Calls: est.Calls, Tokens: est.Tokens, Minutes: est.Minutes, AgentTokens: est.AgentTokens,
		CallsMax: est.CallsMax, TokensMax: est.TokensMax, Measured: est.Measured,
	}, nil
}

// councilSkipDirs are folders a council's file list never reads into: a folder in the list counts the files in it,
// and these would count a whole repository's history or dependencies.
var councilSkipDirs = map[string]bool{".git": true, "node_modules": true}

// councilFileBytes is the size of what a council puts in front of its experts: a path is under the project unless it
// is absolute, and a folder counts the files in it. A path that cannot be read counts for nothing.
func councilFileBytes(project string, files []string) int64 {
	var total int64
	for _, f := range files {
		path := f
		if !filepath.IsAbs(path) {
			path = filepath.Join(project, path)
		}
		info, err := os.Stat(path)
		if err != nil {
			continue
		}
		if !info.IsDir() {
			total += info.Size()
			continue
		}
		filepath.WalkDir(path, func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if d.IsDir() {
				if p != path && councilSkipDirs[d.Name()] {
					return fs.SkipDir
				}
				return nil
			}
			if fi, err := d.Info(); err == nil && fi.Mode().IsRegular() {
				total += fi.Size()
			}
			return nil
		})
	}
	return total
}

// CouncilRefigureCommand makes the one no-tools call behind `wsh council refigure`: it writes the relations of a
// finished Review's verified figures, stores them on the council (FigureRelations), checks them with the figures
// (RefreshFigures) and rewrites the saved report, when there is one, so its Figures section draws them. A council that
// is running is refused, since its run rewrites the figures.
func (ws *WshServer) CouncilRefigureCommand(ctx context.Context, data wshrpc.CommandCouncilRefigureData) (*wshrpc.CouncilRefigureRtnData, error) {
	if data.Id == "" {
		return nil, errors.New("a council id is required")
	}
	c, err := council.Load(data.Id)
	if err != nil {
		return nil, err
	}
	switch c.State {
	case council.StateRunning, council.StateAwaiting, council.StateQueued:
		return nil, fmt.Errorf("council %s is %s: refigure it once it is over", c.Id, c.State)
	}
	council.RefreshFigures(c)
	rels, tokens, err := councilRunner.Refigure(ctx, c, data.Model)
	if err != nil {
		return nil, err
	}
	saved, err := council.Update(c.Id, func(c *council.Council) error {
		c.FigureRelations = rels
		council.RefreshFigures(c)
		return nil
	})
	if err != nil {
		return nil, err
	}
	publishCouncilChanged(saved)
	rtn := &wshrpc.CouncilRefigureRtnData{Figures: saved.Figures, Tokens: tokens}
	if strings.TrimSpace(saved.DocPath) != "" {
		path, err := council.WriteDocument(saved, "")
		if err != nil {
			return rtn, fmt.Errorf("the relations are saved, but the report was not rewritten: %w", err)
		}
		rtn.Path = path
	}
	return rtn, nil
}

// CouncilSaveDocCommand writes the council's document (the report, the whole discussion and the run facts) into its
// project, at the path asked for or the default one. It writes the file and nothing else: it never stages or commits.
// The path is kept on the council (DocPath) and announced, so the report can open the document, and the next save,
// like the one a finished council makes by itself, rewrites the same file instead of starting a -2 copy.
func (ws *WshServer) CouncilSaveDocCommand(ctx context.Context, data wshrpc.CommandCouncilSaveDocData) (*wshrpc.CouncilSaveDocRtnData, error) {
	if data.Id == "" {
		return nil, errors.New("a council id is required")
	}
	c, err := council.Load(data.Id)
	if err != nil {
		return nil, err
	}
	// a council checked before today's merge and relation rules (wsh council redoc on an old one) reads by them
	refreshed := council.RefreshFigures(c)
	path, err := council.WriteDocument(c, data.Path)
	if err != nil {
		return nil, err
	}
	if path != c.DocPath || refreshed {
		saved, err := council.Update(c.Id, func(c *council.Council) error {
			c.DocPath = path
			council.RefreshFigures(c)
			return nil
		})
		if err != nil {
			log.Printf("[council] %s: document path not kept: %v", c.Id, err)
		} else {
			publishCouncilChanged(saved)
		}
	}
	return &wshrpc.CouncilSaveDocRtnData{Path: path}, nil
}

func (ws *WshServer) CouncilRolesCommand(ctx context.Context) (*wshrpc.CouncilRolesRtnData, error) {
	return &wshrpc.CouncilRolesRtnData{Roles: council.Roles(), Groups: council.Groups()}, nil
}

func (ws *WshServer) CouncilSaveGroupCommand(ctx context.Context, data council.CouncilGroup) error {
	return council.SaveGroup(data)
}

// CouncilRateCommand keeps the person's "Was this useful?" answer on the council and adds it to the benchmark's results
// file with the council's harness version and mode. The council is saved first and announced, so the report shows the
// thanks line; if the file then cannot be written the call fails, and rating again writes it.
func (ws *WshServer) CouncilRateCommand(ctx context.Context, data wshrpc.CommandCouncilRateData) error {
	if data.Id == "" {
		return errors.New("a council id is required")
	}
	at := time.Now()
	c, err := council.SetRating(data.Id, data.Rating, at.UnixMilli())
	if err != nil {
		return err
	}
	publishCouncilChanged(c)
	return bench.AppendRating(wavebase.GetWaveDataDir(), bench.CouncilBenchRating{
		RatedAt: at.UTC().Format(time.RFC3339),
		Harness: c.Harness,
		Mode:    council.ModeOf(c),
		Council: c.Id,
		Rating:  c.Rating,
	})
}

// CouncilThumbCommand keeps the person's like or dislike on an idea or a seat's reply and announces the change. No round
// starts: the seats' next prompts and the summary read it.
func (ws *WshServer) CouncilThumbCommand(ctx context.Context, data wshrpc.CommandCouncilThumbData) error {
	if data.Id == "" {
		return errors.New("a council id is required")
	}
	c, err := council.SetThumb(data.Id, data.Item, data.Thumb)
	if err != nil {
		return err
	}
	publishCouncilChanged(c)
	return nil
}

// CouncilFinalPickCommand pins an idea or a seat's reply to the council's Report as its Final proposal, or unpins it
// (an empty item), and announces the change. No round starts and no prompt reads the pin.
func (ws *WshServer) CouncilFinalPickCommand(ctx context.Context, data wshrpc.CommandCouncilFinalPickData) error {
	if data.Id == "" {
		return errors.New("a council id is required")
	}
	c, err := council.SetFinalPick(data.Id, data.Item)
	if err != nil {
		return err
	}
	publishCouncilChanged(c)
	return nil
}

// CouncilDirectionCommand applies one move to the council's direction memory (set, pin, edit, accept, dismiss, set
// anyway, discard or unpin) and announces the change, as CouncilThumbCommand does. A refused move changed nothing and
// publishes nothing. The command is the one that publishes: Runner.Direction returns the saved council without calling
// the runner's own changed, which would announce it twice.
func (ws *WshServer) CouncilDirectionCommand(ctx context.Context, data wshrpc.CommandCouncilDirectionData) error {
	if data.Id == "" {
		return errors.New("a council id is required")
	}
	c, err := councilRunner.Direction(data.Id, council.DirectionIn{Action: data.Action, Text: data.Text, From: data.From, Entry: data.Entry})
	if err != nil {
		return err
	}
	publishCouncilChanged(c)
	return nil
}

// CouncilMemoryCommand applies one move to the council's memory entries (add, edit or remove) and announces the change.
// A refused move changed nothing and publishes nothing. The command is the one that publishes: Runner.MemoryEntry
// returns the saved council without calling the runner's own changed, which would announce it twice.
func (ws *WshServer) CouncilMemoryCommand(ctx context.Context, data wshrpc.CommandCouncilMemoryData) error {
	if data.Id == "" {
		return errors.New("a council id is required")
	}
	c, err := councilRunner.MemoryEntry(data.Id, council.EntryIn{Action: data.Action, Entry: data.Entry, Kind: data.Kind, Text: data.Text, Why: data.Why})
	if err != nil {
		return err
	}
	publishCouncilChanged(c)
	return nil
}

// ---- the benchmark ----

// councilBenchWire is what bench.Run is given beside the data dir and the options: the real calls. A test replaces it
// with fakes, so no council runs and no claude is called.
var councilBenchWire = func() bench.Funcs {
	return bench.Funcs{
		Start: benchStartCouncil, Wait: benchWaitCouncil, Judge: bench.Judge, Remind: benchRemind,
		Team: bench.RunTeam, Brainstorm: bench.RunBrainstorm,
	}
}

// benchStartCouncil starts the council a plan item built. The bench leaves the panel empty, so it is filled from the
// council's group here; without it the runner refuses the council and every row would be a failed one.
func benchStartCouncil(ctx context.Context, c *council.Council) (*council.Council, error) {
	experts, err := councilPanel(c.Group, nil)
	if err != nil {
		return nil, err
	}
	c.Experts = experts
	return councilRunner.Start(ctx, c)
}

// benchWaitCouncil waits through the queue, behind the person's own council, to the end of the bench council's run.
// A bench council never pauses; one found waiting on the person is stopped, since nobody reads it. When ctx ends the
// council is stopped too: a queued one starts on a background context and would otherwise spend tokens later with
// nobody reading it.
func benchWaitCouncil(ctx context.Context, id string) (*council.Council, error) {
	c, err := councilRunner.Wait(ctx, id)
	if ctx.Err() != nil {
		if _, serr := councilRunner.Stop(id); serr != nil {
			log.Printf("[council-bench] council %s not stopped: %v", id, serr)
		}
		return c, err
	}
	if err == nil && c.State == council.StateAwaiting {
		return councilRunner.Stop(id)
	}
	return c, err
}

// councilBenchRun is the bench running in this wavesrv. There is at most one: it spends the tokens of a whole panel
// for every item of its plan.
type councilBenchRun struct {
	cancel context.CancelFunc
	done   chan struct{} // closed once the run has ended and the next bench may start

	mu       sync.Mutex
	inflight string // the council the bench is on, "" between councils
}

var (
	councilBenchMu  sync.Mutex
	councilBenchCur *councilBenchRun
)

// councilBenchStopWait is how long Stop waits for the bench to end after cancelling it: the council in flight saves
// itself stopped within 15 seconds.
const councilBenchStopWait = 20 * time.Second

func (b *councilBenchRun) setInflight(id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.inflight = id
}

func (b *councilBenchRun) inflightId() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.inflight
}

// tracking wraps the Start and Wait of a bench so Stop knows which council is in flight. A team or brainstorm cell has
// no council to track: Stop ends it by cancelling the run's context, which RunTeam and RunBrainstorm end their agent
// on. The other calls pass through unchanged.
func (b *councilBenchRun) tracking(f bench.Funcs) bench.Funcs {
	start, wait := f.Start, f.Wait
	f.Start = func(ctx context.Context, c *council.Council) (*council.Council, error) {
		started, err := start(ctx, c)
		if err == nil && started != nil {
			b.setInflight(started.Id)
		}
		return started, err
	}
	f.Wait = func(ctx context.Context, id string) (*council.Council, error) {
		defer b.setInflight("")
		return wait(ctx, id)
	}
	return f
}

// planCouncilBench is a bench's plan over the cases in dataDir. A case named with --case that LoadCases left out comes
// back from Plan as an unknown case, so the cases it skipped, and why, travel with the error.
func planCouncilBench(dataDir string, opts bench.Options) (*wshrpc.CouncilBenchRtnData, error) {
	cases, skipped, err := bench.LoadCases(dataDir)
	if err != nil {
		return nil, err
	}
	items, estimate, err := bench.Plan(cases, opts)
	if err == nil && len(items) == 0 {
		err = errors.New("no benchmark cases to run")
	}
	if err != nil {
		if len(skipped) > 0 {
			err = fmt.Errorf("%w (%s)", err, strings.Join(skipped, "; "))
		}
		return nil, err
	}
	return &wshrpc.CouncilBenchRtnData{Items: items, Estimate: estimate, Skipped: skipped}, nil
}

// CouncilBenchCommand plans a benchmark and, without DryRun, starts it in the background and returns at once: its runs
// (a solo agent, a council, an agent team or the brainstorm skill) go one at a time (bench.Run), each ends in a line of
// the results file, and `wsh council bench results` reads them. A
// dry run prices the plan and starts nothing, so the caller asks the Token burn gate between the two calls. Only one
// bench runs at a time; a dry run still answers while it does.
func (ws *WshServer) CouncilBenchCommand(ctx context.Context, data wshrpc.CommandCouncilBenchData) (*wshrpc.CouncilBenchRtnData, error) {
	dataDir := wavebase.GetWaveDataDir()
	opts := bench.Options{Cases: data.Cases, Variants: data.Variants, Runs: data.Runs}
	if data.DryRun {
		return planCouncilBench(dataDir, opts)
	}

	councilBenchMu.Lock()
	defer councilBenchMu.Unlock()
	if councilBenchCur != nil {
		return nil, errors.New("a bench is already running; `wsh council bench stop` ends it")
	}
	plan, err := planCouncilBench(dataDir, opts)
	if err != nil {
		return nil, err
	}
	// the run outlives this request, so it gets its own context: Stop is what ends it
	runCtx, cancel := context.WithCancel(context.Background())
	run := &councilBenchRun{cancel: cancel, done: make(chan struct{})}
	councilBenchCur = run
	funcs := run.tracking(councilBenchWire())
	go func() {
		defer close(run.done)
		defer func() {
			councilBenchMu.Lock()
			councilBenchCur = nil
			councilBenchMu.Unlock()
		}()
		defer func() { panichandler.PanicHandler("council bench", recover()) }()
		defer cancel()
		if err := bench.Run(runCtx, dataDir, opts, funcs); err != nil {
			log.Printf("[council-bench] the bench ended early: %v", err)
			return
		}
		// the token cap can end a bench before its last item: Run logged that when it did
		log.Printf("[council-bench] the bench ended: %d items planned", len(plan.Items))
	}()
	return plan, nil
}

// CouncilBenchStopCommand cancels the bench and stops the council it is on, then returns once the bench has ended. The
// councils it already scored keep their lines in the results file; the one interrupted gets none. With no bench running
// it says so.
func (ws *WshServer) CouncilBenchStopCommand(ctx context.Context) (*wshrpc.CouncilBenchStopRtnData, error) {
	councilBenchMu.Lock()
	run := councilBenchCur
	councilBenchMu.Unlock()
	if run == nil {
		return &wshrpc.CouncilBenchStopRtnData{}, nil
	}
	// read the council in flight before the cancel: the cancelled Wait clears it on its way out, and on a busy machine
	// it got there first and this stopped nothing (TestCouncilBenchStop, 1 of 800 runs at GOMAXPROCS 4 and 16). A
	// council started after the read is stopped by benchWaitCouncil, which stops its own when the bench ends.
	id := run.inflightId()
	run.cancel()
	if id != "" {
		if _, err := councilRunner.Stop(id); err != nil {
			log.Printf("[council-bench] council %s not stopped: %v", id, err)
		}
	}
	select {
	case <-run.done:
	case <-ctx.Done():
	case <-time.After(councilBenchStopWait):
	}
	return &wshrpc.CouncilBenchStopRtnData{Stopped: true}, nil
}

// CouncilBenchResultsCommand reads the results file back as the table: a row per harness version, mode, variant and
// skill text for the bench runs, and per harness version and mode for the ratings, beside every run line as written
// (its matches included), in file order. A run line written before lines carried their case's mode takes it from
// cases.json (retired cases included); a line whose case is gone, or every old line when cases.json cannot be read,
// groups under no mode. With cases tagged bench.TeamPassTag (retired or not) it
// adds the go / no-go verdict on the council against the agent team; with none, no cases.json, or cases that cannot be
// read, there is no verdict (only the last is logged: the table is still the results).
func (ws *WshServer) CouncilBenchResultsCommand(ctx context.Context) (*wshrpc.CouncilBenchResultsRtnData, error) {
	dataDir := wavebase.GetWaveDataDir()
	runs, ratings, err := bench.LoadResults(dataDir)
	if err != nil {
		return nil, err
	}
	cases, _, casesErr := bench.LoadCases(dataDir)
	var modes map[string]string
	if casesErr == nil {
		modes = make(map[string]string, len(cases))
		for _, c := range cases {
			modes[c.Id] = c.Mode
		}
	}
	rtn := &wshrpc.CouncilBenchResultsRtnData{Harness: council.HarnessVersion, Runs: bench.Summarize(runs, modes), Results: runs, Ratings: bench.SummarizeRatings(ratings)}
	if rtn.Runs == nil {
		rtn.Runs = []bench.CouncilBenchRow{}
	}
	if rtn.Results == nil {
		rtn.Results = []bench.CouncilBenchResult{}
	}
	if rtn.Ratings == nil {
		rtn.Ratings = []bench.CouncilBenchRatingRow{}
	}
	if casesErr != nil {
		// a data dir with no cases.json (someone who only rates councils) has no verdict and nothing to say about it
		if !errors.Is(casesErr, fs.ErrNotExist) {
			log.Printf("[council-bench] no verdict, and old run lines have no mode: %v", casesErr)
		}
		return rtn, nil
	}
	var ids []string
	for _, c := range cases {
		if c.Tag == bench.TeamPassTag {
			ids = append(ids, c.Id)
		}
	}
	if len(ids) > 0 {
		verdict := bench.Decide(runs, ids)
		rtn.Verdict = &verdict
	}
	return rtn, nil
}

// councilBenchRejudgeJudge is the judge a rejudge calls; a test replaces it so no claude runs.
var councilBenchRejudgeJudge bench.JudgeFunc = bench.Judge

// CouncilBenchRejudgeCommand judges a bench report again as reports are judged now. With no council it lists the run
// lines that can be (bench.NeedsRejudge, a line's mode taken from cases.json when it has none) and judges nothing; with
// one, it judges that council's report against its case's current key and appends the rejudge line, which reading the
// results back puts in the run line. It refuses while a bench runs, whose own judging would be read beside it.
func (ws *WshServer) CouncilBenchRejudgeCommand(ctx context.Context, data wshrpc.CommandCouncilBenchRejudgeData) (*wshrpc.CouncilBenchRejudgeRtnData, error) {
	councilBenchMu.Lock()
	running := councilBenchCur != nil
	councilBenchMu.Unlock()
	if running {
		return nil, errors.New("a bench is running; judge its reports again once it ends")
	}
	dataDir := wavebase.GetWaveDataDir()
	runs, _, err := bench.LoadResults(dataDir)
	if err != nil {
		return nil, err
	}
	cases, _, err := bench.LoadCases(dataDir)
	if err != nil {
		return nil, err
	}
	byId := make(map[string]bench.Case, len(cases))
	for _, c := range cases {
		byId[c.Id] = c
	}
	var pending []bench.CouncilBenchResult
	for _, r := range runs {
		mode := r.Mode
		if mode == "" {
			mode = byId[r.Case].Mode
		}
		if _, known := byId[r.Case]; known && bench.NeedsRejudge(r, mode) {
			pending = append(pending, r)
		}
	}
	if data.Council == "" {
		return &wshrpc.CouncilBenchRejudgeRtnData{Pending: pending}, nil
	}
	idx := slices.IndexFunc(pending, func(r bench.CouncilBenchResult) bool { return r.Council == data.Council })
	if idx < 0 {
		return nil, fmt.Errorf("council %s is not a bench report waiting to be judged again", data.Council)
	}
	run := pending[idx]
	report, err := council.Load(run.Council)
	if err != nil {
		return nil, fmt.Errorf("loading council %s: %w", run.Council, err)
	}
	line, err := bench.Rejudge(ctx, councilBenchRejudgeJudge, byId[run.Case], run, report)
	if err != nil {
		if line.JudgeTokens > 0 {
			log.Printf("[council-bench] rejudge of %s failed after %d judge tokens: %v", run.Council, line.JudgeTokens, err)
		}
		return nil, err
	}
	if err := bench.AppendRejudge(dataDir, line); err != nil {
		return nil, err
	}
	return &wshrpc.CouncilBenchRejudgeRtnData{Line: &line}, nil
}

// The initiative a full bench reminds through, and the chunk it adds: due a month after the bench, so the council is
// measured again whenever its prompts or models have changed since.
const (
	councilBenchEffortTitle = "Council benchmark"
	councilBenchChunkLabel  = "Re-measure the council: wsh council bench"
	councilBenchRemindDays  = 30
	councilBenchRemindNote  = "Run `wsh council bench` and compare `wsh council bench results` with the row before: " +
		"recall falling at the same tokens means a prompt or model change hurt."
)

// councilBenchEfforts is the three initiative calls the reminder makes; a test fakes them.
type councilBenchEfforts struct {
	list   func(ctx context.Context) ([]*waveobj.Effort, error)
	create func(ctx context.Context, data wshrpc.CommandEffortCreateData) (*wshrpc.CommandEffortCreateRtnData, error)
	mutate func(ctx context.Context, data wshrpc.CommandEffortMutateData) (*wshrpc.CommandEffortMutateRtnData, error)
}

// benchRemind is the reminder a full bench ends with, through the same code `wsh effort` runs.
func benchRemind(ctx context.Context) error {
	ws := &WshServer{}
	return addBenchReminder(ctx, councilBenchEfforts{list: effortstore.GetAll, create: ws.EffortCreateCommand, mutate: ws.EffortMutateCommand}, time.Now())
}

// addBenchReminder puts the re-measure chunk, due councilBenchRemindDays after now, on the Council benchmark initiative,
// creating the initiative when no live one has that title. When the chunk is already there (an earlier bench's) it moves
// that one's due date and reopens it if it was closed: a chunk label is unique in an initiative, and one reminder is
// all the council needs.
func addBenchReminder(ctx context.Context, api councilBenchEfforts, now time.Time) error {
	due := now.AddDate(0, 0, councilBenchRemindDays).Format(jarvis.DueLayout)
	all, err := api.list(ctx)
	if err != nil {
		return fmt.Errorf("listing the initiatives: %w", err)
	}
	var effort *waveobj.Effort
	for _, e := range all {
		if e.Status != "archived" && strings.TrimSpace(e.Title) == councilBenchEffortTitle {
			effort = e
			break
		}
	}
	var oid string
	var ops []wshrpc.EffortOp
	if effort == nil {
		created, err := api.create(ctx, wshrpc.CommandEffortCreateData{Title: councilBenchEffortTitle})
		if err != nil {
			return fmt.Errorf("creating the %s initiative: %w", councilBenchEffortTitle, err)
		}
		oid = created.EffortOID
		ops = []wshrpc.EffortOp{{Op: "addChunk", Label: councilBenchChunkLabel, Due: due}}
	} else {
		oid = effort.OID
		idx := slices.IndexFunc(effort.Chunks, func(c waveobj.EffortChunk) bool { return c.Label == councilBenchChunkLabel })
		switch {
		case idx < 0:
			ops = []wshrpc.EffortOp{{Op: "addChunk", Label: councilBenchChunkLabel, Due: due}}
		default:
			if s := effort.Chunks[idx].Status; s == "done" || s == "skipped" {
				ops = append(ops, wshrpc.EffortOp{Op: "setChunkStatus", Chunk: councilBenchChunkLabel, Status: "pending"})
			}
			ops = append(ops, wshrpc.EffortOp{Op: "setChunkDue", Chunk: councilBenchChunkLabel, Due: due})
		}
	}
	if _, err := api.mutate(ctx, wshrpc.CommandEffortMutateData{EffortOID: oid, Ops: ops, Note: councilBenchRemindNote}); err != nil {
		return fmt.Errorf("adding the re-measure chunk to %s: %w", councilBenchEffortTitle, err)
	}
	return nil
}
