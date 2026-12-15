// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/boardkind"
)

// MaxShapes is the most entries one answer may carry across add, update and remove, and the most drawings a move names.
// It binds an ordinary board only: a model board (Scene.ModelBoard: a model frame, or the turn that starts it) has no cap,
// since the person wants one model assembled turn by turn, however much a turn draws. A text or label has no word cap:
// the prompt asks for few words, and a count by spaces read a Vietnamese label's syllables as words.
const MaxShapes = 200

const (
	unusableHead = "the drawer's answer is not usable: "
	jsonFence    = "```json"
	plainFence   = "```"
)

// skeletonTypes is the vocabulary the prompt names; anything else would not convert. A chart and an icon are no
// skeletons: ParseAnswer expands each into skeletons (chart.go, icon.go). A lane board, a table and an answer box are none
// either, and Go does not expand them: it checks and normalizes each (lanes.go, table.go, answerbox.go) and the board lays
// it out.
var skeletonTypes = map[string]bool{
	"rectangle": true, "ellipse": true, "diamond": true, typeText: true, "line": true, typeArrow: true, typeChart: true,
	typeIcon: true, typeLanes: true, typeTable: true, typeAnswer: true,
}

// The looks a drawing may be drawn in: the answer's top-level style.
const styleHandDrawn = "hand-drawn"

// labelTypes are the elements whose label is bound text: containers and arrows.
var labelTypes = map[string]bool{"rectangle": true, "ellipse": true, "diamond": true, typeArrow: true}

// updateKeys is what an update may patch, by the JSON type its value must have.
var updateKeys = map[string]string{
	"id": "string", "x": "number", "y": "number", "width": "number", "height": "number",
	"text": "string", "label": "string", "strokeColor": "string", "backgroundColor": "string", "link": "string",
	"kind": "string", // a lane-board card's status kind: rewritten to kind + the kind's fill (rewriteKind)
}

// NewDrawingLink is the link target that names the drawing the answer itself adds: Arc puts that drawing's frame id
// in its place once it lands. An overview box links to the detail drawing drawn for it in the same turn.
const NewDrawingLink = "@new"

// Answer is a checked drawer reply: a drawing, or a question flagged for the board's agent. Add and Update are compact
// JSON arrays and Graph a compact JSON object, "" when empty: a graph is boxes and arrows the board lays out itself, so
// no label lands on another, and each of its nodes, edges and groups counts as one added shape (graph.go). An edit with
// a graph draws its drawing again from it: Removed then counts every shape the drawing held. A drawing is new, or with
// Edit, a change to the drawing DrawingId names: the one in view, or for the agent's request the one the answer picked.
// An edit that removes drawings' frames deletes those drawings whole: Remove then holds every shape in them and their
// frames, and Removed counts the frames too, so deleting an empty drawing is a change like any other. Move is an answer
// of its own that moves drawings whole, a compact JSON array of {drawing, x, y}; Changed then counts the drawings it
// moves. Model asks the board to mark the frame the answer lands in as the model frame: the turn was made with --model,
// the board has none yet, and the answer adds or changes shapes (a move or a delete lands in no frame).
//
// A lane board, a table or an answer box in add counts as one added shape and stays one entry, checked and normalized
// (lanes.go, table.go, answerbox.go). An edit that sends one again, by the id of the one on the board, replaces it: Remove
// then holds every shape of the old one, which Removed does not count, so the turn does not read "90 removed". Removing a
// grid's id removes the whole grid the same way. Style is the look the answer asks the drawing to land in, "clean" or
// "hand-drawn", "" for none; an answer that draws nothing, or only moves drawings, carries none.
type Answer struct {
	Title, Add, Update, Move string
	Graph                    string
	Remove                   []string
	Added, Changed, Removed  int
	Question                 bool
	Edit                     bool
	DrawingId                string
	Model                    bool
	Style                    string
}

func (a Answer) HasDrawing() bool {
	return a.Added+a.Changed+a.Removed > 0
}

// skeletonEntry is the part of an add entry the checks read. Its label is read apart (labelReads): a box's or an arrow's
// is {"text"}, an icon's a plain string.
type skeletonEntry struct {
	Type  string          `json:"type"`
	Id    *string         `json:"id"`
	Text  string          `json:"text"`
	Label json.RawMessage `json:"label"`
	Start *bindingId      `json:"start"`
	End   *bindingId      `json:"end"`
	Link  *string         `json:"link"`
}

// labelReads is whether the entry's label has the form its type takes: {"text": "..."} (or none) on a shape or an arrow,
// a string, or that same object, on an icon.
func (e skeletonEntry) labelReads() bool {
	if e.Type == typeIcon {
		_, ok := iconLabelText(e.Label)
		return ok
	}
	if len(e.Label) == 0 {
		return true
	}
	var l *struct {
		Text string `json:"text"`
	}
	return json.Unmarshal(e.Label, &l) == nil
}

type bindingId struct {
	Id *string `json:"id"`
}

// ParseAnswer checks the drawer's reply against the scene it was shown and drawing, the frame id of the drawing in
// view (none when it is not a live frame). pick is the agent's request, which has no drawing in view: its edit names
// the drawing it changes with the answer's drawing key, any drawing on the board; on a model board the key may be left
// out, for the model frame. A person's ask on a model board with a detail drawing in view may name the model with the
// key; any other key there is refused. Code, not the drawer, decides whether an answer is usable: one that would not
// apply, reaches outside its drawing, or touches a shape the person locked, fails the turn with the reason. Keys the
// drawer is not told about (a words reply, elsewhere, a person's ask's drawing key off a model board) are ignored.
func ParseAnswer(reply string, scene Scene, drawing string, pick bool) (Answer, error) {
	body := strings.TrimSpace(reply)
	if body == "" {
		return Answer{}, unusable("the drawer ended without a reply")
	}
	var raw struct {
		Title    string            `json:"title"`
		Add      []json.RawMessage `json:"add"`
		Update   []json.RawMessage `json:"update"`
		Remove   []string          `json:"remove"`
		Move     []json.RawMessage `json:"move"`
		Question bool              `json:"question"`
		Edit     bool              `json:"edit"`
		Drawing  string            `json:"drawing"`
		Graph    json.RawMessage   `json:"graph"`
		Style    string            `json:"style"`
	}
	obj, err := oneObject(unfence(body))
	if err != nil {
		return Answer{}, unusable("%s", err)
	}
	if err := json.Unmarshal(obj, &raw); err != nil {
		return Answer{}, unusable("the reply's fields have the wrong types (%v)", err)
	}
	// the look is checked on every reply, but only an answer that draws carries it (see the end)
	style := strings.TrimSpace(raw.Style)
	if style != "" && style != styleClean && style != styleHandDrawn {
		return Answer{}, unusable("\"style\" is %q, not %q or %q", style, styleClean, styleHandDrawn)
	}
	graph, err := parseGraph(raw.Graph)
	if err != nil {
		return Answer{}, err
	}
	a := Answer{
		Title: strings.TrimSpace(raw.Title), Remove: raw.Remove,
		Added: len(raw.Add) + graph.shapes(), Changed: len(raw.Update), Removed: len(raw.Remove), Question: raw.Question, Edit: raw.Edit,
	}
	if len(raw.Move) > 0 {
		return moveDrawings(a, raw.Move, scene)
	}
	if graph != nil && a.Edit && a.Changed+a.Removed > 0 {
		return Answer{}, unusable("an edit with a graph draws the drawing again from it, so it cannot also update or remove shapes")
	}
	if n := a.Added + a.Changed + a.Removed; n > MaxShapes && !scene.ModelBoard() {
		return Answer{}, unusable("it has %d entries across add, update, remove and graph, more than %d", n, MaxShapes)
	}
	if a.Question && a.HasDrawing() {
		return Answer{}, unusable("it flags a question and also changes the drawing")
	}
	if a.HasDrawing() && a.Title == "" {
		return Answer{}, unusable("it changes the drawing but has no title")
	}
	graphIds, err := checkGraph(graph)
	if err != nil {
		return Answer{}, err
	}
	if err := checkAdd(raw.Add, graphIds); err != nil {
		return Answer{}, err
	}
	// a lane board, a table and an answer box stay one entry each, checked and normalized; one an edit sends again by the
	// id of the one on the board replaces it (replaced holds those ids)
	var replaced []string
	if raw.Add, replaced, err = normalizeGrids(raw.Add, scene, a.Edit); err != nil {
		return Answer{}, err
	}
	// a chart or an icon counts as one entry above, and lands as the shapes it lays out; icons second, so the ids a chart
	// makes count among the ones an icon's may not use
	if raw.Add, err = expandCharts(raw.Add); err != nil {
		return Answer{}, err
	}
	if raw.Add, err = expandIcons(raw.Add, graphIds); err != nil {
		return Answer{}, err
	}
	updated, linkOnly, update, err := checkUpdate(raw.Update, scene)
	if err != nil {
		return Answer{}, err
	}
	raw.Update = update
	if err := checkLinks(raw.Add, raw.Update, graph.links(), scene, !a.Edit && a.Added > 0); err != nil {
		return Answer{}, err
	}
	for _, id := range raw.Remove {
		if _, ok := scene.Types[id]; !ok {
			return Answer{}, unusable("remove names %q, which is not on the board", id)
		}
	}
	if err := checkLocked(updated, raw.Remove, scene); err != nil {
		return Answer{}, err
	}
	// an edit that removes frames deletes those drawings, every shape in them with them, and changes nothing else
	if frames := framesIn(raw.Remove, scene); a.Edit && len(frames) > 0 {
		return deleteDrawings(a, raw.Remove, frames, scene)
	}
	// On a model board a person's ask made with a detail drawing in view edits that detail, or the model when its drawing
	// key names it (any other line assembles into the model); no other drawing.
	if key := strings.TrimSpace(raw.Drawing); !pick && scene.Model != "" && a.Edit && a.HasDrawing() && key != "" && key != drawing {
		if key != scene.Model {
			return Answer{}, unusable("it edits %q, but an ask on a model board edits the drawing in view or the model", key)
		}
		drawing = key
	}
	if pick && a.Edit && a.HasDrawing() {
		// the model frame stands in for a drawing key left out, so the agent's turn on a model board need not name it
		if drawing = strings.TrimSpace(raw.Drawing); drawing == "" {
			drawing = scene.Model
		}
		if drawing == "" {
			return Answer{}, unusable("it edits a drawing, but its drawing key names none")
		}
		if _, ok := scene.Frames[drawing]; !ok {
			return Answer{}, unusable("it edits %q, which is no drawing on the board", drawing)
		}
	}
	// removing a grid's id removes the whole grid, and a replace removes the old one's shapes; neither counts in Removed
	removes, err := expandGridRemoves(raw.Remove, replaced, scene, drawing, graph != nil && a.Edit)
	if err != nil {
		return Answer{}, err
	}
	if err := checkLocked(updated, removes, scene); err != nil {
		return Answer{}, err
	}
	if err := checkScope(a, updated, linkOnly, removes, scene, drawing); err != nil {
		return Answer{}, err
	}
	a.Remove = removes
	if err := checkNotRedrawn(a, scene); err != nil {
		return Answer{}, err
	}
	if graph != nil && a.Edit {
		// set after the checks, which bound the reply's own counts, not the redraw's
		if a.Removed, err = redrawn(scene, drawing); err != nil {
			return Answer{}, err
		}
	}
	if a.Edit && a.HasDrawing() {
		a.DrawingId = drawing
	}
	if a.HasDrawing() {
		a.Style = style
	}
	if a.Add, err = compactArray(raw.Add); err != nil {
		return Answer{}, err
	}
	if a.Update, err = compactArray(raw.Update); err != nil {
		return Answer{}, err
	}
	if graph != nil {
		// a node's icon travels as its elements (only Go reads the table), before the graph is compacted
		if raw.Graph, err = expandGraphIcons(raw.Graph); err != nil {
			return Answer{}, err
		}
		a.Graph, err = compactObject(raw.Graph)
	}
	return a, err
}

// routeAnswer settles what a parsed answer does to its turn. On the person's own ask (mustDraw ""), an answer that
// draws nothing is a question for the agent, so a question is never dropped. A turn that must be drawn, which mustDraw
// names ("the agent's request"), fails instead when the drawer flags it or draws nothing.
func routeAnswer(a Answer, mustDraw string) (Answer, error) {
	if mustDraw != "" && a.Question {
		return Answer{}, couldNotDraw(mustDraw, "flagged it as a question")
	}
	if mustDraw != "" && !a.HasDrawing() {
		return Answer{}, couldNotDraw(mustDraw, "drew nothing")
	}
	if !a.HasDrawing() {
		a.Question, a.Title, a.Style = true, "", ""
	}
	return a, nil
}

func couldNotDraw(what, how string) error {
	return fmt.Errorf("the drawer could not draw %s: it %s", what, how)
}

// checkLinks checks every link the answer sets, in add, in update and on a graph's nodes (graphLinks): it names a shape
// or a drawing's frame on the board, or NewDrawingLink when the answer draws a new drawing; an update may clear a link
// with "".
func checkLinks(add, update []json.RawMessage, graphLinks []string, scene Scene, newDrawing bool) error {
	targets := graphLinks
	for _, r := range add {
		var e skeletonEntry
		if json.Unmarshal(r, &e) == nil && e.Link != nil && strings.TrimSpace(*e.Link) != "" {
			targets = append(targets, strings.TrimSpace(*e.Link))
		}
	}
	for _, r := range update {
		var p struct {
			Link *string `json:"link"`
		}
		if json.Unmarshal(r, &p) == nil && p.Link != nil && strings.TrimSpace(*p.Link) != "" {
			targets = append(targets, strings.TrimSpace(*p.Link))
		}
	}
	for _, t := range targets {
		if t == NewDrawingLink {
			if !newDrawing {
				return unusable("a link names %q, but the answer draws no new drawing", NewDrawingLink)
			}
			continue
		}
		if _, ok := scene.Types[t]; !ok {
			return unusable("a link names %q, which is not on the board (link to a shape or a drawing's frame id, or %q)", t, NewDrawingLink)
		}
	}
	return nil
}

// checkLocked refuses an answer that updates or removes a shape the person locked, a link set on it included: a locked
// shape is off limits, and the reason says what to do instead. Adding next to it is fine.
func checkLocked(updated, removed []string, scene Scene) error {
	for _, id := range updated {
		if scene.Locked[id] {
			return unusable("it updates %q, a shape the person locked: never update or remove a locked shape, add next to it instead", id)
		}
	}
	for _, id := range removed {
		if scene.Locked[id] {
			return unusable("it removes %q, a shape the person locked: never update or remove a locked shape, add next to it instead", id)
		}
	}
	return nil
}

// checkScope keeps an answer to one drawing: a new drawing only adds, and an edit changes (updates or removes) only
// shapes of the drawing it edits, never a frame (an edit that removes frames is deleteDrawings'). An answer that draws
// nothing has no drawing to keep to, so its edit key is moot. updated and removed are the ids the answer updates and
// removes.
func checkScope(a Answer, updated []string, linkOnly map[string]bool, removed []string, scene Scene, drawing string) error {
	if _, ok := scene.Frames[drawing]; a.Edit && a.HasDrawing() && !ok {
		return unusable("it edits the drawing in view, but no drawing is in view")
	}
	if !a.Edit && a.Added == 0 && len(linkOnly) > 0 {
		return unusable("it only sets links, which is an edit: set \"edit\": true and name the drawing")
	}
	if !a.Edit && a.Changed-len(linkOnly)+a.Removed > 0 {
		return unusable("a new drawing only adds shapes, and it updates or removes shapes on the board")
	}
	for _, id := range removed {
		if scene.Types[id] == typeFrame {
			return unusable("it changes %q, a drawing's frame, which only Arc changes", id)
		}
		if scene.FrameOf[id] != drawing {
			return unusable("it changes %q, which is outside the drawing it edits", id)
		}
	}
	for _, id := range updated {
		if linkOnly[id] {
			continue // a link may be set on any shape: an overview box links to the drawing that explains it
		}
		if scene.Types[id] == typeFrame {
			return unusable("it changes %q, a drawing's frame, which only Arc changes", id)
		}
		if scene.FrameOf[id] != drawing {
			return unusable("it changes %q, which is outside the drawing it edits", id)
		}
	}
	return nil
}

// framesIn is the ids in remove that are drawings' frames on the board, in the order given, each once.
func framesIn(remove []string, scene Scene) []string {
	var frames []string
	for _, id := range remove {
		if scene.Types[id] == typeFrame && !slices.Contains(frames, id) {
			frames = append(frames, id)
		}
	}
	return frames
}

// deleteDrawings is an edit that deletes the drawings whose frames it removes, an empty one too ("delete the six empty
// frames" is one answer): every shape of each with it. It may also name shapes of those drawings, which go anyway, but
// nothing outside them, and it adds and updates nothing. DrawingId is the first drawing it deletes.
func deleteDrawings(a Answer, remove, frames []string, scene Scene) (Answer, error) {
	if a.Added+a.Changed > 0 {
		return Answer{}, unusable("it deletes the drawing %q and also adds or updates shapes", frames[0])
	}
	for _, id := range remove {
		if scene.Types[id] != typeFrame && !slices.Contains(frames, scene.FrameOf[id]) {
			return Answer{}, unusable("it removes %q, which is outside the drawings it deletes", id)
		}
	}
	var ids []string
	for _, f := range frames {
		for _, id := range wholeDrawing(scene, f) {
			// deleting the drawing would remove a shape the person locked
			if scene.Locked[id] {
				return Answer{}, unusable("it deletes the drawing %q, which holds %q, a shape the person locked: a locked shape is never removed", f, id)
			}
			if !slices.Contains(ids, id) {
				ids = append(ids, id)
			}
		}
	}
	a.Remove, a.Removed, a.DrawingId, a.Add, a.Update = ids, len(ids), frames[0], "", ""
	return a, nil
}

// wholeDrawing is every shape of the drawing, sorted, then its frame: what deleting it removes. A container's bound
// text is no shape of the scene; the board removes it with its container.
func wholeDrawing(scene Scene, drawing string) []string {
	var ids []string
	for _, id := range slices.Sorted(maps.Keys(scene.FrameOf)) {
		if scene.FrameOf[id] == drawing {
			ids = append(ids, id)
		}
	}
	return append(ids, drawing)
}

// drawingMove is one entry of an answer's move: the drawing whose frame id it names goes, whole, to x and y, the new
// top-left corner of its frame in board coordinates.
type drawingMove struct {
	Drawing string   `json:"drawing"`
	X       *float64 `json:"x"`
	Y       *float64 `json:"y"`
}

// moveDrawings is an answer that moves drawings already on the board, any number of them, each whole (its frame and
// every shape in it): rearranging the board moves drawings, it never draws them again. It adds, updates and removes
// nothing. Changed counts the drawings it moves, DrawingId is the first, and a missing title is given one.
func moveDrawings(a Answer, entries []json.RawMessage, scene Scene) (Answer, error) {
	if a.Question {
		return Answer{}, unusable("it flags a question and also moves drawings")
	}
	if a.Added+a.Changed+a.Removed > 0 {
		return Answer{}, unusable("it moves drawings and also adds, updates or removes shapes: a move is an answer of its own")
	}
	if len(entries) > MaxShapes && !scene.ModelBoard() {
		return Answer{}, unusable("it moves %d drawings, more than %d", len(entries), MaxShapes)
	}
	moves := make([]drawingMove, len(entries))
	for i, r := range entries {
		m := &moves[i]
		if json.Unmarshal(r, m) != nil {
			return Answer{}, unusable("move entry %d is not {\"drawing\",\"x\",\"y\"}", i+1)
		}
		m.Drawing = strings.TrimSpace(m.Drawing)
		if _, ok := scene.Frames[m.Drawing]; !ok {
			return Answer{}, unusable("move entry %d names %q, which is no drawing's frame on the board", i+1, m.Drawing)
		}
		if m.X == nil || m.Y == nil {
			return Answer{}, unusable("move entry %d has no x or y for the frame's new top-left corner", i+1)
		}
		for _, prev := range moves[:i] {
			if prev.Drawing == m.Drawing {
				return Answer{}, unusable("move names the drawing %q twice", m.Drawing)
			}
		}
	}
	b, err := json.Marshal(moves)
	if err != nil {
		return Answer{}, unusable("%s", err)
	}
	if a.Title == "" {
		a.Title = fmt.Sprintf("moved %d drawings", len(moves))
		if len(moves) == 1 {
			a.Title = "moved a drawing"
		}
	}
	a.Move, a.Changed, a.DrawingId, a.Add, a.Update, a.Remove = string(b), len(moves), moves[0].Drawing, "", "", nil
	return a, nil
}

// checkNotRedrawn refuses a new drawing titled like one already on the board: that is the drawing drawn a second time,
// as when a line asks to rearrange drawings and the answer redraws one instead of moving it.
func checkNotRedrawn(a Answer, scene Scene) error {
	if a.Edit || a.Added == 0 {
		return nil
	}
	for id, title := range scene.Frames {
		if t := strings.TrimSpace(title); t != "" && strings.EqualFold(t, a.Title) {
			return unusable("a drawing titled %q is already on the board (%s): to move it use \"move\", to change it edit it, never draw it again", t, id)
		}
	}
	return nil
}

// checkAdd checks the add entries; graphIds are the ids the answer's graph claims, which an add entry may not reuse and
// an add arrow may bind (a note joined to a node).
func checkAdd(add []json.RawMessage, graphIds map[string]bool) error {
	entries := make([]skeletonEntry, len(add))
	ids := make(map[string]bool, len(add))
	for i, r := range add {
		if json.Unmarshal(r, &entries[i]) != nil || !entries[i].labelReads() {
			return unusable("add entry %d is not a shape", i+1)
		}
		e := entries[i]
		if !skeletonTypes[e.Type] {
			return unusable("add entry %d has type %q, not one of rectangle, ellipse, diamond, text, line, arrow, chart, icon, lanes, table, answer", i+1, e.Type)
		}
		if e.Id == nil || strings.TrimSpace(*e.Id) == "" {
			return unusable("add entry %d has no id", i+1)
		}
		if ids[*e.Id] || graphIds[*e.Id] {
			return unusable("the id %q is used twice in add and graph", *e.Id)
		}
		ids[*e.Id] = true
	}
	for _, e := range entries {
		if e.Type != typeArrow {
			continue
		}
		for _, end := range []*bindingId{e.Start, e.End} {
			if end != nil && end.Id != nil && !ids[*end.Id] && !graphIds[*end.Id] {
				return unusable("the arrow %q binds to %q, which is not a shape in add or a graph node", *e.Id, *end.Id)
			}
		}
	}
	return nil
}

// checkUpdate checks the update entries against the scene and returns the ids they change, and which of them only set a
// link (linkOnly), which may sit in any drawing. The update it returns is the one to send: an entry that gives a card a
// kind is rewritten to the kind and its fill (rewriteKind), and the others are as they came.
//
// A member of a lane board, a table or an answer box takes only a text's words, a link and a card's kind: the rest of it is
// the grid's layout, and changing it is sending the grid again (checkGridUpdate).
func checkUpdate(update []json.RawMessage, scene Scene) (ids []string, linkOnly map[string]bool, send []json.RawMessage, err error) {
	ids = make([]string, 0, len(update))
	linkOnly = map[string]bool{}
	send = slices.Clone(update)
	seen := make(map[string]bool, len(update))
	for i, r := range update {
		var patch map[string]json.RawMessage
		if json.Unmarshal(r, &patch) != nil || patch == nil {
			return nil, nil, nil, unusable("update entry %d is not an object", i+1)
		}
		for k, v := range patch {
			kind, ok := updateKeys[k]
			if !ok {
				return nil, nil, nil, unusable("update entry %d has the key %q, which an update cannot change", i+1, k)
			}
			if !hasKind(v, kind) {
				return nil, nil, nil, unusable("update entry %d's %q is not a %s", i+1, k, kind)
			}
		}
		var id string
		if json.Unmarshal(patch["id"], &id) != nil || id == "" {
			return nil, nil, nil, unusable("update entry %d has no id", i+1)
		}
		typ, ok := scene.Types[id]
		if !ok {
			return nil, nil, nil, unusable("update names %q, which is not on the board", id)
		}
		if seen[id] {
			return nil, nil, nil, unusable("update names %q twice", id)
		}
		seen[id] = true
		if _, ok := patch["kind"]; ok {
			if err := checkKind(i+1, id, typ, patch, scene); err != nil {
				return nil, nil, nil, err
			}
			if send[i], err = rewriteKind(id, patch); err != nil {
				return nil, nil, nil, err
			}
		}
		if holder, member := scene.GridOf[id]; member {
			if err := checkGridUpdate(i+1, id, scene.Grids[holder].Type, holder, patch); err != nil {
				return nil, nil, nil, err
			}
		}
		if _, ok := patch["text"]; ok && typ != typeText {
			return nil, nil, nil, unusable("update sets text on %q, a %s, not a text element", id, typ)
		}
		if _, ok := patch["label"]; ok && !labelTypes[typ] {
			return nil, nil, nil, unusable("update sets a label on %q, a %s, which has no label", id, typ)
		}
		if _, ok := patch["link"]; ok && len(patch) == 2 {
			linkOnly[id] = true
		}
		ids = append(ids, id)
	}
	return ids, linkOnly, send, nil
}

// gridNouns say what a grid is in a reason, by the type of its holder.
var gridNouns = map[string]string{typeLanes: "lane board", typeTable: "table", typeAnswer: "answer box"}

// checkKind checks an update's kind (patch holds it): only a lane-board card takes one, it is one of the kinds, and it never
// comes with a color, since the kind is the color.
func checkKind(n int, id, typ string, patch map[string]json.RawMessage, scene Scene) error {
	if !scene.Cards[id] {
		return unusable("update entry %d gives a kind to %q, a %s, which is not a card of a lane board: only a card's box takes a kind", n, id, typ)
	}
	var kind string
	_ = json.Unmarshal(patch["kind"], &kind)
	if _, ok := boardkind.Fill(kind); !ok {
		return unusable("update entry %d: %q has kind %q, not one of %s", n, id, kind, kindList())
	}
	if _, ok := patch["backgroundColor"]; ok {
		return unusable("update entry %d gives %q a kind and a color: give the kind, never a color", n, id)
	}
	return nil
}

// rewriteKind is a card's update with its kind as Go sends it: the kind and its fill, `{"id","kind","backgroundColor"}`, and
// the link too when the entry set one. The board sets the card's fill and its kind from it; it never maps a kind itself.
func rewriteKind(id string, patch map[string]json.RawMessage) (json.RawMessage, error) {
	var kind string
	_ = json.Unmarshal(patch["kind"], &kind)
	fill, _ := boardkind.Fill(kind)
	out := struct {
		Id              string  `json:"id"`
		Kind            string  `json:"kind"`
		BackgroundColor string  `json:"backgroundColor"`
		Link            *string `json:"link,omitempty"`
	}{Id: id, Kind: kind, BackgroundColor: fill}
	if v, ok := patch["link"]; ok {
		var link string
		_ = json.Unmarshal(v, &link)
		out.Link = &link
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, unusable("%s", err)
	}
	return b, nil
}

// checkGridUpdate keeps an update of a grid's member to what it may change: a text's words (the caller checks that it is
// a text), a link, and a card's kind (checked already). Anything else, a move, a size, a label or a color, is the grid's
// layout, and the way to change it is to send the grid again. An answer box takes a link only: its words are the person's,
// and its question is kept in the box's mark, so an update cannot reword it.
func checkGridUpdate(n int, id, gridType, holder string, patch map[string]json.RawMessage) error {
	noun := gridNouns[gridType]
	for _, k := range slices.Sorted(maps.Keys(patch)) {
		switch {
		case k == "id" || k == "link":
		case gridType == typeAnswer:
			return unusable("update entry %d changes %q by its %s, but it is part of the answer box %q: an answer box's words are the person's and its question is fixed, so an update changes only its link; to change the question remove the answer box by its id and add a new one",
				n, id, k, holder)
		case k == "text" || k == "kind":
		default:
			return unusable("update entry %d changes %q by its %s, but it is part of the %s %q: an update may only change a text's words, a link, or a card's kind; to change anything else send the %s again (an add entry with the id %q)",
				n, id, k, noun, holder, noun, holder)
		}
	}
	return nil
}

// normalizeGrids checks and normalizes the lane boards, tables and answer boxes among the add entries, in place (every
// other entry is untouched). In an edit, a lane board or a table whose id names one of that type on the board replaces it:
// it takes the old one's place for the x and y it does not give, and its id is in replaced, for expandGridRemoves to remove
// the old one's shapes. An id that names a grid of another type is refused. Outside an edit the ids are the entry's own:
// the new drawing replaces nothing.
func normalizeGrids(add []json.RawMessage, scene Scene, edit bool) (out []json.RawMessage, replaced []string, err error) {
	out = make([]json.RawMessage, len(add))
	for i, r := range add {
		var e skeletonEntry
		_ = json.Unmarshal(r, &e) // checkAdd read it
		switch e.Type {
		case typeLanes, typeTable:
			var prior *Grid
			if g, ok := scene.Grids[*e.Id]; ok && edit {
				if g.Type != e.Type {
					return nil, nil, unusable("the %s %q has the id of the %s on the board, which a %s cannot replace: give it a new id, or to replace the %s send a %s with its id",
						gridNouns[e.Type], *e.Id, gridNouns[g.Type], gridNouns[e.Type], gridNouns[g.Type], gridNouns[g.Type])
				}
				prior = &g
				replaced = append(replaced, *e.Id)
			}
			if e.Type == typeLanes {
				out[i], err = normalizeLanes(r, prior)
			} else {
				out[i], err = normalizeTable(r, prior)
			}
		case typeAnswer:
			out[i], err = normalizeAnswerBox(r)
		default:
			out[i] = r
		}
		if err != nil {
			return nil, nil, err
		}
	}
	return out, replaced, nil
}

// expandGridRemoves is the ids an answer removes once its grids are counted whole: removing a lane board's, a table's or
// an answer box's id removes every shape of it, and so does the replace of one (replaced), unless the answer draws the
// drawing again from a graph (redraw), which removes every shape itself. Removing one member alone is refused: a grid is
// changed by sending it again. A replace is refused for a grid outside the drawing the answer edits or one that holds a
// shape the person locked; the removes it makes go through the locked and scope checks like any other. The ids the answer
// gave come first, and none is listed twice.
func expandGridRemoves(remove, replaced []string, scene Scene, drawing string, redraw bool) ([]string, error) {
	whole := map[string]bool{} // the holders whose grids go whole
	for _, id := range remove {
		if _, ok := scene.Grids[id]; ok {
			whole[id] = true
		}
	}
	for _, h := range replaced {
		whole[h] = true
	}
	for _, id := range remove {
		if holder, member := scene.GridOf[id]; member && holder != id && !whole[holder] {
			noun := gridNouns[scene.Grids[holder].Type]
			change := "to change its cards send the lane board again"
			switch scene.Grids[holder].Type {
			case typeTable:
				change = "to change its rows send the table again"
			case typeAnswer:
				change = "to change its question remove the answer box and add a new one"
			}
			return nil, unusable("it removes %q, which is part of the %s %q: to remove it remove the %s's id %q; %s", id, noun, holder, noun, holder, change)
		}
	}
	// without a drawing the edit is refused for that (checkScope), which says it better
	if _, inView := scene.Frames[drawing]; inView {
		for _, h := range replaced {
			noun := gridNouns[scene.Grids[h].Type]
			if scene.FrameOf[h] != drawing {
				return nil, unusable("the %s %q is outside the drawing it edits: a replace stays in its drawing", noun, h)
			}
			for _, m := range scene.Grids[h].Members {
				if scene.Locked[m] {
					return nil, unusable("the %s %q holds %q, a shape the person locked, so it cannot be replaced: never update or remove a locked shape, add a new %s next to it instead", noun, h, m, noun)
				}
			}
		}
	}
	out := slices.Clone(remove)
	add := func(ids []string) {
		for _, id := range ids {
			if !slices.Contains(out, id) {
				out = append(out, id)
			}
		}
	}
	for _, id := range remove {
		if g, ok := scene.Grids[id]; ok {
			add(g.Members)
		}
	}
	if !redraw {
		for _, h := range replaced {
			add(scene.Grids[h].Members)
		}
	}
	return out, nil
}

func hasKind(v json.RawMessage, kind string) bool {
	if kind == "number" {
		var f float64
		return json.Unmarshal(v, &f) == nil
	}
	var s string
	return json.Unmarshal(v, &s) == nil
}

func compactObject(obj json.RawMessage) (string, error) {
	var buf bytes.Buffer
	if err := json.Compact(&buf, obj); err != nil {
		return "", unusable("%s", err)
	}
	return buf.String(), nil
}

func compactArray(entries []json.RawMessage) (string, error) {
	if len(entries) == 0 {
		return "", nil
	}
	// Marshal compacts each raw entry
	b, err := json.Marshal(entries)
	if err != nil {
		return "", unusable("%s", err)
	}
	return string(b), nil
}

// unfence strips one ```json (or bare ```) fence around the whole reply; anything else is left for oneObject to refuse.
func unfence(body string) string {
	if !strings.HasPrefix(body, plainFence) || !strings.HasSuffix(body, plainFence) || len(body) < 2*len(plainFence) {
		return body
	}
	inner := strings.TrimSuffix(body, plainFence)
	inner = strings.TrimPrefix(inner, jsonFence)
	inner = strings.TrimPrefix(inner, plainFence)
	if strings.Contains(inner, plainFence) {
		return body
	}
	return strings.TrimSpace(inner)
}

func oneObject(body string) (json.RawMessage, error) {
	dec := json.NewDecoder(strings.NewReader(body))
	var obj json.RawMessage
	notOne := errors.New("the reply is not one JSON object")
	if err := dec.Decode(&obj); err != nil || !bytes.HasPrefix(obj, []byte("{")) {
		return nil, notOne
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, notOne
	}
	return obj, nil
}

func unusable(format string, args ...any) error {
	return fmt.Errorf(unusableHead+format, args...)
}
