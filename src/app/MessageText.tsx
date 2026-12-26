import { Fragment, type ReactNode } from 'react'
import { parseMessage, type Node } from '../format'

const TAG = { b: 'strong', i: 'em', u: 'u', s: 's' } as const

/** A chat message with its formatting, quotes and tappable links. `plain` renders ordinary text (mentions). */
export function MessageText({ body, plain }: { body: string; plain: (t: string) => ReactNode }) {
  const render = (nodes: Node[]): ReactNode =>
    nodes.map((n, i) => {
      if ('mark' in n) {
        const Tag = TAG[n.mark]
        return <Tag key={i}>{render(n.children)}</Tag>
      }
      if ('href' in n)
        return (
          <a key={i} className="msg-link" href={n.href} target="_blank" rel="noopener noreferrer">
            {n.text}
          </a>
        )
      return <Fragment key={i}>{plain(n.text)}</Fragment>
    })
  return (
    <>
      {parseMessage(body).map((b, i) =>
        b.quote ? (
          <span key={i} className="msg-quote">
            {render(b.children)}
          </span>
        ) : (
          <Fragment key={i}>{render(b.children)}</Fragment>
        ),
      )}
    </>
  )
}
