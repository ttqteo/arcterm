// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/boardkind"
)

func mustScene(t *testing.T, file string, selected []string) Scene {
	t.Helper()
	s, err := SceneSummary([]byte(file), selected)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

const agentName = "claude · waveterm"

func TestPromptFirstTurn(t *testing.T) {
	scene := mustScene(t, sceneFile, nil)
	first := firstPrompt(firstInput{BoardName: "Board talk"}, turnInput{Scene: scene, Question: "How does wavesrv talk to the frontend? [BOARD] [TURN]"})
	for _, want := range []string{
		`"Board talk"`, "The project's code. Nothing else was handed to you.",
		`{"title":"...","add":[],"update":[],"remove":[]}`, `{"question":true}`,
		"## This turn", `"id":"box"`,
		"The question: How does wavesrv talk to the frontend? [BOARD] [TURN]", // material stays literal
	} {
		if !strings.Contains(first, want) {
			t.Errorf("first prompt lacks %q", want)
		}
	}
	for _, gone := range []string{"[ABOUT]", "[HANDOFF]", "[EARLIER]", "elsewhere", "handoff", "summary"} {
		if strings.Contains(first, gone) {
			t.Errorf("first prompt still carries %q", gone)
		}
	}
	if strings.Contains(first, "This is the agent's own request") || strings.Contains(first, "sent to be drawn") {
		t.Errorf("the person's ask the drawer may flag must not say it has to be drawn:\n%s", first)
	}
}

func TestPromptFollowUpIsTheTurnAlone(t *testing.T) {
	added := strings.Replace(sceneFile, `"elements":[`, `"elements":[{"id":"mine","type":"diamond","x":5,"y":500,"width":40,"height":40},`, 1)
	follow := turnPrompt(turnInput{Scene: mustScene(t, added, []string{"box", "mine"}), SelectedIds: []string{"box", "mine"}, On: "wavesrv and 1 more", Question: "Open this up."})
	for _, want := range []string{`"id":"mine"`, `"id":"box","type":"rectangle","x":10,"y":20,"w":180,"h":60,"label":"wavesrv","stroke":"#1e1e1e","selected":true`,
		"Selected: wavesrv and 1 more (ids box, mine", "The question: Open this up."} {
		if !strings.Contains(follow, want) {
			t.Errorf("follow-up lacks %q:\n%s", want, follow)
		}
	}
	for _, not := range []string{"## Your reply", "What this talk is about", agentName} {
		if strings.Contains(follow, not) {
			t.Errorf("a follow-up must carry only the turn section, found %q", not)
		}
	}
	if strings.Contains(turnPrompt(turnInput{Scene: mustScene(t, sceneFile, nil), Question: "q"}), "Selected:") {
		t.Errorf("no selection must list no selected shapes")
	}
}

// the board's briefing is the first request's context: the session's first prompt carries it once
func TestPromptBriefing(t *testing.T) {
	const briefing = "The store keeps talks in sidecars."
	scene := Scene{}

	// the first request is this very turn: the briefing is in the turn section and not repeated above it
	first := firstPrompt(firstInput{BoardName: "Store", Briefing: briefing},
		turnInput{Scene: scene, Request: true, Context: briefing, Question: "Draw the store.", AgentTitle: agentName})
	if strings.Count(first, briefing) != 1 || !strings.Contains(first, "The board is empty.") ||
		!strings.Contains(first, "Its ask: Draw the store.") || !strings.Contains(first, agentName+" sent a briefing") {
		t.Errorf("a first request carries its briefing once, an empty board and its ask:\n%s", first)
	}

	// a later turn starts the session again (a lost session): the briefing goes in the about section
	later := firstPrompt(firstInput{BoardName: "Store", Briefing: briefing}, turnInput{Scene: scene, Question: "And the cache?", AgentTitle: agentName})
	if strings.Count(later, briefing) != 1 || !strings.Contains(later, "<briefing>") || !strings.Contains(later, "The question: And the cache?") {
		t.Errorf("a session restarted on a later turn carries the board's briefing once:\n%s", later)
	}
	if strings.Contains(later, "The project's code. Nothing else") {
		t.Errorf("a board with a briefing must not say nothing was handed over:\n%s", later)
	}
}

func TestPromptRequestAndAsk(t *testing.T) {
	scene := mustScene(t, sceneFile, nil)

	// the agent's request must be drawn, never flagged
	req := turnPrompt(turnInput{Scene: scene, Request: true, Question: "Draw the retry loop.", AgentTitle: agentName})
	if !strings.Contains(req, agentName+" asks you to draw: Draw the retry loop.") || strings.Contains(req, "<briefing>") ||
		!strings.Contains(req, agentRequestLine) {
		t.Errorf("a one-line request carries its sender and ask, and no briefing block:\n%s", req)
	}
	noAsk := turnPrompt(turnInput{Scene: scene, Request: true, Context: "facts", AgentTitle: agentName})
	if !strings.Contains(noAsk, "none given: draw what the briefing explains.") || !strings.Contains(noAsk, "facts") {
		t.Errorf("a briefing with no ask says to draw what it explains:\n%s", noAsk)
	}

	// the person's ask may be flagged, unless it was sent to be drawn
	ask := turnPrompt(turnInput{Scene: scene, Question: "Why twice?"})
	if strings.Contains(ask, "Never flag") {
		t.Errorf("the person's ask may be flagged:\n%s", ask)
	}
	draw := turnPrompt(turnInput{Scene: scene, Question: "Why twice?", Draw: true})
	if !strings.Contains(draw, "The person sent this line to be drawn: draw it, even if it reads as a question. Never flag it.") {
		t.Errorf("a line sent to be drawn must say so:\n%s", draw)
	}
}

// the drawing in view is named only when the turn's drawing is a live frame; otherwise the turn says none is in view
func TestPromptDrawingInView(t *testing.T) {
	framed := mustScene(t, framedSceneFile, nil)
	inView := turnPrompt(turnInput{Scene: framed, DrawingId: "f1", Question: "Simpler."})
	if !strings.Contains(inView, drawingInViewHead+`"Cache path" (id f1)`) || !strings.Contains(inView, `"edit": true`) ||
		!strings.Contains(inView, `"frame":"f1"`) || strings.Contains(inView, noDrawingLine) {
		t.Errorf("the turn lacks the drawing in view and how an edit is marked:\n%s", inView)
	}
	for _, id := range []string{"", "gonef", "cache", "nothere"} {
		p := turnPrompt(turnInput{Scene: framed, DrawingId: id, Question: "Simpler."})
		if strings.Contains(p, drawingInViewHead) || !strings.Contains(p, "No drawing is in view: draw this turn's answer as a new drawing.") {
			t.Errorf("drawing %q is not a live frame, so none is in view:\n%s", id, p)
		}
	}
	// the agent's request has no drawing in view, even on a board with drawings: it is new, or an edit of the drawing
	// it names
	req := turnPrompt(turnInput{Scene: framed, Request: true, Question: "Draw the retry loop.", DrawingId: "f1"})
	if strings.Contains(req, drawingInViewHead) || strings.Contains(req, noDrawingLine) || !strings.Contains(req, requestDrawingLine) ||
		!strings.Contains(req, agentRequestLine) || !strings.Contains(req, `"drawing"`) {
		t.Errorf("an agent's request is a new drawing or an edit of the one it names:\n%s", req)
	}
}

// the drawer prompt asks for one short drawing: new or edit, the limits Arc enforces, and nothing the port dropped
func TestPromptOneDrawingAtATime(t *testing.T) {
	first := firstPrompt(firstInput{BoardName: "Board talk"}, turnInput{Scene: Scene{}, Question: "Draw it."})
	for _, want := range []string{
		"One drawing at a time", `"edit": true`, "At most 200 entries across `add`, `update` and `remove`", "An agent's request has no drawing in view", `"drawing"`, "To delete a whole drawing",
		"chart", // main's vocabulary stays
	} {
		if !strings.Contains(first, want) {
			t.Errorf("the prompt lacks %q", want)
		}
	}
	for _, gone := range []string{"At most 40 shapes", "The whole board is shared", "beside or under what is there", "[ABOUT]", "[TURN]", "elsewhere"} {
		if strings.Contains(first, gone) {
			t.Errorf("the prompt still says %q", gone)
		}
	}
}

// A model board's turn names the model frame (title and id), says every turn assembles into it as an edit, a separate
// drawing only for a line that asks for one, and carries the assembly rule that lifts the caps. The drawing in view stays
// named when it is another live frame.
func TestPromptModelBoard(t *testing.T) {
	scene := mustScene(t, modelSceneFile, nil)
	common := []string{
		modelBoardHead + `"Method" (id m1)`, "every turn assembles into it", `"edit": true`, `"frame":"m1"`,
		"only for a line that asks for one", modelAssemblyRule, "no cap", "connect them to what is there", "`update`",
	}
	for _, id := range []string{"m1", "", "gonef", "a"} { // the model itself, nothing in view, a gone frame, a shape
		p := turnPrompt(turnInput{Scene: scene, DrawingId: id, Question: "Add the cache."})
		for _, want := range common {
			if !strings.Contains(p, want) {
				t.Errorf("drawing %q: the model board's turn lacks %q:\n%s", id, want, p)
			}
		}
		for _, not := range []string{noDrawingLine, requestDrawingLine, drawingInViewHead, "a new question gets a new drawing"} {
			if strings.Contains(p, not) {
				t.Errorf("drawing %q: the model board's turn must not say %q:\n%s", id, not, p)
			}
		}
	}

	// another live drawing in view keeps its follow-ups: named as in view, with the model still named
	detail := turnPrompt(turnInput{Scene: scene, DrawingId: "f2", Question: "Simpler."})
	for _, want := range append([]string{drawingInViewHead + `"Detail" (id f2)`, `"frame":"f2"`}, common...) {
		if !strings.Contains(detail, want) {
			t.Errorf("a detail drawing in view: the turn lacks %q:\n%s", want, detail)
		}
	}
	if strings.Contains(detail, noDrawingLine) || strings.Contains(detail, "a new question gets a new drawing") {
		t.Errorf("a detail drawing in view on a model board must not send a new question to a new drawing:\n%s", detail)
	}
	// with the detail in view, an edit of the model names it with the drawing key (the edit is the detail's without one)
	if !strings.Contains(detail, "`\"drawing\": \"m1\"`") {
		t.Errorf("a detail drawing in view: the turn must say an edit of the model sets its drawing key:\n%s", detail)
	}
	if model := turnPrompt(turnInput{Scene: scene, DrawingId: "m1", Question: "Add the cache."}); strings.Contains(model, "`\"drawing\": \"m1\"`") {
		t.Errorf("with the model itself in view the turn needs no drawing key:\n%s", model)
	}

	// the agent's request names the model frame instead of requestDrawingLine, and may leave the drawing key out
	req := turnPrompt(turnInput{Scene: scene, Request: true, Question: "Add the cache.", AgentTitle: agentName})
	for _, want := range append([]string{modelRequestLine, "`\"drawing\"`"}, common...) {
		if !strings.Contains(req, want) {
			t.Errorf("a request on a model board lacks %q:\n%s", want, req)
		}
	}
	for _, not := range []string{requestDrawingLine, drawingInViewHead, noDrawingLine, agentRequestLine, "as a new drawing or as an edit"} {
		if strings.Contains(req, not) {
			t.Errorf("a request on a model board must not say %q:\n%s", not, req)
		}
	}
	// the session's first prompt is the rules and this turn: the model section sits in the turn
	first := firstPrompt(firstInput{BoardName: "Method"}, turnInput{Scene: scene, Question: "Add the cache."})
	if strings.Count(first, modelAssemblyRule) != 1 || !strings.Contains(first, `"model":true`) {
		t.Errorf("the first prompt carries the assembly rule once, in the turn, and the board shows its model:\n%s", first)
	}
}

// the agent's request line depends on the board: a model board's says to draw into the model as an edit of it (the model
// section above already names the frame, and "a new drawing or an edit" would pull the drawer toward a new drawing),
// every other board's, and the turn that starts the model, keeps "a new drawing or an edit"
func TestPromptRequestLineBranchesOnModelBoards(t *testing.T) {
	const orLine = "as a new drawing or as an edit"
	in := turnInput{Request: true, Question: "Add the cache.", AgentTitle: agentName}

	in.Scene = mustScene(t, modelSceneFile, nil)
	model := turnPrompt(in)
	if !strings.Contains(model, modelRequestLine) || strings.Contains(model, agentRequestLine) || strings.Contains(model, orLine) ||
		!strings.Contains(model, "as an edit of the model frame") || !strings.Contains(model, "Never flag it as a question.") {
		t.Errorf("a model board's request says to edit the model, and not the ordinary line:\n%s", model)
	}
	if !strings.HasSuffix(model, "\n"+modelRequestLine+"\n") {
		t.Errorf("the request line closes the turn:\n%s", model)
	}

	for name, scene := range map[string]Scene{
		"no frame": mustScene(t, sceneFile, nil), "drawings": mustScene(t, framedSceneFile, nil), "empty": {},
	} {
		in.Scene = scene
		ordinary := turnPrompt(in)
		if !strings.Contains(ordinary, orLine) || !strings.HasSuffix(ordinary, "\n"+agentRequestLine+"\n") ||
			strings.Contains(ordinary, modelRequestLine) {
			t.Errorf("%s: an ordinary board's request keeps its line:\n%s", name, ordinary)
		}
	}

	// the person's ask never carries a request line
	ask := turnPrompt(turnInput{Scene: mustScene(t, modelSceneFile, nil), Question: "Add the cache."})
	if strings.Contains(ask, modelRequestLine) || strings.Contains(ask, agentRequestLine) {
		t.Errorf("an ask is no agent request:\n%s", ask)
	}
}

// The first --model request: the board has no model frame yet, and the turn is drawn as the one that starts it. The turn
// says so in place of requestDrawingLine and carries the assembly rule (no cap, connect, rearrange), and keeps the
// ordinary request line, whose "a new drawing or an edit" matches the start line. A board with no ModelTurn is unchanged.
func TestPromptModelTurnStartsTheModel(t *testing.T) {
	for name, scene := range map[string]Scene{
		"empty": {}, "no frame": mustScene(t, sceneFile, nil), "drawings": mustScene(t, framedSceneFile, nil),
	} {
		scene.ModelTurn = true
		in := turnInput{Scene: scene, Request: true, Question: "Draw the whole method.", AgentTitle: agentName, DrawingId: "f1"}
		p := turnPrompt(in)
		for _, want := range []string{
			modelStartLine, "This request starts the board's model", "becomes the model frame every later turn assembles into",
			modelAssemblyRule, "no cap", "connect them to what is there", agentRequestLine, `"edit": true`, `"drawing"`,
		} {
			if !strings.Contains(p, want) {
				t.Errorf("%s: the turn that starts the model lacks %q:\n%s", name, want, p)
			}
		}
		if strings.Count(p, modelAssemblyRule) != 1 {
			t.Errorf("%s: the assembly rule is carried once:\n%s", name, p)
		}
		for _, not := range []string{requestDrawingLine, modelBoardHead, modelRequestLine, drawingInViewHead, noDrawingLine} {
			if strings.Contains(p, not) {
				t.Errorf("%s: the turn that starts the model must not say %q:\n%s", name, not, p)
			}
		}
		// the session's first prompt carries the rules and this turn: the start line and the rule once each, in the turn
		first := firstPrompt(firstInput{BoardName: "Method"}, in)
		if strings.Count(first, modelStartLine) != 1 || strings.Count(first, modelAssemblyRule) != 1 {
			t.Errorf("%s: the first prompt carries the start line and the assembly rule once:\n%s", name, first)
		}

		// without ModelTurn the same board's request is the ordinary one
		scene.ModelTurn = false
		in.Scene = scene
		plain := turnPrompt(in)
		if !strings.Contains(plain, requestDrawingLine) || strings.Contains(plain, modelStartLine) || strings.Contains(plain, modelAssemblyRule) {
			t.Errorf("%s: an ordinary request keeps requestDrawingLine and no model text:\n%s", name, plain)
		}
	}
}

// the assembly rule and the model frame are named only on a model board: an ordinary board's prompt, first or follow-up,
// asks for one short drawing and has no word of a model
func TestPromptOrdinaryBoardHasNoModelText(t *testing.T) {
	for name, scene := range map[string]Scene{
		"no frame": mustScene(t, sceneFile, nil), "drawings": mustScene(t, framedSceneFile, nil), "empty": {},
	} {
		for tname, in := range map[string]turnInput{
			"an ask":     {Scene: scene, DrawingId: "f1", Question: "Simpler."},
			"no drawing": {Scene: scene, Question: "Draw it."},
			"a request":  {Scene: scene, Request: true, Question: "Draw it.", Context: "facts"},
		} {
			follow, first := turnPrompt(in), firstPrompt(firstInput{BoardName: "Board talk"}, in)
			// the icon names are the table's own, and "model" is one of them: that word is no mention of a model board
			first = strings.ReplaceAll(first, iconNameList(), "")
			for _, p := range []string{follow, first} {
				for _, not := range []string{modelBoardHead, modelAssemblyRule, "no cap", "model"} {
					if strings.Contains(p, not) {
						t.Errorf("%s, %s: an ordinary board's prompt must not say %q:\n%s", name, tname, not, p)
					}
				}
			}
		}
	}
	// the one with no drawing in view still says so, and a request still says how it picks a drawing
	if p := turnPrompt(turnInput{Scene: mustScene(t, framedSceneFile, nil), Question: "q"}); !strings.Contains(p, noDrawingLine) {
		t.Errorf("an ordinary board with nothing in view says so:\n%s", p)
	}
}

// a locked shape is off limits on every board: the rules tell the drawer so, and the scene shows which shapes are locked
func TestPromptLockedShapes(t *testing.T) {
	for name, scene := range map[string]Scene{"ordinary": mustScene(t, sceneFile, nil), "model": mustScene(t, modelSceneFile, nil)} {
		first := firstPrompt(firstInput{BoardName: "Board talk"}, turnInput{Scene: scene, Question: "Draw it."})
		for _, want := range []string{`"locked":true`, "never update or remove it"} {
			if !strings.Contains(first, want) {
				t.Errorf("%s board: the rules lack %q", name, want)
			}
		}
	}
	if p := turnPrompt(turnInput{Scene: mustScene(t, modelSceneFile, nil), DrawingId: "m1", Question: "q"}); !strings.Contains(p, `"id":"keep","type":"ellipse"`) ||
		!strings.Contains(p, `"locked":true`) {
		t.Errorf("the turn shows the locked shape's line:\n%s", p)
	}
}

// the first prompt names every icon the table holds, sorted and comma-separated, and the placeholder is gone
func TestPromptIconsListTheTable(t *testing.T) {
	first := firstPrompt(firstInput{BoardName: "Board talk"}, turnInput{Scene: Scene{}, Question: "Draw it."})
	if strings.Contains(first, "[ICONS]") {
		t.Errorf("the first prompt keeps a literal [ICONS]")
	}
	names := iconNames()
	list := strings.Join(names, ", ")
	if iconNameList() != list || strings.Count(first, list) != 1 {
		t.Errorf("the prompt must carry the table's names once, sorted and comma-separated:\n%s", first)
	}
	for _, name := range names {
		if !strings.Contains(first, name) {
			t.Errorf("the prompt lacks the icon %q", name)
		}
	}
	for _, want := range []string{"### Icons", `"type":"icon"`, `"icon":"`, "`parts`", "few main boxes"} {
		if !strings.Contains(first, want) {
			t.Errorf("the Icons part lacks %q", want)
		}
	}
	// a placeholder inside the material stays literal: one replacer pass
	lit := firstPrompt(firstInput{BoardName: "[ICONS]"}, turnInput{Question: "and [ICONS]?"})
	if strings.Count(lit, "[ICONS]") != 2 {
		t.Errorf("a placeholder in the material must stay literal:\n%s", lit)
	}
	// a follow-up carries the turn alone: no list of names
	if strings.Contains(turnPrompt(turnInput{Scene: Scene{}, Question: "q"}), names[0]+", "+names[1]) {
		t.Errorf("a follow-up must not repeat the names")
	}
}

// the example replies that carry an icon are the format the checker parses: each must be a usable answer, and the name in
// each must be one the table holds (an unknown name would be accepted, and drawn as a box)
func TestPromptIconExamples(t *testing.T) {
	prompt := firstPrompt(firstInput{BoardName: "b"}, turnInput{Question: "q"})
	var adds, graphs int
	for _, line := range strings.Split(prompt, "\n") {
		if !strings.HasPrefix(line, "{") || (!strings.Contains(line, `"type":"icon"`) && !strings.Contains(line, `"icon":`)) {
			continue
		}
		a, err := ParseAnswer(line, checkScene, "f1", false)
		if err != nil {
			t.Errorf("example reply is not a usable answer: %v\n%s", err, line)
			continue
		}
		if a.Add != "" {
			var shapes []map[string]any
			if err := json.Unmarshal([]byte(a.Add), &shapes); err != nil {
				t.Fatal(err)
			}
			holders := 0
			for _, s := range shapes {
				if cd, ok := s["customData"].(map[string]any); ok && iconTable()[cd["icon"].(string)].Elements != nil {
					holders++
				}
			}
			if holders == 0 || holders < strings.Count(line, `"type":"icon"`) {
				t.Errorf("an add example draws %d icons of the %d it names (an unknown name?):\n%s", holders, strings.Count(line, `"type":"icon"`), line)
			}
			adds++
		}
		if a.Graph != "" {
			nodes, _ := graphOf(t, a)
			icons, expanded := 0, 0
			for _, n := range nodes {
				if hasKey(n, "icon") || hasKey(n, "iconElements") {
					icons++
				}
				if hasKey(n, "iconElements") {
					expanded++
				}
			}
			if expanded == 0 || icons != expanded || icons == len(nodes) {
				t.Errorf("a graph example gives an icon to some nodes (%d of %d, %d known), never all:\n%s", icons, len(nodes), expanded, line)
			}
			graphs++
		}
	}
	if adds == 0 || graphs == 0 {
		t.Errorf("the prompt needs an icon example in add and in a graph, found %d and %d", adds, graphs)
	}
}

// isGridExample is whether a line of the prompt is an example reply that carries a lane board, a table, an answer box, a
// style key, a card's kind or the remove of a table: the replies that exist for the three entries and the style key.
func isGridExample(line string) bool {
	if !strings.HasPrefix(line, `{"title":`) {
		return false
	}
	for _, mark := range []string{`"type":"lanes"`, `"type":"table"`, `"type":"answer"`, `"style":"`, `"kind":"`, `"remove":["t"]`} {
		if strings.Contains(line, mark) {
			return true
		}
	}
	return false
}

// promptBoard is the board the prompt's lines come from: scene_test.go's grid board (a lane board, a table and two answer
// boxes) with every part in the clean drawing f1, where a replace or a remove of the table can reach it.
func promptBoard() string {
	frame := `{"id":"f1","type":"frame","x":-20,"y":-20,"width":600,"height":340,"name":"Status","customData":{"arcStyle":"clean"}}`
	inFrame := func(els []string) []string {
		out := make([]string, len(els))
		for i, e := range els {
			out[i] = strings.TrimSuffix(e, "}") + `,"frameId":"f1"}`
		}
		return out
	}
	return gridScene([]string{frame}, laneBoardEls(), inFrame(tableEls()),
		inFrame(answerEls("a1", 0, 560, "How many runs a day?", "A number", "", "A number")))
}

// the example replies that carry a lane board, a table, an answer box or the style key are the format the checker parses:
// each must be a usable answer on the board it is written for (a new drawing on any board; an edit on promptBoard, whose
// lines the prompt shows), and the prompt shows each entry, a card's kind, a replace, a remove and the style key at least
// once. The lines the prompt shows for a lane board, a table and an answer box are the ones SceneSummary writes.
func TestPromptGridExamples(t *testing.T) {
	prompt := firstPrompt(firstInput{BoardName: "b"}, turnInput{Question: "q"})
	onBoard := mustScene(t, promptBoard(), nil)
	done, _ := boardkind.Fill("done")

	// the lines the prompt shows are the lines SceneSummary writes for this board
	for _, id := range []string{"s", "t", "a1"} {
		line := lineOf(onBoard, id)
		if line == "" || !strings.Contains(prompt, line) {
			t.Errorf("the prompt does not show the board's own line of %q:\n%s", id, line)
		}
	}

	seen := map[string]int{}
	for line := range strings.SplitSeq(prompt, "\n") {
		if !isGridExample(line) {
			continue
		}
		scene, drawing := checkScene, ""
		if strings.Contains(line, `"edit":true`) {
			scene, drawing = onBoard, "f1"
		}
		a, err := ParseAnswer(line, scene, drawing, false)
		if err != nil {
			t.Errorf("example reply is not a usable answer: %v\n%s", err, line)
			continue
		}
		if strings.Contains(line, `"style":"clean"`) {
			seen["style"]++
			if a.Style != "clean" {
				t.Errorf("an example that asks for a clean drawing carries style %q:\n%s", a.Style, line)
			}
		}
		for _, typ := range []string{"lanes", "table", "answer"} {
			if !strings.Contains(a.Add, `"type":"`+typ+`"`) {
				continue
			}
			seen[typ]++
			if !a.Edit && a.Style != "clean" {
				t.Errorf("a new %s example must ask for the clean look:\n%s", typ, line)
			}
			if a.Edit { // an edit sends it again by its id: the old one's shapes go, none is counted as removed, and the place is the old one's
				seen["replace"]++
				old := onBoard.Grids["t"]
				if a.Removed != 0 || len(a.Remove) != len(old.Members) || !strings.Contains(a.Add, fmt.Sprintf(`"x":%v,"y":%v`, old.X, old.Y)) {
					t.Errorf("a replace example removes %d (counted %d) and must keep the old place %v,%v:\n%s", len(a.Remove), a.Removed, old.X, old.Y, line)
				}
			}
		}
		if strings.Contains(a.Add, `"fill":"`+done+`"`) {
			seen["fill"]++ // Go gave a card or a table fill its kind's hex
		}
		if strings.Contains(a.Update, `"kind":"done","backgroundColor":"`+done+`"`) {
			seen["kind"]++
		}
		if len(a.Remove) > 0 && a.Add == "" && a.Update == "" {
			seen["remove"]++
			if len(a.Remove) != len(onBoard.Grids["t"].Members) || a.Removed != 1 {
				t.Errorf("removing a grid by its id removes every member (%d of %d):\n%s", len(a.Remove), len(onBoard.Grids["t"].Members), line)
			}
		}
	}
	for _, key := range []string{"lanes", "table", "answer", "style", "fill", "kind", "replace", "remove"} {
		if seen[key] == 0 {
			t.Errorf("the prompt needs an example reply for %q, found none", key)
		}
	}
}

// the first prompt states the style rules: the look is a key of the reply, a report starts with one line, at most four color
// meanings are named in words, the gaps are 24, 64 and 144, a comparison is a table; the lane board, the table and the answer
// box count as one entry each and lift the size rule, which the hand-drawn rules keep. A follow-up carries none of it.
func TestPromptStyleRules(t *testing.T) {
	first := strings.Join(strings.Fields(firstPrompt(firstInput{BoardName: "b"}, turnInput{Question: "q"})), " ")
	for _, want := range []string{
		"### Clean drawings", "### Lane boards, tables and answer boxes",
		"- `style`: `\"clean\"` or `\"hand-drawn\"`", "any other value is refused", "carries `\"style\":\"clean\"`",
		"It starts with one line: a `text` at the top of the drawing",
		"At most four color meanings in one drawing, each named in words",
		"24 between neighbours, 64 where an arrow runs between two shapes, 144 where that arrow carries a label",
		"A point-by-point comparison is a table, never a grid of boxes.",
		"One strong fill, on what matters most.",
		"name a kind, never a color",
		"a lane board, a table or an answer box counts as one",
		"A lane board or a table is the one exception",
		"`wsh board set-text`, which you never run",
		// the hand-drawn rules stay as they were
		"keep every drawing short: one idea, a handful of boxes, a few words per box",
		"At most 200 entries across `add`, `update` and `remove`",
	} {
		if strings.Count(first, want) != 1 {
			t.Errorf("the first prompt must carry %q once, found %d", want, strings.Count(first, want))
		}
	}
	for _, typ := range []string{"lanes", "table", "answer"} {
		if !strings.Contains(first, "`"+typ+"`") {
			t.Errorf("the add vocabulary lacks the type %q", typ)
		}
	}
	follow := strings.Join(strings.Fields(turnPrompt(turnInput{Scene: mustScene(t, gridBoard(), nil), Question: "q"})), " ")
	for _, not := range []string{"Clean drawings", "At most four color meanings", "A point-by-point comparison"} {
		if strings.Contains(follow, not) {
			t.Errorf("a follow-up must carry the turn alone, found %q", not)
		}
	}
}

// what the agent said since the drawer last read it: a section only when there is something to hand over
func TestPromptAgentTurns(t *testing.T) {
	scene := mustScene(t, sceneFile, nil)
	plain := turnInput{Scene: scene, Question: "Draw what we just discussed."}
	withAgent := plain
	withAgent.AgentTitle, withAgent.AgentTurns = agentName, "Agent: the retry loop backs off twice."
	if p := turnPrompt(withAgent); !strings.Contains(p, withAgent.AgentTurns) || !strings.Contains(p, withAgent.AgentTitle) {
		t.Errorf("the turn lacks the agent's turns:\n%s", p)
	}
	silent := plain
	silent.AgentTitle = agentName
	if turnPrompt(silent) != turnPrompt(plain) {
		t.Errorf("an agent with nothing new must add nothing:\n%s", turnPrompt(silent))
	}
}
