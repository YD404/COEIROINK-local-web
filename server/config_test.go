package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestParsePortValue(t *testing.T) {
	tests := []struct {
		name    string
		raw     string
		want    string
		wantErr bool
	}{
		{name: "empty", raw: "", want: ""},
		{name: "null", raw: "null", want: ""},
		{name: "number", raw: "8080", want: "8080"},
		{name: "string", raw: `"9000"`, want: "9000"},
		{name: "string with spaces", raw: `" 8123 "`, want: "8123"},
		{name: "empty string", raw: `""`, want: ""},
		{name: "zero", raw: "0", wantErr: true},
		{name: "too large", raw: "70000", wantErr: true},
		{name: "float", raw: "8000.5", wantErr: true},
		{name: "non-numeric string", raw: `"abc"`, wantErr: true},
		{name: "bool", raw: "true", wantErr: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := parsePortValue(json.RawMessage(tc.raw))
			if tc.wantErr {
				if err == nil {
					t.Fatalf("expected error for %s, got nil (value=%q)", tc.raw, got)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error for %s: %v", tc.raw, err)
			}
			if got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestParseCoeiroinkURL(t *testing.T) {
	got, err := parseCoeiroinkURL(" http://127.0.0.1:50033/ ")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got != "http://127.0.0.1:50033" {
		t.Fatalf("got %q, want %q", got, "http://127.0.0.1:50033")
	}

	if _, err := parseCoeiroinkURL("127.0.0.1:50033"); err == nil {
		t.Fatal("expected error for URL without scheme")
	}
}

func TestCleanAndResolveCoeiroinkExecutable(t *testing.T) {
	if got := cleanCoeiroinkPath(`  "C:\COEIROINK\COEIROINKv2.exe"  `); got != `C:\COEIROINK\COEIROINKv2.exe` {
		t.Fatalf("got %q", got)
	}

	dir := t.TempDir()
	exe := filepath.Join(dir, "COEIROINKv2.exe")
	if err := os.WriteFile(exe, []byte("dummy"), 0644); err != nil {
		t.Fatal(err)
	}

	// ファイル直指定
	gotFile, err := resolveCoeiroinkExecutableForOS(`"`+exe+`"`, "windows")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if gotFile != exe {
		t.Fatalf("got %q, want %q", gotFile, exe)
	}

	// フォルダ指定
	gotDir, err := resolveCoeiroinkExecutableForOS(dir, "windows")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if gotDir != exe {
		t.Fatalf("got %q, want %q", gotDir, exe)
	}

	// 二重フォルダ構成でのフォルダ指定
	outerDir := t.TempDir()
	nestedDir := filepath.Join(outerDir, "COEIROINK_WIN_CPU")
	if err := os.MkdirAll(nestedDir, 0755); err != nil {
		t.Fatal(err)
	}
	nestedExe := filepath.Join(nestedDir, "COEIROINKv2.exe")
	if err := os.WriteFile(nestedExe, []byte("dummy"), 0644); err != nil {
		t.Fatal(err)
	}
	gotNested, err := resolveCoeiroinkExecutableForOS(outerDir, "windows")
	if err != nil {
		t.Fatalf("unexpected error for nested folder: %v", err)
	}
	if gotNested != nestedExe {
		t.Fatalf("got %q, want %q", gotNested, nestedExe)
	}

	// 存在しないパス
	if _, err := resolveCoeiroinkExecutableForOS(filepath.Join(dir, "missing.exe"), "windows"); err == nil {
		t.Fatal("expected error for missing path")
	}
}

func TestLoadSaveConfigAndAPI(t *testing.T) {
	dir := t.TempDir()
	cfgPath := filepath.Join(dir, "config.json")
	for _, name := range []string{"COEIROINKv2.exe", "COEIROINKv2"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("dummy"), 0644); err != nil {
			t.Fatal(err)
		}
	}

	content := append([]byte{0xEF, 0xBB, 0xBF}, []byte(`{"port": 8081, "coeiroinkUrl": "http://127.0.0.1:50033/", "coeiroinkPath": "", "autoLaunchCoeiroink": false}`)...)
	if err := os.WriteFile(cfgPath, content, 0644); err != nil {
		t.Fatal(err)
	}

	cfg, err := loadConfigFromFile(cfgPath)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.Port != "8081" || cfg.CoeiroinkURL != "http://127.0.0.1:50033" || !cfg.AllowRemoteShutdown {
		t.Fatalf("unexpected cfg: %+v", cfg)
	}

	orig := getActiveConfig()
	origRunning := runningPort
	defer func() {
		setActiveConfig(orig)
		runningPort = origRunning
	}()
	setActiveConfig(cfg)
	runningPort = "8081"

	t.Setenv("PORT", "")
	t.Setenv("COEIROINK_URL", "")
	if got := getPort(); got != "8081" {
		t.Fatalf("got %q, want 8081", got)
	}
	if got := getCoeiroinkURL(); got != "http://127.0.0.1:50033" {
		t.Fatalf("got %q, want http://127.0.0.1:50033", got)
	}

	// 非ローカル端末（スマートフォン等）からも設定取得可能
	reqRemote := httptest.NewRequest(http.MethodGet, "/api/config", nil)
	reqRemote.RemoteAddr = "192.168.1.50:12345"
	wRemote := httptest.NewRecorder()
	handleGetConfig(wRemote, reqRemote)
	if wRemote.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", wRemote.Code)
	}

	// フォルダ指定・話者並び替え付きで保存
	body, _ := json.Marshal(map[string]any{
		"port":                8082,
		"mdnsHost":            "coeiroink",
		"coeiroinkUrl":        "http://127.0.0.1:50034/",
		"coeiroinkPath":       `"` + dir + `"`,
		"autoLaunchCoeiroink": true,
		"allowRemoteShutdown": false,
		"speakerOrder":        []string{"spk-2", "spk-1"},
		"styleOrders": map[string][]int{
			"spk-1": {20, 10},
		},
	})
	reqSave := httptest.NewRequest(http.MethodPost, "/api/config", bytes.NewReader(body))
	reqSave.RemoteAddr = "192.168.1.50:54321"
	wSave := httptest.NewRecorder()
	handleSaveConfig(wSave, reqSave)
	if wSave.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", wSave.Code, wSave.Body.String())
	}

	var resp configResponse
	if err := json.Unmarshal(wSave.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.Port != 8082 || resp.CoeiroinkURL != "http://127.0.0.1:50034" || resp.CoeiroinkPath != dir || !resp.AutoLaunchCoeiroink || resp.AllowRemoteShutdown || !resp.RestartRequired {
		t.Fatalf("unexpected response: %+v", resp)
	}
	if len(resp.SpeakerOrder) != 2 || resp.SpeakerOrder[0] != "spk-2" || resp.StyleOrders["spk-1"][0] != 20 {
		t.Fatalf("unexpected speaker prefs in response: %+v", resp)
	}

	reloaded, err := loadConfigFromFile(cfgPath)
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.Port != "8082" || reloaded.MDNSHost != defaultMDNSHost || reloaded.CoeiroinkPath != dir || !reloaded.AutoLaunchCoeiroink || reloaded.AllowRemoteShutdown {
		t.Fatalf("unexpected reloaded cfg: %+v", reloaded)
	}
	if len(reloaded.SpeakerOrder) != 2 || reloaded.SpeakerOrder[0] != "spk-2" || reloaded.StyleOrders["spk-1"][0] != 20 {
		t.Fatalf("unexpected reloaded speaker prefs: %+v", reloaded)
	}

	// applySpeakerPreferences の検証
	rawSpeakers := []SpeakerSummary{
		{
			SpeakerUuid: "spk-1",
			SpeakerName: "A",
			Styles: []SpeakerStyleSummary{
				{StyleId: 10, StyleName: "s10"},
				{StyleId: 20, StyleName: "s20"},
				{StyleId: 30, StyleName: "s30"},
			},
		},
		{
			SpeakerUuid: "spk-2",
			SpeakerName: "B",
			Styles:      []SpeakerStyleSummary{{StyleId: 1, StyleName: "s1"}},
		},
		{
			SpeakerUuid: "spk-3",
			SpeakerName: "C",
			Styles:      []SpeakerStyleSummary{{StyleId: 2, StyleName: "s2"}},
		},
	}
	ordered := applySpeakerPreferences(rawSpeakers, reloaded)
	if len(ordered) != 3 || ordered[0].SpeakerUuid != "spk-2" || ordered[1].SpeakerUuid != "spk-1" || ordered[2].SpeakerUuid != "spk-3" {
		t.Fatalf("unexpected speaker order: %+v", ordered)
	}
	if ordered[1].Styles[0].StyleId != 20 || ordered[1].Styles[1].StyleId != 10 || ordered[1].Styles[2].StyleId != 30 {
		t.Fatalf("unexpected style order: %+v", ordered[1].Styles)
	}

	// 同時起動ONでパス未指定は400
	badBody, _ := json.Marshal(map[string]any{
		"port":                8082,
		"coeiroinkUrl":        "http://127.0.0.1:50034",
		"coeiroinkPath":       "",
		"autoLaunchCoeiroink": true,
	})
	reqBad := httptest.NewRequest(http.MethodPost, "/api/config", bytes.NewReader(badBody))
	reqBad.RemoteAddr = "127.0.0.1:54321"
	wBad := httptest.NewRecorder()
	handleSaveConfig(wBad, reqBad)
	if wBad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", wBad.Code)
	}
}

func TestConfigCandidatePathsForMacApp(t *testing.T) {
	base := t.TempDir()
	exe := filepath.Join(base, "Applications", "COEIROINK", "COEIROINK Controller.app", "Contents", "MacOS", "COEIROINK Controller")
	wd := filepath.Join(base, "Users", "test")
	paths := configCandidatePathsFor(exe, wd)

	want := []string{
		filepath.Join(base, "Applications", "COEIROINK", "COEIROINK Controller.app", "Contents", "MacOS", "config.json"),
		filepath.Join(base, "Applications", "COEIROINK", "config.json"),
		filepath.Join(base, "Users", "test", "config.json"),
	}
	if len(paths) != len(want) {
		t.Fatalf("got %v, want %v", paths, want)
	}
	for i := range want {
		if paths[i] != want[i] {
			t.Fatalf("paths[%d] = %q, want %q", i, paths[i], want[i])
		}
	}
}

func TestLoadConfigFromPathsAutoCreate(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "COEIROINK-Controller.exe")
	cfgPath := filepath.Join(dir, "config.json")

	// createIfMissing=false では生成しない
	cfgNoCreate := loadConfigFromPaths(exe, dir, false)
	if cfgNoCreate.ConfigPath != "" {
		t.Fatalf("expected empty ConfigPath, got %q", cfgNoCreate.ConfigPath)
	}
	if _, err := os.Stat(cfgPath); !os.IsNotExist(err) {
		t.Fatalf("config.json should not be created when createIfMissing=false")
	}

	// createIfMissing=true では既定値の config.json を生成する
	created := loadConfigFromPaths(exe, dir, true)
	if created.ConfigPath != cfgPath || created.Port != defaultPort || created.CoeiroinkURL != defaultCoeiroinkURL {
		t.Fatalf("unexpected created config: %+v", created)
	}
	data, err := os.ReadFile(cfgPath)
	if err != nil {
		t.Fatalf("expected config.json to exist: %v", err)
	}
	var parsed savedFileConfig
	if err := json.Unmarshal(data, &parsed); err != nil {
		t.Fatalf("invalid generated JSON: %v", err)
	}
	if parsed.Port != 8000 || parsed.MDNSHost != defaultMDNSHost || parsed.CoeiroinkURL != defaultCoeiroinkURL || parsed.CoeiroinkPath != "" || parsed.AutoLaunchCoeiroink || !parsed.AllowRemoteShutdown {
		t.Fatalf("unexpected generated payload: %+v", parsed)
	}

	// 既存の設定が壊れていても上書きしない
	brokenDir := t.TempDir()
	brokenExe := filepath.Join(brokenDir, "COEIROINK-Controller.exe")
	brokenCfg := filepath.Join(brokenDir, "config.json")
	if err := os.WriteFile(brokenCfg, []byte("{invalid"), 0644); err != nil {
		t.Fatal(err)
	}
	_ = loadConfigFromPaths(brokenExe, brokenDir, true)
	after, err := os.ReadFile(brokenCfg)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != "{invalid" {
		t.Fatalf("broken config.json must not be overwritten, got %q", string(after))
	}
}
