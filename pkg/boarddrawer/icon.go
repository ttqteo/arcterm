// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	_ "embed"
	"encoding/json"
	"log"
	"maps"
	"math"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"
)

// An icon is a small hand-drawn picture the drawer puts on a box in place of its outline. The pictures are a table built
// ahead of time (scripts/gen-board-icons.mjs writes icons.json: each name is a few plain Excalidraw shapes in a 64×64 box),
// and Go is its only reader. An `add` entry of type icon, like a chart, is no Excalidraw skeleton: ParseAnswer expands it
// into plain shapes that share one group. A graph is laid out by the board, so for a graph node with an `icon` Go attaches
// the icon's elements to the node instead (expandGraphIcons) and the board places them in the node's cell.

const (
	typeIcon = "icon" // an add entry's type; the same word names the icon's one line in the scene summary (typeIconLine)

	iconBox         = 64.0 // the table's box: every element lies in 0..64
	defaultIconSize = 64.0
	minIconSize     = 32.0
	maxIconSize     = 160.0
	iconPad         = 8.0  // between the icon, its label and the holder's edge
	iconLabelSize   = 20.0 // the label's font size
	iconLineHeight  = 1.25 // Excalidraw's line height for its default faces
	iconLabelRunes  = 16   // an add icon's label wraps at word boundaries to lines of at most this many characters
	iconStrokeWidth = 2
	iconRoughness   = 1
	iconFallbackW   = 160.0 // the box an unknown name is drawn as
	iconFallbackH   = 64.0
)

//go:embed icons.json
var iconTableJSON []byte

// iconElement is one shape of an icon in the table's 64×64 box. Points are relative to X and Y, as Excalidraw keeps them:
// a line's X, Y is its first point, not its corner. Angle turns the shape about the centre of its own box.
type iconElement struct {
	Type            string          `json:"type"`
	X               float64         `json:"x"`
	Y               float64         `json:"y"`
	Width           float64         `json:"width"`
	Height          float64         `json:"height"`
	Points          [][2]float64    `json:"points"`
	Angle           float64         `json:"angle"`
	Roundness       json.RawMessage `json:"roundness"`
	BackgroundColor string          `json:"backgroundColor"`
	FillStyle       string          `json:"fillStyle"`
}

// iconDef is one name of the table; Source is the library it came from (it-icons, network-topology) or lucide.
type iconDef struct {
	Source   string        `json:"source"`
	Elements []iconElement `json:"elements"`
}

// loadIconTable reads the embedded table once. A table that does not parse is a build defect the generator's test and
// TestIconTableLoads catch; the drawer then still works, every icon falling back to a labelled box.
var loadIconTable = sync.OnceValue(func() map[string]iconDef {
	var table map[string]iconDef
	if err := json.Unmarshal(iconTableJSON, &table); err != nil {
		log.Printf("boarddrawer: the icon table does not parse, so every icon is drawn as a box: %v", err)
		return map[string]iconDef{}
	}
	return table
})

func iconTable() map[string]iconDef { return loadIconTable() }

// iconNames is the table's names, sorted.
func iconNames() []string { return slices.Sorted(maps.Keys(iconTable())) }

// iconNameList is what the prompt's [ICONS] placeholder stands for, so the list never drifts from the table.
func iconNameList() string { return strings.Join(iconNames(), ", ") }

// clampIconSize keeps an icon between 32 and 160; a size left out (0) is 64.
func clampIconSize(size float64) float64 {
	if size == 0 {
		return defaultIconSize
	}
	return math.Min(math.Max(size, minIconSize), maxIconSize)
}

// closedIconElement is whether an element has an inside to fill: a rectangle, ellipse or diamond, or a line that ends
// where it began.
func closedIconElement(e iconElement) bool {
	if e.Type != "line" {
		return true
	}
	n := len(e.Points)
	return n > 1 && e.Points[0] == e.Points[n-1]
}

// expandIcon is the one place an icon's shapes are made, for an add entry and for a graph node alike: the table's
// elements for name, scaled by size/64 (size clamped to 32..160) and moved so the icon's box has its top-left corner at
// ox, oy. Every shape gets strokeWidth 2 and roughness 1, which the three sources of the table do not agree on. A
// non-empty stroke is every shape's strokeColor; with none, shapes carry no strokeColor and take the board's default. A
// non-empty fill replaces every table fill and fills each closed shape solid; with none, the table's fills stay. A name
// not in the table gives nil.
func expandIcon(name string, ox, oy, size float64, stroke, fill string) []map[string]any {
	def, ok := iconTable()[name]
	if !ok {
		return nil
	}
	k := clampIconSize(size) / iconBox
	out := make([]map[string]any, len(def.Elements))
	for i, e := range def.Elements {
		m := map[string]any{
			"type": e.Type, "x": round2(ox + e.X*k), "y": round2(oy + e.Y*k),
			"width": round2(e.Width * k), "height": round2(e.Height * k),
			"strokeWidth": iconStrokeWidth, "roughness": iconRoughness,
		}
		if len(e.Points) > 0 {
			pts := make([][2]float64, len(e.Points))
			for j, p := range e.Points {
				pts[j] = [2]float64{round2(p[0] * k), round2(p[1] * k)}
			}
			m["points"] = pts
		}
		if e.Angle != 0 {
			m["angle"] = e.Angle
		}
		if len(e.Roundness) > 0 && string(e.Roundness) != "null" {
			m["roundness"] = e.Roundness
		}
		switch {
		case fill != "" && (e.BackgroundColor != "" || closedIconElement(e)):
			m["backgroundColor"], m["fillStyle"] = fill, "solid"
		case fill == "" && e.BackgroundColor != "":
			m["backgroundColor"], m["fillStyle"] = e.BackgroundColor, cmpOr(e.FillStyle, "solid")
		}
		if stroke != "" {
			m["strokeColor"] = stroke
		}
		out[i] = m
	}
	return out
}

func cmpOr(s, fallback string) string {
	if s == "" {
		return fallback
	}
	return s
}

// wrapIconLabel breaks s at word boundaries into lines of at most maxRunes characters. A word longer than that stays
// whole on a line of its own: the holder is as wide as its widest line. Blank space is collapsed; a line break in s stays.
func wrapIconLabel(s string, maxRunes int) string {
	var lines []string
	for para := range strings.SplitSeq(s, "\n") {
		words := strings.Fields(para)
		if len(words) == 0 {
			continue
		}
		cur := words[0]
		for _, w := range words[1:] {
			if utf8.RuneCountInString(cur)+1+utf8.RuneCountInString(w) <= maxRunes {
				cur += " " + w
				continue
			}
			lines = append(lines, cur)
			cur = w
		}
		lines = append(lines, cur)
	}
	return strings.Join(lines, "\n")
}

// iconSpec is an add entry of type icon. Its label is a plain string, unlike a box's {"text"} label (iconLabelText).
type iconSpec struct {
	Id              string          `json:"id"`
	Name            string          `json:"name"`
	X               *float64        `json:"x"`
	Y               *float64        `json:"y"`
	Size            float64         `json:"size"`
	Label           json.RawMessage `json:"label"`
	StrokeColor     string          `json:"strokeColor"`
	BackgroundColor string          `json:"backgroundColor"`
	Link            string          `json:"link"`
}

// iconLabelText reads an icon entry's label: a string, or the box form {"text": "..."} a drawer may write by habit (a
// refusal would cost a whole redraw). No label is "". ok is false for any other JSON.
func iconLabelText(raw json.RawMessage) (text string, ok bool) {
	if len(raw) == 0 || string(raw) == "null" {
		return "", true
	}
	if json.Unmarshal(raw, &text) == nil {
		return text, true
	}
	var boxed struct {
		Text string `json:"text"`
	}
	if json.Unmarshal(raw, &boxed) == nil {
		return boxed.Text, true
	}
	return "", false
}

// parseIcon checks an icon entry's own fields.
func parseIcon(raw json.RawMessage, id string) (iconSpec, string, error) {
	var s iconSpec
	if json.Unmarshal(raw, &s) != nil {
		return s, "", unusable("the icon %q has fields of the wrong types", id)
	}
	s.Name, s.StrokeColor, s.BackgroundColor, s.Link = strings.TrimSpace(s.Name), strings.TrimSpace(s.StrokeColor), strings.TrimSpace(s.BackgroundColor), strings.TrimSpace(s.Link)
	if s.Name == "" {
		return s, "", unusable("the icon %q has no name (use one of the icon names in the prompt)", s.Id)
	}
	if s.X == nil || s.Y == nil {
		return s, "", unusable("the icon %q has no x and y", s.Id)
	}
	label, _ := iconLabelText(s.Label)
	return s, strings.TrimSpace(label), nil
}

// iconShapes lays a checked icon out as skeletons: the transparent holder that keeps the entry's id (so an arrow binds to
// it), the icon's shapes, and the label, a free text centred under the icon. group is the one group id of all of them; the
// parts are "<id>-icon-<n>" and the label "<id>-label". The holder covers the icon and its label with 8 of padding.
// The label's x is its centre, the holder's horizontal centre, not its left edge: Excalidraw centres a "center" text on
// its x (newTextElement subtracts half the width itself). labelW only sizes the holder.
func iconShapes(s iconSpec, label, group string) []map[string]any {
	size := clampIconSize(s.Size)
	text := wrapIconLabel(label, iconLabelRunes)
	labelW, labelH := 0.0, 0.0
	if text != "" {
		lines := strings.Split(text, "\n")
		for _, l := range lines {
			labelW = math.Max(labelW, textWidth(l, iconLabelSize))
		}
		labelH = float64(len(lines)) * iconLabelSize * iconLineHeight
	}
	holderW := math.Max(size, labelW) + 2*iconPad
	holderH := size + 2*iconPad
	if text != "" {
		holderH += iconPad + labelH
	}
	groups := []string{group}
	iconX, iconY := *s.X+(holderW-size)/2, *s.Y+iconPad

	holder := map[string]any{
		"type": "rectangle", "id": s.Id, "x": *s.X, "y": *s.Y, "width": round2(holderW), "height": round2(holderH),
		"strokeColor": fillTransparent, "backgroundColor": fillTransparent,
		"customData": map[string]any{typeIcon: s.Name}, "groupIds": groups,
	}
	if s.Link != "" {
		holder["link"] = s.Link
	}
	out := []map[string]any{holder}
	for n, part := range expandIcon(s.Name, iconX, iconY, size, s.StrokeColor, s.BackgroundColor) {
		part["id"], part["groupIds"] = s.Id+"-icon-"+strconv.Itoa(n), groups
		out = append(out, part)
	}
	if text != "" {
		label := map[string]any{
			"type": typeText, "id": s.Id + "-label", "x": round2(*s.X + holderW/2), "y": round2(iconY + size + iconPad),
			"text": text, "fontSize": iconLabelSize, "textAlign": "center", "groupIds": groups,
		}
		if s.StrokeColor != "" {
			label["strokeColor"] = s.StrokeColor
		}
		out = append(out, label)
	}
	return out
}

// iconFallback is what a name not in the table becomes: one labelled rectangle with the entry's colors and link, so an
// answer that names an icon the table lacks is not refused (that would cost a whole redraw).
func iconFallback(s iconSpec, label string) map[string]any {
	log.Printf("boarddrawer: the icon %q names %q, which is not in the table: drawn as a labelled box", s.Id, s.Name)
	m := map[string]any{
		"type": "rectangle", "id": s.Id, "x": *s.X, "y": *s.Y, "width": iconFallbackW, "height": iconFallbackH,
		"label": map[string]any{"text": cmpOr(label, s.Name)},
	}
	for k, v := range map[string]string{"strokeColor": s.StrokeColor, "backgroundColor": s.BackgroundColor, "link": s.Link} {
		if v != "" {
			m[k] = v
		}
	}
	return m
}

// expandIcons turns each icon entry of add into its shapes, in place, and checks that no id they make is one add (or the
// answer's graph, graphIds) already uses. It runs after expandCharts, so the ids a chart makes count too.
func expandIcons(add []json.RawMessage, graphIds map[string]bool) ([]json.RawMessage, error) {
	ids := map[string]bool{}
	hasIcon := false
	for _, r := range add {
		var e skeletonEntry
		_ = json.Unmarshal(r, &e)
		if e.Id != nil {
			ids[*e.Id] = true
		}
		hasIcon = hasIcon || e.Type == typeIcon
	}
	if !hasIcon {
		return add, nil
	}
	out := make([]json.RawMessage, 0, len(add))
	for _, r := range add {
		var e skeletonEntry
		_ = json.Unmarshal(r, &e)
		if e.Type != typeIcon {
			out = append(out, r)
			continue
		}
		entryId := ""
		if e.Id != nil {
			entryId = *e.Id
		}
		spec, label, err := parseIcon(r, entryId)
		if err != nil {
			return nil, err
		}
		var shapes []map[string]any
		if _, known := iconTable()[spec.Name]; known {
			shapes = iconShapes(spec, label, spec.Id+"-"+groupSuffix())
		} else {
			shapes = []map[string]any{iconFallback(spec, label)}
		}
		for _, s := range shapes {
			id, _ := s["id"].(string)
			if id != spec.Id && (ids[id] || graphIds[id]) {
				return nil, unusable("the icon %q makes the id %q, which add or the graph already uses", spec.Id, id)
			}
			b, err := json.Marshal(s)
			if err != nil {
				return nil, unusable("%s", err)
			}
			out = append(out, b)
		}
	}
	return out, nil
}

// expandGraphIcons rewrites the graph's JSON for the nodes that carry an `icon`, which only Go can read the table for: a
// node with a name in the table gets "iconElements" (the icon's shapes in the 64×64 box at the origin, the node's
// strokeColor and backgroundColor applied, no ids or groups) and "iconGroup" (one group for the node's shapes, made unique
// as a chart's is), and keeps every key it had. A node with a name the table lacks (or no name at all) loses its `icon`,
// is logged, and is drawn as a plain box; the answer is not refused. A graph with no `icon` is returned as it came.
func expandGraphIcons(graph json.RawMessage) (json.RawMessage, error) {
	var top map[string]json.RawMessage
	var nodes []map[string]json.RawMessage
	if json.Unmarshal(graph, &top) != nil || json.Unmarshal(top["nodes"], &nodes) != nil {
		return graph, nil // checkGraph refuses what is not a graph
	}
	changed := false
	for _, n := range nodes {
		rawIcon, has := n["icon"]
		if !has {
			continue
		}
		changed = true
		var id, name, stroke, fill string
		_ = json.Unmarshal(n["id"], &id)
		_ = json.Unmarshal(n["strokeColor"], &stroke)
		_ = json.Unmarshal(n["backgroundColor"], &fill)
		if json.Unmarshal(rawIcon, &name) != nil {
			name = ""
		}
		name = strings.TrimSpace(name)
		els := expandIcon(name, 0, 0, iconBox, strings.TrimSpace(stroke), strings.TrimSpace(fill))
		if els == nil {
			log.Printf("boarddrawer: the graph node %q names the icon %s, which is not in the table: drawn as a box", id, rawIcon)
			delete(n, "icon")
			continue
		}
		b, err := json.Marshal(els)
		if err != nil {
			return nil, unusable("%s", err)
		}
		group, _ := json.Marshal(id + "-" + groupSuffix())
		n["iconElements"], n["iconGroup"] = b, group
	}
	if !changed {
		return graph, nil
	}
	var err error
	if top["nodes"], err = json.Marshal(nodes); err != nil {
		return nil, unusable("%s", err)
	}
	out, err := json.Marshal(top)
	if err != nil {
		return nil, unusable("%s", err)
	}
	return out, nil
}
