package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sync"
)

var (
	errFolderPickerUnsupported = errors.New("このOSではフォルダ選択ダイアログに対応していません")
	folderPickerMu             sync.Mutex
)

type pickFolderRequest struct {
	InitialPath string `json:"initialPath"`
}

type pickFolderResponse struct {
	Path      string `json:"path,omitempty"`
	Cancelled bool   `json:"cancelled"`
	Error     string `json:"error,omitempty"`
}

func resolveInitialFolderPath(raw string) string {
	cleaned := cleanCoeiroinkPath(raw)
	if cleaned == "" {
		return ""
	}
	info, err := os.Stat(cleaned)
	if err != nil {
		return ""
	}
	if info.IsDir() {
		return cleaned
	}
	dir := filepath.Dir(cleaned)
	if dirInfo, err := os.Stat(dir); err == nil && dirInfo.IsDir() {
		return dir
	}
	return ""
}

func handlePickFolder(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, pickFolderResponse{Error: "POSTメソッドでリクエストしてください"})
		return
	}
	if !isLoopbackRequest(r) {
		writeJSON(w, http.StatusForbidden, pickFolderResponse{Error: "サーバーPCからのみフォルダ選択を開けます"})
		return
	}
	if !folderPickerSupported() {
		writeJSON(w, http.StatusNotImplemented, pickFolderResponse{Error: errFolderPickerUnsupported.Error()})
		return
	}
	if !folderPickerMu.TryLock() {
		writeJSON(w, http.StatusConflict, pickFolderResponse{Error: "すでにフォルダ選択ダイアログが開いています"})
		return
	}
	defer folderPickerMu.Unlock()

	var req pickFolderRequest
	if r.Body != nil {
		body, err := io.ReadAll(io.LimitReader(r.Body, 4096))
		if err == nil && len(body) > 0 {
			_ = json.Unmarshal(body, &req)
		}
	}

	selected, cancelled, err := pickFolderNative(resolveInitialFolderPath(req.InitialPath))
	if err != nil {
		if errors.Is(err, errFolderPickerUnsupported) {
			writeJSON(w, http.StatusNotImplemented, pickFolderResponse{Error: err.Error()})
			return
		}
		writeJSON(w, http.StatusInternalServerError, pickFolderResponse{Error: err.Error()})
		return
	}
	if cancelled {
		writeJSON(w, http.StatusOK, pickFolderResponse{Cancelled: true})
		return
	}
	writeJSON(w, http.StatusOK, pickFolderResponse{Path: selected, Cancelled: false})
}
