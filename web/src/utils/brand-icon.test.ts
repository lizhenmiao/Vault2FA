import { describe, expect, it } from 'vitest'
import {
  brandAssetURL,
  normalizeServiceDomain,
  resolveBrandIcon,
  type BrandEntry,
} from './brand-icon'

const version = 'a'.repeat(64)
const catalog: BrandEntry[] = [
  {
    id: 'google',
    name: 'Google',
    aliases: ['google', 'gmail'],
    domains: ['accounts.google.com'],
    version,
  },
  {
    id: 'qiniu',
    name: '七牛云',
    aliases: ['七牛云', 'qiniu'],
    domains: ['portal.qiniu.com'],
    version,
  },
  { id: 'cloud', name: '自建服务', aliases: ['cloud'], domains: ['git.local'], version },
  { id: 'pending', name: '待下载', aliases: ['pending'], domains: [], version: '' },
]

describe('数据库中的服务图标目录', () => {
  it.each([
    [' Google ', 'google'],
    ['Ｇｍａｉｌ', 'google'],
    ['七牛云', 'qiniu'],
    ['https://portal.qiniu.com/login', 'qiniu'],
    ['googlecloudnotes', undefined],
    ['https://accounts.google.com.example.org/login', undefined],
    ['pending', undefined],
  ])('按完整的名称或域名匹配 %s', (issuer, expected) => {
    expect(resolveBrandIcon({ issuer }, catalog)?.id).toBe(expected)
  })

  it('优先使用单条记录的选择，其次使用精确域名', () => {
    const account = { issuer: 'Gmail', serviceDomain: 'git.local' }
    expect(resolveBrandIcon(account, catalog)?.id).toBe('cloud')
    expect(
      resolveBrandIcon({ ...account, brandIcon: { mode: 'catalog', id: 'qiniu' } }, catalog)?.id,
    ).toBe('qiniu')
    expect(
      resolveBrandIcon({ ...account, brandIcon: { mode: 'initial' } }, catalog),
    ).toBeUndefined()
    expect(
      resolveBrandIcon({ ...account, brandIcon: { mode: 'catalog', id: 'disabled' } }, catalog)?.id,
    ).toBe('cloud')
  })

  it('规范化输入域名并且只构造同源图片路径', () => {
    expect(normalizeServiceDomain('https://Git.Local/account')).toBe('git.local')
    expect(normalizeServiceDomain('https://user@google.com')).toBe('')
    expect(brandAssetURL(catalog[0])).toBe('/api/brand-assets/google/' + version)
    expect(brandAssetURL({ ...catalog[0], id: '../external.com' })).toBeUndefined()
  })
})
