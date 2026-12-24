import { Button } from '@/components/ui/Button'
import { CheckMark } from '@/components/ui/Input'
import { DropdownMenu, DropdownMenuItem } from '@/components/ui/DropdownMenu'
import { useMemo, useRef, type MouseEvent } from 'react'
import { Check, Copy, Ellipsis, Eye, Folder, NotebookText, Pencil, QrCode, Star, Trash2, Undo2 } from 'lucide-react'
import { generateTOTP, type Account } from '@/totp'
import { ServiceIcon } from '@/components/ServiceIcon'

interface Props {
  now: number
  row: Account
  copied: boolean
  focused: boolean
  selecting: boolean
  checked: boolean
  toggle: () => void
  edit: () => void
  viewNote: () => void
  viewSecret: () => void
  exportQR: () => void
  trash: () => void
  favorite: () => void
  savingFavorite: boolean
  copy: (value: string) => void
  restore: () => void
  restoring: boolean
  actionsDisabled: boolean
  purge: () => void
}

/** 只在鼠标移入时测量被省略的文字，避免倒计时刷新触发布局计算。 */
function showFullText({ currentTarget }: MouseEvent<HTMLElement>) {
  currentTarget.title = currentTarget.scrollWidth > currentTarget.clientWidth
    ? currentTarget.textContent ?? ''
    : ''
}

/** 仅在时间步变化时重新计算令牌，每秒刷新倒计时。 */
function codeFor(a: Account) {
  try {
    return generateTOTP(a).token
  } catch {
    return ''
  }
}
export function AccountRow({
  now,
  row: a,
  copied,
  focused,
  selecting,
  checked,
  toggle,
  edit,
  viewNote,
  viewSecret,
  exportQR,
  trash,
  favorite,
  savingFavorite,
  copy,
  restore,
  restoring,
  actionsDisabled,
  purge,
}: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const nextDialog = useRef<(() => void) | null>(null)
  const remaining = a.period - (now % a.period)
  const step = Math.floor(now / a.period)
  const token = useMemo(() => (step >= 0 && !a.deletedAt ? codeFor(a) : ''), [a, step])
  const split = Math.ceil(token.length / 2)
  const press = () => {
    if (selecting) toggle()
    else if (!a.deletedAt) copy(codeFor(a))
  }
  return (
    <div data-copied={copied || undefined} className={'account' + (a.deletedAt ? ' trashAccount' : '') + (copied || focused || checked ? ' highlight' : '')}>
      <Button
        variant="plain"
        className="rowMain"
        onClick={press}
        disabled={Boolean(a.deletedAt && !selecting)}
        aria-pressed={selecting ? checked : undefined}
        aria-label={(selecting ? '选择 ' : '复制 ') + a.issuer + ' ' + a.label}
      >
        <span className="brandIcon">
          {selecting ? (
            <CheckMark checked={checked} />
          ) : (
            <ServiceIcon
              issuer={a.issuer}
              serviceDomain={a.serviceDomain}
              brandIcon={a.brandIcon}
            />
          )}
        </span>
        <span className="identity">
          <strong onMouseEnter={showFullText}>
            {a.issuer}
            {a.alias ? ' · ' + a.alias : ''}
            {a.favorite && (selecting || a.deletedAt) && <Star size={14} className="favoriteStar" />}
          </strong>
          <small onMouseEnter={showFullText}>{a.label}</small>
        </span>
        <span className="folderName">
          {a.folder && (
            <>
              <Folder size={16} />
              <span>{a.folder}</span>
            </>
          )}
        </span>
        {!a.deletedAt && (
          <>
            <strong className="token">
              {token ? token.slice(0, split) + ' ' + token.slice(split) : '无效密钥'}
            </strong>
            <span
              className={'countRing' + (remaining <= 5 ? ' urgent' : '')}
              style={{
                background:
                  'conic-gradient(currentColor ' +
                  (remaining / a.period) * 360 +
                  'deg, var(--track) 0)',
              }}
            >
              <b>{copied ? <Check size={16} /> : remaining}</b>
            </span>
            <span className="copy">{copied ? <Check /> : <Copy />}</span>
          </>
        )}
      </Button>
      {!selecting &&
        (a.deletedAt ? (
          <div className="trashActions">
            <Button variant="icon" onClick={restore} aria-label="恢复" title="恢复" disabled={actionsDisabled} loading={restoring}>
              <Undo2 />
            </Button>
            <Button
              variant="icon"
              onClick={purge}
              aria-label={'永久删除 ' + a.label}
              title="永久删除"
              className="text-destructive"
              disabled={actionsDisabled}
            >
              <Trash2 />
            </Button>
          </div>
        ) : (
          <div className="accountActions">
            <Button
              variant="icon"
              aria-label={'收藏 ' + a.label}
              aria-pressed={Boolean(a.favorite)}
              title={a.favorite ? '取消收藏' : '收藏'}
              onClick={favorite}
              disabled={actionsDisabled}
              loading={savingFavorite}
            >
              <Star className={a.favorite ? 'favoriteStar' : undefined} aria-hidden />
            </Button>
            <Button
              variant="icon"
              className="accountEdit"
              aria-label={'编辑账户 ' + a.label}
              title="编辑账户"
              onClick={edit}
              disabled={actionsDisabled}
            >
              <Pencil aria-hidden />
            </Button>
            <DropdownMenu
              trigger={
                <Button
                  ref={trigger}
                  variant="icon"
                  aria-label={'更多操作 ' + a.label}
                  title="更多操作"
                  disabled={actionsDisabled}
                >
                  <Ellipsis aria-hidden />
                </Button>
              }
              onCloseAutoFocus={(event) => {
                const show = nextDialog.current
                if (!show) return
                nextDialog.current = null
                event.preventDefault()
                // 先把焦点还给卡片，再打开对话框，退出时可以回到同一个按钮。
                trigger.current?.focus({ preventScroll: true })
                show()
              }}
            >
              <DropdownMenuItem onSelect={() => { nextDialog.current = edit }}>
                <Pencil aria-hidden />
                编辑账户
              </DropdownMenuItem>
              {a.note?.trim() && (
                <DropdownMenuItem onSelect={() => { nextDialog.current = viewNote }}>
                  <NotebookText aria-hidden />
                  查看备注
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => { nextDialog.current = viewSecret }}>
                <Eye aria-hidden />
                查看密钥
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { nextDialog.current = exportQR }}>
                <QrCode aria-hidden />
                显示二维码
              </DropdownMenuItem>
              <DropdownMenuItem destructive onSelect={() => { nextDialog.current = trash }}>
                <Trash2 aria-hidden />
                移入回收站
              </DropdownMenuItem>
            </DropdownMenu>
          </div>
        ))}
    </div>
  )
}
