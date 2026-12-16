import type { ComponentProps } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/utils/cn'

type InputProps = Omit<ComponentProps<'input'>, 'type'> & {
  type?: 'text' | 'password' | 'email' | 'search' | 'file'
}

/** 统一输入外观，保留表单校验、自动填充和文件选择能力。 */
export function Input({ className, type = 'text', ...props }: InputProps) {
  return <input type={type} className={cn('fieldInput', className)} {...props} />
}

/** 账户列表的多选标记与表单复选框使用相同的勾选样式。 */
export function CheckMark({ checked }: { checked?: boolean }) {
  return (
    <span aria-hidden="true" className="checkMark" data-checked={checked}>
      <Check />
    </span>
  )
}

/** 保留 required、空格键和标签点击行为，自定义可见的勾选标记。 */
export function Checkbox(props: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <span className="checkControl">
      <input {...props} type="checkbox" />
      <CheckMark />
    </span>
  )
}
