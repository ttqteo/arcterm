// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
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
