package httpapi

import (
	"strings"
	"testing"

	"github.com/motion/server/internal/model"
)

func TestSanitizeTool(t *testing.T) {
	if got := sanitizeTool(nil); got != nil {
		t.Fatalf("nil tool should stay nil, got %#v", got)
	}
	if got := sanitizeTool(&model.ToolData{Kind: "nope"}); got != nil {
		t.Fatalf("unknown kind should be dropped, got %#v", got)
	}

	tool := sanitizeTool(&model.ToolData{Kind: "base64", Input: "aGVsbG8=", Direction: "sideways", FromBase: 99, URLSafe: true})
	if tool == nil || tool.Input != "aGVsbG8=" || !tool.URLSafe {
		t.Fatalf("base64 tool should keep its input and options: %#v", tool)
	}
	if tool.Direction != "encode" {
		t.Fatalf("unknown direction should fall back to encode, got %q", tool.Direction)
	}
	if tool.FromBase != 10 {
		t.Fatalf("out-of-range base should fall back to 10, got %d", tool.FromBase)
	}

	cipher := sanitizeTool(&model.ToolData{Kind: "cipher", Input: "secret plaintext", Direction: "decode", CipherDirection: "decrypt", FromBase: 16})
	if cipher == nil || cipher.Input != "" {
		t.Fatalf("cipher input must never be persisted: %#v", cipher)
	}
	if cipher.Direction != "decode" || cipher.CipherDirection != "decrypt" {
		t.Fatalf("directions should survive, got %q / %q", cipher.Direction, cipher.CipherDirection)
	}
	if got := sanitizeTool(&model.ToolData{Kind: "cipher", CipherDirection: "sideways"}); got == nil || got.CipherDirection != "encrypt" {
		t.Fatalf("unknown cipher direction should fall back to encrypt: %#v", got)
	}

	long := sanitizeTool(&model.ToolData{Kind: "time", Input: strings.Repeat("1", 25000)})
	if long == nil || len([]rune(long.Input)) != 20000 {
		t.Fatalf("input should be truncated to 20000 runes, got %d", len([]rune(long.Input)))
	}
}
