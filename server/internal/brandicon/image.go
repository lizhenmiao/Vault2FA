package brandicon

import (
	"bytes"
	"encoding/binary"
	"encoding/xml"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	"image/png"
	"io"
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/fyne-io/image/ico"
	"github.com/fyne-io/oksvg"
	"github.com/srwiley/rasterx"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const size = 96

var (
	errImage  = errors.New("无法读取图标，请上传可用的 PNG、JPEG、WebP、GIF、ICO 或静态 SVG")
	svgNumber = regexp.MustCompile(`[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?`)
	svgSizing = regexp.MustCompile(`\s+(width|height)\s*=\s*("[^"]*"|'[^']*')`)
)

func validDimensions(w, h int) bool {
	return w > 0 && h > 0 && w <= 2048 && h <= 2048 && w*h <= 2048*1024
}

func icoImage(body []byte) (image.Image, error) {
	if len(body) < 22 {
		return nil, errImage
	}
	entries := int(binary.LittleEndian.Uint16(body[4:6]))
	if entries < 1 || entries > 32 || 6+entries*16 > len(body) {
		return nil, errImage
	}
	var best image.Image
	for i := range entries {
		entry := body[6+i*16 : 22+i*16]
		length := uint64(binary.LittleEndian.Uint32(entry[8:12]))
		offset := uint64(binary.LittleEndian.Uint32(entry[12:16]))
		if offset < uint64(6+entries*16) || offset+length > uint64(len(body)) || length < 8 {
			continue
		}
		frame := body[offset : offset+length]
		var img image.Image
		var err error
		if bytes.HasPrefix(frame, []byte("\x89PNG\r\n\x1a\n")) {
			cfg, cfgErr := png.DecodeConfig(bytes.NewReader(frame))
			if cfgErr != nil || !validDimensions(cfg.Width, cfg.Height) || cfg.Width > 256 || cfg.Height > 256 {
				continue
			}
			img, err = png.Decode(bytes.NewReader(frame))
		} else {
			if len(frame) < 40 || binary.LittleEndian.Uint32(frame[:4]) != 40 {
				continue
			}
			w := int(binary.LittleEndian.Uint32(frame[4:8]))
			h := int(binary.LittleEndian.Uint32(frame[8:12]))
			bits := int(binary.LittleEndian.Uint16(frame[14:16]))
			if w < 1 || w > 256 || h < 2 || h > 512 || h%2 != 0 || binary.LittleEndian.Uint32(frame[16:20]) != 0 ||
				(bits != 1 && bits != 4 && bits != 8 && bits != 24 && bits != 32) {
				continue
			}
			one := make([]byte, 22+len(frame))
			copy(one, body[:6])
			binary.LittleEndian.PutUint16(one[4:6], 1)
			copy(one[6:22], entry)
			one[6], one[7] = byte(w), byte(h/2)
			binary.LittleEndian.PutUint32(one[18:22], 22)
			copy(one[22:], frame)
			img, err = ico.Decode(bytes.NewReader(one))
		}
		if err == nil && (best == nil || img.Bounds().Dx() > best.Bounds().Dx()) {
			best = img
		}
	}
	if best == nil {
		return nil, errImage
	}
	return best, nil
}

func validateSVG(body []byte) error {
	if len(body) > 96<<10 {
		return errSize
	}
	decoder := xml.NewDecoder(bytes.NewReader(body))
	depth, count, paths := 0, 0, 0
	for {
		node, err := decoder.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return errImage
		}
		switch tag := node.(type) {
		case xml.Directive:
			return errImage
		case xml.StartElement:
			count++
			depth++
			if count > 500 || depth > 24 || (count == 1 && tag.Name.Local != "svg") {
				return errImage
			}
			switch tag.Name.Local {
			case "svg", "g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line", "title", "desc", "defs", "linearGradient", "radialGradient", "stop":
			default:
				return errImage
			}
			if tag.Name.Space != "" && tag.Name.Space != "http://www.w3.org/2000/svg" {
				return errImage
			}
			for _, a := range tag.Attr {
				name := strings.ToLower(a.Name.Local)
				val := strings.ToLower(a.Value)
				if name == "href" || strings.HasPrefix(name, "on") || strings.Contains(val, "@import") ||
					(strings.Contains(val, "url(") && !strings.Contains(val, "url(#")) {
					return errImage
				}
				switch name {
				case "d", "points", "transform", "gradienttransform", "viewbox", "width", "height", "x", "y", "r", "rx", "ry", "cx", "cy", "x1", "x2", "y1", "y2", "stroke-width":
					values := svgNumber.FindAllString(a.Value, 6001)
					paths += len(values)
					if paths > 6000 {
						return errImage
					}
					for _, raw := range values {
						value, err := strconv.ParseFloat(raw, 64)
						if err != nil || math.Abs(value) > 100000 {
							return errImage
						}
					}
				}
			}
		case xml.EndElement:
			depth--
		}
	}
	if count == 0 || depth != 0 {
		return errImage
	}
	return nil
}

func fitted(w, h float64) (float64, float64) {
	scale := float64(size) / max(w, h)
	return math.Max(1, math.Round(w*scale)), math.Max(1, math.Round(h*scale))
}

func rasterSVG(body []byte, dst *image.NRGBA) error {
	if err := validateSVG(body); err != nil {
		return err
	}
	// 目录服务用 em 定义展示尺寸，栅格化应使用 SVG 自身的 viewBox。
	rootStart := bytes.Index(body, []byte("<svg"))
	if rootStart >= 0 {
		rootEnd := bytes.IndexByte(body[rootStart:], '>') + rootStart
		if rootEnd > rootStart && bytes.Contains(body[rootStart:rootEnd], []byte("viewBox")) {
			adjusted := svgSizing.ReplaceAll(body[rootStart:rootEnd], nil)
			body = bytes.Join([][]byte{body[:rootStart], adjusted, body[rootEnd:]}, nil)
		}
	}
	icon, err := oksvg.ReadReplacingCurrentColor(bytes.NewReader(body), "#20283a", oksvg.IgnoreErrorMode)
	if err != nil || len(icon.SVGPaths) == 0 {
		return errImage
	}
	w, h := icon.ViewBox.W, icon.ViewBox.H
	if w < 0.01 || h < 0.01 || w > 100000 || h > 100000 || math.IsNaN(w+h) {
		return errImage
	}
	w, h = fitted(w, h)
	icon.SetTarget((size-w)/2, (size-h)/2, w, h)
	scanner := rasterx.NewScannerGV(size, size, dst, dst.Bounds())
	icon.Draw(rasterx.NewDasher(size, size, scanner), 1)
	return nil
}

// PNG 解码有边界的输入，统一生成透明背景的静态 PNG。
func PNG(body []byte) (result []byte, err error) {
	defer func() {
		if recover() != nil {
			result, err = nil, errImage
		}
	}()
	if len(body) > MaxInput {
		return nil, errSize
	}
	if len(body) == 0 {
		return nil, errImage
	}
	dst := image.NewNRGBA(image.Rect(0, 0, size, size))
	if bytes.HasPrefix(bytes.TrimSpace(body), []byte("<")) {
		if err = rasterSVG(body, dst); err != nil {
			return nil, err
		}
	} else {
		var img image.Image
		if bytes.HasPrefix(body, []byte{0, 0, 1, 0}) {
			img, err = icoImage(body)
		} else {
			cfg, _, cfgErr := image.DecodeConfig(bytes.NewReader(body))
			if cfgErr != nil || !validDimensions(cfg.Width, cfg.Height) {
				return nil, errImage
			}
			img, _, err = image.Decode(bytes.NewReader(body))
		}
		if err != nil {
			return nil, errImage
		}
		w, h := fitted(float64(img.Bounds().Dx()), float64(img.Bounds().Dy()))
		x, y := (size-int(w))/2, (size-int(h))/2
		draw.ApproxBiLinear.Scale(dst, image.Rect(x, y, x+int(w), y+int(h)), img, img.Bounds(), draw.Src, nil)
	}
	// 驳回空白图形，避免渲染器无法识别部分 SVG 时生成不可见的图标。
	for i := 3; i < len(dst.Pix); i += 4 {
		if dst.Pix[i] != 0 {
			buf := new(bytes.Buffer)
			err = png.Encode(buf, dst)
			return buf.Bytes(), err
		}
	}
	return nil, errImage
}
