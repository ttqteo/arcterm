// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

const (
	// maxBody bounds a request body: a prompt, a tab id and a sender are far smaller.
	maxBody = 1 << 20
	// MaxAttachBytes bounds a file sent for a prompt. maxAttachBody is that file as base64 (4/3 as big) in its JSON.
	MaxAttachBytes = 20 << 20
	maxAttachBody  = MaxAttachBytes/3*4 + 64<<10
)

// Handler serves the peer paths for machine, the name peers know this machine by. Every request must carry the
// owner's Tailscale-User-Login, which `tailscale serve` adds and a device logged in as someone else cannot forge.
//
// The listener it sits behind is bound to loopback, so a process on this machine could set that header itself, as it
// could on remote mode's listener; such a process can already drive arcterm through wsh.
func Handler(owner, machine string) http.Handler {
	verify := remotemode.TailnetVerify(owner)
	mux := http.NewServeMux()
	mux.HandleFunc(PathAgents, func(w http.ResponseWriter, r *http.Request) { serveAgents(w, r, machine) })
	mux.HandleFunc(PathRead, serveRead)
	mux.HandleFunc(PathSend, serveSend)
	mux.HandleFunc(PathAnswer, serveAnswer)
	mux.HandleFunc(PathFiles, serveFiles)
	mux.HandleFunc(PathPermit, servePermit)
	mux.HandleFunc(PathAct, serveAct)
	mux.HandleFunc(PathStart, serveStart)
	mux.HandleFunc(PathAttach, serveAttach)
	mux.HandleFunc(PathFollow, serveFollow)
	mux.Handle(PathPhone, http.StripPrefix(strings.TrimSuffix(PathPhone, "/"), remotemode.MachineAPI()))
	mux.HandleFunc(PathLive, func(w http.ResponseWriter, r *http.Request) { serveLive(w, r, machine) })
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := verify(r); err != nil {
			writeJSON(w, http.StatusForbidden, errBody(err.Error()))
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func errBody(msg string) map[string]string { return map[string]string{"error": msg} }

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

// writeZipped answers with v, gzipped for a caller that takes it (Go's http client does, and unzips it by itself): a big
// repository's file list is 1 MB of paths, seconds through a tailscale relay, and a tenth of that zipped.
func writeZipped(w http.ResponseWriter, r *http.Request, v any) {
	if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		writeJSON(w, http.StatusOK, v)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Encoding", "gzip")
	z := gzip.NewWriter(w)
	defer z.Close()
	json.NewEncoder(z).Encode(v)
}

func wrongMethod(w http.ResponseWriter, allow string) {
	w.Header().Set("Allow", allow)
	writeJSON(w, http.StatusMethodNotAllowed, errBody("use "+allow))
}

// decodeBody reads a JSON request body into v; false means the answer is written.
func decodeBody(w http.ResponseWriter, r *http.Request, v any) bool {
	return decodeBodyUpTo(w, r, maxBody, "request body is over 1 MiB", v)
}

// decodeBodyUpTo is decodeBody with its own limit, and the words for a body over it.
func decodeBodyUpTo(w http.ResponseWriter, r *http.Request, limit int64, over string, v any) bool {
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(v)
	if err == nil {
		return true
	}
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		writeJSON(w, http.StatusRequestEntityTooLarge, errBody(over))
	} else {
		writeJSON(w, http.StatusBadRequest, errBody("request body is not valid json: "+err.Error()))
	}
	return false
}

func serveAgents(w http.ResponseWriter, r *http.Request, machine string) {
	if r.Method != http.MethodGet {
		wrongMethod(w, http.MethodGet)
		return
	}
	if ListHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine's agent roster is not ready"))
		return
	}
	agents, err := ListHook(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errBody(err.Error()))
		return
	}
	writeJSON(w, http.StatusOK, ListResponse{Machine: machine, Agents: agents})
}

func serveRead(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		wrongMethod(w, http.MethodPost)
		return
	}
	var req ReadRequest
	if !decodeBody(w, r, &req) {
		return
	}
	if req.Tab == "" {
		writeJSON(w, http.StatusBadRequest, errBody("no tab named"))
		return
	}
	if ReadHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine's agent roster is not ready"))
		return
	}
	out, err := ReadHook(r.Context(), req.Tab, req.Messages)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errBody(err.Error()))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func serveSend(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		wrongMethod(w, http.MethodPost)
		return
	}
	var req SendRequest
	if !decodeBody(w, r, &req) {
		return
	}
	if req.Tab == "" {
		writeJSON(w, http.StatusBadRequest, errBody("no tab named"))
		return
	}
	if ReceiveHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine's agent roster is not ready"))
		return
	}
	out, err := ReceiveHook(r.Context(), req)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errBody(err.Error()))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func serveAnswer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		wrongMethod(w, http.MethodPost)
		return
	}
	var req AnswerRequest
	if !decodeBody(w, r, &req) {
		return
	}
	if req.Tab == "" || req.AskId == "" {
		writeJSON(w, http.StatusBadRequest, errBody("no tab or question named"))
		return
	}
	if AnswerHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine's agent roster is not ready"))
		return
	}
	if err := AnswerHook(r.Context(), req); err != nil {
		writeJSON(w, http.StatusBadRequest, errBody(err.Error()))
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

func serveFiles(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		wrongMethod(w, http.MethodPost)
		return
	}
	var req FilesRequest
	if !decodeBody(w, r, &req) {
		return
	}
	if req.Tab == "" {
		writeJSON(w, http.StatusBadRequest, errBody("no tab named"))
		return
	}
	if FilesHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine's agent roster is not ready"))
		return
	}
	out, err := FilesHook(r.Context(), req)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errBody(err.Error()))
		return
	}
	writeZipped(w, r, out)
}

func servePermit(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		wrongMethod(w, http.MethodPost)
		return
	}
	var req PermitRequest
	if !decodeBody(w, r, &req) {
		return
	}
	if req.Tab == "" || req.Id == "" {
		writeJSON(w, http.StatusBadRequest, errBody("no tab or request named"))
		return
	}
	if PermitHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine's agent roster is not ready"))
		return
	}
	if err := PermitHook(r.Context(), req); err != nil {
		writeJSON(w, http.StatusBadRequest, errBody(err.Error()))
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

func serveAct(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		wrongMethod(w, http.MethodPost)
		return
	}
	var req ActRequest
	if !decodeBody(w, r, &req) {
		return
	}
	if req.Tab == "" || req.Act == "" {
		writeJSON(w, http.StatusBadRequest, errBody("no tab or action named"))
		return
	}
	if ActHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine's agent roster is not ready"))
		return
	}
	// a caller that gives up must not leave an agent half woken or half closed
	out, err := ActHook(context.WithoutCancel(r.Context()), req)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errBody(err.Error()))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func serveAttach(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		wrongMethod(w, http.MethodPost)
		return
	}
	var req AttachRequest
	if !decodeBodyUpTo(w, r, maxAttachBody, ErrAttachTooBig.Error(), &req) {
		return
	}
	if req.Name == "" {
		writeJSON(w, http.StatusBadRequest, errBody("no file named"))
		return
	}
	if AttachHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine cannot take a file yet"))
		return
	}
	path, err := AttachHook(r.Context(), req)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errBody(err.Error()))
		return
	}
	writeJSON(w, http.StatusOK, AttachResponse{Path: path})
}

func serveStart(w http.ResponseWriter, r *http.Request) {
	if StartOptionsHook == nil || StartHook == nil {
		writeJSON(w, http.StatusServiceUnavailable, errBody("this machine cannot start an agent yet"))
		return
	}
	var out any
	var err error
	switch r.Method {
	case http.MethodGet:
		out, err = StartOptionsHook(r.Context())
	case http.MethodPost:
		var req StartRequest
		if !decodeBody(w, r, &req) {
			return
		}
		// a caller that gives up must not leave a half-made tab
		out, err = StartHook(context.WithoutCancel(r.Context()), req)
	default:
		wrongMethod(w, "GET, POST")
		return
	}
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errBody(err.Error()))
		return
	}
	writeJSON(w, http.StatusOK, out)
}
