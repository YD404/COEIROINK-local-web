package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const dictionaryFileName = "dictionary.json"

type DictMora struct {
	Phoneme string `json:"phoneme"`
	Hira    string `json:"hira"`
	Accent  int    `json:"accent"`
}

type DictionaryEntry struct {
	UUID     string     `json:"uuid"`
	Word     string     `json:"word"`
	Yomi     string     `json:"yomi"`
	Accent   int        `json:"accent"`
	NumMoras int        `json:"numMoras"`
	Moras    []DictMora `json:"moras,omitempty"`
	Source   string     `json:"source,omitempty"`
}

type coeiroinkDictionaryWord struct {
	Word     string `json:"word"`
	Yomi     string `json:"yomi"`
	Accent   int    `json:"accent"`
	NumMoras int    `json:"numMoras"`
}

type coeiroinkDictionaryPayload struct {
	DictionaryWords []coeiroinkDictionaryWord `json:"dictionaryWords"`
}

type coeiroinkDictionaryStore struct {
	Dictionary []DictionaryEntry `json:"dictionary"`
}

type localDictionaryFile struct {
	Words       []DictionaryEntry `json:"words"`
	HiddenUUIDs []string          `json:"hiddenUuids,omitempty"`
}

type dictionaryResponse struct {
	Entries             []DictionaryEntry `json:"entries"`
	CoeiroinkStorePath  string            `json:"coeiroinkStorePath"`
	CoeiroinkStoreFound bool              `json:"coeiroinkStoreFound"`
	LocalDictPath       string            `json:"localDictPath"`
	Synced              bool              `json:"synced"`
	SyncError           string            `json:"syncError,omitempty"`
}

var (
	dictLock       sync.Mutex
	dictSyncedOnce bool
	dictSyncMu     sync.Mutex
)

func generateUUIDv4() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("web-%d", os.Getpid())
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// COEIROINK の /v1/set_dictionary はアルファベット等を全角で要求するため変換する
func toFullWidthWord(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r >= 0x21 && r <= 0x7E {
			b.WriteRune(r + 0xFEE0)
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func hiraganaToKatakana(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r >= 0x3041 && r <= 0x3096 {
			b.WriteRune(r + 0x60)
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func normalizeWordKey(s string) string {
	return toFullWidthWord(strings.TrimSpace(s))
}

func resolveLocalDictionaryPath() string {
	cfgPath := resolveConfigSavePath()
	dir := filepath.Dir(cfgPath)
	if dir == "" || dir == "." {
		return dictionaryFileName
	}
	return filepath.Join(dir, dictionaryFileName)
}

func resolveCoeiroinkDictionaryStorePath() string {
	cfgDir, err := os.UserConfigDir()
	if err != nil || cfgDir == "" {
		return ""
	}
	return filepath.Join(cfgDir, "coeiroink-v2", "dictionaryStore.json")
}

func loadCoeiroinkDictionaryStore(storePath string) ([]DictionaryEntry, bool, error) {
	if storePath == "" {
		return nil, false, nil
	}
	data, err := os.ReadFile(storePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, false, nil
		}
		return nil, false, err
	}
	data = bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})

	var store coeiroinkDictionaryStore
	if err := json.Unmarshal(data, &store); err != nil {
		return nil, true, fmt.Errorf("dictionaryStore.json の解析に失敗しました: %w", err)
	}
	return store.Dictionary, true, nil
}

func loadLocalDictionary(localPath string) (localDictionaryFile, error) {
	data, err := os.ReadFile(localPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return localDictionaryFile{Words: []DictionaryEntry{}}, nil
		}
		return localDictionaryFile{}, err
	}
	data = bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})

	var local localDictionaryFile
	if err := json.Unmarshal(data, &local); err != nil {
		return localDictionaryFile{}, fmt.Errorf("dictionary.json の解析に失敗しました: %w", err)
	}
	if local.Words == nil {
		local.Words = []DictionaryEntry{}
	}
	return local, nil
}

func saveLocalDictionary(localPath string, local localDictionaryFile) error {
	if local.Words == nil {
		local.Words = []DictionaryEntry{}
	}
	data, err := json.MarshalIndent(local, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	if dir := filepath.Dir(localPath); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0755); err != nil {
			return err
		}
	}
	return os.WriteFile(localPath, data, 0644)
}

func mergeDictionaries(base []DictionaryEntry, local localDictionaryFile) []DictionaryEntry {
	hidden := make(map[string]struct{}, len(local.HiddenUUIDs))
	for _, u := range local.HiddenUUIDs {
		hidden[u] = struct{}{}
	}

	baseByUUID := make(map[string]struct{}, len(base))
	baseByWord := make(map[string]struct{}, len(base))
	for _, e := range base {
		if e.UUID != "" {
			baseByUUID[e.UUID] = struct{}{}
		}
		if k := normalizeWordKey(e.Word); k != "" {
			baseByWord[k] = struct{}{}
		}
	}

	localByUUID := make(map[string]struct{}, len(local.Words))
	localByWord := make(map[string]struct{}, len(local.Words))
	for _, e := range local.Words {
		if e.UUID != "" {
			localByUUID[e.UUID] = struct{}{}
		}
		if k := normalizeWordKey(e.Word); k != "" {
			localByWord[k] = struct{}{}
		}
	}

	merged := make([]DictionaryEntry, 0, len(base)+len(local.Words))
	for _, e := range base {
		if _, isHidden := hidden[e.UUID]; isHidden {
			continue
		}
		if _, overridden := localByUUID[e.UUID]; overridden {
			continue
		}
		if _, overridden := localByWord[normalizeWordKey(e.Word)]; overridden {
			continue
		}
		entry := e
		entry.Source = "coeiroink"
		merged = append(merged, entry)
	}

	for _, e := range local.Words {
		entry := e
		_, inBaseUUID := baseByUUID[e.UUID]
		_, inBaseWord := baseByWord[normalizeWordKey(e.Word)]
		if inBaseUUID || inBaseWord {
			entry.Source = "override"
		} else {
			entry.Source = "web"
		}
		merged = append(merged, entry)
	}

	return merged
}

func pushDictionaryToEngine(entries []DictionaryEntry) error {
	words := make([]coeiroinkDictionaryWord, 0, len(entries))
	for _, e := range entries {
		w := normalizeWordKey(e.Word)
		y := strings.TrimSpace(e.Yomi)
		if w == "" || y == "" || e.NumMoras <= 0 {
			continue
		}
		words = append(words, coeiroinkDictionaryWord{
			Word:     w,
			Yomi:     hiraganaToKatakana(y),
			Accent:   e.Accent,
			NumMoras: e.NumMoras,
		})
	}
	payload := coeiroinkDictionaryPayload{DictionaryWords: words}
	_, err := postEngine("/v1/set_dictionary", payload)
	return err
}

func syncDictionaryOnConnect() {
	dictSyncMu.Lock()
	if dictSyncedOnce {
		dictSyncMu.Unlock()
		return
	}
	dictSyncedOnce = true
	dictSyncMu.Unlock()

	dictLock.Lock()
	localPath := resolveLocalDictionaryPath()
	local, err := loadLocalDictionary(localPath)
	if err != nil {
		dictLock.Unlock()
		log.Printf("ローカル辞書の読み込みに失敗しました: %v", err)
		return
	}
	if len(local.Words) == 0 && len(local.HiddenUUIDs) == 0 {
		dictLock.Unlock()
		return
	}
	storePath := resolveCoeiroinkDictionaryStorePath()
	base, _, baseErr := loadCoeiroinkDictionaryStore(storePath)
	if baseErr != nil {
		log.Printf("COEIROINK辞書の読み込み警告: %v", baseErr)
	}
	merged := mergeDictionaries(base, local)
	dictLock.Unlock()

	if err := pushDictionaryToEngine(merged); err != nil {
		log.Printf("COEIROINKへの辞書反映に失敗しました: %v", err)
		dictSyncMu.Lock()
		dictSyncedOnce = false
		dictSyncMu.Unlock()
		return
	}
	log.Printf("ローカル辞書 (%d件) をCOEIROINKへ反映しました。", len(merged))
}

func resetDictionarySyncFlag() {
	dictSyncMu.Lock()
	dictSyncedOnce = false
	dictSyncMu.Unlock()
}

func sanitizeDictionaryEntry(in DictionaryEntry) (DictionaryEntry, error) {
	word := normalizeWordKey(in.Word)
	if word == "" {
		return DictionaryEntry{}, fmt.Errorf("単語を入力してください")
	}
	yomi := hiraganaToKatakana(strings.TrimSpace(in.Yomi))
	if yomi == "" {
		return DictionaryEntry{}, fmt.Errorf("読みを入力してください")
	}
	numMoras := in.NumMoras
	if len(in.Moras) > 0 {
		numMoras = len(in.Moras)
	}
	if numMoras < 2 {
		return DictionaryEntry{}, fmt.Errorf("モーラ数が不正です")
	}
	accent := in.Accent
	if accent < 0 || accent >= numMoras {
		return DictionaryEntry{}, fmt.Errorf("アクセント位置が範囲外です (0〜%d)", numMoras-1)
	}
	id := strings.TrimSpace(in.UUID)
	if id == "" {
		id = generateUUIDv4()
	}
	return DictionaryEntry{
		UUID:     id,
		Word:     word,
		Yomi:     yomi,
		Accent:   accent,
		NumMoras: numMoras,
		Moras:    in.Moras,
	}, nil
}

func removeString(slice []string, target string) []string {
	if len(slice) == 0 {
		return nil
	}
	out := make([]string, 0, len(slice))
	for _, s := range slice {
		if s != target {
			out = append(out, s)
		}
	}
	return out
}

func handleGetDictionary(w http.ResponseWriter, r *http.Request) {
	dictLock.Lock()
	storePath := resolveCoeiroinkDictionaryStorePath()
	localPath := resolveLocalDictionaryPath()
	base, found, baseErr := loadCoeiroinkDictionaryStore(storePath)
	local, localErr := loadLocalDictionary(localPath)
	dictLock.Unlock()

	if localErr != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": localErr.Error()})
		return
	}
	if baseErr != nil {
		log.Printf("COEIROINK辞書の読み込み警告: %v", baseErr)
	}
	merged := mergeDictionaries(base, local)
	writeJSON(w, http.StatusOK, dictionaryResponse{
		Entries:             merged,
		CoeiroinkStorePath:  storePath,
		CoeiroinkStoreFound: found,
		LocalDictPath:       localPath,
		Synced:              true,
	})
}

func handleUpsertDictionaryWord(w http.ResponseWriter, r *http.Request) {
	bodyBytes, err := io.ReadAll(r.Body)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "リクエストの読み込みに失敗しました"})
		return
	}
	var req DictionaryEntry
	if err := json.Unmarshal(bodyBytes, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "JSONの形式が正しくありません"})
		return
	}
	entry, err := sanitizeDictionaryEntry(req)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	dictLock.Lock()
	storePath := resolveCoeiroinkDictionaryStorePath()
	localPath := resolveLocalDictionaryPath()
	base, found, baseErr := loadCoeiroinkDictionaryStore(storePath)
	if baseErr != nil {
		log.Printf("COEIROINK辞書の読み込み警告: %v", baseErr)
	}
	local, err := loadLocalDictionary(localPath)
	if err != nil {
		dictLock.Unlock()
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	local.HiddenUUIDs = removeString(local.HiddenUUIDs, entry.UUID)

	replaced := false
	for i := range local.Words {
		if local.Words[i].UUID == entry.UUID || normalizeWordKey(local.Words[i].Word) == entry.Word {
			// 既存のローカルUUIDを保ちつつ上書きする
			entry.UUID = local.Words[i].UUID
			local.Words[i] = entry
			replaced = true
			break
		}
	}
	if !replaced {
		local.Words = append(local.Words, entry)
	}

	if err := saveLocalDictionary(localPath, local); err != nil {
		dictLock.Unlock()
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("辞書の保存に失敗しました: %v", err)})
		return
	}
	merged := mergeDictionaries(base, local)
	dictLock.Unlock()

	synced := true
	syncError := ""
	if err := pushDictionaryToEngine(merged); err != nil {
		synced = false
		syncError = err.Error()
		resetDictionarySyncFlag()
	}

	writeJSON(w, http.StatusOK, dictionaryResponse{
		Entries:             merged,
		CoeiroinkStorePath:  storePath,
		CoeiroinkStoreFound: found,
		LocalDictPath:       localPath,
		Synced:              synced,
		SyncError:           syncError,
	})
}

func handleDeleteDictionaryWord(w http.ResponseWriter, r *http.Request) {
	bodyBytes, err := io.ReadAll(r.Body)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "リクエストの読み込みに失敗しました"})
		return
	}
	var req struct {
		UUID string `json:"uuid"`
	}
	if err := json.Unmarshal(bodyBytes, &req); err != nil || strings.TrimSpace(req.UUID) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "削除対象のuuidが指定されていません"})
		return
	}
	targetUUID := strings.TrimSpace(req.UUID)

	dictLock.Lock()
	storePath := resolveCoeiroinkDictionaryStorePath()
	localPath := resolveLocalDictionaryPath()
	base, found, baseErr := loadCoeiroinkDictionaryStore(storePath)
	if baseErr != nil {
		log.Printf("COEIROINK辞書の読み込み警告: %v", baseErr)
	}
	local, err := loadLocalDictionary(localPath)
	if err != nil {
		dictLock.Unlock()
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	nextWords := make([]DictionaryEntry, 0, len(local.Words))
	for _, e := range local.Words {
		if e.UUID != targetUUID {
			nextWords = append(nextWords, e)
		}
	}
	local.Words = nextWords

	existsInBase := false
	for _, e := range base {
		if e.UUID == targetUUID {
			existsInBase = true
			break
		}
	}
	if existsInBase {
		alreadyHidden := false
		for _, h := range local.HiddenUUIDs {
			if h == targetUUID {
				alreadyHidden = true
				break
			}
		}
		if !alreadyHidden {
			local.HiddenUUIDs = append(local.HiddenUUIDs, targetUUID)
		}
	} else {
		local.HiddenUUIDs = removeString(local.HiddenUUIDs, targetUUID)
	}

	if err := saveLocalDictionary(localPath, local); err != nil {
		dictLock.Unlock()
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("辞書の保存に失敗しました: %v", err)})
		return
	}
	merged := mergeDictionaries(base, local)
	dictLock.Unlock()

	synced := true
	syncError := ""
	if err := pushDictionaryToEngine(merged); err != nil {
		synced = false
		syncError = err.Error()
		resetDictionarySyncFlag()
	}

	writeJSON(w, http.StatusOK, dictionaryResponse{
		Entries:             merged,
		CoeiroinkStorePath:  storePath,
		CoeiroinkStoreFound: found,
		LocalDictPath:       localPath,
		Synced:              synced,
		SyncError:           syncError,
	})
}

func handleSyncDictionary(w http.ResponseWriter, r *http.Request) {
	dictLock.Lock()
	storePath := resolveCoeiroinkDictionaryStorePath()
	localPath := resolveLocalDictionaryPath()
	base, found, baseErr := loadCoeiroinkDictionaryStore(storePath)
	if baseErr != nil {
		log.Printf("COEIROINK辞書の読み込み警告: %v", baseErr)
	}
	local, err := loadLocalDictionary(localPath)
	if err != nil {
		dictLock.Unlock()
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	merged := mergeDictionaries(base, local)
	dictLock.Unlock()

	synced := true
	syncError := ""
	if err := pushDictionaryToEngine(merged); err != nil {
		synced = false
		syncError = err.Error()
		resetDictionarySyncFlag()
	} else {
		dictSyncMu.Lock()
		dictSyncedOnce = true
		dictSyncMu.Unlock()
	}

	writeJSON(w, http.StatusOK, dictionaryResponse{
		Entries:             merged,
		CoeiroinkStorePath:  storePath,
		CoeiroinkStoreFound: found,
		LocalDictPath:       localPath,
		Synced:              synced,
		SyncError:           syncError,
	})
}
