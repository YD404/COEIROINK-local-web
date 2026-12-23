package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"sort"
	"unicode/utf16"
)

const (
	rtIcon      = 3
	rtGroupIcon = 14
	rtVersion   = 16
)

type rsrcItem struct {
	typ  uint32
	id   uint32
	lang uint32
	data []byte
}

func resizeImageBilinear(src image.Image, dstW, dstH int) *image.NRGBA {
	sb := src.Bounds()
	sw := sb.Dx()
	sh := sb.Dy()
	dst := image.NewNRGBA(image.Rect(0, 0, dstW, dstH))

	for y := 0; y < dstH; y++ {
		sy := (float64(y)+0.5)*float64(sh)/float64(dstH) - 0.5
		if sy < 0 {
			sy = 0
		}
		if sy > float64(sh-1) {
			sy = float64(sh - 1)
		}
		y0 := int(sy)
		y1 := y0 + 1
		if y1 >= sh {
			y1 = sh - 1
		}
		fy := sy - float64(y0)

		for x := 0; x < dstW; x++ {
			sx := (float64(x)+0.5)*float64(sw)/float64(dstW) - 0.5
			if sx < 0 {
				sx = 0
			}
			if sx > float64(sw-1) {
				sx = float64(sw - 1)
			}
			x0 := int(sx)
			x1 := x0 + 1
			if x1 >= sw {
				x1 = sw - 1
			}
			fx := sx - float64(x0)

			c00 := color.NRGBAModel.Convert(src.At(sb.Min.X+x0, sb.Min.Y+y0)).(color.NRGBA)
			c10 := color.NRGBAModel.Convert(src.At(sb.Min.X+x1, sb.Min.Y+y0)).(color.NRGBA)
			c01 := color.NRGBAModel.Convert(src.At(sb.Min.X+x0, sb.Min.Y+y1)).(color.NRGBA)
			c11 := color.NRGBAModel.Convert(src.At(sb.Min.X+x1, sb.Min.Y+y1)).(color.NRGBA)

			lerp := func(a, b, c, d uint8) uint8 {
				top := float64(a)*(1-fx) + float64(b)*fx
				bot := float64(c)*(1-fx) + float64(d)*fx
				v := top*(1-fy) + bot*fy + 0.5
				if v < 0 {
					return 0
				}
				if v > 255 {
					return 255
				}
				return uint8(v)
			}

			dst.SetNRGBA(x, y, color.NRGBA{
				R: lerp(c00.R, c10.R, c01.R, c11.R),
				G: lerp(c00.G, c10.G, c01.G, c11.G),
				B: lerp(c00.B, c10.B, c01.B, c11.B),
				A: lerp(c00.A, c10.A, c01.A, c11.A),
			})
		}
	}
	return dst
}

func encodePNG(img image.Image) ([]byte, error) {
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// 32bit BGRA DIB（BITMAPINFOHEADER + ボトムアップBGRA + ANDマスク）を生成する
func encodeIconDIB(img *image.NRGBA) []byte {
	w := img.Bounds().Dx()
	h := img.Bounds().Dy()
	andRowBytes := ((w + 31) / 32) * 4
	xorSize := w * h * 4
	andSize := andRowBytes * h

	buf := bytes.NewBuffer(make([]byte, 0, 40+xorSize+andSize))
	_ = binary.Write(buf, binary.LittleEndian, uint32(40))         // biSize
	_ = binary.Write(buf, binary.LittleEndian, int32(w))           // biWidth
	_ = binary.Write(buf, binary.LittleEndian, int32(h*2))         // biHeight (XOR + AND)
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))          // biPlanes
	_ = binary.Write(buf, binary.LittleEndian, uint16(32))         // biBitCount
	_ = binary.Write(buf, binary.LittleEndian, uint32(0))          // biCompression (BI_RGB)
	_ = binary.Write(buf, binary.LittleEndian, uint32(xorSize+andSize))
	_ = binary.Write(buf, binary.LittleEndian, int32(0))
	_ = binary.Write(buf, binary.LittleEndian, int32(0))
	_ = binary.Write(buf, binary.LittleEndian, uint32(0))
	_ = binary.Write(buf, binary.LittleEndian, uint32(0))

	for y := h - 1; y >= 0; y-- {
		for x := 0; x < w; x++ {
			c := img.NRGBAAt(x, y)
			buf.WriteByte(c.B)
			buf.WriteByte(c.G)
			buf.WriteByte(c.R)
			buf.WriteByte(c.A)
		}
	}

	andMask := make([]byte, andSize)
	for y := 0; y < h; y++ {
		rowStart := (h - 1 - y) * andRowBytes
		for x := 0; x < w; x++ {
			if img.NRGBAAt(x, y).A == 0 {
				andMask[rowStart+x/8] |= 1 << uint(7-(x%8))
			}
		}
	}
	buf.Write(andMask)
	return buf.Bytes()
}

func makeUTF16Z(s string) []byte {
	u := utf16.Encode([]rune(s))
	buf := make([]byte, (len(u)+1)*2)
	for i, v := range u {
		binary.LittleEndian.PutUint16(buf[i*2:], v)
	}
	return buf
}

func pad4(buf *bytes.Buffer) {
	for buf.Len()%4 != 0 {
		buf.WriteByte(0)
	}
}

func buildVersionBlock(key string, valType uint16, value []byte, children ...[]byte) []byte {
	var body bytes.Buffer
	body.Write(makeUTF16Z(key))
	pad4(&body)
	if len(value) > 0 {
		body.Write(value)
		if len(children) > 0 {
			pad4(&body)
		}
	}
	for i, child := range children {
		body.Write(child)
		if i < len(children)-1 {
			pad4(&body)
		}
	}

	valLen := uint16(len(value))
	if valType == 1 {
		valLen = uint16(len(value) / 2)
	}
	totalLen := uint16(6 + body.Len())

	var out bytes.Buffer
	_ = binary.Write(&out, binary.LittleEndian, totalLen)
	_ = binary.Write(&out, binary.LittleEndian, valLen)
	_ = binary.Write(&out, binary.LittleEndian, valType)
	out.Write(body.Bytes())
	return out.Bytes()
}

func buildVersionInfoResource(major, minor, patch, build uint16, versionStr string) []byte {
	var fixed bytes.Buffer
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(0xFEEF04BD))              // dwSignature
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(0x00010000))              // dwStrucVersion
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(major)<<16|uint32(minor)) // dwFileVersionMS
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(patch)<<16|uint32(build)) // dwFileVersionLS
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(major)<<16|uint32(minor)) // dwProductVersionMS
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(patch)<<16|uint32(build)) // dwProductVersionLS
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(0x3F))                    // dwFileFlagsMask
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(0))                       // dwFileFlags
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(0x00040004))              // dwFileOS (VOS_NT_WINDOWS32)
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(0x00000001))              // dwFileType (VFT_APP)
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(0))                       // dwFileSubtype
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(0))                       // dwFileDateMS
	_ = binary.Write(&fixed, binary.LittleEndian, uint32(0))                       // dwFileDateLS

	fullVer := fmt.Sprintf("%d.%d.%d.%d", major, minor, patch, build)
	entries := [][2]string{
		{"CompanyName", "COEIROINK Controller"},
		{"FileDescription", "COEIROINK Controller"},
		{"FileVersion", fullVer},
		{"InternalName", "COEIROINK-Controller.exe"},
		{"OriginalFilename", "COEIROINK-Controller.exe"},
		{"ProductName", "COEIROINK Controller"},
		{"ProductVersion", versionStr},
	}

	makeStringTable := func(langCode string) []byte {
		kids := make([][]byte, 0, len(entries))
		for _, kv := range entries {
			kids = append(kids, buildVersionBlock(kv[0], 1, makeUTF16Z(kv[1])))
		}
		return buildVersionBlock(langCode, 1, nil, kids...)
	}

	stringFileInfo := buildVersionBlock("StringFileInfo", 1, nil,
		makeStringTable("041104b0"),
		makeStringTable("040904b0"),
	)

	var trans bytes.Buffer
	_ = binary.Write(&trans, binary.LittleEndian, uint16(0x0411))
	_ = binary.Write(&trans, binary.LittleEndian, uint16(0x04B0))
	_ = binary.Write(&trans, binary.LittleEndian, uint16(0x0409))
	_ = binary.Write(&trans, binary.LittleEndian, uint16(0x04B0))
	varFileInfo := buildVersionBlock("VarFileInfo", 1, nil,
		buildVersionBlock("Translation", 0, trans.Bytes()),
	)

	return buildVersionBlock("VS_VERSION_INFO", 0, fixed.Bytes(), stringFileInfo, varFileInfo)
}

func buildRsrcCOFF(items []rsrcItem) []byte {
	type langMap map[uint32]rsrcItem
	type idMap map[uint32]langMap
	tree := make(map[uint32]idMap)
	for _, it := range items {
		if tree[it.typ] == nil {
			tree[it.typ] = make(idMap)
		}
		if tree[it.typ][it.id] == nil {
			tree[it.typ][it.id] = make(langMap)
		}
		tree[it.typ][it.id][it.lang] = it
	}

	sortedKeys := func(m map[uint32]struct{}) []uint32 {
		keys := make([]uint32, 0, len(m))
		for k := range m {
			keys = append(keys, k)
		}
		sort.Slice(keys, func(i, j int) bool { return keys[i] < keys[j] })
		return keys
	}

	typeKeysSet := make(map[uint32]struct{}, len(tree))
	for k := range tree {
		typeKeysSet[k] = struct{}{}
	}
	typeKeys := sortedKeys(typeKeysSet)

	// レイアウト計算:
	// 1. Root directory (16 + 8*len(typeKeys))
	// 2. Type-level directories (各 16 + 8*len(idKeys))
	// 3. ID-level directories (各 16 + 8*len(langKeys))
	// 4. Data entries (各 16)
	// 5. Payloads (各 4byte aligned)
	rootSize := 16 + 8*len(typeKeys)
	typeDirOffsets := make(map[uint32]uint32, len(typeKeys))
	idDirOffsets := make(map[uint64]uint32)
	cursor := uint32(rootSize)

	for _, t := range typeKeys {
		typeDirOffsets[t] = cursor
		cursor += uint32(16 + 8*len(tree[t]))
	}
	for _, t := range typeKeys {
		idSet := make(map[uint32]struct{}, len(tree[t]))
		for id := range tree[t] {
			idSet[id] = struct{}{}
		}
		for _, id := range sortedKeys(idSet) {
			idDirOffsets[uint64(t)<<32|uint64(id)] = cursor
			cursor += uint32(16 + 8*len(tree[t][id]))
		}
	}

	type leafEntry struct {
		dataEntryOffset uint32
		payloadOffset   uint32
		data            []byte
	}
	var leaves []leafEntry
	leafOffsetByKey := make(map[[3]uint32]uint32)

	for _, t := range typeKeys {
		idSet := make(map[uint32]struct{}, len(tree[t]))
		for id := range tree[t] {
			idSet[id] = struct{}{}
		}
		for _, id := range sortedKeys(idSet) {
			langSet := make(map[uint32]struct{}, len(tree[t][id]))
			for l := range tree[t][id] {
				langSet[l] = struct{}{}
			}
			for _, l := range sortedKeys(langSet) {
				leafOffsetByKey[[3]uint32{t, id, l}] = cursor
				leaves = append(leaves, leafEntry{
					dataEntryOffset: cursor,
					data:            tree[t][id][l].data,
				})
				cursor += 16
			}
		}
	}

	for i := range leaves {
		if cursor%4 != 0 {
			cursor += 4 - (cursor % 4)
		}
		leaves[i].payloadOffset = cursor
		cursor += uint32(len(leaves[i].data))
	}
	if cursor%4 != 0 {
		cursor += 4 - (cursor % 4)
	}

	writeDirHeader := func(buf *bytes.Buffer, count int) {
		_ = binary.Write(buf, binary.LittleEndian, uint32(0)) // Characteristics
		_ = binary.Write(buf, binary.LittleEndian, uint32(0)) // TimeDateStamp
		_ = binary.Write(buf, binary.LittleEndian, uint16(0)) // MajorVersion
		_ = binary.Write(buf, binary.LittleEndian, uint16(0)) // MinorVersion
		_ = binary.Write(buf, binary.LittleEndian, uint16(0)) // NumberOfNamedEntries
		_ = binary.Write(buf, binary.LittleEndian, uint16(count))
	}

	var rsrc bytes.Buffer
	// Root directory
	writeDirHeader(&rsrc, len(typeKeys))
	for _, t := range typeKeys {
		_ = binary.Write(&rsrc, binary.LittleEndian, t)
		_ = binary.Write(&rsrc, binary.LittleEndian, uint32(0x80000000)|typeDirOffsets[t])
	}

	// Type-level directories
	for _, t := range typeKeys {
		idSet := make(map[uint32]struct{}, len(tree[t]))
		for id := range tree[t] {
			idSet[id] = struct{}{}
		}
		ids := sortedKeys(idSet)
		writeDirHeader(&rsrc, len(ids))
		for _, id := range ids {
			_ = binary.Write(&rsrc, binary.LittleEndian, id)
			_ = binary.Write(&rsrc, binary.LittleEndian, uint32(0x80000000)|idDirOffsets[uint64(t)<<32|uint64(id)])
		}
	}

	// ID-level directories
	for _, t := range typeKeys {
		idSet := make(map[uint32]struct{}, len(tree[t]))
		for id := range tree[t] {
			idSet[id] = struct{}{}
		}
		for _, id := range sortedKeys(idSet) {
			langSet := make(map[uint32]struct{}, len(tree[t][id]))
			for l := range tree[t][id] {
				langSet[l] = struct{}{}
			}
			langs := sortedKeys(langSet)
			writeDirHeader(&rsrc, len(langs))
			for _, l := range langs {
				_ = binary.Write(&rsrc, binary.LittleEndian, l)
				_ = binary.Write(&rsrc, binary.LittleEndian, leafOffsetByKey[[3]uint32{t, id, l}])
			}
		}
	}

	// Data entries
	for _, leaf := range leaves {
		_ = binary.Write(&rsrc, binary.LittleEndian, leaf.payloadOffset) // RVA (relocated via IMAGE_REL_AMD64_ADDR32NB)
		_ = binary.Write(&rsrc, binary.LittleEndian, uint32(len(leaf.data)))
		_ = binary.Write(&rsrc, binary.LittleEndian, uint32(0))
		_ = binary.Write(&rsrc, binary.LittleEndian, uint32(0))
	}

	// Payloads
	for _, leaf := range leaves {
		pad4(&rsrc)
		rsrc.Write(leaf.data)
	}
	pad4(&rsrc)

	rsrcBytes := rsrc.Bytes()
	rawDataPtr := uint32(20 + 40)
	relocPtr := rawDataPtr + uint32(len(rsrcBytes))
	symTablePtr := relocPtr + uint32(len(leaves)*10)

	var coff bytes.Buffer
	// COFF File Header (20 bytes)
	_ = binary.Write(&coff, binary.LittleEndian, uint16(0x8664)) // IMAGE_FILE_MACHINE_AMD64
	_ = binary.Write(&coff, binary.LittleEndian, uint16(1))      // NumberOfSections
	_ = binary.Write(&coff, binary.LittleEndian, uint32(0))      // TimeDateStamp
	_ = binary.Write(&coff, binary.LittleEndian, symTablePtr)    // PointerToSymbolTable
	_ = binary.Write(&coff, binary.LittleEndian, uint32(1))      // NumberOfSymbols
	_ = binary.Write(&coff, binary.LittleEndian, uint16(0))      // SizeOfOptionalHeader
	_ = binary.Write(&coff, binary.LittleEndian, uint16(0x0000)) // Characteristics

	// Section Header ".rsrc" (40 bytes)
	var secName [8]byte
	copy(secName[:], ".rsrc")
	coff.Write(secName[:])
	_ = binary.Write(&coff, binary.LittleEndian, uint32(0))                  // VirtualSize
	_ = binary.Write(&coff, binary.LittleEndian, uint32(0))                  // VirtualAddress
	_ = binary.Write(&coff, binary.LittleEndian, uint32(len(rsrcBytes)))     // SizeOfRawData
	_ = binary.Write(&coff, binary.LittleEndian, rawDataPtr)                 // PointerToRawData
	_ = binary.Write(&coff, binary.LittleEndian, relocPtr)                   // PointerToRelocations
	_ = binary.Write(&coff, binary.LittleEndian, uint32(0))                  // PointerToLinenumbers
	_ = binary.Write(&coff, binary.LittleEndian, uint16(len(leaves)))        // NumberOfRelocations
	_ = binary.Write(&coff, binary.LittleEndian, uint16(0))                  // NumberOfLinenumbers
	_ = binary.Write(&coff, binary.LittleEndian, uint32(0x40000040))         // INITIALIZED_DATA | MEM_READ

	// Section Data
	coff.Write(rsrcBytes)

	// Relocations (10 bytes each)
	for _, leaf := range leaves {
		_ = binary.Write(&coff, binary.LittleEndian, leaf.dataEntryOffset) // VirtualAddress
		_ = binary.Write(&coff, binary.LittleEndian, uint32(0))            // SymbolTableIndex (.rsrc)
		_ = binary.Write(&coff, binary.LittleEndian, uint16(0x0003))       // IMAGE_REL_AMD64_ADDR32NB
	}

	// Symbol Table (18 bytes: ".rsrc")
	coff.Write(secName[:])
	_ = binary.Write(&coff, binary.LittleEndian, uint32(0))    // Value
	_ = binary.Write(&coff, binary.LittleEndian, int16(1))     // SectionNumber (1-based)
	_ = binary.Write(&coff, binary.LittleEndian, uint16(0))    // Type
	_ = binary.Write(&coff, binary.LittleEndian, uint8(3))     // StorageClass (IMAGE_SYM_CLASS_STATIC)
	_ = binary.Write(&coff, binary.LittleEndian, uint8(0))     // NumberOfAuxSymbols

	// String Table (4 bytes: size = 4)
	_ = binary.Write(&coff, binary.LittleEndian, uint32(4))

	return coff.Bytes()
}

// PNGアイコンとバージョン1.0.1情報からWindows amd64用 .syso リソースを生成する
func writeWindowsSyso(pngPath, sysoPath string) error {
	f, err := os.Open(pngPath)
	if err != nil {
		return fmt.Errorf("アイコンPNGの読み込みに失敗しました (%s): %w", pngPath, err)
	}
	defer f.Close()

	srcImg, err := png.Decode(f)
	if err != nil {
		return fmt.Errorf("アイコンPNGのデコードに失敗しました: %w", err)
	}

	type iconVariant struct {
		size  int
		id    uint16
		bytes []byte
	}

	sizes := []int{16, 32, 48, 256}
	variants := make([]iconVariant, 0, len(sizes))
	var items []rsrcItem

	for i, sz := range sizes {
		resized := resizeImageBilinear(srcImg, sz, sz)
		var data []byte
		if sz == 256 {
			data, err = encodePNG(resized)
			if err != nil {
				return err
			}
		} else {
			data = encodeIconDIB(resized)
		}
		id := uint16(i + 1)
		variants = append(variants, iconVariant{size: sz, id: id, bytes: data})
		items = append(items, rsrcItem{
			typ:  rtIcon,
			id:   uint32(id),
			lang: 0x0409,
			data: data,
		})
	}

	// GRPICONDIR + GRPICONDIRENTRY
	var grp bytes.Buffer
	_ = binary.Write(&grp, binary.LittleEndian, uint16(0))              // idReserved
	_ = binary.Write(&grp, binary.LittleEndian, uint16(1))              // idType (1 = icon)
	_ = binary.Write(&grp, binary.LittleEndian, uint16(len(variants)))  // idCount
	for _, v := range variants {
		wByte := uint8(v.size)
		hByte := uint8(v.size)
		if v.size == 256 {
			wByte = 0
			hByte = 0
		}
		grp.WriteByte(wByte)
		grp.WriteByte(hByte)
		grp.WriteByte(0) // bColorCount
		grp.WriteByte(0) // bReserved
		_ = binary.Write(&grp, binary.LittleEndian, uint16(1))              // wPlanes
		_ = binary.Write(&grp, binary.LittleEndian, uint16(32))             // wBitCount
		_ = binary.Write(&grp, binary.LittleEndian, uint32(len(v.bytes)))   // dwBytesInRes
		_ = binary.Write(&grp, binary.LittleEndian, v.id)                   // nID
	}
	items = append(items, rsrcItem{
		typ:  rtGroupIcon,
		id:   1,
		lang: 0x0409,
		data: grp.Bytes(),
	})

	items = append(items, rsrcItem{
		typ:  rtVersion,
		id:   1,
		lang: 0x0411,
		data: buildVersionInfoResource(1, 0, 1, 0, "1.0.1"),
	})

	coff := buildRsrcCOFF(items)
	return os.WriteFile(sysoPath, coff, 0644)
}
