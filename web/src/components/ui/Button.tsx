import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import { LoaderCircle } from 'lucide-react'
import { cn } from '@/utils/cn'

export type ButtonProps = ComponentPropsWithoutRef<'button'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'link' | 'square' | 'icon' | 'danger' | 'destructive' | 'plain'
  loading?: boolean
}

/** 普通按钮保留表单默认行为。图标按钮加载时只显示进度，避免改变宽度。 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', loading, disabled, children, ...props }, ref) => (
    <button
      ref={ref}
      {...props}
      className={cn(variant !== 'plain' && variant, className)}
      disabled={disabled || loading}
      aria-busy={loading || props['aria-busy']}
    >
      {loading && <LoaderCircle className="motion-safe:animate-spin" aria-hidden />}
      {(!loading || (variant !== 'icon' && variant !== 'square')) && children}
    </button>
  ),
)
Button.displayName = 'Button'
