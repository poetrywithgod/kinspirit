import '@fontsource/fredoka/500.css'
import '@fontsource/fredoka/600.css'
import '@fontsource/nunito/400.css'
import '@fontsource/nunito/600.css'
import '@fontsource/nunito/700.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './App.css'
import App from './App.tsx'
import { ErrorBoundary } from './app/ErrorBoundary'
import { WAITLIST_URL, isWaitlistPath } from './waitlist'
import { applyTheme, getTheme } from './theme'
import { initNative, isNative } from './native'
import { watchForUpdate } from './updateNotice'
import { captureCall, captureGroup, captureInvite, captureMeeting } from './invite'

const waitlistPage = isWaitlistPath(location.pathname)
if (waitlistPage) location.replace(WAITLIST_URL)

applyTheme(getTheme())
void initNative()
if (!isNative()) watchForUpdate()
if (!waitlistPage) {
  captureInvite()
  captureMeeting()
  captureGroup()
  captureCall()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>{waitlistPage ? null : <App />}</ErrorBoundary>
  </StrictMode>,
)
