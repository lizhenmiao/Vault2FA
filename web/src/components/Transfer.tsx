import { Button } from '@/components/ui/Button'
import { Label } from '@/components/ui/Label'
import { Input, Checkbox } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { useState, type FormEvent } from 'react'
import { usePendingAction } from '@/hooks/usePendingAction'
import { BaseModal } from './ui/BaseModal'
import { message, useVault } from '@/hooks/useVault'
import { readBackup, uniqueAccounts, type Contents } from '@/crypto/records'
import { loadVault } from '@/storage/vault'

export function Transfer({ open, close }: { open: boolean; close: (count?: number) => void }) {
  const { accounts, addAccountsBatch } = useVault()
  const [source, setSource] = useState('file')
  const [preview, setPreview] = useState<Contents>()
  const [skipped, setSkipped] = useState(0)
  const [selected, setSelected] = useState<number[]>([])
  const { busy, perform } = usePendingAction()
  const [error, setError] = useState('')
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    void perform(preview ? '导入中…' : '解密中…', () => importBackup(form))
  }

  async function importBackup(form: FormData) {
    setError('')
    try {
      if (preview) {
        const rows = preview.accounts.filter((_, i) => selected.includes(i))
        const count = await addAccountsBatch(rows, preview.folders)
        close(count)
      } else {
        const file = form.get('backup') as File
        if (file?.size > 16 * 1024 * 1024) throw Error('文件过大')
        const value = source === 'local' ? await loadVault() : JSON.parse(await file.text())
        if (!value) throw Error('当前浏览器没有找到旧版保险库')
        const data = await readBackup(
          value,
          String(form.get('password')),
          form.get('method') === 'recovery',
        )
        const rows = uniqueAccounts(accounts, data.accounts)
        setSkipped(data.accounts.length - rows.length)
        setPreview({ ...data, accounts: rows })
        setSelected(rows.flatMap((row, i) => (row.deletedAt ? [] : [i])))
      }
    } catch (e) {
      setError(e instanceof SyntaxError ? '无法识别 JSON 文件' : message(e))
    }
  }
  return (
    <BaseModal
      open={open}
      closing={!open}
      onClose={() => {
        if (!busy) close()
      }}
    >
      <form className="fields" onSubmit={submit}>
        <h2>导入加密备份</h2>
        {!preview ? (
          <>
            <p>兼容旧版 vault.json 和新版加密备份。文件在本机解密，不会修改原件。</p>
            <Select
              label="备份来源"
              value={source}
              onChange={setSource}
              options={[
                { value: 'file', label: '选择备份文件' },
                { value: 'local', label: '读取当前浏览器的旧版保险库' },
              ]}
            />
            {source === 'file' && (
              <Input
                type="file"
                name="backup"
                aria-label="备份文件"
                accept=".json,application/json"
                required
              />
            )}
            <Select
              label="解密方式"
              name="method"
              options={[
                { value: 'password', label: '旧版密码或备份主密码' },
                { value: 'recovery', label: '备份对应的恢复码' },
              ]}
            />
            <Input
              aria-label="解密口令"
              name="password"
              type="password"
              autoComplete="off"
              placeholder="输入解密口令"
              required
            />
          </>
        ) : (
          <>
            <p>
              已选择 {selected.length} 项，跳过 {skipped}{' '}
              项重复数据。已删除的项目默认不选，勾选后导入回收站。
            </p>
            {preview.accounts.map((row, i) => (
              <Label key={i} className="line">
                <Checkbox
                  checked={selected.includes(i)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked ? [...selected, i] : selected.filter((n) => n !== i),
                    )
                  }
                />
                {row.issuer} · {row.label} {row.deletedAt ? '（已删除）' : ''}
              </Label>
            ))}
            <Button variant="plain" type="button" disabled={Boolean(busy)} onClick={() => setPreview(undefined)}>
              重新选择
            </Button>
          </>
        )}
        {error && <span role="alert">{error}</span>}
        <Button
          variant="primary"
          disabled={Boolean(preview && !selected.length && !preview.folders.length)}
          loading={Boolean(busy)}
        >
          {busy || (preview ? '确认导入' : '解密并预览')}
        </Button>
      </form>
    </BaseModal>
  )
}
