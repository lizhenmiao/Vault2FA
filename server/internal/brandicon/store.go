package brandicon

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"runtime"
)

// AssetStore 在指定目录读写按内容版本命名的 PNG。相同图片只占用一个文件。
type AssetStore struct {
	root *os.Root
}

// OpenAssetStore 创建图标目录，并限制文件操作到该目录内。
func OpenAssetStore(directory string) (*AssetStore, error) {
	if err := os.MkdirAll(directory, 0750); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(directory)
	if err != nil {
		return nil, err
	}
	return &AssetStore{root: root}, nil
}

// Close 释放图标目录的文件句柄。
func (s *AssetStore) Close() error {
	return s.root.Close()
}

// AssetVersion 计算图标链接及磁盘文件名使用的内容版本。
func AssetVersion(data []byte) string {
	digest := sha256.Sum256(data)
	return hex.EncodeToString(digest[:])
}

// ValidAssetVersion 只接受规范的 SHA-256 十六进制值。
func ValidAssetVersion(version string) bool {
	if len(version) != sha256.Size*2 {
		return false
	}
	for _, char := range version {
		if !(char >= '0' && char <= '9' || char >= 'a' && char <= 'f') {
			return false
		}
	}
	return true
}

var pngSignature = []byte("\x89PNG\r\n\x1a\n")

// Read 读取普通 PNG 文件，并核对文件是否仍与内容版本相符。
func (s *AssetStore) Read(version string) ([]byte, error) {
	if !ValidAssetVersion(version) {
		return nil, errors.New("图标版本格式错误")
	}
	filename := version + ".png"
	stat, err := s.root.Lstat(filename)
	if err != nil {
		return nil, err
	}
	if !stat.Mode().IsRegular() || stat.Size() > MaxInput {
		return nil, errors.New("图标文件类型或大小无效")
	}
	file, err := s.root.Open(filename)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, MaxInput+1))
	if err != nil {
		return nil, err
	}
	if len(data) > MaxInput || !bytes.HasPrefix(data, pngSignature) || AssetVersion(data) != version {
		return nil, errors.New("图标文件校验失败")
	}
	return data, nil
}

// Put 先落盘临时文件，再发布内容版本，供数据库建立引用。
func (s *AssetStore) Put(data []byte) (string, error) {
	if len(data) > MaxInput || !bytes.HasPrefix(data, pngSignature) {
		return "", errors.New("图标必须是已验证的 PNG")
	}
	version := AssetVersion(data)
	if _, err := s.Read(version); err == nil {
		return version, s.syncDirectory()
	}

	temporary := ".brand-" + rand.Text() + ".tmp"
	file, err := s.root.OpenFile(temporary, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0640)
	if err != nil {
		return "", err
	}
	defer s.root.Remove(temporary)
	_, err = file.Write(data)
	if err == nil {
		err = file.Sync()
	}
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return "", err
	}
	if err = s.root.Rename(temporary, version+".png"); err != nil {
		// 并发写入相同图标时，可以复用另一个写入者已经发布的文件。
		if _, readErr := s.Read(version); readErr != nil {
			return "", err
		}
	}
	return version, s.syncDirectory()
}

func (s *AssetStore) syncDirectory() error {
	// Windows 不支持通过 Go 文件句柄同步目录，图片内容已在关闭前同步。
	if runtime.GOOS == "windows" {
		return nil
	}
	directory, err := s.root.Open(".")
	if err != nil {
		return err
	}
	defer directory.Close()
	return directory.Sync()
}
