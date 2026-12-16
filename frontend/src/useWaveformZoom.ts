import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

export const waveformLimits = {
  timeZoom: 256,
  minRowHeight: 16,
  maxRowHeight: 120,
  rowHeight: 24,
}

const fit = { zoom: 1, start: 0, rowHeight: waveformLimits.rowHeight }

type Viewport = typeof fit
type Axis = 'time' | 'signals'

interface Pan {
  pointer: number
  x: number
  start: number
  timePerPixel: number
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function useWaveformZoom(full: number, hasRecording: boolean) {
  const table = useRef<HTMLDivElement>(null)
  const ruler = useRef<HTMLDivElement>(null)
  const current = useRef(fit)
  const [view, setView] = useState(fit)
  const scroll = useRef<number>(null)
  const pan = useRef<Pan>(null)
  const [panning, setPanning] = useState(false)
  const [cursor, setCursor] = useState<number>()

  const span = full / view.zoom
  const maxStart = full - span

  useLayoutEffect(() => {
    if (table.current && scroll.current !== null) {
      table.current.scrollTop = scroll.current
      scroll.current = null
    }
  }, [view])

  function setViewport(next: Viewport) {
    current.current = next
    setView(next)
  }

  function timeFraction(clientX: number) {
    const bounds = ruler.current?.getBoundingClientRect()
    return bounds?.width ? clamp((clientX - bounds.left) / bounds.width, 0, 1) : 0.5
  }

  function areaAt(target: EventTarget | null, clientX: number) {
    if (!(target instanceof Element)) return
    const area = target.closest<HTMLElement>('[data-wave-area]')?.dataset.waveArea
    if (area || target !== table.current) return area

    // The columns extend below the last signal, up to the scrollbar gutter.
    const bounds = ruler.current?.getBoundingClientRect()
    if (!bounds || clientX >= bounds.right) return
    return clientX < bounds.left ? 'signals' : 'trace'
  }

  function zoomBy(axis: Axis, factor: number, pointer?: { x: number; y: number }) {
    const base = current.current
    if (axis === 'time') {
      const zoom = clamp(base.zoom * factor, 1, waveformLimits.timeZoom)
      if (zoom === base.zoom) return
      const fraction = pointer ? timeFraction(pointer.x) : 0.5
      const visible = full / zoom
      const start = clamp(base.start + fraction * (full / base.zoom - visible), 0, full - visible)
      setViewport({ ...base, zoom, start })
      return
    }

    const rowHeight = clamp(base.rowHeight * factor, waveformLimits.minRowHeight, waveformLimits.maxRowHeight)
    if (rowHeight === base.rowHeight) return
    const bounds = ruler.current?.getBoundingClientRect()
    const rowViewport = Math.max(0, (table.current?.clientHeight ?? 0) - (bounds?.height ?? 0))
    const y = pointer && bounds ? clamp(pointer.y - bounds.bottom, 0, rowViewport) : 0
    const scrollTop = scroll.current ?? table.current?.scrollTop ?? 0
    scroll.current = Math.max(0, (scrollTop + y) * rowHeight / base.rowHeight - y)
    setViewport({ ...base, rowHeight })
  }

  function setStart(requestedStart: number) {
    const base = current.current
    const start = clamp(requestedStart, 0, full - full / base.zoom)
    if (start !== base.start) setViewport({ ...base, start })
  }

  const onWheel = useEffectEvent((event: WheelEvent) => {
    const area = areaAt(event.target, event.clientX)
    if (!area || event.ctrlKey || event.metaKey) return
    const unit = event.deltaMode === 2 ? (table.current?.clientHeight ?? 480) : event.deltaMode === 1 ? 16 : 1
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    if (delta === 0) return
    event.preventDefault()
    if (pan.current) return
    const factor = Math.exp(-clamp(delta * unit, -300, 300) / 260)
    zoomBy(area === 'signals' ? 'signals' : 'time', factor, { x: event.clientX, y: event.clientY })
  })

  useEffect(() => {
    const element = table.current
    if (!element || !hasRecording) return
    const handleWheel = (event: WheelEvent) => onWheel(event)
    element.addEventListener('wheel', handleWheel, { passive: false })
    return () => element.removeEventListener('wheel', handleWheel)
  }, [hasRecording])

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    const area = areaAt(event.target, event.clientX)
    const base = current.current
    if ((area !== 'time' && area !== 'trace') || base.zoom === 1 ||
      event.button !== 0 || event.pointerType === 'touch' || pan.current) return
    const width = ruler.current?.getBoundingClientRect().width
    if (!width) return
    setCursor(undefined)
    pan.current = {
      pointer: event.pointerId, x: event.clientX,
      start: base.start, timePerPixel: full / base.zoom / width,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
    setPanning(true)
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const gesture = pan.current
    if (gesture?.pointer === event.pointerId) {
      setStart(gesture.start - (event.clientX - gesture.x) * gesture.timePerPixel)
    } else {
      setCursor(areaAt(event.target, event.clientX) === 'trace' ? timeFraction(event.clientX) : undefined)
    }
  }

  function onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
    if (pan.current?.pointer !== event.pointerId) return
    pan.current = null
    setPanning(false)
  }

  function onRulerKeyDown(axis: Axis, event: KeyboardEvent<HTMLDivElement>) {
    const forward = axis === 'time' ? 'ArrowRight' : 'ArrowUp'
    const backward = axis === 'time' ? 'ArrowLeft' : 'ArrowDown'
    if (![forward, backward, 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const base = current.current
    const at = axis === 'time' ? base.zoom : base.rowHeight
    const min = axis === 'time' ? 1 : waveformLimits.minRowHeight
    const max = axis === 'time' ? waveformLimits.timeZoom : waveformLimits.maxRowHeight
    const factor = event.key === 'Home' ? min / at : event.key === 'End' ? max / at : event.key === forward ? 1.25 : 0.8
    zoomBy(axis, factor)
  }

  return {
    table, ruler, view, span, maxStart, cursor, panning, zoomBy, onRulerKeyDown,
    onPointerDown, onPointerMove, onLostPointerCapture,
    clearCursor: () => setCursor(undefined),
    panTo: (fraction: number) => setStart((full - full / current.current.zoom) * fraction),
    reset: () => {
      scroll.current = 0
      setViewport({ ...fit })
    },
  }
}
