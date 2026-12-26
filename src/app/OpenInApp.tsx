import { useEffect } from 'react'

/** A link opened in an Android browser: try the app first, and let the person carry on here if they prefer. */
export function OpenInApp({ intent, onWeb }: { intent: string; onWeb: () => void }) {
  useEffect(() => {
    // Phones with the app switch straight to it. Some browsers only allow this after a tap, hence the button.
    const t = window.setTimeout(() => location.replace(intent), 150)
    return () => window.clearTimeout(t)
  }, [intent])
  return (
    <main className="open-in-app">
      <img src="/logo-mark.png" alt="" width={72} height={72} />
      <p className="sheet-title">Open in Kinspirit</p>
      <a className="btn" href={intent}>
        Open the app
      </a>
      <button type="button" className="btn btn-quiet" onClick={onWeb}>
        Continue on the web
      </button>
    </main>
  )
}
