import { CpuIcon, DownloadSimpleIcon, ListBulletsIcon, SquaresFourIcon } from '@phosphor-icons/react'
import { useState } from 'react'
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

export function Footprint({ packageName, reference, footprint }: FootprintProps) {
  const [mode, setMode] = useState<'board' | 'pins'>('board')
  const [pinNumber, setPinNumber] = useState<number>()
  const count = footprint?.pins.length ?? (Number(packageName.split('-').at(-1)) || 14)
  const pins: Array<Pick<Pin, 'number'> & Partial<Pin>> = footprint?.pins
    ?? Array.from({ length: count }, (_, index) => ({ number: index + 1 }))
  const selected = footprint?.pins.find((pin) => pin.number === pinNumber)

  function renderPin(pin: typeof pins[number]) {
    const content = <>
      <span className="pin-label">{pin.name ?? String(pin.number).padStart(2, '0')}</span>
      <span className="pin-pad" />
    </>
    return pin.direction ? (
      <button key={pin.number} type="button" className={`chip-pin ${pin.direction}`}
        aria-label={`Pin ${pin.number}, ${pin.name}, ${labels[pin.direction]}`}
        aria-pressed={selected?.number === pin.number}
        onClick={() => setPinNumber((number) => number === pin.number ? undefined : pin.number)}>
        {content}
      </button>
    ) : <span key={pin.number} className="chip-pin">{content}</span>
  }

  return (
    <section className="panel footprint-panel" aria-labelledby="footprint-heading">
      <header className="panel-heading">
        <h2 id="footprint-heading"><CpuIcon /> Chip footprint</h2>
        <div className="panel-tools">
          <div className="segmented" role="group" aria-label="Footprint view">
            <button className="icon-button" type="button" title="Package view" aria-label="Package view"
              aria-pressed={mode === 'board'} onClick={() => setMode('board')}><SquaresFourIcon /></button>
            <button className="icon-button" type="button" title="Pin table" aria-label="Pin table"
              aria-pressed={mode === 'pins'} onClick={() => setMode('pins')} disabled={!footprint}><ListBulletsIcon /></button>
          </div>
          <button type="button" className="icon-button download-pin" title="Download KiCad footprint"
            aria-label="Download KiCad footprint" disabled={!footprint}
            onClick={() => footprint && download(reference + '.kicad_mod', footprint.kicad)}>
            <DownloadSimpleIcon />
          </button>
        </div>
      </header>
      {mode === 'pins' && footprint ? (
        <div className="pin-table-wrap">
          <table className="pin-table">
            <thead><tr><th>Pin</th><th>Signal</th><th>Direction</th></tr></thead>
            <tbody>{footprint.pins.map((pin) => (
              <tr key={pin.number} data-direction={pin.direction}>
                <td>{String(pin.number).padStart(2, '0')}</td>
                <td>{pin.name}</td><td>{labels[pin.direction]}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className="board">
          <div className="board-reference"><span className="reticle" aria-hidden="true" /> U1 <span> / </span> TOP VIEW</div>
          <div className="board-cross cross-top" aria-hidden="true" />
          <div className="board-cross cross-bottom" aria-hidden="true" />
          <div className={`chip ${packageName.startsWith('SOIC') ? 'chip-surface' : ''}`}>
            <div className="pin-bank pin-left">{pins.slice(0, count / 2).map(renderPin)}</div>
            <div className="chip-body">
              <div className="chip-notch" aria-hidden="true" />
              <div className="chip-index" aria-hidden="true" />
              <div className="chip-inscription">
                <CpuIcon size={25} aria-hidden="true" />
                <strong>{reference}</strong>
                <span>{packageName}</span>
              </div>
            </div>
            <div className="pin-bank pin-right">{pins.slice(count / 2).reverse().map(renderPin)}</div>
          </div>
          <div className="board-caption" aria-live="polite">
            {selected ? <><span className={`pin-dot ${selected.direction}`} /> Pin {selected.number} · {selected.name} · {labels[selected.direction]}</>
              : footprint ? 'Select a pin to inspect its signal.' : 'Launch the workspace to reveal the pinout.'}
          </div>
        </div>
      )}
      <div className="footprint-footer">
        <span><small>Package</small><strong>{packageName}</strong></span>
        <span><small>Pins</small><strong>{count}</strong></span>
        <span><small>Pitch</small><strong>{footprint?.pitchMm ?? (packageName.startsWith('SOIC') ? 1.27 : 2.54)} mm</strong></span>
      </div>
    </section>
  )
}
