// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package storage

import (
	"encoding/json"
	"hash/fnv"
	"strconv"
)

// ItemsRev names a category's items as they are: any change to any item gives another rev.
func ItemsRev(items []StorageItem) string {
	b, err := json.Marshal(items)
	if err != nil {
		return ""
	}
	h := fnv.New64a()
	h.Write(b)
	return strconv.FormatUint(h.Sum64(), 36)
}

// WithItemsRevs is r with each category's ItemsRev set. Its Categories are a copy: a report already published never
// changes.
func WithItemsRevs(r StorageReport) StorageReport {
	if r.Categories == nil {
		return r
	}
	cats := make([]StorageCategoryReport, len(r.Categories))
	for i, c := range r.Categories {
		c.ItemsRev = ItemsRev(c.Items)
		cats[i] = c
	}
	r.Categories = cats
	return r
}
