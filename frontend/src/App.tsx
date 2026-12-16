import {
  ArrowClockwiseIcon, CheckCircleIcon, CopyIcon, CpuIcon,
  ArrowsInIcon, ArrowsOutIcon, FileCodeIcon, FlagIcon, FlaskIcon, IconContext, InfoIcon, PlayIcon, PowerIcon, QuestionIcon,
  UploadSimpleIcon, WarningCircleIcon, WaveSquareIcon, XIcon,
} from '@phosphor-icons/react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties, KeyboardEvent } from 'react'
import { APIError, request, uiText } from './api'
import type { Challenge, Session, Waveform as Recording } from './api'
import { startingSource } from './sources'
import type { LabFile } from './sources'
import { ControlLabel } from './ControlLabel'
import { Footprint } from './Footprint'
import { Waveform } from './Waveform'

const Editor = lazy(() => import('./Editor'))
const files = ['solve_tb.v', 'reversed.v'] as const
const iconDefaults = { weight: 'fill', size: 16 } as const
const inspectorTabs = [
  { id: 'footprint', label: 'Footprint', icon: CpuIcon },
  { id: 'waveform', label: 'Waveform', icon: WaveSquareIcon },
  { id: 'brief', label: 'Brief', icon: InfoIcon },
] as const

type Inspector = typeof inspectorTabs[number]['id']

type Drafts = Partial<Record<LabFile, string>>
type Notice = { text: string; style: 'info' | 'error' }

function stateMessage(error: unknown) {
  return error instanceof APIError ? uiText(error.message) : 'The Hardwire service is unavailable. Try again shortly.'
}

function duration(seconds: number) {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return remainder === 0 ? `${minutes} min` : `${minutes}m ${remainder}s`
}

function countdown(seconds: number) {
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`
}

function Guide({ dialog }: { dialog: React.RefObject<HTMLDialogElement | null> }) {
  return (
    <dialog ref={dialog} className="guide-dialog" aria-labelledby="guide-heading"
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
      <div className="guide-inner">
        <header className="panel-heading">
          <h2 id="guide-heading"><QuestionIcon /><ControlLabel>Workspace guide</ControlLabel></h2>
          <button className="icon-button" type="button" aria-label="Close guide" onClick={() => dialog.current?.close()}><XIcon /></button>
        </header>
        <ol>
          <li><strong>Launch.</strong> Open a temporary session and inspect the chip’s public pinout.</li>
          <li><strong>Probe.</strong> Drive the public pins in <code>solve_tb.v</code>. Use <code>$dumpvars(1, solve_tb)</code> to record the chip’s responses to your inputs.</li>
          <li><strong>Rebuild.</strong> Implement the same top module and ports in <code>reversed.v</code>. Hardwire grades it with the author’s separate testbench.</li>
          <li><strong>Waveform.</strong> Scroll over the Signal column to change row height. Scroll over the waveform to zoom time. Drag the waveform left or right to pan.</li>
        </ol>
        <p>Use Ctrl or ⌘ + Enter in the editor to run the selected file.</p>
      </div>
    </dialog>
  )
}

interface TopBarProps {
  challengeId?: string
  seconds?: number
  file?: LabFile
  busy?: 'launch' | 'probe' | 'submit'
  onLaunch?: () => void
  onRun?: () => void
}

function TopBar({ challengeId, seconds, file, busy, onLaunch, onRun }: TopBarProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const active = seconds !== undefined && seconds > 0
  const canProbe = file === 'solve_tb.v'
  const runLabel = canProbe ? 'Run simulation' : 'Submit solution'
  const launchLabel = seconds === 0 ? 'Launch new session' : 'Launch workspace'
  const busyLabel = { launch: 'Launching...', probe: 'Simulating...', submit: 'Checking...' }
  const ActionIcon = busy ? ArrowClockwiseIcon : !active ? PowerIcon : canProbe ? PlayIcon : FlagIcon
  return (
    <header className="top-bar">
      <a className="wordmark" href="/" aria-label="Hardwire home">
        <span className="logo"><CpuIcon size={18} /></span>
        <ControlLabel>Hardwire</ControlLabel>
      </a>
      {challengeId && <span className="challenge-id">{challengeId}</span>}
      <div className="top-actions">
        <button type="button" className="icon-button" aria-label="Guide" title="Guide" onClick={() => dialog.current?.showModal()}>
          <QuestionIcon />
        </button>
        {active && <time className={`session-time control-label ${seconds <= 60 ? 'urgent' : seconds <= 300 ? 'warning' : ''}`} dateTime={'PT' + seconds + 'S'} aria-label="Time remaining" title="Time remaining">
          {countdown(seconds)}
        </time>}
        {onLaunch && <button type="button" className="primary-button workbench-action" disabled={!!busy}
          onClick={active ? onRun : onLaunch}
          aria-keyshortcuts={active ? 'Control+Enter Meta+Enter' : undefined}
          title={active ? runLabel + ' (Ctrl or ⌘ + Enter)' : launchLabel}>
          <ActionIcon className={busy ? 'spin' : undefined} />
          <ControlLabel>{busy ? busyLabel[busy] : active ? runLabel : launchLabel}</ControlLabel>
        </button>}
      </div>
      <Guide dialog={dialog} />
    </header>
  )
}

function FileIcon({ file }: { file: LabFile }) {
  return file === 'solve_tb.v' ? <FlaskIcon /> : <FileCodeIcon />
}

function Brief({ challenge }: { challenge: Challenge }) {
  const title = uiText(challenge.title ?? '')
  const description = uiText(challenge.description ?? '')
  return (
    <section className="brief-panel" aria-label="Challenge brief">
      {title && <h1>{title}</h1>}
      {description && <p>{description}</p>}
      <dl>
        <div><dt>Top module</dt><dd>{challenge.top}</dd></div>
        <div><dt>Package</dt><dd>{challenge.package}</dd></div>
        <div><dt>Session duration</dt><dd>{duration(challenge.sessionSeconds)}</dd></div>
      </dl>
    </section>
  )
}

function Workspace({ challenge, initialSession }: { challenge: Challenge; initialSession?: Session }) {
  const [drafts, setDrafts] = useState<Drafts>({})
  const [session, setSession] = useState(initialSession)
  const [now, setNow] = useState(Date.now)
  const [file, setFile] = useState<LabFile>('solve_tb.v')
  const [inspector, setInspector] = useState<Inspector>('footprint')
  const [split, setSplit] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('hardwire.editorWidth'))
      if (saved >= 32 && saved <= 67) return saved
    } catch {
      // Layout remains usable without local storage.
    }
    return 50
  })
  const [mobileView, setMobileView] = useState<'code' | Inspector>('code')
  const [expanded, setExpanded] = useState<'editor' | 'inspector'>()
  const [selectedSignal, setSelectedSignal] = useState<string>()
  const [position, setPosition] = useState({ line: 1, column: 1 })
  const [recordedSource, setRecordedSource] = useState<string>()
  const [previousRun, setPreviousRun] = useState(false)
  const [resizing, setResizing] = useState(false)
  const [recording, setRecording] = useState<Recording>()
  const [recordingNumber, setRecordingNumber] = useState(0)
  const [busy, setBusy] = useState<'launch' | 'probe' | 'submit'>()
  const busyRef = useRef(false)
  const launchCount = useRef(0)
  const [notice, setNotice] = useState<Notice>()
  const [copied, setCopied] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const docks = useRef<HTMLElement>(null)
  const inspectorRefs = useRef<Partial<Record<Inspector, HTMLButtonElement | null>>>({})
  const flagInput = useRef<HTMLInputElement>(null)
  const tabRefs = useRef<Partial<Record<LabFile, HTMLButtonElement | null>>>({})

  const seconds = session ? Math.max(0, Math.ceil((Date.parse(session.expiresAt) - now) / 1000)) : undefined
  const active = seconds !== undefined && seconds > 0
  const canProbe = file === 'solve_tb.v'
  const source = drafts[file] ?? startingSource(file, challenge.top, session?.footprint.ports)

  useEffect(() => {
    if (!session) return
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [session])

  useEffect(() => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('hardwire.drafts.')) localStorage.removeItem(key)
      }
    } catch {
      // The editor remains usable without local storage.
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem('hardwire.editorWidth', String(split))
    } catch {
      // The split still works without local storage.
    }
  }, [split])

  async function launch() {
    if (busyRef.current || active) return
    busyRef.current = true
    setBusy('launch')
    setNotice(undefined)
    try {
      const nextSession = await request<Session>('launch', {})
      launchCount.current += 1
      setSession(nextSession)
      setNow(Date.now())
      setDrafts({})
      setFile('solve_tb.v')
      setRecording(undefined)
      setInspector('footprint')
      setMobileView('code')
      setExpanded(undefined)
      setSelectedSignal(undefined)
      setRecordedSource(undefined)
      setPreviousRun(false)
      setCopied(false)
    } catch (error) {
      setNotice({ text: stateMessage(error), style: 'error' })
    } finally {
      busyRef.current = false
      setBusy(undefined)
    }
  }

  async function run() {
    if (!active || busyRef.current) return
    busyRef.current = true
    const operation = canProbe ? 'probe' : 'submit'
    setBusy(operation)
    setNotice(undefined)
    try {
      if (operation === 'probe') {
        showInspector('waveform')
        if (recording) setPreviousRun(true)
        const { waveform } = await request<{ waveform: Recording }>('probe', { source })
        setRecording(waveform)
        setRecordedSource(source)
        setPreviousRun(false)
        setRecordingNumber((number) => number + 1)
      } else {
        const result = await request<{ solved: boolean; flag?: string; message?: string }>('submit', { source })
        if (result.solved && result.flag) {
          setSession((current) => current && { ...current, solved: true, flag: result.flag })
          setCopied(false)
          showInspector(inspector)
        } else {
          setNotice({ text: uiText(result.message ?? 'Challenge is not solved yet.'), style: 'info' })
        }
      }
    } catch (error) {
      setNotice({ text: stateMessage(error), style: 'error' })
      if (error instanceof APIError && error.status === 401) {
        setSession((current) => current && { ...current, expiresAt: new Date().toISOString() })
        setNow(Date.now())
      }
    } finally {
      busyRef.current = false
      setBusy(undefined)
    }
  }

  function changeTab(next: LabFile) {
    setFile(next)
    setNotice(undefined)
  }

  function showInspector(next: Inspector) {
    setInspector(next)
    setMobileView(next)
    setExpanded((current) => current === 'editor' ? undefined : current)
  }

  function navigateTabs<T extends string>(
    event: KeyboardEvent<HTMLButtonElement>, tabs: readonly T[], selected: T, select: (next: T) => void,
    refs: Partial<Record<T, HTMLButtonElement | null>>,
  ) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const last = tabs.length - 1
    const index = tabs.indexOf(selected)
    const next = tabs[event.key === 'Home' ? 0 : event.key === 'End' ? last
      : (index + (event.key === 'ArrowLeft' ? last : 1)) % tabs.length]
    select(next)
    refs[next]?.focus()
  }

  function resize(next: number) {
    setSplit(Math.round(Math.max(32, Math.min(67, next))))
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const uploaded = event.target.files?.[0]
    event.target.value = ''
    if (!uploaded) return
    if (uploaded.size > 64 * 1024) {
      setNotice({ text: 'Choose a Verilog file up to 64 KiB.', style: 'error' })
      return
    }
    const currentLaunch = launchCount.current
    try {
      const text = await uploaded.text()
      if (currentLaunch !== launchCount.current) return
      setDrafts((current) => ({ ...current, [file]: text }))
      setNotice(undefined)
    } catch {
      if (currentLaunch !== launchCount.current) return
      setNotice({ text: 'Unable to read the selected file.', style: 'error' })
    }
  }

  async function copyFlag() {
    if (!session?.flag) return
    try {
      await navigator.clipboard.writeText(session.flag)
      setCopied(true)
    } catch {
      flagInput.current?.select()
    }
  }

  return (
    <div className="app-shell">
      <TopBar challengeId={challenge.id} seconds={seconds} file={file} busy={busy} onLaunch={launch} onRun={run} />
      <div className="workspace-notices">
        {notice && (
          <div className={`notice notice-${notice.style}`} role={notice.style === 'error' ? 'alert' : 'status'}>
            {notice.style === 'error' ? <WarningCircleIcon /> : <InfoIcon />}
            <ControlLabel>{notice.text}</ControlLabel>
            <button type="button" className="icon-button" aria-label="Dismiss notice" onClick={() => setNotice(undefined)}><XIcon /></button>
          </div>
        )}
      </div>
      <div className="workbench">
        <main className={`workspace-docks ${resizing ? 'is-resizing' : ''}`} data-mobile-view={mobileView} data-expanded={expanded} ref={docks}
          style={{ '--editor-share': split + 'fr', '--inspector-share': (100 - split) + 'fr' } as CSSProperties}>
          <section className="editor-dock" aria-label="Verilog editor" id="verilog-editor">
            <div className="source-toolbar">
              <div className="dock-tabs" role="tablist" aria-label="Submission files">
                {files.map((name) => (
                  <button key={name} id={name + '-tab'} ref={(element) => { tabRefs.current[name] = element }}
                    className="dock-tab" type="button" role="tab" aria-selected={file === name}
                    aria-controls={'source-' + name} tabIndex={file === name ? 0 : -1}
                    onKeyDown={(event) => navigateTabs(event, files, file, changeTab, tabRefs.current)}
                    onClick={() => changeTab(name)}>
                    <FileIcon file={name} /><ControlLabel>{name}</ControlLabel>
                  </button>
                ))}
              </div>
              <div className="pane-actions"><button type="button" className="icon-button import-button" onClick={() => fileInput.current?.click()}
                disabled={!!busy} aria-label="Import file" title="Import file">
                <UploadSimpleIcon />
              </button>
                <button className="icon-button expand-button" type="button"
                  aria-label={expanded === 'editor' ? 'Restore editor split' : 'Maximize editor'}
                  title={expanded === 'editor' ? 'Restore editor split' : 'Maximize editor'}
                  onClick={() => setExpanded(expanded === 'editor' ? undefined : 'editor')}>
                  {expanded === 'editor' ? <ArrowsInIcon /> : <ArrowsOutIcon />}
                </button>
              </div>
              <input type="file" ref={fileInput} accept=".v,.sv,.txt,text/plain" className="visually-hidden"
                aria-label={'Import ' + file} tabIndex={-1} onChange={upload} />
            </div>
            {!active && !notice && (
              <p className="session-note">{seconds === 0
                ? 'Session expired. Relaunch to run simulations and submit again.'
                : 'Launch to reveal the pinout and start the ' + duration(challenge.sessionSeconds) + ' session.'}</p>
            )}
            {files.map((name) => (
              <div key={name} className="editor-content" id={'source-' + name} role="tabpanel"
                aria-labelledby={name + '-tab'} hidden={file !== name}>
                {file === name && <Suspense fallback={<div className="editor-loading">Loading editor…</div>}>
                  <Editor key={session?.expiresAt} file={file} source={source}
                    onChange={(text) => setDrafts((current) => ({ ...current, [file]: text }))}
                    onRun={run} selectedSignal={selectedSignal} onPosition={setPosition} />
                </Suspense>}
              </div>
            ))}
          </section>
          <div className="dock-divider" role="separator" tabIndex={0} aria-label="Resize editor and inspector"
            aria-controls="verilog-editor" aria-orientation="vertical" aria-valuemin={32} aria-valuemax={67} aria-valuenow={split}
            aria-valuetext={split + '% editor width'}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId)
              setResizing(true)
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
              const bounds = docks.current?.getBoundingClientRect()
              if (bounds) resize(100 * (event.clientX - bounds.left) / bounds.width)
            }}
            onLostPointerCapture={() => setResizing(false)}
            onDoubleClick={() => resize(50)}
            onKeyDown={(event) => {
              const delta = event.key === 'ArrowLeft' ? -4 : event.key === 'ArrowRight' ? 4 : 0
              if (delta === 0) return
              event.preventDefault()
              resize(split + delta)
            }} />
          <section className="inspector-dock" aria-label="Inspection dock">
            <div className="inspector-header"><div className="dock-tabs inspector-tabs" role="tablist" aria-label="Inspection views">
              {inspectorTabs.map(({ id, label, icon: Icon }) => (
                <button key={id} className="dock-tab" role="tab" type="button" id={'inspect-' + id}
                  ref={(element) => { inspectorRefs.current[id] = element }}
                  aria-selected={inspector === id} aria-controls={'view-' + id} tabIndex={inspector === id ? 0 : -1}
                  onKeyDown={(event) => navigateTabs(event, inspectorTabs.map((tab) => tab.id),
                    inspector, showInspector, inspectorRefs.current)}
                  onClick={() => showInspector(id)}>
                  <Icon /><ControlLabel>{label}</ControlLabel>
                </button>
              ))}
            </div>
              <button className="icon-button expand-button" type="button"
                aria-label={expanded === 'inspector' ? 'Restore inspector split' : 'Maximize inspector'}
                title={expanded === 'inspector' ? 'Restore inspector split' : 'Maximize inspector'}
                onClick={() => setExpanded(expanded === 'inspector' ? undefined : 'inspector')}>
                {expanded === 'inspector' ? <ArrowsInIcon /> : <ArrowsOutIcon />}
              </button>
            </div>
            {session?.flag && (
              <div className="flag-banner" role="status">
                <label className="flag-label" htmlFor="challenge-flag">
                  <FlagIcon /><ControlLabel>Flag</ControlLabel>
                </label>
                <input id="challenge-flag" readOnly ref={flagInput} value={session.flag} />
                <button className="tool-button" type="button" onClick={copyFlag}>
                  {copied ? <CheckCircleIcon /> : <CopyIcon />}
                  <ControlLabel>{copied ? 'Copied' : 'Copy flag'}</ControlLabel>
                </button>
              </div>
            )}
            <div className="inspect-view" role="tabpanel" id="view-footprint" aria-labelledby="inspect-footprint" hidden={inspector !== 'footprint'}>
              <Footprint key={challenge.package + ':' + (session?.expiresAt ?? '')} packageName={challenge.package} reference={challenge.id}
                drawing={challenge.drawing} footprint={session?.footprint} onSignal={setSelectedSignal} />
            </div>
            <div className="inspect-view" role="tabpanel" id="view-waveform" aria-labelledby="inspect-waveform" hidden={inspector !== 'waveform'}>
              <Waveform key={recordingNumber} recording={recording} running={busy === 'probe'}
                selectedSignal={selectedSignal} stale={previousRun || recordedSource !== (drafts['solve_tb.v'] ?? startingSource('solve_tb.v', challenge.top, session?.footprint.ports))} />
            </div>
            <div className="inspect-view" role="tabpanel" id="view-brief" aria-labelledby="inspect-brief" hidden={inspector !== 'brief'}>
              <Brief challenge={challenge} />
            </div>
          </section>
        </main>
      </div>
      <footer className="workspace-status">
        <span className={active ? 'status-active' : ''}>{active ? 'Session active' : seconds === 0 ? 'Session expired' : 'Session idle'}</span>
        {Object.keys(drafts).length > 0 && <span>Drafts in memory</span>}
        <span className="editor-position">Ln {position.line}, Col {position.column} <span>Verilog</span></span>
      </footer>
      <nav className="mobile-nav" aria-label="Workspace views">
        <button type="button" aria-current={mobileView === 'code' ? 'page' : undefined}
          onClick={() => setMobileView('code')}><FileCodeIcon />Code</button>
        {inspectorTabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={mobileView === id ? 'page' : undefined}
            onClick={() => showInspector(id)}><Icon />{id === 'footprint' ? 'Pinout' : label}</button>
        ))}
      </nav>
    </div>
  )
}

export default function App() {
  const [loaded, setLoaded] = useState<{ challenge: Challenge; session?: Session }>()
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let subscribed = true
    Promise.all([
      request<Challenge>('challenge'),
      request<Session>('session').catch((reason: unknown) => {
        if (reason instanceof APIError && reason.status === 401) return undefined
        throw reason
      }),
    ]).then(([challenge, session]) => {
      if (subscribed) setLoaded({ challenge, session })
    }).catch((reason: unknown) => {
      if (subscribed) setError(stateMessage(reason))
    })
    return () => { subscribed = false }
  }, [attempt])

  return <IconContext.Provider value={iconDefaults}>
    {loaded ? <Workspace challenge={loaded.challenge} initialSession={loaded.session} /> : <div className="app-shell">
      <TopBar />
      <main className="loading-screen" aria-live="polite">
        {error ? <><WarningCircleIcon size={28} /><h1>Workspace unavailable</h1><p>{error}</p>
          <button className="primary-button" type="button" onClick={() => { setError(undefined); setAttempt(attempt + 1) }}>
            <ArrowClockwiseIcon /><ControlLabel>Retry</ControlLabel>
          </button></> : <><CpuIcon size={28} /><p>Loading the workspace…</p></>}
      </main>
    </div>}
  </IconContext.Provider>
}
