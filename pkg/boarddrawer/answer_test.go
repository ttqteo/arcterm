// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strings"
	"testing"
)

// checkScene holds two drawings: f1 (box, note, link, wire) and f2 (other), and the loose shape loose.
var checkScene = Scene{
	Types: map[string]string{
		"box": "rectangle", "note": "text", "link": "arrow", "wire": "line", "f1": "frame",
		"other": "rectangle", "f2": "frame", "loose": "ellipse",
	},
	Frames:  map[string]string{"f1": "Cache", "f2": "API"},
	FrameOf: map[string]string{"box": "f1", "note": "f1", "link": "f1", "wire": "f1", "other": "f2"},
	Shapes:  6,
}

// a label far longer than the prompt asks for: Arc counts no words, so it passes on any board
const longLabel = "VIỆC KẾ TIẾP: ký kế hoạch kiểm 14 ca (§13.10), trễ từ 28/11, rồi chạy biến thể lành và cổng packet A"

const goodAdd = `[{"type":"rectangle","id":"a","x":0,"y":300,"width":10,"height":10,"label":{"text":"A"}}, {"type":"text","id":"b","x":0,"y":340,"text":"note"},{"type":"arrow","id":"ab","x":0,"y":300,"start":{"id":"a"},"end":{"id":"b"}}]`

func answerWith(fields string) string {
	return `{"title":"wavesrv, opened up"` + fields + `}`
}

func manyAdds(n int) string {
	parts := make([]string, n)
	for i := range parts {
		parts[i] = fmt.Sprintf(`{"type":"text","id":"s%d","x":0,"y":0,"text":"x"}`, i)
	}
	return "[" + strings.Join(parts, ",") + "]"
}

func TestParseAnswer(t *testing.T) {
	// an edit whose add, update and remove stay in the drawing in view
	a, err := ParseAnswer("```json\n"+answerWith(`,"edit":true,"add":`+goodAdd+`,"update":[{"id":"box", "x":40,"label":"wavesrv"},{"id":"note","text":"hi","strokeColor":"#e03131"}],"remove":["wire"]`)+"\n```", checkScene, "f1", false)
	if err != nil {
		t.Fatalf("valid answer refused: %v", err)
	}
	if !a.Edit || a.Title != "wavesrv, opened up" || a.Added != 3 || a.Changed != 2 || a.Removed != 1 || a.Question {
		t.Errorf("answer: %+v", a)
	}
	for name, s := range map[string]string{"add": a.Add, "update": a.Update} {
		if !strings.HasPrefix(s, "[") || strings.Contains(s, ", ") || strings.Contains(s, "\n") {
			t.Errorf("%s is not a compact array: %q", name, s)
		}
	}
	if len(a.Remove) != 1 || a.Remove[0] != "wire" {
		t.Errorf("remove: %v", a.Remove)
	}

	// a reply key (words) and an elsewhere key are ignored: words alone draw nothing and flag nothing, and the turn
	// decides what that means
	words, err := ParseAnswer(`{"reply":"No drawing needed.","elsewhere":true}`, checkScene, "", false)
	if err != nil || words.HasDrawing() || words.Question || words.Add != "" || words.Update != "" || words.Title != "" {
		t.Errorf("words only must be valid with no drawing and no question: %+v %v", words, err)
	}
	q, err := ParseAnswer(`{"question":true}`, checkScene, "", false)
	if err != nil || !q.Question || q.HasDrawing() {
		t.Errorf("a question flag must pass as a question: %+v %v", q, err)
	}
	// a new drawing that only adds, with or without a drawing in view
	for _, inView := range []string{"", "f1"} {
		if a, err := ParseAnswer(`{"title":"x","add":`+goodAdd+`}`, checkScene, inView, false); err != nil || a.Added != 3 || a.Edit {
			t.Errorf("a new drawing (in view %q) must pass: %+v %v", inView, a, err)
		}
	}
	at := fmt.Sprintf(`,"add":[{"type":"rectangle","id":"a","label":{"text":%q}},{"type":"text","id":"b","text":%q}],"update":[{"id":"note","text":%q},{"id":"box","label":%q}]`,
		longLabel, longLabel, longLabel, longLabel)
	if _, err := ParseAnswer(answerWith(`,"edit":true`+at), checkScene, "f1", false); err != nil {
		t.Errorf("a long text or label must pass on an ordinary board: %v", err)
	}

	edit := func(fields string) string { return answerWith(`,"edit":true` + fields) }
	cases := []struct {
		name, reply, drawing, wantErr string
	}{
		{"blank output", "  \n", "", "without a reply"},
		{"question with a drawing", `{"question":true,"title":"x","add":` + goodAdd + `}`, "", "flags a question and also changes"},
		{"question of the wrong type", `{"question":"yes"}`, "", "wrong types"},
		{"prose around", "Here:\n" + answerWith(""), "", "not one JSON object"},
		{"two objects", answerWith("") + answerWith(""), "", "not one JSON object"},
		{"an array", `[` + answerWith("") + `]`, "", "not one JSON object"},
		{"update id not in scene", answerWith(`,"update":[{"id":"nope","x":1}]`), "", `"nope", which is not on the board`},
		{"text on a non-text element", answerWith(`,"update":[{"id":"box","text":"hi"}]`), "", `text on "box"`},
		{"label on a text element", answerWith(`,"update":[{"id":"note","label":"hi"}]`), "", `label on "note"`},
		{"label on a line", answerWith(`,"update":[{"id":"wire","label":"hi"}]`), "", `label on "wire"`},
		{"unknown update key", answerWith(`,"update":[{"id":"box","angle":2}]`), "", `"angle"`},
		{"update key of the wrong type", answerWith(`,"update":[{"id":"box","x":"left"}]`), "", `"x" is not a number`},
		{"update without id", answerWith(`,"update":[{"x":1}]`), "", "has no id"},
		{"update twice", answerWith(`,"update":[{"id":"box","x":1},{"id":"box","y":1}]`), "", `"box" twice`},
		{"remove id not in scene", answerWith(`,"remove":["gone"]`), "", `remove names "gone"`},
		{"arrow binding outside add", answerWith(`,"add":[{"type":"arrow","id":"x","start":{"id":"box"}}]`), "", `binds to "box"`},
		{"bad add type", answerWith(`,"add":[{"type":"star","id":"a"}]`), "", `type "star"`},
		{"add without id", answerWith(`,"add":[{"type":"text","text":"x"}]`), "", "has no id"},
		{"add id twice", answerWith(`,"add":[{"type":"text","id":"a"},{"type":"ellipse","id":"a"}]`), "", "used twice"},
		{"drawing without a title", `{"add":` + goodAdd + `}`, "", "no title"},
		{"wrong field types", `{"remove":[1]}`, "", "wrong types"},
		{"edit with no drawing in view", edit(`,"add":` + goodAdd), "", "no drawing is in view"},
		{"edit of a drawing no longer on the board", edit(`,"add":` + goodAdd), "gone", "no drawing is in view"},
		{"edit of a shape's id as the drawing", edit(`,"add":` + goodAdd), "box", "no drawing is in view"},
		{"edit updating another drawing's shape", edit(`,"update":[{"id":"other","x":1}]`), "f1", `"other", which is outside the drawing`},
		{"edit removing a loose shape", edit(`,"remove":["loose"]`), "f1", `"loose", which is outside the drawing`},
		{"edit updating its frame", edit(`,"update":[{"id":"f1","x":1}]`), "f1", `"f1", a drawing's frame`},
		{"new drawing that updates", answerWith(`,"update":[{"id":"box","x":1}]`), "f1", "a new drawing only adds"},
		{"new drawing that removes", answerWith(`,"remove":["loose"]`), "", "a new drawing only adds"},
		{"201 adds", answerWith(`,"add":` + manyAdds(MaxShapes+1)), "", "201 entries"},
		{"201 adds in an edit", edit(`,"add":` + manyAdds(MaxShapes+1)), "f1", "201 entries"},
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

	// the 40-add limit is gone on every board: only the 200 entries of the whole answer cap an ordinary board's adds
	for _, n := range []int{40, 41, MaxShapes} {
		if a, err := ParseAnswer(answerWith(`,"add":`+manyAdds(n)), checkScene, "", false); err != nil || a.Added != n {
			t.Errorf("%d adds in a new drawing must pass: %+v %v", n, a, err)
		}
		if a, err := ParseAnswer(answerWith(`,"edit":true,"add":`+manyAdds(n)), checkScene, "f1", false); err != nil || a.Added != n {
			t.Errorf("%d adds in an edit must pass: %+v %v", n, a, err)
		}
	}
	// an edit that touches no shape draws nothing, so it has no drawing to keep to, wherever it points
	if a, err := ParseAnswer(`{"edit":true,"question":true}`, checkScene, "", false); err != nil || !a.Question || a.HasDrawing() {
		t.Errorf("a flagged question with a stray edit key must pass as a question: %+v %v", a, err)
	}
}

// the agent's request has no drawing in view: its edit names the drawing it changes, any drawing on the board
func TestParseAnswerRequestPicksTheDrawing(t *testing.T) {
	a, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"f2","update":[{"id":"other","x":1}]`), checkScene, "", true)
	if err != nil || !a.Edit || a.DrawingId != "f2" || a.Changed != 1 {
		t.Fatalf("a request's edit of f2 must pass: %+v %v", a, err)
	}
	// a new drawing still only adds, and stays new
	if a, err := ParseAnswer(answerWith(`,"add":`+goodAdd), checkScene, "", true); err != nil || a.Edit || a.DrawingId != "" {
		t.Errorf("a request's new drawing must pass: %+v %v", a, err)
	}
	// a person's ask edits only the drawing in view: a drawing key there is ignored
	if a, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"f2","update":[{"id":"box","x":1}]`), checkScene, "f1", false); err != nil || a.DrawingId != "f1" {
		t.Errorf("an ask's edit stays on the drawing in view: %+v %v", a, err)
	}
	edit := func(fields string) string { return answerWith(`,"edit":true` + fields) }
	cases := []struct{ name, reply, wantErr string }{
		{"no drawing key", edit(`,"update":[{"id":"other","x":1}]`), "names none"},
		{"a drawing that is gone", edit(`,"drawing":"gone","update":[{"id":"other","x":1}]`), `"gone", which is no drawing`},
		{"a shape as the drawing", edit(`,"drawing":"box","update":[{"id":"other","x":1}]`), `"box", which is no drawing`},
		{"a shape of another drawing", edit(`,"drawing":"f2","update":[{"id":"box","x":1}]`), `"box", which is outside the drawing`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if _, err := ParseAnswer(c.reply, checkScene, "", true); err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
		})
	}
}

// an edit that removes its own frame deletes the whole drawing: every shape in it, then the frame; Removed counts both
func TestParseAnswerDeletesAWholeDrawing(t *testing.T) {
	a, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"f1","remove":["f1"]`), checkScene, "", true)
	if err != nil || a.DrawingId != "f1" || a.Removed != 5 {
		t.Fatalf("deleting f1: %+v %v", a, err)
	}
	if want := []string{"box", "link", "note", "wire", "f1"}; strings.Join(a.Remove, ",") != strings.Join(want, ",") {
		t.Errorf("remove: %v, want %v", a.Remove, want)
	}
	// the person's ask deletes the drawing in view the same way
	if a, err := ParseAnswer(answerWith(`,"edit":true,"remove":["f2","other"]`), checkScene, "f2", false); err != nil || a.Removed != 2 ||
		strings.Join(a.Remove, ",") != "other,f2" {
		t.Errorf("deleting f2 in view: %+v %v", a, err)
	}
	cases := []struct{ name, reply, drawing, wantErr string }{
		{"and adds to it", answerWith(`,"edit":true,"add":` + goodAdd + `,"remove":["f1"]`), "f1", "deletes the drawing"},
		{"and updates it", answerWith(`,"edit":true,"update":[{"id":"box","x":1}],"remove":["f1"]`), "f1", "deletes the drawing"},
		{"and a shape outside it", answerWith(`,"edit":true,"remove":["f2","box"]`), "f1", `"box", which is outside the drawings it deletes`},
		{"and a loose shape", answerWith(`,"edit":true,"remove":["f1","loose"]`), "f1", `"loose", which is outside`},
		{"as a new drawing", answerWith(`,"remove":["f1"]`), "f1", "a new drawing only adds"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if _, err := ParseAnswer(c.reply, checkScene, c.drawing, false); err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
		})
	}
}

func TestParseAnswerMovesDrawingsWhole(t *testing.T) {
	// the agent's "put both in a column": every drawing it names moves, with no drawing key and no edit
	a, err := ParseAnswer(`{"title":"in a column","move":[{"drawing":"f1","x":0,"y":0},{"drawing":"f2","x":0,"y":800}]}`,
		checkScene, "", true)
	if err != nil || a.Changed != 2 || a.DrawingId != "f1" || a.Add != "" || a.Update != "" || len(a.Remove) != 0 {
		t.Fatalf("moving two drawings: %+v %v", a, err)
	}
	if a.Move != `[{"drawing":"f1","x":0,"y":0},{"drawing":"f2","x":0,"y":800}]` {
		t.Errorf("move: %s", a.Move)
	}
	if _, err := routeAnswer(a, "the agent's request"); err != nil {
		t.Errorf("a move is drawn, not %v", err)
	}
	// the person's ask, with a drawing in view, and no title: one is given
	if a, err := ParseAnswer(`{"edit":true,"move":[{"drawing":"f2","x":-40.5,"y":12}]}`, checkScene, "f1", false); err != nil ||
		a.Title != "moved a drawing" || a.Changed != 1 || a.DrawingId != "f2" {
		t.Errorf("moving one drawing: %+v %v", a, err)
	}
	cases := []struct{ name, reply, wantErr string }{
		{"a shape, not a frame", `{"title":"t","move":[{"drawing":"box","x":0,"y":0}]}`, "no drawing's frame"},
		{"no y", `{"title":"t","move":[{"drawing":"f1","x":0}]}`, "has no x or y"},
		{"twice", `{"title":"t","move":[{"drawing":"f1","x":0,"y":0},{"drawing":"f1","x":5,"y":0}]}`, "twice"},
		{"and adds", `{"title":"t","add":` + goodAdd + `,"move":[{"drawing":"f1","x":0,"y":0}]}`, "a move is an answer of its own"},
		{"and updates", `{"title":"t","edit":true,"update":[{"id":"box","x":1}],"move":[{"drawing":"f1","x":0,"y":0}]}`, "answer of its own"},
		{"and a question", `{"question":true,"move":[{"drawing":"f1","x":0,"y":0}]}`, "flags a question"},
		{"not an object", `{"title":"t","move":["f1"]}`, "is not {"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if _, err := ParseAnswer(c.reply, checkScene, "", true); err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
		})
	}
}

func TestParseAnswerRefusesARedrawnDrawing(t *testing.T) {
	// "put the drawings in a column" answered by drawing API again
	if _, err := ParseAnswer(`{"title":" api ","add":`+goodAdd+`}`, checkScene, "", true); err == nil ||
		!strings.Contains(err.Error(), `a drawing titled "API" is already on the board (f2)`) {
		t.Errorf("a new drawing titled like f2: %v", err)
	}
	// an edit keeps its drawing's title, and a new drawing with a title of its own lands
	if _, err := ParseAnswer(`{"title":"API","edit":true,"add":`+goodAdd+`}`, checkScene, "f2", false); err != nil {
		t.Errorf("an edit of API: %v", err)
	}
	if _, err := ParseAnswer(`{"title":"API, simpler","add":`+goodAdd+`}`, checkScene, "", true); err != nil {
		t.Errorf("a new drawing: %v", err)
	}
}

// emptyScene has f1 (box) and three empty drawings, e1..e3, as a board is left after their shapes were removed alone.
var emptyScene = Scene{
	Types:   map[string]string{"f1": "frame", "box": "rectangle", "e1": "frame", "e2": "frame", "e3": "frame"},
	Frames:  map[string]string{"f1": "Cache", "e1": "Part 1", "e2": "Part 2", "e3": "Part 2 (fixed)"},
	FrameOf: map[string]string{"box": "f1"},
	Shapes:  1,
}

// An empty drawing is deleted like any other, and one answer deletes several: the agent's "delete the empty frames"
// used to fail as "drew nothing", since the frame was not counted.
func TestParseAnswerDeletesEmptyAndSeveralDrawings(t *testing.T) {
	a, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"e1","remove":["e1"]`), emptyScene, "", true)
	if err != nil || !a.HasDrawing() || a.Removed != 1 || strings.Join(a.Remove, ",") != "e1" || a.DrawingId != "e1" {
		t.Fatalf("one empty drawing: %+v %v", a, err)
	}
	if _, err := routeAnswer(a, "the agent's request"); err != nil {
		t.Errorf("deleting an empty drawing is drawn, not %v", err)
	}
	// no drawing key: an agent's delete names the frames it removes
	a, err = ParseAnswer(answerWith(`,"edit":true,"remove":["e1","e2","e3","e2"]`), emptyScene, "", true)
	if err != nil || a.Removed != 3 || strings.Join(a.Remove, ",") != "e1,e2,e3" || a.DrawingId != "e1" {
		t.Fatalf("three empty drawings: %+v %v", a, err)
	}
	a, err = ParseAnswer(answerWith(`,"edit":true,"remove":["e2","f1"]`), emptyScene, "", true)
	if err != nil || strings.Join(a.Remove, ",") != "e2,box,f1" || a.Removed != 3 {
		t.Fatalf("an empty and a full drawing: %+v %v", a, err)
	}
	if _, err := ParseAnswer(answerWith(`,"edit":true,"add":`+goodAdd+`,"remove":["e1"]`), emptyScene, "", true); err == nil ||
		!strings.Contains(err.Error(), "deletes the drawing") {
		t.Errorf("a delete that also adds is refused, got %v", err)
	}
}

// bigScene is one drawing, f1, of n shapes s0..s(n-1): a whole answer can reach MaxShapes only as an edit of it.
func bigScene(n int) Scene {
	s := Scene{
		Types: map[string]string{"f1": "frame"}, Frames: map[string]string{"f1": "Big"}, FrameOf: map[string]string{}, Shapes: n,
	}
	for i := 0; i < n; i++ {
		id := fmt.Sprintf("s%d", i)
		s.Types[id], s.FrameOf[id] = "rectangle", "f1"
	}
	return s
}

// MaxShapes caps the whole answer across add, update and remove, on an ordinary board: 200 adds of a new drawing pass,
// 201 do not
func TestParseAnswerCapsTheWholeAnswer(t *testing.T) {
	scene := bigScene(MaxShapes)
	entries := func(adds, updates, removes int) string {
		upd := make([]string, updates)
		for i := range upd {
			upd[i] = fmt.Sprintf(`{"id":"s%d","x":1}`, i)
		}
		rem := make([]string, removes)
		for i := range rem {
			rem[i] = fmt.Sprintf("%q", fmt.Sprintf("s%d", updates+i))
		}
		return fmt.Sprintf(`,"edit":true,"add":%s,"update":[%s],"remove":[%s]`, manyAdds(adds), strings.Join(upd, ","), strings.Join(rem, ","))
	}
	// 40 + 80 + 80
	a, err := ParseAnswer(answerWith(entries(40, 80, 80)), scene, "f1", false)
	if err != nil || a.Added+a.Changed+a.Removed != MaxShapes {
		t.Errorf("%d entries in an edit must pass: %+v %v", MaxShapes, a, err)
	}
	_, err = ParseAnswer(answerWith(entries(40, 81, 80)), scene, "f1", false)
	if err == nil || !strings.Contains(err.Error(), "201 entries") || !strings.HasPrefix(err.Error(), unusableHead) {
		t.Errorf("201 entries in an edit: %v", err)
	}
	if a, err := ParseAnswer(answerWith(`,"add":`+manyAdds(MaxShapes)), scene, "", false); err != nil || a.Added != MaxShapes {
		t.Errorf("%d adds in a new drawing must pass: %+v %v", MaxShapes, a, err)
	}
	_, err = ParseAnswer(answerWith(`,"add":`+manyAdds(MaxShapes+1)), scene, "", false)
	if err == nil || !strings.Contains(err.Error(), "201 entries") {
		t.Errorf("201 adds in a new drawing: %v", err)
	}
}

// a chart is one entry of the 200, however many shapes Arc lays out for it
func TestParseAnswerChartCountsOnceTowardTheEntryLimit(t *testing.T) {
	chart := `{"type":"chart","id":"c%d","kind":"bar","x":0,"y":0,"data":[["a",1],["b",2],["c",3],["d",4]]}`
	parts := make([]string, MaxShapes)
	for i := range parts {
		parts[i] = fmt.Sprintf(chart, i)
	}
	a, err := ParseAnswer(answerWith(`,"add":[`+strings.Join(parts, ",")+`]`), checkScene, "", false)
	if err != nil || a.Added != MaxShapes {
		t.Fatalf("%d charts must pass as %d adds: %+v %v", MaxShapes, MaxShapes, a, err)
	}
	if n := strings.Count(a.Add, `"type":"rectangle"`); n <= MaxShapes {
		t.Errorf("the charts must still land as the shapes they lay out, got %d rectangles", n)
	}
	more := append(parts, fmt.Sprintf(chart, MaxShapes))
	if _, err := ParseAnswer(answerWith(`,"add":[`+strings.Join(more, ",")+`]`), checkScene, "", false); err == nil || !strings.Contains(err.Error(), "201 entries") {
		t.Errorf("201 charts: %v", err)
	}
}

// what a parsed answer does to its turn: the person's own ask may be flagged, a line that must be drawn never is
func TestParseAnswerRoutes(t *testing.T) {
	drawing := Answer{Title: "t", Add: "[]", Added: 1}
	question := Answer{Question: true}
	words := Answer{}

	if got, err := routeAnswer(drawing, ""); err != nil || !got.HasDrawing() || got.Question {
		t.Errorf("a drawing stays a drawing: %+v %v", got, err)
	}
	if got, err := routeAnswer(question, ""); err != nil || !got.Question {
		t.Errorf("a flagged ask is a question: %+v %v", got, err)
	}
	if got, err := routeAnswer(words, ""); err != nil || !got.Question || got.HasDrawing() {
		t.Errorf("an ask answered with nothing is a question, never dropped: %+v %v", got, err)
	}

	const what = "the agent's request"
	if got, err := routeAnswer(drawing, what); err != nil || !got.HasDrawing() {
		t.Errorf("a request answered with a drawing passes: %+v %v", got, err)
	}
	for name, a := range map[string]Answer{"a question flag": question, "nothing": words} {
		_, err := routeAnswer(a, what)
		if err == nil || !strings.Contains(err.Error(), "could not draw "+what) {
			t.Errorf("a request answered with %s must fail as undrawable, got %v", name, err)
		}
	}
}

// A link names a shape or a drawing on the board, or @new for the drawing the answer itself adds; setting one may touch
// a shape of any drawing, so an overview box links to the detail drawn for it in the same turn.
func TestParseAnswerLinks(t *testing.T) {
	newWithLink := answerWith(`,"add":` + goodAdd + `,"update":[{"id":"box","link":"@new"}]`)
	a, err := ParseAnswer(newWithLink, checkScene, "", true)
	if err != nil || a.Edit || a.Added != 3 || a.Changed != 1 || !strings.Contains(a.Update, `"link":"@new"`) {
		t.Fatalf("a new drawing linked from a box of f1: %+v %v", a, err)
	}
	// a link in add goes back to a drawing on the board
	back := `[{"type":"rectangle","id":"back","x":0,"y":0,"width":10,"height":10,"label":{"text":"back"},"link":"f1"}]`
	if _, err := ParseAnswer(answerWith(`,"add":`+back), checkScene, "", true); err != nil {
		t.Errorf("an added box linking to f1: %v", err)
	}
	// an edit of f2 may link a box of f1 to f2
	if _, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"f2","update":[{"id":"other","x":1},{"id":"box","link":"f2"}]`), checkScene, "", true); err != nil {
		t.Errorf("an edit linking a box of another drawing: %v", err)
	}
	// clearing a link
	if _, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"f1","update":[{"id":"box","link":""}]`), checkScene, "", true); err != nil {
		t.Errorf("clearing a link: %v", err)
	}
	cases := []struct{ name, reply, wantErr string }{
		{"to nothing on the board", answerWith(`,"add":` + goodAdd + `,"update":[{"id":"box","link":"nope"}]`), `"nope", which is not on the board`},
		{"@new in an edit", answerWith(`,"edit":true,"drawing":"f1","update":[{"id":"box","link":"@new"}]`), "draws no new drawing"},
		{"@new in an add with no drawing", answerWith(`,"update":[{"id":"box","link":"@new"}]`), "draws no new drawing"},
		{"links alone as a new drawing", answerWith(`,"update":[{"id":"box","link":"f2"}]`), "only sets links, which is an edit"},
		{"a move outside the drawing", answerWith(`,"edit":true,"drawing":"f2","update":[{"id":"box","link":"f2","x":5}]`), `"box", which is outside the drawing`},
		{"a new drawing that moves a shape", answerWith(`,"add":` + goodAdd + `,"update":[{"id":"box","x":5}]`), "a new drawing only adds"},
		{"a link that is not a string", answerWith(`,"add":` + goodAdd + `,"update":[{"id":"box","link":3}]`), `"link" is not a string`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if _, err := ParseAnswer(c.reply, checkScene, "", true); err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
		})
	}
}

// modelScene is a model board: m1 is the model frame (a, and keep, which the person locked) and f2 a detail drawing (d)
// beside it.
var modelScene = Scene{
	Types: map[string]string{
		"m1": "frame", "a": "rectangle", "keep": "ellipse", "f2": "frame", "d": "rectangle", "loose": "text",
	},
	Frames:  map[string]string{"m1": "Method", "f2": "Detail"},
	FrameOf: map[string]string{"a": "m1", "keep": "m1", "d": "f2"},
	Shapes:  4,
	Model:   "m1",
	Locked:  map[string]bool{"keep": true},
}

// a model board has no cap at all: 300 entries in one answer, a move of more than 200 drawings
func TestParseAnswerModelBoardHasNoCaps(t *testing.T) {
	a, err := ParseAnswer(answerWith(`,"edit":true,"add":`+manyAdds(300)), modelScene, "m1", false)
	if err != nil || a.Added != 300 || a.DrawingId != "m1" {
		t.Errorf("300 adds on a model board must pass: %+v %v", a, err)
	}
	// 300 entries across add and remove
	big := bigScene(100)
	big.Model = "f1"
	var rem []string
	for i := 0; i < 100; i++ {
		rem = append(rem, fmt.Sprintf("%q", fmt.Sprintf("s%d", i)))
	}
	if a, err := ParseAnswer(answerWith(`,"edit":true,"add":`+manyAdds(200)+`,"remove":[`+strings.Join(rem, ",")+`]`), big, "f1", false); err != nil ||
		a.Added+a.Removed != 300 {
		t.Errorf("300 entries across add and remove on a model board must pass: %+v %v", a, err)
	}
	// the same answer on an ordinary board is refused
	ordinary := bigScene(100)
	if _, err := ParseAnswer(answerWith(`,"edit":true,"add":`+manyAdds(200)+`,"remove":[`+strings.Join(rem, ",")+`]`), ordinary, "f1", false); err == nil ||
		!strings.Contains(err.Error(), "300 entries") {
		t.Errorf("300 entries on an ordinary board: %v", err)
	}

	// a move names more than 200 drawings
	crowded := Scene{Types: map[string]string{}, Frames: map[string]string{}, FrameOf: map[string]string{}, Model: "f0"}
	moves := make([]string, 0, MaxShapes+1)
	for i := 0; i <= MaxShapes; i++ {
		id := fmt.Sprintf("f%d", i)
		crowded.Types[id], crowded.Frames[id] = "frame", fmt.Sprintf("Part %d", i)
		moves = append(moves, fmt.Sprintf(`{"drawing":%q,"x":%d,"y":0}`, id, i*400))
	}
	move := `{"title":"in a row","move":[` + strings.Join(moves, ",") + `]}`
	if a, err := ParseAnswer(move, crowded, "", true); err != nil || a.Changed != MaxShapes+1 {
		t.Errorf("moving %d drawings on a model board must pass: %+v %v", MaxShapes+1, a, err)
	}
	crowded.Model = ""
	if _, err := ParseAnswer(move, crowded, "", true); err == nil || !strings.Contains(err.Error(), "moves 201 drawings") {
		t.Errorf("moving 201 drawings on an ordinary board: %v", err)
	}
}

// the turn that starts a model (--model on a board with none yet) is drawn under model rules: its scene has no Model
// frame, but ModelTurn lifts the caps the same way, so 201 entries and a move of 201 drawings pass; the same scene
// without ModelTurn is an ordinary board and still refuses them
func TestParseAnswerModelTurnHasNoCaps(t *testing.T) {
	scene := bigScene(MaxShapes)
	if scene.Model != "" || scene.ModelBoard() {
		t.Fatalf("an ordinary scene is no model board: %+v", scene)
	}
	over := answerWith(`,"add":` + manyAdds(MaxShapes+1))
	if _, err := ParseAnswer(over, scene, "", true); err == nil || !strings.Contains(err.Error(), "201 entries") {
		t.Errorf("201 adds on an ordinary board: %v", err)
	}
	scene.ModelTurn = true
	if !scene.ModelBoard() {
		t.Errorf("a ModelTurn scene is a model board")
	}
	if a, err := ParseAnswer(over, scene, "", true); err != nil || a.Added != MaxShapes+1 {
		t.Errorf("201 adds in the turn that starts the model must pass: %+v %v", a, err)
	}
	// an edit of an existing drawing, 100 updates and 101 adds
	upd := make([]string, 100)
	for i := range upd {
		upd[i] = fmt.Sprintf(`{"id":"s%d","x":1}`, i)
	}
	edit := answerWith(`,"edit":true,"drawing":"f1","add":` + manyAdds(101) + `,"update":[` + strings.Join(upd, ",") + `]`)
	if a, err := ParseAnswer(edit, scene, "", true); err != nil || a.Added+a.Changed != 201 || a.DrawingId != "f1" {
		t.Errorf("201 entries of an edit in the turn that starts the model must pass: %+v %v", a, err)
	}

	crowded := Scene{Types: map[string]string{}, Frames: map[string]string{}, FrameOf: map[string]string{}}
	moves := make([]string, 0, MaxShapes+1)
	for i := 0; i <= MaxShapes; i++ {
		id := fmt.Sprintf("f%d", i)
		crowded.Types[id], crowded.Frames[id] = "frame", fmt.Sprintf("Part %d", i)
		moves = append(moves, fmt.Sprintf(`{"drawing":%q,"x":%d,"y":0}`, id, i*400))
	}
	move := `{"title":"in a row","move":[` + strings.Join(moves, ",") + `]}`
	if _, err := ParseAnswer(move, crowded, "", true); err == nil || !strings.Contains(err.Error(), "moves 201 drawings") {
		t.Errorf("moving 201 drawings on an ordinary board: %v", err)
	}
	crowded.ModelTurn = true
	if a, err := ParseAnswer(move, crowded, "", true); err != nil || a.Changed != MaxShapes+1 {
		t.Errorf("moving %d drawings in the turn that starts the model must pass: %+v %v", MaxShapes+1, a, err)
	}
}

// a shape the person locked is off limits: an answer that updates or removes it is refused, an add beside it and a move of
// its drawing whole are not
func TestParseAnswerRefusesLockedShapes(t *testing.T) {
	ordinary := checkScene
	ordinary.Locked = map[string]bool{"box": true}
	frameLocked := checkScene
	frameLocked.Locked = map[string]bool{"f2": true}
	edit := func(fields string) string { return answerWith(`,"edit":true` + fields) }

	cases := []struct {
		name, reply, drawing string
		pick                 bool
		scene                Scene
		wantErr              string
	}{
		{"updating it", edit(`,"update":[{"id":"box","x":40}]`), "f1", false, ordinary, `updates "box", a shape the person locked`},
		{"setting its link", edit(`,"update":[{"id":"box","link":"f2"}]`), "f1", false, ordinary, `updates "box", a shape the person locked`},
		{"setting its link from another drawing", edit(`,"drawing":"f2","update":[{"id":"other","x":1},{"id":"box","link":"f2"}]`), "", true, ordinary, `updates "box", a shape the person locked`},
		{"removing it", edit(`,"remove":["box"]`), "f1", false, ordinary, `removes "box", a shape the person locked`},
		{"removing it among others", edit(`,"remove":["wire","box"]`), "f1", false, ordinary, `removes "box", a shape the person locked`},
		{"deleting the drawing that holds it", edit(`,"remove":["f1"]`), "f1", false, ordinary, `deletes the drawing "f1", which holds "box", a shape the person locked`},
		{"deleting it on an agent's request", edit(`,"drawing":"f1","remove":["f1"]`), "", true, ordinary, `which holds "box", a shape the person locked`},
		{"deleting a locked frame", edit(`,"remove":["f2","other"]`), "f2", false, frameLocked, `removes "f2", a shape the person locked`},
		{"updating it on a model board", edit(`,"update":[{"id":"keep","x":1}]`), "m1", false, modelScene, `updates "keep", a shape the person locked`},
		{"removing it on a model board", edit(`,"remove":["keep"]`), "m1", false, modelScene, `removes "keep", a shape the person locked`},
		{"deleting the model frame that holds it", edit(`,"remove":["m1"]`), "m1", false, modelScene, `which holds "keep", a shape the person locked`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := ParseAnswer(c.reply, c.scene, c.drawing, c.pick)
			if err == nil || !strings.Contains(err.Error(), c.wantErr) || !strings.HasPrefix(err.Error(), unusableHead) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
		})
	}

	fine := []struct {
		name, reply, drawing string
		pick                 bool
		scene                Scene
	}{
		{"an add beside it", edit(`,"add":` + goodAdd), "f1", false, ordinary},
		{"an update of its neighbour", edit(`,"update":[{"id":"note","x":40}]`), "f1", false, ordinary},
		{"a remove of its neighbour", edit(`,"remove":["wire"]`), "f1", false, ordinary},
		{"moving its drawing whole", `{"title":"moved","move":[{"drawing":"f1","x":0,"y":900}]}`, "", true, ordinary},
		{"deleting another drawing", edit(`,"remove":["f2"]`), "f2", false, ordinary},
		{"an add beside it on a model board", edit(`,"add":` + goodAdd + `,"update":[{"id":"a","x":5}]`), "m1", false, modelScene},
		{"moving the model frame whole", `{"title":"moved","move":[{"drawing":"m1","x":0,"y":900}]}`, "", true, modelScene},
		{"deleting the detail drawing", edit(`,"remove":["f2"]`), "f2", false, modelScene},
	}
	for _, c := range fine {
		t.Run(c.name, func(t *testing.T) {
			if _, err := ParseAnswer(c.reply, c.scene, c.drawing, c.pick); err != nil {
				t.Errorf("must pass: %v", err)
			}
		})
	}
}

// On a model board the agent's request may leave the drawing key out: its edit is then an edit of the model frame. An
// ordinary board still wants the key.
func TestParseAnswerRequestEditDefaultsToTheModelFrame(t *testing.T) {
	a, err := ParseAnswer(answerWith(`,"edit":true,"update":[{"id":"a","x":1}],"add":`+goodAdd), modelScene, "", true)
	if err != nil || !a.Edit || a.DrawingId != "m1" || a.Changed != 1 || a.Added != 3 {
		t.Fatalf("a request's edit with no drawing key must edit the model frame: %+v %v", a, err)
	}
	// blanks count as no key
	if a, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"  ","update":[{"id":"a","x":1}]`), modelScene, "", true); err != nil || a.DrawingId != "m1" {
		t.Errorf("a blank drawing key is no key: %+v %v", a, err)
	}
	// a key that names a drawing wins, and the edit stays in it
	if a, err := ParseAnswer(answerWith(`,"edit":true,"drawing":"f2","update":[{"id":"d","x":1}]`), modelScene, "", true); err != nil || a.DrawingId != "f2" {
		t.Errorf("a request's edit of the detail drawing: %+v %v", a, err)
	}
	// the default is the model frame: a shape of another drawing is outside it, and a named drawing that is gone is no default
	cases := []struct{ name, reply, wantErr string }{
		{"a shape of another drawing", answerWith(`,"edit":true,"update":[{"id":"d","x":1}]`), `"d", which is outside the drawing`},
		{"a drawing that is gone", answerWith(`,"edit":true,"drawing":"gone","update":[{"id":"a","x":1}]`), `"gone", which is no drawing`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if _, err := ParseAnswer(c.reply, modelScene, "", true); err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
		})
	}
	if _, err := ParseAnswer(answerWith(`,"edit":true,"update":[{"id":"other","x":1}]`), checkScene, "", true); err == nil || !strings.Contains(err.Error(), "names none") {
		t.Errorf("an ordinary board's request edit with no drawing key: %v", err)
	}
	// a delete that names its frames needs no key on any board; and a person's ask takes the drawing in view alone
	if _, err := ParseAnswer(answerWith(`,"edit":true,"remove":["f2"]`), modelScene, "", true); err != nil {
		t.Errorf("a request's delete of the detail drawing: %v", err)
	}
	if _, err := ParseAnswer(answerWith(`,"edit":true,"update":[{"id":"a","x":1}]`), modelScene, "", false); err == nil || !strings.Contains(err.Error(), "no drawing is in view") {
		t.Errorf("ParseAnswer takes the person's drawing in view as given; drawer.answer settles it: %v", err)
	}
}

// an icon's label is a plain string, a box's or an arrow's is {"text"}: checkAdd reads each as its own
func TestParseAnswerIconLabel(t *testing.T) {
	shapes := byId(iconAnswer(t, `{"type":"icon","id":"i","name":"bot","x":0,"y":0,"label":"Agent"},`+
		`{"type":"rectangle","id":"r","x":300,"y":0,"width":100,"height":60,"label":{"text":"Box"}},`+
		`{"type":"arrow","id":"ir","x":80,"y":50,"start":{"id":"i"},"end":{"id":"r"},"label":{"text":"asks"}}`))
	if shapes["i-label"]["text"] != "Agent" {
		t.Errorf("an icon's string label must land as its label: %v", shapes["i-label"])
	}
	if l, _ := shapes["r"]["label"].(map[string]any); l["text"] != "Box" {
		t.Errorf("a rectangle's {\"text\"} label must land as before: %v", shapes["r"])
	}
	if l, _ := shapes["ir"]["label"].(map[string]any); l["text"] != "asks" {
		t.Errorf("an arrow's {\"text\"} label must land as before: %v", shapes["ir"])
	}
	// a drawer that writes the box form on an icon is read, not refused: a refusal costs a whole redraw
	if got := byId(iconAnswer(t, `{"type":"icon","id":"j","name":"bot","x":0,"y":0,"label":{"text":"Agent"}}`)); got["j-label"]["text"] != "Agent" {
		t.Errorf("an icon's {\"text\"} label: %v", got["j-label"])
	}
	for name, add := range map[string]string{
		"a string label on a rectangle": `[{"type":"rectangle","id":"r","x":0,"y":0,"label":"Box"}]`,
		"a string label on an arrow":    `[{"type":"arrow","id":"r","x":0,"y":0,"label":"go"}]`,
		"a number label on an icon":     `[{"type":"icon","id":"i","name":"bot","x":0,"y":0,"label":3}]`,
		"a list label on an icon":       `[{"type":"icon","id":"i","name":"bot","x":0,"y":0,"label":["a"]}]`,
	} {
		if _, err := ParseAnswer(answerWith(`,"add":`+add), checkScene, "", false); err == nil || !strings.Contains(err.Error(), "not a shape") {
			t.Errorf("%s must be refused as not a shape: %v", name, err)
		}
	}
}

// an arrow may bind an icon's id (the holder keeps it), and an icon is one entry toward the 200 cap, however many shapes it lands as
func TestParseAnswerIconArrowAndCount(t *testing.T) {
	const add = `[{"type":"icon","id":"db","name":"database","x":0,"y":0,"label":"DB"},{"type":"text","id":"t","x":300,"y":0,"text":"t"},` +
		`{"type":"arrow","id":"a","x":80,"y":50,"start":{"id":"db"},"end":{"id":"t"}}]`
	a, err := ParseAnswer(answerWith(`,"add":`+add), checkScene, "", false)
	if err != nil || a.Added != 3 {
		t.Fatalf("an arrow bound to an icon: %+v %v", a, err)
	}
	var landed []map[string]any
	if err := json.Unmarshal([]byte(a.Add), &landed); err != nil {
		t.Fatal(err)
	}
	m := byId(landed)
	if start, _ := m["a"]["start"].(map[string]any); start["id"] != "db" || m["db"]["type"] != "rectangle" {
		t.Errorf("the arrow binds the entry's id, which the transparent holder keeps: %v %v", m["a"], m["db"])
	}
	icons := func(n int) string {
		parts := make([]string, n)
		for i := range parts {
			parts[i] = fmt.Sprintf(`{"type":"icon","id":"i%d","name":"key","x":%d,"y":0}`, i, i*100)
		}
		return "[" + strings.Join(parts, ",") + "]"
	}
	if a, err := ParseAnswer(answerWith(`,"add":`+icons(MaxShapes)), checkScene, "", false); err != nil || a.Added != MaxShapes {
		t.Errorf("%d icons are %d entries and must pass: %+v %v", MaxShapes, MaxShapes, a, err)
	}
	if _, err := ParseAnswer(answerWith(`,"add":`+icons(MaxShapes+1)), checkScene, "", false); err == nil || !strings.Contains(err.Error(), "201 entries") {
		t.Errorf("201 icons are 201 entries: %v", err)
	}
	// an arrow's end that is no entry's id is still refused
	if _, err := ParseAnswer(answerWith(`,"add":[{"type":"icon","id":"db","name":"key","x":0,"y":0},{"type":"arrow","id":"a","x":0,"y":0,"start":{"id":"db-icon-0"},"end":{"id":"db"}}]`), checkScene, "", false); err == nil ||
		!strings.Contains(err.Error(), `binds to "db-icon-0"`) {
		t.Errorf("an arrow binds the entry's id, not a stroke's: %v", err)
	}
	// in an edit of the drawing in view, an icon lands like any add
	if e, err := ParseAnswer(answerWith(`,"edit":true,"add":[{"type":"icon","id":"db","name":"database","x":0,"y":0,"label":"DB"}]`), checkScene, "f1", false); err != nil || !e.Edit || e.Added != 1 {
		t.Errorf("an icon in an edit: %+v %v", e, err)
	}
}

// a name not in the table is not a refusal (that would cost a whole redraw): one labelled rectangle, with the entry's colors and link
func TestParseAnswerIconUnknownName(t *testing.T) {
	var buf bytes.Buffer
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	shapes := iconAnswer(t, `{"type":"icon","id":"u","name":"no-such-icon","x":10,"y":20,"label":"Thing","strokeColor":"#e03131","backgroundColor":"#a5d8ff","link":"f2"}`)
	if len(shapes) != 1 {
		t.Fatalf("an unknown name must become one shape, got %d: %v", len(shapes), shapes)
	}
	r := shapes[0]
	if l, _ := r["label"].(map[string]any); r["type"] != "rectangle" || r["id"] != "u" || r["x"] != 10.0 || r["y"] != 20.0 ||
		r["width"] != 160.0 || r["height"] != 64.0 || l["text"] != "Thing" || r["strokeColor"] != "#e03131" ||
		r["backgroundColor"] != "#a5d8ff" || r["link"] != "f2" || hasKey(r, "customData") || hasKey(r, "groupIds") {
		t.Errorf("fallback rectangle: %v", r)
	}
	if !strings.Contains(buf.String(), "no-such-icon") {
		t.Errorf("the unknown name left no log line: %q", buf.String())
	}
	// no label: the name stands in
	if l, _ := iconAnswer(t, `{"type":"icon","id":"u","name":"no-such-icon","x":0,"y":0}`)[0]["label"].(map[string]any); l["text"] != "no-such-icon" {
		t.Errorf("the fallback's label is the name when no label is given: %v", l)
	}
	// an arrow still binds it
	if _, err := ParseAnswer(answerWith(`,"add":[{"type":"icon","id":"u","name":"zzz","x":0,"y":0},{"type":"text","id":"t","x":9,"y":9,"text":"t"},{"type":"arrow","id":"a","x":0,"y":0,"start":{"id":"u"},"end":{"id":"t"}}]`), checkScene, "", false); err != nil {
		t.Errorf("an arrow bound to a fallback rectangle: %v", err)
	}
}

// an id the icon makes (<id>-icon-<n>, <id>-label) that add already uses is refused, as a chart's is
func TestParseAnswerIconIdClash(t *testing.T) {
	icon := `{"type":"icon","id":"i","name":"key","x":0,"y":0,"label":"K"}`
	for name, c := range map[string]struct{ add, graph, wantErr string }{
		"a label id":         {`[{"type":"text","id":"i-label","x":0,"y":0,"text":"x"},` + icon + `]`, "", `makes the id "i-label"`},
		"a stroke id":        {`[` + icon + `,{"type":"text","id":"i-icon-0","x":0,"y":0,"text":"x"}]`, "", `makes the id "i-icon-0"`},
		"a chart's made id":  {`[{"type":"chart","id":"i","kind":"bar","x":0,"y":0,"data":[["a",1]]},` + icon + `]`, "", "used twice"},
		"a graph node's id":  {`[` + icon + `]`, `{"nodes":[{"id":"i-label","label":"X"}]}`, `makes the id "i-label"`},
		"the holder's twice": {`[` + icon + `,` + icon + `]`, "", "used twice"},
	} {
		fields := `,"add":` + c.add
		if c.graph != "" {
			fields += `,"graph":` + c.graph
		}
		if _, err := ParseAnswer(answerWith(fields), checkScene, "", false); err == nil || !strings.Contains(err.Error(), c.wantErr) {
			t.Errorf("%s: got %v, want %q", name, err, c.wantErr)
		}
	}
	// the holder's own id is not a clash with itself
	if _, err := ParseAnswer(answerWith(`,"add":[`+icon+`]`), checkScene, "", false); err != nil {
		t.Errorf("a lone icon: %v", err)
	}
}

func TestParseAnswerIconRefusals(t *testing.T) {
	for _, c := range []struct{ name, add, wantErr string }{
		{"no name", `{"type":"icon","id":"i","x":0,"y":0}`, "has no name"},
		{"blank name", `{"type":"icon","id":"i","name":"  ","x":0,"y":0}`, "has no name"},
		{"no x and y", `{"type":"icon","id":"i","name":"key"}`, "has no x and y"},
		{"no y", `{"type":"icon","id":"i","name":"key","x":0}`, "has no x and y"},
		{"x of the wrong type", `{"type":"icon","id":"i","name":"key","x":"left","y":0}`, "wrong types"},
		{"size of the wrong type", `{"type":"icon","id":"i","name":"key","x":0,"y":0,"size":"big"}`, "wrong types"},
		{"no id", `{"type":"icon","name":"key","x":0,"y":0}`, "has no id"},
		{"a link off the board", `{"type":"icon","id":"i","name":"key","x":0,"y":0,"link":"zz"}`, `"zz", which is not on the board`},
		{"a list of icons", `{"type":"icons","id":"i","name":"key","x":0,"y":0}`, `type "icons"`},
	} {
		_, err := ParseAnswer(answerWith(`,"add":[`+c.add+`]`), checkScene, "", false)
		if err == nil || !strings.Contains(err.Error(), c.wantErr) || !strings.HasPrefix(err.Error(), unusableHead) {
			t.Errorf("%s: got %v, want %q", c.name, err, c.wantErr)
		}
	}
	// the refusal names the new type among the vocabulary
	if _, err := ParseAnswer(answerWith(`,"add":[{"type":"star","id":"a"}]`), checkScene, "", false); err == nil || !strings.Contains(err.Error(), "arrow, chart, icon") {
		t.Errorf("a refused type names icon among the types: %v", err)
	}
	// a link to the drawing the answer adds
	if _, err := ParseAnswer(answerWith(`,"add":[{"type":"icon","id":"i","name":"key","x":0,"y":0,"link":"@new"}]`), checkScene, "", false); err != nil {
		t.Errorf("an icon linking to the new drawing: %v", err)
	}
}

func TestLinkTarget(t *testing.T) {
	for link, want := range map[string]string{
		"?element=f3":                       "f3",
		"http://localhost:5174/?element=b1": "b1",
		"https://example.com/page":          "",
		"":                                  "",
	} {
		if got := LinkTarget(link); got != want {
			t.Errorf("LinkTarget(%q) = %q, want %q", link, got, want)
		}
	}
}
