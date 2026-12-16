import protobuf from 'protobufjs/minimal'
import type { ParsedOTPAuthURI } from './types'
import { Secret } from 'otpauth'

/** 直接读取 protobuf wire format，避免浏览器 CSP 禁止运行时编译 schema。 */
function readEntry(bytes: Uint8Array): ParsedOTPAuthURI | null {
  const r = protobuf.Reader.create(bytes)
  let secret = '',
    label = '',
    issuer = '',
    algorithm = 0,
    digits = 0,
    type = 0
  while (r.pos < r.len) {
    const tag = r.uint32()
    switch (tag) {
      case 10: {
        const value = r.bytes()
        if (value.length) secret = new Secret({ buffer: Uint8Array.from(value).buffer }).base32
        break
      }
      case 18:
        label = r.string()
        break
      case 26:
        issuer = r.string()
        break
      case 32:
        algorithm = r.uint32()
        break
      case 40:
        digits = r.uint32()
        break
      case 48:
        type = r.uint32()
        break
      default:
        r.skipType(tag & 7)
    }
  }
  if (type !== 2) return null
  if (!secret || algorithm > 3 || digits > 2) throw Error('不支持的密钥、算法或位数')
  const idx = label.indexOf(':')
  if (idx > 0 && (!issuer || label.slice(0, idx).trim() === issuer)) {
    issuer = issuer || label.slice(0, idx).trim()
    label = label.slice(idx + 1).trim()
  }
  return {
    issuer: issuer || '未知服务',
    label: label || '未命名账户',
    secret,
    algorithm: algorithm === 3 ? 'SHA512' : algorithm === 2 ? 'SHA256' : 'SHA1',
    digits: digits === 2 ? 8 : 6,
    period: 30,
    type: 'totp',
  }
}

export function isGoogleMigrationURI(uri: string) {
  return /^otpauth-migration:\/\/offline\/?\?/i.test(uri.trim())
}

/** 保留原始 Base64 中的加号，同时支持百分号转义和 URL-safe 编码。 */
export function parseMigrationPage(uri: string) {
  if (!isGoogleMigrationURI(uri)) throw Error('不是有效的 Google Authenticator 导出链接')
  const url = new URL(uri.trim().replaceAll('+', '%2B'))
  const data = url.searchParams.get('data')
  if (!data) throw Error('导出链接中没有数据')
  if (data.length > 1000000 || url.searchParams.getAll('data').length !== 1)
    throw Error('导出链接格式错误')
  const accounts: ParsedOTPAuthURI[] = []
  let skipped = 0,
    size = 1,
    index = 0
  try {
    const binary = atob(data.replaceAll('-', '+').replaceAll('_', '/'))
    const r = protobuf.Reader.create(Uint8Array.from(binary, (c) => c.charCodeAt(0)))
    while (r.pos < r.len) {
      const tag = r.uint32()
      if (tag === 10) {
        const item = readEntry(r.bytes())
        if (item) accounts.push(item)
        else skipped++
      } else if (tag === 24) size = r.uint32()
      else if (tag === 32) index = r.uint32()
      else r.skipType(tag & 7)
    }
    if (index >= size) throw Error('无效的页码')
  } catch (cause) {
    throw Error('Google 批量码已损坏或包含不支持的参数，请重新导出', { cause })
  }
  if (!accounts.length) throw Error('没有可导入的 TOTP 账户，暂不支持 HOTP')
  return { accounts, size, index, skipped }
}

export function parseGoogleMigrationURI(uri: string): ParsedOTPAuthURI[] {
  return parseMigrationPage(uri).accounts
}
