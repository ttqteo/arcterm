// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package research

import (
	"context"
	"errors"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestCheckIgnore(t *testing.T) {
	f := newCheckFixture(t)
	against := limitSetA
	c := openChecks(t, storePath(t), answering(func(prompt string) string {
		return reply([]item{{Quote: "52 cases", Entry: "12.40", Breaks: idOf(t, prompt, against)}}, nil)
	}))
	f.run(c, "paper.md")
	key := f.fill(c, 0).Result.Sentences[0].Key
	before := c.Version(f.root)
	if err := c.Ignore(f.root, "paper.md", key, true); err != nil {
		t.Fatal(err)
	}
	if c.Version(f.root) == before {
		t.Error("the version did not move")
	}
	ignored := func() bool {
		t.Helper()
		return f.fill(c, 0).Result.Sentences[0].Ignored
	}
	if !ignored() {
		t.Fatal("not ignored")
	}
	f.run(c, "paper.md")
	if !ignored() {
		t.Error("lapsed over a new check")
	}

	// the sentence changes
	f.write("paper.md", "The set solves 52 cases and the baseline 40.\n")
	f.run(c, "paper.md")
	if ignored() {
		t.Error("held over a changed sentence")
	}
	f.write("paper.md", overClaim+"\n")
	f.run(c, "paper.md")
	if !ignored() {
		t.Error("the Ignore was forgotten")
	}

	// the same sentence against another limit
	against = limitSets
	f.run(c, "paper.md")
	if ignored() {
		t.Error("held against another limit")
	}

	// the limit changes
	against = limitSetA + " thôi"
	f.ledger.Experiments[0].Limits[0].Text = against
	f.ledger.Experiments[1].Limits[1].Text = against
	f.run(c, "paper.md")
	if ignored() {
		t.Error("held over a changed limit")
	}

	// taken back
	against = limitSetA
	f.ledger.Experiments[0].Limits[0].Text = against
	f.ledger.Experiments[1].Limits[1].Text = against
	f.run(c, "paper.md")
	if err := c.Ignore(f.root, "paper.md", key, false); err != nil {
		t.Fatal(err)
	}
	if ignored() {
		t.Error("still ignored")
	}
	if err := c.Ignore(f.root, "other.md", key, true); err == nil {
		t.Error("ignored on a paper never checked")
	}
}

func TestCheckOutOfDate(t *testing.T) {
	f := newCheckFixture(t)
	c := openChecks(t, storePath(t), answering(func(string) string { return reply(nil, nil) }))
	f.run(c, "paper.md")
	changed := func() []string { return f.fill(c, 0).Result.Changed }

	f.write("paper.md", "# Results\r\n\r\n"+overClaim+"\r\n\r\n"+fineClaim+" Generation two already wins.\r\n")
	f.write(".arc/research.yaml", "experiments: []\r\n")
	if got := changed(); len(got) != 0 {
		t.Errorf("line ends alone: %v", got)
	}
	f.write("paper.md", "Other.\n")
	if got := changed(); !reflect.DeepEqual(got, []string{"the paper"}) {
		t.Errorf("paper: %v", got)
	}
	f.run(c, "paper.md")
	f.write(".arc/research.yaml", "experiments: [] # edited\n")
	if got := changed(); !reflect.DeepEqual(got, []string{"the ledger"}) {
		t.Errorf("ledger: %v", got)
	}
	f.run(c, "paper.md")
	f.ledger.Experiments[0].Conclusion[0].Text = "Khác."
	if got := changed(); !reflect.DeepEqual(got, []string{"PREREG.md 12.40, part 9"}) {
		t.Errorf("passage: %v", got)
	}
	f.run(c, "paper.md")
	f.ledger.Experiments[1].Rule[0].Text = "Rule reworded again."
	f.ledger.Experiments[1].Forbidden = []wshrpc.ResearchPassage{{Where: "PREREG.md 12.41, part 12", Text: "Mới."}}
	want := []string{"PREREG.md 12.41, part 1", "PREREG.md 12.41, part 11", "PREREG.md 12.41, part 12"}
	if got := changed(); !reflect.DeepEqual(got, want) {
		t.Errorf("new and gone: %v", got)
	}
}

func TestCheckNotRead(t *testing.T) {
	f := newCheckFixture(t)
	f.addPaper("tex/main.tex", "\\input{numbers}\n\\input{chapters/one}\n% \\input{old}\nText.\n")
	f.addPaper("tex/chapters/one.tex", "One.\n")
	c := openChecks(t, storePath(t), answering(func(string) string { return reply(nil, nil) }))
	f.run(c, "tex/main.tex")
	notRead := func() []string { return f.fill(c, 1).Result.NotRead }
	if got := notRead(); !reflect.DeepEqual(got, []string{"numbers", "chapters/one"}) {
		t.Errorf("notread %v", got)
	}
	f.run(c, "tex/chapters/one.tex")
	if got := notRead(); !reflect.DeepEqual(got, []string{"numbers"}) {
		t.Errorf("notread after the chapter's check %v", got)
	}
}

// blocked is a runner that ends only when it is cancelled or released.
func blocked(release chan string) Runner {
	return func(ctx context.Context, _, _ string) (string, error) {
		select {
		case text := <-release:
			return text, nil
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}
}

func TestCheckStop(t *testing.T) {
	f := newCheckFixture(t)
	release := make(chan string)
	c := openChecks(t, storePath(t), blocked(release))
	if err := c.Start(f.ledger, "paper.md"); err != nil {
		t.Fatal(err)
	}
	if p := f.fill(c, 0); !p.Running || p.StartTs == 0 {
		t.Fatalf("paper %+v", p)
	}
	if err := c.Start(f.ledger, "paper.md"); err == nil {
		t.Error("a second start was not refused")
	}
	c.mu.Lock()
	fl := c.flights[checkKey(f.root, "paper.md")]
	c.mu.Unlock()
	before := c.Version(f.root)
	c.Stop(f.root, "paper.md")
	<-fl.done
	if p := f.fill(c, 0); p.Running || p.StartTs != 0 || p.LastEnd != "stopped" || p.LastError != "" || p.LastEndTs == 0 || p.Result != nil {
		t.Errorf("paper %+v", p)
	}
	if c.Version(f.root) == before {
		t.Error("the version did not move")
	}
	c.Stop(f.root, "paper.md") // nothing running
	if err := c.Start(f.ledger, "paper.md"); err != nil {
		t.Errorf("start after stop: %v", err)
	}
	release <- reply(nil, nil)
	waitCheck(c, f.root, "paper.md")
	if p := f.fill(c, 0); p.LastEnd != "" || p.LastEndTs != 0 || p.Result == nil {
		t.Errorf("paper %+v", p)
	}
}

func TestCheckFailureKeepsResult(t *testing.T) {
	f := newCheckFixture(t)
	var fail error
	c := openChecks(t, storePath(t), func(context.Context, string, string) (string, error) {
		return reply(nil, []item{{Quote: "52 cases", Entry: "12.40"}}), fail
	})
	f.run(c, "paper.md")
	fail = errors.New("claude: rate limited")
	f.run(c, "paper.md")
	p := f.fill(c, 0)
	if p.LastEnd != "failed" || p.LastError != "claude: rate limited" || p.Result == nil || len(p.Result.Sentences) != 1 {
		t.Errorf("paper %+v", p)
	}
	fail = nil
	f.run(c, "paper.md")
	if p := f.fill(c, 0); p.LastEnd != "" || p.LastError != "" {
		t.Errorf("paper %+v", p)
	}
}

func TestCheckTimeout(t *testing.T) {
	f := newCheckFixture(t)
	c, err := OpenChecks(storePath(t), blocked(nil), time.Millisecond)
	if err != nil {
		t.Fatal(err)
	}
	f.run(c, "paper.md")
	if p := f.fill(c, 0); p.LastEnd != "failed" || p.LastError != "timed out after 1ms" {
		t.Errorf("paper %+v", p)
	}
}

func TestCheckRefused(t *testing.T) {
	f := newCheckFixture(t)
	c := openChecks(t, storePath(t), answering(func(string) string { return reply(nil, nil) }))
	refused := func(name, paper string) {
		t.Helper()
		if err := c.Start(f.ledger, paper); err == nil {
			t.Errorf("%s: started", name)
		}
	}
	refused("not in papers", "other.md")
	f.ledger.Papers[0].Error = "the file is missing"
	refused("paper in error", "paper.md")
	f.ledger.Papers[0].Error = ""
	f.ledger.Error, f.ledger.ErrorLine = "did not find expected key", 39
	if err := c.Start(f.ledger, "paper.md"); err == nil || !strings.HasSuffix(err.Error(), "fix it first: line 39: did not find expected key") {
		t.Errorf("ledger does not parse: err = %v", err)
	}
	f.ledger.ErrorLine = 0
	if err := c.Start(f.ledger, "paper.md"); err == nil || !strings.HasSuffix(err.Error(), "fix it first: did not find expected key") {
		t.Errorf("no line: err = %v", err)
	}
	f.ledger.Error = ""
	f.ledger.Experiments = f.ledger.Experiments[3:]
	refused("no fit entry", "paper.md")
}

func TestCheckReload(t *testing.T) {
	f := newCheckFixture(t)
	path := storePath(t)
	c := openChecks(t, path, answering(func(prompt string) string {
		return reply([]item{{Quote: "52 cases", Entry: "12.40", Breaks: idOf(t, prompt, limitSetA)}}, nil)
	}))
	f.run(c, "paper.md")
	key := f.fill(c, 0).Result.Sentences[0].Key
	if err := c.Ignore(f.root, "paper.md", key, true); err != nil {
		t.Fatal(err)
	}
	c.run = blocked(nil)
	if err := c.Start(f.ledger, "paper.md"); err != nil {
		t.Fatal(err)
	}
	defer c.Stop(f.root, "paper.md")

	again := openChecks(t, path, nil)
	p := f.fill(again, 0)
	if p.Running || p.LastEnd != "failed" || p.LastError != "arcterm restarted while the check ran" || p.LastEndTs == 0 {
		t.Errorf("paper %+v", p)
	}
	if p.Result == nil || len(p.Result.Sentences) != 1 || !p.Result.Sentences[0].Ignored || len(p.Result.Changed) != 0 {
		t.Errorf("result %+v", p.Result)
	}
	if again.Version(f.root) == 0 {
		t.Error("a version after a restart must not repeat the first one")
	}
}

func TestCheckUnreadableStore(t *testing.T) {
	path := storePath(t)
	if err := os.WriteFile(path, []byte("nonsense"), 0o600); err != nil {
		t.Fatal(err)
	}
	c, err := OpenChecks(path, nil, 0)
	if err == nil || c == nil {
		t.Fatalf("checks %v, err %v", c, err)
	}
}
