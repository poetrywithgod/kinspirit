// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { STORE_KEY, reloadSession } from '../src/supabase'

const session = { access_token: 't', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'me', email: 'me@x.com' } }
let calls: { url: string; init?: RequestInit }[] = []

function fetchReturns(status: number, body: unknown) {
  calls = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  })
}

const api = await import('../src/api')

describe('talking to the server', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem(STORE_KEY, JSON.stringify(session))
    reloadSession() // a logged-in person
  })

  it('searchMessages keeps filter characters out of the query', async () => {
    fetchReturns(200, [])
    await api.searchMessages('c1', 'a,b)(*%\\c')
    const url = decodeURIComponent(calls[0].url)
    expect(url).toContain('or=(body.ilike.*a b c*,file_name.ilike.*a b c*)')
    expect(url).not.toMatch(/ilike\.\*[^*]*[,()%\\]/)
  })

  it('searchMessages needs at least two letters', async () => {
    fetchReturns(200, [])
    expect(await api.searchMessages('c1', 'a')).toEqual([])
    expect(calls).toHaveLength(0)
  })

  it('changeUsername rejects bad names before asking the server', async () => {
    fetchReturns(200, true)
    await expect(api.changeUsername('ab')).rejects.toMatchObject({ code: 'bad_username' })
    await expect(api.changeUsername('has space')).rejects.toMatchObject({ code: 'bad_username' })
    expect(calls).toHaveLength(0)
  })

  it('changeUsername explains the 30-day limit', async () => {
    calls = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init })
      if (String(url).includes('username_available')) return new Response('true', { status: 200 })
      return new Response(JSON.stringify({ code: 'P0001', message: 'username_recently_changed' }), { status: 400 })
    })
    await expect(api.changeUsername('Ada_99')).rejects.toMatchObject({ code: 'username_recent' })
  })

  it('wrong password on delete stops before anything is deleted', async () => {
    fetchReturns(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
    await expect(api.deleteAccount('nope')).rejects.toMatchObject({ code: 'invalid_credentials' })
    expect(calls.every((c) => !c.url.includes('delete_my_account'))).toBe(true)
  })
})

describe('profile photos for the call screen', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem(STORE_KEY, JSON.stringify(session))
    reloadSession()
  })
  const A = '11111111-1111-1111-1111-111111111111'
  const B = '22222222-2222-2222-2222-222222222222'

  it('asks for the photos of the people given, and says null for people without one', async () => {
    fetchReturns(200, [{ id: A, avatar_url: 'https://x/a.jpg' }])
    const m = await api.avatarsFor([A, B, A])
    expect(m.get(A)).toBe('https://x/a.jpg')
    expect(m.get(B)).toBeNull()
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toContain(`id=in.(${A},${B})`)
  })

  it('never puts odd ids into the query', async () => {
    fetchReturns(200, [])
    const m = await api.avatarsFor(['not-an-id', 'x),id.neq.(y'])
    expect(m.size).toBe(0)
    expect(calls).toHaveLength(0)
  })
  it('pinChat asks for the right pin and explains the 3 chat limit', async () => {
    fetchReturns(200, null)
    await api.pinChat('c1', true)
    expect(calls[0].url).toContain('/rpc/pin_chat')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ cid: 'c1', pin: true })
    fetchReturns(400, { message: 'too many pinned chats' })
    await expect(api.pinChat('c2', true)).rejects.toThrow('up to 3 chats')
  })

  it('pinMessage and pinnedMessages call their functions', async () => {
    fetchReturns(200, null)
    await api.pinMessage('m1', false)
    expect(calls[0].url).toContain('/rpc/pin_message')
    fetchReturns(200, [{ id: 'm1' }])
    expect((await api.pinnedMessages('c1'))[0].id).toBe('m1')
    expect(calls[0].url).toContain('/rpc/pinned_messages_for')
  })

  it('setGroupCover with no photo removes it without uploading', async () => {
    fetchReturns(200, null)
    expect(await api.setGroupCover('c1', null)).toBeNull()
    expect(calls).toHaveLength(1)
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ cid: 'c1', new_url: null })
  })

  it('setGroupDescription sends the text', async () => {
    fetchReturns(200, null)
    await api.setGroupDescription('c1', 'Pray daily')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ cid: 'c1', new_description: 'Pray daily' })
  })
  it('community calls use the right functions and explain errors', async () => {
    fetchReturns(200, 'c1')
    expect(await api.createCommunity('Grace', 'Home')).toBe('c1')
    expect(calls[0].url).toContain('/rpc/create_community')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ cname: 'Grace', cdesc: 'Home' })
    fetchReturns(200, null)
    await api.joinCommunityGroup('c1', 'g1')
    expect(calls[0].url).toContain('/rpc/join_community_group')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ cid: 'c1', gid: 'g1' })
    fetchReturns(400, { message: 'too many communities' })
    await expect(api.createCommunity('Six', '')).rejects.toThrow('up to 5 communities')
    fetchReturns(400, { message: 'not allowed' })
    await expect(api.createCommunityGroup('c1', 'Youth')).rejects.toThrow('Only community admins')
  })

  it('shows a community group without the community name', () => {
    expect(api.groupShortName('Grace · Youth')).toBe('Youth')
    expect(api.groupShortName('Grace · Prayer · Early')).toBe('Prayer · Early')
    expect(api.groupShortName('Plain')).toBe('Plain')
  })
})

describe('bio', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem(STORE_KEY, JSON.stringify(session))
    reloadSession()
  })

  it('tidies a bio and keeps it to 300 characters', () => {
    expect(api.cleanBio('  Hello\r\n\r\n\r\n\r\nworld \u0000\u200b  ')).toBe('Hello\n\nworld')
    expect(api.cleanBio('x'.repeat(500))).toHaveLength(300)
    expect(api.cleanBio('   ')).toBe('')
  })

  it('saves the cleaned bio, and an empty one removes it', async () => {
    fetchReturns(200, [])
    expect(await api.setMyBio('  Teacher  ')).toBe('Teacher')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ bio: 'Teacher' })
    expect(calls[0].url).toContain('profiles?id=eq.me')
    await api.setMyBio('   ')
    expect(JSON.parse(String(calls[1]?.init?.body ?? calls[0].init?.body))).toEqual({ bio: null })
  })

  it('still shows the join date when the bio column does not exist yet', async () => {
    let n = 0
    vi.stubGlobal('fetch', async () => {
      n++
      return n === 1
        ? new Response(JSON.stringify({ code: '42703', message: 'column profiles.bio does not exist' }), { status: 400, headers: { 'content-type': 'application/json' } })
        : new Response(JSON.stringify([{ created_at: '2026-01-02T00:00:00Z' }]), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    expect(await api.profileDetails('u1')).toEqual({ since: '2026-01-02T00:00:00Z', bio: null })
  })
})

describe('deleting my account', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem(STORE_KEY, JSON.stringify(session))
    reloadSession()
  })

  const server = (opts: { storageFails?: boolean; files?: number }) => {
    calls = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const u = String(url)
      calls.push({ url: u, init })
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } })
      if (u.includes('grant_type=password')) return json({ access_token: 't' })
      if (u.includes('/rest/v1/messages')) {
        const rows = Array.from({ length: Math.min(opts.files ?? 0, 500) }, (_, i) => ({ file_path: `c/${i}.jpg`, created_at: '2026-01-01T00:00:00Z' }))
        return json(opts.files ? (calls.filter((c) => c.url.includes('/rest/v1/messages')).length === 1 ? rows : []) : [])
      }
      if (u.includes('/storage/v1/object/')) return opts.storageFails ? json({ message: 'boom' }, 500) : json([])
      return new Response(null, { status: 204 })
    })
  }

  it('removes my files and photo first, then the account', async () => {
    server({ files: 3 })
    await api.deleteAccount('pw')
    const order = calls.map((c) => c.url)
    const rm = order.findIndex((u) => u.includes('/storage/v1/object/chat-files'))
    const photo = order.findIndex((u) => u.includes('/storage/v1/object/avatars'))
    const del = order.findIndex((u) => u.includes('delete_my_account'))
    expect(rm).toBeGreaterThan(-1)
    expect(photo).toBeGreaterThan(-1)
    expect(del).toBeGreaterThan(Math.max(rm, photo))
  })

  it('does NOT delete the account if its files cannot be removed', async () => {
    server({ files: 2, storageFails: true })
    await expect(api.deleteAccount('pw')).rejects.toMatchObject({ code: 'files_not_removed' })
    expect(calls.some((c) => c.url.includes('delete_my_account'))).toBe(false)
  })
})
