import { message } from 'ant-design-vue'

/**
 * 复制
 *
 * @param value
 */
const copyText = (value: string) => {
  if (!value) {
    return
  }
  navigator.clipboard.writeText(value).then(() => message.success('复制成功')).catch(() => message.error('复制失败'))
}

/**
 * 粘贴失败统一处理：提示原因并 reject，调用方不会覆盖已有内容
 */
const rejectPaste = (reject: (reason: Error) => void, reason: string) => {
  message.error(reason)
  reject(new Error(reason))
}

/**
 * 粘贴文本
 */
const pasteText = (): Promise<string> => {
  return new Promise<string>((resolve, reject) => {
    if (!navigator.clipboard?.readText) {
      rejectPaste(reject, '当前环境不支持读取剪贴板，请手动粘贴')
      return
    }
    navigator.clipboard.readText().then((text) => {
      if (!text) {
        rejectPaste(reject, '剪贴板内容为空')
        return
      }
      message.success('粘贴成功')
      resolve(text)
    }, () => rejectPaste(reject, '剪贴板读取被拒绝，请手动粘贴'))
  })
}

/**
 * 粘贴图片
 * 不能粘贴文件类型的图片
 */
const pasteImage = (): Promise<string> => {
  return new Promise<string>((resolve, reject) => {
    if (!navigator.clipboard?.read) {
      rejectPaste(reject, '当前环境不支持读取剪贴板图片，请手动选择图片')
      return
    }
    navigator.clipboard.read().then((data) => {
      const type = data[0]?.types.find(type => type.startsWith('image/'))
      if (!type) {
        rejectPaste(reject, '剪贴板中没有图片')
        return
      }
      data[0].getType(type).then((blob) => {
        const reader = new FileReader()
        reader.onload = () => {
          const result = reader.result as string
          if (!result) {
            rejectPaste(reject, '剪贴板图片读取失败')
            return
          }
          message.success('粘贴成功')
          resolve(result)
        }
        reader.onerror = () => rejectPaste(reject, '剪贴板图片读取失败')
        reader.readAsDataURL(blob)
      }, () => rejectPaste(reject, '剪贴板图片读取失败'))
    }, () => rejectPaste(reject, '剪贴板读取被拒绝，请手动选择图片'))
  })
}

/**
 * 粘贴文本并写回，失败或空内容时保持原值不变
 *
 * @param assign
 */
const pasteTextTo = async (assign: (value: string) => void) => {
  try {
    assign(await pasteText())
  } catch (e) {
    // 失败原因已在 pasteText 内提示
  }
}

export const useClipboard = () => {
  return {
    copyText,
    pasteTextTo,
    pasteImage,
  }
}