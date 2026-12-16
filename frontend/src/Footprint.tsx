import { DownloadSimpleIcon, GridFourIcon, ListBulletsIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { download } from './api'
import type { Direction, Footprint as PCB, Pin } from './api'

const labels: Record<Direction, string> = {
  input: 'Input', output: 'Output', inout: 'Bidirectional', power: 'Power', nc: 'Unconnected',
}

interface FootprintProps {
  packageName: string
  reference: string
  footprint?: PCB
}

type DrawingPin = Pick<Pin, 'number' | 'xMm' | 'yMm'> & Partial<Pick<Pin, 'name' | 'direction'>>

function mm(value: number) {
  return `calc(${value} * var(--mm))`
}

export function Footprint({ packageName, reference, footprint }: FootprintProps) {
  const [mode, setMode] = useState<'board' | 'pins'>('board')
  const [pinNumber, setPinNumber] = useState<number>()
  const count = footprint?.pins.length ?? (Number(packageName.split('-').at(-1)) || 14)
  const surfaceMount = packageName.startsWith('SOIC')
  const pitch = footprint?.pitchMm ?? (surfaceMount ? 1.27 : 2.54)
  const half = count / 2
  const pads: DrawingPin[] = footprint?.pins ?? Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    xMm: (surfaceMount ? 2.7 : 3.81) * (index < half ? -1 : 1),
    yMm: ((index < half ? index : count - index - 1) - (half - 1) / 2) * pitch,
  }))
  const width = footprint?.widthMm ?? (surfaceMount ? 3.9 : 6.35)
  const length = footprint?.lengthMm ?? (half - 1) * pitch + (surfaceMount ? 1.08 : 2.8)
  const rowSpan = Math.max(...pads.map((pin) => pin.xMm)) - Math.min(...pads.map((pin) => pin.xMm))
  const selected = footprint?.pins.find((pin) => pin.number === pinNumber)

  function renderPin(pin: DrawingPin) {
    const style = { '--pad-x': mm(pin.xMm), '--pad-y': mm(pin.yMm) } as CSSProperties
    const className = `drawing-pin ${pin.xMm < 0 ? 'pad-left' : 'pad-right'}${pin.number === 1 ? ' pad-one' : ''}`
    const symbols = <>
      <span className="pad-number">{pin.number}</span>
      {pin.name && <span className="pad-name">{pin.name}</span>}
    </>
    if (!pin.direction) {
      return <span key={pin.number} style={style} className={className}>{symbols}</span>
    }
    return (
      <button key={pin.number} type="button" style={style} className={`${className} ${pin.direction}`}
        aria-label={`Pin ${pin.number}, ${pin.name}, ${labels[pin.direction]}`}
        aria-pressed={selected?.number === pin.number}
        onClick={() => setPinNumber((number) => number === pin.number ? undefined : pin.number)}>
        {symbols}
      </button>
    )
  }

  return (
    <section className="footprint-panel" aria-label="Chip footprint">
      {footprint && <div className="artifact-toolbar">
        <div className="artifact-controls" role="group" aria-label="Footprint view">
          <button className="icon-button" type="button" title="Package view" aria-label="Package view"
            aria-pressed={mode === 'board'} onClick={() => setMode('board')}><GridFourIcon /></button>
          <button className="icon-button" type="button" title="Pin table" aria-label="Pin table"
            aria-pressed={mode === 'pins'} onClick={() => setMode('pins')}><ListBulletsIcon /></button>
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
              <tr key={pin.number} data-direction={pin.direction}>
                <td>{String(pin.number).padStart(2, '0')}</td>
                <td>{pin.name}</td><td>{labels[pin.direction]}</td>
                <td>{pin.xMm.toFixed(2)}</td><td>{pin.yMm.toFixed(2)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className={`cad-canvas ${surfaceMount ? 'cad-surface' : ''}`}>
          <div className="canvas-axis" aria-hidden="true"><span>Y</span><span>X</span></div>
          <div className="cad-package" style={{
            '--body-width': mm(width), '--body-length': mm(length), '--row-span': mm(rowSpan),
          } as CSSProperties}>
            <div className="row-dimension" aria-hidden="true"><span>{rowSpan.toFixed(2)} mm</span></div>
            <div className="chip-outline" aria-hidden="true">
              <span className="chip-notch" />
              <span className="chip-mark"><strong>U1</strong><small>{packageName}</small></span>
            </div>
            {pads.map(renderPin)}
          </div>
        </div>
      )}
      <div className="pin-readout" aria-live="polite">
        {selected && mode === 'board' && <p><span>Pin {selected.number}</span><strong>{selected.name}</strong>
          <span>{labels[selected.direction]}</span></p>}
      </div>
    </section>
  )
}
