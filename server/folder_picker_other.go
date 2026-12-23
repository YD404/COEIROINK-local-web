//go:build !windows && !darwin

package main

func folderPickerSupported() bool {
	return false
}

func pickFolderNative(initialPath string) (string, bool, error) {
	return "", false, errFolderPickerUnsupported
}
