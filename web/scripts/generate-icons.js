/**
 * 生成 PWA 和 iOS 所需的必要图标（精简版）
 */
import sharp from 'sharp'
import pngToIco from 'png-to-ico'
import { promises as fs } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const inputFile = join(__dirname, '../static/logo.png')
const outputDir = join(__dirname, '../public')

async function generateIcons() {
  try {
    // 确保输出目录存在
    await fs.mkdir(outputDir, { recursive: true })

    console.log('🎨 开始生成图标（精简版）...\n')

    // 生成 PWA 必须图标 - 192x192
    console.log('📱 生成 PWA 图标:')
    const icon192Path = join(outputDir, 'icon-192.png')
    await sharp(inputFile)
      .resize(192, 192, { fit: 'contain' })
      .png()
      .toFile(icon192Path)
    console.log('  ✅ icon-192.png (PWA 主屏幕)')

    // 生成 Maskable 图标 - 192x192
    console.log('\n🎭 生成 Maskable 图标:')
    const maskable192Path = join(outputDir, 'icon-maskable-192.png')
    await sharp(inputFile)
      .resize(192, 192, { fit: 'contain' })
      .png()
      .toFile(maskable192Path)
    console.log('  ✅ icon-maskable-192.png (自适应图标)')

    // 生成 Apple Touch Icon - 180x180
    console.log('\n🍎 生成 iOS 图标:')
    const appleTouchIconPath = join(outputDir, 'apple-touch-icon.png')
    await sharp(inputFile)
      .resize(180, 180, { fit: 'contain' })
      .png()
      .toFile(appleTouchIconPath)
    console.log('  ✅ apple-touch-icon.png (180x180, iOS 主屏幕)')

    // 生成 favicon.ico（包含 16x16, 32x32）
    console.log('\n🔖 生成 favicon.ico:')

    // 先生成临时 PNG 文件
    const tempPngPaths = []
    for (const size of [16, 32]) {
      const tempPath = join(outputDir, `favicon-${size}.png`)
      await sharp(inputFile)
        .resize(size, size, { fit: 'contain' })
        .png()
        .toFile(tempPath)
      tempPngPaths.push(tempPath)
    }

    // 使用 png-to-ico 生成 .ico 文件
    const faviconPath = join(outputDir, 'favicon.ico')
    const icoBuffer = await pngToIco(tempPngPaths)
    await fs.writeFile(faviconPath, icoBuffer)

    // 删除临时文件
    for (const tempPath of tempPngPaths) {
      await fs.unlink(tempPath)
    }

    console.log('  ✅ favicon.ico (包含 16x16, 32x32)')

    console.log('\n✨ 图标生成完成！')
    console.log('\n📋 生成的文件清单:')
    console.log('  PWA 图标: icon-192.png')
    console.log('  Maskable 图标: icon-maskable-192.png')
    console.log('  iOS 图标: apple-touch-icon.png (180x180)')
    console.log('  网站图标: favicon.ico (16x16, 32x32)')
    console.log('\n💾 总共 4 个文件，体积精简')

  } catch (error) {
    console.error('❌ 生成图标失败:', error.message)
    process.exit(1)
  }
}

generateIcons()
