package hardwire

import (
	"fmt"
	"strings"

	"github.com/Heroes-Cyber-Security/Hardwire/backend/internal/synelia"
)

type packageGeometry struct {
	pins                                int
	pitch, width, length, column, drill float64
}

var packages = map[string]packageGeometry{
	"DIP-8":   {8, 2.54, 6.35, 9.65, 7.62, 0.8},
	"DIP-14":  {14, 2.54, 6.35, 19.30, 7.62, 0.8},
	"DIP-16":  {16, 2.54, 6.35, 21.33, 7.62, 0.8},
	"SOIC-8":  {8, 1.27, 3.90, 4.90, 5.40, 0},
	"SOIC-14": {14, 1.27, 3.90, 8.65, 5.40, 0},
	"SOIC-16": {16, 1.27, 3.90, 9.90, 5.40, 0},
}

type Footprint struct {
	Package string  `json:"package"`
	Pitch   float64 `json:"pitchMm"`
	Width   float64 `json:"widthMm"`
	Length  float64 `json:"lengthMm"`
	Pins    []Pin   `json:"pins"`
	Ports   []Port  `json:"ports"`
	KiCad   string  `json:"kicad"`
}

type Pin struct {
	Number    int     `json:"number"`
	Name      string  `json:"name"`
	Direction string  `json:"direction"`
	X         float64 `json:"xMm"`
	Y         float64 `json:"yMm"`
}

type Port struct {
	Name      string `json:"name"`
	Direction string `json:"direction"`
	Width     int    `json:"width"`
	MSB       int    `json:"msb"`
	LSB       int    `json:"lsb"`
}

func drawFootprint(name string, design synelia.Ports) (Footprint, error) {
	pkg := packages[name]
	result := Footprint{Package: name, Pitch: pkg.pitch, Width: pkg.width, Length: pkg.length}
	var signals []Pin
	for _, signal := range design {
		width := len(signal.Bits)
		if width == 0 || width > pkg.pins || !identifier.MatchString(signal.Name) {
			return Footprint{}, fmt.Errorf("unsupported chip port %q", signal.Name)
		}
		switch signal.Direction {
		case "input", "output", "inout":
		default:
			return Footprint{}, fmt.Errorf("unsupported direction for %q", signal.Name)
		}
		low, high := signal.Offset, signal.Offset+width-1
		msb, lsb, step := high, low, -1
		if signal.Upto != 0 {
			msb, lsb, step = low, high, 1
		}
		result.Ports = append(result.Ports, Port{signal.Name, signal.Direction, width, msb, lsb})
		for bit := 0; bit < width; bit++ {
			label := signal.Name
			if width > 1 || high != 0 {
				label = fmt.Sprintf("%s[%d]", label, msb+bit*step)
			}
			signals = append(signals, Pin{Name: label, Direction: signal.Direction})
		}
	}
	if len(signals) == 0 || len(signals) > pkg.pins-2 {
		return Footprint{}, fmt.Errorf("%s has room for %d signal pins, design has %d", name, pkg.pins-2, len(signals))
	}

	pins := make([]Pin, 0, pkg.pins)
	half := pkg.pins / 2
	for number := 1; number <= pkg.pins; number++ {
		pin := Pin{Name: "NC", Direction: "nc"}
		switch {
		case number == half:
			pin = Pin{Name: "GND", Direction: "power"}
		case number == pkg.pins:
			pin = Pin{Name: "VCC", Direction: "power"}
		case len(signals) > 0:
			pin, signals = signals[0], signals[1:]
		}
		row := number - 1
		pin.X = -pkg.column / 2
		if number > half {
			row = pkg.pins - number
			pin.X = pkg.column / 2
		}
		pin.Number = number
		pin.Y = (float64(row) - float64(half-1)/2) * pkg.pitch
		pins = append(pins, pin)
	}
	result.Pins = pins
	result.KiCad = kiCad(name, pkg, pins)
	return result, nil
}

func kiCad(name string, pkg packageGeometry, pins []Pin) string {
	var out strings.Builder
	fmt.Fprintf(&out, "(footprint \"Hardwire_%s\" (version 20240108) (generator hardwire)\n", name)
	out.WriteString("  (layer \"F.Cu\")\n")
	fmt.Fprintf(&out, "  (fp_rect (start %.3f %.3f) (end %.3f %.3f) (stroke (width 0.12) (type solid)) (fill none) (layer \"F.SilkS\"))\n",
		-pkg.width/2, -pkg.length/2, pkg.width/2, pkg.length/2)
	for _, pin := range pins {
		if pkg.drill > 0 {
			shape := "oval"
			if pin.Number == 1 {
				shape = "rect"
			}
			fmt.Fprintf(&out, "  (pad \"%d\" thru_hole %s (at %.3f %.3f) (size 1.7 1.7) (drill %.2f) (layers \"*.Cu\" \"*.Mask\"))\n",
				pin.Number, shape, pin.X, pin.Y, pkg.drill)
		} else {
			fmt.Fprintf(&out, "  (pad \"%d\" smd roundrect (at %.3f %.3f) (size 1.50 0.60) (layers \"F.Cu\" \"F.Paste\" \"F.Mask\") (roundrect_rratio 0.25))\n",
				pin.Number, pin.X, pin.Y)
		}
	}
	out.WriteString(")\n")
	return out.String()
}
