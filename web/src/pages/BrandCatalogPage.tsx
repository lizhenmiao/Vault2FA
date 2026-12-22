import { useEffect, useEffectEvent, useState, type FormEvent } from 'react'
import { Image, Plus, RefreshCw } from 'lucide-react'
import { BrandIconEditor } from '@/components/BrandIconEditor'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Label } from '@/components/ui/Label'
import { Select } from '@/components/ui/Select'
import { useBrandCatalog } from '@/hooks/brandCatalogContext'
import { useOverlay } from '@/hooks/useOverlay'
import { usePendingAction } from '@/hooks/usePendingAction'
import { useSettingsNotice } from '@/hooks/useSettingsAction'
import { message, useVault } from '@/hooks/useVault'
import { brandAssetURL, type BrandSourceKind, type ManagedBrand } from '@/utils/brand-icon'

const FILTER_OPTIONS = [
  { value: 'all', label: '全部状态' },
  { value: 'enabled', label: '已启用' },
  { value: 'disabled', label: '已停用' },
  { value: 'pending', label: '待下载' },
] as const

const SOURCE_NAMES: Record<BrandSourceKind, string> = {
  upload: '本地上传',
  image: '图片链接',
  website: '网站 favicon',
  library: '在线图标库',
}

type IconFilter = (typeof FILTER_OPTIONS)[number]['value']
const DATE_FORMAT = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' })

/** 搜索和维护共享服务图标，以及允许访问的远程图片域名。 */
export function BrandCatalogPage() {
  const { request } = useVault()
  const { refresh: refreshCatalog } = useBrandCatalog()
  const notify = useSettingsNotice()
  const editor = useOverlay<ManagedBrand | null>()
  const [entries, setEntries] = useState<ManagedBrand[]>()
  const [hosts, setHosts] = useState('')
  const [hostsSaved, setHostsSaved] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<IconFilter>('all')
  const [loadError, setLoadError] = useState('')
  const [sourceError, setSourceError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { busy, perform } = usePendingAction()
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})

  const load = useEffectEvent(() =>
    Promise.all([
      request<ManagedBrand[]>('admin/brand-icons'),
      request<string[]>('admin/brand-sources'),
    ]),
  )

  useEffect(() => {
    let active = true
    void load()
      .then(([brands, allowedHosts]) => {
        if (!active) return
        setEntries(brands)
        const value = allowedHosts.join('，')
        setHosts(value)
        setHostsSaved(value)
      })
      .catch((e) => {
        if (active) setLoadError(message(e))
      })
    return () => {
      active = false
    }
  }, [attempt])

  function upsertBrand(entry: ManagedBrand) {
    setEntries((current) => {
      const rest = current?.filter((existing) => existing.id !== entry.id) ?? []
      return [...rest, entry].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    })
    setRowErrors((errors) => ({ ...errors, [entry.id]: '' }))
    void refreshCatalog()
  }

  async function saveSources(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSourceError('')
    await perform('sources', saveAllowedHosts)
  }

  async function saveAllowedHosts() {
    try {
      const saved = await request<string[]>('admin/brand-sources', 'PUT', {
        hosts: hosts.split(/[,，\s]+/).filter(Boolean),
      })
      const value = saved.join('，')
      setHosts(value)
      setHostsSaved(value)
      notify('已更新允许的图片来源')
    } catch (e) {
      setSourceError(message(e))
      notify(message(e), true)
    }
  }

  async function refreshIcon(brand: ManagedBrand) {
    setRowErrors((errors) => ({ ...errors, [brand.id]: '' }))
    try {
      const saved = await request<ManagedBrand>(
        'admin/brand-icons/' + brand.id + '/refresh',
        'POST',
      )
      upsertBrand(saved)
      notify('图标已刷新')
    } catch (e) {
      const error = message(e)
      setRowErrors((errors) => ({ ...errors, [brand.id]: error }))
      notify(error, true)
      // 使用服务端最新的版本号和失败时间，便于继续编辑或再次刷新。
      const latest = await request<ManagedBrand[]>('admin/brand-icons').catch(() => null)
      if (latest) setEntries(latest)
    }
  }

  function reload() {
    setLoadError('')
    setAttempt((current) => current + 1)
  }

  const keyword = query.normalize('NFKC').trim().toLowerCase()
  const filtered = entries?.filter((entry) => {
    const matches = [entry.name, ...entry.aliases, ...entry.domains].some((text) =>
      text.toLowerCase().includes(keyword),
    )
    if (!matches) return false
    if (filter === 'enabled') return entry.enabled
    if (filter === 'disabled') return !entry.enabled
    if (filter === 'pending') return !entry.version
    return true
  })

  return (
    <>
      <section aria-labelledby="brand-catalog-title">
        <div className="spread brandCatalogTitle">
          <div>
            <h2 id="brand-catalog-title">图标目录</h2>
            <p>图标和匹配规则对本站所有用户生效。</p>
          </div>
          <Button
            variant="primary"
            onClick={() => editor.show(null)}
            disabled={!entries || Boolean(busy)}
          >
            <Plus aria-hidden="true" />
            添加图标
          </Button>
        </div>
        <div className="line brandCatalogFilters">
          <Input
            type="search"
            aria-label="搜索服务图标"
            placeholder="搜索服务、别名或域名"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Select label="图标状态" options={FILTER_OPTIONS} value={filter} onChange={setFilter} />
          <Button
            variant="square"
            aria-label="重新加载目录"
            title="重新加载目录"
            disabled={Boolean(busy)}
            onClick={reload}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        </div>
        {loadError && <p role="alert">{loadError}</p>}
        {!entries && !loadError && <p role="status">正在加载图标目录…</p>}
        {filtered?.length === 0 && <p>没有匹配的服务图标。</p>}
        <ul className="brandDirectory">
          {filtered?.map((brand) => {
            const src = brand.enabled ? brandAssetURL(brand) : undefined
            const error = rowErrors[brand.id] || brand.lastError
            return (
              <li key={brand.id} className="brandDirectoryRow">
                <div className="brandIcon">
                  {src ? (
                    <img className="serviceLogo" src={src} alt="" loading="lazy" />
                  ) : (
                    <span className="brandPlaceholder">
                      <Image aria-hidden="true" />
                    </span>
                  )}
                </div>
                <div className="brandDetails">
                  <strong>{brand.name}</strong>
                  <p>
                    {brand.builtIn ? '默认服务 · ' : ''}
                    {SOURCE_NAMES[brand.sourceKind]} ·{' '}
                    {!brand.enabled ? '已停用' : brand.version ? '已启用' : '待下载'}
                  </p>
                  {brand.domains.length > 0 && <p>{brand.domains.join('，')}</p>}
                  {brand.lastSuccess && (
                    <p>上次下载 {DATE_FORMAT.format(new Date(brand.lastSuccess))}</p>
                  )}
                  {error && <p className="brandError">{error}</p>}
                </div>
                <div className="line brandRowActions">
                  {brand.sourceKind !== 'upload' && (
                    <Button
                      variant="ghost"
                      aria-label={'刷新 ' + brand.name}
                      disabled={Boolean(busy)}
                      loading={busy === brand.id}
                      onClick={() => void perform(brand.id, () => refreshIcon(brand))}
                    >
                      {busy === brand.id ? '刷新中…' : '刷新'}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    aria-label={'编辑 ' + brand.name}
                    disabled={Boolean(busy)}
                    onClick={() => editor.show(brand)}
                  >
                    编辑
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      </section>
      <section>
        <h2>允许的远程来源</h2>
        <p>添加图片和 favicon 所在的公开 HTTPS 域名，多个用逗号分隔。图标库来源已配置。</p>
        <form className="fields" onSubmit={(e) => void saveSources(e)}>
          <Label>
            来源域名
            <Input
              value={hosts}
              disabled={!entries || Boolean(busy)}
              maxLength={8192}
              onChange={(e) => setHosts(e.target.value)}
              placeholder="例如 example.com，cdn.example.com"
            />
          </Label>
          {sourceError && <p role="alert">{sourceError}</p>}
          <Button
            variant="primary"
            type="submit"
            disabled={!entries || Boolean(busy) || hosts === hostsSaved}
            loading={busy === 'sources'}
          >
            {busy === 'sources' ? '保存中…' : '保存来源'}
          </Button>
        </form>
      </section>
      {editor.value !== undefined && (
        <BrandIconEditor
          key={editor.key}
          open={editor.open}
          brand={editor.value ?? undefined}
          onClose={editor.close}
          onSaved={(entry) => {
            upsertBrand(entry)
            editor.close()
            notify('服务图标已保存')
          }}
        />
      )}
    </>
  )
}
