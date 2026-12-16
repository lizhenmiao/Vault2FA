import { useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/Button'

const label = '锁定保险库'

/** 首页和设置页共用按钮，鼠标悬停和键盘聚焦时显示提示。 */
export function LockVaultButton({ onLock }: { onLock: () => void }) {
  const [dismissed, setDismissed] = useState(false)
  return (
    <Button
      type="button"
      variant="square"
      className="lock"
      aria-label={label}
      data-tooltip-dismissed={dismissed}
      onClick={onLock}
      onBlur={() => setDismissed(false)}
      onMouseLeave={() => setDismissed(false)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !dismissed) {
          event.stopPropagation()
          setDismissed(true)
        }
      }}
    >
      <LockKeyhole aria-hidden="true" />
      <span className="lockHint" aria-hidden="true">
        {label}
      </span>
    </Button>
  )
}
