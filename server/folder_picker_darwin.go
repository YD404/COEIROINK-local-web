//go:build darwin

package main

import (
	"bytes"
	"fmt"
	"os/exec"
	"strings"
)

const macFolderPickerScript = `on run argv
	set promptText to item 1 of argv
	if (count of argv) >= 2 and (item 2 of argv) is not "" then
		try
			set defaultLoc to POSIX file (item 2 of argv)
			return POSIX path of (choose folder with prompt promptText default location defaultLoc)
		on error errMsg number errNum
			if errNum is -128 then
				error number -128
			end if
		end try
	end if
	return POSIX path of (choose folder with prompt promptText)
end run`

func folderPickerSupported() bool {
	return true
}

func pickFolderNative(initialPath string) (string, bool, error) {
	args := []string{"-e", macFolderPickerScript, "COEIROINKのフォルダを選択"}
	if initialPath != "" {
		args = append(args, initialPath)
	}

	cmd := exec.Command("osascript", args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	if err != nil {
		errText := stderr.String()
		if strings.Contains(errText, "(-128)") || strings.Contains(strings.ToLower(errText), "user canceled") {
			return "", true, nil
		}
		trimmed := strings.TrimSpace(errText)
		if trimmed == "" {
			trimmed = err.Error()
		}
		return "", false, fmt.Errorf("フォルダ選択ダイアログを表示できませんでした: %s", trimmed)
	}

	selected := strings.TrimSpace(stdout.String())
	if selected == "" {
		return "", true, nil
	}
	if len(selected) > 1 {
		selected = strings.TrimRight(selected, "/")
	}
	return selected, false, nil
}
