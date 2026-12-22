import { APP_NAME } from '@/config/app'
import type { Snapshot } from '@/crypto/records'

/** 备份仅包含密文。选中部分账户时仍需对应的主密码或恢复码才能打开。 */
export function downloadBackup(value: Snapshot, ids?: string[]) {
  const items = ids
    ? Object.fromEntries(
        Object.entries(value.items).filter(([id]) => ids.includes(id) || id === 'folders'),
      )
    : value.items
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify({ ...value, items })], { type: 'application/json' }),
  )
  link.download = `${APP_NAME}-${new Date().toISOString().slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
