// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"strings"
)

const settingsKey = "autoMemoryDirectory"

// SetAutoMemoryDirectory inserts or replaces the top-level autoMemoryDirectory key of a Claude Code
// settings file, leaving every other byte as it was. It creates the file when it's missing.
func SetAutoMemoryDirectory(path, value string) error {
	data, err := settingsEdit(path, value)
	if err != nil {
		return err
	}
	return WriteAtomic(path, data)
}

// settingsEdit returns the settings file's bytes with the key set, without writing them, so apply
// can back the file up first.
func settingsEdit(path, value string) ([]byte, error) {
	tf, err := ReadText(path)
	if err != nil {
		return nil, err
	}
	quoted := settingsQuote(value)
	if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
		tf.Lines = []string{"{", "  " + member(settingsKey, []byte(quoted)), "}"}
		return tf.Bytes(), nil
	}
	bom := tf.BOM
	tf.BOM = false
	out, err := SetMember(tf.Bytes(), settingsKey, []byte(quoted), tf.EOL)
	if err != nil {
		return nil, fmt.Errorf("setting %s in %s: %w", settingsKey, path, err)
	}
	edited := parseText(out)
	edited.BOM = bom
	return edited.Bytes(), nil
}

// jsonMember is one member of a JSON object, as byte offsets into its source: keyStart at the key's
// opening quote, valueStart and valueEnd around the value.
type jsonMember struct {
	key                            string
	keyStart, valueStart, valueEnd int
}

// jsonObject is the layout of a JSON object's source: open just past its "{", closeEnd just past its "}".
type jsonObject struct {
	members        []jsonMember
	open, closeEnd int
}

// scanObject maps src, which must be one JSON object, by byte offsets, so an edit can splice it rather
// than re-encode it, which would reorder keys and lose the file's formatting.
func scanObject(src []byte) (jsonObject, error) {
	var obj map[string]json.RawMessage
	if err := json.Unmarshal(src, &obj); err != nil {
		return jsonObject{}, fmt.Errorf("not a JSON object: %w", err)
	}
	if obj == nil {
		return jsonObject{}, errors.New("not a JSON object: null")
	}
	dec := json.NewDecoder(bytes.NewReader(src))
	if _, err := dec.Token(); err != nil {
		return jsonObject{}, err
	}
	out := jsonObject{open: int(dec.InputOffset())}
	prevEnd := out.open
	for dec.More() {
		keyStart := skipSpace(src, prevEnd, " \t\r\n,")
		tok, err := dec.Token()
		if err != nil {
			return jsonObject{}, err
		}
		valueStart := skipSpace(src, int(dec.InputOffset()), " \t\r\n:")
		var raw json.RawMessage
		if err := dec.Decode(&raw); err != nil {
			return jsonObject{}, err
		}
		prevEnd = int(dec.InputOffset())
		key, _ := tok.(string)
		out.members = append(out.members, jsonMember{key, keyStart, valueStart, prevEnd})
	}
	if _, err := dec.Token(); err != nil {
		return jsonObject{}, err
	}
	out.closeEnd = int(dec.InputOffset())
	return out, nil
}

func skipSpace(src []byte, pos int, cutset string) int {
	return pos + len(src[pos:]) - len(bytes.TrimLeft(src[pos:], cutset))
}

// MemberValue returns the byte span of the top-level key's value in the JSON object src; found is false
// when the object has no such key.
func MemberValue(src []byte, key string) (start, end int, found bool, err error) {
	obj, err := scanObject(src)
	if err != nil {
		return 0, 0, false, err
	}
	for _, m := range obj.members {
		if m.key == key {
			return m.valueStart, m.valueEnd, true, nil
		}
	}
	return 0, 0, false, nil
}

// SetMember sets the top-level key of the JSON object src to value, which must be encoded JSON,
// replacing every member of that key or appending one, and keeps every other byte. eol ends the lines
// of an empty object that gains its first member.
func SetMember(src []byte, key string, value []byte, eol string) ([]byte, error) {
	obj, err := scanObject(src)
	if err != nil {
		return nil, err
	}
	out := append([]byte(nil), src...)
	replaced := false
	for i := len(obj.members) - 1; i >= 0; i-- {
		if m := obj.members[i]; m.key == key {
			out = append(out[:m.valueStart], append(append([]byte(nil), value...), out[m.valueEnd:]...)...)
			replaced = true
		}
	}
	if replaced {
		return out, nil
	}
	added := member(key, value)
	if len(obj.members) == 0 {
		out = append([]byte(nil), src[:obj.open-1]...)
		out = append(out, "{"+eol+"  "+added+eol+"}"...)
		return append(out, src[obj.closeEnd:]...), nil
	}
	// the new member follows the last one, spaced like the first member is from the brace
	last := obj.members[len(obj.members)-1].valueEnd
	out = append([]byte(nil), src[:last]...)
	out = append(out, ","...)
	out = append(out, src[obj.open:obj.members[0].keyStart]...)
	out = append(out, added...)
	return append(out, src[last:]...), nil
}

// RemoveMember drops every top-level member of key from the JSON object src, keeping the rest of its
// bytes; src comes back unchanged when it has none.
func RemoveMember(src []byte, key string) ([]byte, error) {
	out := src
	for {
		obj, err := scanObject(out)
		if err != nil {
			return nil, err
		}
		i := memberIndex(obj.members, key)
		if i < 0 {
			return out, nil
		}
		// the cut takes the comma that separated the member from its neighbor, so the rest stays valid
		var cutStart, cutEnd int
		switch {
		case len(obj.members) == 1:
			cutStart, cutEnd = obj.open, obj.closeEnd-1
		case i < len(obj.members)-1:
			cutStart, cutEnd = obj.members[i].keyStart, obj.members[i+1].keyStart
		default:
			cutStart, cutEnd = obj.members[i-1].valueEnd, obj.members[i].valueEnd
		}
		out = append(append([]byte(nil), out[:cutStart]...), out[cutEnd:]...)
	}
}

func memberIndex(members []jsonMember, key string) int {
	for i, m := range members {
		if m.key == key {
			return i
		}
	}
	return -1
}

func member(key string, value []byte) string {
	return settingsQuote(key) + ": " + string(value)
}

func settingsQuote(value string) string {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.Encode(value) // a string always encodes
	return strings.TrimSuffix(buf.String(), "\n")
}
