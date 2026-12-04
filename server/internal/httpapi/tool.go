package httpapi

import "github.com/motion/server/internal/model"

var toolKinds = map[string]bool{
	"time":   true,
	"base64": true,
	"url":    true,
	"cipher": true,
	"radix":  true,
}

// sanitizeTool keeps the toolbox block small and predictable. Cipher input is
// dropped on purpose: plaintext and passphrases never leave the browser.
func sanitizeTool(tool *model.ToolData) *model.ToolData {
	if tool == nil || !toolKinds[tool.Kind] {
		return nil
	}
	out := &model.ToolData{
		Kind:            tool.Kind,
		Input:           truncateRunes(tool.Input, 20000),
		Direction:       tool.Direction,
		CipherDirection: tool.CipherDirection,
		URLSafe:         tool.URLSafe,
		FromBase:        tool.FromBase,
	}
	if out.Direction != "encode" && out.Direction != "decode" {
		out.Direction = "encode"
	}
	if out.CipherDirection != "encrypt" && out.CipherDirection != "decrypt" {
		out.CipherDirection = "encrypt"
	}
	if out.FromBase < 2 || out.FromBase > 36 {
		out.FromBase = 10
	}
	if out.Kind == "cipher" {
		out.Input = ""
	}
	return out
}
