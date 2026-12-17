import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '@/crypto/records'
import { fetchSnapshot } from './api'

const user = { id: 'test-user', email: 'test@example.com', admin: false, session: 'test-session' }
const box = { nonce: 'nonce', ct: 'ciphertext' }
const wrap = { ...box, salt: 'salt' }
const previous: Snapshot = {
  header: { format: 3, master: wrap, recovery: wrap },
  revision: 4,
  items: { keep: box, trash: box, folders: box },
}

afterEach(() => vi.unstubAllGlobals())

describe('保险库同步', () => {
  it('跨过永久删除后，用完整快照替换缓存中的条目', async () => {
    const items = { keep: box, folders: box }
    const response = { ...previous, revision: 5, full: true, items }
    const fetch = vi.fn().mockResolvedValue(Response.json(response))
    vi.stubGlobal('fetch', fetch)

    expect(await fetchSnapshot(user, previous)).toEqual({ ...previous, revision: 5, items })
    expect(fetch).toHaveBeenCalledWith('/api/vault?after=4&acceptFull=1', expect.any(Object))
    expect(previous.items.trash).toEqual(box)
  })

  it('保留普通增量同步中没有变更的条目', async () => {
    const items = { added: box }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...previous, revision: 5, items })))

    expect(await fetchSnapshot(user, previous)).toEqual({
      ...previous,
      revision: 5,
      items: { ...previous.items, ...items },
    })
  })
})
