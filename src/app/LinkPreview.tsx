import { useEffect, useState } from 'react'
import { dataSaver } from '../dataSaver'
import { hostOf, type Preview } from '../links'
import { linkPreview } from '../linkPreview'

/** The card under a message that holds a web address: site, title, short description and picture. Tap it to open the page. */
export function LinkPreview({ href }: { href: string }) {
  const [p, setP] = useState<Preview | null>(null)
  const [broken, setBroken] = useState(false)
  const saver = dataSaver()
  useEffect(() => {
    if (saver) return // data saver: no extra downloads
    let dead = false
    void linkPreview(href).then((r) => !dead && setP(r))
    return () => {
      dead = true
    }
  }, [href, saver])
  if (!p) return null
  return (
    <a className="link-card" href={href} target="_blank" rel="noopener noreferrer">
      {p.image && !broken && <img className="link-card-img" src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />}
      <span className="link-card-body">
        <span className="link-card-site">{p.site || hostOf(href)}</span>
        {p.title && <span className="link-card-title">{p.title}</span>}
        {p.description && <span className="link-card-desc">{p.description}</span>}
      </span>
    </a>
  )
}
