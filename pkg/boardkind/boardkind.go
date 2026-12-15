// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package boardkind is the one map from a status kind to a color on the arc board: the kind a lane-board card or a
// table's filled cell carries (`done`, `bad`, `active`, `waiting`) and the hex Go writes for it. The frontend never maps
// a kind to a color; it draws the `fill` or `backgroundColor` Go handed it.
//
// It is a leaf on purpose, standard library only: `wsh board set-text --kind` imports it, and `wsh` cannot import
// pkg/boarddrawer (that pulls in consult and agentobserve).
//
// Why these hex. Excalidraw's dark theme inverts the canvas (`invert(93%) hue-rotate(180deg)`). The pastels the thesis
// board used (#b2f2bb, #ffc9c9, #d0ebff) keep their text contrast under that filter but land within 1.1–1.5× of the dark
// ground, which read as dull and dark. One step stronger (Open Color 3–4, yellow 6) keeps the `#1e1e1e` text above 4.5:1
// in both themes and stands 1.9–2.7× off the dark ground:
//
//	kind      fill     text on it (light)   dark theme, after the filter     text there
//	done      #8ce99a  11.3:1               #01510d (1.9× the ground)        6.5:1
//	bad       #ffa8a8   9.1:1               #883d3d (2.5× the ground)        5.1:1
//	active    #74c0fc   8.5:1               #1b5c90 (2.7× the ground)        4.7:1
//	waiting   #fcc419  10.4:1               #754500 (2.3× the ground)        5.4:1
//
// A table's header fill (#dee2e6, soft on purpose) is not a kind and is drawn by the board's own layout. The numbers come
// from the CSS filter's matrices on sRGB; the hex are pinned by this package's test.
package boardkind

// Kinds is every kind there is, in the order the drawer's prompt and `wsh` list them.
var Kinds = []string{"done", "bad", "active", "waiting"}

var fills = map[string]string{
	"done":    "#8ce99a",
	"bad":     "#ffa8a8",
	"active":  "#74c0fc",
	"waiting": "#fcc419",
}

// Fill is the fill of a kind, as a lowercase #rrggbb. An unknown kind (any other text, or a different case) is not ok.
func Fill(kind string) (hex string, ok bool) {
	hex, ok = fills[kind]
	return hex, ok
}
