import {
  DownloadSimpleIcon, MinusIcon, PlusIcon, WaveSquareIcon,
} from '@phosphor-icons/react'
import { memo } from 'react'
import type { CSSProperties } from 'react'
import { download } from './api'
import type { Change, Waveform as Recording } from './api'
import { ControlLabel } from './ControlLabel'
import { useWaveformZoom, waveformLimits } from './useWaveformZoom'

const units = ['fs', 'ps', 'ns', 'µs', 'ms', 's']
const width = 1000
const ticks = [0, 1, 2, 3, 4, 5]

function scaleTime(recording: Recording) {
  const scale = recording.timescale
  if (!scale) return { factor: 1, unit: '' }
  const base = units.indexOf(scale.unit === 'us' ? 'µs' : scale.unit)
  if (base === -1) return { factor: scale.magnitude, unit: scale.unit }
  let factor = scale.magnitude
  let unitIndex = base
  while (factor * recording.endTime >= 1000 && unitIndex + 1 < units.length) {
    factor /= 1000
    unitIndex++
  }
  return { factor, unit: units[unitIndex] }
}

function level(bits: string) {
  return bits === '1' ? 7 : bits === '0' ? 25 : 16
}

function busValue(bits: string) {
  return /^[01]+$/.test(bits) ? '0x' + BigInt('0b' + bits).toString(16).toUpperCase() : bits
}

interface TraceProps {
  changes: Change[]
  start: number
  span: number
  bus: boolean
}

const Trace = memo(function Trace({ changes, start, span, bus }: TraceProps) {
  const limit = start + span
  const segments = changes.filter(([time]) => time > start && time < limit)
  const first = changes.findLast(([time]) => time <= start)?.[1] ?? 'x'
  const points: Change[] = [[start, first], ...segments, [limit, '']]
  const x = (time: number) => ((time - start) / span) * width
  const strokes: string[] = []
  const unknowns: string[] = []
  for (let index = 0; index < points.length - 1; index++) {
    const [time, value] = points[index]
    const nextTime = points[index + 1][0]
    const x1 = x(time)
    const x2 = x(nextTime)
    const unknown = /[xz]/i.test(value)
    const path = unknown ? unknowns : strokes
    if (bus) {
      const inset = Math.min((x2 - x1) / 2, 5)
      path.push(`M${x1} 16 l${inset} -8 H${x2 - inset} L${x2} 16 L${x2 - inset} 24 H${x1 + inset} Z`)
    } else {
      path.push(`M${x1} ${level(value)} H${x2}`)
      const next = points[index + 1][1]
      if (next && next !== value) path.push(`M${x2} ${level(value)} V${level(next)}`)
    }
  }

  return (
    <div className="wave-trace" aria-hidden="true">
      <svg viewBox={`0 0 ${width} 32`} preserveAspectRatio="none">
        <path d={strokes.join(' ')} className={bus ? 'trace-bus' : 'trace-digital'} vectorEffect="non-scaling-stroke" />
        <path d={unknowns.join(' ')} className="trace-unknown" vectorEffect="non-scaling-stroke" />
      </svg>
      {bus && points.slice(0, -1).map(([time, value], index) => {
        const next = points[index + 1][0]
        return <span className="trace-label" key={index}
          style={{ left: x(time) / 10 + '%', width: (x(next) - x(time)) / 10 + '%' }}>
          <span>{busValue(value)}</span>
        </span>
      })}
    </div>
  )
})

export function Waveform({ recording, running }: { recording?: Recording; running: boolean }) {
  const full = Math.max(1, recording?.endTime ?? 1)
  const interaction = useWaveformZoom(full, !!recording)
  const { view: { zoom, start, rowHeight }, span, maxStart, cursor } = interaction
  const percent = Math.round(zoom * 100)
  const scale = recording ? scaleTime(recording) : { factor: 1, unit: '' }
  const time = (value: number) => +((value * scale.factor).toPrecision(4))
  const valueAt = (signal: Recording['signals'][number]) => {
    if (!recording || cursor === undefined) return null
    const value = recording.traces[signal.trace].findLast(([stamp]) => stamp <= start + span * cursor)?.[1]
    return value ? (signal.width > 1 ? busValue(value) : value) : 'x'
  }

  return (
    <section className="waveform-panel" aria-label="Waveform" aria-busy={running}>
      {recording && <div className="artifact-toolbar">
          <div className="artifact-controls" role="group" aria-label="Waveform zoom">
            <button className="icon-button" type="button" aria-label="Zoom out" title="Zoom out" disabled={zoom === 1}
              onClick={() => interaction.zoomBy('time', 0.5)}><MinusIcon /></button>
            <button className="icon-button wave-zoom" type="button" aria-label="Fit waveform" title="Fit waveform"
              onClick={interaction.reset}>{percent}%</button>
            <button className="icon-button" type="button" aria-label="Zoom in" title="Zoom in" disabled={zoom >= waveformLimits.timeZoom}
              onClick={() => interaction.zoomBy('time', 2)}><PlusIcon /></button>
          </div>
          <button className="icon-button" type="button" aria-label="Download waveform" title="Download waveform"
            onClick={() => download('hardwire-waveform.json', JSON.stringify(recording, null, 2), 'application/json')}>
            <DownloadSimpleIcon />
          </button>
      </div>}
      {recording ? (
        <>
          <div className={`wave-table${maxStart > 0 ? ' can-pan' : ''}${interaction.panning ? ' is-panning' : ''}`}
            ref={interaction.table} tabIndex={0} role="region" aria-label="Waveform tracks"
            style={{ '--wave-row-height': rowHeight + 'px' } as CSSProperties}
            onPointerDown={interaction.onPointerDown} onPointerMove={interaction.onPointerMove}
            onLostPointerCapture={interaction.onLostPointerCapture} onPointerLeave={interaction.clearCursor}>
            <div className="wave-signal-head" data-wave-area="signals" tabIndex={0}
              role="slider" aria-label="Signal height zoom" aria-orientation="vertical"
              aria-valuemin={waveformLimits.minRowHeight} aria-valuemax={waveformLimits.maxRowHeight}
              aria-valuenow={Math.round(rowHeight)} aria-valuetext={Math.round(rowHeight) + ' pixels per signal'}
              title="Scroll over the Signal column to change row height."
              onKeyDown={(event) => interaction.onRulerKeyDown('signals', event)}>Signal</div>
            <div className="wave-axis" ref={interaction.ruler} data-wave-area="time" tabIndex={0}
              role="slider" aria-label="Time zoom" aria-valuemin={100} aria-valuemax={waveformLimits.timeZoom * 100}
              aria-valuenow={percent} aria-valuetext={percent + '% time zoom'}
              title="Scroll to zoom time. Drag left or right to pan."
              onKeyDown={(event) => interaction.onRulerKeyDown('time', event)}>
              {ticks.map((tick) => <span className="wave-tick" key={tick} style={{ left: tick * 20 + '%' }}>
                {time(start + span * tick / 5)} {scale.unit}
              </span>)}
              {cursor !== undefined && <span className="wave-time" style={{ left: Math.max(3, Math.min(97, cursor * 100)) + '%' }}>
                {time(start + span * cursor)} {scale.unit}
              </span>}
            </div>
            {recording.signals.map((signal) => {
              const label = signal.name + (signal.range ? ' ' + signal.range.replaceAll(':', '..') : '')
              return <div className="wave-row" key={signal.scope + '.' + signal.name}>
                <div className="wave-signal-name" data-wave-area="signals">
                  <span title={label}>{label}</span>
                  {cursor !== undefined && <small>{valueAt(signal)}</small>}
                </div>
                <div className="wave-signal-plot" data-wave-area="trace">
                  <Trace changes={recording.traces[signal.trace]} start={start} span={span} bus={signal.width > 1} />
                  {cursor !== undefined && <span className="wave-cursor" style={{ left: cursor * 100 + '%' }} />}
                </div>
              </div>
            })}
          </div>
          {maxStart > 0 && <label className="wave-scroll">Time window
            <input type="range" min={0} max={1} step="any" value={start / maxStart}
              onChange={(event) => interaction.panTo(event.currentTarget.valueAsNumber)} />
          </label>}
          {recording.truncated && <p className="wave-warning">The recording reached the trace limit.</p>}
        </>
      ) : (
        <div className="wave-empty">
          {!running && <p><WaveSquareIcon /><ControlLabel>Run solve_tb.v to record signals.</ControlLabel></p>}
        </div>
      )}
    </section>
  )
}
