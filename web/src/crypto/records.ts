import { base64Decode, base64Encode, bytesToString, decrypt, encrypt, stringToBytes } from './aes'
import { deriveKey, generateSalt } from './argon2'
import { generateRecoveryCode, normalizeRecoveryCode } from './recovery'
import { unlockWithPassword, unlockWithRecoveryCode } from './envelope'
import type { EncryptedVault } from './types'
import type { Account } from '@/totp/types'
import { generateTOTP } from '@/totp/generator'
import { isBrandID } from '@/utils/brand-icon'

export interface Box {
  nonce: string
  ct: string
}
interface Wrap extends Box {
  salt: string
}
export interface Header {
  format: 3
  master: Wrap
  recovery: Wrap
}
export interface Snapshot {
  header: Header
  revision: number
  items: Record<string, Box>
}
export interface Contents {
  accounts: Account[]
  folders: string[]
}

async function seal(key: Uint8Array, data: Uint8Array): Promise<Box> {
  const { nonce, ciphertext } = await encrypt(data, key)
  return { nonce: base64Encode(nonce), ct: base64Encode(ciphertext) }
}
async function open(key: Uint8Array, box: Box) {
  return decrypt(base64Decode(box.nonce), base64Decode(box.ct), key)
}

/** 新格式固定 Argon2id 参数，主密码与恢复码使用独立随机盐。 */
export async function wrap(password: string, key: Uint8Array): Promise<Wrap> {
  const salt = generateSalt()
  const derived = await deriveKey(password, salt)
  try {
    return { salt: base64Encode(salt), ...(await seal(derived, key)) }
  } finally {
    derived.fill(0)
  }
}

export function checkMaster(password: string) {
  if ([...password].length < 10) throw Error('主密码至少 10 个字符')
}

/** 创建保险库或用已有数据密钥重建两份封装。 */
export async function makeHeader(password: string, key = generateSalt()) {
  checkMaster(password)
  const code = generateRecoveryCode()
  try {
    const header: Header = {
      format: 3,
      master: await wrap(password, key),
      recovery: await wrap(code, key),
    }
    return { header, code, key }
  } catch (error) {
    key.fill(0)
    throw error
  }
}

export async function openHeader(header: Header, password: string, recovery = false) {
  if (header.format !== 3) throw Error('无法识别的保险库版本')
  const box = recovery ? header.recovery : header.master
  const derived = await deriveKey(
    recovery ? normalizeRecoveryCode(password) : password,
    base64Decode(box.salt),
  )
  try {
    const key = await open(derived, box)
    if (key.length !== 32) throw Error('数据密钥无效')
    return key
  } finally {
    derived.fill(0)
  }
}

/** 条目 ID 和内容一起认证，解密时核对路由 ID，拒绝跨条目替换。 */
export async function encodeChanges(key: Uint8Array, accounts: Account[], folders?: string[]) {
  const rows: (Account | { id: string; folders: string[] })[] = accounts.map(validate)
  if (folders) rows.push({ id: 'folders', folders })
  const pairs = await Promise.all(
    rows.map(async (row) => [row.id, await seal(key, stringToBytes(JSON.stringify(row)))] as const),
  )
  return Object.fromEntries(pairs)
}

function validate(a: Account) {
  if (
    !a ||
    typeof a.id !== 'string' ||
    !a.id ||
    a.id === 'folders' ||
    typeof a.issuer !== 'string' ||
    typeof a.label !== 'string' ||
    typeof a.secret !== 'string' ||
    !a.secret ||
    a.type !== 'totp' ||
    !['SHA1', 'SHA256', 'SHA512'].includes(a.algorithm) ||
    !Number.isSafeInteger(a.digits) ||
    a.digits < 6 ||
    a.digits > 10 ||
    !Number.isSafeInteger(a.period) ||
    a.period <= 0 ||
    [a.alias, a.note, a.folder, a.lastUsed, a.serviceDomain].some(
      (s) => s != null && typeof s !== 'string',
    ) ||
    (a.brandIcon != null &&
      a.brandIcon.mode !== 'initial' &&
      (a.brandIcon.mode !== 'catalog' || !isBrandID(a.brandIcon.id))) ||
    (a.tags != null && (!Array.isArray(a.tags) || a.tags.some((t) => typeof t !== 'string'))) ||
    !Number.isFinite(Date.parse(a.updatedAt)) ||
    !Number.isFinite(Date.parse(a.createdAt)) ||
    (a.deletedAt != null && !Number.isFinite(Date.parse(a.deletedAt)))
  )
    throw Error('账户数据不完整或格式不兼容')
  generateTOTP(a)
  return a
}

/** 解密单个用户的本地快照。 */
export async function decodeItems(key: Uint8Array, items: Snapshot['items']): Promise<Contents> {
  const result: Contents = { accounts: [], folders: [] }
  for (const [id, box] of Object.entries(items)) {
    const row = JSON.parse(bytesToString(await open(key, box)))
    if (row.id !== id) throw Error('数据校验失败')
    if (id === 'folders') {
      if (!Array.isArray(row.folders) || !row.folders.every((s: unknown) => typeof s === 'string'))
        throw Error('文件夹格式错误')
      result.folders = row.folders
    } else result.accounts.push(validate(row))
  }
  return result
}

/** 同时兼容 v2 文件包装、IndexedDB 的旧密文、v3 加密备份。只在本地调用。 */
export async function readBackup(
  input: unknown,
  password: string,
  recovery: boolean,
): Promise<Contents> {
  if (!input || typeof input !== 'object') throw Error('文件格式不正确')
  if ('header' in input) {
    const { header, items } = input as Snapshot
    const key = await openHeader(header, password, recovery)
    try {
      return await decodeItems(key, items)
    } finally {
      key.fill(0)
    }
  }
  const vault = (
    'version' in input && input.version === 2 ? input : 'vault' in input ? input.vault : null
  ) as EncryptedVault
  if (
    vault?.version !== 2 ||
    vault.kdf?.algo !== 'argon2id' ||
    ![vault.kdf.memKiB, vault.kdf.iterations, vault.kdf.parallelism].every(
      (v) => Number.isInteger(v) && v > 0,
    ) ||
    vault.kdf.memKiB > 262144 ||
    vault.kdf.iterations > 10 ||
    vault.kdf.parallelism > 8
  )
    throw Error('不支持此旧版格式或派生参数')
  const data = recovery
    ? (await unlockWithRecoveryCode(vault, normalizeRecoveryCode(password))).data
    : (await unlockWithPassword(vault, password)).data
  return { accounts: data.accounts.map(validate), folders: [] }
}

/** 同一密钥若验证码参数不同，仍作为独立账户处理。 */
export function uniqueAccounts(existing: Account[], incoming: Account[]) {
  const signature = (a: Account) =>
    [a.secret.toUpperCase().replace(/[\s=]/g, ''), a.algorithm, a.digits, a.period].join(':')
  const seen = new Set(existing.filter((a) => !a.deletedAt).map(signature))
  return incoming.filter((a) => {
    const sig = signature(a)
    if (seen.has(sig)) return false
    if (!a.deletedAt) seen.add(sig)
    return true
  })
}
