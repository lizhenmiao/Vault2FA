/** 账号标识与离线密文缓存按用户隔离，单用户文件仅用于主动导入。 */
import type { Snapshot } from '@/crypto/records'
import type { EncryptedVault } from '@/crypto/types'
import type { User } from '@/sync/api'
import { getItem, removeItem, setItem } from './db'

interface CachedVault {
  user: User
  value: Snapshot
}

export const ACTIVE_USER_KEY = 'vault:active-user'
const getVaultCacheKey = (userId: string) => `vault:cache:${userId}`

/** 离线恢复与增量同步只读取归属于当前账号的密文快照。 */
export async function readVaultCache(userId: string) {
  const cached = await getItem<CachedVault>(getVaultCacheKey(userId))
  return cached?.user?.id === userId ? cached : null
}

/** 由账号本身确定写入位置，避免调用方单独传入不匹配的标识。 */
export function saveVaultCache(user: User, value: Snapshot) {
  return setItem<CachedVault>(getVaultCacheKey(user.id), { user, value })
}

/** 另一标签页可能已经切换账号，过期请求只能清理自己的记录。 */
export function clearVaultCache(userId: string) {
  if (localStorage.getItem(ACTIVE_USER_KEY) === userId) localStorage.removeItem(ACTIVE_USER_KEY)
  return removeItem(getVaultCacheKey(userId))
}

/** 读取单用户版留在 IndexedDB 的加密保险库。 */
export const loadVault = () => getItem<EncryptedVault>('encrypted-vault')
