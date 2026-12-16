package logger

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// DailyWriter 按本地日期追加日志，跨天后第一条日志会创建当天的文件。
type DailyWriter struct {
	mu     sync.Mutex
	dir    string
	now    func() time.Time
	warned bool
}

func NewDailyWriter(dir string) *DailyWriter {
	return &DailyWriter{dir: dir, now: time.Now}
}

func (w *DailyWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	name := w.now().Format(time.DateOnly) + ".log"
	n, err := w.appendFile(filepath.Join(w.dir, name), p)
	// 标准 log 忽略写入错误。直接报告到 stderr，避免递归调用 log。
	if err != nil && !w.warned {
		fmt.Fprintln(os.Stderr, "写入日志文件失败，控制台仍可查看日志，将在下次写入时重试:", err)
	}
	w.warned = err != nil
	return n, err
}

// 每条写完即关闭，避免 Windows 宿主机查看或归档挂载目录时被长时间占用。
func (w *DailyWriter) appendFile(path string, p []byte) (int, error) {
	if err := os.MkdirAll(w.dir, 0750); err != nil {
		return 0, err
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0640)
	if err != nil {
		return 0, err
	}
	n, err := file.Write(p)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	return n, err
}

func Info(format string, v ...interface{}) {
	log.Printf("[INFO] "+format, v...)
}

func Error(format string, v ...interface{}) {
	log.Printf("[ERROR] "+format, v...)
}
