import { message } from 'ant-design-vue'
import * as monaco from 'monaco-editor/editor/editor.api'
// 语言注册表是 langForPath 的数据源，这里引一次保证注册发生在取清单之前
import '@/components/monaco/languages'
import { usedLang, type Language } from '@/components/monaco/data'

// File System Access API 的本地最小类型：lib.dom 只收录了拖拽相关部分，
// picker 和权限方法没进标准声明，直接扩全局会打架，这里用独立名字接住再断言。
// 成员以 lib 的 FileSystemFileHandle 为基准（isSameEntry 必须有才能赋给 lib 类型），
// lib 没有的权限方法留可选，lib 句柄才能存进本类型（如分栏来源回写 state）
export type FSFileHandle = {
  kind: 'file'
  name: string
  getFile(): Promise<File>
  createWritable(options?: FileSystemCreateWritableOptions): Promise<FileSystemWritableFileStream>
  isSameEntry(other: FileSystemHandle): Promise<boolean>
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}
export type FSDirHandle = {
  kind: 'directory'
  name: string
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FSFileHandle>
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FSDirHandle>
  values(): AsyncIterableIterator<FSFileHandle | FSDirHandle>
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}
type WindowWithPickers = Window & {
  showOpenFilePicker?(options?: { multiple?: boolean }): Promise<FSFileHandle[]>
  showDirectoryPicker?(options?: { mode?: 'read' | 'readwrite' }): Promise<FSDirHandle>
  showSaveFilePicker?(options?: { suggestedName?: string }): Promise<FSFileHandle>
}
const pickerWindow = () => window as WindowWithPickers
export const pickerSupported = () => 'showOpenFilePicker' in window

// 只读兜底用的隐藏 input：FSA picker 不可用（Firefox/Safari）时仍能选文件/文件夹
const pickByInput = (attrs: Record<string, string>): Promise<FileList | null> =>
  new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    Object.entries(attrs).forEach(([key, value]) => input.setAttribute(key, value))
    input.style.display = 'none'
    document.body.appendChild(input)
    input.addEventListener('change', () => {
      resolve(input.files)
      input.remove()
    })
    // 取消选择不会触发 change，点完别的焦点丢掉时把残留节点收掉
    window.addEventListener(
      'focus',
      () => setTimeout(() => !input.files?.length && input.remove()),
      { once: true }
    )
    input.click()
  })

export const pickFile = async (): Promise<{
  name: string
  handle?: FSFileHandle
  file?: File
} | null> => {
  const w = pickerWindow()
  if (w.showOpenFilePicker) {
    try {
      const [handle] = await w.showOpenFilePicker({ multiple: false })
      return { name: handle.name, handle }
    } catch (e) {
      // 用户取消会抛 AbortError，静默返回；其它异常落回 input 兜底
      if ((e as DOMException)?.name === 'AbortError') {
        return null
      }
    }
  }
  const files = await pickByInput({})
  const file = files?.[0]
  return file ? { name: file.name, file } : null
}

export const pickFolder = async (): Promise<{
  name: string
  handle?: FSDirHandle
  files?: File[]
} | null> => {
  const w = pickerWindow()
  if (w.showDirectoryPicker) {
    try {
      const handle = await w.showDirectoryPicker({ mode: 'readwrite' })
      return { name: handle.name, handle }
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') {
        return null
      }
    }
  }
  const files = await pickByInput({ webkitdirectory: '' })
  if (files?.length) {
    const list = Array.from(files)
    return { name: rootNameOf(list[0]), files: list }
  }
  return null
}

// 合并结果的目标：文件用保存选择器，文件夹用目录选择器（须授予写权限）
export const pickSaveTarget = async (suggestedName: string): Promise<FSFileHandle | null> => {
  const w = pickerWindow()
  if (!w.showSaveFilePicker) {
    message.warning('当前浏览器不支持选择保存位置，请在 Chrome/Edge 中使用')
    return null
  }
  try {
    return await w.showSaveFilePicker({ suggestedName })
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') {
      return null
    }
    // 调用方（pickMergeTarget）不捕获异常，非取消类错误就地提示并视为取消
    message.error(`选择保存位置失败：${(e as Error)?.message || e}`)
    return null
  }
}

export const pickTargetFolder = async (): Promise<FSDirHandle | null> => {
  const w = pickerWindow()
  if (!w.showDirectoryPicker) {
    message.warning('当前浏览器不支持选择目标文件夹，请在 Chrome/Edge 中使用')
    return null
  }
  try {
    return await w.showDirectoryPicker({ mode: 'readwrite' })
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') {
      return null
    }
    message.error(`选择目标文件夹失败：${(e as Error)?.message || e}`)
    return null
  }
}

// ---------- 目录遍历：相对路径（不含根目录名）→ 文件条目 ----------

export type FileEntry = { file: File; handle?: FSFileHandle }

// 目录递归深度上限：拖拽 entry 会跟随符号链接目录，环形链接靠深度兜底
const MAX_DIR_DEPTH = 32

export const walkDirHandle = async (
  root: FSDirHandle,
  dirs?: Set<string>
): Promise<Map<string, FileEntry>> => {
  const files = new Map<string, FileEntry>()
  const walk = async (dir: FSDirHandle, prefix: string, depth: number) => {
    if (depth > MAX_DIR_DEPTH) {
      console.warn(`[comparator] 目录嵌套超过 ${MAX_DIR_DEPTH} 层，${prefix} 下的内容已跳过`)
      return
    }
    for await (const entry of dir.values()) {
      if (entry.kind === 'file') {
        try {
          files.set(prefix + entry.name, { file: await entry.getFile(), handle: entry })
        } catch (e) {
          console.warn(`[comparator] 读取 ${prefix + entry.name} 失败，已跳过`, e)
        }
      } else {
        dirs?.add(prefix + entry.name)
        await walk(entry, `${prefix}${entry.name}/`, depth + 1)
      }
    }
  }
  await walk(root, '', 0)
  return files
}

const entryFile = (entry: FileSystemFileEntry): Promise<File> =>
  new Promise((resolve, reject) => entry.file(resolve, reject))

// 拖拽兜底（webkitGetAsEntry）：entry 只读，读不出可写句柄
export const walkDirEntry = async (
  root: FileSystemDirectoryEntry,
  dirs?: Set<string>
): Promise<Map<string, FileEntry>> => {
  const files = new Map<string, FileEntry>()
  const readAll = (dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> =>
    new Promise((resolve, reject) => {
      const reader = dir.createReader()
      const out: FileSystemEntry[] = []
      // readEntries 每次最多吐 100 条，空数组才算读完
      const step = () =>
        reader.readEntries((batch) => {
          if (!batch.length) {
            resolve(out)
            return
          }
          out.push(...batch)
          step()
        }, reject)
      step()
    })
  const walk = async (dir: FileSystemDirectoryEntry, prefix: string, depth: number) => {
    if (depth > MAX_DIR_DEPTH) {
      console.warn(`[comparator] 目录嵌套超过 ${MAX_DIR_DEPTH} 层，${prefix} 下的内容已跳过`)
      return
    }
    for (const entry of await readAll(dir)) {
      if (entry.isFile) {
        try {
          files.set(prefix + entry.name, { file: await entryFile(entry as FileSystemFileEntry) })
        } catch (e) {
          console.warn(`[comparator] 读取 ${prefix + entry.name} 失败，已跳过`, e)
        }
      } else if (entry.isDirectory) {
        dirs?.add(prefix + entry.name)
        await walk(entry as FileSystemDirectoryEntry, `${prefix}${entry.name}/`, depth + 1)
      }
    }
  }
  await walk(root, '', 0)
  return files
}

// input webkitdirectory 的 File 带 webkitRelativePath（含根目录名首段）
const rootNameOf = (file: File): string => file.webkitRelativePath?.split('/')[0] || file.name
export const walkFileList = (list: File[]): Map<string, FileEntry> => {
  const files = new Map<string, FileEntry>()
  for (const file of list) {
    const rel = file.webkitRelativePath?.split('/').slice(1).join('/') || file.name
    if (rel) {
      files.set(rel, { file })
    }
  }
  return files
}

// ---------- 拖拽读取 ----------
// 两个 getter 都必须在 drop 事件处理器同步调用，await 之后 DataTransferItem 会失效

// path 是拖入文件夹的真实绝对路径；点击选择的来源浏览器只给目录名，拿不到绝对路径，
// 该字段缺省时界面回退显示 name
export type Dropped =
  | { kind: 'file'; name: string; file: File; handle?: FSFileHandle }
  | {
  kind: 'folder'
  name: string
  path?: string
  handle?: FSDirHandle
  entry?: FileSystemDirectoryEntry
}

// 页面级拖拽覆盖层的形态：单个来源分左右、两个来源整块接收、其余不支持
export type DragPlan =
  { kind: 'single' } | { kind: 'pair' } | { kind: 'unsupported'; reason: string }

// 拖拽取得的句柄只有读权限，写回的授权框必须借用户手势弹出；拖放就是最近的一次手势，
// 在这里预授权读写（比较页编辑即保存）。用户拒绝时忽略，写回再走 ensureWritable 报错
const pregrantWrite = async (handle: FSFileHandle | FSDirHandle): Promise<void> => {
  try {
    if ((await handle.queryPermission?.({ mode: 'readwrite' })) === 'granted') {
      return
    }
    await handle.requestPermission?.({ mode: 'readwrite' })
  } catch {
    /* 无手势或被拒绝：写回时 ensureWritable 会给出明确报错 */
  }
}

export const readDropItem = async (event: DragEvent): Promise<Dropped | null> => {
  const dropped = await readDropItems(event)
  return dropped[0] ?? null
}

// 文件夹的真实绝对路径只有 Chromium 系浏览器在 OS 拖入时附带的 text/uri-list（file:// URL，
// 行序与 items 一致）兜底 text/plain；webkitGetAsEntry 的 fullPath 只是虚拟根下的 "/文件名"，
// 不是真实路径。这些数据只在 drop 事件同步段可读，必须先于任何 await 读取
const fileUrlToPath = (line: string): string | undefined => {
  if (!line.startsWith('file://')) {
    return undefined
  }
  try {
    return decodeURIComponent(new URL(line).pathname) || undefined
  } catch {
    return undefined
  }
}

const dragPathHints = (event: DragEvent): string[] => {
  const lines = (event.dataTransfer?.getData('text/uri-list') ?? '')
    .split('\n')
    .map((line) => fileUrlToPath(line.trim()))
    .filter((path): path is string => !!path)
  if (!lines.length) {
    const plain = event.dataTransfer?.getData('text/plain')?.trim() ?? ''
    if (plain.startsWith('/')) {
      lines.push(plain)
    }
  }
  return lines
}

// fullPath 仅当比 "/文件名" 多出信息时才采用（OS 拖入时恒等于 "/文件名"，留作其它环境兜底）
const entryRootPath = (
  entry: FileSystemEntry | null | undefined,
  name: string
): string | undefined => {
  const path = entry?.fullPath
  return path && path !== `/${name}` ? path : undefined
}

// 多条目读取（同时拖入两个来源时用）：所有读取都必须在 await 之前同步发起，
// 事件同步段一结束 DataTransfer 数据存储就会被释放，第二个条目的句柄/条目再调用就取不到了
export const readDropItems = async (event: DragEvent): Promise<Dropped[]> => {
  const items = [...(event.dataTransfer?.items ?? [])].filter((item) => item.kind === 'file')
  if (!items.length) {
    const files = [...(event.dataTransfer?.files ?? [])]
    return files.map((file) => ({ kind: 'file', name: file.name, file }))
  }
  const hints = dragPathHints(event)
  // 行数与条目数对不上时说明 uri-list 不是按本次拖入文件逐行给的，宁可不显示路径
  const hintFor = (index: number): string | undefined =>
    hints.length === items.length ? hints[index] : undefined
  // 同步发起每个 item 的句柄与条目读取，只 await 已捕获的 Promise；getAsFile 返回的是快照，同步可取
  const sources = items.map((item) => ({
    handlePromise: (
      item as DataTransferItem & {
        getAsFileSystemHandle?: () => Promise<FSFileHandle | FSDirHandle | null>
      }
    ).getAsFileSystemHandle?.call(item),
    entry: item.webkitGetAsEntry?.(),
    file: item.getAsFile?.()
  }))
  const out: Dropped[] = []
  for (const [index, source] of sources.entries()) {
    let handle: FSFileHandle | FSDirHandle | null = null
    if (source.handlePromise) {
      try {
        handle = await source.handlePromise
      } catch {
        handle = null
      }
    }
    if (handle?.kind === 'file') {
      await pregrantWrite(handle)
      out.push({ kind: 'file', name: handle.name, file: await handle.getFile(), handle })
      continue
    }
    if (handle?.kind === 'directory') {
      await pregrantWrite(handle)
      out.push({
        kind: 'folder',
        name: handle.name,
        path: hintFor(index) ?? entryRootPath(source.entry, handle.name),
        handle
      })
      continue
    }
    if (source.entry?.isFile) {
      try {
        out.push({
          kind: 'file',
          name: source.entry.name,
          file: await entryFile(source.entry as FileSystemFileEntry)
        })
        continue
      } catch {
        /* 落到下面的兜底 */
      }
    }
    if (source.entry?.isDirectory) {
      out.push({
        kind: 'folder',
        name: source.entry.name,
        path: hintFor(index) ?? entryRootPath(source.entry, source.entry.name),
        entry: source.entry as FileSystemDirectoryEntry
      })
      continue
    }
    if (source.file) {
      out.push({ kind: 'file', name: source.file.name, file: source.file })
    }
  }
  return out
}

// dragenter/dragover 阶段的拖入探测：只数条目、分类型，不读取内容（此时句柄不可取）。
// webkitGetAsEntry 同步可用，isDirectory 是同步属性，混拖判定不需要异步
export const inspectDrag = (event: DragEvent): DragPlan | null => {
  const items = [...(event.dataTransfer?.items ?? [])].filter((item) => item.kind === 'file')
  if (!items.length) {
    return null
  }
  const folders = items.filter((item) => item.webkitGetAsEntry?.()?.isDirectory).length
  if (items.length === 1) {
    return { kind: 'single' }
  }
  if (items.length === 2) {
    // entry 拿不到时无法分辨类型，先按两条同类处理，drop 时再做最终校验
    const known = items.filter((item) => item.webkitGetAsEntry?.()).length
    if (known === items.length && folders === 1) {
      return { kind: 'unsupported', reason: '文件和文件夹不能混合对比' }
    }
    return { kind: 'pair' }
  }
  return { kind: 'unsupported', reason: '一次最多拖入两个来源' }
}

// ---------- 内容读取与比对 ----------

// 超过该大小的文件不进编辑器（Monaco 大文件体验极差），比对仍走字节流
export const MAX_EDIT_SIZE = 16 * 1024 * 1024

/**
 * 有句柄就现取最新 File：自动写回用 createWritable 原子替换磁盘文件，
 * 走查时缓存的 File 快照会随之失效（读取抛 NotReadableError），不能再用
 */
export const freshEntryFile = async (entry: FileEntry): Promise<File> => {
  if (!entry.handle) {
    return entry.file
  }
  try {
    return await entry.handle.getFile()
  } catch {
    // 句柄读不出来（文件被删/权限回收）：退回快照，让调用方的读取错误走各自的处理
    return entry.file
  }
}

const SNIFF = 8192
export const isBinaryFile = async (file: File | undefined): Promise<boolean> => {
  if (!file || file.size === 0) {
    return false
  }
  const head = new Uint8Array(await file.slice(0, SNIFF).arrayBuffer())
  return head.includes(0)
}

const bytesEqual = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false
    }
  }
  return true
}

/** 分块比对字节，避免大文件双份 ArrayBuffer 常驻内存 */
export const filesEqual = async (a: File, b: File): Promise<boolean> => {
  if (a.size !== b.size) {
    return false
  }
  const CHUNK = 1024 * 1024
  for (let off = 0; off < a.size; off += CHUNK) {
    const end = Math.min(off + CHUNK, a.size)
    const [ua, ub] = await Promise.all([
      a.slice(off, end).arrayBuffer(),
      b.slice(off, end).arrayBuffer()
    ])
    if (!bytesEqual(new Uint8Array(ua), new Uint8Array(ub))) {
      return false
    }
  }
  return true
}

// ---------- 写回 ----------

/** 目录句柄的写授权确认：Chrome 对目录授权覆盖其下所有子句柄，批量写回前借点击手势弹一次授权框。
 返回 null=已授权，否则为失败原因 */
export const ensureDirWritePermission = async (
  handle: FSFileHandle | FSDirHandle
): Promise<string | null> => {
  if ((await handle.queryPermission?.({ mode: 'readwrite' })) === 'granted') {
    return null
  }
  try {
    const state = await handle.requestPermission?.({ mode: 'readwrite' })
    if (state === 'granted') {
      return null
    }
    return state === 'denied'
      ? '浏览器已记住拒绝，请到浏览器站点设置的文件编辑权限里重置'
      : `授权返回 ${state}`
  } catch (e) {
    const de = e as DOMException
    console.warn('[comparator] requestPermission 被拒：', de?.name, de?.message)
    return de?.name === 'SecurityError'
      ? '缺少用户手势'
      : `${de?.name || 'Error'}: ${de?.message || e}`
  }
}

/** 拖拽取得的句柄写权限是按需授予的，写之前先确认；picker 选择的已随选择授予。返回 null=已授权 */
const ensureWritable = async (handle: FSFileHandle): Promise<string | null> => {
  if ((await handle.queryPermission?.({ mode: 'readwrite' })) === 'granted') {
    return null
  }
  try {
    const state = await handle.requestPermission?.({ mode: 'readwrite' })
    if (state === 'granted') {
      return null
    }
    return state === 'denied' ? '浏览器已记住拒绝' : `授权返回 ${state}`
  } catch (e) {
    const de = e as DOMException
    console.warn('[comparator] requestPermission 被拒：', de?.name, de?.message)
    return de?.name === 'SecurityError'
      ? '缺少用户手势'
      : `${de?.name || 'Error'}: ${de?.message || e}`
  }
}

export const writeText = async (handle: FSFileHandle, text: string): Promise<void> => {
  const deny = await ensureWritable(handle)
  if (deny) {
    message.error(`无「${handle.name}」的写入权限（${deny}），未保存`)
    return
  }
  const writable = await handle.createWritable()
  try {
    await writable.write(text)
    await writable.close()
  } catch (e) {
    await writable.close().catch(() => {})
    throw e
  }
}

/** 按相对路径写文件（自动建中间目录），返回文件句柄；合并结果落到目标文件夹用 */
export const writeTextAt = async (
  root: FSDirHandle,
  relPath: string,
  text: string
): Promise<FSFileHandle> => {
  const parts = relPath.split('/')
  const fileName = parts.pop()!
  let dir = root
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create: true })
  }
  const handle = await dir.getFileHandle(fileName, { create: true })
  await writeText(handle, text)
  return handle
}

// ---------- 语言探测 ----------

let extLangMap: Map<string, Language> | undefined
const buildExtLangMap = () => {
  const map = new Map<string, Language>()
  for (const lang of monaco.languages.getLanguages()) {
    for (const ext of lang.extensions ?? []) {
      // 多个语言共用扩展名时先注册者胜（ plaintext 等宽泛注册排后即可命中具体语言）
      if (!map.has(ext)) {
        map.set(ext, lang.id)
      }
    }
  }
  return map
}

export const langForPath = (path: string): Language => {
  extLangMap ??= buildExtLangMap()
  const dot = path.lastIndexOf('.')
  if (dot < 0 || path.includes('/', dot)) {
    return usedLang('plaintext')
  }
  return extLangMap.get(path.slice(dot).toLowerCase()) ?? usedLang('plaintext')
}
