import { APP_NAME } from '@/config/app'

export function Brand() {
  return (
    <div className="wordmark">
      <img src="/app-icon.svg" alt="" />
      {APP_NAME}
    </div>
  )
}
