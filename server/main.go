package main

import (
	"bytes"
	"context"
	"embed"
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/skip2/go-qrcode"
)

//go:embed all:web_dist
var embeddedFiles embed.FS

const (
	appVersion          = "1.0.1"
	defaultPort         = "8000"
	defaultCoeiroinkURL = "http://127.0.0.1:50032"
	defaultStartTrim    = 0.0
	defaultEndTrim      = 0.1
	pitchSmoothFrames   = 20
)

var processKeys = []string{
	"volumeScale", "pitchScale", "intonationScale", "prePhonemeLength", "postPhonemeLength",
	"outputSamplingRate", "processingAlgorithm", "pauseLength", "pauseStartTrimBuffer",
	"pauseEndTrimBuffer",
}

type WavRange struct {
	Start float64 `json:"start"`
	End   float64 `json:"end"`
}

type MoraDuration struct {
	Mora     string   `json:"mora"`
	WavRange WavRange `json:"wavRange"`
}

type SpeakerStyle struct {
	StyleId    int    `json:"styleId"`
	StyleName  string `json:"styleName"`
	Base64Icon string `json:"base64Icon,omitempty"`
}

type Speaker struct {
	SpeakerName string         `json:"speakerName"`
	SpeakerUuid string         `json:"speakerUuid"`
	Styles      []SpeakerStyle `json:"styles"`
}

type SpeakerSummary struct {
	SpeakerName string                `json:"speakerName"`
	SpeakerUuid string                `json:"speakerUuid"`
	Styles      []SpeakerStyleSummary `json:"styles"`
}

type SpeakerStyleSummary struct {
	StyleId   int    `json:"styleId"`
	StyleName string `json:"styleName"`
}

var (
	speakersCache []Speaker
	speakersLock  sync.RWMutex
	httpClient    = &http.Client{
		Timeout: 60 * time.Second,
		Transport: &http.Transport{
			MaxIdleConns:        10,
			MaxIdleConnsPerHost: 10,
			IdleConnTimeout:     30 * time.Second,
		},
	}
	runningPort string
	launchLock  sync.Mutex
	launchUntil time.Time
)

func getPort() string {
	if port := os.Getenv("PORT"); port != "" {
		return port
	}
	if cfgPort := getActiveConfig().Port; cfgPort != "" {
		return cfgPort
	}
	return defaultPort
}

func getCoeiroinkURL() string {
	if raw := os.Getenv("COEIROINK_URL"); raw != "" {
		return strings.TrimRight(raw, "/")
	}
	if cfgURL := getActiveConfig().CoeiroinkURL; cfgURL != "" {
		return cfgURL
	}
	return defaultCoeiroinkURL
}

func markCoeiroinkLaunching() {
	launchLock.Lock()
	launchUntil = time.Now().Add(45 * time.Second)
	launchLock.Unlock()
}

func clearCoeiroinkLaunching() {
	launchLock.Lock()
	launchUntil = time.Time{}
	launchLock.Unlock()
}

func isCoeiroinkLaunching() bool {
	launchLock.Lock()
	defer launchLock.Unlock()
	return time.Now().Before(launchUntil)
}

func isCoeiroinkRunning(rawURL string) bool {
	u, err := url.Parse(rawURL)
	if err != nil || u.Host == "" {
		return false
	}
	host := u.Host
	if u.Port() == "" {
		if u.Scheme == "https" {
			host += ":443"
		} else {
			host += ":80"
		}
	}
	conn, err := net.DialTimeout("tcp", host, 500*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func launchCoeiroinkIfConfigured() {
	cfg := getActiveConfig()
	if !cfg.AutoLaunchCoeiroink || strings.TrimSpace(cfg.CoeiroinkPath) == "" {
		return
	}
	if isCoeiroinkRunning(getCoeiroinkURL()) {
		fmt.Println("COEIROINKはすでに起動しているため、同時起動を省略します。")
		return
	}

	exePath, err := resolveCoeiroinkExecutable(cfg.CoeiroinkPath)
	if err != nil || exePath == "" {
		log.Printf("COEIROINKの同時起動に失敗しました: %v", err)
		return
	}

	var cmd *exec.Cmd
	if runtime.GOOS == "darwin" && strings.HasSuffix(strings.ToLower(exePath), ".app") {
		cmd = exec.Command("open", exePath)
	} else {
		cmd = exec.Command(exePath)
		cmd.Dir = filepath.Dir(exePath)
	}

	if err := cmd.Start(); err != nil {
		log.Printf("COEIROINKの同時起動に失敗しました (%s): %v", exePath, err)
		return
	}

	markCoeiroinkLaunching()
	fmt.Printf("COEIROINKを同時起動しました: %s\n", exePath)
	go func() {
		_ = cmd.Wait()
	}()
}

func getMobileURL(localIP, port string) string {
	return fmt.Sprintf("http://%s:%s", localIP, port)
}

func resolveMobileURL(localIP, port string) (primaryURL, ipURL string, status mdnsStatus) {
	ipURL = getMobileURL(localIP, port)
	status = mdnsManager.Status(getMDNSHost(), port)
	if status.Active && !status.Conflict && status.URL != "" {
		return status.URL, ipURL, status
	}
	return ipURL, ipURL, status
}

func isLoopbackRequest(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip := net.ParseIP(strings.Trim(host, "[]"))
	return ip != nil && ip.IsLoopback()
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func loadSpeakersRaw() ([]Speaker, error) {
	req, err := http.NewRequest(http.MethodGet, getCoeiroinkURL()+"/v1/speakers", nil)
	if err != nil {
		return nil, err
	}
	res, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()

	if res.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(res.Body)
		return nil, fmt.Errorf("COEIROINK status %d: %s", res.StatusCode, string(body))
	}

	var data []Speaker
	if err := json.NewDecoder(res.Body).Decode(&data); err != nil {
		return nil, err
	}

	speakersLock.Lock()
	speakersCache = data
	speakersLock.Unlock()
	clearCoeiroinkLaunching()
	go syncDictionaryOnConnect()
	return data, nil
}

func postEngineRaw(endpointPath string, bodyBytes []byte) ([]byte, int, error) {
	var bodyReader io.Reader
	if bodyBytes != nil {
		bodyReader = bytes.NewReader(bodyBytes)
	}

	req, err := http.NewRequest(http.MethodPost, getCoeiroinkURL()+endpointPath, bodyReader)
	if err != nil {
		return nil, http.StatusInternalServerError, err
	}
	req.Header.Set("Content-Type", "application/json")

	res, err := httpClient.Do(req)
	if err != nil {
		return nil, http.StatusInternalServerError, err
	}
	defer res.Body.Close()

	respBytes, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, http.StatusInternalServerError, err
	}
	return respBytes, res.StatusCode, nil
}

func postEngine(endpointPath string, body any) ([]byte, error) {
	var bodyBytes []byte
	if body != nil {
		var err error
		bodyBytes, err = json.Marshal(body)
		if err != nil {
			return nil, err
		}
	}

	respBytes, status, err := postEngineRaw(endpointPath, bodyBytes)
	if err != nil {
		return nil, err
	}
	if status < 200 || status >= 300 {
		return nil, fmt.Errorf("COEIROINK error (status %d): %s", status, string(respBytes))
	}
	return respBytes, nil
}

func adjustF0(f0 []float64, moraDurations []MoraDuration, semitones []float64) ([]float64, error) {
	var moras []MoraDuration
	for _, m := range moraDurations {
		if m.Mora != "pau" {
			moras = append(moras, m)
		}
	}

	if len(moras) != len(semitones) {
		return nil, fmt.Errorf("mora count mismatch: %d != %d", len(moras), len(semitones))
	}

	shift := make([]float64, len(f0))
	for i, m := range moras {
		st := semitones[i]
		sVal := st / 12.0
		start := int(math.Round(m.WavRange.Start))
		if start < 0 {
			start = 0
		}
		end := int(math.Round(m.WavRange.End))
		if end > len(f0) {
			end = len(f0)
		}
		for j := start; j < end; j++ {
			shift[j] = sVal
		}
	}

	w := pitchSmoothFrames
	acc := make([]float64, len(f0)+1)
	for i, v := range shift {
		acc[i+1] = acc[i] + v
	}

	out := make([]float64, len(f0))
	for i, v := range f0 {
		lo := i - w
		if lo < 0 {
			lo = 0
		}
		hi := i + w + 1
		if hi > len(f0) {
			hi = len(f0)
		}
		avgShift := (acc[hi] - acc[lo]) / float64(hi-lo)
		if v > 0 {
			out[i] = v * math.Pow(2, avgShift)
		} else {
			out[i] = v
		}
	}

	return out, nil
}

func getLocalIP() string {
	conn, err := net.Dial("udp", "8.8.8.8:80")
	if err != nil {
		return "127.0.0.1"
	}
	defer conn.Close()
	localAddr := conn.LocalAddr().(*net.UDPAddr)
	return localAddr.IP.String()
}

func openBrowser(targetURL string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", targetURL)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", targetURL)
	default:
		cmd = exec.Command("xdg-open", targetURL)
	}
	if err := cmd.Start(); err == nil {
		go func() {
			_ = cmd.Wait()
		}()
	}
}

func stopRunningServer(port string) error {
	client := &http.Client{Timeout: 5 * time.Second}
	req, err := http.NewRequest(http.MethodPost, fmt.Sprintf("http://127.0.0.1:%s/api/shutdown", port), nil)
	if err != nil {
		return err
	}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(res.Body)
		return fmt.Errorf("status %d: %s", res.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

func handleQRCode(w http.ResponseWriter, r *http.Request) {
	port := runningPort
	if port == "" {
		port = getPort()
	}
	mobileURL, _, _ := resolveMobileURL(getLocalIP(), port)
	png, err := qrcode.Encode(mobileURL, qrcode.Medium, 256)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to generate QR code: %v", err), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(png)
}

func handleServerInfo(w http.ResponseWriter, r *http.Request) {
	port := runningPort
	if port == "" {
		port = getPort()
	}
	localIP := getLocalIP()
	mobileURL, ipURL, status := resolveMobileURL(localIP, port)
	writeJSON(w, http.StatusOK, map[string]any{
		"version":             appVersion,
		"localIp":             localIP,
		"port":                port,
		"mobileUrl":           mobileURL,
		"ipUrl":               ipURL,
		"mdnsHost":            status.Host,
		"mdnsUrl":             status.URL,
		"mdnsActive":          status.Active,
		"mdnsConflict":        status.Conflict,
		"mdnsConflictIp":      status.ConflictIP,
		"mdnsError":           status.Error,
		"allowRemoteShutdown": getActiveConfig().AllowRemoteShutdown,
		"launchingCoeiroink":  isCoeiroinkLaunching(),
	})
}

type configResponse struct {
	Port                int              `json:"port"`
	MDNSHost            string           `json:"mdnsHost"`
	MDNSURL             string           `json:"mdnsUrl"`
	MDNSActive          bool             `json:"mdnsActive"`
	MDNSConflict        bool             `json:"mdnsConflict"`
	MDNSConflictIP      string           `json:"mdnsConflictIp,omitempty"`
	MDNSError           string           `json:"mdnsError,omitempty"`
	CoeiroinkURL        string           `json:"coeiroinkUrl"`
	CoeiroinkPath       string           `json:"coeiroinkPath"`
	AutoLaunchCoeiroink bool             `json:"autoLaunchCoeiroink"`
	AllowRemoteShutdown bool             `json:"allowRemoteShutdown"`
	SpeakerOrder        []string         `json:"speakerOrder"`
	StyleOrders         map[string][]int `json:"styleOrders"`
	ConfigPath          string           `json:"configPath"`
	RunningPort         string           `json:"runningPort"`
	PortEnvOverride     bool             `json:"portEnvOverride"`
	MDNSHostEnvOverride bool             `json:"mdnsHostEnvOverride"`
	URLEnvOverride      bool             `json:"urlEnvOverride"`
	CanPickFolder       bool             `json:"canPickFolder"`
	RestartRequired     bool             `json:"restartRequired,omitempty"`
}

func buildConfigResponse(cfg AppConfig, restartRequired bool, canPickFolder bool) configResponse {
	portStr := cfg.Port
	if portStr == "" {
		portStr = defaultPort
	}
	portNum, err := strconv.Atoi(portStr)
	if err != nil {
		portNum = 8000
	}
	mdnsHost := cfg.MDNSHost
	if mdnsHost == "" {
		mdnsHost = defaultMDNSHost
	}
	coeiroURL := cfg.CoeiroinkURL
	if coeiroURL == "" {
		coeiroURL = defaultCoeiroinkURL
	}
	activePort := runningPort
	if activePort == "" {
		activePort = getPort()
	}
	cfgPath := cfg.ConfigPath
	if cfgPath == "" {
		cfgPath = resolveConfigSavePath()
	}
	speakerOrder := cfg.SpeakerOrder
	if speakerOrder == nil {
		speakerOrder = []string{}
	}
	styleOrders := cfg.StyleOrders
	if styleOrders == nil {
		styleOrders = map[string][]int{}
	}
	status := mdnsManager.Status(getMDNSHost(), activePort)
	return configResponse{
		Port:                portNum,
		MDNSHost:            mdnsHost,
		MDNSURL:             status.URL,
		MDNSActive:          status.Active,
		MDNSConflict:        status.Conflict,
		MDNSConflictIP:      status.ConflictIP,
		MDNSError:           status.Error,
		CoeiroinkURL:        coeiroURL,
		CoeiroinkPath:       cfg.CoeiroinkPath,
		AutoLaunchCoeiroink: cfg.AutoLaunchCoeiroink,
		AllowRemoteShutdown: cfg.AllowRemoteShutdown,
		SpeakerOrder:        speakerOrder,
		StyleOrders:         styleOrders,
		ConfigPath:          cfgPath,
		RunningPort:         activePort,
		PortEnvOverride:     os.Getenv("PORT") != "",
		MDNSHostEnvOverride: os.Getenv("MDNS_HOST") != "",
		URLEnvOverride:      os.Getenv("COEIROINK_URL") != "",
		CanPickFolder:       canPickFolder,
		RestartRequired:     restartRequired,
	}
}

func handleGetConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, buildConfigResponse(getActiveConfig(), false, folderPickerSupported() && isLoopbackRequest(r)))
}

func handleSaveConfig(w http.ResponseWriter, r *http.Request) {
	bodyBytes, err := io.ReadAll(r.Body)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "リクエストの読み込みに失敗しました"})
		return
	}

	var req fileConfig
	if err := json.Unmarshal(bodyBytes, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "JSONの形式が正しくありません"})
		return
	}

	port, err := parsePortValue(req.Port)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if port == "" {
		port = defaultPort
	}

	mdnsHost, err := parseMDNSHost(req.MDNSHost)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if mdnsHost == "" {
		mdnsHost = defaultMDNSHost
	}

	coeiroURL, err := parseCoeiroinkURL(req.CoeiroinkURL)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if coeiroURL == "" {
		coeiroURL = defaultCoeiroinkURL
	}

	coeiroPath := cleanCoeiroinkPath(req.CoeiroinkPath)
	if req.AutoLaunchCoeiroink && coeiroPath == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "同時起動を有効にするにはCOEIROINKのフォルダを入力してください"})
		return
	}
	if coeiroPath != "" {
		if _, err := resolveCoeiroinkExecutable(coeiroPath); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
	}

	savePath := resolveConfigSavePath()
	prevCfg := getActiveConfig()
	speakerOrder := prevCfg.SpeakerOrder
	if req.SpeakerOrder != nil {
		speakerOrder = normalizeSpeakerOrder(req.SpeakerOrder)
	}
	styleOrders := prevCfg.StyleOrders
	if req.StyleOrders != nil {
		styleOrders = normalizeStyleOrders(req.StyleOrders)
	}
	allowRemoteShutdown := prevCfg.AllowRemoteShutdown
	if req.AllowRemoteShutdown != nil {
		allowRemoteShutdown = *req.AllowRemoteShutdown
	}
	nextCfg := AppConfig{
		Port:                port,
		MDNSHost:            mdnsHost,
		CoeiroinkURL:        coeiroURL,
		CoeiroinkPath:       coeiroPath,
		AutoLaunchCoeiroink: req.AutoLaunchCoeiroink,
		AllowRemoteShutdown: allowRemoteShutdown,
		SpeakerOrder:        speakerOrder,
		StyleOrders:         styleOrders,
		ConfigPath:          savePath,
	}

	if err := saveConfigToFile(savePath, nextCfg); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("設定ファイルの保存に失敗しました: %v", err)})
		return
	}

	prevMDNSHost := getMDNSHost()
	setActiveConfig(nextCfg)
	if prevCfg.CoeiroinkURL != nextCfg.CoeiroinkURL {
		speakersLock.Lock()
		speakersCache = nil
		speakersLock.Unlock()
		resetDictionarySyncFlag()
	}

	nextMDNSHost := getMDNSHost()
	if runningPort != "" && nextMDNSHost != prevMDNSHost {
		if err := mdnsManager.Start(nextMDNSHost, runningPort); err != nil {
			log.Printf("mDNSの切り替えに失敗しました (%s): %v", nextMDNSHost, err)
		} else {
			fmt.Printf("mDNSホスト名を切り替えました: %s\n", getMDNSMobileURL(nextMDNSHost, runningPort))
		}
	}

	effectivePort := getPort()
	restartRequired := runningPort != "" && effectivePort != runningPort
	writeJSON(w, http.StatusOK, buildConfigResponse(nextCfg, restartRequired, folderPickerSupported() && isLoopbackRequest(r)))
}

func applySpeakerPreferences(speakers []SpeakerSummary, cfg AppConfig) []SpeakerSummary {
	if len(speakers) == 0 {
		return speakers
	}

	// 各話者のスタイル順を適用
	styled := make([]SpeakerSummary, len(speakers))
	for i, spk := range speakers {
		preferredStyles := cfg.StyleOrders[spk.SpeakerUuid]
		if len(preferredStyles) == 0 || len(spk.Styles) <= 1 {
			styled[i] = spk
			continue
		}
		styleByID := make(map[int]SpeakerStyleSummary, len(spk.Styles))
		for _, st := range spk.Styles {
			styleByID[st.StyleId] = st
		}
		orderedStyles := make([]SpeakerStyleSummary, 0, len(spk.Styles))
		used := make(map[int]struct{}, len(spk.Styles))
		for _, id := range preferredStyles {
			if st, ok := styleByID[id]; ok {
				orderedStyles = append(orderedStyles, st)
				used[id] = struct{}{}
			}
		}
		for _, st := range spk.Styles {
			if _, ok := used[st.StyleId]; !ok {
				orderedStyles = append(orderedStyles, st)
			}
		}
		spk.Styles = orderedStyles
		styled[i] = spk
	}

	if len(cfg.SpeakerOrder) == 0 {
		return styled
	}

	spkByUUID := make(map[string]SpeakerSummary, len(styled))
	for _, spk := range styled {
		spkByUUID[spk.SpeakerUuid] = spk
	}
	ordered := make([]SpeakerSummary, 0, len(styled))
	used := make(map[string]struct{}, len(styled))
	for _, uuid := range cfg.SpeakerOrder {
		if spk, ok := spkByUUID[uuid]; ok {
			ordered = append(ordered, spk)
			used[uuid] = struct{}{}
		}
	}
	for _, spk := range styled {
		if _, ok := used[spk.SpeakerUuid]; !ok {
			ordered = append(ordered, spk)
		}
	}
	return ordered
}

func handleSpeakers(w http.ResponseWriter, r *http.Request) {
	speakersData, err := loadSpeakersRaw()
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to fetch speakers from COEIROINK: %v", err), http.StatusInternalServerError)
		return
	}

	cleaned := make([]SpeakerSummary, 0, len(speakersData))
	for _, spk := range speakersData {
		styles := make([]SpeakerStyleSummary, 0, len(spk.Styles))
		for _, st := range spk.Styles {
			styles = append(styles, SpeakerStyleSummary{
				StyleId:   st.StyleId,
				StyleName: st.StyleName,
			})
		}
		cleaned = append(cleaned, SpeakerSummary{
			SpeakerName: spk.SpeakerName,
			SpeakerUuid: spk.SpeakerUuid,
			Styles:      styles,
		})
	}

	ordered := applySpeakerPreferences(cleaned, getActiveConfig())
	writeJSON(w, http.StatusOK, ordered)
}

func handleIcon(w http.ResponseWriter, r *http.Request) {
	cleanPath := path.Clean(r.URL.Path)
	trimmed := strings.TrimPrefix(cleanPath, "/api/icon/")
	parts := strings.Split(trimmed, "/")
	if len(parts) != 2 {
		http.Error(w, "Invalid icon path", http.StatusBadRequest)
		return
	}

	rawUuid, err := url.PathUnescape(parts[0])
	if err != nil {
		http.Error(w, "Invalid UUID encoding", http.StatusBadRequest)
		return
	}
	styleId, err := strconv.Atoi(parts[1])
	if err != nil {
		http.Error(w, "Invalid styleId", http.StatusBadRequest)
		return
	}

	speakersLock.RLock()
	speakers := speakersCache
	speakersLock.RUnlock()

	if len(speakers) == 0 {
		var err error
		speakers, err = loadSpeakersRaw()
		if err != nil {
			http.Error(w, fmt.Sprintf("Failed to load speakers: %v", err), http.StatusInternalServerError)
			return
		}
	}

	var iconBase64 string
	for _, spk := range speakers {
		if spk.SpeakerUuid != rawUuid {
			continue
		}
		for _, st := range spk.Styles {
			if st.StyleId == styleId {
				iconBase64 = st.Base64Icon
				break
			}
		}
		if iconBase64 != "" {
			break
		}
	}

	if iconBase64 == "" {
		http.Error(w, "Icon not found", http.StatusNotFound)
		return
	}

	if idx := strings.Index(iconBase64, ","); idx >= 0 {
		iconBase64 = iconBase64[idx+1:]
	}
	data, err := base64.StdEncoding.DecodeString(iconBase64)
	if err != nil {
		http.Error(w, "Failed to decode icon", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func handleEstimateProsody(w http.ResponseWriter, r *http.Request, endpoint string) {
	bodyBytes, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, "Failed to read request body", http.StatusBadRequest)
		return
	}

	respBytes, status, err := postEngineRaw(endpoint, bodyBytes)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed to estimate prosody: %v", err), status)
		return
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(respBytes)
}

func handleSynthesis(w http.ResponseWriter, r *http.Request) {
	bodyBytes, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, "Failed to read request body", http.StatusBadRequest)
		return
	}

	var params map[string]any
	if err := json.Unmarshal(bodyBytes, &params); err != nil {
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}

	moraPitchesRaw, hasPitches := params["moraPitches"]
	delete(params, "moraPitches")

	var pitches []float64
	if hasPitches && moraPitchesRaw != nil {
		pitchesArray, ok := moraPitchesRaw.([]any)
		if !ok {
			http.Error(w, "Invalid moraPitches format", http.StatusBadRequest)
			return
		}
		pitches = make([]float64, len(pitchesArray))
		for i, p := range pitchesArray {
			switch v := p.(type) {
			case float64:
				pitches[i] = v
			case int:
				pitches[i] = float64(v)
			default:
				pitches[i] = 0.0
			}
		}
	}

	var wavData []byte
	if len(pitches) > 0 {
		wavData, err = synthesizeWithPitch(params, pitches)
	} else {
		wavData, err = postEngine("/v1/synthesis", params)
	}
	if err != nil {
		log.Printf("音声合成エラー: %v", err)
		http.Error(w, fmt.Sprintf("Synthesis error: %v", err), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "audio/wav")
	w.Header().Set("Content-Length", strconv.Itoa(len(wavData)))
	w.Header().Set("Content-Disposition", `attachment; filename="voice.wav"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(wavData)
}

func synthesizeWithPitch(params map[string]any, moraPitches []float64) ([]byte, error) {
	predictReq := map[string]any{
		"speakerUuid":   params["speakerUuid"],
		"styleId":       params["styleId"],
		"text":          params["text"],
		"prosodyDetail": params["prosodyDetail"],
		"speedScale":    params["speedScale"],
	}
	if predictReq["prosodyDetail"] == nil {
		predictReq["prosodyDetail"] = []any{}
	}

	predictResp, err := postEngine("/v1/predict_with_duration", predictReq)
	if err != nil {
		return nil, err
	}

	var predicted struct {
		WavBase64     json.RawMessage `json:"wavBase64"`
		MoraDurations json.RawMessage `json:"moraDurations"`
	}
	if err := json.Unmarshal(predictResp, &predicted); err != nil {
		return nil, fmt.Errorf("failed to unmarshal predict response: %w", err)
	}
	if len(bytes.TrimSpace(predicted.WavBase64)) == 0 || len(bytes.TrimSpace(predicted.MoraDurations)) == 0 {
		return nil, fmt.Errorf("predict response missing wavBase64 or moraDurations")
	}

	startTrim := defaultStartTrim
	if v, ok := params["startTrimBuffer"].(float64); ok {
		startTrim = v
	}
	endTrim := defaultEndTrim
	if v, ok := params["endTrimBuffer"].(float64); ok {
		endTrim = v
	}

	estimateReq := map[string]any{
		"wavBase64":       predicted.WavBase64,
		"moraDurations":   predicted.MoraDurations,
		"startTrimBuffer": startTrim,
		"endTrimBuffer":   endTrim,
	}

	f0Resp, err := postEngine("/v1/estimate_f0", estimateReq)
	if err != nil {
		return nil, err
	}

	var world struct {
		F0            []float64      `json:"f0"`
		MoraDurations []MoraDuration `json:"moraDurations"`
	}
	if err := json.Unmarshal(f0Resp, &world); err != nil {
		return nil, fmt.Errorf("failed to unmarshal estimate_f0 response: %w", err)
	}

	adjustedF0, err := adjustF0(world.F0, world.MoraDurations, moraPitches)
	if err != nil {
		return nil, err
	}

	processReq := make(map[string]any)
	for _, k := range processKeys {
		if v, exists := params[k]; exists {
			processReq[k] = v
		}
	}
	processReq["wavBase64"] = predicted.WavBase64
	processReq["moraDurations"] = predicted.MoraDurations
	processReq["adjustedF0"] = adjustedF0
	processReq["sampledIntervalValue"] = 1
	processReq["startTrimBuffer"] = startTrim
	processReq["endTrimBuffer"] = endTrim

	return postEngine("/v1/process", processReq)
}

func main() {
	stopFlag := flag.Bool("stop", false, "起動中のサーバーを終了する")
	versionFlag := flag.Bool("version", false, "バージョンを表示して終了する")
	noBrowserFlag := flag.Bool("no-browser", runtime.GOOS == "linux", "起動時にブラウザを自動で開かない")
	flag.Parse()

	if *versionFlag {
		fmt.Printf("COEIROINK Controller v%s\n", appVersion)
		return
	}

	setActiveConfig(loadConfig(!*stopFlag))
	port := getPort()
	runningPort = port
	if *stopFlag {
		if err := stopRunningServer(port); err != nil {
			fmt.Fprintf(os.Stderr, "起動中のサーバーを停止できませんでした: %v\n", err)
			os.Exit(1)
		}
		fmt.Println("サーバーを終了しました。")
		return
	}

	subFS, err := fs.Sub(embeddedFiles, "web_dist")
	if err != nil {
		log.Fatalf("Failed to create sub filesystem: %v", err)
	}
	fileServer := http.FileServer(http.FS(subFS))

	serverURL := fmt.Sprintf("http://localhost:%s", port)
	ln, err := net.Listen("tcp", ":"+port)
	if err != nil {
		if *noBrowserFlag {
			log.Fatalf("ポート %s はすでに使用中です: %v", port, err)
		}
		// すでに起動中であればブラウザだけ開いて終了する
		fmt.Printf("ポート %s は使用中です。既存の画面を開きます: %s\n", port, serverURL)
		openBrowser(serverURL)
		return
	}

	launchCoeiroinkIfConfigured()

	mdnsHost := getMDNSHost()
	if err := mdnsManager.Start(mdnsHost, port); err != nil {
		log.Printf("mDNSの起動に失敗しました（IPアドレスでのアクセスは継続します）: %v", err)
	}

	ctx, stopSignal := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stopSignal()

	var (
		server       *http.Server
		shutdownOnce sync.Once
	)
	triggerShutdown := func() {
		shutdownOnce.Do(func() {
			mdnsManager.Stop()
			go func() {
				time.Sleep(150 * time.Millisecond)
				shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
				defer cancel()
				_ = server.Shutdown(shutdownCtx)
			}()
		})
	}

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// CORSヘッダー付与
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		cleanPath := path.Clean(r.URL.Path)

		// APIルーティング
		if cleanPath == "/api/shutdown" && r.Method == http.MethodPost {
			if !getActiveConfig().AllowRemoteShutdown && !isLoopbackRequest(r) {
				http.Error(w, "Forbidden", http.StatusForbidden)
				return
			}
			writeJSON(w, http.StatusOK, map[string]string{"status": "shutting_down"})
			if flusher, ok := w.(http.Flusher); ok {
				flusher.Flush()
			}
			triggerShutdown()
			return
		}
		if cleanPath == "/api/qrcode" && r.Method == http.MethodGet {
			handleQRCode(w, r)
			return
		}
		if cleanPath == "/api/server_info" && r.Method == http.MethodGet {
			handleServerInfo(w, r)
			return
		}
		if cleanPath == "/api/config" {
			if r.Method == http.MethodGet {
				handleGetConfig(w, r)
				return
			}
			if r.Method == http.MethodPost {
				handleSaveConfig(w, r)
				return
			}
		}
		if cleanPath == "/api/pick_folder" {
			handlePickFolder(w, r)
			return
		}
		if cleanPath == "/api/speakers" && r.Method == http.MethodGet {
			handleSpeakers(w, r)
			return
		}
		if strings.HasPrefix(cleanPath, "/api/icon/") && r.Method == http.MethodGet {
			handleIcon(w, r)
			return
		}
		if cleanPath == "/api/estimate_prosody" && r.Method == http.MethodPost {
			handleEstimateProsody(w, r, "/v1/estimate_prosody")
			return
		}
		if cleanPath == "/api/estimate_prosody_from_kana" && r.Method == http.MethodPost {
			handleEstimateProsody(w, r, "/v1/estimate_prosody_from_kana")
			return
		}
		if cleanPath == "/api/synthesis" && r.Method == http.MethodPost {
			handleSynthesis(w, r)
			return
		}
		if cleanPath == "/api/dictionary" && r.Method == http.MethodGet {
			handleGetDictionary(w, r)
			return
		}
		if cleanPath == "/api/dictionary/word" && r.Method == http.MethodPost {
			handleUpsertDictionaryWord(w, r)
			return
		}
		if cleanPath == "/api/dictionary/delete" && r.Method == http.MethodPost {
			handleDeleteDictionaryWord(w, r)
			return
		}
		if cleanPath == "/api/dictionary/sync" && r.Method == http.MethodPost {
			handleSyncDictionary(w, r)
			return
		}

		// Service Worker のキャッシュ防止
		if cleanPath == "/sw.js" {
			w.Header().Set("Cache-Control", "no-cache")
		}

		// 静的ファイルの存在確認とSPAフォールバック
		testPath := strings.TrimPrefix(cleanPath, "/")
		if testPath == "" {
			testPath = "index.html"
		}

		if _, err := fs.Stat(subFS, testPath); os.IsNotExist(err) {
			if !strings.Contains(path.Base(cleanPath), ".") {
				r.URL.Path = "/"
			}
		}

		if strings.HasSuffix(cleanPath, ".webmanifest") {
			w.Header().Set("Content-Type", "application/manifest+json")
		}

		fileServer.ServeHTTP(w, r)
	})

	server = &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		<-ctx.Done()
		triggerShutdown()
	}()

	localIP := getLocalIP()
	ipURL := getMobileURL(localIP, port)
	mdnsStatusNow := mdnsManager.Status(mdnsHost, port)

	fmt.Println("==================================================")
	fmt.Printf("COEIROINKv2 モバイル操作サーバー v%s を起動しました。\n", appVersion)
	if cfgPath := getActiveConfig().ConfigPath; cfgPath != "" {
		fmt.Printf("設定ファイル: %s\n", cfgPath)
	}
	fmt.Printf("COEIROINK接続先: %s\n", getCoeiroinkURL())
	fmt.Printf("パソコンからのアクセス: %s\n", serverURL)
	if mdnsStatusNow.Active {
		fmt.Printf("スマートフォンからのアクセス: %s\n", mdnsStatusNow.URL)
		fmt.Printf("IPアドレスで開く場合: %s\n", ipURL)
	} else {
		fmt.Printf("スマートフォンからのアクセス: %s\n", ipURL)
	}
	fmt.Println("ブラウザの「メニュー」から「終了」、または Ctrl+C で停止できます。")
	fmt.Println("==================================================")

	// 自動でブラウザを開く（ヘッドレス動作時は開かない）
	if !*noBrowserFlag {
		go func() {
			time.Sleep(200 * time.Millisecond)
			openBrowser(serverURL)
		}()
	}

	if err := server.Serve(ln); err != nil && err != http.ErrServerClosed {
		log.Fatalf("Server exited with error: %v", err)
	}
	fmt.Println("サーバーを終了しました。")
}
