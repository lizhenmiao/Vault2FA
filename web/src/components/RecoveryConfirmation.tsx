import { Button } from './ui/Button'
import { Label } from './ui/Label'
import { Checkbox } from './ui/Input'

/** 保存前仅在当前表单展示，取消时丢弃待提交的凭据。 */
export function RecoveryConfirmation({
  code,
  busy,
  confirm,
  onConfirm,
  onCancel,
}: {
  code: string
  busy: boolean
  confirm: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <form
      className="fields"
      onSubmit={(event) => {
        event.preventDefault()
        onConfirm()
      }}
    >
      <h2>保存恢复码</h2>
      <p>
        仅显示一次。请保存在保险库之外，忘记主密码时需要用它恢复账号。确认后请以这组恢复码为准。
      </p>
      <output className="recovery">{code}</output>
      <Label className="line">
        <Checkbox required />
        我已保存恢复码
      </Label>
      <Button variant="primary" loading={busy}>
        {busy ? '正在保存…' : confirm}
      </Button>
      <Button variant="ghost" type="button" disabled={busy} onClick={onCancel}>
        返回修改
      </Button>
    </form>
  )
}
