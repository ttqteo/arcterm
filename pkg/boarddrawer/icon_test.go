// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"bytes"
	"encoding/json"
	"log"
	"math"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// iconAnswer lands one add entry through ParseAnswer, as the drawer's reply does, and returns the shapes that land.
func iconAnswer(t *testing.T, entries string) []map[string]any {
	t.Helper()
	a, err := ParseAnswer(answerWith(`,"add":[`+entries+`]`), checkScene, "", false)
	if err != nil {
		t.Fatalf("icon refused: %v", err)
	}
	var shapes []map[string]any
	if err := json.Unmarshal([]byte(a.Add), &shapes); err != nil {
		t.Fatalf("expanded add is not a list: %v", err)
	}
	return shapes
}

// viaJSON is what the board receives of expanded elements: numbers as float64, points as nested lists.
func viaJSON(t *testing.T, elements []map[string]any) []map[string]any {
	t.Helper()
	b, err := json.Marshal(elements)
	if err != nil {
		t.Fatal(err)
	}
	var out []map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// shapeBounds is the box a skeleton covers. A line's comes from its points: its x, y is its first point, not its corner.
func shapeBounds(s map[string]any) (x0, y0, x1, y1 float64) {
	x, y := s["x"].(float64), s["y"].(float64)
	pts, _ := s["points"].([]any)
	if len(pts) == 0 {
		return x, y, x + s["width"].(float64), y + s["height"].(float64)
	}
	x0, y0, x1, y1 = math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for _, p := range pts {
		px, py := x+p.([]any)[0].(float64), y+p.([]any)[1].(float64)
		x0, y0, x1, y1 = math.Min(x0, px), math.Min(y0, py), math.Max(x1, px), math.Max(y1, py)
	}
	return x0, y0, x1, y1
}

func near(a, b float64) bool { return math.Abs(a-b) < 0.011 }

// partsOf is the icon's strokes: every shape but the holder and the label.
func partsOf(shapes []map[string]any, id string) []map[string]any {
	var parts []map[string]any
	for _, s := range shapes {
		if s["id"] != id && s["id"] != id+"-label" {
			parts = append(parts, s)
		}
	}
	return parts
}

func hasKey(s map[string]any, k string) bool {
	_, ok := s[k]
	return ok
}

func TestIconTableLoads(t *testing.T) {
	names := iconNames()
	if len(names) < 100 || !slices.IsSorted(names) {
		t.Fatalf("%d names, sorted %v", len(names), slices.IsSorted(names))
	}
	table := iconTable()
	for _, name := range []string{"database", "server", "bot", "shield-check", "computer", "git-branch"} {
		def, ok := table[name]
		if !ok || len(def.Elements) == 0 {
			t.Errorf("the table lacks %q", name)
		}
	}
	// the two sources the spec names are both in it: a library item and a redrawn Lucide icon
	if table["database"].Source != "it-icons" || table["bot"].Source != "lucide" || table["computer"].Source != "network-topology" {
		t.Errorf("sources: %q %q %q", table["database"].Source, table["bot"].Source, table["computer"].Source)
	}
	for _, name := range names {
		for _, e := range table[name].Elements {
			if !slices.Contains([]string{"rectangle", "ellipse", "diamond", "line"}, e.Type) {
				t.Errorf("%s has an element of type %q", name, e.Type)
			}
			if e.Type == "line" && len(e.Points) < 2 {
				t.Errorf("%s has a line of %d points", name, len(e.Points))
			}
		}
	}
}

func TestIconExpandScalesAndPlaces(t *testing.T) {
	def := iconTable()["database"]
	for _, c := range []struct{ size, want float64 }{{64, 64}, {128, 128}, {500, 160}, {10, 32}, {0, 64}, {-5, 32}} {
		els := viaJSON(t, expandIcon("database", 100, 50, c.size, "", ""))
		if len(els) != len(def.Elements) {
			t.Fatalf("size %v: %d elements, the table has %d", c.size, len(els), len(def.Elements))
		}
		k := c.want / 64
		for i, e := range def.Elements {
			got := els[i]
			if got["type"] != e.Type || !near(got["x"].(float64), 100+e.X*k) || !near(got["y"].(float64), 50+e.Y*k) ||
				!near(got["width"].(float64), e.Width*k) || !near(got["height"].(float64), e.Height*k) {
				t.Fatalf("size %v, element %d: %v, want %v scaled by %v at 100,50", c.size, i, got, e, k)
			}
			if pts, _ := got["points"].([]any); len(pts) != len(e.Points) {
				t.Fatalf("size %v, element %d: %d points, want %d", c.size, i, len(pts), len(e.Points))
			} else {
				for j, p := range pts {
					if !near(p.([]any)[0].(float64), e.Points[j][0]*k) || !near(p.([]any)[1].(float64), e.Points[j][1]*k) {
						t.Fatalf("size %v, element %d, point %d: %v, want %v scaled by %v", c.size, i, j, p, e.Points[j], k)
					}
				}
			}
			x0, y0, x1, y1 := shapeBounds(got)
			if x0 < 100-0.02 || y0 < 50-0.02 || x1 > 100+c.want+0.02 || y1 > 50+c.want+0.02 {
				t.Errorf("size %v, element %d leaves the %v box: %v %v %v %v", c.size, i, c.want, x0, y0, x1, y1)
			}
			// the source's rotation, rounding and fill ride along; stroke width and roughness are the one normalization
			if got["strokeWidth"] != 2.0 || got["roughness"] != 1.0 {
				t.Errorf("element %d: strokeWidth %v roughness %v, want 2 and 1", i, got["strokeWidth"], got["roughness"])
			}
			if e.Angle != 0 && got["angle"] != e.Angle {
				t.Errorf("element %d: angle %v, want %v", i, got["angle"], e.Angle)
			}
			if e.Roundness != nil && !hasKey(got, "roundness") {
				t.Errorf("element %d lost its roundness", i)
			}
		}
	}
}

func TestIconExpandColors(t *testing.T) {
	const stroke, fill, tableFill = "#e03131", "#a5d8ff", "#ced4da"
	closed := func(src iconElement) bool {
		if src.Type != "line" {
			return true
		}
		n := len(src.Points)
		return n > 1 && src.Points[0] == src.Points[n-1]
	}

	// neither colour: no stroke colour on any part (the board's default), the table's fills stay
	computer := viaJSON(t, expandIcon("computer", 0, 0, 64, "", ""))
	filled := 0
	for _, e := range computer {
		if hasKey(e, "strokeColor") {
			t.Errorf("a part has strokeColor %v with none given", e["strokeColor"])
		}
		if e["backgroundColor"] == tableFill && e["fillStyle"] == "solid" {
			filled++
		}
	}
	if filled == 0 {
		t.Errorf("the table's fills (%s) did not stay on computer", tableFill)
	}

	// strokeColor only: every part has it, the table's fills stay
	for i, e := range viaJSON(t, expandIcon("computer", 0, 0, 64, stroke, "")) {
		if e["strokeColor"] != stroke {
			t.Errorf("part %d: strokeColor %v", i, e["strokeColor"])
		}
		if hasKey(computer[i], "backgroundColor") != hasKey(e, "backgroundColor") || computer[i]["backgroundColor"] != e["backgroundColor"] {
			t.Errorf("part %d: a stroke colour changed its fill: %v", i, e)
		}
	}

	// backgroundColor only: each closed part and each part that had a table fill takes it, solid; no table fill is left
	for _, name := range []string{"computer", "bot", "database", "hub"} {
		def := iconTable()[name]
		for i, e := range viaJSON(t, expandIcon(name, 0, 0, 64, "", fill)) {
			if hasKey(e, "strokeColor") {
				t.Errorf("%s part %d: strokeColor %v with none given", name, i, e["strokeColor"])
			}
			src := def.Elements[i]
			wantFill := closed(src) || src.BackgroundColor != ""
			switch {
			case wantFill && (e["backgroundColor"] != fill || e["fillStyle"] != "solid"):
				t.Errorf("%s part %d (%s) should be filled %s solid: %v", name, i, src.Type, fill, e)
			case !wantFill && hasKey(e, "backgroundColor"):
				t.Errorf("%s part %d (%s, open) must not be filled: %v", name, i, src.Type, e)
			case e["backgroundColor"] == tableFill:
				t.Errorf("%s part %d kept the table's fill: %v", name, i, e)
			}
		}
	}
	// an open stroke (Lucide's check mark) is never filled; a circle is
	if e := viaJSON(t, expandIcon("check", 0, 0, 64, "", fill)); hasKey(e[0], "backgroundColor") {
		t.Errorf("an open line was filled: %v", e[0])
	}
	var sawFilled bool
	for _, e := range viaJSON(t, expandIcon("bot", 0, 0, 64, "", fill)) {
		sawFilled = sawFilled || (e["backgroundColor"] == fill && e["fillStyle"] == "solid")
	}
	if !sawFilled {
		t.Errorf("no closed part of bot was filled")
	}

	// both
	for i, e := range viaJSON(t, expandIcon("hub", 0, 0, 64, stroke, fill)) {
		if e["strokeColor"] != stroke {
			t.Errorf("part %d lost the stroke colour: %v", i, e)
		}
	}
}

func TestIconExpandUnknownName(t *testing.T) {
	if els := expandIcon("no-such-icon", 0, 0, 64, "", ""); els != nil {
		t.Errorf("an unknown name expanded to %d elements", len(els))
	}
	if _, ok := iconTable()["Database"]; ok {
		t.Errorf("names are the table's own, lowercase")
	}
}

func TestIconWrapLabel(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"Orders", "Orders"},
		{"  Orders   DB  ", "Orders DB"},
		{"the orders database", "the orders\ndatabase"},
		{"abcdefghijklmnop", "abcdefghijklmnop"},                // exactly 16 fits
		{"abcdefghijklmnopq", "abcdefghijklmnopq"},              // a word longer than 16 is never cut
		{"one two three four five", "one two three\nfour five"}, // 13 + " four" would pass 16
		{"first\nsecond line wrapped here", "first\nsecond line\nwrapped here"},
		{"Cơ sở dữ liệu đơn hàng", "Cơ sở dữ liệu\nđơn hàng"}, // runes, not bytes
	} {
		if got := wrapIconLabel(c.in, iconLabelRunes); got != c.want {
			t.Errorf("wrap %q = %q, want %q", c.in, got, c.want)
		}
	}
}

// the entry, in add: holder, parts and label, one group; the holder keeps the id, is transparent and carries the name
func TestIconAddLayout(t *testing.T) {
	for _, c := range []struct{ name, source string }{{"bot", "lucide"}, {"database", "it-icons"}} {
		t.Run(c.name, func(t *testing.T) {
			if iconTable()[c.name].Source != c.source {
				t.Fatalf("the test wants a %s icon, %q is %s", c.source, c.name, iconTable()[c.name].Source)
			}
			shapes := iconAnswer(t, `{"type":"icon","id":"i","name":"`+c.name+`","x":100,"y":50,"label":"Queue"}`)
			m := byId(shapes)
			parts := partsOf(shapes, "i")
			if len(shapes) != 1+len(iconTable()[c.name].Elements)+1 || len(parts) != len(iconTable()[c.name].Elements) {
				t.Fatalf("%d shapes, %d parts, the table has %d elements", len(shapes), len(parts), len(iconTable()[c.name].Elements))
			}
			holder, label := m["i"], m["i-label"]
			if holder == nil || label == nil {
				t.Fatalf("no holder or label among %v", m)
			}
			if holder["type"] != "rectangle" || holder["strokeColor"] != "transparent" || holder["backgroundColor"] != "transparent" ||
				holder["x"] != 100.0 || holder["y"] != 50.0 {
				t.Errorf("holder: %v", holder)
			}
			if cd, _ := holder["customData"].(map[string]any); cd["icon"] != c.name {
				t.Errorf("holder customData: %v", holder["customData"])
			}
			// 64 icon, a label of one short line (5 letters, 55 wide: narrower than the icon): the width is the icon's and 16 of
			// padding, the height 8 + icon + 8 + one 25-high line + 8
			if !near(holder["width"].(float64), 64+16) || !near(holder["height"].(float64), 64+8+25+16) {
				t.Errorf("holder size: %v x %v", holder["width"], holder["height"])
			}
			// one group, the same on every shape, made unique so another answer's "i" does not share it
			group := holder["groupIds"].([]any)[0].(string)
			if !strings.HasPrefix(group, "i-") || len(group) <= len("i-") {
				t.Errorf("group %q", group)
			}
			for _, s := range shapes {
				if g := s["groupIds"].([]any); len(g) != 1 || g[0] != group {
					t.Errorf("%v is not in the icon's group", s["id"])
				}
			}
			for n, p := range parts {
				if want := "i-icon-" + strconv.Itoa(n); p["id"] != want {
					t.Errorf("part %d is %v, want %s", n, p["id"], want)
				}
			}
			// the parts sit in the icon's box, which sits 8 below the holder's top and centred on it
			hx, hy, hw, hh := holder["x"].(float64), holder["y"].(float64), holder["width"].(float64), holder["height"].(float64)
			iconX, iconY := hx+(hw-64)/2, hy+8
			for _, p := range parts {
				x0, y0, x1, y1 := shapeBounds(p)
				if x0 < iconX-0.02 || y0 < iconY-0.02 || x1 > iconX+64+0.02 || y1 > iconY+64+0.02 {
					t.Errorf("%v leaves the icon's box (%v,%v,%v,%v)", p["id"], x0, y0, x1, y1)
				}
				if x0 < hx || y0 < hy || x1 > hx+hw || y1 > hy+hh {
					t.Errorf("%v leaves the holder", p["id"])
				}
			}
			// the label is a free text, centred under the icon, inside the holder. A "center" text's x is its middle:
			// Excalidraw subtracts half the width itself, so x is the holder's centre, not the label's left edge
			if label["type"] != "text" || label["text"] != "Queue" || label["fontSize"] != 20.0 || label["textAlign"] != "center" {
				t.Errorf("label: %v", label)
			}
			lw := textWidth("Queue", 20)
			if !near(label["x"].(float64), hx+hw/2) || !near(label["y"].(float64), iconY+64+8) {
				t.Errorf("label at %v,%v: x is not the holder's centre %v, or y is not 8 under the icon (bottom %v)", label["x"], label["y"], hx+hw/2, iconY+64)
			}
			// the box Excalidraw will draw (x ± width/2, here the guessed width) lies inside the holder
			if label["x"].(float64)-lw/2 < hx || label["x"].(float64)+lw/2 > hx+hw {
				t.Errorf("label box %v..%v leaves the holder %v..%v", label["x"].(float64)-lw/2, label["x"].(float64)+lw/2, hx, hx+hw)
			}
			if label["y"].(float64)+25 > hy+hh {
				t.Errorf("label leaves the holder")
			}
			// no colour given: no stroke colour on any part or the label
			for _, s := range append(parts, label) {
				if hasKey(s, "strokeColor") {
					t.Errorf("%v has strokeColor %v with none given", s["id"], s["strokeColor"])
				}
			}
		})
	}
}

// checkLabelCentred checks an add icon's label against its holder: x is the holder's horizontal centre (a "center" text's x
// is its middle), and the box x ± w/2, w being the label's widest line, lies inside the holder.
func checkLabelCentred(t *testing.T, holder, label map[string]any, w float64) {
	t.Helper()
	if label == nil {
		t.Fatalf("no label beside the holder %v", holder["id"])
	}
	hx, hw, lx := holder["x"].(float64), holder["width"].(float64), label["x"].(float64)
	if !near(lx, hx+hw/2) {
		t.Errorf("%v: label x %v, want the holder's centre %v", label["id"], lx, hx+hw/2)
	}
	if lx-w/2 < hx-0.02 || lx+w/2 > hx+hw+0.02 {
		t.Errorf("%v: label box %v..%v leaves the holder %v..%v", label["id"], lx-w/2, lx+w/2, hx, hx+hw)
	}
}

func TestIconAddSizeAndLongLabel(t *testing.T) {
	// size 128 doubles the parts, and the holder grows with it; the long label wraps at 16 characters and may widen the holder
	shapes := iconAnswer(t, `{"type":"icon","id":"i","name":"server","x":0,"y":0,"size":128,"label":"the orders database server cluster"}`)
	m := byId(shapes)
	holder, label := m["i"], m["i-label"]
	if label["text"] != "the orders\ndatabase server\ncluster" {
		t.Errorf("wrapped label: %q", label["text"])
	}
	lw := textWidth("database server", 20)
	if want := math.Max(128, lw) + 16; !near(holder["width"].(float64), want) {
		t.Errorf("holder width %v, want %v", holder["width"], want)
	}
	if want := 128.0 + 8 + 3*25 + 16; !near(holder["height"].(float64), want) {
		t.Errorf("holder height %v, want %v", holder["height"], want)
	}
	first := partsOf(shapes, "i")[0]
	def := iconTable()["server"].Elements[0]
	hw := holder["width"].(float64)
	// a label as wide as the icon or wider: its x is still the holder's centre, and its box still inside the holder
	checkLabelCentred(t, holder, label, lw)
	if !near(first["x"].(float64), (hw-128)/2+def.X*2) || !near(first["width"].(float64), def.Width*2) || !near(first["y"].(float64), 8+def.Y*2) {
		t.Errorf("first part %v, want the table's %v doubled", first, def)
	}

	// a wide label widens the holder past a small icon, and the icon stays centred in it
	wideShapes := iconAnswer(t, `{"type":"icon","id":"w","name":"key","x":0,"y":0,"size":32,"label":"authentication"}`)
	wide := byId(wideShapes)["w"]
	if want := textWidth("authentication", 20) + 16; !near(wide["width"].(float64), want) {
		t.Errorf("wide holder %v, want %v", wide["width"], want)
	}
	key := iconTable()["key"].Elements[0]
	if got, want := partsOf(wideShapes, "w")[0]["x"].(float64), (wide["width"].(float64)-32)/2+key.X/2; !near(got, want) {
		t.Errorf("the 32 icon's first part is at x %v, want %v: centred in the wide holder", got, want)
	}
	// the label is wider than the 32 icon: it sets the holder's width, and is centred on it
	checkLabelCentred(t, wide, byId(wideShapes)["w-label"], textWidth("authentication", 20))

	// size 500 clamps to 160
	big := iconAnswer(t, `{"type":"icon","id":"b","name":"key","x":0,"y":0,"size":500,"label":"k"}`)
	if h := byId(big)["b"]; !near(h["width"].(float64), 160+16) || !near(h["height"].(float64), 160+8+25+16) {
		t.Errorf("a size of 500 must clamp to 160: holder %v x %v", h["width"], h["height"])
	}
}

func TestIconAddWithoutLabel(t *testing.T) {
	shapes := iconAnswer(t, `{"type":"icon","id":"i","name":"key","x":10,"y":20}`)
	m := byId(shapes)
	if m["i-label"] != nil {
		t.Errorf("no label was given, yet there is a label shape: %v", m["i-label"])
	}
	if h := m["i"]; !near(h["width"].(float64), 64+16) || !near(h["height"].(float64), 64+16) {
		t.Errorf("an icon with no label is padded 8 all round: %v x %v", h["width"], h["height"])
	}
}

func TestIconAddColors(t *testing.T) {
	shapes := iconAnswer(t, `{"type":"icon","id":"i","name":"computer","x":0,"y":0,"label":"Laptop","strokeColor":"#e03131","backgroundColor":"#a5d8ff","link":"f2"}`)
	m := byId(shapes)
	for _, s := range shapes {
		if s["id"] == "i" {
			if s["strokeColor"] != "transparent" || s["backgroundColor"] != "transparent" || s["link"] != "f2" {
				t.Errorf("the holder stays transparent and carries the link: %v", s)
			}
			continue
		}
		if s["strokeColor"] != "#e03131" {
			t.Errorf("%v: strokeColor %v", s["id"], s["strokeColor"])
		}
		if s["type"] != "text" && s["backgroundColor"] == "#ced4da" {
			t.Errorf("%v kept the table's fill", s["id"])
		}
	}
	if m["i-label"]["strokeColor"] != "#e03131" {
		t.Errorf("the label has no stroke colour: %v", m["i-label"])
	}
}

func TestIconLogsAnUnknownName(t *testing.T) {
	var buf bytes.Buffer
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	iconAnswer(t, `{"type":"icon","id":"u","name":"no-such-icon","x":0,"y":0,"label":"X"}`)
	if !strings.Contains(buf.String(), "no-such-icon") {
		t.Errorf("an unknown icon name left no log line: %q", buf.String())
	}
}
