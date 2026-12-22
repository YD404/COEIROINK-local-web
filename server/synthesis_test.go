package main

import (
	"bytes"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSynthesizeWithPitchPreservesMoraDurations(t *testing.T) {
	// COEIROINK v2 が返す moraDurations には hira などの追加項目や小数の wavRange が含まれる場合がある
	rawMoraDurations := `[{"mora":"pau","hira":"","wavRange":{"start":0.0,"end":0.05}},{"mora":"k-o","hira":"こ","wavRange":{"start":0.05,"end":0.2}},{"mora":"N","hira":"ん","wavRange":{"start":0.2,"end":0.35}}]`

	var gotEstimateMoraDurations json.RawMessage
	var gotProcessMoraDurations json.RawMessage
	var gotAdjustedF0 []float64

	mockEngine := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/predict_with_duration":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"wavBase64":"UklGRg==","moraDurations":` + rawMoraDurations + `}`))
		case "/v1/estimate_f0":
			var body struct {
				WavBase64     string          `json:"wavBase64"`
				MoraDurations json.RawMessage `json:"moraDurations"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			// 必須フィールド hira が落ちていないか検証する
			var items []map[string]any
			if err := json.Unmarshal(body.MoraDurations, &items); err != nil {
				http.Error(w, "invalid moraDurations", http.StatusUnprocessableEntity)
				return
			}
			for _, it := range items {
				if _, ok := it["hira"]; !ok {
					http.Error(w, "missing required field: hira", http.StatusUnprocessableEntity)
					return
				}
			}
			gotEstimateMoraDurations = body.MoraDurations

			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{
				"f0": [0, 0, 200, 200, 200, 200, 200, 200],
				"moraDurations": [
					{"mora":"pau","hira":"","wavRange":{"start":0,"end":2}},
					{"mora":"k-o","hira":"こ","wavRange":{"start":2,"end":5}},
					{"mora":"N","hira":"ん","wavRange":{"start":5.0,"end":8.0}}
				]
			}`))
		case "/v1/process":
			var body struct {
				WavBase64     string          `json:"wavBase64"`
				MoraDurations json.RawMessage `json:"moraDurations"`
				AdjustedF0    []float64       `json:"adjustedF0"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			gotProcessMoraDurations = body.MoraDurations
			gotAdjustedF0 = body.AdjustedF0
			w.Header().Set("Content-Type", "audio/wav")
			_, _ = w.Write([]byte("RIFFmock"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer mockEngine.Close()

	t.Setenv("COEIROINK_URL", mockEngine.URL)

	reqBody := map[string]any{
		"speakerUuid":        "spk-1",
		"styleId":            0,
		"text":               "こん",
		"speedScale":         1.0,
		"pitchScale":         0.0,
		"intonationScale":    1.0,
		"volumeScale":        1.0,
		"prePhonemeLength":   0.1,
		"postPhonemeLength":  0.1,
		"outputSamplingRate": 24000,
		"prosodyDetail": [][]map[string]any{
			{
				{"phoneme": "k-o", "hira": "こ", "accent": 0},
				{"phoneme": "N", "hira": "ん", "accent": 1},
			},
		},
		"moraPitches": []float64{12.0, 0.0},
	}
	payload, _ := json.Marshal(reqBody)

	req := httptest.NewRequest(http.MethodPost, "/api/synthesis", bytes.NewReader(payload))
	w := httptest.NewRecorder()
	handleSynthesis(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	if w.Body.String() != "RIFFmock" {
		t.Fatalf("unexpected wav body: %q", w.Body.String())
	}
	if string(gotEstimateMoraDurations) != rawMoraDurations {
		t.Fatalf("estimate_f0 moraDurations mismatch:\ngot:  %s\nwant: %s", gotEstimateMoraDurations, rawMoraDurations)
	}
	if string(gotProcessMoraDurations) != rawMoraDurations {
		t.Fatalf("process moraDurations mismatch:\ngot:  %s\nwant: %s", gotProcessMoraDurations, rawMoraDurations)
	}
	if len(gotAdjustedF0) != 8 {
		t.Fatalf("expected 8 f0 frames, got %d", len(gotAdjustedF0))
	}
	if gotAdjustedF0[0] != 0 || gotAdjustedF0[1] != 0 {
		t.Fatalf("unvoiced frames should stay 0, got %v", gotAdjustedF0[:2])
	}
	if !(gotAdjustedF0[2] > 200 && math.IsInf(gotAdjustedF0[2], 0) == false && !math.IsNaN(gotAdjustedF0[2])) {
		t.Fatalf("expected raised f0 on voiced frame, got %v", gotAdjustedF0[2])
	}
}
