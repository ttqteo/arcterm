package brainstormcheck

import (
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// The openings a transcript reader matches must be how the filled prompts really begin.
func TestOpeningsBeginThePrompts(t *testing.T) {
	o := Openings()
	if len(o) != 2 || o[0] == "" || o[1] == "" || o[0] == o[1] {
		t.Fatalf("Openings() = %q, want two distinct non-empty lines", o)
	}
	if got := Prompt("spec.md", "report.md"); !strings.HasPrefix(got, o[0]) {
		t.Errorf("the builder check's prompt does not begin with %q", o[0])
	}
	if !strings.HasPrefix(judgePromptTemplate, o[1]) || strings.Contains(o[1], "[") || strings.Contains(o[1], "%") {
		t.Errorf("the judge's opening %q is not a placeholder-free start of its template", o[1])
	}
}

func TestPromptFillsBothPaths(t *testing.T) {
	spec := filepath.Join("proj", "docs", "spec.md")
	report := filepath.Join("tmp", "report-uuid.md")
	got := Prompt(spec, report)

	if m := regexp.MustCompile(`\[[A-Z_]+\]`).FindString(got); m != "" {
		t.Fatalf("prompt left placeholder %s", m)
	}
	if !strings.Contains(got, "Read "+spec) {
		t.Errorf("prompt does not name the spec path %q", spec)
	}
	if want := "wsh jarvis complete --report " + report; !strings.Contains(got, want) {
		t.Errorf("prompt does not carry the complete command %q", want)
	}
	if !strings.Contains(got, "Write your report to "+report) {
		t.Errorf("prompt does not tell the reviewer to write its report to %q", report)
	}
	if !strings.Contains(got, "nothing important left") || !strings.Contains(got, "Change no file") {
		t.Errorf("prompt lost the empty-report allowance or the read-only rule")
	}
}

func TestReportPathBesideTheBrainstormFile(t *testing.T) {
	file := filepath.Join("proj", ".superpowers", "brainstorm", "topic", "brainstorm.json")
	want := filepath.Join("proj", ".superpowers", "brainstorm", "topic", "builder-check.md")
	if got := ReportPath(file); got != want {
		t.Fatalf("ReportPath = %q, want %q", got, want)
	}
}

func TestLine(t *testing.T) {
	if got, want := Line("/p/topic/builder-check.md"), "brainstorm: builder questions /p/topic/builder-check.md"; got != want {
		t.Fatalf("Line = %q, want %q", got, want)
	}
}

func TestSessionReading(t *testing.T) {
	cases := []struct {
		name string
		meta waveobj.MetaMapType
		want bool
	}{
		{"nil meta", nil, false},
		{"no record", waveobj.MetaMapType{"display:name": "scout"}, false},
		{"a builder check reading", waveobj.MetaMapType{waveobj.MetaKey_BrainstormCheckState: StateReading}, true},
		{"a judge reading", waveobj.MetaMapType{waveobj.MetaKey_BrainstormJudgeState: StateReading}, true},
		{"both reading", waveobj.MetaMapType{waveobj.MetaKey_BrainstormCheckState: StateReading, waveobj.MetaKey_BrainstormJudgeState: StateReading}, true},
		{"a check that answered", waveobj.MetaMapType{waveobj.MetaKey_BrainstormCheckState: "answered"}, false},
		{"a check that failed beside a judge that stopped", waveobj.MetaMapType{waveobj.MetaKey_BrainstormCheckState: "failed", waveobj.MetaKey_BrainstormJudgeState: "stopped"}, false},
		{"a check answered, a judge still reading", waveobj.MetaMapType{waveobj.MetaKey_BrainstormCheckState: "answered", waveobj.MetaKey_BrainstormJudgeState: StateReading}, true},
	}
	for _, c := range cases {
		if got := SessionReading(c.meta); got != c.want {
			t.Errorf("%s: SessionReading = %v, want %v", c.name, got, c.want)
		}
	}
	if StateReading != "reading" {
		t.Errorf("StateReading = %q: the tab records already hold the word", StateReading)
	}
}
