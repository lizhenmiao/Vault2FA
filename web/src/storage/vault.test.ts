import { expect, it, vi } from 'vitest'
import { createVault, unlockWithPassword } from '../crypto/envelope'
import { saveVault } from './vault'
import { setItem } from './db'

vi.mock('./db', () => ({ setItem: vi.fn() }))

it('缓存不携带登录凭据，口令仍能解锁并派生同步凭据', async () => {
  const password = 'synthetic-test-password'
  const { vault, loginHash } = await createVault('test', password)
  await saveVault(vault)
  const cached = vi.mocked(setItem).mock.calls[0][1]
  expect(cached).toEqual({ ...vault, loginHash: '' })
  expect(vault.loginHash).toBe(loginHash)
  const result = await unlockWithPassword({ ...vault, loginHash: '' }, password)
  expect(result.loginHash).toBe(loginHash)
  result.encryptionKey.fill(0)
}, 15000)
