//go:build linux || darwin || freebsd || openbsd || netbsd

package main

import "syscall"

const soReusePort = syscall.SO_REUSEPORT
