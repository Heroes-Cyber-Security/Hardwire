import {
  ArrowClockwiseIcon, ArrowRightIcon, CheckCircleIcon, ClockIcon, CodeIcon, CopyIcon, CpuIcon,
  FileCodeIcon, FlagIcon, FlaskIcon, IconContext, InfoIcon, PlayIcon, PowerIcon, QuestionIcon,
  UploadSimpleIcon, WarningCircleIcon, XIcon,
} from '@phosphor-icons/react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, KeyboardEvent } from 'react'
import { APIError, request } from './api'
import type { Challenge, Session, Waveform as Recording } from './api'
import { startingSource } from './sources'
import type { LabFile } from './sources'
import { Footprint } from './Footprint'
import { Waveform } from './Waveform'

const Editor = lazy(() => import('./Editor'))
const files = ['solve_tb.v', 'reversed.v'] as const
const iconDefaults = { weight: 'fill', size: 18 } as const

type Drafts = Partial<Record<LabFile, string>>
type Notice = { text: string; style: 'info' | 'error' }

function storedDrafts(key: string): Drafts {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? '{}')
    return Object.fromEntries(files.filter((file) => typeof parsed?.[file] === 'string')
      .map((file) => [file, parsed[file]]))
  } catch {
    return {}
  }
}

function stateMessage(error: unknown) {
  return error instanceof APIError ? error.message : 'The Hardwire service is unavailable. Try again shortly.'
}

function duration(seconds: number) {
  const value = formatClock(seconds)
  if (seconds < 60) return `${seconds}s`
  const [minutes, remainder] = value.split(':')
  return +remainder === 0 ? `${+minutes} min` : `${+minutes}m ${+remainder}s`
}

function formatClock(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function Guide({ dialog }: { dialog: React.RefObject<HTMLDialogElement | null> }) {
  return (
    <dialog ref={dialog} className="guide-dialog" aria-labelledby="guide-heading"
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
      <div className="guide-inner">
        <header className="panel-heading">
          <h2 id="guide-heading"><QuestionIcon /> Workspace guide</h2>
          <button className="icon-button" type="button" aria-label="Close guide" onClick={() => dialog.current?.close()}><XIcon /></button>
        </header>
        <ol>
          <li><strong>Launch.</strong> Open a temporary session and inspect the chip’s public pinout.</li>
          <li><strong>Probe.</strong> Use <code>solve_tb.v</code> to drive the input pins and record the output. Keep <code>$dumpvars(1, solve_tb)</code> to capture signals from the bench.</li>
          <li><strong>Rebuild.</strong> Implement the same top module and ports in <code>reversed.v</code>. Submit it to check your work against the author’s tests.</li>
        </ol>
        <p>Use Ctrl or ⌘ + Enter in the editor to run the selected file.</p>
      </div>
    </dialog>
  )
}

function TopBar({ session, seconds }: { session?: Session; seconds?: number }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <header className="top-bar">
      <div className="top-inner">
        <a className="wordmark" href="/" aria-label="Hardwire home">
          <span className="logo"><CpuIcon size={23} /></span>
          <span>HARDWIRE</span>
        </a>
        <span className="nav-divider" />
        <span className="nav-label">CTF Workbench</span>
        <div className="top-actions">
          <button type="button" className="quiet-button guide-button" onClick={() => dialog.current?.showModal()}>
            <QuestionIcon size={17} /> <span>Guide</span>
          </button>
          <span className={`session-status ${session ? 'session-live' : ''}`}>
            <span className="session-dot" />
            <span className="session-label">{session ? (seconds === 0 ? 'Session expired' : 'Session active') : 'Session offline'}</span>
            {session && seconds !== undefined && seconds > 0 && <code>{formatClock(seconds)}</code>}
          </span>
        </div>
      </div>
      <Guide dialog={dialog} />
    </header>
  )
}

function Workspace({ challenge, initialSession }: { challenge: Challenge; initialSession?: Session }) {
  const key = 'hardwire.drafts.' + challenge.id
  const [drafts, setDrafts] = useState(() => storedDrafts(key))
  const [session, setSession] = useState(initialSession)
  const [now, setNow] = useState(Date.now)
  const [file, setFile] = useState<LabFile>('solve_tb.v')
  const [cursor, setCursor] = useState({ line: 1, column: 1 })
  const [recording, setRecording] = useState<Recording>()
  const [recordingNumber, setRecordingNumber] = useState(0)
  const [busy, setBusy] = useState<'launch' | 'probe' | 'submit'>()
  const busyRef = useRef(false)
  const [notice, setNotice] = useState<Notice>()
  const [copied, setCopied] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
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
      localStorage.setItem(key, JSON.stringify(drafts))
    } catch {
      // The editor still works when local storage is unavailable.
    }
  }, [key, drafts])

  async function launch() {
    if (busyRef.current || active) return
    busyRef.current = true
    setBusy('launch')
    setNotice(undefined)
    try {
      setSession(await request<Session>('launch', {}))
      setNow(Date.now())
      setRecording(undefined)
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
        const { waveform } = await request<{ waveform: Recording }>('probe', { source })
        setRecording(waveform)
        setRecordingNumber((number) => number + 1)
      } else {
        const result = await request<{ solved: boolean; flag?: string; message?: string }>('submit', { source })
        if (result.solved && result.flag) {
          setSession((current) => current && { ...current, solved: true, flag: result.flag })
          setCopied(false)
        } else {
          setNotice({ text: result.message ?? 'Challenge is not solved yet.', style: 'info' })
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

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>) {
    const first = files[0]
    const last = files[1]
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'Home' ? first : event.key === 'End' ? last : file === first ? last : first
    changeTab(next)
    tabRefs.current[next]?.focus()
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const uploaded = event.target.files?.[0]
    event.target.value = ''
    if (!uploaded) return
    if (uploaded.size > 64 * 1024) {
      setNotice({ text: 'Choose a Verilog file up to 64 KiB.', style: 'error' })
      return
    }
    try {
      const text = await uploaded.text()
      setDrafts((current) => ({ ...current, [file]: text }))
      setNotice(undefined)
    } catch {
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
    <>
      <TopBar session={session} seconds={seconds} />
      <main className="workspace">
        <section className="challenge-hero" aria-labelledby="challenge-title">
          <div>
            <div className="challenge-label">
              <span>{challenge.id}</span><span className="label-divider" /> Hardware reverse engineering
            </div>
            <h1 id="challenge-title">{challenge.title}</h1>
            <p>{challenge.description}</p>
          </div>
          <div className="hero-actions">
            <button type="button" className={`primary-button launch-button ${active ? 'launched' : ''}`}
              disabled={!!busy || active} onClick={launch}>
              {busy === 'launch' ? <ArrowClockwiseIcon className="spin" /> : active ? <CheckCircleIcon /> : <PowerIcon />}
              {busy === 'launch' ? 'Launching…' : active ? 'Workspace launched' : session ? 'Launch new session' : 'Launch workspace'}
              {!active && busy !== 'launch' && <ArrowRightIcon className="action-arrow" size={16} />}
            </button>
            <span className="hero-detail"><ClockIcon size={14} /> {duration(challenge.sessionSeconds)} session</span>
          </div>
        </section>
        {session?.flag && (
          <div className="flag-banner" role="status">
            <FlagIcon size={23} />
            <div><strong>Challenge solved</strong><span>All author checks passed.</span></div>
            <input readOnly aria-label="Challenge flag" ref={flagInput} value={session.flag} />
            <button className="quiet-button" type="button" onClick={copyFlag}>
              {copied ? <CheckCircleIcon /> : <CopyIcon />} {copied ? 'Copied' : 'Copy flag'}
            </button>
          </div>
        )}
        <div className="lab-grid">
          <Footprint key={challenge.package} packageName={challenge.package} reference={challenge.id} footprint={session?.footprint} />
          <section className="panel editor-panel" aria-labelledby="editor-heading">
            <header className="panel-heading">
              <h2 id="editor-heading"><CodeIcon /> Verilog workspace</h2>
              <button type="button" className="quiet-button upload-button" onClick={() => fileInput.current?.click()} disabled={!!busy}>
                <UploadSimpleIcon size={16} /> Import file
              </button>
              <input type="file" ref={fileInput} accept=".v,.sv,.txt,text/plain" className="visually-hidden"
                aria-label={'Import ' + file} tabIndex={-1} onChange={upload} />
            </header>
            <div className="editor-tabs" role="tablist" aria-label="Submission files">
              {files.map((name) => (
                <button key={name} id={name + '-tab'} ref={(element) => { tabRefs.current[name] = element }}
                  className="file-tab" type="button" role="tab" aria-selected={file === name}
                  aria-controls="code-panel" tabIndex={file === name ? 0 : -1} onKeyDown={navigateTabs}
                  onClick={() => changeTab(name)}>
                  {name === 'solve_tb.v' ? <FlaskIcon size={16} /> : <FileCodeIcon size={16} />} {name}
                </button>
              ))}
            </div>
            <div className="editor-content" id="code-panel" role="tabpanel" aria-labelledby={file + '-tab'}>
              <Suspense fallback={<div className="editor-loading">Loading editor…</div>}>
                <Editor file={file} source={source} onChange={(text) => setDrafts((current) => ({ ...current, [file]: text }))}
                  onCursor={(line, column) => setCursor({ line, column })} onRun={run} />
              </Suspense>
            </div>
            <div className="editor-status">
              <span>Ln {cursor.line}, Col {cursor.column}</span>
              <span>Verilog <i /> UTF-8</span>
            </div>
            <footer className="editor-actions">
              <p>{canProbe ? 'Drive the pins and inspect the waveform.' : 'Submit your reconstruction for grading.'}</p>
              <button type="button" className="primary-button run-button" disabled={!active || !!busy}
                onClick={run}>
                {busy === 'probe' || busy === 'submit' ? <ArrowClockwiseIcon className="spin" /> : canProbe ? <PlayIcon /> : <FlagIcon />}
                {canProbe ? (busy === 'probe' ? 'Simulating…' : 'Run simulation') : (busy === 'submit' ? 'Checking…' : 'Submit solution')}
              </button>
            </footer>
          </section>
        </div>
        {notice && (
          <div className={`notice notice-${notice.style}`} role={notice.style === 'error' ? 'alert' : 'status'}>
            {notice.style === 'error' ? <WarningCircleIcon /> : <InfoIcon />}
            <span>{notice.text}</span>
            <button type="button" className="icon-button" aria-label="Dismiss notice" onClick={() => setNotice(undefined)}><XIcon size={15} /></button>
          </div>
        )}
        <Waveform key={recordingNumber} recording={recording} running={busy === 'probe'} />
        <footer className="workspace-footer">
          <a href="https://synelia.hanz.dev" target="_blank" rel="noreferrer">Powered by Synelia MCP <ArrowRightIcon size={13} /></a>
        </footer>
      </main>
    </>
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
    {loaded ? <Workspace challenge={loaded.challenge} initialSession={loaded.session} /> : <>
      <TopBar />
      <main className="workspace loading-screen" aria-live="polite">
        {error ? <><WarningCircleIcon size={28} /><h1>Workspace unavailable</h1><p>{error}</p>
          <button className="primary-button" type="button" onClick={() => { setError(undefined); setAttempt(attempt + 1) }}>
            <ArrowClockwiseIcon /> Retry
          </button></> : <><CpuIcon size={28} /><p>Loading the workspace…</p></>}
      </main>
    </>}
  </IconContext.Provider>
}
