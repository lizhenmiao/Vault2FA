import { useState } from 'react'
import { brandAssetURL, resolveBrandIcon } from '@/utils/brand-icon'
import type { Account } from '@/totp/types'
import { useBrandCatalog } from '@/hooks/brandCatalogContext'

/** 保险库离线时也使用同源品牌图标，未知服务或加载失败时展示首字符。 */
export function ServiceIcon({
  issuer,
  serviceDomain,
  brandIcon,
}: Pick<Account, 'issuer' | 'serviceDomain' | 'brandIcon'>) {
  const { catalog } = useBrandCatalog()
  const brand = resolveBrandIcon({ issuer, serviceDomain, brandIcon }, catalog)
  const src = brand && brandAssetURL(brand)
  const [failure, setFailure] = useState<{ url: string; directory: typeof catalog }>()
  // 刷新目录后允许重试，离线时避免为同一版本反复发起失败请求。
  if (src && (failure?.url !== src || failure.directory !== catalog)) {
    return (
      <img
        className="serviceLogo"
        src={src}
        width={40}
        height={40}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailure({ url: src, directory: catalog })}
      />
    )
  }

  const name = issuer.trim().normalize('NFKC')
  let hue = 0
  for (const char of name) hue = (hue * 31 + (char.codePointAt(0) ?? 0)) % 360
  return (
    <span
      className="serviceInitial"
      aria-hidden="true"
      style={{ backgroundColor: `hsl(${hue} 48% 35%)` }}
    >
      {[...name][0]?.toUpperCase() ?? '?'}
    </span>
  )
}
