import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, type User } from '@/sync/api'
import { getItem, setItem } from '@/storage/db'
import type { BrandEntry } from '@/utils/brand-icon'
import { BrandCatalogContext } from './brandCatalogContext'

const CATALOG_CACHE_KEY = 'shared-brand-catalog'

/** 离线时复用最近一次下载的共享目录，联网后重新拉取。 */
export function BrandCatalogProvider({ user, children }: { user: User; children: ReactNode }) {
  const [catalog, setCatalog] = useState<BrandEntry[]>([])
  const received = useRef(false)
  const latestRequest = useRef(0)
  const invalidateRequests = useCallback(() => {
    latestRequest.current++
  }, [])
  const refresh = useCallback(async () => {
    const generation = ++latestRequest.current
    try {
      const next = await api<BrandEntry[]>('brand-icons', 'GET', undefined, user)
      if (latestRequest.current !== generation) return
      received.current = true
      setCatalog(next)
      await setItem(CATALOG_CACHE_KEY, next).catch(() => {})
    } catch {
      // 暂时离线时保留最近的共享目录。
    }
  }, [user])

  useEffect(() => {
    let active = true
    void getItem<BrandEntry[]>(CATALOG_CACHE_KEY)
      .then((saved) => {
        if (active && saved && !received.current) setCatalog(saved)
      })
      .catch(() => {})
    const update = () => {
      if (!document.hidden) void refresh()
    }
    update()
    const timer = window.setInterval(update, 30_000)
    window.addEventListener('online', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      active = false
      invalidateRequests()
      window.clearInterval(timer)
      window.removeEventListener('online', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [refresh, invalidateRequests])

  return (
    <BrandCatalogContext.Provider value={{ catalog, refresh }}>
      {children}
    </BrandCatalogContext.Provider>
  )
}
