import { it, expect, vi } from 'vitest'
import { createVault, saveVaultData } from '../envelope'
import {
  decodeItems,
  encodeChanges,
  makeHeader,
  openHeader,
  readBackup,
  uniqueAccounts,
} from '../records'
import { createAccountFromParsed, generateTOTP, searchAccounts } from '@/totp'

const row = {
  ...createAccountFromParsed({
    issuer: '服务',
    label: 'test@example.com',
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA256',
    digits: 8,
    period: 60,
    type: 'totp',
  }),
  alias: 'work',
  tags: ['付款'],
  folder: '日常',
}
it('单用户文件与本机缓存都可导入，保留 TOTP 参数与软删除标记', async () => {
  const filePassword = 'example-file-password'
  const fileVault = await createVault('demo', filePassword)
  const deleted = { ...row, id: crypto.randomUUID(), deletedAt: new Date().toISOString() }
  const vault = await saveVaultData(fileVault.vault, fileVault.encryptionKey, { accounts: [row, deleted] })
  for (const data of [
    await readBackup({ vault }, filePassword, false),
    await readBackup(vault, fileVault.recoveryCode, true),
  ]) {
    expect(data.accounts).toEqual([row, deleted])
    vi.useFakeTimers()
    try {
      expect(generateTOTP(data.accounts[0]).token).toBe(generateTOTP(row).token)
    } finally {
      vi.useRealTimers()
    }
  }
  await expect(readBackup(vault, 'wrong', false)).rejects.toThrow()
  await expect(
    readBackup({ ...vault, kdf: { ...vault.kdf, memKiB: 2 ** 30 } }, 'wrong', false),
  ).rejects.toThrow()
}, 15000)

it('密文能离线还原，错误的主密码、跨用户密钥与交换记录均失败', async () => {
  const { key, header, code } = await makeHeader('test-vault-master')
  const account = {
    ...row,
    serviceDomain: 'private.example.com',
    brandIcon: { mode: 'catalog' as const, id: 'test-private-brand' },
  }
  const items = await encodeChanges(key, [account], ['日常'])
  const backup = { items, header, revision: 12 }
  const raw = JSON.stringify(backup)
  for (const field of [
    row.secret,
    row.issuer,
    row.label,
    row.folder,
    account.serviceDomain,
    account.brandIcon.id,
    'test-vault-master',
    code,
  ])
    expect(raw).not.toContain(field)
  expect(await readBackup(backup, code, true)).toEqual({ accounts: [account], folders: ['日常'] })
  expect(await openHeader(header, 'test-vault-master')).toEqual(key)
  await expect(openHeader(header, 'wrong')).rejects.toThrow()
  await expect(decodeItems(crypto.getRandomValues(new Uint8Array(32)), items)).rejects.toThrow()
  await expect(decodeItems(key, { wrong: items[row.id] })).rejects.toThrow()
}, 15000)

it('批内、批间去重，搜索覆盖标签、别名与文件夹但不搜索密钥', () => {
  expect(uniqueAccounts([row], [row])).toHaveLength(0)
  expect(uniqueAccounts([], [row, row, { ...row, period: 90 }])).toHaveLength(2)
  expect(searchAccounts([row], '付款 WORK 日常')).toEqual([row])
  expect(searchAccounts([row], row.secret)).toHaveLength(0)
})
