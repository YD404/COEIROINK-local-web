package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestResolveInitialFolderPath(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "COEIROINKv2.exe")
	if err := os.WriteFile(file, []byte("dummy"), 0644); err != nil {
		t.Fatal(err)
	}

	if got := resolveInitialFolderPath(dir); got != dir {
		t.Fatalf("got %q, want %q", got, dir)
	}
	if got := resolveInitialFolderPath(`"` + file + `"`); got != dir {
		t.Fatalf("got %q, want %q", got, dir)
	}
	if got := resolveInitialFolderPath(filepath.Join(dir, "missing")); got != "" {
		t.Fatalf("got %q, want empty", got)
	}
}

func TestHandlePickFolderAccessControl(t *testing.T) {
	// GETは405
	reqGet := httptest.NewRequest(http.MethodGet, "/api/pick_folder", nil)
	reqGet.RemoteAddr = "127.0.0.1:12345"
	wGet := httptest.NewRecorder()
	handlePickFolder(wGet, reqGet)
	if wGet.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405, got %d", wGet.Code)
	}

	// 別端末からのアクセスは403
	reqRemote := httptest.NewRequest(http.MethodPost, "/api/pick_folder", nil)
	reqRemote.RemoteAddr = "192.168.1.50:12345"
	wRemote := httptest.NewRecorder()
	handlePickFolder(wRemote, reqRemote)
	if wRemote.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", wRemote.Code)
	}

	// Linuxなど非対応OSでは501
	if runtime.GOOS != "windows" && runtime.GOOS != "darwin" {
		reqLocal := httptest.NewRequest(http.MethodPost, "/api/pick_folder", nil)
		reqLocal.RemoteAddr = "127.0.0.1:12345"
		wLocal := httptest.NewRecorder()
		handlePickFolder(wLocal, reqLocal)
		if wLocal.Code != http.StatusNotImplemented {
			t.Fatalf("expected 501, got %d: %s", wLocal.Code, wLocal.Body.String())
		}

		// /api/config の canPickFolder は false
		reqCfg := httptest.NewRequest(http.MethodGet, "/api/config", nil)
		reqCfg.RemoteAddr = "127.0.0.1:12345"
		wCfg := httptest.NewRecorder()
		handleGetConfig(wCfg, reqCfg)
		var cfg configResponse
		if err := json.Unmarshal(wCfg.Body.Bytes(), &cfg); err != nil {
			t.Fatal(err)
		}
		if cfg.CanPickFolder {
			t.Fatalf("expected canPickFolder=false on %s", runtime.GOOS)
		}
	}
}
