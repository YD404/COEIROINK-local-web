package main

import "testing"

func TestToFullWidthWord(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"ChatGPT", "ＣｈａｔＧＰＴ"},
		{"A.I.VOICE", "Ａ．Ｉ．ＶＯＩＣＥ"},
		{"結月ゆかり", "結月ゆかり"},
		{"Git123", "Ｇｉｔ１２３"},
		{"ニコニ・コモンズ", "ニコニ・コモンズ"},
	}
	for _, tc := range cases {
		if got := toFullWidthWord(tc.in); got != tc.want {
			t.Errorf("toFullWidthWord(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestHiraganaToKatakana(t *testing.T) {
	if got := hiraganaToKatakana("ちゃっとじーぴーてぃー"); got != "チャットジーピーティー" {
		t.Fatalf("unexpected katakana: %q", got)
	}
	if got := hiraganaToKatakana("クロード"); got != "クロード" {
		t.Fatalf("katakana input should stay unchanged: %q", got)
	}
}

func TestMergeDictionaries(t *testing.T) {
	base := []DictionaryEntry{
		{UUID: "b1", Word: "結月ゆかり", Yomi: "ユズキユカリ", Accent: 0, NumMoras: 7},
		{UUID: "b2", Word: "Ｃｌａｕｄｅ", Yomi: "クロード", Accent: 1, NumMoras: 5},
		{UUID: "b3", Word: "Ｗｅｂ", Yomi: "ウェブ", Accent: 2, NumMoras: 3},
	}
	local := localDictionaryFile{
		Words: []DictionaryEntry{
			{UUID: "l1", Word: "Claude", Yomi: "クロード", Accent: 0, NumMoras: 5},
			{UUID: "l2", Word: "新語", Yomi: "シンゴ", Accent: 1, NumMoras: 3},
		},
		HiddenUUIDs: []string{"b3"},
	}

	merged := mergeDictionaries(base, local)
	if len(merged) != 3 {
		t.Fatalf("expected 3 entries, got %d: %+v", len(merged), merged)
	}
	if merged[0].UUID != "b1" || merged[0].Source != "coeiroink" {
		t.Errorf("unexpected entry 0: %+v", merged[0])
	}
	if merged[1].UUID != "l1" || merged[1].Source != "override" {
		t.Errorf("unexpected entry 1: %+v", merged[1])
	}
	if merged[2].UUID != "l2" || merged[2].Source != "web" {
		t.Errorf("unexpected entry 2: %+v", merged[2])
	}
}

func TestSanitizeDictionaryEntry(t *testing.T) {
	entry, err := sanitizeDictionaryEntry(DictionaryEntry{
		Word:   "GitHub",
		Yomi:   "ぎっとはぶ",
		Accent: 3,
		Moras: []DictMora{
			{Phoneme: "g-i", Hira: "ぎ", Accent: 0},
			{Phoneme: "cl", Hira: "っ", Accent: 1},
			{Phoneme: "t-o", Hira: "と", Accent: 1},
			{Phoneme: "h-a", Hira: "は", Accent: 1},
			{Phoneme: "b-u", Hira: "ぶ", Accent: 0},
			{Phoneme: "g-a", Hira: "が", Accent: 0},
		},
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if entry.Word != "ＧｉｔＨｕｂ" {
		t.Errorf("expected full-width word, got %q", entry.Word)
	}
	if entry.Yomi != "ギットハブ" {
		t.Errorf("expected katakana yomi, got %q", entry.Yomi)
	}
	if entry.NumMoras != 6 {
		t.Errorf("expected numMoras=6, got %d", entry.NumMoras)
	}
	if entry.UUID == "" {
		t.Errorf("expected generated UUID")
	}

	if _, err := sanitizeDictionaryEntry(DictionaryEntry{Word: "a", Yomi: "あ", Accent: 2, NumMoras: 2}); err == nil {
		t.Errorf("expected error for out-of-range accent")
	}
}
