import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = { id: string; conversation_id: string; created_at: string; updated_at: string; body: string }
let server: Row[] = []
const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 60000).toISOString()
const row = (cid: string, n: number): Row => ({ id: `${cid}-${n}`, conversation_id: cid, created_at: at(n), updated_at: at(n), body: `m${n}` })

vi.mock('../src/api', () => ({
  myId: () => 'me',
  fetchMessages: vi.fn(async (cid: string, after?: string) => {
    const rows = server.filter((r) => r.conversation_id === cid)
    return after ? rows.filter((r) => r.updated_at >= after).slice(0, 200) : rows.slice(-200)
  }),
  fetchBefore: vi.fn(async (cid: string, iso: string, limit: number) => server.filter((r) => r.conversation_id === cid && r.created_at < iso).slice(-limit)),
}))

const { openHistory, syncHistory, olderHistory } = await import('../src/history')

const fill = (cid: string, n: number) => {
  server = Array.from({ length: n }, (_, i) => row(cid, i + 1))
}

describe('messages kept on the phone', () => {
  beforeEach(() => {
    server = []
  })

  it('shows the latest 200 at first, and they are still there after a restart without internet', async () => {
    fill('a', 450)
    const first = await syncHistory('a', null)
    expect(first.rows).toHaveLength(200)
    server = []
    const again = await openHistory('a')
    expect(again?.rows.map((r) => r.body)).toEqual(first.rows.map((r) => r.body))
  })

  it('catches up on everything that arrived while the app was closed, even more than one page', async () => {
    fill('b', 50)
    const first = await syncHistory('b', null)
    fill('b', 700)
    const next = await syncHistory('b', first.meta)
    expect(new Set(next.rows.map((r) => r.id)).size).toBeGreaterThanOrEqual(650)
    expect((await openHistory('b'))?.rows.at(-1)?.body).toBe('m700')
  })

  it('goes back to the very beginning page by page, then keeps it all', async () => {
    fill('c', 450)
    let meta = (await syncHistory('c', null)).meta
    let oldest = at(251)
    const seen = new Set<string>()
    for (let i = 0; i < 10; i++) {
      const r = await olderHistory('c', meta, oldest)
      meta = r.meta
      r.rows.forEach((m) => seen.add(m.body))
      if (r.rows.length) oldest = r.rows[0].created_at
      if (r.done) break
    }
    expect(seen.size).toBe(250)
    expect(meta.floor).toBe('')
    server = [] // now with no internet
    const stored = await olderHistory('c', meta, at(251))
    expect(stored.rows.at(-1)?.body).toBe('m250')
    expect(stored.rows).toHaveLength(100)
  })

  it('does not leave a hole when an old message far back is changed', async () => {
    fill('d', 450)
    const first = await syncHistory('d', null)
    server[0] = { ...server[0], updated_at: at(1000), body: 'edited' }
    await syncHistory('d', first.meta)
    const r = await olderHistory('d', first.meta, first.rows[0].created_at)
    expect(r.rows.map((m) => m.body)[0]).toBe('m151')
  })
})
