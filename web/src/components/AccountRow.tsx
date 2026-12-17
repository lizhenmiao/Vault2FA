import { Button } from '@/components/ui/Button'
import { CheckMark } from '@/components/ui/Input'
import { useMemo } from 'react'
import { Check, Copy, Ellipsis, Folder, Star, Trash2, Undo2 } from 'lucide-react'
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
  more: () => void
  copy: (value: string) => void
  restore: () => void
  restoring: boolean
  actionsDisabled: boolean
  purge: () => void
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
  more,
  copy,
  restore,
  restoring,
  actionsDisabled,
  purge,
}: Props) {
  const remaining = a.period - (now % a.period)
  const step = Math.floor(now / a.period)
  const token = useMemo(() => (step >= 0 && !a.deletedAt ? codeFor(a) : ''), [a, step])
  const split = Math.ceil(token.length / 2)
  const press = () => {
    if (selecting) toggle()
    else if (!a.deletedAt) copy(codeFor(a))
  }
  return (
    <div className={'account' + (a.deletedAt ? ' trashAccount' : '') + (copied || focused || checked ? ' highlight' : '')}>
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
          <strong>
            {a.issuer}
            {a.alias ? ' · ' + a.alias : ''}
            {a.favorite && <Star size={14} fill="#ffbb31" color="#e39900" />}
          </strong>
          <small>{a.label}</small>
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
          <Button variant="icon" className="more" aria-label={'更多操作 ' + a.label} onClick={more}>
            <Ellipsis />
          </Button>
        ))}
    </div>
  )
}
