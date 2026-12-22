package main

import (
	"encoding/binary"
	"net"
	"testing"
)

func TestParseMDNSHost(t *testing.T) {
	tests := []struct {
		name    string
		raw     string
		want    string
		wantErr bool
	}{
		{name: "empty", raw: "", want: ""},
		{name: "spaces", raw: "   ", want: ""},
		{name: "simple", raw: "coeiroink", want: "coeiroink"},
		{name: "uppercase", raw: "COEIROINK-PC1", want: "coeiroink-pc1"},
		{name: "with .local", raw: "my-voice.local", want: "my-voice"},
		{name: "with trailing dot", raw: "My-Voice.local.", want: "my-voice"},
		{name: "single char", raw: "a", want: "a"},
		{name: "leading hyphen", raw: "-abc", wantErr: true},
		{name: "trailing hyphen", raw: "abc-", wantErr: true},
		{name: "subdomain", raw: "a.b", wantErr: true},
		{name: "underscore", raw: "my_pc", wantErr: true},
		{name: "japanese", raw: "こえいろ", wantErr: true},
		{name: "only .local", raw: ".local", wantErr: true},
		{name: "too long", raw: string(make([]byte, 64)), wantErr: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			raw := tc.raw
			if tc.name == "too long" {
				b := make([]byte, 64)
				for i := range b {
					b[i] = 'a'
				}
				raw = string(b)
			}
			got, err := parseMDNSHost(raw)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("expected error for %q, got %q", raw, got)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error for %q: %v", raw, err)
			}
			if got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestEncodeDecodeMDNSPacket(t *testing.T) {
	fqdn := getMDNSFQDN("coeiroink-2")
	q := buildMDNSQuery(fqdn)
	txID, isResp, questions, _, anCount, ok := parseMDNSPacket(q)
	if !ok {
		t.Fatal("failed to parse query packet")
	}
	if txID != 0 || isResp || anCount != 0 {
		t.Fatalf("unexpected header: txID=%d isResp=%v anCount=%d", txID, isResp, anCount)
	}
	if len(questions) != 1 || questions[0].Name != fqdn || questions[0].Type != dnsTypeA {
		t.Fatalf("unexpected questions: %+v", questions)
	}

	wantIP := net.IPv4(192, 168, 1, 23).To4()
	resp := buildMDNSResponse(fqdn, wantIP, 120, 0, nil, true)
	ips := parseMDNSAnswerIPv4s(resp, fqdn)
	if len(ips) != 1 || !ips[0].Equal(wantIP) {
		t.Fatalf("got %v, want [%v]", ips, wantIP)
	}

	// Goodbye パケット（TTL=0）は競合として拾わない
	goodbye := buildMDNSResponse(fqdn, wantIP, 0, 0, nil, true)
	if got := parseMDNSAnswerIPv4s(goodbye, fqdn); len(got) != 0 {
		t.Fatalf("expected no IPs for goodbye packet, got %v", got)
	}

	// レガシーユニキャスト応答（質問セクション付き）の往復確認
	legacy := buildMDNSResponse(fqdn, wantIP, 10, 0x1234, &questions[0], false)
	legacyTx, legacyResp, legacyQs, _, legacyAn, legacyOK := parseMDNSPacket(legacy)
	if !legacyOK || !legacyResp || legacyTx != 0x1234 || legacyAn != 1 || len(legacyQs) != 1 {
		t.Fatalf("unexpected legacy header: tx=%x resp=%v an=%d qs=%+v ok=%v", legacyTx, legacyResp, legacyAn, legacyQs, legacyOK)
	}
	legacyIPs := parseMDNSAnswerIPv4s(legacy, fqdn)
	if len(legacyIPs) != 1 || !legacyIPs[0].Equal(wantIP) {
		t.Fatalf("got %v, want [%v]", legacyIPs, wantIP)
	}
}

func TestDecodeDNSNameCompression(t *testing.T) {
	// 12バイトヘッダ後に "coeiroink.local." を置き、その後ろに圧縮ポインタ 0xC00C を置く
	pkt := make([]byte, 12)
	binary.BigEndian.PutUint16(pkt[4:6], 2)
	name := encodeDNSName("coeiroink.local.")
	pkt = append(pkt, name...)
	pkt = append(pkt, 0x00, 0x01, 0x00, 0x01) // Q1
	pkt = append(pkt, 0xC0, 0x0C)             // Q2 pointer to offset 12
	pkt = append(pkt, 0x00, 0x1C, 0x00, 0x01) // Q2 AAAA

	_, _, qs, _, _, ok := parseMDNSPacket(pkt)
	if !ok {
		t.Fatal("failed to parse compressed packet")
	}
	if len(qs) != 2 || qs[0].Name != "coeiroink.local." || qs[1].Name != "coeiroink.local." {
		t.Fatalf("unexpected questions: %+v", qs)
	}
}
