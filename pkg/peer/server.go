// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

// maxBody bounds a request body: a prompt, a tab id and a sender are far smaller.
const maxBody = 1 << 20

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
	mux.HandleFunc(PathStart, serveStart)
	mux.HandleFunc(PathFollow, serveFollow)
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

func wrongMethod(w http.ResponseWriter, allow string) {
	w.Header().Set("Allow", allow)
	writeJSON(w, http.StatusMethodNotAllowed, errBody("use "+allow))
}

// decodeBody reads a JSON request body into v; false means the answer is written.
func decodeBody(w http.ResponseWriter, r *http.Request, v any) bool {
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody)).Decode(v)
	if err == nil {
		return true
	}
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		writeJSON(w, http.StatusRequestEntityTooLarge, errBody("request body is over 1 MiB"))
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
	writeJSON(w, http.StatusOK, out)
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
