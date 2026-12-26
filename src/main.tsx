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
import { intentUrl, shouldOfferApp, watchOwnLinks } from './appLinks'
import { OpenInApp } from './app/OpenInApp'
import { captureCall, captureGroup, captureInvite, captureMeeting } from './invite'

const waitlistPage = isWaitlistPath(location.pathname)
if (waitlistPage) location.replace(WAITLIST_URL)

applyTheme(getTheme())
void initNative()
if (!isNative()) watchForUpdate()
// Read the link before capturing it (capturing tidies the address bar).
const offerApp = shouldOfferApp(location.pathname, location.search, navigator.userAgent) ? intentUrl(location.pathname, location.origin) : null
watchOwnLinks()
if (!waitlistPage) {
  captureInvite()
  captureMeeting()
  captureGroup()
  captureCall()
}

const root = createRoot(document.getElementById('root')!)
const show = (gate: string | null) =>
  root.render(
    <StrictMode>
      <ErrorBoundary>{waitlistPage ? null : gate ? <OpenInApp intent={gate} onWeb={() => show(null)} /> : <App />}</ErrorBoundary>
    </StrictMode>,
  )
show(offerApp)
