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

interface ZoomAnchor {
  fraction: number
  y: number
  scrollTop: number
}

interface Drag {
  pointer: number
  x: number
  y: number
  area: string
  view: Viewport
  anchor: ZoomAnchor
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function areaAt(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('[data-wave-zoom]')?.dataset.waveZoom : undefined
}

export function useWaveformZoom(full: number, hasRecording: boolean) {
  const table = useRef<HTMLDivElement>(null)
  const ruler = useRef<HTMLDivElement>(null)
  const current = useRef(fit)
  const [view, setView] = useState(fit)
  const scroll = useRef<number>(null)
  const drag = useRef<Drag>(null)
  const [dragging, setDragging] = useState(false)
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

  function anchorAt(clientX?: number, clientY?: number): ZoomAnchor {
    const timeBounds = ruler.current?.getBoundingClientRect()
    const rowViewport = Math.max(0, (table.current?.clientHeight ?? 0) - (timeBounds?.height ?? 0))
    return {
      fraction: clientX === undefined || !timeBounds?.width ? 0.5 : clamp((clientX - timeBounds.left) / timeBounds.width, 0, 1),
      y: clientY === undefined ? rowViewport / 2 : clamp(clientY - (timeBounds?.bottom ?? clientY), 0, rowViewport),
      scrollTop: scroll.current ?? table.current?.scrollTop ?? 0,
    }
  }

  function resize(base: Viewport, anchor: ZoomAnchor, timeFactor: number, rowFactor: number) {
    const zoom = clamp(base.zoom * timeFactor, 1, waveformLimits.timeZoom)
    const rowHeight = clamp(base.rowHeight * rowFactor, waveformLimits.minRowHeight, waveformLimits.maxRowHeight)
    const start = clamp(base.start + anchor.fraction * (full / base.zoom - full / zoom), 0, full - full / zoom)
    if (rowHeight !== current.current.rowHeight) {
      const rowAtPointer = (anchor.scrollTop + anchor.y) / base.rowHeight
      scroll.current = Math.max(0, rowAtPointer * rowHeight - anchor.y)
    }
    if (zoom !== current.current.zoom || start !== current.current.start || rowHeight !== current.current.rowHeight) {
      setViewport({ zoom, start, rowHeight })
    }
  }

  function zoomBy(axis: Axis, factor: number) {
    const anchor = axis === 'signals' ? anchorAt(undefined, ruler.current?.getBoundingClientRect().bottom) : anchorAt()
    resize(current.current, anchor, axis === 'time' ? factor : 1, axis === 'signals' ? factor : 1)
  }

  const onWheel = useEffectEvent((event: WheelEvent) => {
    const area = areaAt(event.target)
    const vertical = event.shiftKey || area === 'signals'
    if (!area || (area === 'label' && !vertical) || event.ctrlKey || event.metaKey) return
    const unit = event.deltaMode === 2 ? (table.current?.clientHeight ?? 480) : event.deltaMode === 1 ? 16 : 1
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    if (delta === 0) return
    const factor = Math.exp(-clamp(delta * unit, -300, 300) / 260)
    event.preventDefault()
    resize(current.current, anchorAt(event.clientX, event.clientY), vertical ? 1 : factor, vertical ? factor : 1)
  })

  useEffect(() => {
    const element = table.current
    if (!element || !hasRecording) return
    const handleWheel = (event: WheelEvent) => onWheel(event)
    element.addEventListener('wheel', handleWheel, { passive: false })
    return () => element.removeEventListener('wheel', handleWheel)
  }, [hasRecording])

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    const area = areaAt(event.target)
    if (!area || event.button !== 0 || event.pointerType === 'touch' || drag.current) return
    setCursor(undefined)
    drag.current = {
      pointer: event.pointerId, x: event.clientX, y: event.clientY,
      area, view: current.current, anchor: anchorAt(event.clientX, event.clientY),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
    setDragging(true)
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current
    if (gesture?.pointer === event.pointerId) {
      const dx = event.clientX - gesture.x
      const dy = event.clientY - gesture.y
      const timeFactor = gesture.area === 'trace' || gesture.area === 'time' ? Math.exp(dx / 155) : 1
      const rowFactor = gesture.area === 'time' ? 1 : Math.exp(dy / 125)
      resize(gesture.view, gesture.anchor, timeFactor, rowFactor)
    } else {
      setCursor(areaAt(event.target) === 'trace' ? anchorAt(event.clientX).fraction : undefined)
    }
  }

  function onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== event.pointerId) return
    drag.current = null
    setDragging(false)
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
    table, ruler, view, span, maxStart, cursor, dragging, zoomBy, onRulerKeyDown,
    onPointerDown, onPointerMove, onLostPointerCapture,
    clearCursor: () => setCursor(undefined),
    panTo: (fraction: number) => {
      const base = current.current
      setViewport({ ...base, start: (full - full / base.zoom) * fraction })
    },
    reset: () => {
      scroll.current = 0
      setViewport({ ...fit })
    },
  }
}
