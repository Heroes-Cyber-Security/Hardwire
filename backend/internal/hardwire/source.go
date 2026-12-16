package hardwire

import (
	"errors"
	"regexp"
	"strings"
)

var (
	timescale   = regexp.MustCompile("^`timescale[ \t]+(?:1|10|100)[ \t]*(?:fs|ps|ns|us|ms|s)[ \t]*/[ \t]*(?:1|10|100)[ \t]*(?:fs|ps|ns|us|ms|s)[ \t\r]*(?:\n|$)")
	namedPort   = regexp.MustCompile(`^\.[[:space:]]*[A-Za-z_][A-Za-z0-9_]*[[:space:]]*\(`)
	dumpFile    = regexp.MustCompile(`^\$dumpfile[[:space:]]*\([[:space:]]*"[A-Za-z0-9_-]{1,48}\.vcd"[[:space:]]*\)`)
	realLiteral = regexp.MustCompile(`^[0-9][0-9_]*\.[0-9][0-9_]*(?:[eE][+-]?[0-9][0-9_]*)?`)
)

var forbidden = map[string]bool{
	"alias": true, "bind": true, "config": true, "defparam": true, "export": true,
	"force": true, "import": true, "include": true, "library": true, "release": true,
}

var commonCalls = map[string]bool{
	"$bits": true, "$clog2": true, "$signed": true, "$unsigned": true,
}

var probeCalls = map[string]bool{
	"$dumpvars": true, "$dumpflush": true, "$dumpoff": true, "$dumpon": true, "$finish": true,
}

// Accept a standalone HDL subset. Testbenches can record a VCD in the simulation
// directory. Player files cannot open other files, invoke external code, or reach
// into the DUT or judge through hierarchical references.
func validateSource(source string, probe bool) error {
	const atoms = "'#()[]{}+-*/%~!&|^?:=<>;, @"
	previous := byte(0)
	for source != "" {
		switch {
		case strings.ContainsRune(" \t\r\n", rune(source[0])):
			source = source[1:]
			continue
		case strings.HasPrefix(source, "//"):
			_, source, _ = strings.Cut(source, "\n")
			continue
		case strings.HasPrefix(source, "/*"):
			var closed bool
			_, source, closed = strings.Cut(source[2:], "*/")
			if !closed {
				return errors.New("Unterminated block comment.")
			}
			continue
		case source[0] == '`':
			directive := timescale.FindString(source)
			if directive == "" {
				return errors.New("Only the timescale compiler directive is supported.")
			}
			source = source[len(directive):]
			continue
		case source[0] == '.':
			match := namedPort.FindString(source)
			if match == "" || (previous != '(' && previous != ',') {
				return errors.New("Use named port connections and access the chip through its public pins.")
			}
			source, previous = source[len(match):], '('
		case probe && strings.HasPrefix(source, "$dumpfile"):
			match := dumpFile.FindString(source)
			if match == "" {
				return errors.New("Give $dumpfile a local .vcd filename such as \"probe.vcd\".")
			}
			source, previous = source[len(match):], ')'
		case wordChar(source[0]) || source[0] == '$':
			if match := realLiteral.FindString(source); match != "" {
				source, previous = source[len(match):], '0'
				continue
			}
			end := 1
			for end < len(source) && wordChar(source[end]) {
				end++
			}
			token := source[:end]
			if forbidden[token] || (token[0] == '$' && !commonCalls[token] && !(probe && probeCalls[token])) {
				return errors.New("This Verilog construct is unavailable in player files.")
			}
			source, previous = source[end:], token[0]
		case strings.ContainsRune(atoms, rune(source[0])):
			source, previous = source[1:], source[0]
		default:
			return errors.New("This Verilog character is unavailable in player files.")
		}
	}
	return nil
}

func wordChar(char byte) bool {
	return (char >= 'A' && char <= 'Z') || (char >= 'a' && char <= 'z') ||
		(char >= '0' && char <= '9') || char == '_'
}
