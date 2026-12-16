export type Direction = 'input' | 'output' | 'inout' | 'power' | 'nc'

type Point = [number, number]

export interface PackageDrawing {
  pinCount: number
  pitchMm: number
  rowSpanMm: number
  padSizeMm: [number, number]
  drillMm: number
  fabrication: Point[]
  courtyardHalfSizeMm: [number, number]
  silkscreen: [Point, Point][]
  labelOffsetMm: number
}

export interface Challenge {
  id: string
  title?: string
  description?: string
  top: string
  package: string
  sessionSeconds: number
  drawing: PackageDrawing
}

export interface Pin {
  number: number
  name: string
  direction: Direction
  xMm: number
  yMm: number
}

export interface Port {
  name: string
  direction: 'input' | 'output' | 'inout'
  width: number
  msb: number
  lsb: number
}

export interface Footprint {
  package: string
  pitchMm: number
  widthMm: number
  lengthMm: number
  pins: Pin[]
  ports: Port[]
  kicad: string
}

export interface Session {
  expiresAt: string
  footprint: Footprint
  solved: boolean
  flag?: string
}

export interface WaveSignal {
  name: string
  scope: string
  width: number
  kind: string
  range: string | null
  trace: number
}

export type Change = [number, string]

export interface Waveform {
  timescale: { magnitude: number; unit: string } | null
  endTime: number
  truncated: boolean
  signals: WaveSignal[]
  traces: Change[][]
}

export class APIError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export function uiText(text: string) {
  return text.replace(/\s*[:;\u00b7\u2013\u2014\u22c5]\s*/gu, ' ').trim()
}

export async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string } | null
    throw new APIError(payload?.message ?? 'The Hardwire service is unavailable. Try again shortly.', response.status)
  }
  return await response.json() as T
}

export function download(filename: string, content: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
