/** 检查 Compose 项目名和业务存储键，保留发布标签、依赖路径和协议版本。 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const source = join(root, 'web', 'src')
const compose = readFileSync(join(root, 'docker-compose.example.yml'), 'utf8')
const project = compose.match(/^name:[ \t]*(['"]?)([a-z0-9][a-z0-9_-]*)\1[ \t]*(?:#.*)?\r?$/m)?.[2]
if (!project || /(?:^|[-_])v\d+(?:[-_]|$)/.test(project)) {
  console.error('docker-compose.example.yml 需要合法且不带版本标记的项目名')
  process.exitCode = 1
}

// 只匹配用分隔符连接的版本标记，避免误判语义版本号和文件格式说明。
const versionedKey = /['"`](?:v\d+[:_-]|[\w:-]+[:_-]v\d+[:_\-'"`])/i
for (const file of readdirSync(source, { recursive: true })) {
  if (!/\.tsx?$/.test(file)) continue
  const lines = readFileSync(join(source, file), 'utf8').split('\n')
  lines.forEach((line, index) => {
    if (!versionedKey.test(line)) return
    console.error(`web/src/${file}:${index + 1} 请用业务名称替代版本标记`)
    process.exitCode = 1
  })
}
