/** 使用内存存储验证多账号缓存的读写与清理，不接触真实浏览器数据。 */
import { afterEach, expect, it, vi } from 'vitest'
import type { Snapshot } from '@/crypto/records'
import { ACTIVE_USER_KEY, clearVaultCache, readVaultCache, saveVaultCache } from '../vault'
import { downloadBackup } from '../backup'

vi.mock('@/config/app', () => ({ APP_NAME: '示例应用' }))
const records = new Map<string, unknown>()
vi.mock('../db', () => ({
  getItem: async (key: string) => records.get(key) ?? null,
  setItem: async (key: string, value: unknown) => {
    records.set(key, value)
  },
  removeItem: async (key: string) => {
    records.delete(key)
  },
}))

const user = { id: 'alice', email: 'alice@example.com', admin: false, session: 'a' }
const other = { id: 'bob', email: 'bob@example.com', admin: false, session: 'b' }
const wrap = { nonce: 'nonce', ct: 'ciphertext', salt: 'salt' }
const snapshot: Snapshot = {
  header: { format: 3, master: wrap, recovery: wrap },
  revision: 1,
  items: {},
}

afterEach(() => {
  records.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('展示名只影响备份文件名，账号标识和密文缓存键保持固定', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-22T12:00:00Z'))
  const link = { download: '', click: vi.fn() }
  vi.stubGlobal('document', { createElement: () => link })
  downloadBackup(snapshot)
  expect(link.download).toBe('示例应用-2026-12-22.json')
  vi.runAllTimers()
  await saveVaultCache(user, snapshot)
  expect(ACTIVE_USER_KEY).toBe('vault:active-user')
  expect(records.has(`vault:cache:${user.id}`)).toBe(true)
})

it('退出只清理对应账号，保留其他标签页已切换的账号和密文', async () => {
  const removeItem = vi.fn()
  vi.stubGlobal('localStorage', { getItem: () => other.id, removeItem })
  await saveVaultCache(user, snapshot)
  await saveVaultCache(other, snapshot)
  await clearVaultCache(user.id)
  expect(removeItem).not.toHaveBeenCalled()
  expect(await readVaultCache(user.id)).toBeNull()
  expect(await readVaultCache(other.id)).toEqual({ user: other, value: snapshot })
  await clearVaultCache(other.id)
  expect(removeItem).toHaveBeenCalledWith(ACTIVE_USER_KEY)
  expect(records.size).toBe(0)
})

it('拒绝读取归属与缓存键不一致的快照', async () => {
  await saveVaultCache(user, snapshot)
  const key = `vault:cache:${user.id}`
  expect(records.has(key)).toBe(true)
  records.set(key, { user: other, value: snapshot })
  expect(await readVaultCache(user.id)).toBeNull()
})
