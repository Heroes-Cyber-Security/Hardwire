import { CpuIcon } from '@phosphor-icons/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.scss'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <main>
      <h1><CpuIcon weight="fill" /> Hardwire</h1>
      <p>Hardware reverse engineering for CTF</p>
    </main>
  </StrictMode>,
)
