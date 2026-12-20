import { Component, type ReactNode } from 'react'

// If any screen crashes while drawing, show a clear page with a way out instead of a blank white screen.
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null }

  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) }
  }

  componentDidCatch(e: unknown) {
    ;(window as unknown as { __kinNote?: (m: unknown) => void }).__kinNote?.(e instanceof Error ? e.message : e)
  }

  render() {
    if (this.state.error === null) return this.props.children
    const clear = (window as unknown as { __kinClear?: () => void }).__kinClear
    return (
      <div style={{ minHeight: '100vh', boxSizing: 'border-box', padding: '28px 22px', background: '#2C0107', color: '#fff', textAlign: 'center' }}>
        <h1 style={{ fontSize: 24, margin: '24px 0 8px' }}>Something went wrong</h1>
        <p style={{ fontSize: 16, lineHeight: 1.5, color: '#e8d5d9', margin: '0 auto 14px', maxWidth: 420 }}>
          Kinspirit hit a problem while showing this screen. Your chats are safe. Tap Reload. If it happens again, tap Clear and reload and send us a screenshot of this page.
        </p>
        <p style={{ fontSize: 12, color: '#e8d5d9', wordBreak: 'break-all' }}>{this.state.error.slice(0, 220)}</p>
        <button onClick={() => location.reload()} style={{ fontSize: 17, padding: '12px 28px', border: 0, borderRadius: 999, background: '#C42759', color: '#fff', margin: 4 }}>Reload</button>
        <button
          onClick={() => (clear ? clear() : location.reload())}
          style={{ fontSize: 17, padding: '12px 28px', border: '2px solid #C42759', borderRadius: 999, background: 'transparent', color: '#fff', margin: 4 }}
        >
          Clear and reload
        </button>
      </div>
    )
  }
}
