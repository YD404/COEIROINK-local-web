//go:build linux

package main

// Linux（amd64 / arm64）のSO_REUSEPORT（Go標準のsyscallに未定義のため定数で定義）
const soReusePort = 0x0f
