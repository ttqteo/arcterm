// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The structured questions (AskUserQuestion, `wsh ask`) of the workers a conductor started (spec "Workers' questions").
// They are judged by the Gatekeeper of the initiative's project as any ask is; one it would hand to the person goes to
// the conductor as a line instead, which answers it with `wsh agents answer` or parks the chunk. pkg/jarvis owns the
// ask watcher and cannot import this package, so the two hooks it calls are set here.

func init() {
	jarvis.ConductorAskOwner = conductorAskOwner
	jarvis.ConductorEscalate = conductorEscalate
}

// conductorWorkerSource is the source an ask's row names when its worker belongs to a conductor.
const conductorWorkerSource = "Conductor's worker"

// conductorOfWorker finds the initiative whose conductor started the worker whose tab is ownerORef ("tab:<id>"): the
// tab's agent:parenttab is a tab flagged as a conductor, and that conductor's initiative carries a conductor record.
// It answers the worker's tab id and the initiative, and ok false for anything else: an ask from a block no tab owns, a
// worker an ordinary agent started, a tab nobody started.
func conductorOfWorker(ctx context.Context, ownerORef string) (workerTab string, e *waveobj.Effort, ok bool) {
	oref, err := waveobj.ParseORef(ownerORef)
	if err != nil || oref.OType != waveobj.OType_Tab {
		return "", nil, false
	}
	tab, err := wstore.DBGet[*waveobj.Tab](ctx, oref.OID)
	if err != nil || tab == nil {
		return "", nil, false
	}
	parentId := agentworker.ParentOf(tab.Meta)
	if parentId == "" {
		return "", nil, false
	}
	parent, err := wstore.DBGet[*waveobj.Tab](ctx, parentId)
	if err != nil || parent == nil {
		return "", nil, false
	}
	effortOID, isConductor := conductor.IsConductorTab(parent.Meta)
	if !isConductor || effortOID == "" {
		return "", nil, false
	}
	e, err = effortstore.Get(ctx, effortOID)
	if err != nil {
		if !errors.Is(err, wstore.ErrNotFound) {
			log.Printf("conductor: reading the initiative %s of worker %s's conductor: %v", effortOID, oref.OID, err)
		}
		return "", nil, false
	}
	if e.Conductor == nil {
		return "", nil, false
	}
	return oref.OID, e, true
}

// conductorAskOwner is jarvis.ConductorAskOwner: the channel of the initiative's project, the classifier's task, and the
// source of the attention row. An initiative whose project has no channel resolves to none, and the ask falls through to
// the other owners.
func conductorAskOwner(ctx context.Context, ownerORef string) (*waveobj.Channel, string, string) {
	_, e, ok := conductorOfWorker(ctx, ownerORef)
	if !ok {
		return nil, "", ""
	}
	ch, err := wstore.ChannelAtPath(ctx, e.Project)
	if err != nil {
		log.Printf("conductor: reading the channel of %s's project for a worker's ask: %v", e.OID, err)
		return nil, "", ""
	}
	if ch == nil {
		return nil, "", ""
	}
	return ch, conductorAskTask(e), conductorWorkerSource
}

// conductorAskTask is what the classifier is told the worker is doing: the initiative and what the conductor was handed
// to hold it to. A clause the kickoff left empty is left out.
func conductorAskTask(e *waveobj.Effort) string {
	task := "Initiative " + e.Title + "."
	if done := strings.TrimSpace(e.Conductor.Done); done != "" {
		task += " Done when: " + done + "."
	}
	if notDoing := strings.TrimSpace(e.Conductor.NotDoing); notDoing != "" {
		task += " Not doing: " + notDoing + "."
	}
	return task
}

// conductorEscalate is jarvis.ConductorEscalate: it queues the worker's ask as a line for the conductor, and answers
// true only when it is queued, so a failure leaves the ask to be posted to the person as before. The first question is
// the line; the others are named as "and N more", and answered in the same array.
func conductorEscalate(ctx context.Context, ownerORef string, data baseds.AgentAskData) bool {
	workerTab, e, ok := conductorOfWorker(ctx, ownerORef)
	if !ok || len(data.Questions) == 0 {
		return false
	}
	first := data.Questions[0]
	question := first.Question
	if more := len(data.Questions) - 1; more > 0 {
		question += fmt.Sprintf(" [and %d more]", more)
	}
	options := make([]string, len(first.Options))
	for i, o := range first.Options {
		options[i] = o.Label
	}
	if err := queueConductorLine(ctx, e.OID, conductor.AskFromWorker(workerTab, question, options)); err != nil {
		log.Printf("conductor: queueing worker %s's question for the conductor of %s: %v", workerTab, e.OID, err)
		return false
	}
	return true
}
