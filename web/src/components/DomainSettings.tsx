import { normalizeServiceDomain } from '@/utils/brand-icon'
import { useState } from 'react'
import { X } from 'lucide-react'
import { useVault } from '@/hooks/useVault'
import { useSettingsAction } from '@/hooks/useSettingsAction'
import { Button } from './ui/Button'
import { Checkbox, Input } from './ui/Input'
import { Label } from './ui/Label'

export interface DomainRule {
  enabled: boolean
  domains: string[]
}

/** 先在本地编辑名单，保存成功才改变实际注册限制。关闭时保留名单。 */
export function DomainSettings({ initial }: { initial: DomainRule }) {
  const { request } = useVault()
  const { busy, perform, error, setError } = useSettingsAction()
  const [saved, setSaved] = useState(initial)
  const [rule, setRule] = useState(initial)
  const [draft, setDraft] = useState('')
  const changed =
    rule.enabled !== saved.enabled || rule.domains.join() !== saved.domains.join() || !!draft.trim()
  function addDomains() {
    const values = draft
      .trim()
      .toLowerCase()
      .split(/[,，;；\s]+/)
      .filter(Boolean)
    const domains = [...new Set([...rule.domains, ...values])]
    if (values.some((domain) => domain.length > 253 || normalizeServiceDomain(domain) !== domain)) {
      setError('请填写完整域名，例如 example.com，不含 @、通配符或网址前缀')
      return
    }
    if (domains.length > 100) {
      setError('最多保存 100 个域名')
      return
    }
    const next = { ...rule, domains }
    setRule(next)
    setDraft('')
    setError('')
    return next
  }
  function save() {
    const next = addDomains()
    if (!next) return
    if (next.enabled && !next.domains.length) {
      setError('启用前请至少添加一个邮箱域名')
      return
    }
    void perform(async () => {
      const result = await request<DomainRule>('admin/domains', 'PUT', next)
      setSaved(result)
      setRule(result)
    }, '邮箱域名白名单已保存')
  }
  return (
    <section aria-label="邮箱域名白名单">
      <div className="spread domainHeading">
        <h2>邮箱域名白名单</h2>
        <span className="statusBadge" data-muted={!saved.enabled}>{saved.enabled ? '已启用 · ' + saved.domains.length + ' 个域名' : '未启用'}</span>
      </div>
      <Label className="line">
        <Checkbox
          disabled={busy}
          checked={rule.enabled}
          onChange={(e) => {
            setRule({ ...rule, enabled: e.target.checked })
            setError('')
          }}
        />
        仅允许名单中的邮箱域名注册
      </Label>
      <p>开放注册和邀请注册均受限制，已有账号不受影响。子域名需单独添加。当前不验证邮箱归属。</p>
      <form
        className="line domainEntry"
        onSubmit={(e) => {
          e.preventDefault()
          addDomains()
        }}
      >
        <Input
          aria-label="添加邮箱域名"
          placeholder="example.com，可用逗号分隔"
          autoCapitalize="none"
          spellCheck={false}
          value={draft}
          disabled={busy}
          onChange={(e) => {
            setDraft(e.target.value)
            setError('')
          }}
        />
        <Button variant="secondary" disabled={!draft.trim() || busy}>
          添加
        </Button>
      </form>
      {rule.domains.length > 0 && (
        <ul className="domainList">
          {rule.domains.map((domain) => (
            <li key={domain}>
              <span>{domain}</span>
              <Button
                variant="icon"
                aria-label={'移除 ' + domain}
                disabled={busy}
                onClick={() => {
                  setRule({ ...rule, domains: rule.domains.filter((item) => item !== domain) })
                  setError('')
                }}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="line">
        <Button variant="primary" disabled={!changed} loading={busy} onClick={save}>
          {busy ? '正在保存…' : '保存白名单'}
        </Button>
        {changed && (
          <>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setRule(saved)
                setDraft('')
                setError('')
              }}
            >
              撤销修改
            </Button>
            <small role="status">尚未保存</small>
          </>
        )}
      </div>
    </section>
  )
}
