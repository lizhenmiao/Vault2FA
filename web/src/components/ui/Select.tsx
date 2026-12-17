import * as Radix from '@radix-ui/react-select'
import { Check, ChevronDown } from 'lucide-react'
import { useState } from 'react'

interface SelectProps<T extends string> {
  label: string
  options: readonly { value: T; label: string }[]
  value?: T
  defaultValue?: T
  name?: string
  disabled?: boolean
  onChange?: (value: T, label: string) => void
}

/** 支持受控设置项和 FormData 表单。内部值加前缀，允许「未分类」提交空字符串。 */
export function Select<T extends string>({
  label,
  options,
  name,
  value,
  defaultValue,
  disabled,
  onChange,
}: SelectProps<T>) {
  const [selected, setSelected] = useState(defaultValue)
  const current = options.find((item) => item.value === (value ?? selected)) ?? options[0]
  if (!current) return null
  return (
    <>
      {name && <input type="hidden" name={name} value={current.value} disabled={disabled} />}
      <Radix.Root
        value={'v:' + current.value}
        disabled={disabled}
        onValueChange={(key) => {
          const item = options.find((option) => option.value === key.slice(2))
          if (!item || item === current) return
          if (value === undefined) setSelected(item.value)
          onChange?.(item.value, item.label)
        }}
      >
        <Radix.Trigger aria-label={label} className="fieldSelect">
          <Radix.Value />
          <Radix.Icon asChild>
            <ChevronDown />
          </Radix.Icon>
        </Radix.Trigger>
        <Radix.Portal>
          <Radix.Content
            className="selectMenu"
            position="popper"
            sideOffset={5}
            collisionPadding={12}
          >
            <Radix.Viewport>
              {options.map((item) => (
                <Radix.Item key={item.value} value={'v:' + item.value} className="selectOption">
                  <Radix.ItemText>{item.label}</Radix.ItemText>
                  <Radix.ItemIndicator>
                    <Check size={17} />
                  </Radix.ItemIndicator>
                </Radix.Item>
              ))}
            </Radix.Viewport>
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </>
  )
}

/** 添加、编辑和批量移动共用同一组文件夹选项。 */
export function FolderSelect({
  folders,
  name,
  folder = '',
  disabled,
}: {
  folders: string[]
  name: string
  folder?: string
  disabled?: boolean
}) {
  return (
    <Select
      label="文件夹"
      name={name}
      defaultValue={folder}
      disabled={disabled}
      options={[{ value: '', label: '未分类' }, ...folders.map((f) => ({ value: f, label: f }))]}
    />
  )
}
