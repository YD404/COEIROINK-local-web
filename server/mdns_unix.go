//go:build !windows

package main

import (
	"net"
	"syscall"
)

func setMDNSSocketOptions(network, address string, c syscall.RawConn) error {
	var sockErr error
	err := c.Control(func(fd uintptr) {
		if e := syscall.SetsockoptInt(int(fd), syscall.SOL_SOCKET, syscall.SO_REUSEADDR, 1); e != nil {
			sockErr = e
			return
		}
		// Avahi や Bonjour と同じ 5353 番ポートを共有して待ち受ける
		_ = syscall.SetsockoptInt(int(fd), syscall.SOL_SOCKET, soReusePort, 1)
	})
	if err != nil {
		return err
	}
	return sockErr
}

func joinMDNSGroup(conn *net.UDPConn, groupIP, ifaceIP net.IP) error {
	g4 := groupIP.To4()
	i4 := ifaceIP.To4()
	if g4 == nil || i4 == nil {
		return nil
	}
	raw, err := conn.SyscallConn()
	if err != nil {
		return err
	}
	var sockErr error
	mreq := &syscall.IPMreq{}
	copy(mreq.Multiaddr[:], g4)
	copy(mreq.Interface[:], i4)
	err = raw.Control(func(fd uintptr) {
		sockErr = syscall.SetsockoptIPMreq(int(fd), syscall.IPPROTO_IP, syscall.IP_ADD_MEMBERSHIP, mreq)
	})
	if err != nil {
		return err
	}
	return sockErr
}

func setMDNSMulticastInterface(conn *net.UDPConn, ifaceIP net.IP) error {
	i4 := ifaceIP.To4()
	if i4 == nil {
		return nil
	}
	raw, err := conn.SyscallConn()
	if err != nil {
		return err
	}
	var addr [4]byte
	copy(addr[:], i4)
	var sockErr error
	err = raw.Control(func(fd uintptr) {
		sockErr = syscall.SetsockoptInet4Addr(int(fd), syscall.IPPROTO_IP, syscall.IP_MULTICAST_IF, addr)
	})
	if err != nil {
		return err
	}
	return sockErr
}
