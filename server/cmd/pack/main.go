package main

import (
	"archive/zip"
	"bytes"
	"debug/macho"
	"debug/pe"
	"encoding/binary"
	"flag"
	"fmt"
	"image/png"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
)

const (
	fatAlignBits = 14 // 16KBページ境界（Apple SiliconのMach-Oユニバーサル要件）
	appVersion   = "1.0.0"
)

func main() {
	rootFlag := flag.String("root", "..", "プロジェクトルートへのパス")
	targetFlag := flag.String("target", "all", "ビルド対象 (all / windows / mac / linux)")
	flag.Parse()

	buildMac := *targetFlag == "all" || *targetFlag == "mac"
	buildWin := *targetFlag == "all" || *targetFlag == "windows"
	buildLinux := *targetFlag == "all" || *targetFlag == "linux"
	if !buildMac && !buildWin && !buildLinux {
		log.Fatalf("不正な -target です: %q (all / windows / mac / linux を指定してください)", *targetFlag)
	}

	rootDir, err := filepath.Abs(*rootFlag)
	if err != nil {
		log.Fatalf("プロジェクトルートの解決に失敗しました: %v", err)
	}

	serverDir := filepath.Join(rootDir, "server")
	webBuildDir := filepath.Join(rootDir, "build", "web")
	binDir := filepath.Join(rootDir, "build", "bin")
	releaseDir := filepath.Join(rootDir, "build", "release")
	docsDir := filepath.Join(rootDir, "docs")
	embedDir := filepath.Join(serverDir, "web_dist")
	tempDir := filepath.Join(rootDir, ".cache", "pack-tmp")

	if _, err := os.Stat(filepath.Join(webBuildDir, "index.html")); err != nil {
		log.Fatalf("フロントエンドのビルド成果物が見つかりません (%s): %v", webBuildDir, err)
	}

	goBin := resolveGoBin(rootDir)
	fmt.Printf("使用するGo: %s\n", goBin)

	for _, dir := range []string{binDir, releaseDir} {
		if err := os.MkdirAll(dir, 0755); err != nil {
			log.Fatalf("出力ディレクトリの作成に失敗しました (%s): %v", dir, err)
		}
	}

	_ = os.RemoveAll(tempDir)
	if err := os.MkdirAll(tempDir, 0755); err != nil {
		log.Fatalf("一時ディレクトリの作成に失敗しました: %v", err)
	}
	defer os.RemoveAll(tempDir)

	fmt.Println("[1/5] フロントエンド成果物を埋め込みディレクトリへ同期しています...")
	if err := syncDir(webBuildDir, embedDir); err != nil {
		log.Fatalf("埋め込みディレクトリの同期に失敗しました: %v", err)
	}

	var outputs []string

	if buildMac {
		fmt.Println("[2/5] Mac用バイナリ（arm64 / amd64）をビルドしてユニバーサル化しています...")
		macArm64 := filepath.Join(tempDir, "coeiroink-darwin-arm64")
		macAmd64 := filepath.Join(tempDir, "coeiroink-darwin-amd64")
		if err := buildGo(goBin, serverDir, "darwin", "arm64", "-s -w", macArm64); err != nil {
			log.Fatalf("darwin/arm64のビルドに失敗しました: %v", err)
		}
		if err := buildGo(goBin, serverDir, "darwin", "amd64", "-s -w", macAmd64); err != nil {
			log.Fatalf("darwin/amd64のビルドに失敗しました: %v", err)
		}

		macUniversal := filepath.Join(binDir, "coeiroink-mac")
		if err := createMachOUniversal(macUniversal, []string{macArm64, macAmd64}); err != nil {
			log.Fatalf("Macユニバーサルバイナリの生成に失敗しました: %v", err)
		}

		fmt.Println("[4/5] Mac Universal版ZIPを作成しています...")
		macZip := filepath.Join(releaseDir, "COEIROINK-Controller-Mac-Universal.zip")
		if err := packageMacZip(macZip, macUniversal, webBuildDir, filepath.Join(docsDir, "README_Mac.txt"), rootDir); err != nil {
			log.Fatalf("Mac版ZIPの作成に失敗しました: %v", err)
		}
		outputs = append(outputs, macZip)
	}

	if buildWin {
		fmt.Println("[3/5] Windows用アイコン・バージョンリソースを生成し、バイナリ（amd64）をビルドしています...")
		sysoPath := filepath.Join(serverDir, "rsrc_windows_amd64.syso")
		iconPngPath := filepath.Join(webBuildDir, "icons", "icon-512.png")
		if err := writeWindowsSyso(iconPngPath, sysoPath); err != nil {
			log.Fatalf("Windowsリソース（.syso）の生成に失敗しました: %v", err)
		}
		defer os.Remove(sysoPath)

		winGui := filepath.Join(binDir, "COEIROINK-Controller.exe")
		winConsole := filepath.Join(binDir, "COEIROINK-Controller-console.exe")
		if err := buildGo(goBin, serverDir, "windows", "amd64", "-s -w -H=windowsgui", winGui); err != nil {
			log.Fatalf("windows/amd64 GUI版のビルドに失敗しました: %v", err)
		}
		if err := verifyPEResource(winGui); err != nil {
			log.Fatalf("Windowsバイナリのリソース検証に失敗しました: %v", err)
		}
		if err := buildGo(goBin, serverDir, "windows", "amd64", "-s -w", winConsole); err != nil {
			log.Fatalf("windows/amd64 コンソール版のビルドに失敗しました: %v", err)
		}

		fmt.Println("[5/5] Windows版ZIPを作成しています...")
		winZip := filepath.Join(releaseDir, "COEIROINK-Controller-Windows.zip")
		if err := packageWindowsZip(winZip, winGui, filepath.Join(docsDir, "README_Windows.txt"), rootDir); err != nil {
			log.Fatalf("Windows版ZIPの作成に失敗しました: %v", err)
		}
		outputs = append(outputs, winZip)
	}

	if buildLinux {
		fmt.Println("[Linux] 常時稼働サーバー向けLinuxバイナリ（amd64 / arm64）をビルドしています...")
		for _, arch := range []string{"amd64", "arm64"} {
			linuxBin := filepath.Join(binDir, fmt.Sprintf("coeiroink-controller-linux-%s", arch))
			if err := buildGo(goBin, serverDir, "linux", arch, "-s -w", linuxBin); err != nil {
				log.Fatalf("linux/%sのビルドに失敗しました: %v", arch, err)
			}
			linuxZip := filepath.Join(releaseDir, fmt.Sprintf("COEIROINK-Controller-Linux-%s.zip", arch))
			if err := packageLinuxZip(
				linuxZip,
				linuxBin,
				filepath.Join(docsDir, "README_Linux.txt"),
				filepath.Join(docsDir, "coeiroink-controller.service.example"),
				rootDir,
			); err != nil {
				log.Fatalf("Linux(%s)版ZIPの作成に失敗しました: %v", arch, err)
			}
			outputs = append(outputs, linuxZip)
		}
	}

	fmt.Println("ビルドとZIP化が完了しました。")
	for _, out := range outputs {
		fmt.Printf("  - %s\n", out)
	}
}

func resolveGoBin(rootDir string) string {
	if envBin := os.Getenv("GO_BIN"); envBin != "" {
		return envBin
	}
	ext := ""
	if runtime.GOOS == "windows" {
		ext = ".exe"
	}
	localGo := filepath.Join(rootDir, ".tools", "go", "bin", "go"+ext)
	if _, err := os.Stat(localGo); err == nil {
		return localGo
	}
	if p, err := exec.LookPath("go"); err == nil {
		return p
	}
	return "go"
}

func buildGo(goBin, workDir, goos, goarch, ldflags, outputPath string) error {
	cmd := exec.Command(goBin, "build", "-ldflags="+ldflags, "-o", outputPath, ".")
	cmd.Dir = workDir
	cmd.Env = append(os.Environ(),
		"GOOS="+goos,
		"GOARCH="+goarch,
		"CGO_ENABLED=0",
	)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Run()
}

func syncDir(srcDir, dstDir string) error {
	entries, err := os.ReadDir(dstDir)
	if err == nil {
		for _, entry := range entries {
			if entry.Name() == ".gitkeep" {
				continue
			}
			if err := os.RemoveAll(filepath.Join(dstDir, entry.Name())); err != nil {
				return err
			}
		}
	} else if !os.IsNotExist(err) {
		return err
	}

	if err := os.MkdirAll(dstDir, 0755); err != nil {
		return err
	}

	return filepath.Walk(srcDir, func(srcPath string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(srcDir, srcPath)
		if err != nil {
			return err
		}
		if rel == "." {
			return nil
		}
		dstPath := filepath.Join(dstDir, rel)
		if info.IsDir() {
			return os.MkdirAll(dstPath, 0755)
		}
		return copyFile(srcPath, dstPath, 0644)
	})
}

func copyFile(src, dst string, mode os.FileMode) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	defer out.Close()

	_, err = io.Copy(out, in)
	return err
}

type fatSlice struct {
	cpu    macho.Cpu
	subCpu uint32
	data   []byte
	offset uint32
}

// 外部のlipoに頼らず純GoでMach-Oユニバーサルバイナリを生成し、debug/machoで検証する
func createMachOUniversal(outputPath string, slicePaths []string) error {
	slices := make([]fatSlice, 0, len(slicePaths))
	for _, p := range slicePaths {
		f, err := macho.Open(p)
		if err != nil {
			return fmt.Errorf("Mach-O読込失敗 (%s): %w", p, err)
		}
		cpu := f.Cpu
		subCpu := f.SubCpu
		_ = f.Close()

		data, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		slices = append(slices, fatSlice{cpu: cpu, subCpu: subCpu, data: data})
	}

	alignSize := uint32(1 << fatAlignBits)
	alignUp := func(n uint32) uint32 {
		rem := n % alignSize
		if rem == 0 {
			return n
		}
		return n + (alignSize - rem)
	}

	offset := alignUp(uint32(8 + 20*len(slices)))
	for i := range slices {
		slices[i].offset = offset
		offset = alignUp(offset + uint32(len(slices[i].data)))
	}

	var buf bytes.Buffer
	buf.Grow(int(slices[len(slices)-1].offset) + len(slices[len(slices)-1].data))

	_ = binary.Write(&buf, binary.BigEndian, uint32(macho.MagicFat))
	_ = binary.Write(&buf, binary.BigEndian, uint32(len(slices)))
	for _, s := range slices {
		_ = binary.Write(&buf, binary.BigEndian, uint32(s.cpu))
		_ = binary.Write(&buf, binary.BigEndian, s.subCpu)
		_ = binary.Write(&buf, binary.BigEndian, s.offset)
		_ = binary.Write(&buf, binary.BigEndian, uint32(len(s.data)))
		_ = binary.Write(&buf, binary.BigEndian, uint32(fatAlignBits))
	}

	for _, s := range slices {
		if pad := int(s.offset) - buf.Len(); pad > 0 {
			buf.Write(make([]byte, pad))
		}
		buf.Write(s.data)
	}

	if err := os.WriteFile(outputPath, buf.Bytes(), 0755); err != nil {
		return err
	}

	fat, err := macho.OpenFat(outputPath)
	if err != nil {
		return fmt.Errorf("ユニバーサルバイナリ検証失敗: %w", err)
	}
	defer fat.Close()
	if len(fat.Arches) != len(slices) {
		return fmt.Errorf("アーキテクチャ数が一致しません: got %d, want %d", len(fat.Arches), len(slices))
	}
	return nil
}

func verifyPEResource(exePath string) error {
	f, err := pe.Open(exePath)
	if err != nil {
		return err
	}
	defer f.Close()
	if f.Section(".rsrc") == nil {
		return fmt.Errorf(".rsrcセクションが見つかりません: %s", exePath)
	}
	return nil
}

func makeIcns(pngBytes []byte) []byte {
	var body bytes.Buffer
	appendChunk := func(tag string, data []byte) {
		body.WriteString(tag)
		_ = binary.Write(&body, binary.BigEndian, uint32(8+len(data)))
		body.Write(data)
	}

	appendChunk("ic09", pngBytes) // 512x512
	if img, err := png.Decode(bytes.NewReader(pngBytes)); err == nil {
		if png256, err := encodePNG(resizeImageBilinear(img, 256, 256)); err == nil {
			appendChunk("ic08", png256) // 256x256
		}
	}

	buf := new(bytes.Buffer)
	buf.WriteString("icns")
	_ = binary.Write(buf, binary.BigEndian, uint32(8+body.Len()))
	buf.Write(body.Bytes())
	return buf.Bytes()
}

func addZipEntry(zw *zip.Writer, name string, data []byte, mode os.FileMode) error {
	header := &zip.FileHeader{
		Name:   name,
		Method: zip.Deflate,
	}
	header.SetMode(mode)
	w, err := zw.CreateHeader(header)
	if err != nil {
		return err
	}
	_, err = w.Write(data)
	return err
}

func addZipDir(zw *zip.Writer, name string) error {
	header := &zip.FileHeader{
		Name:   name,
		Method: zip.Store,
	}
	header.SetMode(0755 | os.ModeDir)
	_, err := zw.CreateHeader(header)
	return err
}

func addLicenseFiles(zw *zip.Writer, rootDir string) error {
	for _, name := range []string{"LICENSE", "THIRD_PARTY_LICENSES.txt"} {
		data, err := os.ReadFile(filepath.Join(rootDir, name))
		if err != nil {
			return fmt.Errorf("%s の読み込みに失敗しました: %w", name, err)
		}
		if err := addZipEntry(zw, name, data, 0644); err != nil {
			return err
		}
	}
	return nil
}

func packageMacZip(zipPath, universalBinPath, webBuildDir, readmePath, rootDir string) error {
	binData, err := os.ReadFile(universalBinPath)
	if err != nil {
		return err
	}
	readmeData, err := os.ReadFile(readmePath)
	if err != nil {
		return err
	}

	outFile, err := os.Create(zipPath)
	if err != nil {
		return err
	}
	defer outFile.Close()

	zw := zip.NewWriter(outFile)
	defer zw.Close()

	dirs := []string{
		"COEIROINK Controller.app/",
		"COEIROINK Controller.app/Contents/",
		"COEIROINK Controller.app/Contents/MacOS/",
		"COEIROINK Controller.app/Contents/Resources/",
	}
	for _, d := range dirs {
		if err := addZipDir(zw, d); err != nil {
			return err
		}
	}

	infoPlist := `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key>
    <string>COEIROINK Controller</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundleIdentifier</key>
    <string>com.coeiroink.mobile-controller</string>
    <key>CFBundleName</key>
    <string>COEIROINK Controller</string>
    <key>CFBundleDisplayName</key>
    <string>COEIROINK Controller</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>` + appVersion + `</string>
    <key>CFBundleVersion</key>
    <string>` + appVersion + `</string>
    <key>LSMinimumSystemVersion</key>
    <string>10.13</string>
    <key>LSUIElement</key>
    <false/>
    <key>NSHighResolutionCapable</key>
    <true/>
</dict>
</plist>
`
	if err := addZipEntry(zw, "COEIROINK Controller.app/Contents/Info.plist", []byte(infoPlist), 0644); err != nil {
		return err
	}
	if err := addZipEntry(zw, "COEIROINK Controller.app/Contents/MacOS/COEIROINK Controller", binData, 0755); err != nil {
		return err
	}
	if pngData, err := os.ReadFile(filepath.Join(webBuildDir, "icons", "icon-512.png")); err == nil {
		if err := addZipEntry(zw, "COEIROINK Controller.app/Contents/Resources/AppIcon.icns", makeIcns(pngData), 0644); err != nil {
			return err
		}
	}
	if err := addZipEntry(zw, "coeiroink-mac", binData, 0755); err != nil {
		return err
	}
	if err := addZipEntry(zw, "README_Mac.txt", readmeData, 0644); err != nil {
		return err
	}
	if err := addLicenseFiles(zw, rootDir); err != nil {
		return err
	}

	return zw.Close()
}

func packageWindowsZip(zipPath, winGuiBinPath, readmePath, rootDir string) error {
	binData, err := os.ReadFile(winGuiBinPath)
	if err != nil {
		return err
	}
	readmeData, err := os.ReadFile(readmePath)
	if err != nil {
		return err
	}

	stopBat := "@echo off\r\ncd /d \"%~dp0\"\r\nCOEIROINK-Controller.exe --stop\r\n"

	outFile, err := os.Create(zipPath)
	if err != nil {
		return err
	}
	defer outFile.Close()

	zw := zip.NewWriter(outFile)
	defer zw.Close()

	if err := addZipEntry(zw, "COEIROINK-Controller.exe", binData, 0755); err != nil {
		return err
	}
	if err := addZipEntry(zw, "stop_server.bat", []byte(stopBat), 0755); err != nil {
		return err
	}
	if err := addZipEntry(zw, "README_Windows.txt", readmeData, 0644); err != nil {
		return err
	}
	if err := addLicenseFiles(zw, rootDir); err != nil {
		return err
	}

	return zw.Close()
}

func packageLinuxZip(zipPath, linuxBinPath, readmePath, servicePath, rootDir string) error {
	binData, err := os.ReadFile(linuxBinPath)
	if err != nil {
		return err
	}
	readmeData, err := os.ReadFile(readmePath)
	if err != nil {
		return err
	}
	serviceData, err := os.ReadFile(servicePath)
	if err != nil {
		return err
	}

	outFile, err := os.Create(zipPath)
	if err != nil {
		return err
	}
	defer outFile.Close()

	zw := zip.NewWriter(outFile)
	defer zw.Close()

	if err := addZipEntry(zw, "coeiroink-controller", binData, 0755); err != nil {
		return err
	}
	if err := addZipEntry(zw, "coeiroink-controller.service.example", serviceData, 0644); err != nil {
		return err
	}
	if err := addZipEntry(zw, "README_Linux.txt", readmeData, 0644); err != nil {
		return err
	}
	if err := addLicenseFiles(zw, rootDir); err != nil {
		return err
	}

	return zw.Close()
}
