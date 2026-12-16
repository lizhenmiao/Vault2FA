import type { EncryptedVault } from '@/crypto/types'
import { getItem } from './db'

/** 旧版 IndexedDB 密文只用于主动选择导入，不会被新账号覆盖或删除。 */
export const loadVault = () => getItem<EncryptedVault>('encrypted-vault')
