import { useCallback, useEffect, useState } from 'react'
import { ApiError, createCommunity, myCommunities, type CommunityRow } from '../api'
import { ROLE_LABEL } from '../workspace'
import { Avatar } from './Avatar'
import { CommunityView } from './CommunityView'

/** Settings card: my workspaces (churches, schools, teams) and a way to start one. */
export function CommunitiesCard() {
  const [rows, setRows] = useState<CommunityRow[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    myCommunities()
      .then(setRows)
      .catch(() => setRows([]))
  }, [])
  useEffect(load, [load])

  const create = async () => {
    const t = name.trim()
    if (!t || busy) return
    setBusy(true)
    setError('')
    try {
      const id = await createCommunity(t, '')
      setNaming(false)
      setName('')
      load()
      setOpen(id)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not create it. Check your internet and try again.')
    } finally {
      setBusy(false)
    }
  }

  if (open)
    return (
      <CommunityView
        id={open}
        onBack={() => {
          setOpen(null)
          load()
        }}
        onGone={() => {
          setOpen(null)
          load()
        }}
      />
    )

  return (
    <div className="settings-card">
      <h2 className="section-title flush">Communities</h2>
      <p className="muted">Bring related groups under one roof: a community has announcements for everyone and sub-groups people choose to join.</p>
      <ul className="rows">
        {rows?.map((w) => (
          <li key={w.id} className="row person">
            <button type="button" className="row-hit" onClick={() => setOpen(w.id)}>
              <Avatar src={null} name={w.name} group />
              <span className="row-main">
                <span className="row-name">{w.name}</span>
                <span className="row-bottom"><span className="row-preview">
                  {w.members} {w.members === 1 ? 'person' : 'people'} · {w.groups} {w.groups === 1 ? 'group' : 'groups'} · {ROLE_LABEL[w.my_role]}
                </span></span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {naming ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <input className="sheet-input" autoFocus aria-label="Community name" maxLength={60} placeholder="e.g. Grace Church family" value={name} onChange={(e) => setName(e.target.value)} />
          {error && <p className="error">{error}</p>}
          <div className="sheet-actions">
            <button type="button" className="btn btn-quiet" onClick={() => setNaming(false)}>
              Cancel
            </button>
            <button type="submit" className="btn" disabled={!name.trim() || busy}>
              {busy ? 'Creating…' : 'Create'}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn btn-quiet" onClick={() => setNaming(true)}>
          Create a community
        </button>
      )}
    </div>
  )
}
