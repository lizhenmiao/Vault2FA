package brandicon

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestAssetStore(t *testing.T) {
	directory := t.TempDir()
	store, err := OpenAssetStore(filepath.Join(directory, "brand-icons"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	img := image.NewNRGBA(image.Rect(0, 0, 1, 1))
	img.SetNRGBA(0, 0, color.NRGBA{G: 255, A: 255})
	var encoded bytes.Buffer
	if err = png.Encode(&encoded, img); err != nil {
		t.Fatal(err)
	}
	data := encoded.Bytes()
	version := AssetVersion(data)

	var writes sync.WaitGroup
	for range 4 {
		writes.Go(func() {
			if got, err := store.Put(data); err != nil || got != version {
				t.Errorf("写入图标失败：%s %v", got, err)
			}
		})
	}
	writes.Wait()
	items, err := os.ReadDir(filepath.Join(directory, "brand-icons"))
	if err != nil || len(items) != 1 || items[0].Name() != version+".png" {
		t.Fatalf("相同内容应只生成一个 PNG：%v %v", items, err)
	}
	got, err := store.Read(version)
	if err != nil || !bytes.Equal(got, data) {
		t.Fatalf("图标读取失败：%v", err)
	}
	if _, err = store.Read("../brand-icons/" + version); err == nil {
		t.Fatal("应拒绝带目录的版本")
	}
	if _, err = store.Put([]byte("not a PNG")); err == nil {
		t.Fatal("应拒绝非 PNG")
	}
}
