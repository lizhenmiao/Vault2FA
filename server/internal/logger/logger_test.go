package logger

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestDailyRotation(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "logs")
	now := time.Date(2026, 12, 31, 23, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	open := func() *DailyWriter {
		w := NewDailyWriter(dir)
		w.now = func() time.Time { return now }
		return w
	}
	w := open()
	write := func(line string) {
		t.Helper()
		if _, err := io.WriteString(w, line); err != nil {
			t.Fatal(err)
		}
	}
	write("before\n")
	now = now.Add(time.Second)
	write("after\n")
	w = open()
	write("restart\n")
	now = now.AddDate(0, 0, 2)
	write("later\n")
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 3 {
		t.Fatalf("logs: %v, %v", entries, err)
	}
	for name, want := range map[string]string{
		"2026-12-31.log": "before\n",
		"2027-01-01.log": "after\nrestart\n",
		"2027-01-03.log": "later\n",
	} {
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil || string(data) != want {
			t.Fatalf("%s: %q, %v", name, data, err)
		}
	}
}

func TestDailyRetryAndConcurrentWrites(t *testing.T) {
	dir := t.TempDir()
	w := NewDailyWriter(dir)
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	w.now = func() time.Time { return now }
	if _, err := io.WriteString(w, "first\n"); err != nil {
		t.Fatal(err)
	}
	now = now.AddDate(0, 0, 1)
	// 用同名目录模拟轮转失败。失败时不能把新日志写进昨天的文件。
	target := filepath.Join(dir, "2026-01-02.log")
	if err := os.Mkdir(target, 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := io.WriteString(w, "blocked\n"); err == nil {
		t.Fatal("expected rotation failure")
	}
	if err := os.Remove(target); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for range 32 {
		wg.Go(func() {
			if _, err := io.WriteString(w, "ok\n"); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	first, err := os.ReadFile(filepath.Join(dir, "2026-01-01.log"))
	if err != nil || string(first) != "first\n" {
		t.Fatalf("first: %q, %v", first, err)
	}
	next, err := os.ReadFile(target)
	if err != nil || string(next) != strings.Repeat("ok\n", 32) {
		t.Fatalf("next: %q, %v", next, err)
	}
}
