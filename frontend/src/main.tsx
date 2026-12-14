import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './App'
import { SessionProvider } from './state/session'
import { ThemeProvider } from './state/theme'
import './styles/index'

const container = document.getElementById('root')
if (!container) {
  throw new Error('Uygulama kökü (#root) bulunamadı.')
}

createRoot(container).render(
  <StrictMode>
    <ThemeProvider>
      <SessionProvider>
        <App />
      </SessionProvider>
    </ThemeProvider>
  </StrictMode>,
)
