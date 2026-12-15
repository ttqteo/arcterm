// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/bgagents"
	"github.com/wavetermdev/waveterm/pkg/claudeaccount"
	"github.com/wavetermdev/waveterm/pkg/claudequota"
	"github.com/wavetermdev/waveterm/pkg/ctxbreakdown"
	"github.com/wavetermdev/waveterm/pkg/loadledger"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/projectscan"
	"github.com/wavetermdev/waveterm/pkg/tokengate"
	"github.com/wavetermdev/waveterm/pkg/usageinsights"
	"github.com/wavetermdev/waveterm/pkg/usagestats"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

func (ws *WshServer) GetSessionGroupCommand(ctx context.Context, data wshrpc.CommandGetSessionGroupData) (*wshrpc.CommandGetSessionGroupRtnData, error) {
	if data.Cwd == "" {
		return nil, fmt.Errorf("cwd is required")
	}
	return resolveSessionGroup(data.Cwd), nil
}

func (ws *WshServer) GetAgentTranscriptCommand(ctx context.Context, data wshrpc.CommandGetAgentTranscriptData) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	rtn, err := readAgentTranscript(data)
	if err != nil {
		return nil, fmt.Errorf("reading agent transcript: %w", err)
	}
	if data.TasksDir {
		rtn.TasksDir = agentsessions.ClaudeTasksDir(data.Path, agentsessions.ClaudeTempRoot())
	}
	if loadledger.Open() {
		// a tail or whole read of a file the window already read afresh is one a shared window would have saved
		fresh := data.FromByte == 0 && data.Before == 0 && !data.FromStart
		again := fresh && loadledger.Again("transcript", filepath.Clean(data.Path))
		if b, err := json.Marshal(rtn); err == nil {
			loadledger.Detail("getagenttranscript", transcriptReadName(data, again), len(b))
		}
	}
	return rtn, nil
}

// transcriptReadName names a transcript read for the launch load's breakdown: the read it asked for, "tasksdir" and
// "brief" when it asked for them (only the Agent tree's parent read does, subagentsstore.ts), and "again" when the
// window had already read the same file afresh.
func transcriptReadName(data wshrpc.CommandGetAgentTranscriptData, again bool) string {
	var name string
	switch {
	case data.FromByte > 0:
		name = "append"
	case data.Before > 0:
		name = "earlier"
	case data.FromStart:
		name = fmt.Sprintf("head %d", data.MaxLines)
	case data.MaxLines < 0:
		name = "whole"
	case data.MaxLines == 0:
		name = "tail default"
	default:
		name = fmt.Sprintf("tail %d", data.MaxLines)
	}
	if data.TasksDir {
		name += " tasksdir"
	}
	if data.Brief {
		name += " brief"
	}
	if again {
		name += " again"
	}
	return name
}

// GetSessionPeekCommand answers the New dialog's Quick look: a Claude session's last few prompts and answers. Any
// .jsonl path is read, as GetAgentTranscriptCommand does: Claude accounts can live in more than one config dir.
func (ws *WshServer) GetSessionPeekCommand(ctx context.Context, data wshrpc.CommandGetSessionPeekData) (*wshrpc.CommandGetSessionPeekRtnData, error) {
	if data.TranscriptPath == "" {
		return nil, fmt.Errorf("transcriptpath is required")
	}
	if !strings.HasSuffix(data.TranscriptPath, ".jsonl") {
		return nil, fmt.Errorf("transcriptpath must be a .jsonl file: %s", data.TranscriptPath)
	}
	if data.Before < 0 {
		return nil, fmt.Errorf("before must not be negative: %d", data.Before)
	}
	page, err := agentsessions.ClaudeTailPage(data.TranscriptPath, data.Count,
		agentsessions.PeekCursor{Before: data.Before, Answered: data.Answered})
	if err != nil {
		return nil, fmt.Errorf("reading session peek: %w", err)
	}
	return peekRtn(page), nil
}

// peekRtn is one page of a session's messages on the wire.
func peekRtn(page agentsessions.PeekPage) *wshrpc.CommandGetSessionPeekRtnData {
	out := make([]wshrpc.SessionPeekMessage, len(page.Messages))
	for i, m := range page.Messages {
		out[i] = wshrpc.SessionPeekMessage{Role: m.Role, Text: m.Text, Ts: m.Ts}
	}
	return &wshrpc.CommandGetSessionPeekRtnData{
		Messages: out,
		Capped:   page.Capped,
		Before:   page.Next.Before,
		Answered: page.Next.Answered,
	}
}

// ForkAgentSessionCommand answers Chat's Fork and Fork from here (agentsessions.ForkCommand). Any .jsonl path is read,
// as GetAgentTranscriptCommand does: Claude accounts can live in more than one config dir.
func (ws *WshServer) ForkAgentSessionCommand(ctx context.Context, data wshrpc.CommandForkAgentSessionData) (*wshrpc.CommandForkAgentSessionRtnData, error) {
	if !strings.HasSuffix(data.TranscriptPath, ".jsonl") {
		return nil, fmt.Errorf("not a Claude transcript (.jsonl): %q", data.TranscriptPath)
	}
	res, err := agentsessions.ForkCommand(data.TranscriptPath, data.UUID, data.Keep, wavebase.GetHomeDir())
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandForkAgentSessionRtnData{
		Command:     res.Command,
		ProjectPath: res.ProjectPath,
		ResumedPath: res.ResumedPath,
	}, nil
}

func (ws *WshServer) GetSubagentsCommand(ctx context.Context, data wshrpc.CommandGetSubagentsData) (*wshrpc.CommandGetSubagentsRtnData, error) {
	infos, err := listSubagents(data.Path, data.Counts)
	if err != nil {
		return nil, fmt.Errorf("listing subagents: %w", err)
	}
	return &wshrpc.CommandGetSubagentsRtnData{Subagents: infos}, nil
}

func usageBucketToWire(b usagestats.Bucket) wshrpc.UsageBucket {
	return wshrpc.UsageBucket{
		Harness: b.Harness, Provider: b.Provider, Model: b.Model, Day: b.Day, Session: b.Session,
		Input: b.Input, Output: b.Output, Reasoning: b.Reasoning,
		CacheRead: b.CacheRead, CacheCreate: b.CacheCreate, CacheCreate1h: b.CacheCreate1h,
		ReportedCostUsd: b.ReportedCostUsd, Msgs: b.Msgs,
	}
}

func (ws *WshServer) GetUsageStatsCommand(ctx context.Context, data wshrpc.CommandGetUsageStatsData) (*wshrpc.CommandGetUsageStatsRtnData, error) {
	buckets, metas, err := usagestats.ScanUsage(data.WindowDays)
	if err != nil {
		return nil, fmt.Errorf("scanning usage: %w", err)
	}
	buckets, metas = withKeptUsage(ctx, data.WindowDays, buckets, metas)
	out := make([]wshrpc.UsageBucket, len(buckets))
	for i, b := range buckets {
		out[i] = usageBucketToWire(b)
	}
	sessions, err := usageSessions(ctx, metas)
	if err != nil {
		return nil, fmt.Errorf("linking usage sessions to runs: %w", err)
	}
	return &wshrpc.CommandGetUsageStatsRtnData{Buckets: out, Sessions: sessions, Efforts: usageEfforts(ctx, sessions)}, nil
}

// withKeptUsage keeps what a scan of the last windowDays read and answers with the kept record of that window, so a
// session whose transcript is gone still counts and keeps its title. A failed keep or read is logged and the scan
// alone answers.
func withKeptUsage(ctx context.Context, windowDays int, buckets []usagestats.Bucket, metas []usagestats.SessionMeta) ([]usagestats.Bucket, []usagestats.SessionMeta) {
	if err := usagestats.Keep(ctx, buckets, metas); err != nil {
		log.Printf("usage: answering from the scan alone: %v", err)
		return buckets, metas
	}
	kept, keptMetas, err := usagestats.Kept(ctx, usagestats.WindowStartDay(windowDays))
	if err != nil {
		log.Printf("usage: answering from the scan alone: %v", err)
		return buckets, metas
	}
	return kept, keptMetas
}

func sessionUsageToWire(s usagestats.SessionUsage) wshrpc.UsageSession {
	models := make([]wshrpc.UsageSessionModel, len(s.Models))
	for i, m := range s.Models {
		models[i] = wshrpc.UsageSessionModel{
			Model: m.Model, Sub: m.Sub,
			Input: m.Input, Output: m.Output, CacheRead: m.CacheRead,
			CacheCreate: m.CacheCreate, CacheCreate1h: m.CacheCreate1h,
		}
	}
	var big []wshrpc.UsageBigResults
	for _, b := range s.BigResults {
		big = append(big, wshrpc.UsageBigResults{Tool: b.Tool, Sub: b.Sub, Count: b.Count, Chars: b.Chars, RereadTokens: b.RereadTokens})
	}
	return wshrpc.UsageSession{
		ID: s.ID, Title: s.Title, Project: s.Project, Models: models,
		Turns: s.Turns, SubTurns: s.SubTurns, AvgCtx: s.AvgCtx, MaxCtx: s.MaxCtx,
		ColdResumes: s.ColdResumes, ColdTokens: s.ColdTokens,
		FirstTs: s.FirstTs, LastTs: s.LastTs, BigResults: big,
	}
}

func usageLeversToWire(levers []usageinsights.Lever) []wshrpc.UsageLever {
	var out []wshrpc.UsageLever
	for _, l := range levers {
		// a lever lists its sessions as [], not null, so the frontend can map it unguarded
		sessions := make([]wshrpc.UsageLeverSession, len(l.Sessions))
		for i, s := range l.Sessions {
			sessions[i] = wshrpc.UsageLeverSession{Ref: s.Ref, ID: s.ID, Title: s.Title, SaveUsd: s.SaveUsd}
		}
		out = append(out, wshrpc.UsageLever{Key: l.Key, Count: l.Count, Tokens: l.Tokens, Sessions: sessions, Fix: l.Fix, Tabs: l.Tabs})
	}
	return out
}

func usageLeversFromWire(levers []wshrpc.UsageLever) []usageinsights.Lever {
	var out []usageinsights.Lever
	for _, l := range levers {
		sessions := make([]usageinsights.LeverSession, len(l.Sessions))
		for i, s := range l.Sessions {
			sessions[i] = usageinsights.LeverSession{Ref: s.Ref, ID: s.ID, Title: s.Title, SaveUsd: s.SaveUsd}
		}
		out = append(out, usageinsights.Lever{Key: l.Key, Count: l.Count, Tokens: l.Tokens, Sessions: sessions, Fix: l.Fix, Tabs: l.Tabs})
	}
	return out
}

func usageInsightsToWire(ins usageinsights.Insights) *wshrpc.UsageInsights {
	return &wshrpc.UsageInsights{
		Markdown: ins.Markdown, Headline: ins.Headline, Levers: usageLeversToWire(ins.Levers),
		OpusClear: ins.OpusClear, Tips: ins.Tips, SpendUsd: ins.SpendUsd,
		AnalyzedTs: ins.AnalyzedTs, WindowDays: ins.WindowDays, Model: ins.Model, Lang: ins.Lang,
	}
}

func (ws *WshServer) GetSessionUsageCommand(ctx context.Context, data wshrpc.CommandGetSessionUsageData) (*wshrpc.CommandGetSessionUsageRtnData, error) {
	sessions := usagestats.ScanSessionUsage(data.WindowDays)
	windows := usagestats.ScanSessionWindows(cutoffFromEpoch(data.FiveHourCutoff), cutoffFromEpoch(data.WeekCutoff), time.Now())
	out := make([]wshrpc.UsageSession, len(sessions))
	for i, s := range sessions {
		out[i] = sessionUsageToWire(s)
		tokens := windows.Sessions[s.ID]
		out[i].FiveHourTokens, out[i].WeekTokens = tokens[0], tokens[1]
	}
	return &wshrpc.CommandGetSessionUsageRtnData{
		Sessions:             out,
		WindowFiveHourTokens: windows.FiveHour,
		WindowWeekTokens:     windows.Week,
	}, nil
}

func (ws *WshServer) AnalyzeUsageCommand(ctx context.Context, data wshrpc.CommandAnalyzeUsageData) (*wshrpc.UsageInsights, error) {
	if strings.TrimSpace(data.Digest) == "" {
		return nil, fmt.Errorf("the usage digest is empty; there is nothing to analyse")
	}
	// the card sends the language it shows, so a run started right after picking one does not wait on the config
	// watcher to read the setting back
	lang := data.Lang
	if lang == "" {
		lang = wconfig.GetWatcher().GetFullConfig().Settings.UsageInsightsLang
	}
	req := usageinsights.Request{
		WindowDays: data.WindowDays, Digest: data.Digest, Lang: lang,
		Levers: usageLeversFromWire(data.Levers), SpendUsd: data.SpendUsd,
	}
	ins, err := usageinsights.Analyze(ctx, usageinsights.Dir(), req, time.Now)
	if err != nil {
		return nil, err
	}
	return usageInsightsToWire(ins), nil
}

func (ws *WshServer) GetUsageInsightsCommand(ctx context.Context) (*wshrpc.UsageInsights, error) {
	ins, err := usageinsights.Load(usageinsights.Dir())
	if err != nil {
		return nil, fmt.Errorf("reading the saved usage analysis: %w", err)
	}
	return usageInsightsToWire(ins), nil
}

func (ws *WshServer) GetRecentSessionsCommand(ctx context.Context, data wshrpc.CommandGetRecentSessionsData) (*wshrpc.CommandGetRecentSessionsRtnData, error) {
	page, err := agentsessions.ScanPage(agentsessions.PageOpts{
		WindowDays: data.WindowDays, Limit: data.Limit, Cursor: data.Cursor,
		Runtime: data.Runtime, ProjectPath: data.ProjectPath, Query: data.Query,
	})
	if err != nil {
		return nil, fmt.Errorf("scanning sessions: %w", err)
	}
	out := make([]wshrpc.SessionInfo, len(page.Sessions))
	for i, s := range page.Sessions {
		out[i] = wshrpc.SessionInfo{
			ID: s.ID, Runtime: s.Runtime, ProjectPath: s.ProjectPath, ProjectName: s.ProjectName,
			Branch: s.Branch, Task: s.Task, Model: s.Model, TokensTotal: s.TokensTotal,
			LastActiveTs: s.LastActiveTs, ResumeCommand: s.ResumeCommand,
			TranscriptPath: s.TranscriptPath, ResumeArgs: s.ResumeArgs,
		}
	}
	return &wshrpc.CommandGetRecentSessionsRtnData{Sessions: out, NextCursor: page.Next}, nil
}

func (ws *WshServer) GetSessionsActivityCommand(ctx context.Context, data wshrpc.CommandGetSessionsActivityData) (*wshrpc.CommandGetSessionsActivityRtnData, error) {
	page, err := agentsessions.ScanPage(agentsessions.PageOpts{
		WindowDays: data.WindowDays, Limit: data.Limit, Cursor: data.Cursor, Ids: data.Ids, ProjectPath: data.ProjectPath,
	})
	if err != nil {
		return nil, fmt.Errorf("scanning sessions: %w", err)
	}
	out := make([]wshrpc.SessionActivity, len(page.Sessions))
	for i, s := range page.Sessions {
		out[i] = sessionActivityToWire(s)
	}
	// unlinked sessions still list, just not under their run
	if err := linkSessionsToRuns(ctx, out); err != nil {
		log.Printf("sessions activity: %v", err)
	}
	return &wshrpc.CommandGetSessionsActivityRtnData{Sessions: out, NextCursor: page.Next}, nil
}

// sessionActivityToWire is a scanned session with its events; Events is never nil, which the frontend would read as
// null
func sessionActivityToWire(s agentsessions.SessionInfo) wshrpc.SessionActivity {
	evs := make([]wshrpc.SessionEvent, len(s.Events))
	for j, e := range s.Events {
		evs[j] = wshrpc.SessionEvent{Type: e.Type, Ts: e.Ts, Text: e.Text}
	}
	return wshrpc.SessionActivity{
		ID: s.ID, Runtime: s.Runtime, ProjectPath: s.ProjectPath, ProjectName: s.ProjectName,
		Branch: s.Branch, Task: s.Task, Model: s.Model, TokensTotal: s.TokensTotal,
		LastActiveTs: s.LastActiveTs, ResumeCommand: s.ResumeCommand, ResumeArgs: s.ResumeArgs,
		TranscriptPath: s.TranscriptPath,
		Status:         s.Status, StartedTs: s.StartedTs, DurationMs: s.DurationMs, Events: evs,
	}
}

func cutoffFromEpoch(sec int64) time.Time {
	if sec <= 0 {
		return time.Time{}
	}
	return time.Unix(sec, 0)
}

func (ws *WshServer) GetTranscriptUsageCommand(ctx context.Context, data wshrpc.CommandGetTranscriptUsageData) (*wshrpc.CommandGetTranscriptUsageRtnData, error) {
	buckets, err := usagestats.TranscriptUsage(data.Path)
	if err != nil {
		return nil, fmt.Errorf("scanning transcript usage: %w", err)
	}
	out := make([]wshrpc.UsageBucket, len(buckets))
	for i, b := range buckets {
		out[i] = usageBucketToWire(b)
	}
	return &wshrpc.CommandGetTranscriptUsageRtnData{Buckets: out}, nil
}

func (ws *WshServer) GetContextBreakdownCommand(ctx context.Context, data wshrpc.CommandGetContextBreakdownData) (*wshrpc.ContextBreakdown, error) {
	if strings.TrimSpace(data.Cwd) == "" {
		return nil, fmt.Errorf("no folder to read /context in")
	}
	return ctxbreakdown.Read(ctx, data.Cwd, data.Refresh)
}

func (ws *WshServer) GetCacheStatusCommand(ctx context.Context, data wshrpc.CommandGetCacheStatusData) (*wshrpc.CommandGetCacheStatusRtnData, error) {
	cw, err := usagestats.LastCacheWrite(data.Path)
	if err != nil {
		return nil, fmt.Errorf("checking cache status: %w", err)
	}
	if cw == nil {
		return &wshrpc.CommandGetCacheStatusRtnData{}, nil
	}
	return &wshrpc.CommandGetCacheStatusRtnData{LastWriteTs: cw.TS.Unix(), OneHour: cw.OneHour}, nil
}

func (ws *WshServer) GetBackgroundAgentsCommand(ctx context.Context, data wshrpc.CommandGetBackgroundAgentsData) (*wshrpc.CommandGetBackgroundAgentsRtnData, error) {
	agents, err := bgagents.List(ctx)
	if err != nil {
		return nil, fmt.Errorf("listing background agents: %w", err)
	}
	out := make([]wshrpc.BackgroundAgentData, len(agents))
	for i, a := range agents {
		out[i] = wshrpc.BackgroundAgentData{
			Id: a.ID, SessionId: a.SessionId, Cwd: a.Cwd, Kind: a.Kind,
			Name: a.Name, State: a.State, StartedTs: a.StartedTs,
		}
	}
	return &wshrpc.CommandGetBackgroundAgentsRtnData{Agents: out}, nil
}

func (ws *WshServer) RemoveBackgroundAgentCommand(ctx context.Context, data wshrpc.CommandRemoveBackgroundAgentData) error {
	if data.SessionId == "" {
		return fmt.Errorf("sessionid is required")
	}
	if err := bgagents.Remove(data.SessionId); err != nil {
		return fmt.Errorf("removing background agent: %w", err)
	}
	return nil
}

func (ws *WshServer) GetWindowTokensCommand(ctx context.Context, data wshrpc.CommandGetWindowTokensData) (*wshrpc.CommandGetWindowTokensRtnData, error) {
	cutoffs := []time.Time{cutoffFromEpoch(data.FiveHourCutoff), cutoffFromEpoch(data.WeekCutoff)}
	sums, err := usagestats.WindowTokens(cutoffs)
	if err != nil {
		return nil, fmt.Errorf("summing window tokens: %w", err)
	}
	return &wshrpc.CommandGetWindowTokensRtnData{FiveHourTokens: sums[0], WeekTokens: sums[1]}, nil
}

func costsToWire(costs []usagestats.SubagentCost) []wshrpc.SubagentCostData {
	out := make([]wshrpc.SubagentCostData, len(costs))
	for i, c := range costs {
		out[i] = wshrpc.SubagentCostData{Type: c.Type, Samples: c.Samples, Mean: c.Mean, P25: c.P25, P50: c.P50, P90: c.P90}
	}
	return out
}

// a late session burn answers this long before the request's deadline, so the reply reaches wsh before its timeout
const sessionBurnReplyMargin = time.Second

func (ws *WshServer) GetSessionBurnCommand(ctx context.Context, data wshrpc.CommandGetSessionBurnData) (*wshrpc.CommandGetSessionBurnRtnData, error) {
	if deadline, ok := ctx.Deadline(); ok {
		var cancel context.CancelFunc
		ctx, cancel = context.WithDeadline(ctx, deadline.Add(-sessionBurnReplyMargin))
		defer cancel()
	}
	b := usagestats.SessionBurn(ctx, data.Path, cutoffFromEpoch(data.FiveHourCutoff), cutoffFromEpoch(data.WeekCutoff), time.Now())
	return &wshrpc.CommandGetSessionBurnRtnData{
		Session:         b.Session,
		WindowFiveHour:  b.WindowFiveHour,
		WindowWeek:      b.WindowWeek,
		SessionFiveHour: b.SessionFiveHour,
		SessionWeek:     b.SessionWeek,
		Subagents:       b.Subagents,
		Costs:           costsToWire(b.Costs),
		Late:            b.Late,
	}, nil
}

func (ws *WshServer) GetSubagentCostsCommand(ctx context.Context) (*wshrpc.CommandGetSubagentCostsRtnData, error) {
	return &wshrpc.CommandGetSubagentCostsRtnData{Costs: costsToWire(usagestats.SubagentCosts(time.Now()))}, nil
}

func (ws *WshServer) ReviewTokenEstimatesCommand(ctx context.Context, data wshrpc.CommandReviewTokenEstimatesData) (*wshrpc.CommandReviewTokenEstimatesRtnData, error) {
	days := data.Days
	if days <= 0 {
		days = 7
	}
	now := time.Now()
	rev, err := usagestats.ReviewEstimates(tokengate.LogPath(wavebase.GetHomeDir()), days, now)
	if err != nil {
		return nil, fmt.Errorf("reviewing token estimates: %w", err)
	}
	byType := make([]wshrpc.TokenEstimateTypeReview, len(rev.ByType))
	for i, t := range rev.ByType {
		byType[i] = wshrpc.TokenEstimateTypeReview{Type: t.Type, Matched: t.Matched, MedianRatio: t.MedianRatio}
	}
	return &wshrpc.CommandReviewTokenEstimatesRtnData{
		Days:        days,
		Logged:      rev.Logged,
		Run:         rev.Run,
		Matched:     rev.Matched,
		MedianRatio: rev.MedianRatio,
		TotalRatio:  rev.TotalRatio,
		WithRange:   rev.WithRange,
		InRange:     rev.InRange,
		ByType:      byType,
		Costs:       costsToWire(usagestats.SubagentCosts(now)),
	}, nil
}

// pickerProjects is what the New project picker offers, newest first, and what the phone's New agent lists. The app's
// data dir holds folders arcterm made for its own agents (the council bench's case projects, each with dozens of
// sessions), never a project the person would register, so the picker leaves it out with the engine's worktrees.
func pickerProjects() []agentsessions.ClaudeProject {
	return agentsessions.PickerProjects(agentsessions.ScanClaudeProjects(), wavebase.GetHomeDir(), []string{orchestrate.WorktreeRoot(), wavebase.GetWaveDataDir()})
}

func (ws *WshServer) ScanClaudeProjectsCommand(ctx context.Context) (*wshrpc.CommandScanClaudeProjectsRtnData, error) {
	found := pickerProjects()
	projects := make([]wshrpc.ClaudeProjectData, 0, len(found))
	for _, p := range found {
		projects = append(projects, wshrpc.ClaudeProjectData{Path: p.Path, Name: p.Name, LastActiveTs: p.LastActiveTs, Sessions: p.Sessions})
	}
	return &wshrpc.CommandScanClaudeProjectsRtnData{Projects: projects}, nil
}

// FindProjectFoldersCommand searches the disk near the projects the picker knows, for the folders Claude Code never
// ran in. The engine's worktrees and the temp dir are left out.
func (ws *WshServer) FindProjectFoldersCommand(ctx context.Context, data wshrpc.CommandFindProjectFoldersData) (*wshrpc.CommandFindProjectFoldersRtnData, error) {
	near := make([]string, 0, len(data.Near))
	for _, n := range data.Near {
		near = append(near, wavebase.ExpandHomeDirSafe(n))
	}
	roots := projectscan.SearchRoots(near, wavebase.GetHomeDir())
	found := projectscan.Find(roots, []string{orchestrate.WorktreeRoot(), wavebase.GetWaveDataDir(), os.TempDir()})
	folders := make([]wshrpc.ProjectFolderData, 0, len(found))
	for _, f := range found {
		folders = append(folders, wshrpc.ProjectFolderData{Path: f.Path, Name: f.Name, Kind: f.Kind, ModTs: f.ModTs})
	}
	return &wshrpc.CommandFindProjectFoldersRtnData{Folders: folders}, nil
}

func (ws *WshServer) GetClaudeQuotaCommand(ctx context.Context) (*wshrpc.CommandGetClaudeQuotaRtnData, error) {
	return claudeQuotaFor(ctx, claudequota.Get), nil
}

// RefreshClaudeQuotaCommand is GetClaudeQuotaCommand asking the usage endpoint now: the Usage surface's
// refresh button. Only a 429 backoff holds it back, and RetryAt then says until when.
func (ws *WshServer) RefreshClaudeQuotaCommand(ctx context.Context) (*wshrpc.CommandGetClaudeQuotaRtnData, error) {
	return refreshClaudeQuotaFor(ctx, claudeaccount.Active(), claudequota.Refresh), nil
}

// The credentials file and Claude Code's cached answer belong to the /login account, whichever account is
// active, and the answer carries that account's email: the frontend files the numbers under it, so the /login
// row stays current while a token account runs new agents. (A setup-token cannot read the usage endpoint, 403,
// so a token account's own numbers come only from its sessions.)
func claudeQuotaFor(ctx context.Context, get func(context.Context) *claudequota.Quota) *wshrpc.CommandGetClaudeQuotaRtnData {
	return claudeQuotaAnswer(get(ctx), time.Time{})
}

// a refresh is the Usage surface's button for the active account's donut: a token account's answer is empty
// without asking anyone, as the endpoint has nothing for it
func refreshClaudeQuotaFor(ctx context.Context, active string, refresh func(context.Context) (*claudequota.Quota, time.Time)) *wshrpc.CommandGetClaudeQuotaRtnData {
	if active != "" {
		return &wshrpc.CommandGetClaudeQuotaRtnData{}
	}
	return claudeQuotaAnswer(refresh(ctx))
}

// the answer carries RetryAt even when no reading is known, so a refresh held by a 429 can say so
func claudeQuotaAnswer(q *claudequota.Quota, retryAt time.Time) *wshrpc.CommandGetClaudeQuotaRtnData {
	out := &wshrpc.CommandGetClaudeQuotaRtnData{}
	if !retryAt.IsZero() {
		out.RetryAt = retryAt.UnixMilli()
	}
	if q == nil {
		return out
	}
	out.FiveHourPct = q.FiveHourPct
	out.FiveHourReset = q.FiveHourReset
	out.WeekPct = q.WeekPct
	out.WeekReset = q.WeekReset
	for _, w := range q.ScopedWeeks {
		out.ScopedWeeks = append(out.ScopedWeeks, wshrpc.ClaudeScopedWeek{Model: w.Model, Pct: w.Pct, Reset: w.Reset})
	}
	out.CapturedAt = q.CapturedAt.UnixMilli()
	out.Source = q.Source
	out.Email = loginEmail()
	return out
}

// swapped by tests
var loginEmail = claudequota.LoginEmail

// AgentControlCommand streams what the engine sends a block's agent session for as long as the caller
// (`wsh agentctl`, held by the session's mod) stays connected.
func (ws *WshServer) AgentControlCommand(ctx context.Context, data wshrpc.CommandAgentControlData) chan wshrpc.RespOrErrorUnion[wshrpc.AgentControlMsg] {
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentControlMsg], 1)
	oref, err := waveobj.ParseORef(data.ORef)
	if err != nil || oref.OType != waveobj.OType_Block {
		ch <- wshutil.RespErr[wshrpc.AgentControlMsg](fmt.Errorf("agent control needs a block oref, got %q", data.ORef))
		close(ch)
		return ch
	}
	msgs, done := agentctl.Register(oref.OID)
	go func() {
		defer func() {
			panichandler.PanicHandler("AgentControlCommand", recover())
		}()
		defer close(ch)
		defer done()
		for {
			select {
			case <-ctx.Done():
				return
			case msg := <-msgs:
				select {
				case ch <- wshrpc.RespOrErrorUnion[wshrpc.AgentControlMsg]{Response: wshrpc.AgentControlMsg{Text: msg.Text, Compact: msg.Compact, CompactNow: msg.CompactNow, MidTurn: msg.MidTurn, Btw: msg.Btw, SideKey: msg.SideKey, SidePrompt: msg.SidePrompt, Measure: msg.Measure, McpServer: msg.McpServer, McpEnable: msg.McpEnable}}:
				case <-ctx.Done():
					return
				}
			}
		}
	}()
	return ch
}

// AgentBtwCommand hands Chat's /btw to the block's session mod, which answers it with a fork of the session and
// writes the answer as a notice. With no mod stream (pi, a mod that is not running) it errors, and Chat types
// the command into the terminal instead, where Claude Code answers it on its own screen.
func (ws *WshServer) AgentBtwCommand(ctx context.Context, data wshrpc.CommandAgentBtwData) error {
	question := strings.TrimSpace(data.Question)
	if data.BlockId == "" || question == "" {
		return fmt.Errorf("a block id and a question are required")
	}
	if !agentctl.Send(data.BlockId, agentctl.Msg{Btw: question}) {
		return fmt.Errorf("block %s has no session mod to answer a side question", data.BlockId)
	}
	return nil
}

func (ws *WshServer) StreamAgentTranscriptCommand(ctx context.Context, data wshrpc.CommandStreamAgentTranscriptData) chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate] {
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], 16)
	go func() {
		defer func() {
			panichandler.PanicHandler("StreamAgentTranscriptCommand", recover())
		}()
		defer close(ch)
		if err := streamTranscript(ctx, data.Path, data.TailLines, ch); err != nil {
			ch <- wshutil.RespErr[wshrpc.AgentTranscriptUpdate](err)
		}
	}()
	return ch
}

func (ws *WshServer) StreamAgentLiveReplyCommand(ctx context.Context, data wshrpc.CommandStreamAgentLiveReplyData) chan wshrpc.RespOrErrorUnion[wshrpc.AgentLiveReplyUpdate] {
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentLiveReplyUpdate], 16)
	go func() {
		defer func() {
			panichandler.PanicHandler("StreamAgentLiveReplyCommand", recover())
		}()
		defer close(ch)
		dir := liveReplyDir()
		path, err := liveReplyFile(dir, data.Path)
		if err == nil {
			maybeSweepLiveReplies(dir)
			err = streamLiveReply(ctx, path, ch)
		}
		if err != nil {
			ch <- wshutil.RespErr[wshrpc.AgentLiveReplyUpdate](err)
		}
	}()
	return ch
}
