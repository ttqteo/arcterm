// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const lifecycleGraph = `{"direction":"LR","nodes":[{"id":"idle","label":"idle"},{"id":"busy","label":"busy","shape":"ellipse","group":"g1","backgroundColor":"#a5d8ff"},{"id":"gate","label":"ok?","shape":"diamond"}],` +
	`"edges":[{"from":"idle","to":"busy","label":"admit memory","dashed":true},{"from":"busy","to":"idle"},{"from":"busy","to":"idle","label":"crash","strokeColor":"#e03131"}],` +
	`"groups":[{"id":"g1","label":"pool"}]}`

func manyNodes(n int) string {
	parts := make([]string, n)
	for i := range parts {
		parts[i] = fmt.Sprintf(`{"id":"n%d","label":"x"}`, i)
	}
	return `{"nodes":[` + strings.Join(parts, ",") + `]}`
}

// graphWith is a graph of two nodes, a and b, with extra object members spliced in
func graphWith(members string) string {
	return `,"graph":{"nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"}]` + members + `}`
}

func TestParseAnswerGraph(t *testing.T) {
	// a graph beside add is a drawing; each node, edge and group counts as one added shape
	a, err := ParseAnswer(answerWith(`,"add":`+goodAdd+`,"graph":`+lifecycleGraph), checkScene, "", false)
	if err != nil {
		t.Fatalf("valid graph refused: %v", err)
	}
	if a.Added != 3+3+3+1 || !a.HasDrawing() || a.Edit || a.Removed != 0 {
		t.Errorf("answer: %+v", a)
	}
	if a.Graph != lifecycleGraph {
		t.Errorf("graph must carry as the compact JSON it came in: %q", a.Graph)
	}
	spaced, err := ParseAnswer(answerWith(`,"graph": {"nodes": [ {"id": "a", "label": "A b"} ]}`), checkScene, "", false)
	if err != nil || spaced.Graph != `{"nodes":[{"id":"a","label":"A b"}]}` {
		t.Errorf("a spaced graph must be compacted: %+v %v", spaced, err)
	}
	only, err := ParseAnswer(answerWith(graphWith("")), checkScene, "", false)
	if err != nil || !only.HasDrawing() || only.Added != 2 || only.Add != "" {
		t.Errorf("a graph-only answer must draw: %+v %v", only, err)
	}
	for _, none := range []string{`,"graph":null`, ``} {
		if a, err := ParseAnswer(answerWith(none+`,"add":`+goodAdd), checkScene, "", false); err != nil || a.Graph != "" || a.Added != 3 {
			t.Errorf("no graph (%q) must check as before: %+v %v", none, a, err)
		}
	}
	// a label has no word cap, as a shape's has none
	if _, err := ParseAnswer(answerWith(`,"graph":{"nodes":[{"id":"a","label":"`+longLabel+`"}]}`), checkScene, "", false); err != nil {
		t.Errorf("a long label must pass: %v", err)
	}
	// an add arrow may bind a graph node
	bound := `,"add":[{"type":"text","id":"n","x":0,"y":0,"text":"note"},{"type":"arrow","id":"na","x":0,"y":0,"start":{"id":"n"},"end":{"id":"a"}}]`
	if _, err := ParseAnswer(answerWith(graphWith("")+bound), checkScene, "", false); err != nil {
		t.Errorf("an add arrow binding a graph node must pass: %v", err)
	}
	// a node may link to a drawing on the board, or to the drawing the answer adds
	for _, target := range []string{"f2", "other", NewDrawingLink} {
		if _, err := ParseAnswer(answerWith(`,"graph":{"nodes":[{"id":"a","label":"A","link":"`+target+`"}]}`), checkScene, "", false); err != nil {
			t.Errorf("a node linking to %q must pass: %v", target, err)
		}
	}
}

func TestParseAnswerGraphRefusals(t *testing.T) {
	edit := func(fields string) string { return answerWith(`,"edit":true` + fields) }
	cases := []struct {
		name, reply string
		drawing     string
		wantErr     string
	}{
		{"unknown direction", answerWith(`,"graph":{"direction":"UP","nodes":[{"id":"a","label":"A"}]}`), "", `direction "UP"`},
		{"unknown shape", answerWith(`,"graph":{"nodes":[{"id":"a","label":"A","shape":"star"}]}`), "", `shape "star"`},
		{"node without id", answerWith(`,"graph":{"nodes":[{"label":"A"}]}`), "", "node 1 has no id"},
		{"node without label", answerWith(`,"graph":{"nodes":[{"id":"a"}]}`), "", "has no label"},
		{"node with a blank label", answerWith(`,"graph":{"nodes":[{"id":"a","label":"  "}]}`), "", "has no label"},
		{"duplicate node id", answerWith(`,"graph":{"nodes":[{"id":"a","label":"A"},{"id":"a","label":"B"}]}`), "", `"a" is used twice`},
		{"group id as a node id", answerWith(`,"graph":{"nodes":[{"id":"a","label":"A"}],"groups":[{"id":"a","label":"G"}]}`), "", `"a" is used twice`},
		{"add id as a node id", answerWith(graphWith("") + `,"add":[{"type":"text","id":"b","x":0,"y":0,"text":"t"}]`), "", `"b" is used twice`},
		{"edge to a missing node", answerWith(graphWith(`,"edges":[{"from":"a","to":"zz"}]`)), "", `"zz", which is not a node`},
		{"edge from a missing node", answerWith(graphWith(`,"edges":[{"from":"zz","to":"a"}]`)), "", `"zz", which is not a node`},
		{"self loop", answerWith(graphWith(`,"edges":[{"from":"a","to":"a"}]`)), "", "joins node \"a\" to itself"},
		{"node in a missing group", answerWith(`,"graph":{"nodes":[{"id":"a","label":"A","group":"g9"}]}`), "", `group "g9", which is not in groups`},
		{"group without id", answerWith(graphWith(`,"groups":[{"label":"G"}]`)), "", "group 1 has no id"},
		{"group without label", answerWith(graphWith(`,"groups":[{"id":"g1"}]`)), "", "has no label"},
		{"no nodes", answerWith(`,"graph":{"nodes":[]}`), "", "no nodes"},
		{"empty graph object", answerWith(`,"graph":{}`), "", "no nodes"},
		{"graph of the wrong type", answerWith(`,"graph":[]`), "", "wrong types"},
		{"a node linking off the board", answerWith(`,"graph":{"nodes":[{"id":"a","label":"A","link":"zz"}]}`), "", `"zz", which is not on the board`},
		{"201 entries across add and graph", answerWith(`,"add":` + manyAdds(1) + `,"graph":` + manyNodes(MaxShapes)), "", "201 entries"},
		{"edges count toward the cap", answerWith(`,"graph":` + strings.Replace(manyNodes(MaxShapes), `]}`, `],"edges":[{"from":"n0","to":"n1"}]}`, 1)), "", "201 entries"},
		{"a graph beside a move", answerWith(graphWith("") + `,"move":[{"drawing":"f1","x":0,"y":0}]`), "", "a move is an answer of its own"},
		{"edit with graph and update", edit(graphWith("") + `,"update":[{"id":"box","x":1}]`), "f1", "draws the drawing again"},
		{"edit with graph and remove", edit(graphWith("") + `,"remove":["wire"]`), "f1", "draws the drawing again"},
		{"edit with graph, no drawing in view", edit(graphWith("")), "", "no drawing is in view"},
		{"edit with graph, drawing gone", edit(graphWith("")), "gone", "no drawing is in view"},
		{"new drawing graph with update", answerWith(graphWith("") + `,"update":[{"id":"box","x":1}]`), "f1", "a new drawing only adds"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := ParseAnswer(c.reply, checkScene, c.drawing, false)
			if err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
			if !strings.HasPrefix(err.Error(), unusableHead) {
				t.Errorf("error %q must start %q", err, unusableHead)
			}
		})
	}
}

// an edit with a graph draws the drawing again: every shape it held counts as removed, an empty drawing's none
func TestParseAnswerGraphEditRedraws(t *testing.T) {
	scene := checkScene
	scene.Types = map[string]string{"f3": "frame"}
	for id, typ := range checkScene.Types {
		scene.Types[id] = typ
	}
	scene.Frames = map[string]string{"f1": "Cache", "f2": "API", "f3": "Empty"}
	for _, r := range []struct {
		drawing     string
		wantRemoved int
	}{{"f1", 4}, {"f2", 1}, {"f3", 0}} {
		e, err := ParseAnswer(answerWith(`,"edit":true`+graphWith("")), scene, r.drawing, false)
		if err != nil || !e.Edit || e.Graph == "" || e.Added != 2 || e.Removed != r.wantRemoved || e.DrawingId != r.drawing {
			t.Errorf("an edit with a graph of %s must pass, removing %d: %+v %v", r.drawing, r.wantRemoved, e, err)
		}
	}
	// the agent's request names the drawing it draws again
	e, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"f1"`+graphWith("")), scene, "", true)
	if err != nil || e.DrawingId != "f1" || e.Removed != 4 {
		t.Errorf("a request's graph edit of f1: %+v %v", e, err)
	}
}

// a graph never draws the model again, nor a drawing holding a locked shape; a detail on a model board it may
func TestParseAnswerGraphEditSparesModelAndLocked(t *testing.T) {
	model := checkScene
	model.Model = "f1"
	if _, err := ParseAnswer(answerWith(`,"edit":true`+graphWith("")), model, "f1", false); err == nil || !strings.Contains(err.Error(), "the board's model") {
		t.Errorf("a graph edit of the model must be refused: %v", err)
	}
	if _, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"f1"`+graphWith("")), model, "f2", false); err == nil || !strings.Contains(err.Error(), "the board's model") {
		t.Errorf("a graph edit naming the model from a detail must be refused: %v", err)
	}
	if e, err := ParseAnswer(answerWith(`,"edit":true`+graphWith("")), model, "f2", false); err != nil || e.DrawingId != "f2" || e.Removed != 1 {
		t.Errorf("a graph edit of a detail on a model board must pass: %+v %v", e, err)
	}
	if _, err := ParseAnswer(answerWith(`,"graph":`+lifecycleGraph), model, "f1", false); err != nil {
		t.Errorf("a graph as a new drawing on a model board must pass: %v", err)
	}
	if e, err := ParseAnswer(answerWith(`,"edit":true,"add":`+goodAdd), model, "f1", false); err != nil || e.DrawingId != "f1" {
		t.Errorf("an add to the model must still pass: %+v %v", e, err)
	}
	locked := checkScene
	locked.Locked = map[string]bool{"note": true}
	if _, err := ParseAnswer(answerWith(`,"edit":true`+graphWith("")), locked, "f1", false); err == nil || !strings.Contains(err.Error(), `"note", a shape the person locked`) {
		t.Errorf("a graph edit of a drawing holding a locked shape must be refused: %v", err)
	}
	if _, err := ParseAnswer(answerWith(`,"edit":true`+graphWith("")), locked, "f2", false); err != nil {
		t.Errorf("a graph edit of a drawing with no locked shape must pass: %v", err)
	}
}

// the example replies that carry a graph are the format the checker parses: each must be a usable answer, one a new
// drawing and one an edit
func TestPromptGraphExamples(t *testing.T) {
	prompt := firstPrompt(firstInput{BoardName: "b"}, turnInput{Question: "q"})
	var edits, drawings int
	for _, line := range strings.Split(prompt, "\n") {
		if !strings.HasPrefix(line, "{") || !strings.Contains(line, `"graph":`) {
			continue
		}
		// the edit example's drawing is the scene's frame f1; a new drawing ignores it
		a, err := ParseAnswer(line, checkScene, "f1", false)
		if err != nil || a.Graph == "" {
			t.Errorf("example reply is not a usable graph answer: %v\n%s", err, line)
		}
		if a.Edit {
			edits++
		} else {
			drawings++
		}
	}
	if edits == 0 || drawings == 0 {
		t.Errorf("the prompt needs a graph example for a new drawing and for an edit, found %d and %d", drawings, edits)
	}
}

// graphOf reads the graph an answer carries to the board
func graphOf(t *testing.T, a Answer) (nodes []map[string]any, whole map[string]any) {
	t.Helper()
	if err := json.Unmarshal([]byte(a.Graph), &whole); err != nil {
		t.Fatalf("the answer's graph is not an object: %v\n%s", err, a.Graph)
	}
	raw, _ := json.Marshal(whole["nodes"])
	if err := json.Unmarshal(raw, &nodes); err != nil {
		t.Fatal(err)
	}
	return nodes, whole
}

// a node with a known icon travels with the icon's elements at the origin and its group; its other keys are untouched
func TestGraphIconNodeCarriesElements(t *testing.T) {
	const in = `{"direction":"LR","nodes":[{"id":"db","label":"Orders DB","icon":"database","strokeColor":"#e03131","link":"f2","group":"g1","future":{"k":[1,2]}},` +
		`{"id":"plain","label":"Plain","shape":"ellipse","backgroundColor":"#a5d8ff"}],` +
		`"edges":[{"from":"db","to":"plain","label":"SQL","dashed":true}],"groups":[{"id":"g1","label":"pool"}]}`
	a, err := ParseAnswer(answerWith(`,"graph":`+in), checkScene, "", false)
	if err != nil {
		t.Fatalf("a graph with an icon node refused: %v", err)
	}
	if a.Added != 2+1+1 {
		t.Errorf("each node, edge and group counts as one: %+v", a)
	}
	nodes, whole := graphOf(t, a)
	db, plain := nodes[0], nodes[1]

	def := iconTable()["database"]
	els, _ := db["iconElements"].([]any)
	if len(els) != len(def.Elements) {
		t.Fatalf("%d iconElements, the table has %d", len(els), len(def.Elements))
	}
	for i, raw := range els {
		e := raw.(map[string]any)
		x0, y0, x1, y1 := shapeBounds(e)
		if x0 < -0.02 || y0 < -0.02 || x1 > 64.02 || y1 > 64.02 {
			t.Errorf("element %d leaves the 64 box: %v", i, e)
		}
		if e["strokeColor"] != "#e03131" || e["strokeWidth"] != 2.0 || e["roughness"] != 1.0 {
			t.Errorf("element %d: the node's colour, stroke width 2 and roughness 1 must be applied: %v", i, e)
		}
		for _, k := range []string{"id", "groupIds"} {
			if hasKey(e, k) {
				t.Errorf("element %d carries %q, which the board makes: %v", i, k, e)
			}
		}
		if !near(e["x"].(float64), def.Elements[i].X) || !near(e["y"].(float64), def.Elements[i].Y) {
			t.Errorf("element %d is not at the table's origin-64 place: %v vs %v", i, e, def.Elements[i])
		}
	}
	group, _ := db["iconGroup"].(string)
	if !strings.HasPrefix(group, "db-") || len(group) <= len("db-") {
		t.Errorf("iconGroup %q", group)
	}
	// every key the node had is kept, the icon's name too
	for k, want := range map[string]any{"id": "db", "label": "Orders DB", "icon": "database", "strokeColor": "#e03131", "link": "f2", "group": "g1"} {
		if db[k] != want {
			t.Errorf("node key %q = %v, want %v", k, db[k], want)
		}
	}
	if fut, _ := db["future"].(map[string]any); fut == nil || len(fut["k"].([]any)) != 2 {
		t.Errorf("a key the rewrite does not know was lost: %v", db)
	}
	// the plain node, the edges, the groups and the direction are as they came
	if hasKey(plain, "iconElements") || hasKey(plain, "iconGroup") || plain["shape"] != "ellipse" || plain["backgroundColor"] != "#a5d8ff" || len(plain) != 4 {
		t.Errorf("a plain node must not change: %v", plain)
	}
	var want map[string]any
	if err := json.Unmarshal([]byte(in), &want); err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{"direction", "edges", "groups"} {
		if !reflect.DeepEqual(whole[k], want[k]) {
			t.Errorf("graph key %q changed: %v, was %v", k, whole[k], want[k])
		}
	}
	var compact bytes.Buffer
	if err := json.Compact(&compact, []byte(a.Graph)); err != nil || compact.String() != a.Graph {
		t.Errorf("the graph is not compact JSON: %v\n%s", err, a.Graph)
	}
}

func TestGraphIconColors(t *testing.T) {
	const fill = "#a5d8ff"
	a, err := ParseAnswer(answerWith(`,"graph":{"nodes":[{"id":"n","label":"N","icon":"bot","backgroundColor":"`+fill+`"},{"id":"m","label":"M","icon":"bot"}]}`), checkScene, "", false)
	if err != nil {
		t.Fatal(err)
	}
	nodes, _ := graphOf(t, a)
	filled := 0
	for _, raw := range nodes[0]["iconElements"].([]any) {
		e := raw.(map[string]any)
		if hasKey(e, "strokeColor") {
			t.Errorf("no strokeColor was given, yet a part has %v", e["strokeColor"])
		}
		if e["backgroundColor"] == fill && e["fillStyle"] == "solid" {
			filled++
		}
	}
	if filled == 0 {
		t.Errorf("the node's backgroundColor filled no part")
	}
	// the same icon with no colours keeps the board's defaults
	for _, raw := range nodes[1]["iconElements"].([]any) {
		if e := raw.(map[string]any); hasKey(e, "strokeColor") || hasKey(e, "backgroundColor") {
			t.Errorf("a node with no colours must give plain parts: %v", e)
		}
	}
	// two nodes with the same icon do not share a group
	if nodes[0]["iconGroup"] == nodes[1]["iconGroup"] {
		t.Errorf("two icon nodes share the group %v", nodes[0]["iconGroup"])
	}
}

// a name not in the table loses its icon key: the node is drawn as a plain box and the answer is not refused
func TestGraphIconUnknownNameIsDropped(t *testing.T) {
	var buf bytes.Buffer
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	for name, icon := range map[string]string{"an unknown name": `"no-such-icon"`, "an empty name": `""`, "a number": `3`, "null": `null`, "an object": `{"name":"bot"}`} {
		a, err := ParseAnswer(answerWith(`,"graph":{"nodes":[{"id":"a","label":"A","icon":`+icon+`,"strokeColor":"#e03131"},{"id":"b","label":"B"}]}`), checkScene, "", false)
		if err != nil {
			t.Errorf("%s: the answer must not be refused: %v", name, err)
			continue
		}
		nodes, _ := graphOf(t, a)
		for _, k := range []string{"icon", "iconElements", "iconGroup"} {
			if hasKey(nodes[0], k) {
				t.Errorf("%s: the node keeps %q: %v", name, k, nodes[0])
			}
		}
		if nodes[0]["strokeColor"] != "#e03131" || nodes[0]["label"] != "A" || a.Added != 2 {
			t.Errorf("%s: the node's other keys must stay: %v", name, nodes[0])
		}
	}
	if !strings.Contains(buf.String(), "no-such-icon") {
		t.Errorf("the dropped name left no log line: %q", buf.String())
	}
}

// a graph with no icon key reaches the board byte for byte as before, key order and all
func TestGraphIconAbsentLeavesGraphUntouched(t *testing.T) {
	const in = `{"nodes":[{"label":"Z","id":"z","shape":"diamond"},{"id":"a","label":"A","zzz":1,"aaa":2}],"direction":"BT","edges":[{"to":"a","from":"z"}]}`
	a, err := ParseAnswer(answerWith(`,"graph":`+in), checkScene, "", false)
	if err != nil || a.Graph != in {
		t.Errorf("graph %q, want it untouched (%v)", a.Graph, err)
	}
}

// icons ride along in an edit that draws the drawing again
func TestGraphIconInAnEdit(t *testing.T) {
	a, err := ParseAnswer(answerWith(`,"edit":true,"graph":{"nodes":[{"id":"a","label":"A","icon":"key"},{"id":"b","label":"B"}]}`), checkScene, "f1", false)
	if err != nil || !a.Edit || a.Added != 2 || a.Removed != 4 {
		t.Fatalf("an edit with an icon graph: %+v %v", a, err)
	}
	if nodes, _ := graphOf(t, a); !hasKey(nodes[0], "iconElements") {
		t.Errorf("the edit's graph lost its icon: %s", a.Graph)
	}
}

func TestDrawerDeliversAGraph(t *testing.T) {
	const graph = `{"direction":"LR","nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"}],"edges":[{"from":"a","to":"b","label":"go"}]}`
	for _, c := range []struct {
		name, answer, drawing, wantDrawing string
		wantRemoved                        int
	}{
		{"a new drawing", `{"title":"Flow","graph":` + graph + `}`, "", "", 0},
		{"an edit", `{"title":"Flow, again","edit":true,"graph":` + graph + `}`, "f1", "f1", 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			f := newFake(reply(c.answer))
			f.files["b1"] = framedSceneFile
			d := New(f.deps())
			f.landsAnswers(d, board)
			if _, err := d.Ask(board, wshrpc.BoardTurn{Kind: KindAsk, Question: "Draw the flow.", DrawingId: c.drawing}); err != nil {
				t.Fatal(err)
			}
			got := settled(t, f, d).Turns[0]
			if got.State != StateAnswered || got.Added != 3 || got.Removed != c.wantRemoved {
				t.Errorf("turn: %+v", got)
			}
			if len(f.delivered) != 1 || f.delivered[0].Graph != graph || f.delivered[0].Add != "" || f.delivered[0].DrawingId != c.wantDrawing {
				t.Errorf("delivered: %+v", f.delivered)
			}
		})
	}
}
