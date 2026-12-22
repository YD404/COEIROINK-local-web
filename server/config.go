package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
)

const configFileName = "config.json"

type AppConfig struct {
	Port                string
	MDNSHost            string
	CoeiroinkURL        string
	CoeiroinkPath       string
	AutoLaunchCoeiroink bool
	AllowRemoteShutdown bool
	SpeakerOrder        []string
	StyleOrders         map[string][]int
	ConfigPath          string
}

type fileConfig struct {
	Port                json.RawMessage  `json:"port"`
	MDNSHost            string           `json:"mdnsHost"`
	CoeiroinkURL        string           `json:"coeiroinkUrl"`
	CoeiroinkPath       string           `json:"coeiroinkPath"`
	AutoLaunchCoeiroink bool             `json:"autoLaunchCoeiroink"`
	AllowRemoteShutdown *bool            `json:"allowRemoteShutdown,omitempty"`
	SpeakerOrder        []string         `json:"speakerOrder,omitempty"`
	StyleOrders         map[string][]int `json:"styleOrders,omitempty"`
}

type savedFileConfig struct {
	Port                int              `json:"port"`
	MDNSHost            string           `json:"mdnsHost"`
	CoeiroinkURL        string           `json:"coeiroinkUrl"`
	CoeiroinkPath       string           `json:"coeiroinkPath"`
	AutoLaunchCoeiroink bool             `json:"autoLaunchCoeiroink"`
	AllowRemoteShutdown bool             `json:"allowRemoteShutdown"`
	SpeakerOrder        []string         `json:"speakerOrder,omitempty"`
	StyleOrders         map[string][]int `json:"styleOrders,omitempty"`
}

var (
	activeConfig AppConfig
	configLock   sync.RWMutex
)

func getActiveConfig() AppConfig {
	configLock.RLock()
	defer configLock.RUnlock()
	return activeConfig
}

func setActiveConfig(cfg AppConfig) {
	configLock.Lock()
	activeConfig = cfg
	configLock.Unlock()
}

func parsePortValue(raw json.RawMessage) (string, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return "", nil
	}

	var portStr string
	if err := json.Unmarshal(trimmed, &portStr); err == nil {
		portStr = strings.TrimSpace(portStr)
		if portStr == "" {
			return "", nil
		}
		n, err := strconv.Atoi(portStr)
		if err != nil || n < 1 || n > 65535 {
			return "", fmt.Errorf("ポート番号が不正です: %q", portStr)
		}
		return strconv.Itoa(n), nil
	}

	var portNum float64
	if err := json.Unmarshal(trimmed, &portNum); err == nil {
		n := int(portNum)
		if float64(n) != portNum || n < 1 || n > 65535 {
			return "", fmt.Errorf("ポート番号が不正です: %s", string(trimmed))
		}
		return strconv.Itoa(n), nil
	}

	return "", fmt.Errorf("ポート番号の形式が不正です: %s", string(trimmed))
}

func parseCoeiroinkURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return "", fmt.Errorf("coeiroinkUrlが不正です: %q", raw)
	}
	return strings.TrimRight(trimmed, "/"), nil
}

// エクスプローラーの「パスのコピー」等で付く前後引用符や空白を取り除く
func cleanCoeiroinkPath(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) >= 2 {
		if (s[0] == '"' && s[len(s)-1] == '"') || (s[0] == '\'' && s[len(s)-1] == '\'') {
			s = strings.TrimSpace(s[1 : len(s)-1])
		}
	}
	return s
}

func normalizeSpeakerOrder(order []string) []string {
	if len(order) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(order))
	out := make([]string, 0, len(order))
	for _, uuid := range order {
		u := strings.TrimSpace(uuid)
		if u == "" {
			continue
		}
		if _, exists := seen[u]; exists {
			continue
		}
		seen[u] = struct{}{}
		out = append(out, u)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func normalizeStyleOrders(orders map[string][]int) map[string][]int {
	if len(orders) == 0 {
		return nil
	}
	out := make(map[string][]int, len(orders))
	for uuid, ids := range orders {
		u := strings.TrimSpace(uuid)
		if u == "" || len(ids) == 0 {
			continue
		}
		seen := make(map[int]struct{}, len(ids))
		cleaned := make([]int, 0, len(ids))
		for _, id := range ids {
			if _, exists := seen[id]; exists {
				continue
			}
			seen[id] = struct{}{}
			cleaned = append(cleaned, id)
		}
		if len(cleaned) > 0 {
			out[u] = cleaned
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func coeiroinkExecutableCandidates(goos string) []string {
	switch goos {
	case "windows":
		return []string{
			"COEIROINKv2.exe",
			"COEIROINK.exe",
			"engine.exe",
			filepath.Join("engine", "engine.exe"),
		}
	case "darwin":
		return []string{
			"COEIROINKv2.app",
			"COEIROINK.app",
		}
	default:
		return []string{
			"COEIROINKv2",
			"COEIROINK",
			"engine",
			filepath.Join("engine", "engine"),
			"run.sh",
		}
	}
}

func findExecutableInDir(dir string, goos string) string {
	for _, rel := range coeiroinkExecutableCandidates(goos) {
		candidate := filepath.Join(dir, rel)
		candInfo, err := os.Stat(candidate)
		if err != nil {
			continue
		}
		if goos == "darwin" && strings.HasSuffix(strings.ToLower(candidate), ".app") && candInfo.IsDir() {
			return candidate
		}
		if !candInfo.IsDir() {
			return candidate
		}
	}
	return ""
}

func resolveCoeiroinkExecutableForOS(raw string, goos string) (string, error) {
	cleaned := cleanCoeiroinkPath(raw)
	if cleaned == "" {
		return "", nil
	}

	info, err := os.Stat(cleaned)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", fmt.Errorf("指定されたパスが見つかりません: %s", cleaned)
		}
		return "", fmt.Errorf("パスを確認できませんでした: %v", err)
	}

	if !info.IsDir() {
		return cleaned, nil
	}

	if goos == "darwin" && strings.HasSuffix(strings.ToLower(cleaned), ".app") {
		return cleaned, nil
	}

	if found := findExecutableInDir(cleaned, goos); found != "" {
		return found, nil
	}

	// 展開時の二重フォルダ構成に対応するため1階層下も探す
	entries, err := os.ReadDir(cleaned)
	if err == nil {
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			subDir := filepath.Join(cleaned, entry.Name())
			if goos == "darwin" && strings.HasSuffix(strings.ToLower(subDir), ".app") {
				return subDir, nil
			}
			if found := findExecutableInDir(subDir, goos); found != "" {
				return found, nil
			}
		}
	}

	return "", fmt.Errorf("指定フォルダ内にCOEIROINKの実行ファイルが見つかりません: %s", cleaned)
}

func resolveCoeiroinkExecutable(raw string) (string, error) {
	return resolveCoeiroinkExecutableForOS(raw, runtime.GOOS)
}

func configCandidatePathsFor(exePath, wd string) []string {
	var rawPaths []string
	if exePath != "" {
		exeDir := filepath.Dir(exePath)
		rawPaths = append(rawPaths, filepath.Join(exeDir, configFileName))
		// Macの.appバンドル内から起動された場合は、.appと同じフォルダも探す
		if filepath.Base(exeDir) == "MacOS" {
			contentsDir := filepath.Dir(exeDir)
			appDir := filepath.Dir(contentsDir)
			if filepath.Base(contentsDir) == "Contents" && strings.HasSuffix(filepath.Base(appDir), ".app") {
				rawPaths = append(rawPaths, filepath.Join(filepath.Dir(appDir), configFileName))
			}
		}
	}
	if wd != "" {
		rawPaths = append(rawPaths, filepath.Join(wd, configFileName))
	}

	seen := make(map[string]struct{}, len(rawPaths))
	result := make([]string, 0, len(rawPaths))
	for _, p := range rawPaths {
		cleaned := filepath.Clean(p)
		if abs, err := filepath.Abs(cleaned); err == nil {
			cleaned = abs
		}
		if _, exists := seen[cleaned]; exists {
			continue
		}
		seen[cleaned] = struct{}{}
		result = append(result, cleaned)
	}
	return result
}

func defaultConfigSavePathFor(exePath, wd string) string {
	if exePath != "" {
		exeDir := filepath.Dir(exePath)
		if filepath.Base(exeDir) == "MacOS" {
			contentsDir := filepath.Dir(exeDir)
			appDir := filepath.Dir(contentsDir)
			if filepath.Base(contentsDir) == "Contents" && strings.HasSuffix(filepath.Base(appDir), ".app") {
				return filepath.Join(filepath.Dir(appDir), configFileName)
			}
		}
		return filepath.Join(exeDir, configFileName)
	}
	if wd != "" {
		return filepath.Join(wd, configFileName)
	}
	return configFileName
}

func resolveConfigSavePath() string {
	if current := getActiveConfig().ConfigPath; current != "" {
		return current
	}
	exePath, _ := os.Executable()
	if exePath != "" {
		if resolved, err := filepath.EvalSymlinks(exePath); err == nil {
			exePath = resolved
		}
	}
	wd, _ := os.Getwd()
	return defaultConfigSavePathFor(exePath, wd)
}

func loadConfigFromFile(path string) (AppConfig, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return AppConfig{}, err
	}
	// Windowsのメモ帳などで保存されたUTF-8 BOMを取り除く
	data = bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})

	var fc fileConfig
	if err := json.Unmarshal(data, &fc); err != nil {
		return AppConfig{}, fmt.Errorf("JSONの解析に失敗しました (%s): %w", path, err)
	}

	allowRemoteShutdown := true
	if fc.AllowRemoteShutdown != nil {
		allowRemoteShutdown = *fc.AllowRemoteShutdown
	}

	cfg := AppConfig{
		ConfigPath:          path,
		CoeiroinkPath:       cleanCoeiroinkPath(fc.CoeiroinkPath),
		AutoLaunchCoeiroink: fc.AutoLaunchCoeiroink,
		AllowRemoteShutdown: allowRemoteShutdown,
		SpeakerOrder:        normalizeSpeakerOrder(fc.SpeakerOrder),
		StyleOrders:         normalizeStyleOrders(fc.StyleOrders),
	}
	if port, err := parsePortValue(fc.Port); err != nil {
		log.Printf("設定警告 (%s): %v（デフォルト値を使用します）", path, err)
	} else {
		cfg.Port = port
	}
	if mdnsHost, err := parseMDNSHost(fc.MDNSHost); err != nil {
		log.Printf("設定警告 (%s): %v（デフォルト値を使用します）", path, err)
	} else {
		cfg.MDNSHost = mdnsHost
	}
	if coeiroURL, err := parseCoeiroinkURL(fc.CoeiroinkURL); err != nil {
		log.Printf("設定警告 (%s): %v（デフォルト値を使用します）", path, err)
	} else {
		cfg.CoeiroinkURL = coeiroURL
	}
	return cfg, nil
}

func saveConfigToFile(path string, cfg AppConfig) error {
	portStr := cfg.Port
	if portStr == "" {
		portStr = defaultPort
	}
	portNum, err := strconv.Atoi(portStr)
	if err != nil || portNum < 1 || portNum > 65535 {
		return fmt.Errorf("ポート番号が不正です: %q", portStr)
	}

	mdnsHost, err := parseMDNSHost(cfg.MDNSHost)
	if err != nil {
		return err
	}
	if mdnsHost == "" {
		mdnsHost = defaultMDNSHost
	}

	coeiroURL := cfg.CoeiroinkURL
	if coeiroURL == "" {
		coeiroURL = defaultCoeiroinkURL
	}

	payload := savedFileConfig{
		Port:                portNum,
		MDNSHost:            mdnsHost,
		CoeiroinkURL:        coeiroURL,
		CoeiroinkPath:       cleanCoeiroinkPath(cfg.CoeiroinkPath),
		AutoLaunchCoeiroink: cfg.AutoLaunchCoeiroink,
		AllowRemoteShutdown: cfg.AllowRemoteShutdown,
		SpeakerOrder:        normalizeSpeakerOrder(cfg.SpeakerOrder),
		StyleOrders:         normalizeStyleOrders(cfg.StyleOrders),
	}

	data, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')

	if dir := filepath.Dir(path); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0755); err != nil {
			return err
		}
	}
	return os.WriteFile(path, data, 0644)
}

func loadConfigFromPaths(exePath, wd string, createIfMissing bool) AppConfig {
	for _, candidate := range configCandidatePathsFor(exePath, wd) {
		cfg, err := loadConfigFromFile(candidate)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				continue
			}
			log.Printf("設定ファイルの読み込みに失敗しました (%s): %v（デフォルト値を使用します）", candidate, err)
			return AppConfig{AllowRemoteShutdown: true}
		}
		return cfg
	}
	if !createIfMissing {
		return AppConfig{AllowRemoteShutdown: true}
	}
	savePath := defaultConfigSavePathFor(exePath, wd)
	defaultCfg := AppConfig{
		Port:                defaultPort,
		MDNSHost:            defaultMDNSHost,
		CoeiroinkURL:        defaultCoeiroinkURL,
		AllowRemoteShutdown: true,
		ConfigPath:          savePath,
	}
	if err := saveConfigToFile(savePath, defaultCfg); err != nil {
		log.Printf("設定ファイルの作成に失敗しました (%s): %v（デフォルト値を使用します）", savePath, err)
		return AppConfig{AllowRemoteShutdown: true}
	}
	log.Printf("設定ファイルを作成しました: %s", savePath)
	return defaultCfg
}

func loadConfig(createIfMissing bool) AppConfig {
	exePath, _ := os.Executable()
	if exePath != "" {
		if resolved, err := filepath.EvalSymlinks(exePath); err == nil {
			exePath = resolved
		}
	}
	wd, _ := os.Getwd()
	return loadConfigFromPaths(exePath, wd, createIfMissing)
}
