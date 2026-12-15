// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
)

const sceneFile = `{"type":"excalidraw","version":2,"elements":[
{"id":"box","type":"rectangle","x":10.4,"y":20,"width":180,"height":60,"strokeColor":"#1e1e1e","backgroundColor":"transparent","boundElements":[{"id":"boxlabel","type":"text"}]},
{"id":"boxlabel","type":"text","x":20,"y":30,"width":60,"height":20,"text":"wave\nsrv","originalText":"wavesrv","containerId":"box"},
{"id":"note","type":"text","x":0,"y":200,"width":40,"height":20,"text":"a <note>","strokeColor":"#e03131"},
{"id":"db","type":"ellipse","x":300,"y":20,"width":100,"height":60,"backgroundColor":"#a5d8ff"},
{"id":"link","type":"arrow","x":190,"y":50,"width":110,"height":0,"startBinding":{"elementId":"box"},"endBinding":{"elementId":"db"}},
{"id":"gone","type":"rectangle","x":0,"y":0,"width":10,"height":10,"isDeleted":true},
{"id":"gonelabel","type":"text","x":0,"y":0,"text":"old","containerId":"gone","isDeleted":true}
]}`

func TestSceneSummary(t *testing.T) {
	scene, err := SceneSummary([]byte(sceneFile), []string{"db", "nothere"})
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(scene.Text, "\n")
	if len(lines) != 4 {
		t.Fatalf("want 4 lines (bound text folded, deleted left out), got %d:\n%s", len(lines), scene.Text)
	}
	want := []string{
		`{"id":"box","type":"rectangle","x":10,"y":20,"w":180,"h":60,"label":"wavesrv","stroke":"#1e1e1e"}`,
		`{"id":"note","type":"text","x":0,"y":200,"w":40,"h":20,"text":"a <note>","stroke":"#e03131"}`,
		`{"id":"db","type":"ellipse","x":300,"y":20,"w":100,"h":60,"fill":"#a5d8ff","selected":true}`,
		`{"id":"link","type":"arrow","x":190,"y":50,"w":110,"h":0,"start":"box","end":"db"}`,
	}
	for i, w := range want {
		if lines[i] != w {
			t.Errorf("line %d:\n got %s\nwant %s", i, lines[i], w)
		}
	}
	if scene.Shapes != 4 {
		t.Errorf("shapes: got %d, want 4 (bound text and deleted not counted)", scene.Shapes)
	}
	if scene.Types["box"] != "rectangle" || scene.Types["note"] != "text" || scene.Types["link"] != "arrow" {
		t.Errorf("types: %v", scene.Types)
	}
	if len(scene.Frames) != 0 || len(scene.FrameOf) != 0 {
		t.Errorf("a board with no frame has no drawing: %v %v", scene.Frames, scene.FrameOf)
	}
	for _, hidden := range []string{"boxlabel", "gone", "gonelabel"} {
		if _, ok := scene.Types[hidden]; ok {
			t.Errorf("%q is not shown to the drawer, so it must not be in Types", hidden)
		}
	}
}

// framedSceneFile has two drawings, a loose shape, and a shape whose frame was deleted. Excalidraw keeps a frame after
// its children.
const framedSceneFile = `{"type":"excalidraw","elements":[
{"id":"cache","type":"rectangle","x":0,"y":0,"width":100,"height":50,"frameId":"f1","backgroundColor":"transparent","boundElements":[{"id":"cachelabel","type":"text"}]},
{"id":"cachelabel","type":"text","x":10,"y":10,"width":40,"height":20,"text":"cache","containerId":"cache","frameId":"f1"},
{"id":"f1","type":"frame","x":-20,"y":-20,"width":160,"height":90,"name":"Cache path","backgroundColor":"transparent"},
{"id":"api","type":"ellipse","x":500,"y":0,"width":100,"height":50,"frameId":"f2","backgroundColor":"transparent"},
{"id":"f2","type":"frame","x":480,"y":-20,"width":140,"height":90,"name":"API","backgroundColor":"transparent"},
{"id":"loose","type":"text","x":0,"y":300,"width":40,"height":20,"text":"mine","backgroundColor":"transparent"},
{"id":"orphan","type":"text","x":0,"y":400,"width":40,"height":20,"text":"old","frameId":"gonef","backgroundColor":"transparent"},
{"id":"gonef","type":"frame","x":0,"y":380,"width":60,"height":60,"name":"Gone","isDeleted":true}
]}`

// a drawing is a live frame: its line shows the frame's title as its label, each shape names its frame, and a frame is
// no shape
func TestSceneSummaryFrames(t *testing.T) {
	scene := mustScene(t, framedSceneFile, nil)
	want := []string{
		`{"id":"cache","type":"rectangle","x":0,"y":0,"w":100,"h":50,"label":"cache","frame":"f1"}`,
		`{"id":"f1","type":"frame","x":-20,"y":-20,"w":160,"h":90,"label":"Cache path"}`,
		`{"id":"api","type":"ellipse","x":500,"y":0,"w":100,"h":50,"frame":"f2"}`,
		`{"id":"f2","type":"frame","x":480,"y":-20,"w":140,"h":90,"label":"API"}`,
		`{"id":"loose","type":"text","x":0,"y":300,"w":40,"h":20,"text":"mine"}`,
		`{"id":"orphan","type":"text","x":0,"y":400,"w":40,"h":20,"text":"old"}`,
	}
	if got := strings.Split(scene.Text, "\n"); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("lines:\n got %s\nwant %s", scene.Text, strings.Join(want, "\n"))
	}
	if len(scene.Frames) != 2 || scene.Frames["f1"] != "Cache path" || scene.Frames["f2"] != "API" {
		t.Errorf("frames: %v (a deleted frame is not a drawing)", scene.Frames)
	}
	if len(scene.FrameOf) != 2 || scene.FrameOf["cache"] != "f1" || scene.FrameOf["api"] != "f2" {
		t.Errorf("frame of: got %v, want cache in f1 and api in f2 (a loose shape, and a shape of a deleted frame, are in none)", scene.FrameOf)
	}
	if scene.Types["f1"] != "frame" || scene.Types["cache"] != "rectangle" {
		t.Errorf("types: %v", scene.Types)
	}
	if scene.Shapes != 4 {
		t.Errorf("shapes: got %d, want 4 (cache, api, loose and orphan; a frame is not a shape)", scene.Shapes)
	}
}

// modelSceneFile is a model board: m1 carries customData main and is the model, with a box, a shape the person locked
// (keep) and a loose shape that is not locked; f2 is a detail drawing beside it.
const modelSceneFile = `{"type":"excalidraw","elements":[
{"id":"a","type":"rectangle","x":0,"y":0,"width":100,"height":50,"frameId":"m1","backgroundColor":"transparent","boundElements":[{"id":"alabel","type":"text"}]},
{"id":"alabel","type":"text","x":10,"y":10,"width":40,"height":20,"text":"A","containerId":"a","frameId":"m1"},
{"id":"keep","type":"ellipse","x":200,"y":0,"width":100,"height":50,"frameId":"m1","locked":true,"backgroundColor":"transparent"},
{"id":"m1","type":"frame","x":-20,"y":-20,"width":340,"height":90,"name":"Method","customData":{"n":1,"main":true},"backgroundColor":"transparent"},
{"id":"d","type":"rectangle","x":500,"y":0,"width":100,"height":50,"frameId":"f2","backgroundColor":"transparent"},
{"id":"f2","type":"frame","x":480,"y":-20,"width":140,"height":90,"name":"Detail","customData":{"n":2},"backgroundColor":"transparent"},
{"id":"loose","type":"text","x":0,"y":300,"width":40,"height":20,"text":"mine","locked":false,"backgroundColor":"transparent"}
]}`

// the frame marked main is the model frame and its line says so; a locked shape's line says so, and Locked holds its id
func TestSceneSummaryModelFrameAndLockedShapes(t *testing.T) {
	scene := mustScene(t, modelSceneFile, nil)
	want := []string{
		`{"id":"a","type":"rectangle","x":0,"y":0,"w":100,"h":50,"label":"A","frame":"m1"}`,
		`{"id":"keep","type":"ellipse","x":200,"y":0,"w":100,"h":50,"frame":"m1","locked":true}`,
		`{"id":"m1","type":"frame","x":-20,"y":-20,"w":340,"h":90,"label":"Method","model":true}`,
		`{"id":"d","type":"rectangle","x":500,"y":0,"w":100,"h":50,"frame":"f2"}`,
		`{"id":"f2","type":"frame","x":480,"y":-20,"w":140,"h":90,"label":"Detail"}`,
		`{"id":"loose","type":"text","x":0,"y":300,"w":40,"h":20,"text":"mine"}`,
	}
	if got := strings.Split(scene.Text, "\n"); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("lines:\n got %s\nwant %s", scene.Text, strings.Join(want, "\n"))
	}
	if scene.Model != "m1" {
		t.Errorf("model: got %q, want m1", scene.Model)
	}
	if len(scene.Locked) != 1 || !scene.Locked["keep"] || scene.Locked["loose"] {
		t.Errorf("locked: %v (only keep is locked)", scene.Locked)
	}

	// a board with no marked frame has no model, and no locked shape no Locked entry
	plain := mustScene(t, framedSceneFile, nil)
	if plain.Model != "" || len(plain.Locked) != 0 || strings.Contains(plain.Text, `"model"`) || strings.Contains(plain.Text, `"locked"`) {
		t.Errorf("an ordinary board shows no model and no locked shape: %+v", plain)
	}
}

// at most one frame is the model: a hand edit that left two marked leaves the first in element order; a deleted frame
// is no model; a customData that is not an object is no mark and no error
func TestSceneSummaryModelFrameIsOneLiveFrame(t *testing.T) {
	two := strings.Replace(modelSceneFile, `"customData":{"n":2}`, `"customData":{"main":true}`, 1)
	scene := mustScene(t, two, nil)
	if scene.Model != "m1" || strings.Count(scene.Text, `"model":true`) != 1 || strings.Contains(strings.Split(scene.Text, "\n")[4], "model") {
		t.Errorf("two marked frames: the first is the model, and only its line says so (%q):\n%s", scene.Model, scene.Text)
	}

	gone := strings.Replace(modelSceneFile, `"name":"Method",`, `"name":"Method","isDeleted":true,`, 1)
	if s := mustScene(t, gone, nil); s.Model != "" || strings.Contains(s.Text, `"model"`) {
		t.Errorf("a deleted frame is no model: %+v", s)
	}

	for _, custom := range []string{`"oops"`, `null`, `[1]`, `{"main":"yes"}`, `{"main":1}`} {
		odd := strings.Replace(modelSceneFile, `{"n":1,"main":true}`, custom, 1)
		s, err := SceneSummary([]byte(odd), nil)
		if err != nil || s.Model != "" || len(s.Frames) != 2 {
			t.Errorf("customData %s: want no model and no error, got %q %v", custom, s.Model, err)
		}
	}
}

// sceneIconBoardFile is one landed icon (holder "db", strokes db-icon-1..3, label db-label, all in group db-g1) beside a plain
// box. The holder is transparent and carries customData.icon; the strokes and the label are loose shapes.
const sceneIconBoardFile = `{"type":"excalidraw","elements":[
{"id":"db","type":"rectangle","x":100,"y":40,"width":80,"height":110,"strokeColor":"transparent","backgroundColor":"transparent","groupIds":["db-g1"],"customData":{"icon":"database"}},
{"id":"db-icon-1","type":"ellipse","x":108,"y":48,"width":64,"height":20,"strokeColor":"#1e1e1e","backgroundColor":"transparent","groupIds":["db-g1"]},
{"id":"db-icon-2","type":"line","x":108,"y":58,"width":64,"height":40,"strokeColor":"#1e1e1e","backgroundColor":"transparent","groupIds":["db-g1"]},
{"id":"db-icon-3","type":"ellipse","x":108,"y":88,"width":64,"height":20,"strokeColor":"#1e1e1e","backgroundColor":"transparent","groupIds":["db-g1"]},
{"id":"db-label","type":"text","x":110,"y":120,"width":60,"height":20,"text":"Orders\nDB","originalText":"Orders DB","backgroundColor":"transparent","groupIds":["db-g1"]},
{"id":"box","type":"rectangle","x":300,"y":40,"width":120,"height":60,"strokeColor":"#1e1e1e","backgroundColor":"transparent"}
]}`

// an icon is one line in place of its holder, its strokes and its label; the line names the label's text and id, the
// parts and the group; Types and FrameOf still cover every element
func TestSceneSummaryIcon(t *testing.T) {
	scene := mustScene(t, sceneIconBoardFile, nil)
	want := []string{
		`{"id":"db","type":"icon","icon":"database","x":100,"y":40,"w":80,"h":110,"label":"Orders DB","text":"db-label","parts":["db-icon-1","db-icon-2","db-icon-3"],"group":"db-g1"}`,
		`{"id":"box","type":"rectangle","x":300,"y":40,"w":120,"h":60,"stroke":"#1e1e1e"}`,
	}
	if got := strings.Split(scene.Text, "\n"); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("lines:\n got %s\nwant %s", scene.Text, strings.Join(want, "\n"))
	}
	for _, id := range []string{"db", "db-icon-1", "db-icon-2", "db-icon-3", "db-label"} {
		if _, ok := scene.Types[id]; !ok {
			t.Errorf("%q must stay in Types, so remove and scope checks work on a part id", id)
		}
	}
	if scene.Types["db-label"] != "text" || scene.Types["db-icon-1"] != "ellipse" {
		t.Errorf("a part keeps its own type (the label is updated as a text): %v", scene.Types)
	}
	if scene.Shapes != 6 {
		t.Errorf("shapes: got %d, want 6 (every element counts, the icon's five and the box)", scene.Shapes)
	}
	if len(scene.Locked) != 0 || len(scene.FrameOf) != 0 || len(scene.Frames) != 0 {
		t.Errorf("nothing locked and no drawing: %v %v %v", scene.Locked, scene.FrameOf, scene.Frames)
	}
}

// selected, locked, frame and group are read off the holder and every member, not the holder alone
func TestSceneSummaryIconSelectedLockedFrameGroup(t *testing.T) {
	t.Run("a selected part marks the icon line", func(t *testing.T) {
		scene := mustScene(t, sceneIconBoardFile, []string{"db-icon-2"})
		first := strings.Split(scene.Text, "\n")[0]
		if !strings.HasSuffix(first, `"group":"db-g1","selected":true}`) || strings.Contains(strings.Split(scene.Text, "\n")[1], "selected") {
			t.Errorf("a selected stroke selects the icon line, and only it:\n%s", scene.Text)
		}
		if got := mustScene(t, sceneIconBoardFile, []string{"db"}); !strings.Contains(strings.Split(got.Text, "\n")[0], `"selected":true`) {
			t.Errorf("the selected holder marks the icon line:\n%s", got.Text)
		}
		if got := mustScene(t, sceneIconBoardFile, []string{"db-label"}); !strings.Contains(strings.Split(got.Text, "\n")[0], `"selected":true`) {
			t.Errorf("the selected label marks the icon line:\n%s", got.Text)
		}
		if got := mustScene(t, sceneIconBoardFile, []string{"box"}); strings.Contains(strings.Split(got.Text, "\n")[0], "selected") {
			t.Errorf("a selected box leaves the icon line alone:\n%s", got.Text)
		}
	})

	t.Run("an icon grouped by hand with a box carries the outer group", func(t *testing.T) {
		grouped := strings.ReplaceAll(sceneIconBoardFile, `"groupIds":["db-g1"]`, `"groupIds":["db-g1","hand-g2"]`)
		grouped = strings.Replace(grouped, `{"id":"box",`, `{"id":"box","groupIds":["hand-g2"],`, 1)
		scene := mustScene(t, grouped, nil)
		lines := strings.Split(scene.Text, "\n")
		if len(lines) != 2 || !strings.Contains(lines[0], `"group":"hand-g2"`) || strings.Contains(lines[0], "db-g1") ||
			!strings.Contains(lines[0], `"parts":["db-icon-1","db-icon-2","db-icon-3"]`) || !strings.Contains(lines[1], `"group":"hand-g2"`) {
			t.Errorf("the icon line carries the outermost group, and the box that shares it is no part of the icon:\n%s", scene.Text)
		}
	})

	t.Run("a locked part marks the icon line locked and is in Locked", func(t *testing.T) {
		locked := strings.Replace(sceneIconBoardFile, `{"id":"db-icon-2",`, `{"id":"db-icon-2","locked":true,`, 1)
		scene := mustScene(t, locked, nil)
		first := strings.Split(scene.Text, "\n")[0]
		if !strings.Contains(first, `"locked":true`) || strings.Contains(strings.Split(scene.Text, "\n")[1], "locked") {
			t.Errorf("a locked stroke locks the icon line, and only it:\n%s", scene.Text)
		}
		if len(scene.Locked) != 1 || !scene.Locked["db-icon-2"] || scene.Locked["db"] {
			t.Errorf("Locked holds the locked part's own id: %v", scene.Locked)
		}
	})

	t.Run("a locked holder marks the icon line locked", func(t *testing.T) {
		locked := strings.Replace(sceneIconBoardFile, `{"id":"db",`, `{"id":"db","locked":true,`, 1)
		scene := mustScene(t, locked, nil)
		if !strings.Contains(strings.Split(scene.Text, "\n")[0], `"locked":true`) || !scene.Locked["db"] || len(scene.Locked) != 1 {
			t.Errorf("locked holder: %v\n%s", scene.Locked, scene.Text)
		}
	})

	t.Run("the holder's frame is the icon line's, and each part keeps its own in FrameOf", func(t *testing.T) {
		framed := strings.ReplaceAll(sceneIconBoardFile, `"groupIds":["db-g1"]`, `"groupIds":["db-g1"],"frameId":"f1"`)
		framed = strings.Replace(framed, `]}`, `,{"id":"f1","type":"frame","x":0,"y":0,"width":260,"height":200,"name":"Data","backgroundColor":"transparent"}]}`, 1)
		scene := mustScene(t, framed, nil)
		lines := strings.Split(scene.Text, "\n")
		if len(lines) != 3 || !strings.HasSuffix(lines[0], `"group":"db-g1","frame":"f1"}`) {
			t.Errorf("icon line:\n%s", scene.Text)
		}
		for _, id := range []string{"db", "db-icon-1", "db-icon-2", "db-icon-3", "db-label"} {
			if scene.FrameOf[id] != "f1" {
				t.Errorf("FrameOf[%s] = %q, want f1", id, scene.FrameOf[id])
			}
		}
		if scene.Shapes != 6 {
			t.Errorf("shapes: got %d, want 6 (a frame is no shape)", scene.Shapes)
		}
	})
}

// a stroke outside the holder's group is its own line; an icon whose holder was deleted lists its live strokes as plain
// lines; a group taken apart by hand lists its strokes plain again
func TestSceneSummaryIconTakenApart(t *testing.T) {
	t.Run("a stroke not in the holder's group is its own line", func(t *testing.T) {
		stray := strings.Replace(sceneIconBoardFile, `"id":"db-icon-3","type":"ellipse","x":108,"y":88,"width":64,"height":20,"strokeColor":"#1e1e1e","backgroundColor":"transparent","groupIds":["db-g1"]`,
			`"id":"db-icon-3","type":"ellipse","x":108,"y":88,"width":64,"height":20,"strokeColor":"#1e1e1e","backgroundColor":"transparent","groupIds":[]`, 1)
		scene := mustScene(t, stray, nil)
		lines := strings.Split(scene.Text, "\n")
		if len(lines) != 3 {
			t.Fatalf("want the icon line, the loose stroke and the box, got %d:\n%s", len(lines), scene.Text)
		}
		if !strings.Contains(lines[0], `"parts":["db-icon-1","db-icon-2"]`) || strings.Contains(lines[0], "db-icon-3") {
			t.Errorf("the icon line lists only the strokes still in its group:\n%s", lines[0])
		}
		if !strings.HasPrefix(lines[1], `{"id":"db-icon-3","type":"ellipse",`) || strings.Contains(lines[1], "group") {
			t.Errorf("the loose stroke is a plain line again:\n%s", lines[1])
		}
	})

	t.Run("a deleted holder lists its live strokes as plain lines", func(t *testing.T) {
		gone := strings.Replace(sceneIconBoardFile, `{"id":"db",`, `{"id":"db","isDeleted":true,`, 1)
		scene := mustScene(t, gone, nil)
		lines := strings.Split(scene.Text, "\n")
		if len(lines) != 5 || strings.Contains(scene.Text, `"type":"icon"`) || strings.Contains(scene.Text, `"parts"`) {
			t.Fatalf("want 3 strokes, the label and the box as plain lines, got %d:\n%s", len(lines), scene.Text)
		}
		for i, id := range []string{"db-icon-1", "db-icon-2", "db-icon-3", "db-label", "box"} {
			if !strings.HasPrefix(lines[i], `{"id":"`+id+`",`) {
				t.Errorf("line %d: got %s, want %s", i, lines[i], id)
			}
		}
		if !strings.Contains(lines[0], `"group":"db-g1"`) || !strings.Contains(lines[3], `"text":"Orders DB"`) {
			t.Errorf("the plain lines keep their group, and the label reads as a text:\n%s", scene.Text)
		}
		if _, ok := scene.Types["db"]; ok {
			t.Errorf("a deleted holder is not in Types")
		}
		if scene.Shapes != 5 {
			t.Errorf("shapes: got %d, want 5", scene.Shapes)
		}
	})

	t.Run("two icons keep their own parts", func(t *testing.T) {
		two := strings.Replace(sceneIconBoardFile, `{"id":"box",`, `{"id":"bot","type":"rectangle","x":500,"y":40,"width":80,"height":110,"strokeColor":"transparent","backgroundColor":"transparent","groupIds":["bot-g1"],"customData":{"icon":"bot"}},
{"id":"bot-icon-1","type":"line","x":508,"y":48,"width":64,"height":64,"backgroundColor":"transparent","groupIds":["bot-g1"]},
{"id":"bot-label","type":"text","x":510,"y":120,"width":60,"height":20,"text":"Agent","backgroundColor":"transparent","groupIds":["bot-g1"]},
{"id":"box",`, 1)
		scene := mustScene(t, two, nil)
		lines := strings.Split(scene.Text, "\n")
		if len(lines) != 3 || !strings.Contains(lines[1], `"icon":"bot","x":500`) || !strings.Contains(lines[1], `"parts":["bot-icon-1"]`) ||
			!strings.Contains(lines[1], `"label":"Agent","text":"bot-label"`) || strings.Contains(lines[0], "bot") {
			t.Errorf("each holder lists its own group's members:\n%s", scene.Text)
		}
	})
}

func TestSceneSummaryEmptyAndBroken(t *testing.T) {
	scene, err := SceneSummary([]byte(`{"type":"excalidraw","elements":[]}`), nil)
	if err != nil || scene.Text != "" || scene.Shapes != 0 {
		t.Errorf("empty board: %+v %v", scene, err)
	}
	if _, err := SceneSummary([]byte(`{"elements":[`), nil); err == nil {
		t.Errorf("a file that won't parse must be an error")
	}
}

// gridEl is one element of a grid fixture: a box, text or arrow of the given type in group g (none when ""), with the keys
// of its customData (without the braces) and any further top-level keys.
func gridEl(id, typ string, x, y, w, h int, g, custom, extra string) string {
	s := fmt.Sprintf(`{"id":%q,"type":%q,"x":%d,"y":%d,"width":%d,"height":%d`, id, typ, x, y, w, h)
	if g != "" {
		s += fmt.Sprintf(`,"groupIds":[%q]`, g)
	}
	if custom != "" {
		s += `,"customData":{` + custom + `}`
	}
	if extra != "" {
		s += "," + extra
	}
	return s + "}"
}

// laneBoardEls is a lane board "s" (2 lanes, 3 cards, one arrow) in the frame f1, as Arc lays one out, with the parts in
// the file in no particular order: lane 2 before the holder, and a card's texts before its box.
func laneBoardEls() []string {
	const g, f = "s-g1", `"frameId":"f1"`
	return []string{
		gridEl("s-l2", "rectangle", 284, 0, 268, 300, g, `"role":"lane","lane":2`, f),
		gridEl("s-l2-title", "text", 300, 16, 40, 20, g, `"role":"lane-title","lane":2`, `"text":"RQ2",`+f),
		gridEl("s-c3", "rectangle", 300, 52, 236, 90, g, `"role":"card","lane":2,"card":1,"kind":"waiting"`, `"backgroundColor":"#fcc419",`+f),
		gridEl("s-c3-t", "text", 312, 64, 60, 20, g, `"role":"card-title","lane":2,"card":1`, `"text":"Run 3",`+f),
		gridEl("s-c3-s", "text", 312, 90, 40, 24, g, `"role":"card-status","lane":2,"card":1`, `"text":"Chờ",`+f),
		gridEl("s", "rectangle", 0, 0, 560, 300, g, `"role":"lanes","columns":2`, `"strokeColor":"transparent",`+f),
		gridEl("s-l1", "rectangle", 0, 0, 268, 300, g, `"role":"lane","lane":1`, f),
		gridEl("s-l1-title", "text", 16, 16, 100, 20, g, `"role":"lane-title","lane":1`, `"text":"RQ1 · baseline",`+f),
		gridEl("s-c2", "rectangle", 16, 190, 236, 60, g, `"role":"card","lane":1,"card":2`, f),
		gridEl("s-c2-t", "text", 28, 202, 100, 20, g, `"role":"card-title","lane":1,"card":2`, `"text":"Chạy\nthử 2","originalText":"Chạy thử 2",`+f),
		gridEl("s-c1", "rectangle", 16, 52, 236, 110, g, `"role":"card","lane":1,"card":1,"kind":"done"`, `"backgroundColor":"#8ce99a",`+f),
		gridEl("s-c1-d", "text", 28, 130, 30, 16, g, `"role":"card-detail","lane":1,"card":1`, `"text":"42%",`+f),
		gridEl("s-c1-s", "text", 28, 90, 40, 24, g, `"role":"card-status","lane":1,"card":1`, `"text":"Xong",`+f),
		gridEl("s-c1-t", "text", 28, 64, 60, 20, g, `"role":"card-title","lane":1,"card":1`, `"text":"Run\n1","originalText":"Run\n1",`+f),
		gridEl("s-a1", "arrow", 130, 162, 0, 28, g, `"role":"lane-arrow"`, `"startBinding":{"elementId":"s-c1"},"endBinding":{"elementId":"s-c2"},`+f),
		gridEl("s-a1-label", "text", 140, 170, 40, 16, g, "", `"text":"feeds","containerId":"s-a1",`+f),
	}
}

// tableEls is a table "t" of two columns and two data rows, with a fill on one cell and one on a whole row, its parts out
// of order.
func tableEls() []string {
	const g = "t-g1"
	cell := func(id string, row, col int, text string) string {
		return gridEl(id, "text", 12+col*100, 400+row*40, 80, 20, g, fmt.Sprintf(`"role":"cell","row":%d,"col":%d`, row, col), fmt.Sprintf(`"text":%q`, text))
	}
	return []string{
		cell("t-r1c1", 1, 1, "baseline"), cell("t-r1c2", 1, 2, "42%"),
		gridEl("t", "rectangle", 0, 400, 400, 120, g, `"role":"table"`, `"strokeColor":"transparent"`),
		gridEl("t-h", "rectangle", 0, 400, 400, 40, g, `"role":"table-header"`, `"backgroundColor":"#dee2e6"`),
		cell("t-r0c2", 0, 2, "Pass"), cell("t-r0c1", 0, 1, "Run"),
		gridEl("t-line-1", "line", 0, 440, 400, 0, g, `"role":"table-line"`, ""),
		gridEl("t-line-2", "line", 0, 480, 400, 0, g, `"role":"table-line"`, ""),
		cell("t-r2c1", 2, 1, "LLM"), cell("t-r2c2", 2, 2, "61%"),
		gridEl("t-f2", "rectangle", 100, 480, 100, 40, g, `"role":"cell-fill","row":2,"col":2,"kind":"done"`, `"backgroundColor":"#8ce99a"`),
		gridEl("t-f1", "rectangle", 0, 440, 400, 40, g, `"role":"cell-fill","row":1,"kind":"bad"`, `"backgroundColor":"#ffa8a8"`),
	}
}

// answerEls is an answer box id at (x, y): its holder, the question over it, and the box's bound text (the words, or the
// hint while unanswered) when words is not "".
func answerEls(id string, x, y int, question, hint, sent, words string) []string {
	g := id + "-g1"
	custom := fmt.Sprintf(`"role":"answer","question":%q,"hint":%q,"sent":%q`, question, hint, sent)
	els := []string{
		gridEl(id+"-q", "text", x, y-30, 200, 20, g, `"role":"answer-question"`, fmt.Sprintf(`"text":%q`, question)),
		gridEl(id, "rectangle", x, y, 320, 44, g, custom, ""),
	}
	if words != "" {
		els = append(els, gridEl(id+"-label", "text", x+12, y+12, 100, 20, g, "", fmt.Sprintf(`"text":%q,"containerId":%q`, words, id)))
	}
	return els
}

func gridScene(parts ...[]string) string {
	var all []string
	for _, p := range parts {
		all = append(all, p...)
	}
	return `{"type":"excalidraw","version":2,"elements":[` + strings.Join(all, ",\n") + `]}`
}

// gridBoard has the lane board in a clean drawing, a loose text, the table and two answer boxes (one unanswered: its bound
// text is still its hint; one answered).
func gridBoard() string {
	frame := `{"id":"f1","type":"frame","x":-20,"y":-20,"width":600,"height":340,"name":"Status","customData":{"arcStyle":"clean"}}`
	loose := gridEl("loose", "text", 700, 0, 40, 20, "", "", `"text":"mine"`)
	return gridScene([]string{frame}, laneBoardEls(), []string{loose}, tableEls(),
		answerEls("a1", 0, 560, "How many runs a day?", "A number", "", "A number"),
		answerEls("a2", 400, 560, "Which seed?", "Type here", "7", "7"))
}

// lineOf is the summary line of the element id, "" when it has none.
func lineOf(s Scene, id string) string {
	for l := range strings.SplitSeq(s.Text, "\n") {
		if strings.HasPrefix(l, `{"id":"`+id+`",`) {
			return l
		}
	}
	return ""
}

const (
	wantFrameLine = `{"id":"f1","type":"frame","x":-20,"y":-20,"w":600,"h":340,"label":"Status","style":"clean"}`
	wantLaneLine  = `{"id":"s","type":"lanes","x":0,"y":0,"w":560,"h":300,"columns":2,"lanes":[` +
		`{"title":"RQ1 · baseline","cards":[` +
		`{"id":"s-c1","title":"Run 1","status":"Xong","detail":"42%","kind":"done","texts":{"title":"s-c1-t","status":"s-c1-s","detail":"s-c1-d"}},` +
		`{"id":"s-c2","title":"Chạy thử 2","texts":{"title":"s-c2-t"}}]},` +
		`{"title":"RQ2","cards":[{"id":"s-c3","title":"Run 3","status":"Chờ","kind":"waiting","texts":{"title":"s-c3-t","status":"s-c3-s"}}]}],` +
		`"arrows":[{"from":"s-c1","to":"s-c2","label":"feeds"}],"group":"s-g1","frame":"f1"}`
	wantLooseLine = `{"id":"loose","type":"text","x":700,"y":0,"w":40,"h":20,"text":"mine"}`
	wantTableLine = `{"id":"t","type":"table","x":0,"y":400,"w":400,"h":120,"columns":["Run","Pass"],` +
		`"rows":[["baseline","42%"],["LLM","61%"]],"fills":[{"row":1,"kind":"bad"},{"row":2,"col":2,"kind":"done"}],` +
		`"ids":[["t-r0c1","t-r0c2"],["t-r1c1","t-r1c2"],["t-r2c1","t-r2c2"]],"group":"t-g1"}`
	wantAnswer1Line = `{"id":"a1","type":"answer","x":0,"y":560,"w":320,"h":44,"label":"answer to \"How many runs a day?\": (unanswered)","group":"a1-g1"}`
	wantAnswer2Line = `{"id":"a2","type":"answer","x":400,"y":560,"w":320,"h":44,"label":"answer to \"Which seed?\": 7","group":"a2-g1"}`
)

// a lane board, a table and an answer box are one line each, at their holder, in the keys and order §5 gives; every member
// stays in Types, FrameOf and Locked, and Grids, GridOf and Cards say what is one
func TestSceneSummaryGrids(t *testing.T) {
	board := gridBoard()
	scene := mustScene(t, board, nil)
	want := []string{wantFrameLine, wantLaneLine, wantLooseLine, wantTableLine, wantAnswer1Line, wantAnswer2Line}
	got := strings.Split(scene.Text, "\n")
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("lines:\n got %s\nwant %s", scene.Text, strings.Join(want, "\n"))
	}

	// a grid's members: its holder first, then the rest in element order; bound text goes with its container
	laneMembers := []string{"s", "s-l2", "s-l2-title", "s-c3", "s-c3-t", "s-c3-s", "s-l1", "s-l1-title", "s-c2", "s-c2-t", "s-c1", "s-c1-d", "s-c1-s", "s-c1-t", "s-a1"}
	tableMembers := []string{"t", "t-r1c1", "t-r1c2", "t-h", "t-r0c2", "t-r0c1", "t-line-1", "t-line-2", "t-r2c1", "t-r2c2", "t-f2", "t-f1"}
	wantGrids := map[string]Grid{
		"s":  {Type: "lanes", X: 0, Y: 0, Members: laneMembers},
		"t":  {Type: "table", X: 0, Y: 400, Members: tableMembers},
		"a1": {Type: "answer", X: 0, Y: 560, Members: []string{"a1", "a1-q"}},
		"a2": {Type: "answer", X: 400, Y: 560, Members: []string{"a2", "a2-q"}},
	}
	if len(scene.Grids) != len(wantGrids) {
		t.Errorf("grids: got %d, want %d: %+v", len(scene.Grids), len(wantGrids), scene.Grids)
	}
	wantGridOf := map[string]string{}
	for holder, w := range wantGrids {
		g, ok := scene.Grids[holder]
		if !ok || g.Type != w.Type || g.X != w.X || g.Y != w.Y || !slices.Equal(g.Members, w.Members) {
			t.Errorf("grid %s:\n got %+v\nwant %+v", holder, g, w)
		}
		for _, m := range w.Members {
			wantGridOf[m] = holder
		}
	}
	if len(scene.GridOf) != len(wantGridOf) {
		t.Errorf("GridOf: got %d members, want %d: %v", len(scene.GridOf), len(wantGridOf), scene.GridOf)
	}
	for m, holder := range wantGridOf {
		if scene.GridOf[m] != holder {
			t.Errorf("GridOf[%s] = %q, want %q", m, scene.GridOf[m], holder)
		}
	}
	if len(scene.Cards) != 3 || !scene.Cards["s-c1"] || !scene.Cards["s-c2"] || !scene.Cards["s-c3"] {
		t.Errorf("cards: got %v, want the three card boxes (a card's kind is what an update may change)", scene.Cards)
	}

	// the holder's type is the grid's; every member keeps its own; bound text is not shown
	for id, typ := range map[string]string{
		"s": "lanes", "t": "table", "a1": "answer", "a2": "answer",
		"s-c1": "rectangle", "s-c1-t": "text", "s-a1": "arrow", "t-line-1": "line", "t-h": "rectangle", "a1-q": "text", "loose": "text", "f1": "frame",
	} {
		if scene.Types[id] != typ {
			t.Errorf("Types[%s] = %q, want %q", id, scene.Types[id], typ)
		}
	}
	for _, hidden := range []string{"s-a1-label", "a2-label"} {
		if _, ok := scene.Types[hidden]; ok {
			t.Errorf("%q is bound text and must stay out of Types", hidden)
		}
	}
	for _, id := range laneMembers {
		if scene.FrameOf[id] != "f1" {
			t.Errorf("FrameOf[%s] = %q, want f1", id, scene.FrameOf[id])
		}
	}
	if len(scene.FrameOf) != len(laneMembers) {
		t.Errorf("FrameOf: got %d, want only the lane board's %d members: %v", len(scene.FrameOf), len(laneMembers), scene.FrameOf)
	}
	// every live element counts but the frame and the bound text: 15 lane-board parts, the loose text, 12 table parts and the
	// two answer boxes with their questions
	if scene.Shapes != 32 {
		t.Errorf("shapes: got %d, want 32", scene.Shapes)
	}
	if len(scene.Locked) != 0 {
		t.Errorf("nothing is locked: %v", scene.Locked)
	}

	t.Run("a board with no grid has none", func(t *testing.T) {
		plain := mustScene(t, sceneIconBoardFile, nil)
		if len(plain.Grids) != 0 || len(plain.GridOf) != 0 || len(plain.Cards) != 0 {
			t.Errorf("grids on a board with none: %+v %v %v", plain.Grids, plain.GridOf, plain.Cards)
		}
	})

	t.Run("a word changed on a card text shows in the line", func(t *testing.T) {
		edited := mustScene(t, strings.Replace(board, `"text":"Xong"`, `"text":"Đã rút"`, 1), nil)
		line := lineOf(edited, "s")
		if !strings.Contains(line, `{"id":"s-c1","title":"Run 1","status":"Đã rút","detail":"42%","kind":"done"`) || strings.Contains(line, "Xong") {
			t.Errorf("the card reads the word as it is now:\n%s", line)
		}
		edited = mustScene(t, strings.Replace(board, `"text":"Pass"`, `"text":"Tỉ lệ"`, 1), nil)
		if line := lineOf(edited, "t"); !strings.Contains(line, `"columns":["Run","Tỉ lệ"]`) {
			t.Errorf("the table reads the header as it is now:\n%s", line)
		}
	})

	t.Run("a selected or locked member marks the line", func(t *testing.T) {
		sel := mustScene(t, board, []string{"s-c1-s"})
		if !strings.HasSuffix(lineOf(sel, "s"), `"frame":"f1","selected":true}`) || strings.Count(sel.Text, `"selected":true`) != 1 {
			t.Errorf("a selected card text selects the lane board's line, and only it:\n%s", sel.Text)
		}
		if got := mustScene(t, board, []string{"s"}); !strings.Contains(lineOf(got, "s"), `"selected":true`) {
			t.Errorf("the selected holder marks the line:\n%s", got.Text)
		}
		if got := mustScene(t, board, []string{"t-r1c2"}); !strings.HasSuffix(lineOf(got, "t"), `"group":"t-g1","selected":true}`) {
			t.Errorf("a selected cell selects the table's line:\n%s", got.Text)
		}

		locked := mustScene(t, strings.Replace(board, `{"id":"s-c3-t",`, `{"id":"s-c3-t","locked":true,`, 1), nil)
		if !strings.HasSuffix(lineOf(locked, "s"), `"frame":"f1","locked":true}`) || strings.Count(locked.Text, `"locked":true`) != 1 {
			t.Errorf("a locked card text locks the lane board's line, and only it:\n%s", locked.Text)
		}
		if len(locked.Locked) != 1 || !locked.Locked["s-c3-t"] || locked.Locked["s"] {
			t.Errorf("Locked holds the locked member's own id: %v", locked.Locked)
		}
	})

	t.Run("a deleted holder leaves its parts as plain lines", func(t *testing.T) {
		gone := mustScene(t, strings.Replace(board, `{"id":"s",`, `{"id":"s","isDeleted":true,`, 1), nil)
		if strings.Contains(gone.Text, `"type":"lanes"`) || strings.Contains(gone.Text, `"lanes":[`) {
			t.Fatalf("a lane board with no holder is no lane board:\n%s", gone.Text)
		}
		for _, id := range laneMembers[1:] {
			if lineOf(gone, id) == "" {
				t.Errorf("%s must be a line of its own once its holder is gone", id)
			}
		}
		if line := lineOf(gone, "s-c1-t"); !strings.Contains(line, `"text":"Run\n1"`) || !strings.Contains(line, `"group":"s-g1"`) {
			t.Errorf("a part reads as a plain text (as any text does, line break and all), in its group: %s", line)
		}
		if line := lineOf(gone, "s-a1"); !strings.Contains(line, `"label":"feeds","start":"s-c1","end":"s-c2"`) {
			t.Errorf("the arrow reads as a plain arrow: %s", line)
		}
		if _, ok := gone.Types["s"]; ok || len(gone.Grids) != 3 || gone.Grids["s"].Type != "" || gone.GridOf["s-c1"] != "" || len(gone.Cards) != 0 {
			t.Errorf("no grid, no member and no card of it: %v %v %v %v", gone.Types["s"], gone.Grids, gone.GridOf, gone.Cards)
		}
		if gone.Types["s-c1"] != "rectangle" || gone.Shapes != 31 {
			t.Errorf("the parts stay in Types and Shapes: %q %d", gone.Types["s-c1"], gone.Shapes)
		}
		// the other grids are untouched
		if lineOf(gone, "t") != wantTableLine || lineOf(gone, "a1") != wantAnswer1Line {
			t.Errorf("the table and the answer boxes read as before:\n%s", gone.Text)
		}
	})

	t.Run("a part taken out of its group is a plain line again", func(t *testing.T) {
		stray := mustScene(t, strings.Replace(board, `{"id":"s-c2-t","type":"text","x":28,"y":202,"width":100,"height":20,"groupIds":["s-g1"]`,
			`{"id":"s-c2-t","type":"text","x":28,"y":202,"width":100,"height":20,"groupIds":[]`, 1), nil)
		if !strings.Contains(lineOf(stray, "s"), `{"id":"s-c2","title":""}`) {
			t.Errorf("the card has lost its title:\n%s", lineOf(stray, "s"))
		}
		if line := lineOf(stray, "s-c2-t"); !strings.Contains(line, `"text":"Chạy thử 2"`) || stray.GridOf["s-c2-t"] != "" {
			t.Errorf("the stray text is a plain line, out of the grid: %q %v", line, stray.GridOf["s-c2-t"])
		}
	})

	t.Run("a member grouped by hand with a loose shape keeps its grid", func(t *testing.T) {
		grouped := strings.Replace(board, `{"id":"s-c3-t","type":"text","x":312,"y":64,"width":60,"height":20,"groupIds":["s-g1"]`,
			`{"id":"s-c3-t","type":"text","x":312,"y":64,"width":60,"height":20,"groupIds":["s-g1","hand-g2"]`, 1)
		grouped = strings.Replace(grouped, `{"id":"loose","type":"text","x":700,"y":0,"width":40,"height":20`,
			`{"id":"loose","type":"text","x":700,"y":0,"width":40,"height":20,"groupIds":["hand-g2"]`, 1)
		scene := mustScene(t, grouped, nil)
		if lineOf(scene, "s") != wantLaneLine || scene.GridOf["s-c3-t"] != "s" || scene.GridOf["loose"] != "" {
			t.Errorf("the lane board reads as before, and the loose text is no member: %v\n%s", scene.GridOf["loose"], scene.Text)
		}
		if line := lineOf(scene, "loose"); !strings.Contains(line, `"group":"hand-g2"`) {
			t.Errorf("the loose text keeps its own line and group: %s", line)
		}
	})

	t.Run("an arrow that joins no two cards of the board is left out", func(t *testing.T) {
		off := mustScene(t, strings.Replace(board, `"endBinding":{"elementId":"s-c2"}`, `"endBinding":{"elementId":"loose"}`, 1), nil)
		if line := lineOf(off, "s"); strings.Contains(line, `"arrows"`) || !strings.HasSuffix(line, `"group":"s-g1","frame":"f1"}`) {
			t.Errorf("an arrow bound to a shape that is no card of the board is not an entry's arrow:\n%s", line)
		}
		unbound := mustScene(t, strings.Replace(board, `"startBinding":{"elementId":"s-c1"},`, ``, 1), nil)
		if strings.Contains(lineOf(unbound, "s"), `"arrows"`) {
			t.Errorf("an arrow bound at one end only is not an entry's arrow:\n%s", lineOf(unbound, "s"))
		}
		// the arrow is still a member: it goes with the lane board
		if off.GridOf["s-a1"] != "s" {
			t.Errorf("the arrow is still a member of the lane board")
		}
	})

	t.Run("a table keeps a row of empty cells and a cell that has no text", func(t *testing.T) {
		// an empty cell has no text element; the lines under the rows still say how many data rows there are
		noRow := board
		for _, id := range []string{"t-r2c1", "t-r2c2"} {
			noRow = strings.Replace(noRow, `{"id":"`+id+`",`, `{"id":"`+id+`","isDeleted":true,`, 1)
		}
		s := mustScene(t, noRow, nil)
		line := lineOf(s, "t")
		if !strings.Contains(line, `"rows":[["baseline","42%"],["",""]]`) || !strings.Contains(line, `"ids":[["t-r0c1","t-r0c2"],["t-r1c1","t-r1c2"],["",""]]`) {
			t.Errorf("the empty last row stays a row:\n%s", line)
		}
		hole := mustScene(t, strings.Replace(board, `{"id":"t-r1c2",`, `{"id":"t-r1c2","isDeleted":true,`, 1), nil)
		line = lineOf(hole, "t")
		if !strings.Contains(line, `"rows":[["baseline",""],["LLM","61%"]]`) || !strings.Contains(line, `["t-r1c1",""]`) {
			t.Errorf("a missing cell reads as an empty one:\n%s", line)
		}
	})

	t.Run("a mark that is malformed reads as no mark and never fails the scene", func(t *testing.T) {
		// a card whose lane is not a number has no lane: it is no entry of the lane board's line
		odd := mustScene(t, strings.Replace(board, `"role":"card","lane":2,"card":1,"kind":"waiting"`, `"role":"card","lane":"2","card":1,"kind":"waiting"`, 1), nil)
		if line := lineOf(odd, "s"); !strings.Contains(line, `{"title":"RQ2","cards":[]}`) || strings.Contains(line, "s-c3") {
			t.Errorf("a card with no lane is left out, its lane stays:\n%s", line)
		}
		// a kind that is none of the four reads as none
		bad := mustScene(t, strings.Replace(board, `"card":1,"kind":"done"`, `"card":1,"kind":"purple"`, 1), nil)
		if line := lineOf(bad, "s"); !strings.Contains(line, `{"id":"s-c1","title":"Run 1","status":"Xong","detail":"42%","texts"`) {
			t.Errorf("an unknown kind is no kind:\n%s", line)
		}
		// a customData that is not an object, or whose role is not text, makes the holder no holder
		for _, custom := range []string{`"oops"`, `null`, `[1]`, `{"role":7}`, `{"role":"carousel"}`} {
			holder := strings.Replace(board, `"customData":{"role":"lanes","columns":2}`, `"customData":`+custom, 1)
			s, err := SceneSummary([]byte(holder), nil)
			if err != nil || strings.Contains(s.Text, `"type":"lanes"`) || s.Grids["s"].Type != "" || lineOf(s, "s") == "" || s.Types["s"] != "rectangle" {
				t.Errorf("customData %s: want a plain rectangle and no error, got %v %q", custom, err, s.Types["s"])
			}
		}
		// one malformed key does not take the others with it
		mixed := strings.Replace(board, `"role":"lanes","columns":2`, `"role":"lanes","columns":"two","icon":5,"main":"yes"`, 1)
		s := mustScene(t, mixed, nil)
		if line := lineOf(s, "s"); !strings.HasPrefix(line, `{"id":"s","type":"lanes","x":0,"y":0,"w":560,"h":300,"lanes":[`) {
			t.Errorf("the role is read though the other keys are not:\n%s", line)
		}
		// a malformed key on a plain element stays as harmless as before
		withMain := strings.Replace(modelSceneFile, `{"n":1,"main":true}`, `{"main":true,"icon":5}`, 1)
		if m := mustScene(t, withMain, nil); m.Model != "m1" {
			t.Errorf("main is read though icon is malformed: %q", m.Model)
		}
	})
}

// an answer box reads `answer to "<question>": <words>`, or (unanswered) while it holds its hint or nothing
func TestSceneSummaryAnswerLine(t *testing.T) {
	label := func(t *testing.T, s Scene, id string) string {
		t.Helper()
		line := lineOf(s, id)
		var got struct {
			Id, Type, Label string
			W, H            int
		}
		if err := json.Unmarshal([]byte(line), &got); err != nil || got.Type != "answer" {
			t.Fatalf("%s is not an answer line (%v): %q", id, err, line)
		}
		return got.Label
	}
	answer := func(question, hint, sent, words string) Scene {
		return mustScene(t, gridScene(answerEls("a", 0, 100, question, hint, sent, words)), nil)
	}

	scene := mustScene(t, gridBoard(), nil)
	if got := label(t, scene, "a1"); got != `answer to "How many runs a day?": (unanswered)` {
		t.Errorf("unanswered: %q", got)
	}
	if got := label(t, scene, "a2"); got != `answer to "Which seed?": 7` {
		t.Errorf("answered: %q", got)
	}
	if lineOf(scene, "a1-q") != "" || lineOf(scene, "a2-q") != "" {
		t.Errorf("the question's text is part of the answer's line, not a line of its own:\n%s", scene.Text)
	}

	t.Run("quotes stay in the line as JSON, and a line break in the words reads as a space", func(t *testing.T) {
		s := answer(`Is "x" ok?`, "Type here", "", "yes\nno, \"x\"")
		if got := label(t, s, "a"); got != `answer to "Is "x" ok?": yes no, "x"` {
			t.Errorf("label: %q", got)
		}
	})

	t.Run("a box with no bound text, or none but its hint, is unanswered", func(t *testing.T) {
		for name, s := range map[string]Scene{
			"cleared": answer("Which seed?", "Type here", "", ""),
			"hint":    answer("Which seed?", "Type here", "", "Type here"),
		} {
			if got := label(t, s, "a"); got != `answer to "Which seed?": (unanswered)` {
				t.Errorf("%s: %q", name, got)
			}
		}
		if s := answer("Which seed?", "Type here", "", "Type here!"); !strings.Contains(label(t, s, "a"), ": Type here!") {
			t.Errorf("words that only start with the hint are an answer")
		}
	})

	t.Run("the original words win over the wrapped ones", func(t *testing.T) {
		file := strings.Replace(gridScene(answerEls("a", 0, 100, "Which seed?", "Type here", "", "seven\nsix")), `"text":"seven\nsix"`, `"text":"seven\nsix","originalText":"seven, six"`, 1)
		if got := label(t, mustScene(t, file, nil), "a"); got != `answer to "Which seed?": seven, six` {
			t.Errorf("label: %q", got)
		}
	})

	t.Run("a box with no question in its mark reads the question text over it", func(t *testing.T) {
		file := strings.Replace(gridScene(answerEls("a", 0, 100, "Which seed?", "Type here", "", "7")), `"question":"Which seed?",`, ``, 1)
		if got := label(t, mustScene(t, file, nil), "a"); got != `answer to "Which seed?": 7` {
			t.Errorf("label: %q", got)
		}
	})

	t.Run("selected, locked, group and frame are the line's", func(t *testing.T) {
		file := gridScene(answerEls("a", 0, 100, "Which seed?", "Type here", "", "7"))
		file = strings.Replace(file, `{"id":"a","type":"rectangle"`, `{"id":"a","frameId":"f1","type":"rectangle"`, 1)
		file = strings.Replace(file, `]}`, `,{"id":"f1","type":"frame","x":-10,"y":-50,"width":400,"height":200,"name":"Q"}]}`, 1)
		s := mustScene(t, file, []string{"a-q"})
		if line := lineOf(s, "a"); !strings.HasSuffix(line, `"group":"a-g1","frame":"f1","selected":true}`) {
			t.Errorf("a selected question marks the answer's line: %s", line)
		}
		if s.FrameOf["a"] != "f1" || s.FrameOf["a-q"] != "" {
			t.Errorf("each element keeps its own frame: %v", s.FrameOf)
		}
		locked := mustScene(t, strings.Replace(file, `{"id":"a-q",`, `{"id":"a-q","locked":true,`, 1), nil)
		if !strings.Contains(lineOf(locked, "a"), `"locked":true`) || !locked.Locked["a-q"] {
			t.Errorf("a locked question locks the answer's line: %s", locked.Text)
		}
	})
}

// a frame line of a clean drawing carries "style":"clean", after the model mark
func TestSceneSummaryCleanFrame(t *testing.T) {
	frame := func(custom string) string {
		return `{"type":"excalidraw","elements":[{"id":"f1","type":"frame","x":0,"y":0,"width":100,"height":80,"name":"Plan"` + custom + `},
{"id":"b","type":"rectangle","x":10,"y":10,"width":50,"height":30,"frameId":"f1"` + custom + `}]}`
	}
	scene := mustScene(t, frame(`,"customData":{"arcStyle":"clean"}`), nil)
	lines := strings.Split(scene.Text, "\n")
	if lines[0] != `{"id":"f1","type":"frame","x":0,"y":0,"w":100,"h":80,"label":"Plan","style":"clean"}` {
		t.Errorf("a clean frame:\n%s", lines[0])
	}
	if strings.Contains(lines[1], "style") {
		t.Errorf("only a frame carries the style, a shape of a clean drawing does not:\n%s", lines[1])
	}

	for _, custom := range []string{``, `,"customData":{"n":1}`, `,"customData":{"arcStyle":"hand-drawn"}`, `,"customData":{"arcStyle":"Clean"}`,
		`,"customData":{"arcStyle":true}`, `,"customData":{"arcStyle":["clean"]}`, `,"customData":"clean"`, `,"customData":null`} {
		if line := strings.Split(mustScene(t, frame(custom), nil).Text, "\n")[0]; strings.Contains(line, "style") {
			t.Errorf("customData %q is no clean mark: %s", custom, line)
		}
	}

	model := mustScene(t, frame(`,"customData":{"main":true,"arcStyle":"clean"}`), []string{"f1"})
	if line := strings.Split(model.Text, "\n")[0]; line != `{"id":"f1","type":"frame","x":0,"y":0,"w":100,"h":80,"label":"Plan","model":true,"style":"clean","selected":true}` {
		t.Errorf("the model frame of a clean drawing:\n%s", line)
	}
}
