// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package services

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

// the real viewers read: only a 200 carrying {"viewers": N} is an answer
func TestViewersRead(t *testing.T) {
	cases := []struct {
		name   string
		status int
		body   string
		want   int
		wantOk bool
	}{
		{"two tabs", 200, `{"viewers": 2}`, 2, true},
		{"none", 200, `{"viewers": 0}`, 0, true},
		{"no count", 200, `{}`, 0, false},
		{"not json", 200, `<html>`, 0, false},
		{"not found", 404, `{"viewers": 3}`, 0, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(c.status)
				_, _ = w.Write([]byte(c.body))
			}))
			defer srv.Close()
			n, ok := viewers(context.Background(), srv.URL+"/api/viewers")
			if n != c.want || ok != c.wantOk {
				t.Errorf("viewers = (%d, %v), want (%d, %v)", n, ok, c.want, c.wantOk)
			}
		})
	}
	if _, ok := viewers(context.Background(), "http://127.0.0.1:1/api/viewers"); ok {
		t.Error("a closed port answered")
	}
}
