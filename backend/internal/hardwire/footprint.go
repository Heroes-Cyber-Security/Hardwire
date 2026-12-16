package hardwire

import (
	"fmt"
	"math"
	"strings"

	"github.com/Heroes-Cyber-Security/Hardwire/backend/internal/synelia"
)

type packageGeometry struct {
	pins                                int
	pitch, width, length, column, drill float64
}

type pcbPoint [2]float64

// PackageDrawing is the public package geometry in millimeters, centered on the footprint origin.
type PackageDrawing struct {
	PinCount    int            `json:"pinCount"`
	Pitch       float64        `json:"pitchMm"`
	RowSpan     float64        `json:"rowSpanMm"`
	PadSize     [2]float64     `json:"padSizeMm"`
	Drill       float64        `json:"drillMm"`
	Fabrication [5]pcbPoint    `json:"fabrication"`
	Courtyard   [2]float64     `json:"courtyardHalfSizeMm"`
	Silkscreen  [2][2]pcbPoint `json:"silkscreen"`
	LabelOffset float64        `json:"labelOffsetMm"`
}

func (pkg packageGeometry) drawing() PackageDrawing {
	padWidth, padHeight := 1.50, 0.60
	if pkg.drill > 0 {
		padWidth, padHeight = 1.70, 1.70
	}
	bodyX, bodyY := pkg.width/2, pkg.length/2
	padsX := (pkg.column + padWidth) / 2
	padsY := (float64(pkg.pins/2-1)*pkg.pitch + padHeight) / 2
	chamfer := min(1, pkg.width/4)
	// Allow 0.20 mm between exposed pads and the edge of a 0.12 mm silkscreen stroke.
	silkY := max(bodyY+0.12, padsY+0.26)
	courtyardX := math.Ceil((max(bodyX, padsX)+0.25)*100) / 100
	courtyardY := math.Ceil((silkY+0.06+0.25)*100) / 100
	return PackageDrawing{
		PinCount: pkg.pins, Pitch: pkg.pitch, RowSpan: pkg.column,
		PadSize: [2]float64{padWidth, padHeight}, Drill: pkg.drill,
		Fabrication: [5]pcbPoint{
			{-bodyX + chamfer, -bodyY}, {bodyX, -bodyY}, {bodyX, bodyY},
			{-bodyX, bodyY}, {-bodyX, -bodyY + chamfer},
		},
		Courtyard: [2]float64{courtyardX, courtyardY},
		Silkscreen: [2][2]pcbPoint{
			{{-max(bodyX, padsX), -silkY}, {bodyX, -silkY}},
			{{-bodyX, silkY}, {bodyX, silkY}},
		},
		LabelOffset: courtyardY + 0.9,
	}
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
	result.KiCad = kiCad(name, pkg.drawing(), pins)
	return result, nil
}

func kiCad(name string, drawing PackageDrawing, pins []Pin) string {
	var out strings.Builder
	fmt.Fprintf(&out, "(footprint \"Hardwire_%s\" (version 20240108) (generator \"hardwire\")\n", name)
	out.WriteString("  (layer \"F.Cu\")\n")
	fmt.Fprintf(&out, "  (property \"Reference\" \"REF**\" (at 0 %.3f 0) (layer \"F.SilkS\") (effects (font (size 1 1) (thickness 0.15))))\n", -drawing.LabelOffset)
	fmt.Fprintf(&out, "  (property \"Value\" %q (at 0 %.3f 0) (layer \"F.Fab\") (effects (font (size 1 1) (thickness 0.15))))\n", name, drawing.LabelOffset)
	kind := "smd"
	if drawing.Drill > 0 {
		kind = "through_hole"
	}
	fmt.Fprintf(&out, "  (attr %s)\n", kind)

	line := func(from, to pcbPoint, width float64, layer string) {
		fmt.Fprintf(&out, "  (fp_line (start %.3f %.3f) (end %.3f %.3f) (stroke (width %.2f) (type solid)) (layer %q))\n",
			from[0], from[1], to[0], to[1], width, layer)
	}
	for i, from := range drawing.Fabrication {
		line(from, drawing.Fabrication[(i+1)%len(drawing.Fabrication)], 0.10, "F.Fab")
	}
	for _, segment := range drawing.Silkscreen {
		line(segment[0], segment[1], 0.12, "F.SilkS")
	}
	x, y := drawing.Courtyard[0], drawing.Courtyard[1]
	corners := [4]pcbPoint{{-x, -y}, {x, -y}, {x, y}, {-x, y}}
	for i, corner := range corners {
		line(corner, corners[(i+1)%len(corners)], 0.05, "F.CrtYd")
	}

	padWidth, padHeight := drawing.PadSize[0], drawing.PadSize[1]
	for _, pin := range pins {
		if drawing.Drill > 0 {
			shape := "circle"
			if pin.Number == 1 {
				shape = "rect"
			}
			fmt.Fprintf(&out, "  (pad \"%d\" thru_hole %s (at %.3f %.3f) (size %.2f %.2f) (drill %.2f) (layers \"*.Cu\" \"*.Mask\"))\n",
				pin.Number, shape, pin.X, pin.Y, padWidth, padHeight, drawing.Drill)
		} else {
			fmt.Fprintf(&out, "  (pad \"%d\" smd roundrect (at %.3f %.3f) (size %.2f %.2f) (layers \"F.Cu\" \"F.Paste\" \"F.Mask\") (roundrect_rratio 0.25))\n",
				pin.Number, pin.X, pin.Y, padWidth, padHeight)
		}
	}
	out.WriteString(")\n")
	return out.String()
}
