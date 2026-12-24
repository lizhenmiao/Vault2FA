import { Button } from '@/components/ui/Button'
import { Label } from '@/components/ui/Label'
import { Input } from '@/components/ui/Input'
import { FolderSelect, Select } from '@/components/ui/Select'
import { useState, type FormEvent } from 'react'
import { Camera } from 'lucide-react'
import { PasswordField } from './ui/PasswordField'
import { VerifyMasterDialog } from './VerifyMasterDialog'
import { BaseModal } from './ui/BaseModal'
import { QRScannerFullscreen } from './QRScannerFullscreen'
import { QRImageUpload } from './QRImageUpload'
import { message, useVault } from '@/hooks/useVault'
import { useOverlay } from '@/hooks/useOverlay'
import { usePendingAction } from '@/hooks/usePendingAction'
import { uniqueAccounts } from '@/crypto/records'
import {
  createAccountFromParsed,
  isGoogleMigrationURI,
  isValidBase32Secret,
  parseOTPAuthURI,
  type Account,
} from '@/totp'
import { parseMigrationPage } from '@/totp/migration'
import { useBrandCatalog } from '@/hooks/brandCatalogContext'
import { normalizeServiceDomain } from '@/utils/brand-icon'

/** 扫描与粘贴使用相同的解析流程，确认前不写入保险库。 */
export function AccountEditor({
  open,
  account,
  showSecret = false,
  folder,
  onClose,
}: {
  open: boolean
  account?: Account
  showSecret?: boolean
  folder: string
  onClose: () => void
}) {
  const { accounts, folders, updateAccount, addAccountsBatch } = useVault()
  const { catalog } = useBrandCatalog()
  const [manual, setManual] = useState(Boolean(account))
  const [verifying, setVerifying] = useState(showSecret)
  const [verified, setVerified] = useState(false)
  const protectedSecret = account && !verified
  const scanner = useOverlay<boolean>()
  const [error, setError] = useState('')
  const [uri, setUri] = useState('')
  const [scanningImage, setScanningImage] = useState(false)
  const { busy: submitting, perform } = usePendingAction()
  const busy = scanningImage || Boolean(submitting)
  const [preview, setPreview] = useState<{ rows: Account[]; info: string }>()
  const existingIcon = account?.brandIcon
  const iconOptions = [
    { value: 'auto', label: '自动匹配' },
    { value: 'initial', label: '使用服务名称首字符' },
    ...catalog.map((brand) => ({ value: 'catalog:' + brand.id, label: brand.name })),
  ]
  let iconValue = 'auto'
  if (existingIcon?.mode === 'initial') iconValue = 'initial'
  if (existingIcon?.mode === 'catalog') {
    iconValue = 'catalog:' + existingIcon.id
    if (!iconOptions.some((option) => option.value === iconValue)) {
      iconOptions.push({ value: iconValue, label: '保留已选图标（暂不可用）' })
    }
  }
  function reset() {
    setError('')
    setUri('')
    setPreview(undefined)
  }
  function parse(data: string) {
    reset()
    try {
      const raw = data.trim()
      const page = isGoogleMigrationURI(raw)
        ? parseMigrationPage(raw)
        : { accounts: [parseOTPAuthURI(raw)], size: 1, index: 0, skipped: 0 }
      const rows = uniqueAccounts(accounts, page.accounts.map(createAccountFromParsed))
      const parts: string[] = []
      if (page.size > 1)
        parts.push('第 ' + (page.index + 1) + ' / ' + page.size + ' 张，请逐张导入')
      if (page.skipped) parts.push('跳过 ' + page.skipped + ' 个非 TOTP 账户')
      if (!rows.length) throw Error('账户已存在，请检查后换一个二维码')
      if (page.accounts.length !== rows.length)
        parts.push('已跳过 ' + (page.accounts.length - rows.length) + ' 个重复账户')
      setPreview({ rows, info: parts.join(' · ') })
    } catch (e) {
      setError(message(e))
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    if (!manual && !preview) {
      parse(uri)
      return
    }
    const form = new FormData(e.currentTarget)
    void perform(account ? '保存中…' : '添加中…', () => save(form))
  }

  async function save(form: FormData) {
    const field = (k: string) => String(form.get(k) ?? '').trim()
    setError('')
    try {
      const website = field('serviceDomain')
      const serviceDomain = normalizeServiceDomain(website)
      if (website && !serviceDomain)
        throw Error('请输入有效的网站域名，例如 console.aws.amazon.com')
      const icon = field('brandIcon')
      const brandIcon: Account['brandIcon'] =
        icon === 'initial'
          ? { mode: 'initial' }
          : icon.startsWith('catalog:')
            ? { mode: 'catalog', id: icon.slice('catalog:'.length) }
            : undefined
      const extra = {
        folder: field('folder'),
        alias: field('alias'),
        note: field('note'),
        serviceDomain: serviceDomain || undefined,
        brandIcon,
        tags: field('tags')
          .split(/[，,\s]+/)
          .filter(Boolean),
      }
      if (manual) {
        const issuer = field('issuer'),
          label = field('label') || issuer,
          secret = protectedSecret ? account.secret : field('secret').replace(/\s/g, '').toUpperCase()
        if (!issuer || (!isValidBase32Secret(secret) && secret !== account?.secret))
          throw Error('请输入服务名和有效的 Base32 密钥')
        if (account) await updateAccount(account.id, { issuer, label, secret, ...extra })
        else
          await addAccountsBatch([
            {
              ...createAccountFromParsed({
                issuer,
                label,
                secret,
                algorithm: 'SHA1',
                period: 30,
                digits: 6,
                type: 'totp',
              }),
              ...extra,
            },
          ])
      } else if (preview) {
        await addAccountsBatch(preview.rows.map((v) => ({ ...v, ...extra })))
      }
      onClose()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <>
      <BaseModal
        open={open && !scanner.open && (!showSecret || verified)}
        onClose={onClose}
        busy={busy}
        title={account ? '编辑账户' : preview ? '确认导入' : '添加账户'}
        onSubmit={submit}
        autoComplete="off"
        error={error}
        footer={
          <>
            <Button variant="secondary" type="button" onClick={onClose} disabled={busy}>
              取消
            </Button>
            <Button variant="primary" type="submit" loading={busy}>
              {submitting || (scanningImage
                ? '识别中…'
                : account
                  ? '保存'
                  : manual
                    ? '添加'
                    : preview
                      ? '确认添加 ' + preview.rows.length + ' 个账户'
                      : '解析链接')}
            </Button>
          </>
        }
      >
        <div className="fields">
          {!account && !preview && (
            <div className="seg">
              <Button
                variant="plain"
                type="button"
                aria-pressed={!manual}
                disabled={busy}
                onClick={() => {
                  reset()
                  setManual(false)
                }}
              >
                扫码或链接
              </Button>
              <Button
                variant="plain"
                type="button"
                aria-pressed={manual}
                disabled={busy}
                onClick={() => {
                  reset()
                  setManual(true)
                }}
              >
                手动输入
              </Button>
            </div>
          )}
          {manual ? (
            <>
              <Label>
                服务名称
                <Input name="issuer" required defaultValue={account?.issuer} placeholder="GitHub" />
              </Label>
              <Label>
                邮箱或账号
                <Input name="label" defaultValue={account?.label} placeholder="name@example.com" />
              </Label>
              {open && (
                <PasswordField
                  key={verified ? 'editable' : 'masked'}
                  label="密钥"
                  name="secret"
                  autoComplete="new-password"
                  placeholder={protectedSecret ? '••••••••••••••••' : 'Base32'}
                  onRequestReveal={protectedSecret ? () => setVerifying(true) : undefined}
                  defaultValue={verified ? account?.secret : undefined}
                  autoFocus={showSecret && verified}
                  initiallyVisible={verified}
                  allowCopy={verified}
                />
              )}
            </>
          ) : preview ? (
            <>
              <div className="preview">
                {preview.rows.map((a) => (
                  <div key={a.id}>
                    <strong>{a.issuer}</strong>
                    <p>
                      {a.label} · {a.algorithm} · {a.digits} 位 · {a.period} 秒
                    </p>
                  </div>
                ))}
              </div>
              {preview.info && <p>{preview.info}</p>}
              <Button variant="link" type="button" disabled={busy} onClick={reset}>
                重新识别
              </Button>
            </>
          ) : (
            <>
              <div className="scanChoices">
                <Button
                  variant="plain"
                  type="button"
                  className="scan"
                  disabled={busy}
                  onClick={() => scanner.show(true)}
                >
                  <Camera />
                  扫描二维码
                </Button>
                <QRImageUpload onScan={parse} onError={setError} pending={setScanningImage} />
              </div>
              <Label>
                验证器链接
                <Input
                  required
                  type="password"
                  autoComplete="off"
                  value={uri}
                  onChange={(e) => setUri(e.target.value)}
                  placeholder="otpauth:// 或 Google Authenticator 导出链接"
                />
              </Label>
            </>
          )}
          {(manual || preview) && (
            <>
              <Label>
                文件夹
                <FolderSelect name="folder" folders={folders} folder={account?.folder ?? folder} />
              </Label>
              {(!preview || preview.rows.length === 1) && (
                <>
                  <Label>
                    别名
                    <Input
                      name="alias"
                      placeholder="例如，公司主账号"
                      defaultValue={account?.alias}
                    />
                  </Label>
                  <Label>
                    网站域名
                    <Input
                      name="serviceDomain"
                      placeholder="可选，例如 console.aws.amazon.com"
                      defaultValue={account?.serviceDomain}
                      autoComplete="off"
                      maxLength={253}
                    />
                  </Label>
                  <Label>
                    服务图标
                    <Select
                      label="服务图标"
                      name="brandIcon"
                      options={iconOptions}
                      defaultValue={iconValue}
                    />
                  </Label>
                </>
              )}
              <Label>
                标签
                <Input
                  name="tags"
                  placeholder="用空格分隔"
                  defaultValue={account?.tags?.join(' ')}
                />
              </Label>
              <Label>
                备注
                <Input name="note" defaultValue={account?.note} />
              </Label>
            </>
          )}
        </div>
      </BaseModal>
      {open && verifying && (
        <VerifyMasterDialog
          purpose="查看或修改密钥"
          onClose={() => showSecret ? onClose() : setVerifying(false)}
          onVerified={() => {
            setVerifying(false)
            setVerified(true)
          }}
        />
      )}
      {scanner.value && (
        <QRScannerFullscreen key={scanner.key} open={open && scanner.open} onScan={parse} onClose={scanner.close} />
      )}
    </>
  )
}
