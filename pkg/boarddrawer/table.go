// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"encoding/json"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/boardkind"
)

// A table is an add entry the board lays out itself (boardgrid.ts): columns sized to their widest measured text, a header
// row with a soft fill, a thin line between rows and a fill by kind on a cell or a row. Go never expands it: it checks the
// entry, trims it, gives each fill its kind's hex and leaves it in add.

const (
	typeTable = "table"

	maxTableColumns = 10
	maxTableRows    = 60
)

// tableFill is a filled cell (row and col, 1-based among the data rows) or a whole row (no col). Fill is the kind's hex,
// which only Go writes.
type tableFill struct {
	Row  int    `json:"row"`
	Col  int    `json:"col,omitempty"`
	Kind string `json:"kind"`
	Fill string `json:"fill"`
}

// tableEntry is a table as Go leaves it in add.
type tableEntry struct {
	Type    string      `json:"type"`
	Id      string      `json:"id"`
	X       float64     `json:"x"`
	Y       float64     `json:"y"`
	Columns []string    `json:"columns"`
	Rows    [][]string  `json:"rows"`
	Fills   []tableFill `json:"fills,omitempty"`
}

// normalizeTable checks a table entry and returns it normalized. prior is the table it replaces (see normalizeLanes).
func normalizeTable(raw json.RawMessage, prior *Grid) (json.RawMessage, error) {
	var in struct {
		Id      string            `json:"id"`
		Columns []json.RawMessage `json:"columns"`
		Rows    []json.RawMessage `json:"rows"`
		Fills   []struct {
			Row  *int   `json:"row"`
			Col  *int   `json:"col"`
			Kind string `json:"kind"`
		} `json:"fills"`
	}
	if json.Unmarshal(raw, &in) != nil {
		return nil, unusable("the table %q's fields have the wrong types", entryId(raw))
	}
	id := in.Id
	x, y, err := entryPlace(raw, id, "table", prior)
	if err != nil {
		return nil, err
	}
	if n := len(in.Columns); n < 1 || n > maxTableColumns {
		return nil, unusable("the table %q has %d columns, not 1 to %d", id, n, maxTableColumns)
	}
	out := tableEntry{Type: typeTable, Id: id, X: x, Y: y, Columns: make([]string, len(in.Columns))}
	for i, c := range in.Columns {
		var name string
		if json.Unmarshal(c, &name) != nil {
			return nil, unusable("the table %q's column %d is not a string", id, i+1)
		}
		if out.Columns[i] = strings.TrimSpace(name); out.Columns[i] == "" {
			return nil, unusable("the table %q has column %d with no name", id, i+1)
		}
	}
	if n := len(in.Rows); n < 1 || n > maxTableRows {
		return nil, unusable("the table %q has %d rows, not 1 to %d", id, n, maxTableRows)
	}
	out.Rows = make([][]string, len(in.Rows))
	for i, r := range in.Rows {
		var cells []json.RawMessage
		if json.Unmarshal(r, &cells) != nil {
			return nil, unusable("the table %q's row %d is not a list of strings", id, i+1)
		}
		if len(cells) != len(out.Columns) {
			return nil, unusable("the table %q's row %d has %d cells, but the table has %d columns: every row has one string per column (\"\" for an empty cell)",
				id, i+1, len(cells), len(out.Columns))
		}
		out.Rows[i] = make([]string, len(cells))
		for j, c := range cells {
			var cell string
			if json.Unmarshal(c, &cell) != nil {
				return nil, unusable("the table %q's row %d's cell %d is not a string", id, i+1, j+1)
			}
			out.Rows[i][j] = strings.TrimSpace(cell)
		}
	}
	for i, f := range in.Fills {
		switch {
		case f.Row == nil:
			return nil, unusable("the table %q's fill %d has no row (1-based among the data rows)", id, i+1)
		case *f.Row < 1 || *f.Row > len(out.Rows):
			return nil, unusable("the table %q's fill %d names row %d, not 1 to %d (the data rows, not the header)", id, i+1, *f.Row, len(out.Rows))
		case f.Col != nil && (*f.Col < 1 || *f.Col > len(out.Columns)):
			return nil, unusable("the table %q's fill %d names col %d, not 1 to %d (leave col out to fill the whole row)", id, i+1, *f.Col, len(out.Columns))
		}
		kind := strings.TrimSpace(f.Kind)
		hex, ok := boardkind.Fill(kind)
		if !ok {
			return nil, unusable("the table %q's fill %d has kind %q, not one of %s", id, i+1, kind, kindList())
		}
		fill := tableFill{Row: *f.Row, Kind: kind, Fill: hex}
		if f.Col != nil {
			fill.Col = *f.Col
		}
		out.Fills = append(out.Fills, fill)
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, unusable("%s", err)
	}
	return b, nil
}
