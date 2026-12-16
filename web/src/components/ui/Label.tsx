import * as React from 'react'

/** 表单标签共用页面排版，同时保留 htmlFor 和嵌套关联。 */
const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => <label ref={ref} className={className} {...props} />,
)
Label.displayName = 'Label'

export { Label }
