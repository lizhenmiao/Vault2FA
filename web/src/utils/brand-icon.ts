import type { Account } from '@/totp/types'

/** 图标目录是共享元数据，用户选择和记录域名只写入保险库密文。 */
export interface BrandEntry {
  id: string
  name: string
  aliases: string[]
  domains: string[]
  version: string
}

export type BrandSourceKind = 'upload' | 'image' | 'website' | 'library'

export interface ManagedBrand extends BrandEntry {
  enabled: boolean
  builtIn: boolean
  revision: number
  sourceKind: BrandSourceKind
  sourceURL: string
  imageURL: string
  lastSuccess: string | null
  lastError: string
  updatedAt: string
}

export interface IconCandidate {
  label: string
  data: string
  url?: string
}

/** 校验数据库标识的字符范围，避免把本地记录内容当作路径。 */
export function isBrandID(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{1,64}$/.test(value)
}

/** 标准化用户提供的网站域名，只读取文本，不发起网络请求。 */
export function normalizeServiceDomain(value: string): string {
  const input = value.trim()
  if (!input) return ''
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input)
    if (url.username || url.password || url.port) return ''
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    const labels = host.split('.')
    if (
      labels.length < 2 ||
      labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      /^\d+$/.test(labels.at(-1) ?? '')
    )
      return ''
    return host
  } catch {
    return ''
  }
}

/** 按个人选择、完整域名、服务名称匹配启用中的目录项。 */
export function resolveBrandIcon(
  account: Pick<Account, 'issuer' | 'serviceDomain' | 'brandIcon'>,
  catalog: readonly BrandEntry[],
): BrandEntry | undefined {
  if (account.brandIcon?.mode === 'initial') return undefined
  if (account.brandIcon?.mode === 'catalog') {
    const id = account.brandIcon.id
    const custom = catalog.find((icon) => icon.id === id && icon.version)
    if (custom) return custom
  }
  const domain = normalizeServiceDomain(account.serviceDomain || account.issuer)
  const alias = account.issuer.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
  return (
    (domain ? catalog.find((icon) => icon.version && icon.domains.includes(domain)) : undefined) ??
    catalog.find((icon) => icon.version && icon.aliases.includes(alias))
  )
}

/** 图片地址只使用服务端提供的同源标识和内容版本。 */
export function brandAssetURL(entry: BrandEntry): string | undefined {
  if (!isBrandID(entry.id) || !/^[a-f0-9]{64}$/.test(entry.version)) return undefined
  return '/api/brand-assets/' + entry.id + '/' + entry.version
}
