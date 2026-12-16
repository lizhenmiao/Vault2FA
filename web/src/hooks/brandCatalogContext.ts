import { createContext, useContext } from 'react'
import type { BrandEntry } from '@/utils/brand-icon'

export const BrandCatalogContext = createContext<{
  catalog: BrandEntry[]
  refresh: () => Promise<void>
}>({
  catalog: [],
  refresh: async () => {},
})

/** 获取当前站点的共享图标目录。记录域名和个人选择不会传给目录接口。 */
export function useBrandCatalog() {
  return useContext(BrandCatalogContext)
}
