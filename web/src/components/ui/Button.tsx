import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { LoaderCircle } from 'lucide-react'
import { cn } from '@/utils/cn'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90',
        outline:
          'border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-10 rounded-md px-8',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

type VaultVariant = 'primary' | 'secondary' | 'link' | 'square' | 'icon' | 'plain'
export type ButtonProps = React.ComponentPropsWithoutRef<'button'> &
  Omit<VariantProps<typeof buttonVariants>, 'variant'> & {
    variant?: VariantProps<typeof buttonVariants>['variant'] | VaultVariant
    loading?: boolean
  }

/** 统一处理保险库操作按钮、图标按钮和对话框按钮。 */
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading, disabled, children, ...props }, ref) => {
    const vaultStyle =
      variant === 'plain' ||
      variant === 'primary' ||
      variant === 'secondary' ||
      variant === 'link' ||
      variant === 'square' ||
      variant === 'icon'
    const classes = vaultStyle
      ? cn(variant !== 'plain' && variant, className)
      : cn(buttonVariants({ variant, size, className }))
    return (
      <button
        className={classes}
        ref={ref}
        {...props}
        disabled={disabled || loading}
        aria-busy={loading || props['aria-busy']}
      >
        {loading && <LoaderCircle className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden />}
        {(!loading || (variant !== 'icon' && size !== 'icon')) && children}
      </button>
    )
  },
)
Button.displayName = 'Button'

export { Button }
