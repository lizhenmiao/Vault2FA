import { useState } from 'react'
import { BaseModal } from '@/components/ui/BaseModal'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input } from '@/components/ui/Input'
import { Label } from '@/components/ui/Label'
import { usePendingAction } from '@/hooks/usePendingAction'
import { message, useVault } from '@/hooks/useVault'
import { searchAccounts, sortAccounts } from '@/totp'

interface FolderAccountsDialogProps {
  open: boolean
  folder: string
  onClose: () => void
  onMoved: (count: number) => void
}

/** 选择当前文件夹之外的账户，并通过一次保险库更新完成移动。 */
export function FolderAccountsDialog({ open, folder, onClose, onMoved }: FolderAccountsDialogProps) {
  const { accounts, folders, update } = useVault()
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState(() => new Set<string>())
  const [error, setError] = useState('')
  const { busy, perform } = usePendingAction()
  const hasFolder = folders.includes(folder)
  const candidates = hasFolder ? accounts.filter((row) => !row.deletedAt && row.folder !== folder) : []
  const rows = sortAccounts(searchAccounts(candidates, query))
  const selected = candidates.filter((row) => selection.has(row.id))
  const fromOtherFolders = selected.filter((row) => row.folder).length
  const allVisibleSelected = rows.length > 0 && rows.every((row) => selection.has(row.id))

  function selectAccounts(ids: string[], checked: boolean) {
    setSelection((current) => {
      const next = new Set(current)
      for (const id of ids) {
        if (checked) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  function move() {
    if (!selected.length) return
    void perform('正在移入…', async () => {
      setError('')
      try {
        await update(selected.map((row) => row.id), { folder })
        onMoved(selected.length)
      } catch (cause) {
        setError(message(cause))
      }
    })
  }

  return (
    <BaseModal
      open={open}
      onClose={onClose}
      busy={Boolean(busy)}
      title="添加现有账户"
      description={`将选中的账户移入「${folder}」。`}
      error={error}
      footer={(candidates.length > 0 || busy) && (
        <>
          {fromOtherFolders > 0 && (
            <p className="folderMoveSummary" role="status">
              其中 {fromOtherFolders} 个账户将从其他文件夹移入。
            </p>
          )}
          <Button variant="secondary" type="button" onClick={onClose} disabled={Boolean(busy)}>
            取消
          </Button>
          <Button variant="primary" type="button" onClick={move} loading={Boolean(busy)} disabled={!selected.length}>
            {busy || (selected.length ? `移入 ${selected.length} 个账户` : '移入账户')}
          </Button>
        </>
      )}
    >
      {candidates.length > 0 ? (
        <div className="fields folderPicker">
          <Input
            type="search"
            aria-label="搜索可移入账户"
            placeholder="搜索服务、账户或文件夹"
            value={query}
            disabled={Boolean(busy)}
            onChange={(event) => setQuery(event.target.value)}
          />
          {rows.length > 0 ? (
            <>
              <Button
                variant="link"
                type="button"
                className="self-start"
                disabled={Boolean(busy)}
                onClick={() => selectAccounts(rows.map((row) => row.id), !allVisibleSelected)}
              >
                {allVisibleSelected ? '取消全选' : query.trim() ? '全选搜索结果' : '全选'}
              </Button>
              <ul className="folderPickerList">
                {rows.map((row) => (
                  <li key={row.id}>
                    <Label className="folderPickerRow">
                      <Checkbox
                        checked={selection.has(row.id)}
                        disabled={Boolean(busy)}
                        onChange={(event) => selectAccounts([row.id], event.target.checked)}
                      />
                      <span className="folderPickerIdentity">
                        <strong>{row.issuer}{row.alias && ` · ${row.alias}`}</strong>
                        <small>{row.label}</small>
                      </span>
                      <span className="folderPickerSource">{row.folder || '未分类'}</span>
                    </Label>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>没有匹配的账户，可以换一个关键词。</p>
          )}
        </div>
      ) : (
        <p>{hasFolder ? '没有可移入的账户。' : '文件夹已变化，请关闭后重新选择。'}</p>
      )}
    </BaseModal>
  )
}
