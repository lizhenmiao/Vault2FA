import { useId, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Button } from './Button'
import { Label } from './Label'
import { Input } from './Input'

interface Props {
  label: string
  name: string
  autoComplete?: 'current-password' | 'new-password' | 'off'
  placeholder?: string
  autoFocus?: boolean
  minLength?: number
}

/** 独立关联标签和显隐按钮，避免点击图标时误提交或触发标签。 */
export function PasswordField({ label, autoComplete = 'off', ...props }: Props) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  return (
    <div className="secretField">
      <Label htmlFor={id}>{label}</Label>
      <div>
        <Input
          id={id}
          {...props}
          type={visible ? 'text' : 'password'}
          required
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
        />
        <Button
          type="button"
          variant="icon"
          aria-label={(visible ? '隐藏' : '显示') + label}
          aria-controls={id}
          onClick={() => setVisible(!visible)}
        >
          <Icon aria-hidden />
        </Button>
      </div>
    </div>
  )
}
