import { useEffect, useRef, useState } from 'react'
import {
  ApiError,
  addContact,
  cachedProfile,
  listContacts,
  searchPeople,
  startChat,
  type Person,
} from '../api'
import { Avatar } from './Avatar'
import type { ChatTarget } from './ChatsTab'
import { SearchIcon } from './icons'
import { ProfileView } from './ProfileView'
import { FindFriends } from './FindFriends'
import { shareProfile } from '../invite'
import { dropAddedMe, markAddedSeenNow, refreshAddedMe, useAddedMe } from '../addedMe'

let cache: Person[] | null = null

export function ContactsTab({ onOpen, autoFocus }: { onOpen: (c: ChatTarget) => void; autoFocus?: boolean }) {
  const [contacts, setContacts] = useState<Person[] | null>(cache)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Person[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [busy, setBusy] = useState('')
  const [profile, setProfile] = useState<Person | null>(null)
  const [finding, setFinding] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const addedMe = useAddedMe()

  useEffect(() => {
    void refreshAddedMe().then(() => markAddedSeenNow())
  }, [])

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.')

  useEffect(() => {
    let dead = false
    listContacts()
      .then((rows) => {
        cache = rows
        if (!dead) setContacts(rows)
      })
      .catch((e: unknown) => !dead && fail(e))
    return () => {
      dead = true
    }
  }, [])

  useEffect(() => {
    if (autoFocus) input.current?.focus()
  }, [autoFocus])

  const clean = q.trim().replace(/^@/, '')
  useEffect(() => {
    if (clean.length < 2) {
      setResults(null)
      setSearching(false)
      return
    }
    setSearching(true)
    let dead = false
    const t = setTimeout(() => {
      searchPeople(clean)
        .then((rows) => {
          if (dead) return
          setResults(rows)
          setError('')
        })
        .catch((e: unknown) => !dead && fail(e))
        .finally(() => !dead && setSearching(false))
    }, 300)
    return () => {
      dead = true
      clearTimeout(t)
    }
  }, [clean])

  const known = new Set((contacts ?? []).map((c) => c.id))

  const open = async (p: Person) => {
    setBusy(p.id)
    setError('')
    try {
      const id = await startChat(p.id)
      onOpen({ id, name: `@${p.username}`, avatar: p.avatar_url, userId: p.id })
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }

  const add = async (p: Person) => {
    setBusy(p.id)
    try {
      await addContact(p.id)
      dropAddedMe(p.id)
      const next = [...(contacts ?? []), p].sort((a, b) => a.username.localeCompare(b.username))
      cache = next
      setContacts(next)
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }

  const list = results ?? contacts ?? []
  const showingResults = results !== null

  return (
    <section className="tab">
      <label className="search">
        <SearchIcon />
        <input
          ref={input}
          type="search"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Find people by username"
          aria-label="Find people by username"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>

      {error && <p className="error center">{error}</p>}

      <button type="button" className="btn find-btn" onClick={() => setFinding(true)}>
        Find friends from my contacts
      </button>
      <button
        type="button"
        className="link-btn"
        onClick={() => {
          const me = cachedProfile()?.username
          if (me) void shareProfile(me)
        }}
      >
        Invite friends with my link
      </button>

      {!showingResults && addedMe.length > 0 && (
        <>
          <h2 className="section-title">Added you</h2>
          <ul className="rows">
            {addedMe.map((p) => (
              <li key={p.id} className="row person">
                <button type="button" className="row-hit" aria-label={`View @${p.username}'s profile`} onClick={() => setProfile(p)}>
                  <Avatar src={p.avatar_url} name={p.username} />
                  <span className="row-main">
                    <span className="row-name">@{p.username}</span>
                    <span className="row-preview">added you as a contact</span>
                  </span>
                </button>
                <button type="button" className="mini-btn" disabled={busy === p.id} onClick={() => void add(p)}>
                  Add back
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="section-title">{showingResults ? 'People' : 'My contacts'}</h2>

      {contacts === null && !error && <p className="muted center">Loading…</p>}
      {showingResults && !searching && list.length === 0 && (
        <p className="muted center">No one found for “{clean}”.</p>
      )}
      {!showingResults && contacts !== null && contacts.length === 0 && (
        <div className="empty-card">
          <span className="empty-mark" aria-hidden="true" />
          <h1>No contacts yet</h1>
          <p>Type a friend’s username above to find them.</p>
        </div>
      )}

      <ul className="rows">
        {list.map((p) => (
          <li key={p.id} className="row person">
            <button type="button" className="row-hit" disabled={busy === p.id} onClick={() => void open(p)}>
              <span
                role="button"
                tabIndex={0}
                aria-label={`View @${p.username}'s profile`}
                className="avatar-tap"
                onClick={(e) => {
                  e.stopPropagation()
                  setProfile(p)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation()
                    setProfile(p)
                  }
                }}
              >
                <Avatar src={p.avatar_url} name={p.username} />
              </span>
              <span className="row-main">
                <span className="row-name">@{p.username}</span>
                <span className="row-preview">Tap to chat · tap the photo for their profile</span>
              </span>
            </button>
            {showingResults && !known.has(p.id) && (
              <button type="button" className="mini-btn" disabled={busy === p.id} onClick={() => void add(p)}>
                Add
              </button>
            )}
          </li>
        ))}
      </ul>
      {finding && (
        <FindFriends
          mine={known}
          onClose={() => setFinding(false)}
          onAdded={(p) => {
            const next = [...(contacts ?? []), p].sort((a, b) => a.username.localeCompare(b.username))
            cache = next
            setContacts(next)
          }}
          onMessage={(p) => {
            setFinding(false)
            void open(p)
          }}
        />
      )}
      {profile && (
        <ProfileView
          person={profile}
          onClose={() => setProfile(null)}
          onMessage={(p) => {
            setProfile(null)
            void open(p)
          }}
        />
      )}
    </section>
  )
}
