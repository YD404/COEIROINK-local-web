package main

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"strings"
	"sync"
	"time"
)

const (
	defaultMDNSHost = "coeiroink"
	mdnsMulticastIP = "224.0.0.251"
	mdnsPort        = 5353
	mdnsTTL         = uint32(120)

	dnsTypeA      = uint16(1)
	dnsTypeANY    = uint16(255)
	dnsClassIN    = uint16(1)
	dnsClassFlush = uint16(0x8000)
	dnsClassMask  = uint16(0x7fff)
)

var mdnsGroupAddr = &net.UDPAddr{
	IP:   net.ParseIP(mdnsMulticastIP).To4(),
	Port: mdnsPort,
}

type mdnsStatus struct {
	Active     bool   `json:"active"`
	Host       string `json:"host"`
	URL        string `json:"url"`
	Conflict   bool   `json:"conflict"`
	ConflictIP string `json:"conflictIp,omitempty"`
	Error      string `json:"error,omitempty"`
}

type dnsQuestion struct {
	Name    string
	Type    uint16
	Class   uint16
	Unicast bool
}

type localIPv4Net struct {
	IP  net.IP
	Net *net.IPNet
}

// parseMDNSHost は入力されたホスト名を正規化・検証する。
// "coeiroink" と "coeiroink.local" のどちらも受け付け、".local" を除いた小文字ラベルを返す。
func parseMDNSHost(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}

	host := strings.ToLower(trimmed)
	host = strings.TrimSuffix(host, ".")
	host = strings.TrimSuffix(host, ".local")
	if host == "" {
		return "", fmt.Errorf("ホスト名を入力してください")
	}
	if len(host) > 63 {
		return "", fmt.Errorf("ホスト名は63文字以内で入力してください")
	}
	if host[0] == '-' || host[len(host)-1] == '-' {
		return "", fmt.Errorf("ホスト名の先頭と末尾にハイフンは使えません")
	}
	for i := 0; i < len(host); i++ {
		c := host[i]
		isLower := c >= 'a' && c <= 'z'
		isDigit := c >= '0' && c <= '9'
		isHyphen := c == '-'
		if !isLower && !isDigit && !isHyphen {
			return "", fmt.Errorf("ホスト名は半角英数字とハイフンのみで入力してください（例: coeiroink）")
		}
	}
	return host, nil
}

func getMDNSHost() string {
	if raw := os.Getenv("MDNS_HOST"); raw != "" {
		if host, err := parseMDNSHost(raw); err != nil {
			log.Printf("環境変数MDNS_HOSTが不正です: %v（設定ファイルまたは既定値を使用します）", err)
		} else if host != "" {
			return host
		}
	}
	if cfgHost := getActiveConfig().MDNSHost; cfgHost != "" {
		if host, err := parseMDNSHost(cfgHost); err == nil && host != "" {
			return host
		}
	}
	return defaultMDNSHost
}

func getMDNSFQDN(host string) string {
	return strings.ToLower(host) + ".local."
}

func getMDNSMobileURL(host, port string) string {
	return fmt.Sprintf("http://%s.local:%s", strings.ToLower(host), port)
}

func encodeDNSName(name string) []byte {
	trimmed := strings.TrimSuffix(strings.TrimSpace(name), ".")
	if trimmed == "" {
		return []byte{0}
	}
	labels := strings.Split(trimmed, ".")
	out := make([]byte, 0, len(trimmed)+2)
	for _, label := range labels {
		if len(label) == 0 || len(label) > 63 {
			continue
		}
		out = append(out, byte(len(label)))
		out = append(out, label...)
	}
	out = append(out, 0)
	return out
}

func decodeDNSName(pkt []byte, offset int) (string, int, bool) {
	var labels []string
	visited := make(map[int]struct{})
	cur := offset
	nextOffset := offset
	jumped := false

	for {
		if cur >= len(pkt) {
			return "", 0, false
		}
		if _, seen := visited[cur]; seen {
			return "", 0, false
		}
		visited[cur] = struct{}{}

		length := int(pkt[cur])
		if length == 0 {
			if !jumped {
				nextOffset = cur + 1
			}
			break
		}
		// 圧縮ポインタ (上位2ビットが 11)
		if length&0xC0 == 0xC0 {
			if cur+1 >= len(pkt) {
				return "", 0, false
			}
			ptr := int(pkt[cur]&0x3F)<<8 | int(pkt[cur+1])
			if !jumped {
				nextOffset = cur + 2
				jumped = true
			}
			cur = ptr
			continue
		}
		if length&0xC0 != 0 {
			return "", 0, false
		}
		cur++
		if cur+length > len(pkt) {
			return "", 0, false
		}
		labels = append(labels, string(pkt[cur:cur+length]))
		cur += length
	}

	if len(labels) == 0 {
		return ".", nextOffset, true
	}
	return strings.ToLower(strings.Join(labels, ".")) + ".", nextOffset, true
}

func buildMDNSQuery(fqdn string) []byte {
	pkt := make([]byte, 12)
	// Header: TxID=0, Flags=0 (standard query), QDCOUNT=1
	binary.BigEndian.PutUint16(pkt[4:6], 1)
	pkt = append(pkt, encodeDNSName(fqdn)...)
	var qtail [4]byte
	binary.BigEndian.PutUint16(qtail[0:2], dnsTypeA)
	binary.BigEndian.PutUint16(qtail[2:4], dnsClassIN)
	pkt = append(pkt, qtail[:]...)
	return pkt
}

func buildMDNSResponse(fqdn string, ip net.IP, ttl uint32, txID uint16, question *dnsQuestion, cacheFlush bool) []byte {
	ip4 := ip.To4()
	if ip4 == nil {
		return nil
	}
	pkt := make([]byte, 12)
	binary.BigEndian.PutUint16(pkt[0:2], txID)
	// QR=1, AA=1
	binary.BigEndian.PutUint16(pkt[2:4], 0x8400)
	if question != nil {
		binary.BigEndian.PutUint16(pkt[4:6], 1)
	}
	binary.BigEndian.PutUint16(pkt[6:8], 1)

	if question != nil {
		pkt = append(pkt, encodeDNSName(question.Name)...)
		var qtail [4]byte
		binary.BigEndian.PutUint16(qtail[0:2], question.Type)
		binary.BigEndian.PutUint16(qtail[2:4], question.Class&dnsClassMask)
		pkt = append(pkt, qtail[:]...)
	}

	pkt = append(pkt, encodeDNSName(fqdn)...)
	class := dnsClassIN
	if cacheFlush {
		class |= dnsClassFlush
	}
	var rr [14]byte
	binary.BigEndian.PutUint16(rr[0:2], dnsTypeA)
	binary.BigEndian.PutUint16(rr[2:4], class)
	binary.BigEndian.PutUint32(rr[4:8], ttl)
	binary.BigEndian.PutUint16(rr[8:10], 4)
	copy(rr[10:14], ip4)
	pkt = append(pkt, rr[:]...)
	return pkt
}

func parseMDNSPacket(pkt []byte) (txID uint16, isResponse bool, questions []dnsQuestion, answersOffset int, anCount uint16, ok bool) {
	if len(pkt) < 12 {
		return 0, false, nil, 0, 0, false
	}
	txID = binary.BigEndian.Uint16(pkt[0:2])
	flags := binary.BigEndian.Uint16(pkt[2:4])
	isResponse = (flags & 0x8000) != 0
	qdCount := binary.BigEndian.Uint16(pkt[4:6])
	anCount = binary.BigEndian.Uint16(pkt[6:8])

	offset := 12
	questions = make([]dnsQuestion, 0, qdCount)
	for i := uint16(0); i < qdCount; i++ {
		name, next, valid := decodeDNSName(pkt, offset)
		if !valid || next+4 > len(pkt) {
			return 0, false, nil, 0, 0, false
		}
		qtype := binary.BigEndian.Uint16(pkt[next : next+2])
		qclass := binary.BigEndian.Uint16(pkt[next+2 : next+4])
		offset = next + 4
		questions = append(questions, dnsQuestion{
			Name:    name,
			Type:    qtype,
			Class:   qclass,
			Unicast: (qclass & dnsClassFlush) != 0,
		})
	}
	return txID, isResponse, questions, offset, anCount, true
}

func parseMDNSAnswerIPv4s(pkt []byte, targetFQDN string) []net.IP {
	_, isResponse, _, offset, anCount, ok := parseMDNSPacket(pkt)
	if !ok || !isResponse || anCount == 0 {
		return nil
	}
	target := strings.ToLower(targetFQDN)
	var ips []net.IP
	for i := uint16(0); i < anCount; i++ {
		name, next, valid := decodeDNSName(pkt, offset)
		if !valid || next+10 > len(pkt) {
			break
		}
		rrType := binary.BigEndian.Uint16(pkt[next : next+2])
		rrClass := binary.BigEndian.Uint16(pkt[next+2 : next+4]) & dnsClassMask
		ttl := binary.BigEndian.Uint32(pkt[next+4 : next+8])
		rdLen := int(binary.BigEndian.Uint16(pkt[next+8 : next+10]))
		offset = next + 10
		if offset+rdLen > len(pkt) {
			break
		}
		rdata := pkt[offset : offset+rdLen]
		offset += rdLen

		// Goodbye パケット（TTL=0）は競合扱いしない
		if ttl == 0 {
			continue
		}
		if rrType == dnsTypeA && rrClass == dnsClassIN && rdLen == 4 && strings.ToLower(name) == target {
			ip := net.IPv4(rdata[0], rdata[1], rdata[2], rdata[3]).To4()
			if ip != nil {
				ips = append(ips, ip)
			}
		}
	}
	return ips
}

func collectLocalIPv4Nets() []localIPv4Net {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	var out []localIPv4Net
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 || iface.Flags&net.FlagMulticast == 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, addr := range addrs {
			ipNet, ok := addr.(*net.IPNet)
			if !ok {
				continue
			}
			ip4 := ipNet.IP.To4()
			if ip4 == nil || ip4.IsLoopback() || ip4.IsLinkLocalUnicast() {
				continue
			}
			out = append(out, localIPv4Net{IP: ip4, Net: ipNet})
		}
	}
	return out
}

func selectResponseIP(srcIP net.IP, nets []localIPv4Net) net.IP {
	if src4 := srcIP.To4(); src4 != nil {
		for _, n := range nets {
			if n.Net != nil && n.Net.Contains(src4) {
				return n.IP
			}
		}
	}
	if preferred := net.ParseIP(getLocalIP()).To4(); preferred != nil && !preferred.IsLoopback() {
		return preferred
	}
	if len(nets) > 0 {
		return nets[0].IP
	}
	return nil
}

func isOwnIPv4(ip net.IP, nets []localIPv4Net) bool {
	ip4 := ip.To4()
	if ip4 == nil {
		return false
	}
	for _, n := range nets {
		if n.IP.Equal(ip4) {
			return true
		}
	}
	if preferred := net.ParseIP(getLocalIP()).To4(); preferred != nil && preferred.Equal(ip4) {
		return true
	}
	return false
}

type mdnsService struct {
	mu         sync.RWMutex
	host       string
	port       string
	fqdn       string
	conn       *net.UDPConn
	stopCh     chan struct{}
	doneCh     chan struct{}
	active     bool
	conflict   bool
	conflictIP string
	lastErr    string
}

var mdnsManager = &mdnsService{}

func (m *mdnsService) Status(host, port string) mdnsStatus {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if host == "" {
		host = m.host
	}
	if port == "" {
		port = m.port
	}
	if host == "" {
		host = defaultMDNSHost
	}
	return mdnsStatus{
		Active:     m.active,
		Host:       host,
		URL:        getMDNSMobileURL(host, port),
		Conflict:   m.conflict && strings.EqualFold(m.host, host),
		ConflictIP: m.conflictIP,
		Error:      m.lastErr,
	}
}

func (m *mdnsService) Start(host, port string) error {
	m.Stop()

	normalized, err := parseMDNSHost(host)
	if err != nil {
		m.mu.Lock()
		m.host = host
		m.port = port
		m.active = false
		m.conflict = false
		m.conflictIP = ""
		m.lastErr = err.Error()
		m.mu.Unlock()
		return err
	}
	if normalized == "" {
		normalized = defaultMDNSHost
	}

	lc := net.ListenConfig{
		Control: setMDNSSocketOptions,
	}
	pc, err := lc.ListenPacket(context.Background(), "udp4", fmt.Sprintf(":%d", mdnsPort))
	if err != nil {
		m.mu.Lock()
		m.host = normalized
		m.port = port
		m.active = false
		m.conflict = false
		m.conflictIP = ""
		m.lastErr = fmt.Sprintf("mDNSポート(%d)の待ち受けに失敗しました: %v", mdnsPort, err)
		m.mu.Unlock()
		return err
	}
	conn, ok := pc.(*net.UDPConn)
	if !ok {
		_ = pc.Close()
		return errors.New("UDPソケットの取得に失敗しました")
	}

	nets := collectLocalIPv4Nets()
	joined := 0
	for _, n := range nets {
		if err := joinMDNSGroup(conn, mdnsGroupAddr.IP, n.IP); err == nil {
			joined++
		}
	}
	if joined == 0 {
		// ネットワーク取得が特殊な環境でもデフォルトインターフェースで参加を試みる
		if err := joinMDNSGroup(conn, mdnsGroupAddr.IP, net.IPv4zero); err != nil {
			_ = conn.Close()
			msg := fmt.Sprintf("mDNSマルチキャストへの参加に失敗しました: %v", err)
			m.mu.Lock()
			m.host = normalized
			m.port = port
			m.active = false
			m.conflict = false
			m.conflictIP = ""
			m.lastErr = msg
			m.mu.Unlock()
			return errors.New(msg)
		}
	}

	stopCh := make(chan struct{})
	doneCh := make(chan struct{})
	fqdn := getMDNSFQDN(normalized)

	m.mu.Lock()
	m.host = normalized
	m.port = port
	m.fqdn = fqdn
	m.conn = conn
	m.stopCh = stopCh
	m.doneCh = doneCh
	m.active = true
	m.conflict = false
	m.conflictIP = ""
	m.lastErr = ""
	m.mu.Unlock()

	go m.serve(conn, fqdn, stopCh, doneCh)
	go m.probeAndAnnounce(conn, fqdn, stopCh)
	return nil
}

func (m *mdnsService) Stop() {
	m.mu.Lock()
	conn := m.conn
	stopCh := m.stopCh
	doneCh := m.doneCh
	fqdn := m.fqdn
	conflict := m.conflict
	m.conn = nil
	m.stopCh = nil
	m.doneCh = nil
	m.active = false
	m.mu.Unlock()

	if conn == nil {
		return
	}

	if !conflict && fqdn != "" {
		m.sendMulticastAnswer(conn, fqdn, 0)
	}
	close(stopCh)
	_ = conn.Close()
	if doneCh != nil {
		<-doneCh
	}
}

func (m *mdnsService) sendMulticastAnswer(conn *net.UDPConn, fqdn string, ttl uint32) {
	nets := collectLocalIPv4Nets()
	if len(nets) == 0 {
		if ip := net.ParseIP(getLocalIP()).To4(); ip != nil && !ip.IsLoopback() {
			if pkt := buildMDNSResponse(fqdn, ip, ttl, 0, nil, true); pkt != nil {
				_, _ = conn.WriteToUDP(pkt, mdnsGroupAddr)
			}
		}
		return
	}
	seenIP := make(map[string]struct{}, len(nets))
	for _, n := range nets {
		key := n.IP.String()
		if _, ok := seenIP[key]; ok {
			continue
		}
		seenIP[key] = struct{}{}
		_ = setMDNSMulticastInterface(conn, n.IP)
		if pkt := buildMDNSResponse(fqdn, n.IP, ttl, 0, nil, true); pkt != nil {
			_, _ = conn.WriteToUDP(pkt, mdnsGroupAddr)
		}
	}
}

func (m *mdnsService) probeAndAnnounce(conn *net.UDPConn, fqdn string, stopCh <-chan struct{}) {
	// まず他機器が同じホスト名を使っていないか問い合わせる
	query := buildMDNSQuery(fqdn)
	nets := collectLocalIPv4Nets()
	if len(nets) == 0 {
		_, _ = conn.WriteToUDP(query, mdnsGroupAddr)
	} else {
		for _, n := range nets {
			_ = setMDNSMulticastInterface(conn, n.IP)
			_, _ = conn.WriteToUDP(query, mdnsGroupAddr)
		}
	}

	select {
	case <-stopCh:
		return
	case <-time.After(600 * time.Millisecond):
	}

	m.mu.RLock()
	hasConflict := m.conflict
	m.mu.RUnlock()
	if hasConflict {
		return
	}

	m.sendMulticastAnswer(conn, fqdn, mdnsTTL)

	select {
	case <-stopCh:
		return
	case <-time.After(1 * time.Second):
	}

	m.mu.RLock()
	hasConflict = m.conflict
	m.mu.RUnlock()
	if !hasConflict {
		m.sendMulticastAnswer(conn, fqdn, mdnsTTL)
	}
}

func (m *mdnsService) markConflict(otherIP net.IP, fqdn string) {
	ipStr := otherIP.String()
	m.mu.Lock()
	already := m.conflict && m.conflictIP == ipStr
	m.conflict = true
	m.conflictIP = ipStr
	m.mu.Unlock()
	if !already {
		host := strings.TrimSuffix(fqdn, ".")
		log.Printf("mDNS競合を検出しました: %s は別の端末 (%s) が使用中です。設定画面からホスト名を変更してください。", host, ipStr)
	}
}

func (m *mdnsService) serve(conn *net.UDPConn, fqdn string, stopCh <-chan struct{}, doneCh chan<- struct{}) {
	defer close(doneCh)
	buf := make([]byte, 4096)

	for {
		n, srcAddr, err := conn.ReadFromUDP(buf)
		if err != nil {
			select {
			case <-stopCh:
				return
			default:
				if errors.Is(err, net.ErrClosed) {
					return
				}
				continue
			}
		}

		pkt := buf[:n]
		txID, isResponse, questions, _, _, ok := parseMDNSPacket(pkt)
		if !ok {
			continue
		}

		nets := collectLocalIPv4Nets()

		if isResponse {
			ips := parseMDNSAnswerIPv4s(pkt, fqdn)
			for _, ip := range ips {
				if !isOwnIPv4(ip, nets) {
					m.markConflict(ip, fqdn)
					break
				}
			}
			continue
		}

		m.mu.RLock()
		hasConflict := m.conflict
		m.mu.RUnlock()
		if hasConflict {
			continue
		}

		for i := range questions {
			q := &questions[i]
			if q.Name != fqdn {
				continue
			}
			if q.Class&dnsClassMask != dnsClassIN {
				continue
			}
			if q.Type != dnsTypeA && q.Type != dnsTypeANY {
				continue
			}

			respIP := selectResponseIP(srcAddr.IP, nets)
			if respIP == nil {
				continue
			}

			legacyUnicast := srcAddr.Port != mdnsPort
			if legacyUnicast {
				resp := buildMDNSResponse(fqdn, respIP, 10, txID, q, false)
				if resp != nil {
					_, _ = conn.WriteToUDP(resp, srcAddr)
				}
				break
			}

			resp := buildMDNSResponse(fqdn, respIP, mdnsTTL, 0, nil, true)
			if resp != nil {
				if q.Unicast {
					_, _ = conn.WriteToUDP(resp, srcAddr)
				} else {
					_ = setMDNSMulticastInterface(conn, respIP)
					_, _ = conn.WriteToUDP(resp, mdnsGroupAddr)
				}
			}
			break
		}
	}
}
