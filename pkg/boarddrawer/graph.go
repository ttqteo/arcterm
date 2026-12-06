// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"encoding/json"
	"strings"
)

// A graph is boxes and arrows the drawer names without placing them: nodes, labelled edges, a direction and optional
// groups. The board lays it out itself (frontend boardlayout.ts), over text measured in the face it shows in, so no
// label lands on another. Go checks its shape and carries it as JSON text; nothing of it is kept once it lands.

// graphDirections and graphShapes are a graph's vocabulary; an absent value means TB and rectangle.
var (
	graphDirections = map[string]bool{"TB": true, "LR": true, "BT": true, "RL": true}
	graphShapes     = map[string]bool{"rectangle": true, "ellipse": true, "diamond": true}
)

// A node's and an edge's style keys (strokeColor, backgroundColor, dashed) are not checked: the board drops one that is
// not of its type.
type graphNode struct {
	Id    string `json:"id"`
	Label string `json:"label"`
	Shape string `json:"shape"`
	Group string `json:"group"`
	Link  string `json:"link"`
}

type graphEdge struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Label string `json:"label"`
}

type graphGroup struct {
	Id    string `json:"id"`
	Label string `json:"label"`
}

type graphBody struct {
	Direction string       `json:"direction"`
	Nodes     []graphNode  `json:"nodes"`
	Edges     []graphEdge  `json:"edges"`
	Groups    []graphGroup `json:"groups"`
}

// parseGraph reads the reply's graph key: nil when it is absent or null.
func parseGraph(raw json.RawMessage) (*graphBody, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return nil, nil
	}
	var g graphBody
	if err := json.Unmarshal(raw, &g); err != nil {
		return nil, unusable("the reply's fields have the wrong types (graph: %v)", err)
	}
	return &g, nil
}

// shapes is how many shapes the graph adds: its nodes, edges and groups. A nil graph adds none.
func (g *graphBody) shapes() int {
	if g == nil {
		return 0
	}
	return len(g.Nodes) + len(g.Edges) + len(g.Groups)
}

// links is the link targets the graph's nodes set.
func (g *graphBody) links() []string {
	if g == nil {
		return nil
	}
	var out []string
	for _, n := range g.Nodes {
		if t := strings.TrimSpace(n.Link); t != "" {
			out = append(out, t)
		}
	}
	return out
}

// checkGraph checks a graph's own rules and returns the ids it claims (nodes and groups), which add may not reuse and
// an add arrow may bind. A self-loop is refused: the layout cannot give its label a place, and an arrow bound at both
// ends to one shape draws nothing useful.
func checkGraph(g *graphBody) (map[string]bool, error) {
	if g == nil {
		return nil, nil
	}
	if g.Direction != "" && !graphDirections[g.Direction] {
		return nil, unusable("the graph has direction %q, not one of TB, LR, BT, RL", g.Direction)
	}
	if len(g.Nodes) == 0 {
		return nil, unusable("the graph has no nodes")
	}
	ids := map[string]bool{}
	claim := func(id string) error {
		if ids[id] {
			return unusable("the id %q is used twice in the graph", id)
		}
		ids[id] = true
		return nil
	}
	groups := map[string]bool{}
	for i, grp := range g.Groups {
		if strings.TrimSpace(grp.Id) == "" {
			return nil, unusable("graph group %d has no id", i+1)
		}
		if strings.TrimSpace(grp.Label) == "" {
			return nil, unusable("graph group %q has no label", grp.Id)
		}
		if err := claim(grp.Id); err != nil {
			return nil, err
		}
		groups[grp.Id] = true
	}
	nodes := map[string]bool{}
	for i, n := range g.Nodes {
		if strings.TrimSpace(n.Id) == "" {
			return nil, unusable("graph node %d has no id", i+1)
		}
		if strings.TrimSpace(n.Label) == "" {
			return nil, unusable("graph node %d (%q) has no label", i+1, n.Id)
		}
		if err := claim(n.Id); err != nil {
			return nil, err
		}
		nodes[n.Id] = true
		if n.Shape != "" && !graphShapes[n.Shape] {
			return nil, unusable("graph node %q has shape %q, not one of rectangle, ellipse, diamond", n.Id, n.Shape)
		}
		if n.Group != "" && !groups[n.Group] {
			return nil, unusable("graph node %q is in group %q, which is not in groups", n.Id, n.Group)
		}
	}
	for i, e := range g.Edges {
		for _, end := range []string{e.From, e.To} {
			if !nodes[end] {
				return nil, unusable("graph edge %d names %q, which is not a node", i+1, end)
			}
		}
		if e.From == e.To {
			return nil, unusable("graph edge %d joins node %q to itself", i+1, e.From)
		}
	}
	return ids, nil
}

// redrawn is how many shapes an edit with a graph removes from the drawing it draws again: every shape in it, its frame
// not counted. It refuses to draw the model again (that would throw away every part assembled into it, so a model grows
// by add) and a drawing that holds a shape the person locked (a locked shape is never removed).
func redrawn(scene Scene, drawing string) (int, error) {
	if scene.Model != "" && drawing == scene.Model {
		return 0, unusable("a graph draws its drawing again, and %q is the board's model: add the new part to the model with add, or draw the graph as a new drawing", drawing)
	}
	n := 0
	for id, frame := range scene.FrameOf {
		if frame != drawing || id == drawing {
			continue
		}
		if scene.Locked[id] {
			return 0, unusable("a graph draws %q again, which holds %q, a shape the person locked: a locked shape is never removed", drawing, id)
		}
		n++
	}
	return n, nil
}
