import { beforeEach, describe, expect, it, vi } from 'vitest'

const rows = [
  { id: 'a', username: 'amy', avatar_url: null, added_at: '2026-12-03T10:00:00Z', seen: false },
  { id: 'b', username: 'ben', avatar_url: null, added_at: '2026-12-03T09:00:00Z', seen: true },
]
const addedMe = vi.fn()
const markAddedSeen = vi.fn()
vi.mock('../src/api', () => ({ addedMe: () => addedMe(), markAddedSeen: () => markAddedSeen() }))

import { clearAddedMe, currentAddedMe, dropAddedMe, markAddedSeenNow, refreshAddedMe } from '../src/addedMe'

describe('people who added me', () => {
  beforeEach(() => {
    addedMe.mockReset()
    markAddedSeen.mockReset()
    clearAddedMe()
  })

  it('loads the list, newest first as the server sends it', async () => {
    addedMe.mockResolvedValue(rows)
    await refreshAddedMe()
    expect(currentAddedMe().map((p) => p.username)).toEqual(['amy', 'ben'])
    expect(currentAddedMe().filter((p) => !p.seen)).toHaveLength(1)
  })

  it('marks everyone seen, and tells the server only when something was unseen', async () => {
    addedMe.mockResolvedValue([rows[1]])
    await refreshAddedMe()
    await markAddedSeenNow()
    expect(markAddedSeen).not.toHaveBeenCalled()

    addedMe.mockResolvedValue(rows)
    await refreshAddedMe()
    await markAddedSeenNow()
    expect(markAddedSeen).toHaveBeenCalledTimes(1)
    expect(currentAddedMe().every((p) => p.seen)).toBe(true)
    await markAddedSeenNow()
    expect(markAddedSeen).toHaveBeenCalledTimes(1)
  })

  it('keeps the old list when the server cannot be reached', async () => {
    addedMe.mockResolvedValue(rows)
    await refreshAddedMe()
    addedMe.mockRejectedValue(new Error('offline'))
    await refreshAddedMe()
    expect(currentAddedMe()).toHaveLength(2)
  })

  it('drops someone once they are added back', async () => {
    addedMe.mockResolvedValue(rows)
    await refreshAddedMe()
    dropAddedMe('a')
    expect(currentAddedMe().map((p) => p.id)).toEqual(['b'])
  })
})
