// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"slices"
	"strings"
)

const (
	typeText        = "text"
	typeArrow       = "arrow"
	typeFrame       = "frame"
	typeIconLine    = "icon" // the type of an icon's one line in the summary (no Excalidraw element has it)
	fillTransparent = "transparent"
)

// Scene is the board as the drawer is shown it: one JSON line per live element, and the types of the ids it shows.
// A drawing is a live frame. A board is a model board when Model is set.
type Scene struct {
	Text    string
	Types   map[string]string // id -> type, for every element the summary lists
	Frames  map[string]string // frame id -> its title
	FrameOf map[string]string // shape id -> the live frame it belongs to; a loose shape is absent
	Shapes  int               // live elements, bound text and frames not counted
	Model   string            // the model frame's id: the first live frame marked customData main; "" on an ordinary board
	Locked  map[string]bool   // the ids the person locked in Excalidraw, which the drawer must not update or remove
	// ModelTurn is the turn that starts the model: made with --model on a board with no model frame yet (Model is ""). The
	// scene comes from the file and cannot know it, so the drawer sets it from the turn, and the prompt and the answer
	// checks read it from here, the one thing both see.
	ModelTurn bool
	// Grids, GridOf and Cards are what SceneSummary reads of the lane boards, tables and answer boxes on the board (each
	// laid out by Arc from one add entry): the grid by its holder's id, the grid every member id (holder included) belongs
	// to, and the ids of the lane-board cards, which are what an update may give a kind. Empty on a board with none.
	Grids  map[string]Grid
	GridOf map[string]string
	Cards  map[string]bool
}

// Grid is a lane board, a table or an answer box on the board: the shapes one add entry laid out, read as one line.
type Grid struct {
	Type    string   // "lanes" | "table" | "answer"
	X, Y    float64  // its holder's top-left, in board coordinates
	Members []string // its live elements, holder included, bound text left out (it goes with its container)
}

// ModelBoard says the turn is drawn under model rules (no cap on what it adds, the assembly rule): the board has a model
// frame, or this turn is the one that makes it.
func (s Scene) ModelBoard() bool {
	return s.Model != "" || s.ModelTurn
}

type sceneElement struct {
	Id              string     `json:"id"`
	Type            string     `json:"type"`
	X               float64    `json:"x"`
	Y               float64    `json:"y"`
	Width           float64    `json:"width"`
	Height          float64    `json:"height"`
	Text            string     `json:"text"`
	OriginalText    string     `json:"originalText"`
	ContainerId     string     `json:"containerId"`
	FrameId         string     `json:"frameId"`
	Name            string     `json:"name"`
	StartBinding    *binding   `json:"startBinding"`
	EndBinding      *binding   `json:"endBinding"`
	StrokeColor     string     `json:"strokeColor"`
	BackgroundColor string     `json:"backgroundColor"`
	IsDeleted       bool       `json:"isDeleted"`
	GroupIds        []string   `json:"groupIds"`
	Link            string     `json:"link"`
	Locked          bool       `json:"locked"`
	CustomData      customData `json:"customData"`
}

// customData is the part of an element's customData the drawer reads: Arc marks the model frame with main, and an icon's
// holder carries the icon's name. Anything else there, or a customData that is not an object, reads as no mark and never
// fails the scene.
type customData struct {
	Main bool
	Icon string // the table name of the icon this transparent holder stands for ("" on every other element)
}

func (c *customData) UnmarshalJSON(b []byte) error {
	var d struct {
		Main bool   `json:"main"`
		Icon string `json:"icon"`
	}
	if json.Unmarshal(b, &d) == nil {
		c.Main = d.Main
		c.Icon = d.Icon
	}
	return nil
}

type binding struct {
	ElementId string `json:"elementId"`
}

// sceneLine is one element as the drawer reads it; field order is the line's key order.
//
// An icon is one line (type "icon"): its holder's id and box, the icon's name, its label's words (label) and id (text),
// and the ids of its strokes (parts), which the drawer removes with it. Text and Label never both appear on another line,
// so the icon's place in the key order moves nothing else.
type sceneLine struct {
	Id       string   `json:"id"`
	Type     string   `json:"type"`
	Icon     string   `json:"icon,omitempty"` // an icon line: the table name
	X        int      `json:"x"`
	Y        int      `json:"y"`
	W        int      `json:"w"`
	H        int      `json:"h"`
	Label    string   `json:"label,omitempty"`
	Text     string   `json:"text,omitempty"`  // a text element's words; on an icon line, the id of its label
	Parts    []string `json:"parts,omitempty"` // an icon line: the ids of its strokes
	Start    string   `json:"start,omitempty"`
	End      string   `json:"end,omitempty"`
	Stroke   string   `json:"stroke,omitempty"`
	Fill     string   `json:"fill,omitempty"`
	Group    string   `json:"group,omitempty"`  // the outermost group: a chart's shapes, or shapes grouped by hand
	Frame    string   `json:"frame,omitempty"`  // the drawing the shape is in
	Link     string   `json:"link,omitempty"`   // the shape or drawing a press on it goes to (LinkTarget)
	Model    bool     `json:"model,omitempty"`  // the board's model frame, which every turn assembles into
	Locked   bool     `json:"locked,omitempty"` // the person locked it: never updated or removed
	Selected bool     `json:"selected,omitempty"`
}

// SceneSummary reads a board file into what the drawer is shown: bound text folded into its container's label,
// deleted elements left out, the selected ids marked, a frame's title as its label, each shape's frame, the model frame
// (the first live frame marked main) and the locked shapes.
//
// A landed icon is a loose group (a transparent holder marked customData.icon, its strokes, its label), shown as one line
// at the holder's place: the holder's own box, its group, frame and link, and the members' ids. Its members are the live
// elements holding the holder's innermost group (groupIds[0]), so a stroke taken out of the group by hand is a plain line
// again, and a deleted holder leaves its strokes plain. The line is selected or locked when the holder or any member is.
// Types, FrameOf, Locked and Shapes still cover every element, members included, so remove and scope checks work on a
// part's id; a part keeps its own type, and the holder's is "icon", as its line says.
func SceneSummary(boardFile []byte, selected []string) (Scene, error) {
	var file struct {
		Elements []sceneElement `json:"elements"`
	}
	if err := json.Unmarshal(boardFile, &file); err != nil {
		return Scene{}, fmt.Errorf("the board file is not an Excalidraw scene: %w", err)
	}
	live := make([]sceneElement, 0, len(file.Elements))
	labels := map[string]string{}
	frames := map[string]string{}
	model := ""
	for _, e := range file.Elements {
		if e.IsDeleted || e.Id == "" {
			continue
		}
		if e.Type == typeText && e.ContainerId != "" {
			labels[e.ContainerId] = elementText(e)
			continue
		}
		if e.Type == typeFrame {
			frames[e.Id] = e.Name
			labels[e.Id] = e.Name
			if e.CustomData.Main && model == "" {
				model = e.Id
			}
		}
		live = append(live, e)
	}
	scene := Scene{
		Types: make(map[string]string, len(live)), Frames: frames, FrameOf: map[string]string{}, Shapes: len(live) - len(frames),
		Model: model, Locked: map[string]bool{},
	}
	membersOf, members := sceneIconMembers(live)
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	for i, e := range live {
		scene.Types[e.Id] = e.Type
		if e.Locked {
			scene.Locked[e.Id] = true
		}
		// a frame Excalidraw deleted can still be named by its former children
		_, framed := frames[e.FrameId]
		if framed {
			scene.FrameOf[e.Id] = e.FrameId
		}
		if _, ok := members[i]; ok {
			continue // listed on its icon's line
		}
		line := sceneLine{
			Id: e.Id, Type: e.Type, X: round(e.X), Y: round(e.Y), W: round(e.Width), H: round(e.Height),
			Label: labels[e.Id], Stroke: e.StrokeColor, Selected: slices.Contains(selected, e.Id), Locked: e.Locked,
		}
		if e.Type == typeText {
			line.Text = elementText(e)
		}
		if len(e.GroupIds) > 0 {
			line.Group = e.GroupIds[len(e.GroupIds)-1]
		}
		if e.BackgroundColor != fillTransparent {
			line.Fill = e.BackgroundColor
		}
		line.Link = LinkTarget(e.Link)
		line.Model = e.Id == model
		if e.StartBinding != nil {
			line.Start = e.StartBinding.ElementId
		}
		if e.EndBinding != nil {
			line.End = e.EndBinding.ElementId
		}
		if framed {
			line.Frame = e.FrameId
		}
		if e.CustomData.Icon != "" {
			scene.Types[e.Id] = typeIconLine
			line.Type, line.Icon, line.Stroke, line.Fill = typeIconLine, e.CustomData.Icon, "", "" // the holder is transparent
			for _, m := range membersOf[i] {
				member := live[m]
				line.Selected = line.Selected || slices.Contains(selected, member.Id)
				line.Locked = line.Locked || member.Locked
				if member.Type == typeText && line.Text == "" {
					line.Label, line.Text = elementText(member), member.Id // the first free text is the label
				} else {
					line.Parts = append(line.Parts, member.Id)
				}
			}
		}
		if err := enc.Encode(line); err != nil {
			return Scene{}, err
		}
	}
	scene.Text = strings.TrimSuffix(buf.String(), "\n")
	return scene, nil
}

// sceneIconMembers finds each icon's members among the live elements (by index): membersOf maps a holder's index to its
// members in element order, members is the set of every member's index. A holder is an element marked customData.icon, and
// its members are the elements that hold its innermost group (groupIds[0]) anywhere in their own groupIds, so an icon
// grouped with more by hand keeps its strokes. An element belongs to one icon at most (the first group of its own that
// names a holder), and a holder is never a member.
func sceneIconMembers(live []sceneElement) (membersOf map[int][]int, members map[int]bool) {
	holderOf := map[string]int{} // an icon's innermost group -> its holder's index
	for i, e := range live {
		if e.CustomData.Icon != "" && len(e.GroupIds) > 0 {
			if _, taken := holderOf[e.GroupIds[0]]; !taken {
				holderOf[e.GroupIds[0]] = i
			}
		}
	}
	membersOf, members = map[int][]int{}, map[int]bool{}
	for i, e := range live {
		if e.CustomData.Icon != "" {
			continue
		}
		for _, g := range e.GroupIds {
			if h, ok := holderOf[g]; ok {
				membersOf[h] = append(membersOf[h], i)
				members[i] = true
				break
			}
		}
	}
	return membersOf, members
}

// elementText prefers the text as typed: Excalidraw's text carries the line breaks its wrapping added.
func elementText(e sceneElement) string {
	if e.OriginalText != "" {
		return e.OriginalText
	}
	return e.Text
}

func round(f float64) int {
	return int(math.Round(f))
}

// LinkTarget is the id an element's link goes to on the board: Excalidraw's element link keeps it in the "element" query
// parameter ("?element=<id>", or a full URL with it). "" for no link or a link elsewhere (a web page).
func LinkTarget(link string) string {
	i := strings.Index(link, "?")
	if i < 0 {
		return ""
	}
	q, err := url.ParseQuery(link[i+1:])
	if err != nil {
		return ""
	}
	return q.Get("element")
}
