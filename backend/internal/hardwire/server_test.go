package hardwire

import (
	"testing"

	"github.com/Heroes-Cyber-Security/Hardwire/backend/internal/synelia"
)

func TestPublicWaveform(t *testing.T) {
	wave := &synelia.Waveform{
		Signals: []synelia.Signal{
			{Name: "state", Scope: "solve_tb.dut", Trace: 0},
			{Name: "q", Scope: "solve_tb", Trace: 1},
			{Name: "alias_q", Scope: "solve_tb", Trace: 1},
		},
		Traces: [][]synelia.Change{{{Value: "secret"}}, {{Value: "10"}}},
	}
	got := publicWaveform(wave)
	if len(got.Signals) != 2 || len(got.Traces) != 1 ||
		got.Signals[0].Trace != 0 || got.Signals[1].Trace != 0 || got.Traces[0][0].Value != "10" {
		t.Fatalf("unexpected public recording: %+v", got)
	}
}

func TestAcceptedRequiresSuccessfulCompletion(t *testing.T) {
	for _, test := range []struct {
		ok, expected bool
		log          string
	}{
		{true, true, "HARDWIRE_PASS\nfinished"},
		{true, false, "finished early"},
		{true, false, "error: HARDWIRE_PASS"},
		{false, false, "HARDWIRE_PASS"},
	} {
		if got := accepted(&synelia.Simulation{OK: test.ok, RunLog: test.log}); got != test.expected {
			t.Errorf("accepted(%v, %q) = %v", test.ok, test.log, got)
		}
	}
}

func TestPlayerSourceBoundaries(t *testing.T) {
	for _, test := range []struct {
		name, source string
		probe, valid bool
	}{
		{"named connection", "chip dut(.q(q));", true, true},
		{"local capture", `$dumpfile("scope.vcd"); $dumpvars(1, solve_tb);`, true, true},
		{"path in capture", `$dumpfile("../scope.vcd");`, true, false},
		{"file read", "$readmemh(file, mem);", true, false},
		{"reference into chip", "assign q = dut /* a comment */ .state;", true, false},
		{"reference to judge", "assign q = module_tb.expected;", false, false},
		{"verdict emitted by player", `$display("HARDWIRE_PASS");`, false, false},
		{"include directive", "`include \"module_tb.v\"\n", false, false},
		{"compiler unit", "`timescale 1ns/1ps\n", true, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			if err := validateSource(test.source, test.probe); (err == nil) != test.valid {
				t.Errorf("validateSource(%q) = %v", test.source, err)
			}
		})
	}
}
