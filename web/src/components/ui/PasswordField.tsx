import { useId, useRef, useState } from 'react'
import { Copy, Eye, EyeOff } from 'lucide-react'
import { usePendingAction } from '@/hooks/usePendingAction'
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
  defaultValue?: string
  initiallyVisible?: boolean
  onRequestReveal?: () => void
  allowCopy?: boolean
}

/** 独立关联标签和显隐按钮，避免点击图标时误提交或触发标签。 */
export function PasswordField({
  label, autoComplete = 'off', initiallyVisible = false, onRequestReveal, allowCopy, ...props
}: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(initiallyVisible)
  const [feedback, setFeedback] = useState('')
  const { busy, perform } = usePendingAction()
  const canCopy = visible && allowCopy

  function copy() {
    const value = input.current?.value
    if (!value) return setFeedback('请先输入' + label)
    void perform('复制中…', async () => {
      try {
        await navigator.clipboard.writeText(value)
        setFeedback('已复制，请注意剪贴板安全')
      } catch {
        setFeedback('复制失败，请检查剪贴板权限')
      }
    })
  }

  const Icon = visible ? EyeOff : Eye
  return (
    <div className="secretField">
      <Label htmlFor={id}>{label}</Label>
      <div data-copy={canCopy || undefined}>
        <Input
          ref={input}
          id={id}
          data-autofocus={props.autoFocus || undefined}
          readOnly={Boolean(onRequestReveal)}
          onChange={() => setFeedback('')}
          {...props}
          type={visible ? 'text' : 'password'}
          required={!onRequestReveal}
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
        />
        {canCopy && (
          <Button
            variant="icon" type="button" className="copySecret" loading={Boolean(busy)}
            aria-label={'复制' + label} title={'复制' + label} onClick={copy}
          >
            <Copy aria-hidden />
          </Button>
        )}
        <Button
          type="button"
          variant="icon"
          aria-label={(visible ? '隐藏' : '显示') + label}
          aria-controls={id}
          title={(visible ? '隐藏' : '显示') + label}
          onClick={onRequestReveal ?? (() => {
            setFeedback('')
            setVisible(!visible)
          })}
        >
          <Icon aria-hidden />
        </Button>
      </div>
      {canCopy && feedback && <small role="status">{feedback}</small>}
    </div>
  )
}
