// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"strings"
	"testing"
)

func TestAnswerBoxNormalizes(t *testing.T) {
	a, err := ParseAnswer(answerWith(`,"add":[{"type":"answer","id":"a","x":1,"y":2,"question":"How many runs a day?","hint":"A number","width":400}]`), checkScene, "", false)
	if err != nil || a.Added != 1 {
		t.Fatalf("an answer box counts as one entry: %+v %v", a, err)
	}
	e := addOf(t, `[{"type":"answer","id":"a","x":1,"y":2,"question":"  How many runs a day? ","hint":" A number ","width":400}]`)[0]
	if e["type"] != "answer" || e["id"] != "a" || num(e, "x") != 1 || num(e, "y") != 2 || e["question"] != "How many runs a day?" ||
		e["hint"] != "A number" || num(e, "width") != 400 {
		t.Errorf("entry: %v", e)
	}
	// the defaults are filled in: the hint, and a width of 320
	d := addOf(t, `[{"type":"answer","id":"a","x":0,"y":0,"question":"Why?"}]`)[0]
	if d["hint"] != "Type here" || num(d, "width") != 320 {
		t.Errorf("defaults: %v", d)
	}
	if d := addOf(t, `[{"type":"answer","id":"a","x":0,"y":0,"question":"Why?","hint":"  "}]`)[0]; d["hint"] != "Type here" {
		t.Errorf("a blank hint is the default: %v", d)
	}
	for _, w := range []string{"160", "640"} {
		if e := addOf(t, `[{"type":"answer","id":"a","x":0,"y":0,"question":"Why?","width":`+w+`}]`)[0]; e["width"] == nil {
			t.Errorf("width %s passes: %v", w, e)
		}
	}
}

func TestAnswerBoxRefusals(t *testing.T) {
	cases := []struct{ name, add, wantErr string }{
		{"no x and y", `[{"type":"answer","id":"a","question":"Why?"}]`, `the answer box "a" has no x and y`},
		{"no question", `[{"type":"answer","id":"a","x":0,"y":0}]`, `the answer box "a" has no question`},
		{"a blank question", `[{"type":"answer","id":"a","x":0,"y":0,"question":"  "}]`, `the answer box "a" has no question`},
		{"width 159", `[{"type":"answer","id":"a","x":0,"y":0,"question":"Why?","width":159}]`, `the answer box "a" has width 159, not 160 to 640`},
		{"width 641", `[{"type":"answer","id":"a","x":0,"y":0,"question":"Why?","width":641}]`, `width 641, not 160 to 640`},
		{"width 0", `[{"type":"answer","id":"a","x":0,"y":0,"question":"Why?","width":0}]`, `width 0, not 160 to 640`},
		{"wrong types", `[{"type":"answer","id":"a","x":0,"y":0,"question":7}]`, `the answer box "a"'s fields have the wrong types`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := ParseAnswer(answerWith(`,"add":`+c.add), checkScene, "", false)
			if err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
			if !strings.HasPrefix(err.Error(), unusableHead) {
				t.Errorf("error %q must start %q", err, unusableHead)
			}
		})
	}
}
