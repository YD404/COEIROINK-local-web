//go:build windows

package main

import (
	"fmt"
	"runtime"
	"syscall"
	"unsafe"
)

type winGUID struct {
	Data1 uint32
	Data2 uint16
	Data3 uint16
	Data4 [8]byte
}

type iUnknownVtbl struct {
	QueryInterface uintptr
	AddRef         uintptr
	Release        uintptr
}

type iFileOpenDialog struct {
	vtbl *iFileOpenDialogVtbl
}

type iFileOpenDialogVtbl struct {
	QueryInterface      uintptr // 0
	AddRef              uintptr // 1
	Release             uintptr // 2
	Show                uintptr // 3
	SetFileTypes        uintptr // 4
	SetFileTypeIndex    uintptr // 5
	GetFileTypeIndex    uintptr // 6
	Advise              uintptr // 7
	Unadvise            uintptr // 8
	SetOptions          uintptr // 9
	GetOptions          uintptr // 10
	SetDefaultFolder    uintptr // 11
	SetFolder           uintptr // 12
	GetFolder           uintptr // 13
	GetCurrentSelection uintptr // 14
	SetFileName         uintptr // 15
	GetFileName         uintptr // 16
	SetTitle            uintptr // 17
	SetOkButtonLabel    uintptr // 18
	SetFileNameLabel    uintptr // 19
	GetResult           uintptr // 20
	AddPlace            uintptr // 21
	SetDefaultExtension uintptr // 22
	Close               uintptr // 23
	SetClientGuid       uintptr // 24
	ClearClientData     uintptr // 25
	SetFilter           uintptr // 26
	GetResults          uintptr // 27
	GetSelectedItems    uintptr // 28
}

type iShellItem struct {
	vtbl *iShellItemVtbl
}

type iShellItemVtbl struct {
	QueryInterface uintptr // 0
	AddRef         uintptr // 1
	Release        uintptr // 2
	BindToHandler  uintptr // 3
	GetParent      uintptr // 4
	GetDisplayName uintptr // 5
	GetAttributes  uintptr // 6
	Compare        uintptr // 7
}

const (
	coinitApartmentThreaded = 0x2
	coinitDisableOLE1DDE    = 0x4
	clsctxInprocServer      = 0x1

	hrOK               = 0x00000000
	hrFalse            = 0x00000001
	hrRPCChangedMode   = 0x80010106
	hrErrorCancelled   = 0x800704C7
	fosPickFolders     = 0x00000020
	fosForceFileSystem = 0x00000040
	fosPathMustExist   = 0x00000800
	sigdnFileSysPath   = 0x80058000

	wsExTopMost    = 0x00000008
	wsExToolWindow = 0x00000080
	wsPopup        = 0x80000000
)

var (
	clsidFileOpenDialog = winGUID{
		Data1: 0xDC1C5A9C,
		Data2: 0xE88A,
		Data3: 0x4DDE,
		Data4: [8]byte{0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7},
	}
	iidIFileOpenDialog = winGUID{
		Data1: 0xD57C7288,
		Data2: 0xD4AD,
		Data3: 0x4768,
		Data4: [8]byte{0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60},
	}
	iidIShellItem = winGUID{
		Data1: 0x43826D1E,
		Data2: 0xE718,
		Data3: 0x42EE,
		Data4: [8]byte{0xBC, 0x55, 0xA1, 0xE2, 0x61, 0xC3, 0x7B, 0xFE},
	}

	ole32DLL                      = syscall.NewLazyDLL("ole32.dll")
	procCoInitializeEx            = ole32DLL.NewProc("CoInitializeEx")
	procCoUninitialize            = ole32DLL.NewProc("CoUninitialize")
	procCoCreateInstance          = ole32DLL.NewProc("CoCreateInstance")
	procCoTaskMemFree             = ole32DLL.NewProc("CoTaskMemFree")
	shell32DLL                    = syscall.NewLazyDLL("shell32.dll")
	procSHCreateItemFromParsingNm = shell32DLL.NewProc("SHCreateItemFromParsingName")
	user32DLL                     = syscall.NewLazyDLL("user32.dll")
	procCreateWindowExW           = user32DLL.NewProc("CreateWindowExW")
	procDestroyWindow             = user32DLL.NewProc("DestroyWindow")
	procGetSystemMetrics          = user32DLL.NewProc("GetSystemMetrics")
)

func folderPickerSupported() bool {
	return true
}

func winFailed(hr uintptr) bool {
	return int32(hr) < 0
}

func comRelease(obj unsafe.Pointer) {
	if obj == nil {
		return
	}
	vtbl := *(**iUnknownVtbl)(obj)
	_, _, _ = syscall.SyscallN(vtbl.Release, uintptr(obj))
}

func utf16PtrToString(p *uint16) string {
	if p == nil {
		return ""
	}
	slice := unsafe.Slice(p, 32768)
	n := 0
	for n < len(slice) && slice[n] != 0 {
		n++
	}
	return syscall.UTF16ToString(slice[:n])
}

func createTopMostOwnerWindow() uintptr {
	className, err := syscall.UTF16PtrFromString("STATIC")
	if err != nil {
		return 0
	}
	screenW, _, _ := procGetSystemMetrics.Call(0)
	screenH, _, _ := procGetSystemMetrics.Call(1)
	x := int(int32(screenW)) / 2
	y := int(int32(screenH)) / 2
	hwnd, _, _ := procCreateWindowExW.Call(
		wsExTopMost|wsExToolWindow,
		uintptr(unsafe.Pointer(className)),
		0,
		wsPopup,
		uintptr(x), uintptr(y), 0, 0,
		0, 0, 0, 0,
	)
	return hwnd
}

func pickFolderNative(initialPath string) (string, bool, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	hr, _, _ := procCoInitializeEx.Call(0, coinitApartmentThreaded|coinitDisableOLE1DDE)
	shouldUninit := hr == hrOK || hr == hrFalse
	if winFailed(hr) && uint32(hr) != hrRPCChangedMode {
		return "", false, fmt.Errorf("COMの初期化に失敗しました (0x%08X)", uint32(hr))
	}
	if shouldUninit {
		defer procCoUninitialize.Call()
	}

	var dialog *iFileOpenDialog
	hr, _, _ = procCoCreateInstance.Call(
		uintptr(unsafe.Pointer(&clsidFileOpenDialog)),
		0,
		clsctxInprocServer,
		uintptr(unsafe.Pointer(&iidIFileOpenDialog)),
		uintptr(unsafe.Pointer(&dialog)),
	)
	if winFailed(hr) || dialog == nil {
		return "", false, fmt.Errorf("フォルダ選択ダイアログの作成に失敗しました (0x%08X)", uint32(hr))
	}
	defer comRelease(unsafe.Pointer(dialog))

	var options uint32
	hr, _, _ = syscall.SyscallN(
		dialog.vtbl.GetOptions,
		uintptr(unsafe.Pointer(dialog)),
		uintptr(unsafe.Pointer(&options)),
	)
	if !winFailed(hr) {
		options |= fosPickFolders | fosForceFileSystem | fosPathMustExist
		_, _, _ = syscall.SyscallN(
			dialog.vtbl.SetOptions,
			uintptr(unsafe.Pointer(dialog)),
			uintptr(options),
		)
	}

	if titlePtr, err := syscall.UTF16PtrFromString("COEIROINKのフォルダを選択"); err == nil {
		_, _, _ = syscall.SyscallN(
			dialog.vtbl.SetTitle,
			uintptr(unsafe.Pointer(dialog)),
			uintptr(unsafe.Pointer(titlePtr)),
		)
	}

	if initialPath != "" {
		if pathPtr, err := syscall.UTF16PtrFromString(initialPath); err == nil {
			var initialItem *iShellItem
			hr, _, _ = procSHCreateItemFromParsingNm.Call(
				uintptr(unsafe.Pointer(pathPtr)),
				0,
				uintptr(unsafe.Pointer(&iidIShellItem)),
				uintptr(unsafe.Pointer(&initialItem)),
			)
			if !winFailed(hr) && initialItem != nil {
				_, _, _ = syscall.SyscallN(
					dialog.vtbl.SetFolder,
					uintptr(unsafe.Pointer(dialog)),
					uintptr(unsafe.Pointer(initialItem)),
				)
				comRelease(unsafe.Pointer(initialItem))
			}
		}
	}

	owner := createTopMostOwnerWindow()
	if owner != 0 {
		defer procDestroyWindow.Call(owner)
	}

	hr, _, _ = syscall.SyscallN(dialog.vtbl.Show, uintptr(unsafe.Pointer(dialog)), owner)
	if uint32(hr) == hrErrorCancelled {
		return "", true, nil
	}
	if winFailed(hr) {
		return "", false, fmt.Errorf("フォルダ選択ダイアログを表示できませんでした (0x%08X)", uint32(hr))
	}

	var resultItem *iShellItem
	hr, _, _ = syscall.SyscallN(
		dialog.vtbl.GetResult,
		uintptr(unsafe.Pointer(dialog)),
		uintptr(unsafe.Pointer(&resultItem)),
	)
	if winFailed(hr) || resultItem == nil {
		return "", false, fmt.Errorf("選択されたフォルダを取得できませんでした (0x%08X)", uint32(hr))
	}
	defer comRelease(unsafe.Pointer(resultItem))

	var namePtr *uint16
	hr, _, _ = syscall.SyscallN(
		resultItem.vtbl.GetDisplayName,
		uintptr(unsafe.Pointer(resultItem)),
		sigdnFileSysPath,
		uintptr(unsafe.Pointer(&namePtr)),
	)
	if winFailed(hr) || namePtr == nil {
		return "", false, fmt.Errorf("選択されたフォルダのパスを取得できませんでした (0x%08X)", uint32(hr))
	}
	defer procCoTaskMemFree.Call(uintptr(unsafe.Pointer(namePtr)))

	return utf16PtrToString(namePtr), false, nil
}
