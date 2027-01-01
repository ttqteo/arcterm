// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The person's own marks on an agent, seen and set from their other machine: the pin and the mark for later. Both live on
// a workspace's meta (`session:pins`, `session:later`), session id -> when it was set, and the cockpit here writes them
// too (pinstore.ts, laterstore.ts), so the two machines show one set.

// maxPins is the cockpit's cap on pinned agents (pinmodel.ts PIN_CAP), counted as there over the agents that have a row.
const maxPins = 5

// rowSession is the session id a row's marks are filed under, "" for an agent that has written no transcript yet.
func rowSession(row *agentRow) string {
	return wcore.SessionIdOfTranscript(row.status.TranscriptPath)
}

// sessionMarks is every workspace's pins and later marks.
func sessionMarks(ctx context.Context) (pins, later map[string]int64, err error) {
	workspaces, err := wstore.DBGetAllObjsByTypeShared[*waveobj.Workspace](ctx, waveobj.OType_Workspace)
	if err != nil {
		return nil, nil, fmt.Errorf("loading workspaces: %w", err)
	}
	pins, later = map[string]int64{}, map[string]int64{}
	for _, ws := range workspaces {
		for key, into := range map[string]map[string]int64{waveobj.MetaKey_SessionPins: pins, waveobj.MetaKey_SessionLater: later} {
			marks, _ := ws.Meta[key].(map[string]any)
			for session := range marks {
				into[session] = metaMillis(marks, session)
			}
		}
	}
	return pins, later, nil
}

// peerPin pins an agent, by the rules of the row menu here (agenttree.tsx pinMenuItem): a run's lead or worker stands with
// its run and takes none, and past the cap the pin is refused, naming the oldest to drop.
func peerPin(ctx context.Context, facts *agentRosterFacts, rows []agentRow, target *agentRow) error {
	if run := ownerRun(facts.Runs, target.TabId); run != nil && (isRunWorker(run) || run.DagORef != "") {
		return fmt.Errorf("%q works for a run, and its row stays with the run", target.Name)
	}
	pins, _, err := sessionMarks(ctx)
	if err != nil {
		return err
	}
	session := rowSession(target)
	if pins[session] == 0 {
		count := 0
		var oldest *agentRow
		for i := range rows {
			at := pins[rowSession(&rows[i])]
			if at == 0 {
				continue
			}
			count++
			if oldest == nil || at < pins[rowSession(oldest)] {
				oldest = &rows[i]
			}
		}
		if count >= maxPins {
			return fmt.Errorf("pin limit is %d: unpin %q, the oldest pin, before pinning another", maxPins, shownName(oldest))
		}
	}
	return setSessionMark(ctx, target, waveobj.MetaKey_SessionPins, 0)
}

// peerMarkLater marks an agent for later, dated at (0: now). A run's worker has no such mark here either.
func peerMarkLater(ctx context.Context, facts *agentRosterFacts, target *agentRow, at int64) error {
	if isRunWorker(ownerRun(facts.Runs, target.TabId)) {
		return fmt.Errorf("%q works for a run: mark the run's lead instead", target.Name)
	}
	return setSessionMark(ctx, target, waveobj.MetaKey_SessionLater, at)
}

// shownName is the name a row goes by: the one the person gave it, its task's title, else its tab's name.
func shownName(row *agentRow) string {
	for _, name := range []string{row.label, row.Title} {
		if name != "" {
			return name
		}
	}
	return row.Name
}

// setSessionMark files target's session under key on its workspace, dated at (0: now). One filed already keeps its time.
func setSessionMark(ctx context.Context, target *agentRow, key string, at int64) error {
	session := rowSession(target)
	if session == "" {
		return errors.New("it has no conversation yet: send it a message first")
	}
	workspaceId, err := findCloseWorkspace(ctx, target.TabId)
	if err != nil {
		return fmt.Errorf("finding its workspace: %w", err)
	}
	if workspaceId == "" {
		return errors.New("its tab is in no workspace")
	}
	if at <= 0 {
		at = time.Now().UnixMilli()
	}
	return updateSessionMarks(ctx, workspaceId, key, func(marks map[string]any) {
		if _, filed := marks[session]; !filed {
			marks[session] = at
		}
	})
}

// clearSessionMark takes session's mark under key off every workspace that holds one.
func clearSessionMark(ctx context.Context, key, session string) error {
	workspaces, err := wstore.DBGetAllObjsByTypeShared[*waveobj.Workspace](ctx, waveobj.OType_Workspace)
	if err != nil {
		return fmt.Errorf("loading workspaces: %w", err)
	}
	for _, ws := range workspaces {
		marks, _ := ws.Meta[key].(map[string]any)
		if _, filed := marks[session]; !filed {
			continue
		}
		if err := updateSessionMarks(ctx, ws.OID, key, func(marks map[string]any) { delete(marks, session) }); err != nil {
			return err
		}
	}
	return nil
}

// updateSessionMarks edits the marks a workspace holds under key and tells the cockpit here, which redraws its own rows.
func updateSessionMarks(ctx context.Context, workspaceId, key string, edit func(marks map[string]any)) error {
	err := wstore.DBUpdateFn(ctx, workspaceId, func(ws *waveobj.Workspace) {
		held, _ := ws.Meta[key].(map[string]any)
		marks := maps.Clone(held)
		if marks == nil {
			marks = map[string]any{}
		}
		edit(marks)
		if ws.Meta == nil {
			ws.Meta = waveobj.MetaMapType{}
		}
		if len(marks) == 0 {
			delete(ws.Meta, key)
		} else {
			ws.Meta[key] = marks
		}
	})
	if err != nil {
		return fmt.Errorf("writing %s: %w", key, err)
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Workspace, workspaceId))
	return nil
}
