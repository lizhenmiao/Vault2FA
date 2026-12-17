import { useState, type FormEvent } from 'react'
import { Image } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { usePendingAction } from '@/hooks/usePendingAction'
import { Checkbox, Input } from '@/components/ui/Input'
import { Label } from '@/components/ui/Label'
import { Select } from '@/components/ui/Select'
import { BaseModal } from '@/components/ui/BaseModal'
import { message, useVault } from '@/hooks/useVault'
import {
  brandAssetURL,
  type BrandSourceKind,
  type IconCandidate,
  type ManagedBrand,
} from '@/utils/brand-icon'

const SOURCE_OPTIONS = [
  { value: 'library', label: 'SVG Logos 或 theSVG' },
  { value: 'image', label: '在线图片链接' },
  { value: 'website', label: '网站 favicon' },
  { value: 'upload', label: '本地上传' },
] as const

const MAX_UPLOAD_BYTES = 512 * 1024
const pngDataURL = (data: string) => 'data:image/png;base64,' + data
const splitRules = (input: string) =>
  input
    .split(/[,，\n]+/)
    .map((value) => value.trim())
    .filter(Boolean)

/** 读取上传文件的 Base64，用于后台验证与预览。 */
function readIconFile(file: File): Promise<string> {
  if (!file.size || file.size > MAX_UPLOAD_BYTES) throw Error('请选择 512 KB 以内的图标文件')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result.split(',', 2)[1])
      else reject(Error('读取图标文件失败'))
    }
    reader.onerror = () => reject(Error('读取图标文件失败'))
    reader.readAsDataURL(file)
  })
}

/** 管理员先预览经过校验的图片，再保存来源和匹配规则。 */
export function BrandIconEditor({
  brand,
  open,
  onClose,
  onSaved,
}: {
  brand?: ManagedBrand
  open: boolean
  onClose: () => void
  onSaved: (entry: ManagedBrand) => void
}) {
  const { request } = useVault()
  const [name, setName] = useState(brand?.name ?? '')
  const [aliases, setAliases] = useState(brand?.aliases.join('，') ?? '')
  const [domains, setDomains] = useState(brand?.domains.join('，') ?? '')
  const [kind, setKind] = useState<BrandSourceKind>(brand?.sourceKind ?? 'library')
  const [url, setURL] = useState(brand?.sourceURL ?? '')
  const [enabled, setEnabled] = useState(brand?.enabled ?? true)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<string[] | undefined>()
  const [candidates, setCandidates] = useState<IconCandidate[]>([])
  const [selected, setSelected] = useState(0)
  const [stored, setStored] = useState('')
  const [file, setFile] = useState<File>()
  const { busy, perform: run } = usePendingAction()
  const [error, setError] = useState('')
  const chosen = candidates[selected]
  const sourceChanged = !brand || kind !== brand.sourceKind || url.trim() !== brand.sourceURL
  const preview = chosen
    ? pngDataURL(chosen.data)
    : stored || (brand?.enabled && brandAssetURL(brand)) || undefined

  function perform(label: string, action: () => Promise<void>) {
    return run(label, async () => {
      setError('')
      try {
        await action()
      } catch (e) {
        setError(message(e))
      }
    })
  }

  function changeSource(value: BrandSourceKind) {
    setKind(value)
    setURL(value === brand?.sourceKind ? brand.sourceURL : '')
    setCandidates([])
    setSelected(0)
    setFile(undefined)
    setError('')
  }

  function search() {
    const term = query.trim()
    if (!term) return
    void perform('搜索中…', async () => {
      setMatches(undefined)
      setMatches(await request<string[]>('admin/brand-icons/search?q=' + encodeURIComponent(term)))
    })
  }

  function loadPreview(location = url) {
    void perform('获取预览中…', async () => {
      setCandidates([])
      setSelected(0)
      if (kind !== 'upload') setURL(location)
      if (kind === 'upload' && !file) throw Error('请先选择图片')
      const data = file && kind === 'upload' ? await readIconFile(file) : undefined
      setCandidates(
        await request<IconCandidate[]>('admin/brand-icons/preview', 'POST', {
          kind,
          url: kind === 'upload' ? '' : location,
          data,
        }),
      )
    })
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void perform('保存中…', async () => {
      if (sourceChanged && !chosen) throw Error('请先预览并选中要保存的图标')
      const path = 'admin/brand-icons' + (brand ? '/' + brand.id : '')
      const saved = await request<ManagedBrand>(path, brand ? 'PUT' : 'POST', {
        name,
        aliases: splitRules(aliases),
        domains: splitRules(domains),
        enabled,
        sourceKind: kind,
        sourceURL: url,
        imageURL: chosen?.url ?? (sourceChanged ? '' : brand?.imageURL),
        revision: brand?.revision,
        data: chosen?.data,
      })
      onSaved(saved)
    })
  }

  return (
    <BaseModal
      open={open}
      closing={!open}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <form className="fields brandEditor" onSubmit={save}>
        <h2>{brand ? '编辑服务图标' : '添加服务图标'}</h2>
        <Label>
          服务名称
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
            autoFocus
          />
        </Label>
        <Label>
          匹配别名
          <Input
            value={aliases}
            onChange={(e) => setAliases(e.target.value)}
            placeholder="例如 AWS IAM，Amazon Web Services"
            maxLength={2000}
          />
        </Label>
        <Label>
          匹配域名
          <Input
            value={domains}
            onChange={(e) => setDomains(e.target.value)}
            placeholder="例如 console.aws.amazon.com，多个用逗号分隔"
            maxLength={2400}
          />
        </Label>
        <Label>
          图片来源
          <Select
            label="图片来源"
            value={kind}
            options={SOURCE_OPTIONS}
            onChange={changeSource}
            disabled={Boolean(busy)}
          />
        </Label>
        {kind === 'library' && (
          <div className="brandSearch">
            <Input
              type="search"
              aria-label="搜索在线图标"
              placeholder="例如 aws 或 qiniu"
              value={query}
              maxLength={64}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  search()
                }
              }}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={search}
              disabled={Boolean(busy) || !query.trim()}
              loading={busy === '搜索中…'}
            >
              {busy === '搜索中…' ? busy : '搜索图标'}
            </Button>
            {matches && (
              <div className="brandSearchResults">
                {matches.length === 0 && <p>没有找到图标，试试服务的英文名称。</p>}
                {matches.map((match) => (
                  <Button
                    type="button"
                    variant="plain"
                    key={match}
                    className="brandChoice"
                    disabled={Boolean(busy)}
                    aria-pressed={url === match}
                    onClick={() => loadPreview(match)}
                  >
                    {match}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
        {(kind === 'image' || kind === 'website') && (
          <Label>
            {kind === 'image' ? '图片 HTTPS 地址' : '网站 HTTPS 地址'}
            <Input
              value={url}
              placeholder="https://example.com"
              maxLength={2048}
              onChange={(e) => {
                setURL(e.target.value)
                setCandidates([])
                setSelected(0)
              }}
            />
          </Label>
        )}
        {kind === 'upload' && (
          <Label>
            选择图片
            <Input
              type="file"
              accept=".png,.jpg,.jpeg,.gif,.webp,.ico,.svg,image/*"
              onChange={(e) => {
                setFile(e.target.files?.[0])
                setCandidates([])
                setSelected(0)
              }}
            />
          </Label>
        )}
        <div className="line brandPreview">
          {preview ? (
            <img className="serviceLogo" src={preview} alt="图标预览" />
          ) : (
            <span className="brandPlaceholder">
              <Image aria-hidden="true" />
            </span>
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={Boolean(busy) || (kind === 'upload' ? !file : !url.trim())}
            onClick={() => loadPreview()}
            loading={busy === '获取预览中…'}
          >
            {busy === '获取预览中…' ? busy : '获取预览'}
          </Button>
          {brand && !brand.enabled && brand.version && !stored && !chosen && (
            <Button
              type="button"
              variant="link"
              disabled={Boolean(busy)}
              loading={busy === '读取缓存中…'}
              onClick={() =>
                void perform('读取缓存中…', async () => {
                  const data = await request<string>('admin/brand-icons/' + brand.id + '/preview')
                  setStored(pngDataURL(data))
                })
              }
            >
              {busy === '读取缓存中…' ? busy : '查看已保存图片'}
            </Button>
          )}
        </div>
        {candidates.length > 1 && (
          <div className="brandCandidates" aria-label="网站图标候选">
            {candidates.map((item, index) => (
              <Button
                type="button"
                key={item.label + index}
                variant="plain"
                className="brandChoice"
                aria-pressed={selected === index}
                onClick={() => setSelected(index)}
              >
                <img className="serviceLogo" src={pngDataURL(item.data)} alt="" />
                <span>{item.label}</span>
              </Button>
            ))}
          </div>
        )}
        <Label className="line">
          <Checkbox checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          在保险库中启用
        </Label>
        {error && <p role="alert">{error}</p>}
        <Button variant="primary" type="submit" disabled={Boolean(busy)} loading={busy === '保存中…'}>
          {busy === '保存中…' ? busy : '保存图标'}
        </Button>
      </form>
    </BaseModal>
  )
}
