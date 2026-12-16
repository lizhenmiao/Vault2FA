/** 按本机偏好切换主题。 */
export function applyTheme() {
  const mode = localStorage.getItem('theme') ?? 'auto'
  document.documentElement.classList.toggle(
    'dark',
    mode === 'dark' || (mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches),
  )
}
