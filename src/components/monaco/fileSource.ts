import { message } from 'ant-design-vue'
import * as monaco from 'monaco-editor/editor/editor.api'

/**
 * 编辑器内容的磁盘文件来源：path 展示用（浏览器拿不到完整路径，就是文件名），
 * handle 存在才具备实时写回能力（拖拽兜底和旧浏览器只能拿到 File，只读展示）
 */
export type FileSource = {
  path: string
  handle?: FileSystemFileHandle
}

// 与拖拽读取保持一致的上限：超限文件不进编辑器，避免页面一次载入大文件卡死
export const MAX_SOURCE_SIZE = 2 * 1024 * 1024

// showOpenFilePicker / createWritable / queryPermission 在标准 lib.dom 里没有完整类型，按需收窄
type FSAFileHandle = FileSystemFileHandle & {
  createWritable: (options?: { keepExistingData?: boolean }) => Promise<{
    write(data: string | BufferSource | Blob): Promise<void>
    close(): Promise<void>
    abort?(): Promise<void>
  }>
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
}

const asFSAHandle = (handle: FileSystemFileHandle): FSAFileHandle | null =>
  'createWritable' in handle ? (handle as FSAFileHandle) : null

/** 磁盘状态签名：lastModified 或 size 变了才认为文件被改过（自动写回也会改变签名） */
export const fileSignature = (file: File): string => `${file.lastModified}:${file.size}`

/** 句柄当前是否已获读写授权（授权是持久到浏览器会话的，刷新页面后可能回到 prompt 态） */
export const queryWritePermission = async (handle: FileSystemFileHandle): Promise<boolean> => {
  const fsa = asFSAHandle(handle)
  return (await fsa?.queryPermission?.({ mode: 'readwrite' })) === 'granted'
}

/** 句柄当前是否有读授权（readwrite 授权包含 read；刷新页面/重启浏览器后可能回到 prompt 态） */
export const queryReadPermission = async (handle: FileSystemFileHandle): Promise<boolean> => {
  const fsa = asFSAHandle(handle)
  return (await fsa?.queryPermission?.({ mode: 'read' })) === 'granted'
}

/** 必须在用户手势里调用（刷新按钮）：read 授权缺失时只申请读权限，成功返回 true */
export const ensureReadPermission = async (handle: FileSystemFileHandle): Promise<boolean> => {
  if (await queryReadPermission(handle)) {
    return true
  }
  const fsa = asFSAHandle(handle)
  try {
    return (await fsa?.requestPermission?.({ mode: 'read' })) === 'granted'
  } catch {
    // 没有用户手势（requestPermission 要求 transient activation）或浏览器拦截：视为未授权
    return false
  }
}

/** 必须在用户手势里调用（点击/⌘S）：prompt 态弹授权框。返回 null=已授权，否则为失败原因（透出到 toast 方便定位） */
export const ensureWritePermission = async (
  handle: FileSystemFileHandle
): Promise<string | null> => {
  if (await queryWritePermission(handle)) {
    return null
  }
  const fsa = asFSAHandle(handle)
  try {
    const state = await fsa?.requestPermission?.({ mode: 'readwrite' })
    if (state === 'granted') {
      return null
    }
    // 没弹框直接返回 denied：浏览器已记住拒绝（Chrome 122+ 持久化授权），只能去站点设置重置
    return state === 'denied'
      ? '浏览器已记住拒绝，请到浏览器站点设置的文件编辑权限里重置'
      : `授权返回 ${state}`
  } catch (e) {
    const de = e as DOMException
    console.warn('[file-source] requestPermission 被拒：', de?.name, de?.message)
    // SecurityError = 缺 transient activation（没有用户手势或手势已过期）
    return de?.name === 'SecurityError'
      ? '缺少用户手势'
      : `${de?.name || 'Error'}: ${de?.message || e}`
  }
}

/** 把文本写回来源文件；句柄缺权限或环境不支持时返回 false，由调用方决定提示文案 */
export const writeSourceText = async (
  handle: FileSystemFileHandle,
  text: string
): Promise<boolean> => {
  const fsa = asFSAHandle(handle)
  if (!fsa) {
    return false
  }
  // 只查授权不主动 requestPermission：自动保存没有可靠的用户手势，弹授权框会打断输入，
  // 补授权统一走刷新按钮（有手势）
  if ((await fsa.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
    return false
  }
  const stream = await fsa.createWritable()
  await stream.write(text)
  await stream.close()
  return true
}

// 另存为的文件类型：默认存成文本文件
const TEXT_FILE_TYPES = [{ description: '文本文件', accept: { 'text/plain': ['.txt'] } }]

/**
 * 另存为：弹保存对话框（默认文本文件）写入内容，成功返回文件句柄供调用方绑成来源，
 * 之后保存和自动写回都落到这个文件。取消返回 null。
 * showSaveFilePicker 不可用的浏览器退回 Blob 下载（拿不到句柄，也返回 null）
 */
export const saveTextFile = async (
  text: string,
  suggestedName?: string
): Promise<FileSystemFileHandle | null> => {
  const picker = (
    window as unknown as {
      showSaveFilePicker?: (options?: {
        suggestedName?: string
        types?: { description?: string; accept: Record<string, string[]> }[]
      }) => Promise<FileSystemFileHandle>
    }
  ).showSaveFilePicker
  if (!picker) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = suggestedName || '未命名.txt'
    anchor.click()
    URL.revokeObjectURL(url)
    return null
  }
  let handle: FileSystemFileHandle
  try {
    handle = await picker({ suggestedName, types: TEXT_FILE_TYPES })
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') {
      return null
    }
    throw e
  }
  const stream = await handle.createWritable()
  await stream.write(text)
  await stream.close()
  return handle
}

const readAsText = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (e) => resolve((e.target?.result as string) || '')
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })

const checkSize = (file: File) => {
  if (file.size > MAX_SOURCE_SIZE) {
    message.error(`仅支持 ${Math.round((MAX_SOURCE_SIZE / 1024 / 1024) * 100) / 100}MB 以内的文件`)
    return false
  }
  return true
}

/** 文件选择器（showOpenFilePicker 不可用时退回 input[type=file]，此时拿不到写回句柄） */
export const pickTextFile = async (): Promise<
  (FileSource & { text: string; sig: string }) | null
> => {
  const showOpenFilePicker = (
    window as unknown as {
      showOpenFilePicker?: (options?: {
        types?: { description?: string; accept: Record<string, string[]> }[]
      }) => Promise<FileSystemFileHandle[]>
    }
  ).showOpenFilePicker
  let file: File
  let handle: FileSystemFileHandle | undefined
  if (showOpenFilePicker) {
    let handles: FileSystemFileHandle[]
    try {
      handles = await showOpenFilePicker({
        types: [{ description: '文本文件', accept: { '*/*': [] } }]
      })
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') {
        return null
      }
      throw e
    }
    handle = handles[0]
    file = await handle.getFile()
  } else {
    const picked = await new Promise<File | null>((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.onchange = () => resolve(input.files?.[0] ?? null)
      input.oncancel = () => resolve(null)
      input.click()
    })
    if (!picked) {
      return null
    }
    file = picked
  }
  if (!checkSize(file)) {
    return null
  }
  return { path: file.name, handle, text: await readAsText(file), sig: fileSignature(file) }
}

/** 拖拽会话里的文件条目数：dragenter/dragover/drop 各阶段都同步可读 */
export const dragFileCount = (event: DragEvent): number => {
  const items = [...(event.dataTransfer?.items || [])].filter((item) => item.kind === 'file')
  return items.length || event.dataTransfer?.files.length || 0
}

// uri-list 每行对应一个拖入条目（行序与 items 一致），VS Code 等编辑器拖出时能还原磁盘全路径
const pathsFromUriList = (data: string): (string | undefined)[] =>
  data
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      if (!line.startsWith('file://')) {
        return undefined
      }
      try {
        return decodeURIComponent(new URL(line).pathname)
      } catch {
        return undefined
      }
    })

/**
 * 拖拽事件 → 文件来源列表（1~limit 个，超过 limit 报错返回 null）。
 * getAsFileSystemHandle 必须在任何 await 前对全部条目同步调用，拖拽会话结束后
 * dataTransfer 就空了；拿不到句柄（拖拽兜底/旧浏览器）退回 File，只载入内容不写回
 */
export const readDropSources = async (
  event: DragEvent,
  limit = 2
): Promise<Array<FileSource & { text: string; sig: string }> | null> => {
  const files = event.dataTransfer?.files
  const count = dragFileCount(event)
  if (!count) {
    message.error('请拖拽有效文件')
    return null
  }
  if (count > limit) {
    message.error(limit === 1 ? '仅支持拖入单个文件' : '最多支持拖入两个文件')
    return null
  }
  // uri-list 与各条目的句柄都必须在 await 前同步读取
  const paths = pathsFromUriList(event.dataTransfer?.getData('text/uri-list') || '')
  const items = [...(event.dataTransfer?.items || [])].filter((item) => item.kind === 'file')
  const handlePromises = items.map((item) =>
    (
      item as DataTransferItem & {
        getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>
      }
    ).getAsFileSystemHandle?.call(item)
  )
  const out: Array<FileSource & { text: string; sig: string }> = []
  for (const [index, handlePromise] of handlePromises.entries()) {
    let handle: FileSystemHandle | null = null
    try {
      handle = (await handlePromise) ?? null
    } catch {
      handle = null
    }
    const file =
      handle?.kind === 'file' ? await (handle as FileSystemFileHandle).getFile() : files?.[index]
    if (!file) {
      continue
    }
    if (!checkSize(file)) {
      return null
    }
    let text: string
    try {
      text = await readAsText(file)
    } catch {
      message.error('文件读取失败，请重试')
      return null
    }
    out.push({
      path: paths[index] || file.name,
      handle: handle?.kind === 'file' ? (handle as FileSystemFileHandle) : undefined,
      text,
      sig: fileSignature(file)
    })
  }
  if (!out.length) {
    message.error('请拖拽有效文件')
    return null
  }
  return out
}

/** 按文件扩展名匹配 Monaco 注册语言的扩展清单，匹配不到返回 undefined（保持当前语言） */
export const langForFileName = (name: string): string | undefined => {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (!ext) {
    return undefined
  }
  return monaco.languages
    .getLanguages()
    .find((lang) => lang.extensions?.some((e) => e.toLowerCase() === `.${ext}`))?.id
}
