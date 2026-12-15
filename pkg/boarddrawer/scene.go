// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"math"
	"net/url"
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/boardkind"
)

const (
	typeText        = "text"
	typeArrow       = "arrow"
	typeFrame       = "frame"
	typeIconLine    = "icon" // the type of an icon's one line in the summary (no Excalidraw element has it)
	fillTransparent = "transparent"
	styleClean      = "clean" // a frame's customData.arcStyle for a clean drawing
)

// What a part of a lane board, a table or an answer box is: customData.role, written by the board's layout (boardgrid.ts)
// and read back here. A grid's holder has the role named for the grid (lanes, table, answer), which is also the type of the
// grid's line and of its holder in Types; the other roles mark its parts.
const (
	roleLanes          = "lanes"           // a lane board's holder: a transparent box over the whole board
	roleLane           = "lane"            // a lane's box
	roleLaneTitle      = "lane-title"      // a lane's title text
	roleCard           = "card"            // a card's box, filled by its kind
	roleCardTitle      = "card-title"      // a card's title text
	roleCardStatus     = "card-status"     // a card's status text
	roleCardDetail     = "card-detail"     // a card's detail text
	roleLaneArrow      = "lane-arrow"      // an arrow between two cards, bound at both ends
	roleTable          = "table"           // a table's holder: a transparent box over the whole table
	roleTableLine      = "table-line"      // the line under a row, but the last
	roleCell           = "cell"            // a cell's text; row 0 is the header row
	roleCellFill       = "cell-fill"       // a filled cell's or row's box
	roleAnswer         = "answer"          // an answer box, which is its own holder
	roleAnswerQuestion = "answer-question" // the question's text over an answer box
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

// customData is the part of an element's customData the drawer reads: Arc marks the model frame with main, an icon's holder
// carries the icon's name, a frame carries its style, and each part of a lane board, a table or an answer box carries its
// role and its place in the grid. Anything else there, a customData that is not an object, and a key of the wrong type
// read as no mark (each key on its own) and never fail the scene.
type customData struct {
	Main     bool
	Icon     string // the table name of the icon this transparent holder stands for ("" on every other element)
	ArcStyle string // a frame's style mark: styleClean for a clean drawing, "" for none (a hand-drawn one)
	Role     string // a grid part's role (the role constants); "" on every other element
	// The 1-based place of a grid part: Lane and Card on a lane board's parts, Row and Col on a table's. 0 is absent. A
	// table's header row is row 0, so Row says it was given in HasRow. A cell-fill with no Col is a whole row's.
	Lane, Card, Col int
	Row             int
	HasRow          bool
	Columns         int    // a lane board's holder: lanes per grid row
	Kind            string // a card's or a filled cell's kind: one of boardkind.Kinds, "" when absent or none of them
	Question, Hint  string // an answer box's: the question over it, and the hint its box holds until it is answered
}

func (c *customData) UnmarshalJSON(b []byte) error {
	var raw map[string]json.RawMessage
	if json.Unmarshal(b, &raw) != nil {
		return nil // not an object
	}
	str := func(key string) string {
		var s string
		if v, ok := raw[key]; ok && json.Unmarshal(v, &s) != nil {
			return ""
		}
		return s
	}
	// num is a whole number of at least lowest, or 0 (absent) and false
	num := func(key string, lowest int) (int, bool) {
		var n int
		if v, ok := raw[key]; !ok || json.Unmarshal(v, &n) != nil || n < lowest {
			return 0, false
		}
		return n, true
	}
	if v, ok := raw["main"]; ok {
		var isMain bool
		if json.Unmarshal(v, &isMain) == nil {
			c.Main = isMain
		}
	}
	c.Icon, c.Role, c.Question, c.Hint = str("icon"), str("role"), str("question"), str("hint")
	if str("arcStyle") == styleClean {
		c.ArcStyle = styleClean
	}
	c.Lane, _ = num("lane", 1)
	c.Card, _ = num("card", 1)
	c.Col, _ = num("col", 1)
	c.Columns, _ = num("columns", 1)
	c.Row, c.HasRow = num("row", 0)
	if kind := str("kind"); kind != "" {
		if _, ok := boardkind.Fill(kind); ok {
			c.Kind = kind
		}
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
//
// A lane board, a table and an answer box are one line each too (type "lanes", "table", "answer"), at their holder's box:
// the lane board's columns, lanes and arrows, the table's columns, rows, fills and ids, the answer's label. None of them
// has a label or text of its own, but the answer's label, so their keys sit after the icon's without moving anything else.
type sceneLine struct {
	Id    string   `json:"id"`
	Type  string   `json:"type"`
	Icon  string   `json:"icon,omitempty"` // an icon line: the table name
	X     int      `json:"x"`
	Y     int      `json:"y"`
	W     int      `json:"w"`
	H     int      `json:"h"`
	Label string   `json:"label,omitempty"` // an answer line: `answer to "<question>": <words>`
	Text  string   `json:"text,omitempty"`  // a text element's words; on an icon line, the id of its label
	Parts []string `json:"parts,omitempty"` // an icon line: the ids of its strokes
	// a lane board's lanes per grid row (an int), or a table's header words ([]string)
	Columns  any         `json:"columns,omitempty"`
	Lanes    []laneLine  `json:"lanes,omitempty"`  // a lane board's lanes, in order, each with its cards
	Arrows   []arrowLine `json:"arrows,omitempty"` // a lane board's arrows, each joining two cards
	Rows     [][]string  `json:"rows,omitempty"`   // a table's data rows, as words
	Fills    []fillLine  `json:"fills,omitempty"`  // a table's filled cells and rows
	Ids      [][]string  `json:"ids,omitempty"`    // a table's text ids, header row first: the words above, as ids ("" where a cell has no text)
	Start    string      `json:"start,omitempty"`
	End      string      `json:"end,omitempty"`
	Stroke   string      `json:"stroke,omitempty"`
	Fill     string      `json:"fill,omitempty"`
	Group    string      `json:"group,omitempty"`  // the outermost group: a chart's shapes, or shapes grouped by hand
	Frame    string      `json:"frame,omitempty"`  // the drawing the shape is in
	Link     string      `json:"link,omitempty"`   // the shape or drawing a press on it goes to (LinkTarget)
	Model    bool        `json:"model,omitempty"`  // the board's model frame, which every turn assembles into
	Style    string      `json:"style,omitempty"`  // a frame line: "clean" for a clean drawing; a hand-drawn one has none
	Locked   bool        `json:"locked,omitempty"` // the person locked it: never updated or removed
	Selected bool        `json:"selected,omitempty"`
}

// laneLine is one lane of a lane board's line: its title and its cards in order.
type laneLine struct {
	Title string     `json:"title"`
	Cards []cardLine `json:"cards"`
}

// cardLine is one card: its box's id, its words as they are now, its kind, and the ids of its texts (which set-text takes).
type cardLine struct {
	Id     string     `json:"id"`
	Title  string     `json:"title"`
	Status string     `json:"status,omitempty"`
	Detail string     `json:"detail,omitempty"`
	Kind   string     `json:"kind,omitempty"`
	Texts  *cardTexts `json:"texts,omitempty"`
}

type cardTexts struct {
	Title  string `json:"title,omitempty"`
	Status string `json:"status,omitempty"`
	Detail string `json:"detail,omitempty"`
}

// arrowLine is an arrow between two cards of a lane board, by their boxes' ids.
type arrowLine struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Label string `json:"label,omitempty"`
}

// fillLine is a filled cell of a table (row and col, 1-based among the data rows) or a whole row (no col).
type fillLine struct {
	Row  int    `json:"row"`
	Col  int    `json:"col,omitempty"`
	Kind string `json:"kind"`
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
//
// A lane board, a table and an answer box are folded the same way: each is a group of shapes Arc laid out from one add
// entry, whose holder carries customData.role lanes, table or answer, and each is one line at its holder with the words
// and kinds of its live members as they are now (a card's word changed with set-text reads as it is). Their members, found
// like an icon's, stay in Types, FrameOf and Locked; the holder's type there is the grid's. Grids, GridOf and Cards say
// which is which. A member whose holder was deleted, or that left the group, is a plain line. A frame line of a clean
// drawing carries "style":"clean".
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
		Model: model, Locked: map[string]bool{}, Grids: map[string]Grid{}, GridOf: map[string]string{}, Cards: map[string]bool{},
	}
	membersOf, members := sceneGroupMembers(live)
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
			continue // listed on its icon's or its grid's line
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
		if e.Type == typeFrame && e.CustomData.ArcStyle == styleClean {
			line.Style = styleClean
		}
		switch {
		case e.CustomData.Icon != "":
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
		case isGridHolder(e):
			scene.foldGrid(&line, e, live, membersOf[i], labels, selected)
		}
		if err := enc.Encode(line); err != nil {
			return Scene{}, err
		}
	}
	scene.Text = strings.TrimSuffix(buf.String(), "\n")
	return scene, nil
}

// isGridHolder says the element holds a lane board, a table or an answer box: its customData.role names one.
func isGridHolder(e sceneElement) bool {
	switch e.CustomData.Role {
	case roleLanes, roleTable, roleAnswer:
		return true
	}
	return false
}

// sceneGroupMembers finds the members of each icon and each grid among the live elements (by index): membersOf maps a
// holder's index to its members in element order, members is the set of every member's index. A holder is an element marked
// customData.icon, or with the role of a lane board, a table or an answer box, and its members are the elements that hold
// its innermost group (groupIds[0]) anywhere in their own groupIds, so an icon or a grid grouped with more by hand keeps its
// parts. An element belongs to one holder at most (the first group of its own that names a holder), and a holder is never a
// member.
func sceneGroupMembers(live []sceneElement) (membersOf map[int][]int, members map[int]bool) {
	holder := func(e sceneElement) bool { return e.CustomData.Icon != "" || isGridHolder(e) }
	holderOf := map[string]int{} // a holder's innermost group -> its index
	for i, e := range live {
		if holder(e) && len(e.GroupIds) > 0 {
			if _, taken := holderOf[e.GroupIds[0]]; !taken {
				holderOf[e.GroupIds[0]] = i
			}
		}
	}
	membersOf, members = map[int][]int{}, map[int]bool{}
	for i, e := range live {
		if holder(e) {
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

// foldGrid reads one lane board, table or answer box into its line at its holder (the line already holds the holder's own
// box, group, frame and link): the holder's type in Types and in the line becomes the grid's, the line is selected or
// locked when any member is, and Grids, GridOf and Cards take the grid (the holder first among its members, then the rest
// in element order). The line's own keys come from the live members, so what a person or set-text changed reads as it is.
func (s *Scene) foldGrid(line *sceneLine, holder sceneElement, live []sceneElement, memberIdx []int, labels map[string]string, selected []string) {
	kind := holder.CustomData.Role
	s.Types[holder.Id] = kind
	line.Type, line.Stroke, line.Fill, line.Label = kind, "", "", "" // the holder is a transparent box that has no words of its own
	grid := Grid{Type: kind, X: holder.X, Y: holder.Y, Members: []string{holder.Id}}
	s.GridOf[holder.Id] = holder.Id
	parts := make([]sceneElement, 0, len(memberIdx))
	for _, m := range memberIdx {
		part := live[m]
		parts = append(parts, part)
		grid.Members = append(grid.Members, part.Id)
		s.GridOf[part.Id] = holder.Id
		line.Selected = line.Selected || slices.Contains(selected, part.Id)
		line.Locked = line.Locked || part.Locked
		if kind == roleLanes && part.CustomData.Role == roleCard {
			s.Cards[part.Id] = true
		}
	}
	s.Grids[holder.Id] = grid
	switch kind {
	case roleLanes:
		fillLaneBoard(line, holder, parts, labels)
	case roleTable:
		fillTable(line, parts)
	case roleAnswer:
		line.Label = answerLabel(holder, parts, labels)
	}
}

// oneLine is a text's words on one line: the breaks the layout put in to wrap them read as spaces.
func oneLine(s string) string {
	return strings.TrimSpace(strings.NewReplacer("\r\n", " ", "\n", " ", "\r", " ").Replace(s))
}

// fillLaneBoard writes a lane board's columns, lanes and arrows from its live parts. Lanes and the cards in each go in the
// order of their 1-based indices, whatever order the file holds them in. A lane is any lane the lane boxes, titles and card
// boxes name; a card is a card box with both indices, and its title, status and detail are the card texts that carry its
// indices (a card text with no box is not shown). An arrow is shown when it is bound at both ends to cards of this board.
func fillLaneBoard(line *sceneLine, holder sceneElement, parts []sceneElement, labels map[string]string) {
	type cardKey struct{ lane, card int }
	titles := map[int]string{}
	lanes := map[int]bool{}
	boxes := map[cardKey]sceneElement{}
	cardsOf := map[int][]int{} // lane -> its cards' numbers
	texts := map[cardKey]map[string]sceneElement{}
	for _, p := range parts {
		c := p.CustomData
		k := cardKey{c.Lane, c.Card}
		switch c.Role {
		case roleLane:
			if c.Lane > 0 {
				lanes[c.Lane] = true
			}
		case roleLaneTitle:
			if c.Lane > 0 {
				lanes[c.Lane] = true
				if _, ok := titles[c.Lane]; !ok {
					titles[c.Lane] = oneLine(elementText(p))
				}
			}
		case roleCard:
			if _, dup := boxes[k]; c.Lane > 0 && c.Card > 0 && !dup {
				lanes[c.Lane] = true
				boxes[k] = p
				cardsOf[c.Lane] = append(cardsOf[c.Lane], c.Card)
			}
		case roleCardTitle, roleCardStatus, roleCardDetail:
			if c.Lane > 0 && c.Card > 0 {
				if texts[k] == nil {
					texts[k] = map[string]sceneElement{}
				}
				if _, dup := texts[k][c.Role]; !dup {
					texts[k][c.Role] = p
				}
			}
		}
	}
	if holder.CustomData.Columns > 0 {
		line.Columns = holder.CustomData.Columns
	}
	cardIds := map[string]bool{}
	for _, ln := range slices.Sorted(maps.Keys(lanes)) {
		lane := laneLine{Title: titles[ln], Cards: []cardLine{}}
		cards := cardsOf[ln]
		slices.Sort(cards)
		for _, n := range cards {
			k := cardKey{ln, n}
			box := boxes[k]
			card := cardLine{Id: box.Id, Kind: box.CustomData.Kind}
			cardIds[box.Id] = true
			var ids cardTexts
			if p, ok := texts[k][roleCardTitle]; ok {
				card.Title, ids.Title = oneLine(elementText(p)), p.Id
			}
			if p, ok := texts[k][roleCardStatus]; ok {
				card.Status, ids.Status = oneLine(elementText(p)), p.Id
			}
			if p, ok := texts[k][roleCardDetail]; ok {
				card.Detail, ids.Detail = oneLine(elementText(p)), p.Id
			}
			if ids != (cardTexts{}) {
				card.Texts = &ids
			}
			lane.Cards = append(lane.Cards, card)
		}
		line.Lanes = append(line.Lanes, lane)
	}
	for _, p := range parts {
		if p.CustomData.Role != roleLaneArrow || p.StartBinding == nil || p.EndBinding == nil {
			continue
		}
		from, to := p.StartBinding.ElementId, p.EndBinding.ElementId
		if cardIds[from] && cardIds[to] {
			line.Arrows = append(line.Arrows, arrowLine{From: from, To: to, Label: oneLine(labels[p.Id])})
		}
	}
}

// fillTable writes a table's columns, rows, fills and text ids from its live parts. A cell is a text with a row (0 is the
// header) and a col; a cell with no text, which a cell of "" is, reads as "" with no id. The columns are as many as the
// widest cell names; the rows as many as the cells' last row, or the lines between rows (one under every row but the last,
// so as many as there are data rows) when more, so a last row of empty cells is still a row. A fill with no kind is left out.
func fillTable(line *sceneLine, parts []sceneElement) {
	type pos struct{ row, col int }
	cells := map[pos]sceneElement{}
	cols, rows, rowLines := 0, 0, 0
	var fills []fillLine
	for _, p := range parts {
		c := p.CustomData
		switch c.Role {
		case roleCell:
			if _, dup := cells[pos{c.Row, c.Col}]; c.HasRow && c.Col > 0 && !dup {
				cells[pos{c.Row, c.Col}] = p
				cols, rows = max(cols, c.Col), max(rows, c.Row)
			}
		case roleTableLine:
			rowLines++
		case roleCellFill:
			if c.HasRow && c.Row > 0 && c.Kind != "" {
				fills = append(fills, fillLine{Row: c.Row, Col: c.Col, Kind: c.Kind})
			}
		}
	}
	rows = max(rows, rowLines)
	if cols == 0 {
		return
	}
	slices.SortStableFunc(fills, func(a, b fillLine) int {
		if a.Row != b.Row {
			return a.Row - b.Row
		}
		return a.Col - b.Col
	})
	line.Fills = fills
	header := make([]string, cols)
	line.Ids = make([][]string, rows+1)
	for r := 0; r <= rows; r++ {
		line.Ids[r] = make([]string, cols)
		var words []string
		if r > 0 {
			words = make([]string, cols)
			line.Rows = append(line.Rows, words)
		} else {
			words = header
		}
		for c := 1; c <= cols; c++ {
			if cell, ok := cells[pos{r, c}]; ok {
				words[c-1], line.Ids[r][c-1] = oneLine(elementText(cell)), cell.Id
			}
		}
	}
	line.Columns = header
}

// answerLabel reads an answer box as `answer to "<question>": <words>`, or (unanswered) while its bound text is its hint or
// nothing. The question is the one the box's mark keeps, else the text over the box.
func answerLabel(holder sceneElement, parts []sceneElement, labels map[string]string) string {
	question := oneLine(holder.CustomData.Question)
	if question == "" {
		for _, p := range parts {
			if p.CustomData.Role == roleAnswerQuestion {
				question = oneLine(elementText(p))
				break
			}
		}
	}
	words := oneLine(labels[holder.Id])
	if words == "" || words == oneLine(holder.CustomData.Hint) {
		words = "(unanswered)"
	}
	return `answer to "` + question + `": ` + words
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
