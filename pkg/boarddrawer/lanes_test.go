// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

// a lane board as the drawer writes it: two lanes, three cards (one with every field, one with no kind), and an arrow
const goodLanes = `{"type":"lanes","id":"s","x":10,"y":20,"lanes":[` +
	`{"title":"RQ1 · baseline","cards":[{"id":"c1","title":"Chạy lần 1","status":"Xong","kind":"done","detail":"42%","note":"ignored"},{"id":"c2","title":"Run 2"}]},` +
	`{"title":"RQ2","cards":[{"id":"c3","title":"Run 3","status":"Chờ","kind":"waiting"}]}],` +
	`"arrows":[{"from":"c1","to":"c3","label":"feeds"}]}`

// addOf parses an answer that adds the entries and returns what Go left in add.
func addOf(t *testing.T, add string) []map[string]any {
	t.Helper()
	a, err := ParseAnswer(answerWith(`,"add":`+add), checkScene, "", false)
	if err != nil {
		t.Fatalf("refused: %v", err)
	}
	var out []map[string]any
	if err := json.Unmarshal([]byte(a.Add), &out); err != nil {
		t.Fatalf("add is not a list: %v", err)
	}
	return out
}

func TestLanesNormalizes(t *testing.T) {
	a, err := ParseAnswer(answerWith(`,"add":[`+goodLanes+`]`), checkScene, "", false)
	if err != nil || a.Added != 1 {
		t.Fatalf("a lane board counts as one entry: %+v %v", a, err)
	}
	entries := addOf(t, `[`+goodLanes+`]`)
	if len(entries) != 1 {
		t.Fatalf("a lane board stays one entry in add, Go never expands it: %v", entries)
	}
	e := entries[0]
	if e["type"] != "lanes" || e["id"] != "s" || num(e, "x") != 10 || num(e, "y") != 20 {
		t.Errorf("entry: %v", e)
	}
	if num(e, "columns") != 2 {
		t.Errorf("columns is filled in: two lanes are one row of two, got %v", e["columns"])
	}
	lanes := e["lanes"].([]any)
	cards := lanes[0].(map[string]any)["cards"].([]any)
	c1, c2 := cards[0].(map[string]any), cards[1].(map[string]any)
	if c1["fill"] != "#8ce99a" || c1["kind"] != "done" || c1["title"] != "Chạy lần 1" || c1["status"] != "Xong" || c1["detail"] != "42%" {
		t.Errorf("a card with a kind carries its §1 fill: %v", c1)
	}
	if _, has := c1["note"]; has {
		t.Errorf("an unknown key of a card is dropped: %v", c1)
	}
	if _, has := c2["fill"]; has {
		t.Errorf("a card with no kind has no fill: %v", c2)
	}
	if got := lanes[1].(map[string]any)["cards"].([]any)[0].(map[string]any)["fill"]; got != "#fcc419" {
		t.Errorf("waiting fill: %v", got)
	}
	arrows := e["arrows"].([]any)
	if len(arrows) != 1 || arrows[0].(map[string]any)["label"] != "feeds" {
		t.Errorf("arrows: %v", arrows)
	}
}

func TestLanesTrimsAndDefaultsColumns(t *testing.T) {
	var lanes []string
	for i := 1; i <= 5; i++ {
		lanes = append(lanes, fmt.Sprintf(`{"title":"  L%d  ","cards":[{"id":"c%d","title":"  T  ","status":" S ","detail":" "}]}`, i, i))
	}
	five := `{"type":"lanes","id":"s","x":0,"y":0,"lanes":[` + strings.Join(lanes, ",") + `]}`
	e := addOf(t, `[`+five+`]`)[0]
	if num(e, "columns") != 3 {
		t.Errorf("five lanes go three to a row, got %v", e["columns"])
	}
	first := e["lanes"].([]any)[0].(map[string]any)
	card := first["cards"].([]any)[0].(map[string]any)
	if first["title"] != "L1" || card["title"] != "T" || card["status"] != "S" {
		t.Errorf("words are trimmed: %v", first)
	}
	if _, has := card["detail"]; has {
		t.Errorf("a blank detail is no detail: %v", card)
	}
	four := `{"type":"lanes","id":"s","x":0,"y":0,"columns":2,"lanes":[` + strings.Join(lanes[:4], ",") + `]}`
	if got := num(addOf(t, `[`+four+`]`)[0], "columns"); got != 2 {
		t.Errorf("the columns the drawer gave stay: %v", got)
	}
	if got := num(addOf(t, `[{"type":"lanes","id":"s","x":0,"y":0,"lanes":[{"title":"A"}]}]`)[0], "columns"); got != 1 {
		t.Errorf("one lane is one column: %v", got)
	}
	// a lane with no cards still lists none
	lone := addOf(t, `[{"type":"lanes","id":"s","x":0,"y":0,"lanes":[{"title":"A"}]}]`)[0]
	if cs, ok := lone["lanes"].([]any)[0].(map[string]any)["cards"].([]any); !ok || len(cs) != 0 {
		t.Errorf("a lane with no cards has an empty list: %v", lone)
	}
}

func TestLanesKeepsOtherEntries(t *testing.T) {
	entries := addOf(t, `[{"type":"text","id":"t","x":0,"y":0,"text":"Summary"},`+goodLanes+`,{"type":"arrow","id":"ts","x":0,"y":0,"start":{"id":"t"},"end":{"id":"s"}}]`)
	if len(entries) != 3 || entries[0]["id"] != "t" || entries[1]["type"] != "lanes" || entries[2]["id"] != "ts" {
		t.Errorf("the other entries stay, in place: %v", entries)
	}
}

func lanesWith(lanes string) string {
	return `[{"type":"lanes","id":"s","x":0,"y":0,"lanes":` + lanes + `}]`
}

func TestLanesRefusals(t *testing.T) {
	cards := func(n int) string {
		var cs []string
		for i := range n {
			cs = append(cs, fmt.Sprintf(`{"id":"c%d","title":"T"}`, i))
		}
		return strings.Join(cs, ",")
	}
	manyLanes := func(n int) string {
		var ls []string
		for i := range n {
			ls = append(ls, fmt.Sprintf(`{"title":"L%d"}`, i))
		}
		return "[" + strings.Join(ls, ",") + "]"
	}
	threeLanes := func(n int) string {
		var ls []string
		for i := range 3 {
			var cs []string
			for j := range n {
				cs = append(cs, fmt.Sprintf(`{"id":"c%d-%d","title":"T"}`, i, j))
			}
			ls = append(ls, fmt.Sprintf(`{"title":"L%d","cards":[%s]}`, i, strings.Join(cs, ",")))
		}
		return "[" + strings.Join(ls, ",") + "]"
	}
	cases := []struct{ name, add, wantErr string }{
		{"no x and y", `[{"type":"lanes","id":"s","lanes":[{"title":"A"}]}]`, `the lane board "s" has no x and y`},
		{"x only", `[{"type":"lanes","id":"s","x":0,"lanes":[{"title":"A"}]}]`, `the lane board "s" has no x and y`},
		{"wrong types", `[{"type":"lanes","id":"s","x":0,"y":0,"lanes":"A"}]`, `the lane board "s"'s fields have the wrong types`},
		{"columns 0", `[{"type":"lanes","id":"s","x":0,"y":0,"columns":0,"lanes":[{"title":"A"}]}]`, `the lane board "s" has columns 0, not 1 to 6`},
		{"columns 7", `[{"type":"lanes","id":"s","x":0,"y":0,"columns":7,"lanes":[{"title":"A"}]}]`, `columns 7, not 1 to 6`},
		{"no lanes", `[{"type":"lanes","id":"s","x":0,"y":0,"lanes":[]}]`, `the lane board "s" has 0 lanes, not 1 to 12`},
		{"lanes missing", `[{"type":"lanes","id":"s","x":0,"y":0}]`, `has 0 lanes, not 1 to 12`},
		{"13 lanes", lanesWith(manyLanes(13)), `has 13 lanes, not 1 to 12`},
		{"lane with no title", lanesWith(`[{"title":"A"},{"title":"  "}]`), `the lane board "s" has lane 2 with no title`},
		{"41 cards in a lane", lanesWith(`[{"title":"A","cards":[` + cards(41) + `]}]`), `lane "A" has 41 cards, more than 40`},
		{"102 cards in all", lanesWith(threeLanes(34)), `has 102 cards in all, more than 100`},
		{"card with no id", lanesWith(`[{"title":"A","cards":[{"title":"T"}]}]`), `the lane board "s" has a card with no id (lane "A")`},
		{"card with no title", lanesWith(`[{"title":"A","cards":[{"id":"c1"}]}]`), `the lane board "s" has a card with no title (card "c1" in lane "A")`},
		{"card id twice", lanesWith(`[{"title":"A","cards":[{"id":"c1","title":"T"}]},{"title":"B","cards":[{"id":"c1","title":"U"}]}]`), `the lane board "s" uses the card id "c1" twice`},
		{"unknown kind", lanesWith(`[{"title":"A","cards":[{"id":"c1","title":"T","kind":"green"}]}]`), `card "c1" of the lane board "s" has kind "green", not one of done, bad, active, waiting`},
		{"kind in the wrong case", lanesWith(`[{"title":"A","cards":[{"id":"c1","title":"T","kind":"Done"}]}]`), `kind "Done"`},
		{"card of the wrong types", lanesWith(`[{"title":"A","cards":[{"id":1,"title":"T"}]}]`), `fields have the wrong types`},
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

	arrowCases := []struct{ name, arrows, wantErr string }{
		{"from a card that is not there", `[{"from":"zz","to":"c2"}]`, `the lane board "s" has an arrow from "zz", which is no card of it`},
		{"to a card that is not there", `[{"from":"c1","to":"zz"}]`, `an arrow to "zz", which is no card of it`},
		{"to itself", `[{"from":"c1","to":"c1"}]`, `an arrow from "c1" to itself`},
		{"without ends", `[{"from":"c1"}]`, `an arrow with no from or to`},
	}
	for _, c := range arrowCases {
		t.Run("arrow "+c.name, func(t *testing.T) {
			add := `[{"type":"lanes","id":"s","x":0,"y":0,"lanes":[{"title":"A","cards":[{"id":"c1","title":"T"},{"id":"c2","title":"U"}]}],"arrows":` + c.arrows + `}]`
			_, err := ParseAnswer(answerWith(`,"add":`+add), checkScene, "", false)
			if err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
		})
	}

	// at the limits: 12 lanes, 40 cards in a lane, 100 in all, columns 6
	if got := addOf(t, lanesWith(manyLanes(12))); len(got) != 1 {
		t.Errorf("12 lanes pass: %v", got)
	}
	if got := addOf(t, lanesWith(`[{"title":"A","cards":[`+cards(40)+`]}]`)); len(got) != 1 {
		t.Errorf("40 cards pass: %v", got)
	}
	if got := addOf(t, lanesWith(threeLanes(33))); len(got) != 1 {
		t.Errorf("99 cards pass: %v", got)
	}
}
