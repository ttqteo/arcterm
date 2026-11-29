// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// boardSetTextTries is how many times a save that lost to another writer reads the board again and retries
const boardSetTextTries = 3

const boardSetTextLong = `Set the text of shapes on a board, by the ids "wsh board shapes board:<id>" lists, with no drawer and no model
call: a typo fix or a relabel of a few boxes. Pass one or more <shape-id> "<text>" pairs. The id of a box sets the
label inside it, the id of a drawing ("[drawing]" in the list) sets its title.

Only the text changes: every shape keeps its place, size, color, arrows and links, and every other shape stays as it is.
An id the board does not list changes nothing: the command names it and exits 1.

The board's file is written directly, so the text is not wrapped again to its box, and a board open beside a Chat
shows the new text once it is opened again (an edit on the open board before then saves over it). For a change that
needs the drawing laid out again, use "wsh board draw --ask".

  wsh board set-text --board board:4e0f9655 rect0001 "Retry path" text0002 "Done"`

var boardSetTextCmd = &cobra.Command{
	Use:   `set-text --board board:<id> <shape-id> "<text>" [<shape-id> "<text>" ...]`,
	Short: "set the text of shapes by the ids `wsh board shapes` lists, with no drawer and no model call",
	Long:  boardSetTextLong,
	PreRunE: func(cmd *cobra.Command, args []string) error {
		board, _ := cmd.Flags().GetString("board")
		if _, _, err := boardSetTextArgs(board, args); err != nil {
			return err
		}
		return preRunSetupRpcClient(cmd, args)
	},
	RunE: boardSetTextRun,
}

func init() {
	boardSetTextCmd.Flags().String("board", "", "the board as board:<id>, as Chat's @ picker writes it (or pass it as the first argument)")
	boardCmd.AddCommand(boardSetTextCmd)
}

func boardSetTextRun(cmd *cobra.Command, args []string) error {
	board, _ := cmd.Flags().GetString("board")
	board, edits, err := boardSetTextArgs(board, args)
	if err != nil {
		return err
	}
	ref, err := boardByRef(board)
	if err != nil {
		return err
	}
	for range boardSetTextTries {
		read, err := wshclient.BoardReadCommand(RpcClient, ref, nil)
		if err != nil {
			return err
		}
		if read.Info.LoadError != "" {
			return fmt.Errorf("the board's file won't open: %s", read.Info.LoadError)
		}
		data, err := boardSetTexts(read.Data, edits, time.Now().UnixMilli())
		if err != nil {
			return fmt.Errorf("%w; nothing changed (wsh board shapes board:%s lists its shapes)", err, ref.BoardId)
		}
		saved, err := wshclient.BoardSaveCommand(RpcClient, wshrpc.CommandBoardSaveData{
			Project: ref.Project, BoardId: ref.BoardId, Data: data, BaseRev: read.Rev,
		}, nil)
		if err != nil {
			return err
		}
		if saved.Conflict {
			continue
		}
		for _, e := range edits {
			fmt.Printf("Set text on shape %s\n", e.id)
		}
		if len(edits) > 1 {
			fmt.Printf("Set text on %d shapes.\n", len(edits))
		}
		return nil
	}
	return fmt.Errorf("the board changed under %d saves in a row; nothing changed", boardSetTextTries)
}

type boardTextEdit struct{ id, text string }

// boardSetTextArgs reads the board (--board, else a first argument board:<id>) and the <shape-id> "<text>" pairs
func boardSetTextArgs(board string, args []string) (string, []boardTextEdit, error) {
	if board == "" && len(args) > 0 {
		if _, ok := boardRefID(args[0]); ok {
			board, args = args[0], args[1:]
		}
	}
	if strings.TrimSpace(board) == "" {
		return "", nil, errors.New("pass the board with --board board:<id>")
	}
	if len(args) == 0 || len(args)%2 != 0 {
		return "", nil, errors.New(`pass <shape-id> "<text>" pairs, the ids as wsh board shapes lists them`)
	}
	seen := map[string]bool{}
	var edits []boardTextEdit
	for i := 0; i < len(args); i += 2 {
		id, text := strings.TrimSpace(args[i]), args[i+1]
		if id == "" {
			return "", nil, errors.New("a shape id is empty")
		}
		if strings.TrimSpace(text) == "" {
			return "", nil, fmt.Errorf("the text for shape %s is empty", id)
		}
		if seen[id] {
			return "", nil, fmt.Errorf("shape %s is given twice", id)
		}
		seen[id] = true
		edits = append(edits, boardTextEdit{id, text})
	}
	return board, edits, nil
}

// boardSetTexts is the board file with each edit's text set on the shape its id names: the whole id or a prefix of
// one (wsh board shapes lists ids cut short), matched against the shapes that list holds. A label's text element gets
// text and originalText, a drawing's frame its name; either gets its version bumped and updated set to now. Every other
// element, and every other key, is left as the file has it, in its order (the arc record stays the first key). An id
// that names no shape, or more than one, is an error and nothing is written.
func boardSetTexts(data string, edits []boardTextEdit, now int64) (string, error) {
	_, rows, err := boardShapeRows(data)
	if err != nil {
		return "", err
	}
	byElem := map[string]boardTextEdit{}
	frames := map[string]bool{}
	var missing, ambiguous []string
	for _, e := range edits {
		row, n := boardShapeRowFor(rows, e.id)
		switch {
		case n == 0:
			missing = append(missing, e.id)
		case n > 1:
			ambiguous = append(ambiguous, e.id)
		default:
			if _, dup := byElem[row.elem]; dup {
				return "", fmt.Errorf("two ids name the shape %s", row.id)
			}
			byElem[row.elem] = e
			frames[row.elem] = row.frame
		}
	}
	if len(missing) > 0 {
		return "", fmt.Errorf("the board has no shape %s", strings.Join(missing, ", "))
	}
	if len(ambiguous) > 0 {
		return "", fmt.Errorf("the id %s names more than one shape: give more of it", strings.Join(ambiguous, ", "))
	}

	top, err := decodeJSONObject([]byte(data))
	if err != nil {
		return "", err
	}
	var elements []json.RawMessage
	at := -1
	for i, f := range top {
		if f.key == "elements" {
			at = i
			if err := json.Unmarshal(f.val, &elements); err != nil {
				return "", errors.New("the board file does not read as a board")
			}
		}
	}
	for i, raw := range elements {
		var head struct {
			ID        string `json:"id"`
			IsDeleted bool   `json:"isDeleted"`
		}
		if err := json.Unmarshal(raw, &head); err != nil {
			return "", errors.New("the board file does not read as a board")
		}
		e, ok := byElem[head.ID]
		if !ok || head.IsDeleted {
			continue
		}
		el, err := decodeJSONObject(raw)
		if err != nil {
			return "", err
		}
		if frames[head.ID] {
			el = setJSONField(el, "name", e.text)
		} else {
			el = setJSONField(el, "text", e.text)
			el = setJSONField(el, "originalText", e.text)
		}
		var version float64
		if v := jsonField(el, "version"); v != nil && json.Unmarshal(v, &version) == nil {
			el = setJSONField(el, "version", int64(version)+1)
		}
		el = setJSONField(el, "updated", now)
		elements[i] = encodeJSONObject(el)
	}
	if at >= 0 {
		top[at].val = encodeJSONArray(elements)
	}
	var out bytes.Buffer
	if err := json.Indent(&out, encodeJSONObject(top), "", "  "); err != nil {
		return "", err
	}
	return out.String(), nil
}

// boardShapeRowFor is the row an id names, the whole id or a prefix, and how many rows it names (a row listed twice
// counts once)
func boardShapeRowFor(rows []boardShapeRow, id string) (boardShapeRow, int) {
	var found boardShapeRow
	n := 0
	for _, r := range rows {
		if r.id == id {
			return r, 1
		}
		if strings.HasPrefix(r.id, id) && (n == 0 || r.id != found.id) {
			found = r
			n++
		}
	}
	return found, n
}

// a JSON object's fields in the order the text has them, so a rewrite keeps that order
type jsonKeyVal struct {
	key string
	val json.RawMessage
}

func decodeJSONObject(data []byte) ([]jsonKeyVal, error) {
	bad := errors.New("the board file does not read as a board")
	dec := json.NewDecoder(bytes.NewReader(data))
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		return nil, bad
	}
	var fields []jsonKeyVal
	for dec.More() {
		t, err := dec.Token()
		key, ok := t.(string)
		if err != nil || !ok {
			return nil, bad
		}
		var val json.RawMessage
		if err := dec.Decode(&val); err != nil {
			return nil, bad
		}
		fields = append(fields, jsonKeyVal{key, val})
	}
	return fields, nil
}

func jsonField(fields []jsonKeyVal, key string) json.RawMessage {
	for _, f := range fields {
		if f.key == key {
			return f.val
		}
	}
	return nil
}

// setJSONField sets key to v where the object has it, else adds it at the end
func setJSONField(fields []jsonKeyVal, key string, v any) []jsonKeyVal {
	val := marshalJSONText(v)
	for i := range fields {
		if fields[i].key == key {
			fields[i].val = val
			return fields
		}
	}
	return append(fields, jsonKeyVal{key, val})
}

// marshalJSONText is v as JSON, with < > & kept as written (the board's text, not HTML)
func marshalJSONText(v any) json.RawMessage {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v) // a string or a number: it always encodes
	return bytes.TrimRight(b.Bytes(), "\n")
}

func encodeJSONObject(fields []jsonKeyVal) json.RawMessage {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, f := range fields {
		if i > 0 {
			b.WriteByte(',')
		}
		b.Write(marshalJSONText(f.key))
		b.WriteByte(':')
		b.Write(f.val)
	}
	b.WriteByte('}')
	return b.Bytes()
}

func encodeJSONArray(items []json.RawMessage) json.RawMessage {
	var b bytes.Buffer
	b.WriteByte('[')
	for i, item := range items {
		if i > 0 {
			b.WriteByte(',')
		}
		b.Write(item)
	}
	b.WriteByte(']')
	return b.Bytes()
}
