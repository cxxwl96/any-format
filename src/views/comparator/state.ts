import { reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { useSessionCache } from '@/utils/CacheData'
import {
  isBinaryFile,
  MAX_EDIT_SIZE,
  walkDirEntry,
  walkDirHandle,
  type DragPlan,
  type Dropped,
  type FSDirHandle,
  type FSFileHandle,
  type FileEntry
} from './fs'

// 对比页的共享状态：首页与各对比视图同属 Comparator 一个菜单页，模块级单例即可在视图切换间保活
export type Phase = 'home' | 'compare'
export type CompareTarget = 'file' | 'folder'
export type CompareAction = 'diff' | 'merge' | 'edit'

export type FileSlot = { kind: 'file'; name: string; content: string; handle?: FSFileHandle }
export type FolderSlot = {
  kind: 'folder'
  name: string
  /** 拖入来源的绝对路径；点击选择的来源只有目录名 */
  path?: string
  handle?: FSDirHandle
  files: Map<string, FileEntry>
  /** 扫描时见过的目录路径（不带尾斜杠）：空目录在文件清单里推导不出来，界面要单独补显 */
  dirs?: Set<string>
}
export type SideSlot = FileSlot | FolderSlot
export type SideKey = 'left' | 'right'

export const state = reactive({
  phase: 'home' as Phase,
  target: 'file' as CompareTarget,
  action: 'diff' as CompareAction,
  left: null as SideSlot | null,
  right: null as SideSlot | null,
  // 合并结果（中栏）只写用户指定的目标；不指定则只留在编辑器里
  mergeTargetFile: null as FSFileHandle | null,
  mergeTargetFolder: null as FSDirHandle | null,
  // 拖入指定合并目标时的绝对路径；点击选择的只有目录名
  mergeTargetFolderPath: null as string | null,
  // 文件合并的中栏结果缓存：返回首页再进入时恢复已解决的差异块
  fileMergedValue: ''
})

// 模式入口：首页卡片与对比视图工具栏的快捷按钮共用同一份清单（编辑排最前，它不需要对比来源）
export const COMPARE_MODES: {
  target: CompareTarget
  action: CompareAction
  label: string
  icon: string
}[] = [
  { target: 'file', action: 'edit', label: '文件编辑', icon: 'tabler:edit' },
  { target: 'file', action: 'diff', label: '文件对比', icon: 'ix:compare' },
  { target: 'file', action: 'merge', label: '文件合并', icon: 'uix-sharp:merge' },
  { target: 'folder', action: 'diff', label: '文件夹对比', icon: 'tabler:folders' },
  { target: 'folder', action: 'merge', label: '文件夹合并', icon: 'lucide:git-merge' }
]

const modeKey = (target: CompareTarget, action: CompareAction) => `${target}:${action}`
const modeOfKey = (key: unknown) =>
  COMPARE_MODES.find((mode) => modeKey(mode.target, mode.action) === key)

// 上次进入的子页面：整页刷新后直接回到同一个视图，不用从首页重进。只存模式（target:action），
// 来源是文件句柄/目录树，刷新后取不回来，视图按空来源等用户重新拖入
const lastViewCache = useSessionCache('Comparator')
const lastMode = modeOfKey(lastViewCache.load())
if (lastMode) {
  state.target = lastMode.target
  state.action = lastMode.action
  state.phase = 'compare'
}
// 进入/退回首页都即时回写：停在首页说明用户主动退出了，刷新后不该再跳回对比视图
watch(
  () => (state.phase === 'compare' ? modeKey(state.target, state.action) : ''),
  (key) => (key ? lastViewCache.cache(key) : lastViewCache.clear())
)

const resetMergeTargets = () => {
  state.mergeTargetFile = null
  state.mergeTargetFolder = null
  state.mergeTargetFolderPath = null
  state.fileMergedValue = ''
}

/** 从首页点模式按钮进入对应空视图，两侧来源靠后续拖拽/选择补齐 */
export const startCompare = (target: CompareTarget, action: CompareAction) => {
  state.target = target
  state.action = action
  state.phase = 'compare'
}

/** 对比视图工具栏快捷切换模式：换目标类型时两侧来源不通用，连同来源与合并目标一起作废 */
export const switchCompare = (target: CompareTarget, action: CompareAction) => {
  if (state.target !== target) {
    state.left = null
    state.right = null
    state.target = target
    resetMergeTargets()
  }
  state.action = action
  state.phase = 'compare'
}

/** 换了任一侧来源就意味着换了对比对象，合并目标与历史结果一并作废 */
export const setSide = (side: SideKey, slot: SideSlot) => {
  state[side] = slot
  resetMergeTargets()
  if (state.left && state.right) {
    state.phase = 'compare'
  }
}

export const clearSide = (side: SideKey) => {
  state[side] = null
  resetMergeTargets()
  state.phase = 'home'
}

export const backHome = () => {
  state.phase = 'home'
}

// ---------- 整页拖拽：首页与文件夹对比视图共用同一份拖拽计划 ----------

// 拖拽计划由 Comparator 的 dragenter 探测生成；首页整页接收，文件夹视图按栏接收
export const dragPlan = ref<DragPlan | null>(null)

/** 类型不匹配时清空两侧换目标（合并目标会随 setSide 一起作废），action 沿用当前选择 */
export const syncTargetWith = (kind: 'file' | 'folder') => {
  const target: CompareTarget = kind === 'folder' ? 'folder' : 'file'
  if (state.target !== target) {
    state.left = null
    state.right = null
    state.target = target
  }
  // 拖进来的是对比来源，沿用编辑模式的话文件会落进不读来源的编辑器，所以回落到对比
  if (state.action === 'edit') {
    state.action = 'diff'
  }
  state.phase = 'compare'
}

const fileToSlot = async (name: string, file: File, handle?: FSFileHandle) => {
  if (file.size > MAX_EDIT_SIZE) {
    message.error(
      `「${name}」超过 ${Math.round(MAX_EDIT_SIZE / 1024 / 1024)}MB，暂不支持载入编辑器`
    )
    return null
  }
  if (await isBinaryFile(file)) {
    message.error(`「${name}」是二进制文件，不支持文本对比`)
    return null
  }
  return { kind: 'file', name, content: await file.text(), handle } as FileSlot
}

/** 拖入来源转成对应侧的槽位：文件夹递归读取清单，文件校验大小与二进制 */
export const droppedToSlot = async (dropped: Dropped): Promise<SideSlot | null> => {
  if (dropped.kind === 'folder') {
    const dirs = new Set<string>()
    const files = dropped.handle
      ? await walkDirHandle(dropped.handle, dirs)
      : dropped.entry
        ? await walkDirEntry(dropped.entry, dirs)
        : new Map<string, FileEntry>()
    return {
      kind: 'folder',
      name: dropped.name,
      path: dropped.path,
      handle: dropped.handle,
      files,
      dirs
    }
  }
  return fileToSlot(dropped.name, dropped.file, dropped.handle)
}
