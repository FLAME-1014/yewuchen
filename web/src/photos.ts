const maxInputBytes = 40 * 1024 * 1024
export const maxPhotoBytes = 5 * 1024 * 1024
const maxDimension = 2048
const acceptedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

export interface PreparedRecipePhoto {
  blob: Blob
  filename: string
  mimeType: string
  width: number
  height: number
}

function canvasBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('浏览器未能处理这张照片。'))
          return
        }
        resolve(blob)
      }, mimeType, quality)
    } catch {
      reject(new Error('浏览器未能读取或重绘这张照片。'))
    }
  })
}

function extensionFor(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg'
  if (mimeType === 'image/webp') return 'webp'
  return 'png'
}

export async function prepareRecipePhoto(file: File): Promise<PreparedRecipePhoto> {
  if (!acceptedImageTypes.has(file.type)) {
    throw new Error('请选择 JPEG、PNG 或 WebP 照片。')
  }
  if (file.size <= 0 || file.size > maxInputBytes) {
    throw new Error('照片文件须大于 0 且小于 40 MiB。')
  }

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('这张照片无法解码，请换一张 JPEG、PNG 或 WebP 图片。')
  }

  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
  let width = Math.max(1, Math.round(bitmap.width * scale))
  let height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) {
    bitmap.close()
    throw new Error('当前浏览器不支持照片重绘。')
  }

  let quality = 0.88
  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      canvas.width = width
      canvas.height = height
      if (file.type === 'image/jpeg') {
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, width, height)
      }
      context.drawImage(bitmap, 0, 0, width, height)
      const blob = await canvasBlob(canvas, file.type, quality)
      if (acceptedImageTypes.has(blob.type) && blob.size <= maxPhotoBytes) {
        const filename = `recipe-photo.${extensionFor(blob.type)}`
        return { blob, filename, mimeType: blob.type, width, height }
      }
      quality = Math.max(0.65, quality - 0.1)
      width = Math.max(1, Math.floor(width * 0.8))
      height = Math.max(1, Math.floor(height * 0.8))
    }
  } finally {
    bitmap.close()
    canvas.width = 0
    canvas.height = 0
  }

  throw new Error('压缩后的照片仍超过 5 MiB，请选择较小的图片。')
}
