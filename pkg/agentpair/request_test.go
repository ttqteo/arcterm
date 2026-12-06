// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"strings"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// requests collects what the manager asked the cockpit to open
type requests struct {
	mu  sync.Mutex
	got []wshrpc.PairJudgeRequestData
}

func (q *requests) list() []wshrpc.PairJudgeRequestData {
	q.mu.Lock()
	defer q.mu.Unlock()
	return append([]wshrpc.PairJudgeRequestData(nil), q.got...)
}

func listenRequests(r *rig) *requests {
	q := &requests{}
	r.m.PublishRequest = func(d wshrpc.PairJudgeRequestData) {
		q.mu.Lock()
		q.got = append(q.got, d)
		q.mu.Unlock()
	}
	return q
}

func offered(r *rig, tab string) {
	r.link.agent(tab).beforePrompt = fakeReplyAt{uuid: "rec-42", text: "42 tier-1 misses.\nThe rest below.", ts: 1_500_000}
}

// the request waits for the turn it was made in: the pair it opens must see the agent past its closing line
func TestRequestJudgeOpensAtTheTurnEndOnTheOfferedReply(t *testing.T) {
	r := newRig(t)
	q := listenRequests(r)
	offered(r, "w")
	got, err := r.m.RequestJudge(ctx, "w")
	if err != nil {
		t.Fatalf("RequestJudge: %v", err)
	}
	if got.From != "rec-42" || got.Reply != "42 tier-1 misses." || got.ReplyTs != 1_500_000 || got.WorkerTab != "w" {
		t.Fatalf("RequestJudge = %+v", got)
	}
	if !r.m.Watches("w") {
		t.Fatal("a tab that asked for a judge is not watched: its turn end would never reach the manager")
	}
	if n := len(q.list()); n != 0 {
		t.Fatalf("%d requests published before the turn ended", n)
	}
	r.reply("w", "Asked for a judge.")
	if want := []wshrpc.PairJudgeRequestData{{WorkerTab: "w", From: "rec-42"}}; !equalRequests(q.list(), want) {
		t.Fatalf("published %+v, want %+v", q.list(), want)
	}
	if r.m.Watches("w") {
		t.Fatal("the request stays after its turn end")
	}
	r.reply("w", "Another turn.")
	if n := len(q.list()); n != 1 {
		t.Fatalf("the next turn end published again: %d requests", n)
	}
}

func TestRequestJudgeRefusesWhatCannotBeJudged(t *testing.T) {
	r := newRig(t)
	pi := r.link.add("p", "Pi agent")
	pi.harness = "pi"
	pi.beforePrompt = fakeReplyAt{uuid: "x", text: "a reply"}
	r.link.add("n", "No reply yet")
	offered(r, "w")
	r.paired("a reply")
	for _, c := range []struct{ tab, want string }{
		{"p", "only a claude agent"},
		{"w", "already in a pair"},
		{"n", "no reply of yours"},
		{"gone", "not an agent"},
	} {
		if _, err := r.m.RequestJudge(ctx, c.tab); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("RequestJudge(%s) = %v, want an error with %q", c.tab, err, c.want)
		}
	}
}

// a request whose turn runs past the limit drops with a word to the person; one already taken, or a newer one, stays
func TestRequestJudgeExpiresWithAWord(t *testing.T) {
	r := newRig(t)
	q := listenRequests(r)
	offered(r, "w")
	if _, err := r.m.RequestJudge(ctx, "w"); err != nil {
		t.Fatalf("RequestJudge: %v", err)
	}
	at := r.m.requests["w"].at
	r.m.expireRequest("w", at-1) // an older request's timer
	if len(q.list()) != 0 || !r.m.Watches("w") {
		t.Fatal("an older request's timer dropped the newer one")
	}
	r.m.expireRequest("w", at)
	if want := []wshrpc.PairJudgeRequestData{{WorkerTab: "w", From: "rec-42", Expired: true}}; !equalRequests(q.list(), want) {
		t.Fatalf("published %+v, want %+v", q.list(), want)
	}
	r.reply("w", "Finally done.")
	if n := len(q.list()); n != 1 {
		t.Fatalf("an expired request opened a judge: %d requests", n)
	}
}

// a closed tab, and a tab the person paired meanwhile, drop the request without opening anything
func TestRequestJudgeDropsOnCloseAndOnAPair(t *testing.T) {
	r := newRig(t)
	q := listenRequests(r)
	offered(r, "w")
	if _, err := r.m.RequestJudge(ctx, "w"); err != nil {
		t.Fatalf("RequestJudge: %v", err)
	}
	r.m.CloseWorker("w")
	if r.m.Watches("w") {
		t.Fatal("a closed tab's request stays")
	}

	r2 := newRig(t)
	q2 := listenRequests(r2)
	offered(r2, "w")
	if _, err := r2.m.RequestJudge(ctx, "w"); err != nil {
		t.Fatalf("RequestJudge: %v", err)
	}
	r2.paired("the reply the person pressed ⚖ under")
	r2.reply("w", "Done.")
	if len(q.list())+len(q2.list()) != 0 {
		t.Fatalf("published %+v / %+v, want nothing", q.list(), q2.list())
	}
}

func TestJudgeEstimateReadsTheNewestFinishedPairs(t *testing.T) {
	r := newRig(t)
	st := store{dir: r.dir}
	save := func(id, state string, judgeTokens bool, tokens, updated int64) {
		t.Helper()
		p := &Pair{Id: id, State: state, JudgeTokens: judgeTokens, Tokens: tokens, UpdatedTs: updated}
		if err := st.save(p); err != nil {
			t.Fatalf("save: %v", err)
		}
	}
	save("a", StateEnded, true, 400_000, 1)
	save("b", StateEnded, true, 1_000_000, 2)
	est, err := r.m.JudgeEstimate()
	if err != nil {
		t.Fatalf("JudgeEstimate: %v", err)
	}
	if *est != (wshrpc.CommandPairEstimateRtnData{Samples: 2, Cap: DefaultTokenCap}) {
		t.Fatalf("under three pairs: %+v, want only the count and the cap", *est)
	}
	save("c", StateStopped, true, 2_000_000, 3)
	save("d", StateRelaying, true, 9_000_000, 4) // still running
	save("e", StateEnded, false, 9_000_000, 5)   // counted the worker too
	save("f", StateEnded, true, 0, 6)            // a judge that never answered
	save("g", StateEnded, true, 600_000, 7)
	for i := range estimatePairs - 1 { // newer pairs push the oldest, "a", out
		save("n"+string(rune('a'+i)), StateEnded, true, 1_200_000, int64(10+i))
	}
	est, err = r.m.JudgeEstimate()
	if err != nil {
		t.Fatalf("JudgeEstimate: %v", err)
	}
	if est.Samples != estimatePairs || est.Cap != DefaultTokenCap {
		t.Fatalf("Samples %d Cap %d, want %d and the cap", est.Samples, est.Cap, estimatePairs)
	}
	// the newest twenty: nineteen at 1.2M and "g" at 600k ("b" and "c" are older than them)
	if est.P25 != 1_200_000 || est.P50 != 1_200_000 || est.P90 != 1_200_000 || est.Mean != (19*1_200_000+600_000)/20 {
		t.Fatalf("estimate %+v", *est)
	}
}

func equalRequests(a, b []wshrpc.PairJudgeRequestData) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}
