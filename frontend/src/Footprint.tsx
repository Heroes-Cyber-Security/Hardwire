import { DownloadSimpleIcon, GridFourIcon, ListBulletsIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { download } from './api'
import type { Direction, Footprint as PCB, PackageDrawing, Pin } from './api'

const labels: Record<Direction, string> = {
  input: 'Input', output: 'Output', inout: 'Bidirectional', power: 'Power', nc: 'Unconnected',
}

interface FootprintProps {
  packageName: string
  reference: string
  drawing: PackageDrawing
  footprint?: PCB
  onSignal: (signal?: string) => void
}

type DrawingPin = Pick<Pin, 'number' | 'xMm' | 'yMm'> & Partial<Pick<Pin, 'name' | 'direction'>>

function mm(value: number) {
  return `calc(${value} * var(--mm))`
}

export function Footprint({ packageName, reference, drawing, footprint, onSignal }: FootprintProps) {
  const [mode, setMode] = useState<'board' | 'pins'>('board')
  const [pinNumber, setPinNumber] = useState<number>()
  const count = drawing.pinCount
  const half = count / 2
  const pads: DrawingPin[] = footprint?.pins ?? Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    xMm: drawing.rowSpanMm / 2 * (index < half ? -1 : 1),
    yMm: ((index < half ? index : count - index - 1) - (half - 1) / 2) * drawing.pitchMm,
  }))
  const [courtX, courtY] = drawing.courtyardHalfSizeMm
  const cornerLength = Math.min(courtX, courtY) * 0.3
  const bodyLeft = Math.min(...drawing.fabrication.map(([x]) => x))
  const [padWidth, padHeight] = drawing.padSizeMm
  const selected = footprint?.pins.find((pin) => pin.number === pinNumber)

  function selectPin(pin: DrawingPin) {
    const next = selected?.number === pin.number ? undefined : pin
    setPinNumber(next?.number)
    onSignal(next?.name?.replace(/\[\d+\]$/, ''))
  }

  function renderPin(pin: DrawingPin) {
    const style = {
      '--pad-x': mm(pin.xMm), '--pad-y': mm(pin.yMm),
      '--pin-to-courtyard': mm(courtX - Math.abs(pin.xMm)),
    } as CSSProperties
    const className = `drawing-pin ${pin.xMm < 0 ? 'pad-left' : 'pad-right'}${pin.number === 1 ? ' pad-one' : ''}`
    const symbols = <>
      <span className="pad-copper"><span className="pad-number">{pin.number}</span></span>
      {pin.name && <span className="pad-name">{pin.name}</span>}
    </>
    if (!pin.direction) {
      return <span key={pin.number} style={style} className={className}>{symbols}</span>
    }
    return (
      <button key={pin.number} type="button" style={style} className={`${className} ${pin.direction}`}
        aria-label={`Pin ${pin.number}, ${pin.name}, ${labels[pin.direction]}`}
        aria-pressed={selected?.number === pin.number}
        onClick={() => selectPin(pin)}>
        {symbols}
      </button>
    )
  }

  return (
    <section className="footprint-panel" aria-label="Chip footprint">
      {footprint && <div className="artifact-toolbar">
        <div className="artifact-controls" role="group" aria-label="Footprint view">
          <button className="tool-button" type="button" title="Package view" aria-label="Package view"
            aria-pressed={mode === 'board'} onClick={() => setMode('board')}><GridFourIcon /> Package</button>
          <button className="tool-button" type="button" title="Pin table" aria-label="Pin table"
            aria-pressed={mode === 'pins'} onClick={() => setMode('pins')}><ListBulletsIcon /> Pins</button>
        </div>
        <button type="button" className="icon-button" title="Download KiCad footprint"
          aria-label="Download KiCad footprint"
          onClick={() => download(reference + '.kicad_mod', footprint.kicad)}>
          <DownloadSimpleIcon />
        </button>
      </div>}
      {mode === 'pins' && footprint ? (
        <div className="pin-table-wrap">
          <table className="pin-table">
            <thead><tr><th>Pin</th><th>Signal</th><th>Direction</th><th>X (mm)</th><th>Y (mm)</th></tr></thead>
            <tbody>{footprint.pins.map((pin) => (
              <tr key={pin.number} data-direction={pin.direction} data-selected={selected?.number === pin.number || undefined}>
                <td>{String(pin.number).padStart(2, '0')}</td>
                <td><button className="pin-table-signal" type="button" aria-pressed={selected?.number === pin.number}
                  onClick={() => selectPin(pin)}>{pin.name}</button></td><td>{labels[pin.direction]}</td>
                <td>{pin.xMm.toFixed(2)}</td><td>{pin.yMm.toFixed(2)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className={`cad-canvas${drawing.drillMm > 0 ? ' cad-through-hole' : ''}`}>
          <div className="cad-package" style={{
            '--court-width-mm': 2 * courtX, '--court-height-mm': 2 * courtY,
            '--pad-width': mm(padWidth), '--pad-height': mm(padHeight),
            '--pad-pitch': mm(drawing.pitchMm), '--pad-drill': mm(drawing.drillMm),
            '--pad-radius': mm(Math.min(padWidth, padHeight) * 0.25),
            '--label-gap': mm(drawing.labelOffsetMm - courtY),
          } as CSSProperties}>
            <svg className="pcb-outline" viewBox={`${-courtX} ${-courtY} ${2 * courtX} ${2 * courtY}`} aria-hidden="true">
              <polygon className="pcb-fabrication" points={drawing.fabrication.map((point) => point.join(',')).join(' ')} />
              {drawing.silkscreen.map(([from, to]) => (
                <line key={from.join(',')} className="pcb-silkscreen"
                  x1={Math.max(bodyLeft, from[0])} y1={from[1]} x2={to[0]} y2={to[1]} />
              ))}
              <rect className="pcb-courtyard" x={-courtX} y={-courtY} width={2 * courtX} height={2 * courtY} />
              {[-1, 1].flatMap((x) => [-1, 1].map((y) => (
                <path key={`${x},${y}`} className="pcb-corner"
                  d={`M ${x * (courtX - cornerLength)} ${y * courtY} H ${x * courtX} V ${y * (courtY - cornerLength)}`} />
              )))}
              <circle className="pcb-pin-one" cx={-courtX} cy={-courtY - 0.48} r="0.13" />
            </svg>
            <span className="pcb-value">{packageName}</span>
            <span className="pcb-reference">U1</span>
            {pads.map(renderPin)}
          </div>
        </div>
      )}
      <div className="pin-readout" aria-live="polite">
        {selected ? <p><span>Pin {selected.number}</span><strong>{selected.name}</strong>
          <span>{labels[selected.direction]}</span></p>
          : footprint && <p>Select a pin to inspect its signal.</p>}
      </div>
    </section>
  )
}
