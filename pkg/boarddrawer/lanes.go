// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"encoding/json"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/boardkind"
)

// A lane board is an add entry the board lays out itself (boardgrid.ts) over text it measures: lanes of status cards, in
// a grid. Go never expands it. It checks the entry, trims it, gives each card with a kind that kind's fill and fills in the
// columns, and leaves it in add: the board places the shapes, and the lane board lives on in customData, which the drawer
// reads back as one line (scene.go).

const (
	typeLanes = "lanes"

	maxLanes       = 12  // lanes in one lane board
	maxLaneCards   = 40  // cards in one lane
	maxBoardCards  = 100 // cards in one lane board
	maxLaneColumns = 6   // lanes per grid row
	oneRowLanes    = 4   // a board of this many lanes or fewer is one row, unless it names columns
	lanesPerRow    = 3   // a longer board goes this many to a row
)

// laneCard is a card as the drawer writes it and as the board reads it back. Unknown keys of the drawer's card are not
// kept, so it can copy a card from the board's line. Fill is the kind's hex, which only Go writes.
type laneCard struct {
	Id     string `json:"id"`
	Title  string `json:"title"`
	Status string `json:"status,omitempty"`
	Detail string `json:"detail,omitempty"`
	Kind   string `json:"kind,omitempty"`
	Fill   string `json:"fill,omitempty"`
}

type laneSpec struct {
	Title string     `json:"title"`
	Cards []laneCard `json:"cards"`
}

type laneArrow struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Label string `json:"label,omitempty"`
}

// lanesEntry is a lane board as Go leaves it in add: every key set, in this order.
type lanesEntry struct {
	Type    string      `json:"type"`
	Id      string      `json:"id"`
	X       float64     `json:"x"`
	Y       float64     `json:"y"`
	Columns int         `json:"columns"`
	Lanes   []laneSpec  `json:"lanes"`
	Arrows  []laneArrow `json:"arrows,omitempty"`
}

// normalizeLanes checks a lane board entry and returns it normalized. prior is the lane board it replaces, whose place it
// keeps for a coordinate it does not give; nil when the entry replaces nothing, and then x and y are required.
func normalizeLanes(raw json.RawMessage, prior *Grid) (json.RawMessage, error) {
	var in struct {
		Id      string     `json:"id"`
		Columns *int       `json:"columns"`
		Lanes   []laneSpec `json:"lanes"`
		Arrows  []struct {
			From  string `json:"from"`
			To    string `json:"to"`
			Label string `json:"label"`
		} `json:"arrows"`
	}
	if json.Unmarshal(raw, &in) != nil {
		return nil, unusable("the lane board %q's fields have the wrong types", entryId(raw))
	}
	id := in.Id
	x, y, err := entryPlace(raw, id, "lane board", prior)
	if err != nil {
		return nil, err
	}
	out := lanesEntry{Type: typeLanes, Id: id, X: x, Y: y, Lanes: in.Lanes}
	if in.Columns != nil {
		if *in.Columns < 1 || *in.Columns > maxLaneColumns {
			return nil, unusable("the lane board %q has columns %d, not 1 to %d (lanes per row)", id, *in.Columns, maxLaneColumns)
		}
		out.Columns = *in.Columns
	}
	if n := len(in.Lanes); n < 1 || n > maxLanes {
		return nil, unusable("the lane board %q has %d lanes, not 1 to %d", id, n, maxLanes)
	}
	if out.Columns == 0 {
		out.Columns = lanesPerRow
		if len(in.Lanes) <= oneRowLanes {
			out.Columns = len(in.Lanes)
		}
	}
	cardIds := map[string]bool{}
	total := 0
	for i := range out.Lanes {
		lane := &out.Lanes[i]
		if lane.Title = strings.TrimSpace(lane.Title); lane.Title == "" {
			return nil, unusable("the lane board %q has lane %d with no title", id, i+1)
		}
		if len(lane.Cards) > maxLaneCards {
			return nil, unusable("the lane board %q's lane %q has %d cards, more than %d", id, lane.Title, len(lane.Cards), maxLaneCards)
		}
		if lane.Cards == nil {
			lane.Cards = []laneCard{}
		}
		total += len(lane.Cards)
		for j := range lane.Cards {
			card := &lane.Cards[j]
			card.Id, card.Title = strings.TrimSpace(card.Id), strings.TrimSpace(card.Title)
			card.Status, card.Detail, card.Kind = strings.TrimSpace(card.Status), strings.TrimSpace(card.Detail), strings.TrimSpace(card.Kind)
			card.Fill = ""
			switch {
			case card.Id == "":
				return nil, unusable("the lane board %q has a card with no id (lane %q)", id, lane.Title)
			case card.Title == "":
				return nil, unusable("the lane board %q has a card with no title (card %q in lane %q)", id, card.Id, lane.Title)
			case cardIds[card.Id]:
				return nil, unusable("the lane board %q uses the card id %q twice", id, card.Id)
			}
			cardIds[card.Id] = true
			if card.Kind != "" {
				fill, ok := boardkind.Fill(card.Kind)
				if !ok {
					return nil, unusable("the card %q of the lane board %q has kind %q, not one of %s", card.Id, id, card.Kind, kindList())
				}
				card.Fill = fill
			}
		}
	}
	if total > maxBoardCards {
		return nil, unusable("the lane board %q has %d cards in all, more than %d", id, total, maxBoardCards)
	}
	for _, a := range in.Arrows {
		from, to := strings.TrimSpace(a.From), strings.TrimSpace(a.To)
		switch {
		case from == "" || to == "":
			return nil, unusable("the lane board %q has an arrow with no from or to: name two cards by their ids", id)
		case !cardIds[from]:
			return nil, unusable("the lane board %q has an arrow from %q, which is no card of it", id, from)
		case !cardIds[to]:
			return nil, unusable("the lane board %q has an arrow to %q, which is no card of it", id, to)
		case from == to:
			return nil, unusable("the lane board %q has an arrow from %q to itself", id, from)
		}
		out.Arrows = append(out.Arrows, laneArrow{From: from, To: to, Label: strings.TrimSpace(a.Label)})
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, unusable("%s", err)
	}
	return b, nil
}

// kindList is the kinds a card or a fill may have, as the reasons name them.
func kindList() string {
	return strings.Join(boardkind.Kinds, ", ")
}

// entryId is the id of an add entry that failed to read, for the reason.
func entryId(raw json.RawMessage) string {
	var e struct {
		Id string `json:"id"`
	}
	_ = json.Unmarshal(raw, &e)
	return e.Id
}

// entryPlace is the top-left corner of a lane board or a table entry, or an answer box's (prior nil): x and y are required,
// except that a replace keeps the old place for a coordinate it does not give. noun names the entry in the reason.
func entryPlace(raw json.RawMessage, id, noun string, prior *Grid) (x, y float64, err error) {
	var p struct {
		X *float64 `json:"x"`
		Y *float64 `json:"y"`
	}
	if json.Unmarshal(raw, &p) != nil {
		return 0, 0, unusable("the %s %q's fields have the wrong types", noun, id)
	}
	switch {
	case prior != nil:
		x, y = prior.X, prior.Y
	case p.X == nil || p.Y == nil:
		return 0, 0, unusable("the %s %q has no x and y (its top-left corner)", noun, id)
	}
	if p.X != nil {
		x = *p.X
	}
	if p.Y != nil {
		y = *p.Y
	}
	return x, y, nil
}
