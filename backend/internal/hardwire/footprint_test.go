package hardwire

import (
	"encoding/json"
	"math"
	"strings"
	"testing"

	"github.com/Heroes-Cyber-Security/Hardwire/backend/internal/synelia"
)

func TestKiCadPackageDrawing(t *testing.T) {
	for name, pkg := range packages {
		t.Run(name, func(t *testing.T) {
			drawing := pkg.drawing()
			footprint, err := drawFootprint(name, synelia.Ports{
				{Name: "clk", Direction: "input", Bits: []json.RawMessage{json.RawMessage("2")}},
			})
			if err != nil {
				t.Fatal(err)
			}
			if len(footprint.Pins) != drawing.PinCount {
				t.Fatalf("got %d pads, want %d", len(footprint.Pins), drawing.PinCount)
			}
			for _, pin := range footprint.Pins {
				padRight := math.Abs(pin.X) + drawing.PadSize[0]/2
				padBottom := math.Abs(pin.Y) + drawing.PadSize[1]/2
				if padRight+0.25 > drawing.Courtyard[0]+1e-9 || padBottom+0.25 > drawing.Courtyard[1]+1e-9 {
					t.Errorf("courtyard does not clear pad %d", pin.Number)
				}
				if padBottom+0.26 > drawing.Silkscreen[1][0][1]+1e-9 {
					t.Errorf("silkscreen does not clear pad %d", pin.Number)
				}
			}
			export := footprint.KiCad
			if strings.Count(export, `(layer "F.Fab")`) != 6 ||
				strings.Count(export, `(layer "F.SilkS")`) != 3 ||
				strings.Count(export, `(layer "F.CrtYd")`) != 4 {
				t.Fatal("incorrect KiCad fabrication, silkscreen or courtyard geometry")
			}
			pinOne := `(pad "1" smd roundrect`
			if drawing.Drill > 0 {
				pinOne = `(pad "1" thru_hole rect`
			}
			if !strings.Contains(export, pinOne) {
				t.Errorf("KiCad export does not contain %s", pinOne)
			}
		})
	}
}
