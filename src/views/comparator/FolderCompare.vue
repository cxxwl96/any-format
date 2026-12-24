<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { MonacoEditor } from '@/components/monaco'
import type { Mode, PaneKey } from '@/components/monaco/data'
import { ensureWritePermission } from '@/components/monaco/fileSource'
import type { FileSource } from '@/components/monaco/fileSource'
import { Icon } from '@/components/icon'
import ActionLink from '@/components/ActionLink.vue'
import {
  dragPlan,
  droppedToSlot,
  setSide,
  state,
  syncTargetWith,
  type FolderSlot,
  type SideKey
} from './state'
import {
  ensureDirWritePermission,
  filesEqual,
  isBinaryFile,
  langForPath,
  MAX_EDIT_SIZE,
  pickFolder,
  pickTargetFolder,
  readDropItems,
  walkDirHandle,
  walkFileList,
  writeTextAt,
  freshEntryFile,
  type FileEntry,
  type FSDirHandle
} from './fs'
import CompareNavBar from './CompareNavBar.vue'

const mode = computed<Mode>(() => (state.action === 'merge' ? 'merge' : 'diff'))
const isMerge = computed(() => state.action === 'merge')
const leftFolder = computed(() =>
  state.left?.kind === 'folder' ? (state.left as FolderSlot) : null
)
const rightFolder = computed(() =>
  state.right?.kind === 'folder' ? (state.right as FolderSlot) : null
)

// ---------- 比对结果 ----------

type Status = 'same' | 'diff' | 'left' | 'right'
// color 同时用于状态图标和文件名文字；“相同”保持默认文字色，右侧新增沿用原“相同”的成功绿
const STATUS_META: Record<Status, { label: string; icon: string; color: string }> = {
  same: { label: '相同', icon: 'boxicons:equal', color: 'var(--af-text)' },
  diff: { label: '差异', icon: 'boxicons:not-equal', color: 'var(--af-warning)' },
  left: { label: '左侧新增', icon: 'material-symbols:arrow-right-alt', color: 'var(--af-primary)' },
  right: { label: '右侧新增', icon: 'material-symbols:arrow-left-alt', color: 'var(--af-success)' }
}
// a-tree 的 title 插槽 dataRef 是 any，直接索引 STATUS_META 会报 noImplicitAny，统一走这里
const statusMeta = (status?: Status) => (status ? STATUS_META[status] : undefined)
const statusIcon = (status?: Status) => statusMeta(status)?.icon || ''
const statusColor = (status?: Status) => statusMeta(status)?.color || ''

type Row = {
  path: string
  name: string
  status: Status
  left?: FileEntry
  right?: FileEntry
  binary: boolean
  oversize: boolean
}

const rows = ref<Row[]>([])
const loading = ref(false)
// 比对代次：只有最新一次 runCompare 允许提交结果，旧扫描（期间换了来源/再次刷新）直接丢弃
let compareSeq = 0
const selectedPath = ref('')
const selectedRow = computed(
  () => rows.value.find((row) => row.path === selectedPath.value) || null
)
const counts = computed(() => {
  const init: Record<Status, number> = { same: 0, diff: 0, left: 0, right: 0 }
  rows.value.forEach((row) => (init[row.status] += 1))
  return init
})

const runCompare = async () => {
  const left = leftFolder.value
  const right = rightFolder.value
  if (!left || !right) {
    return
  }
  // 扫描期间可能切换来源或再次刷新，只有最新一次比对才允许写结果
  const seq = ++compareSeq
  loading.value = true
  try {
    const paths = [...new Set([...left.files.keys(), ...right.files.keys()])].sort((a, b) =>
      a.localeCompare(b)
    )
    const out: Row[] = []
    for (const path of paths) {
      const le = left.files.get(path)
      const re = right.files.get(path)
      const status: Status =
        le && re ? ((await filesEqual(le.file, re.file)) ? 'same' : 'diff') : le ? 'left' : 'right'
      const file = le?.file ?? re?.file
      out.push({
        path,
        name: path.slice(path.lastIndexOf('/') + 1),
        status,
        left: le,
        right: re,
        binary: false,
        oversize: !!file && file.size > MAX_EDIT_SIZE
      })
    }
    if (seq !== compareSeq) {
      return
    }
    rows.value = out
    if (selectedPath.value && !rows.value.some((row) => row.path === selectedPath.value)) {
      selectedPath.value = ''
    }
    await applySelection()
  } finally {
    if (seq === compareSeq) {
      loading.value = false
    }
  }
}

// 两侧齐了才比对；留在视图内换来源（整页拖拽直接替换）时先清缓存再重比，
// 避免上个文件夹的编辑缓存按同名路径串进新文件夹
watch([leftFolder, rightFolder], ([left, right]) => {
  if (left && right) {
    fileStates.clear()
    selectedPath.value = ''
    runCompare()
  }
})

onMounted(() => {
  runCompare()
})

// ---------- 展示过滤与视图切换 ----------

const viewMode = ref<'tree' | 'flat'>('tree')
// 悬停同步：记录当前悬停的文件路径，其他栏的同名行（含占位行）跟着亮起
const hoverPath = ref('')
const filters = reactive<Record<Status, boolean>>({
  left: true,
  diff: true,
  same: true,
  right: true
})
const filterItems: { key: Status; label: string }[] = [
  { key: 'left', label: '左侧新增' },
  { key: 'diff', label: '差异' },
  { key: 'same', label: '相同' },
  { key: 'right', label: '右侧新增' }
]

// ---------- 顶部栏：左侧栏 + 右侧栏（合并模式多一个合并目标中栏） ----------

// 每栏展示的条目：路径 + 状态图标；树形与列表两种视图共用
type ColumnItem = {
  path: string
  name: string
  icon: string
  color: string
  /** 比对状态：有结果的文件才有；名字文字按 color 着色要靠它区分“仅图标灰”的普通文件 */
  status?: Status
  /** 空目录条目：没有文件参与比对，树形按目录节点渲染，列表行不可选中 */
  isDir?: boolean
  /** 路径对齐占位项：本栏没有该文件，渲染成斜纹占位行 */
  placeholder?: boolean
}
type ColumnKey = 'left' | 'middle' | 'right'

// 空目录清单：排除掉已被文件路径隐含的目录（有文件的目录由 buildTree 从路径推导）
const emptyDirs = (slot: FolderSlot | null): Set<string> => {
  const out = new Set<string>()
  if (!slot?.dirs?.size) {
    return out
  }
  const implied = new Set<string>()
  for (const p of slot.files.keys()) {
    for (let i = p.indexOf('/'); i !== -1; i = p.indexOf('/', i + 1)) {
      implied.add(p.slice(0, i))
    }
  }
  for (const d of slot.dirs) {
    if (!implied.has(d)) {
      out.add(d)
    }
  }
  return out
}

// 本栏真实存在的目录全集（文件路径隐含的 + 扫描收集的）：判断空目录在别栏是否存在用
const realDirs = (slot: FolderSlot | null): Set<string> => {
  const out = new Set<string>()
  if (!slot) {
    return out
  }
  for (const p of slot.files.keys()) {
    for (let i = p.indexOf('/'); i !== -1; i = p.indexOf('/', i + 1)) {
      out.add(p.slice(0, i))
    }
  }
  slot.dirs?.forEach((d) => out.add(d))
  return out
}

// 条目直接取自对应侧的文件清单：拖入后立即显示目录，不必等两侧齐了再比对；
// 有比对结果的路径按状态着色并参与过滤，没有结果的（比对进行中）先按普通文件展示
const columnItems = (side: SideKey): ColumnItem[] => {
  const slot = side === 'left' ? leftFolder.value : rightFolder.value
  if (!slot) {
    return []
  }
  const rowMap = new Map(rows.value.map((row) => [row.path, row]))
  const out: ColumnItem[] = []
  for (const path of [...slot.files.keys()].sort((a, b) => a.localeCompare(b))) {
    const row = rowMap.get(path)
    if (!row) {
      out.push({
        path,
        name: path.slice(path.lastIndexOf('/') + 1),
        icon: 'tabler:file',
        color: 'var(--af-text-secondary)'
      })
      continue
    }
    if (!filters[row.status]) {
      continue
    }
    out.push({
      path,
      name: row.name,
      icon: STATUS_META[row.status].icon,
      color: STATUS_META[row.status].color,
      status: row.status
    })
  }
  // 空目录不参与文件比对，按目录归属定状态：别栏也有这个目录算相同，仅本栏算单侧新增
  const otherDirs = realDirs(side === 'left' ? rightFolder.value : leftFolder.value)
  for (const dir of emptyDirs(slot)) {
    const status: Status = otherDirs.has(dir) ? 'same' : side === 'left' ? 'left' : 'right'
    out.push({
      path: dir,
      name: dir.slice(dir.lastIndexOf('/') + 1),
      icon: STATUS_META[status].icon,
      color: STATUS_META[status].color,
      status,
      isDir: true
    })
  }
  return out
}
const leftItems = computed(() => columnItems('left'))
const rightItems = computed(() => columnItems('right'))

// 合并目标文件夹的内容清单：设置目标时读取；轮询发现目标变化（合并写回/外部修改）时重读
const targetFiles = ref<Map<string, FileEntry>>(new Map())
const walkTarget = async () => {
  const handle = state.mergeTargetFolder
  if (!handle) {
    targetFiles.value = new Map()
    return
  }
  try {
    targetFiles.value = await walkDirHandle(handle)
  } catch (e) {
    console.warn('[comparator] 读取合并目标文件夹失败', e)
    targetFiles.value = new Map()
  }
}
watch(() => state.mergeTargetFolder, walkTarget, { immediate: true })
const targetItems = computed<ColumnItem[]>(() =>
  [...targetFiles.value.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map((path) => ({
      path,
      name: path.slice(path.lastIndexOf('/') + 1),
      icon: 'tabler:file',
      color: 'var(--af-text-secondary)'
    }))
)

// 三栏按路径对齐（与 Monaco 缺侧占位一致）：可见路径取并集，任一栏缺少的文件位置
// 渲染斜纹占位行，各栏行数与行高完全一致，滚动高度天然相等、滚动条可逐行对齐
const unionPaths = computed(() => {
  const paths = new Set<string>()
  for (const items of [leftItems.value, targetItems.value, rightItems.value]) {
    for (const item of items) {
      paths.add(item.path)
    }
  }
  return [...paths].sort((a, b) => a.localeCompare(b))
})

// 两侧空目录的并集：某栏没有的目录也要按目录节点占位，三栏的目录/文件排序才一致
const dirUnion = computed(() => {
  const out = new Set<string>()
  for (const slot of [leftFolder.value, rightFolder.value]) {
    for (const dir of emptyDirs(slot)) {
      out.add(dir)
    }
  }
  return out
})

const alignItems = (items: ColumnItem[]): ColumnItem[] => {
  const map = new Map(items.map((item) => [item.path, item]))
  return unionPaths.value.map(
    (path) =>
      map.get(path) ?? {
        path,
        // 占位文件也取真实文件名：buildTree 按名排序，空名会把占位行挤到同层最前，破坏三栏逐行对齐
        name: path.slice(path.lastIndexOf('/') + 1),
        icon: '',
        color: '',
        // 占位目录也要按目录节点建树，否则一栏是目录一栏是叶子，目录优先排序会让三栏行序错位
        isDir: dirUnion.value.has(path),
        placeholder: true
      }
  )
}

const columns = computed(() => {
  const mk = (
    key: ColumnKey,
    items: ColumnItem[],
    root: { name: string; path?: string; total: number } | null,
    placeholder: string
  ) => ({
    key,
    items,
    tree: buildTree(items),
    // 有全路径（拖入来源）显示全路径，点击选择的只有目录名
    rootName: root?.path || root?.name || '',
    total: root?.total ?? 0,
    placeholder
  })
  const left = leftFolder.value
  const right = rightFolder.value
  const cols = [
    mk(
      'left',
      alignItems(leftItems.value),
      left ? { name: left.name, path: left.path, total: left.files.size } : null,
      left ? '' : '拖入左侧文件夹'
    )
  ]
  if (isMerge.value) {
    const target = state.mergeTargetFolder
    cols.push(
      mk(
        'middle',
        alignItems(targetItems.value),
        target
          ? {
            name: target.name,
            path: state.mergeTargetFolderPath ?? undefined,
            total: targetFiles.value.size
          }
          : null,
        // 左右来源都选了才显示中栏列头；未指定目标时空态块带「指定合并目标文件夹」按钮
        left && right ? (target ? '' : '尚未指定合并目标') : '或拖入合并目标文件夹'
      )
    )
  }
  cols.push(
    mk(
      'right',
      alignItems(rightItems.value),
      right ? { name: right.name, path: right.path, total: right.files.size } : null,
      right ? '' : '拖入右侧文件夹'
    )
  )
  return cols
})

// ---------- 树形视图 ----------

type TreeNode = {
  key: string
  name: string
  isLeaf: boolean
  children: TreeNode[]
  selectable?: boolean
  dir: boolean
  path: string
  icon: string
  color: string
  /** 文件：自身状态；目录：后代文件聚合出的状态（无后代状态时缺省，不显示角标） */
  status?: Status
  placeholder?: boolean
}

// 目录聚合：有差异、或两侧各有新增文件 → 差异；只有一侧新增 → 对应箭头；全部相同 → 相同
const foldStatus = (set: Set<Status>): Status => {
  if (set.has('diff') || (set.has('left') && set.has('right'))) {
    return 'diff'
  }
  if (set.has('left')) {
    return 'left'
  }
  if (set.has('right')) {
    return 'right'
  }
  return 'same'
}

// 目录节点没有自身状态，统一用文件夹图标，状态角标由后代文件聚合；文件节点带各自状态图标
const buildTree = (items: ColumnItem[]): TreeNode[] => {
  const rootChildren: TreeNode[] = []
  const dirNodes = new Map<string, TreeNode>()
  const ensureDir = (dirPath: string): TreeNode[] => {
    if (!dirPath) {
      return rootChildren
    }
    let node = dirNodes.get(dirPath)
    if (!node) {
      // lastIndexOf 为 -1 时 slice(0, -1) 会误砍末字符，必须显式兜底
      const slash = dirPath.lastIndexOf('/')
      const parent = slash === -1 ? '' : dirPath.slice(0, slash)
      const name = slash === -1 ? dirPath : dirPath.slice(slash + 1)
      const created: TreeNode = {
        key: `dir:${dirPath}`,
        name,
        isLeaf: false,
        children: [],
        selectable: false,
        dir: true,
        path: dirPath,
        icon: 'tabler:folder',
        color: 'var(--af-text-secondary)'
      }
      dirNodes.set(dirPath, created)
      ensureDir(parent).push(created)
      return created.children
    }
    return node.children
  }
  for (const item of items) {
    // 空目录（含别栏占位的目录）：建出目录节点即可，没有文件要挂
    if (item.isDir) {
      ensureDir(item.path)
      const dirNode = dirNodes.get(item.path)
      if (dirNode && item.placeholder) {
        dirNode.placeholder = true
      } else if (dirNode && item.status) {
        dirNode.status = item.status
      }
      continue
    }
    const slash = item.path.lastIndexOf('/')
    ensureDir(slash === -1 ? '' : item.path.slice(0, slash)).push({
      key: item.path,
      name: item.name,
      isLeaf: true,
      children: [],
      dir: false,
      path: item.path,
      icon: item.icon,
      color: item.color,
      status: item.status,
      placeholder: item.placeholder === true
    })
  }
  // 只存在于别栏的目录（由占位文件行隐式建出）：本栏整个子树都是占位行时，
  // 目录行也渲染成占位空白，不再显示文件夹名；本栏有任何真实内容则保留目录名
  const markPlaceholderDirs = (node: TreeNode): boolean => {
    if (node.dir) {
      // 对位条目标记的占位目录（如只存在于别栏的空文件夹）直接算占位；
      // 其余无后代的目录是本栏真实存在的空目录，不算占位
      if (node.placeholder) {
        return true
      }
      const allPlaceholder = node.children.length > 0 && node.children.every(markPlaceholderDirs)
      if (allPlaceholder) {
        node.placeholder = true
      }
      return allPlaceholder
    }
    return node.placeholder === true
  }
  // 自底向上聚合：目录状态取全部后代文件的并集，构建完才能算
  const aggregateDir = (node: TreeNode): Set<Status> => {
    const set = new Set<Status>()
    if (node.dir) {
      node.children.forEach((child) => aggregateDir(child).forEach((s) => set.add(s)))
      // 空目录自带的单侧状态要传给父级聚合，否则父目录角标会漏掉它
      if (node.status) {
        set.add(node.status)
      }
      if (set.size) {
        node.status = foldStatus(set)
      }
    } else if (node.status) {
      set.add(node.status)
    }
    return set
  }
  rootChildren.forEach(markPlaceholderDirs)
  rootChildren.forEach(aggregateDir)
  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name.localeCompare(b.name)))
    nodes.forEach((node) => sortNodes(node.children))
  }
  sortNodes(rootChildren)
  return rootChildren
}

const handleTreeSelect = (keys: (string | number)[]) => {
  const key = String(keys[0] ?? '')
  if (key) {
    selectedPath.value = key
  }
}

// ---------- 树形展开同步：三栏共用一份展开状态，任一栏的点击/按钮对所有栏生效 ----------

const expandedKeys = ref<string[]>([])

// 全部目录 key（dir:路径）：从三栏可见路径并集推导——占位目录也要展开，三栏结构才一致；
// 不随状态过滤变化，过滤切换不会重置展开
const allDirKeys = computed(() => {
  const keys = new Set<string>()
  for (const path of unionPaths.value) {
    const parts = path.split('/')
    for (let i = 1; i < parts.length; i++) {
      keys.add(`dir:${parts.slice(0, i).join('/')}`)
    }
  }
  return keys
})

// 来源数据变化后默认全部展开
watch(allDirKeys, (keys) => {
  expandedKeys.value = [...keys]
})

const toggleDir = (node: TreeNode) => {
  if (!node.dir) {
    return
  }
  const keys = new Set(expandedKeys.value)
  if (!keys.delete(node.key)) {
    keys.add(node.key)
  }
  expandedKeys.value = [...keys]
}

// 目录标题点击切换展开；文件标题交给 a-tree 自己的 select 处理，不能拦截冒泡
const onNodeClick = (e: MouseEvent, node: TreeNode) => {
  if (node.dir) {
    e.stopPropagation()
    toggleDir(node)
  }
}

// ---------- 上下分栏拖拽 ----------

const splitRef = ref<HTMLElement>()
const topHeight = ref(300)
const dragging = ref(false)
const startDrag = (e: PointerEvent) => {
  e.preventDefault()
  const container = splitRef.value
  if (!container) {
    return
  }
  const startY = e.clientY
  const startHeight = topHeight.value
  dragging.value = true
  const onMove = (ev: PointerEvent) => {
    const maxTop = Math.max(120, container.clientHeight - 180)
    topHeight.value = Math.min(Math.max(startHeight + ev.clientY - startY, 120), maxTop)
  }
  const onUp = () => {
    dragging.value = false
    window.removeEventListener('pointermove', onMove)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp, { once: true })
}

// ---------- 下半：选中文件的 diff/merge ----------

type FileState = { left: string; right: string; merged: string }
// 每个文件的三栏内容缓存：切换文件再切回来不丢编辑结果
const fileStates = new Map<string, FileState>()
const leftContent = ref('')
const rightContent = ref('')
const mergedContent = ref('')
const paneNotice = ref('')
const lang = computed(() => langForPath(selectedPath.value))
// 选中文件的来源交给 Monaco 来源栏：路径条/自动保存/重载正常工作，仅不提供选择与解除；
// 写回由组件的自动保存负责，本页 persistSide 只在有句柄时同步行状态、无句柄时落盘新建
const editorSources = computed(() => {
  const row = selectedRow.value
  if (!row || paneNotice.value) {
    return undefined
  }
  const out: Partial<Record<PaneKey, FileSource>> = {}
  const withRoot = (folder: FolderSlot | null) => (folder ? `${folder.name}/${row.path}` : row.path)
  if (row.left) {
    out.value = { path: withRoot(leftFolder.value), handle: row.left.handle }
  }
  if (row.right) {
    out.modified = { path: withRoot(rightFolder.value), handle: row.right.handle }
  }
  // 合并模式：中栏合并结果关联目标文件夹里的同名文件（编辑结果即编辑中栏文件，自动写回）
  const target = state.mergeTargetFolder
  const targetEntry = target ? targetFiles.value.get(row.path) : undefined
  if (target && targetEntry) {
    out.result = {
      path: `${state.mergeTargetFolderPath ?? target.name}/${row.path}`,
      handle: targetEntry.handle
    }
  }
  return Object.keys(out).length ? out : undefined
})
// 整文件接受：用一侧内容覆盖另一侧（等价于把该文件的全部差异块一次接受完），
// 内容变更走既有的 v-model 链路 → 组件自动写回 → 行状态同步
const acceptSide = (from: 'left' | 'right') => {
  if (from === 'left') {
    rightContent.value = leftContent.value
  } else {
    leftContent.value = rightContent.value
  }
}
const canAcceptSide = computed(() => {
  const row = selectedRow.value
  return !!row && !paneNotice.value && !!(row.left && row.right)
})
// applySelection 程序性回填内容时不能当成用户编辑去触发写回
let syncing = false

const clearPane = () => {
  leftContent.value = ''
  rightContent.value = ''
  mergedContent.value = ''
}

const applySelection = async () => {
  const row = selectedRow.value
  syncing = true
  try {
    if (!row) {
      clearPane()
      paneNotice.value = ''
      return
    }
    // 合并模式必须先指定合并目标：没有目标时中栏无处落盘，不进入编辑器
    if (isMerge.value && !state.mergeTargetFolder) {
      clearPane()
      paneNotice.value = '尚未指定合并目标文件夹'
      message.warning('尚未指定合并目标文件夹，请先在中栏指定合并目标')
      return
    }
    // 编辑过的文件被写回原子替换过，走查时的 File 快照已失效（NotReadableError），有句柄就现取
    if (row.left) {
      row.left = { file: await freshEntryFile(row.left), handle: row.left.handle }
    }
    if (row.right) {
      row.right = { file: await freshEntryFile(row.right), handle: row.right.handle }
    }
    if (row.oversize) {
      clearPane()
      paneNotice.value = `「${row.path}」超过 ${Math.round(MAX_EDIT_SIZE / 1024 / 1024)}MB，不载入编辑器`
      return
    }
    if (!row.binary) {
      // 任一侧是二进制都不进编辑器：一侧二进制一侧文本时渲染乱码没有意义
      row.binary = (await isBinaryFile(row.left?.file)) || (await isBinaryFile(row.right?.file))
    }
    if (selectedRow.value?.path !== row.path) {
      return
    }
    if (row.binary) {
      clearPane()
      paneNotice.value = `「${row.path}」是二进制文件，不支持文本${isMerge.value ? '合并' : '对比'}`
      return
    }
    paneNotice.value = ''
    const cached = fileStates.get(row.path)
    leftContent.value = cached ? cached.left : row.left ? await row.left.file.text() : ''
    rightContent.value = cached ? cached.right : row.right ? await row.right.file.text() : ''
    if (selectedRow.value?.path !== row.path) {
      return
    }
    // 合并模式：目标文件夹已有同名文件且本会话没有合并缓存时，现读磁盘内容作中栏起点，
    // 内容与左右差异结构对齐时由控制器恢复已决装饰；否则中栏先显示左栏基底，要等轮询回灌
    if (isMerge.value && !cached?.merged && state.mergeTargetFolder) {
      const targetEntry = targetFiles.value.get(row.path)
      mergedContent.value = targetEntry?.handle
        ? await targetEntry.handle
          .getFile()
          .then((file) => file.text())
          .catch(() => '')
        : ''
      if (selectedRow.value?.path !== row.path) {
        return
      }
    } else {
      mergedContent.value = cached ? cached.merged : ''
    }
    await nextTick()
  } finally {
    syncing = false
  }
}

watch(selectedPath, () => {
  applySelection()
})

// 指定/更换合并目标后重跑选中：被「尚未指定合并目标」提示拦下的文件无需换选即可进入编辑器
watch(
  () => state.mergeTargetFolder,
  () => {
    if (isMerge.value && selectedRow.value) {
      applySelection()
    }
  }
)

// ---------- 写回 ----------

const WRITE_DELAY = 600
const writeTimers = new Map<string, number>()
const scheduleWrite = (key: string, task: () => Promise<void>) => {
  const timer = writeTimers.get(key)
  if (timer) {
    clearTimeout(timer)
  }
  writeTimers.set(
    key,
    window.setTimeout(() => {
      writeTimers.delete(key)
      task().catch((e) =>
        message.error(`写回「${key.split(':')[0]}」失败：${(e as Error)?.message || e}`)
      )
    }, WRITE_DELAY)
  )
}

/** 刷新/离开页面时丢掉挂起的防抖写回：刚从磁盘重读的文件不能被旧内容覆盖 */
const clearWriteTimers = () => {
  writeTimers.forEach((timer) => clearTimeout(timer))
  writeTimers.clear()
}
onUnmounted(clearWriteTimers)

const ensureFileState = (path: string): FileState => {
  let entry = fileStates.get(path)
  if (!entry) {
    entry = { left: leftContent.value, right: rightContent.value, merged: mergedContent.value }
    fileStates.set(path, entry)
  }
  return entry
}

// 写回后的行状态：另一侧取 fileStates 的最新编辑值（没编辑过再回读磁盘）。
// 不能用全局 leftContent/rightContent——写回是防抖的，回调执行时可能已切换到别的文件
const syncRowStatus = async (row: Row, written: 'left' | 'right', value: string) => {
  if (!(row.left && row.right)) {
    return
  }
  const otherSide = written === 'left' ? 'right' : 'left'
  const cached = fileStates.get(row.path)?.[otherSide]
  const otherEntry = row[otherSide]
  const other = cached ?? (otherEntry ? await (await freshEntryFile(otherEntry)).text() : '')
  row.status = value === other ? 'same' : 'diff'
}

const persistSide = (row: Row, side: 'left' | 'right', value: string) => {
  const entry = row[side]
  const folder = side === 'left' ? leftFolder.value : rightFolder.value
  if (entry?.handle) {
    // 句柄已作为来源传给 Monaco 来源栏，自动写回由组件负责（页面再写会同句柄双写）；
    // 页面只防抖同步行状态
    scheduleWrite(`${row.path}:${side}`, async () => {
      // 防抖期间可能已换来源，句柄不再属于当前文件夹侧时丢弃这次过期同步
      const current = side === 'left' ? leftFolder.value : rightFolder.value
      if (current?.handle !== folder?.handle) {
        return
      }
      await syncRowStatus(row, side, value)
    })
    return
  }
  // 该侧文件不存在但所在文件夹可写：编辑即在对应文件夹落盘新文件
  if (!entry && folder?.handle) {
    const root = folder.handle
    scheduleWrite(`${row.path}:${side}`, async () => {
      if (!value) {
        return
      }
      const current = side === 'left' ? leftFolder.value : rightFolder.value
      if (current?.handle !== root) {
        return
      }
      // 落盘新建要求目录有写授权（getFileHandle(create) 不弹授权框）；防抖保存通常还带着输入的手势，能弹框
      const deny = await ensureDirWritePermission(root)
      if (deny) {
        message.error(`落盘「${row.path}」失败：${deny}`)
        return
      }
      const handle = await writeTextAt(root, row.path, value)
      const created: FileEntry = { file: await handle.getFile(), handle }
      row[side] = created
      folder.files.set(row.path, created)
      await syncRowStatus(row, side, value)
    })
  }
}

watch(leftContent, (value) => {
  if (syncing) {
    return
  }
  const row = selectedRow.value
  if (!row || paneNotice.value) {
    return
  }
  ensureFileState(row.path).left = value
  persistSide(row, 'left', value)
})

watch(rightContent, (value) => {
  if (syncing) {
    return
  }
  const row = selectedRow.value
  if (!row || paneNotice.value) {
    return
  }
  ensureFileState(row.path).right = value
  persistSide(row, 'right', value)
})

// ---------- 整文件/整目录接受按钮：类似 Monaco 差异块工具条，常驻挂在占位盒里 ----------

// 未选中文件的接受：源侧现读 → 句柄写回/落盘新建 → 编辑缓存与行状态同步
const acceptFileWrite = async (row: Row, from: 'left' | 'right') => {
  const srcEntry = row[from]
  if (!srcEntry) {
    return
  }
  const dst: 'left' | 'right' = from === 'left' ? 'right' : 'left'
  const folder = dst === 'left' ? leftFolder.value : rightFolder.value
  const dstEntry = row[dst]
  try {
    const value = await (await freshEntryFile(srcEntry)).text()
    if (dstEntry?.handle) {
      // 只读拖入的句柄缺授权：趁点击手势弹浏览器授权框，用户拒绝则放弃本次写回
      const deny = await ensureWritePermission(dstEntry.handle)
      if (deny) {
        message.warning(`「${row.path}」没有获得写权限（${deny}），已取消写回`)
        return
      }
      const writable = await dstEntry.handle.createWritable()
      await writable.write(value)
      await writable.close()
    } else if (!dstEntry && folder?.handle) {
      // 新建文件要求目标目录先有写授权：getFileHandle(create) 不会弹授权框，缺授权直接 NotAllowedError
      const deny = await ensureDirWritePermission(folder.handle)
      if (deny) {
        message.warning(`「${row.path}」的目标文件夹没有写权限（${deny}），已取消写回`)
        return
      }
      const handle = await writeTextAt(folder.handle, row.path, value)
      const created: FileEntry = { file: await handle.getFile(), handle }
      row[dst] = created
      folder.files.set(row.path, created)
    } else {
      message.warning(`「${row.path}」的目标侧是只读快照，无法写回`)
      return
    }
    // 未选中文件的编辑缓存同步覆盖，切回时旧编辑内容才不会把接受结果又冲掉
    const cached = fileStates.get(row.path)
    if (cached) {
      cached[dst] = value
    }
    await syncRowStatus(row, dst, value)
  } catch (e) {
    message.error(`接受「${row.path}」失败：${(e as Error)?.message || e}`)
  }
}

const acceptRow = async (from: 'left' | 'right', path: string) => {
  const row = rows.value.find((item) => item.path === path)
  if (!row) {
    return
  }
  if (row.oversize || row.binary) {
    message.warning(`「${row.path}」不支持文本接受`)
    return
  }
  // 正选中的文件走既有 v-model 链路：编辑器内容同步更新，写回交给自动保存/落盘逻辑
  if (selectedPath.value === path) {
    acceptSide(from)
    return
  }
  await acceptFileWrite(row, from)
  updateGutter()
}

// 批量接受（目录接受/全部接受共用，对比模式左↔右互覆语义）
const acceptBatch = async (from: 'left' | 'right', targets: Row[], label: string) => {
  const dst: 'left' | 'right' = from === 'left' ? 'right' : 'left'
  const folder = dst === 'left' ? leftFolder.value : rightFolder.value
  // 目标侧完全没有写通路（只读快照）时整批放弃，不逐个报错刷屏
  const writable = targets.filter((row) => row[dst]?.handle || (!row[dst] && folder?.handle))
  if (targets.length && !writable.length) {
    message.warning(`「${label}」的目标侧是只读快照，无法写回`)
    return
  }
  // 批量循环里没有用户手势弹不了授权框，趁这次点击对目标侧根目录预授权一次，
  // 目录授权覆盖其下所有子句柄；拒绝则整批放弃
  if (folder?.handle) {
    const deny = await ensureDirWritePermission(folder.handle)
    if (deny) {
      message.warning(`「${label}」的目标侧没有写权限（${deny}），已取消批量接受`)
      return
    }
  }
  for (const row of writable) {
    if (selectedPath.value === row.path) {
      acceptSide(from)
    } else {
      await acceptFileWrite(row, from)
    }
  }
  updateGutter()
}

// 目录接受 = 批量接受该目录下全部差异文件（正选中的文件走 v-model 链路）
const acceptDir = (from: 'left' | 'right', dirPath: string) =>
  acceptBatch(
    from,
    rows.value.filter(
      (row) =>
        row.path.startsWith(`${dirPath}/`) &&
        row.status !== 'same' &&
        row[from] &&
        !row.oversize &&
        !row.binary
    ),
    dirPath
  )

// 全部接受 = 整棵树的差异文件一次性接受
const acceptAll = (from: 'left' | 'right') =>
  acceptBatch(
    from,
    rows.value.filter((row) => row.status !== 'same' && row[from] && !row.oversize && !row.binary),
    '全部文件'
  )

// ---------- 合并模式：目录区接受 = 把源侧内容写入中栏合并目标文件夹（不动左右栏） ----------

/** 合并结果写入目标文件夹；新落盘的文件立即关联句柄并出现在中栏列表，不等轮询 */
const writeTargetFile = async (target: FSDirHandle, path: string, value: string) => {
  const handle = await writeTextAt(target, path, value)
  try {
    const file = await handle.getFile()
    targetFiles.value = new Map(targetFiles.value).set(path, { file, handle })
  } catch {
    /* 快照失败只影响即时显示，轮询会重建清单 */
  }
}

const acceptIntoTarget = async (from: 'left' | 'right', path: string) => {
  const row = rows.value.find((item) => item.path === path)
  const srcEntry = row?.[from]
  const target = state.mergeTargetFolder
  if (!srcEntry) {
    return
  }
  if (!target) {
    message.warning('尚未指定合并目标文件夹')
    return
  }
  try {
    const value = await (await freshEntryFile(srcEntry)).text()
    const existing = targetFiles.value.get(path)
    if (existing?.handle) {
      // 目标已有同名文件：走句柄写回（缺授权借点击手势弹框）
      const deny = await ensureWritePermission(existing.handle)
      if (deny) {
        message.warning(`「${path}」没有获得写权限（${deny}），已取消写回`)
        return
      }
      const writable = await existing.handle.createWritable()
      await writable.write(value)
      await writable.close()
    } else {
      // 目标没有该文件：按相对路径落盘新建（getFileHandle(create) 不弹授权框，先对目录授权）
      const deny = await ensureDirWritePermission(target)
      if (deny) {
        message.warning(`「${path}」的目标文件夹没有写权限（${deny}），已取消写回`)
        return
      }
      await writeTargetFile(target, path, value)
    }
    syncMergedFromSide(from, path, value)
  } catch (e) {
    message.error(`接受「${path}」失败：${(e as Error)?.message || e}`)
  }
}

// 页面级接受的是当前选中文件时，中栏编辑器要跟上合并结果：走控制器决策链路（装饰器/统计/
// 缓存与手动点「全部取左/右」完全一致）。只写目标文件不动编辑器的话，轮询会把中栏残留的
// 左栏为底未决态当成「本地未保存修改」拒绝回灌，中栏永远停在左栏内容
const mergeEditor = ref<InstanceType<typeof MonacoEditor>>()
const syncMergedFromSide = (from: 'left' | 'right', path: string, value: string) => {
  if (path !== selectedPath.value) {
    return
  }
  // force：已决到另一侧的块也要翻转，装饰器/统计随之一致；手动按钮走的无 force 版本不变
  mergeEditor.value?.resolveAll(from, true)
  // 纯标记（内容已等于目标侧）不产生内容事件，这里把缓存/镜像补齐；有编辑时 resolveAll 已外发同值
  mergedContent.value = value
}

// 批量把源侧文件写入合并目标（目录接受/全部接受共用）：整批先对目标目录预授权，拒绝则整批放弃
const acceptIntoTargetBatch = async (from: 'left' | 'right', targets: Row[], label: string) => {
  const target = state.mergeTargetFolder
  if (!target) {
    message.warning('尚未指定合并目标文件夹')
    return
  }
  if (!targets.length) {
    return
  }
  // 批量循环里没有用户手势弹不了授权框，趁这次点击对目标目录预授权一次；拒绝则整批放弃
  const deny = await ensureDirWritePermission(target)
  if (deny) {
    message.warning(`「${label}」的目标文件夹没有写权限（${deny}），已取消批量接受`)
    return
  }
  for (const row of targets) {
    await acceptIntoTarget(from, row.path)
  }
}

// 目录接受 = 批量把该目录下源侧文件写入合并目标（相同行也可能缺目标文件，不按状态过滤）
const acceptDirIntoTarget = (from: 'left' | 'right', dirPath: string) =>
  acceptIntoTargetBatch(
    from,
    rows.value.filter(
      (row) => row.path.startsWith(`${dirPath}/`) && row[from] && !row.oversize && !row.binary
    ),
    dirPath
  )

// 全部接受 = 整棵树的源侧文件一次性写入合并目标
const acceptAllIntoTarget = (from: 'left' | 'right') =>
  acceptIntoTargetBatch(
    from,
    rows.value.filter((row) => row[from] && !row.oversize && !row.binary),
    '全部文件'
  )

const columnsRef = ref<HTMLElement>()
const gutterRows = ref<
  {
    path: string
    top: number
    height: number
    /** 源侧有内容：左侧=接受左侧可用，右侧=接受右侧可用 */
    left: boolean
    right: boolean
    isDirRow: boolean
  }[]
>([])

// 按钮位置从左栏树节点/列表行实时量出来：行高、缩进、展开收起、过滤都影响，不自己算
const updateGutter = () => {
  const root = columnsRef.value
  const leftScroll = root?.querySelector<HTMLElement>('.fc-col-scroll[data-col="left"]')
  if (!root || !leftScroll) {
    gutterRows.value = []
    return
  }
  const scrollRect = leftScroll.getBoundingClientRect()
  // 目录的可用方向按"目录下存在该侧文件的行为"聚合：目录接受=批量接受整个子树。
  // 对比模式只聚合非相同行；合并模式接受到中栏，相同行也可能缺目标文件，按内容行聚合
  const dirAvail = new Map<string, { left: boolean; right: boolean }>()
  for (const row of rows.value) {
    if (
      isMerge.value ? row.oversize || row.binary : row.status === 'same' || !filters[row.status]
    ) {
      continue
    }
    let dirPath = row.path
    for (;;) {
      const slash = dirPath.lastIndexOf('/')
      if (slash === -1) {
        break
      }
      dirPath = dirPath.slice(0, slash)
      const avail = dirAvail.get(dirPath) ?? { left: false, right: false }
      if (row.left) {
        avail.left = true
      }
      if (row.right) {
        avail.right = true
      }
      dirAvail.set(dirPath, avail)
    }
  }
  const nodes = new Map<string, HTMLElement>()
  for (const el of root.querySelectorAll<HTMLElement>('.fc-node-name, .fc-flat-name')) {
    nodes.set(el.title, el)
  }
  const out: typeof gutterRows.value = []
  for (const [path, node] of nodes) {
    const isDirRow =
      !!node.closest('.fc-node')?.hasAttribute('data-dir') || !!node.closest('.fc-flat-row.is-dir')
    const avail = isDirRow
      ? dirAvail.get(path)
      : (() => {
        const row = rows.value.find((item) => item.path === path)
        if (!row) {
          return undefined
        }
        if (isMerge.value) {
          return row.oversize || row.binary ? undefined : { left: !!row.left, right: !!row.right }
        }
        if (row.status === 'same' || !filters[row.status]) {
          return undefined
        }
        return { left: !!row.left, right: !!row.right }
      })()
    if (!avail || (!avail.left && !avail.right)) {
      continue
    }
    const nodeRect = node.getBoundingClientRect()
    // 视口外的行不渲染按钮，滚动时重新量
    if (nodeRect.bottom < scrollRect.top || nodeRect.top > scrollRect.bottom) {
      continue
    }
    out.push({
      path,
      top: nodeRect.top - scrollRect.top,
      height: nodeRect.height,
      left: avail.left,
      right: avail.right,
      isDirRow
    })
  }
  gutterRows.value = out
}

watch([rows, expandedKeys, viewMode, filters, isMerge, topHeight], () => {
  nextTick(updateGutter)
})

let gutterResize: ResizeObserver | undefined
onMounted(() => {
  gutterResize = new ResizeObserver(updateGutter)
  if (columnsRef.value) {
    gutterResize.observe(columnsRef.value)
  }
})
onUnmounted(() => gutterResize?.disconnect())

// 中栏结果写进用户指定的目标文件夹（按相对路径建目录）。
// 中栏挖空起步，非空即说明用户做过合并决策或手动编辑——全部取左的结果与左侧一致也要落盘
watch(mergedContent, (value) => {
  if (syncing) {
    return
  }
  const row = selectedRow.value
  if (!row || paneNotice.value) {
    return
  }
  ensureFileState(row.path).merged = value
  const target = state.mergeTargetFolder
  if (!target || !value) {
    return
  }
  // 目标文件已作为 result 栏来源交给 Monaco 自动写回，页面再写会同句柄双写；
  // 页面只负责目标还没有这个文件时的落盘新建（建完即关联句柄，之后的写回归组件）
  if (targetFiles.value.get(row.path)?.handle) {
    return
  }
  scheduleWrite(`${row.path}:merged`, async () => {
    // 防抖期间目标可能被清除或更换，过期写回直接丢弃
    if (state.mergeTargetFolder !== target) {
      return
    }
    await writeTargetFile(target, row.path, value)
  })
})

/** 设置合并目标文件夹，已编辑过合并结果的文件立即按相对路径补写一次（与 FileCompare 的回填一致） */
const applyMergeTarget = async (handle: FSDirHandle, path?: string) => {
  state.mergeTargetFolder = handle
  state.mergeTargetFolderPath = path ?? null
  message.success(`合并结果将按原相对路径写入「${path ?? handle.name}」`)
  for (const [path, entry] of fileStates) {
    if (!entry.merged) {
      continue
    }
    scheduleWrite(`${path}:merged`, async () => {
      if (state.mergeTargetFolder !== handle) {
        return
      }
      await writeTargetFile(handle, path, entry.merged)
    })
  }
}

const pickMergeTarget = async () => {
  const handle = await pickTargetFolder()
  if (handle) {
    await applyMergeTarget(handle)
  }
}

/** 左右栏空态的「选择文件夹」入口：与拖入等价的系统文件夹选择器 */
const pickSideFolder = async (side: ColumnKey) => {
  if (side === 'middle') {
    return
  }
  const picked = await pickFolder()
  if (!picked) {
    return
  }
  const dirs = new Set<string>()
  const slot: FolderSlot = {
    kind: 'folder',
    name: picked.name,
    handle: picked.handle,
    files: picked.handle
      ? await walkDirHandle(picked.handle, dirs)
      : walkFileList(picked.files ?? []),
    dirs
  }
  setSide(side, slot)
}

// 列头的「重新选择文件夹」入口：中栏重选合并目标，左右栏重选来源
const repickColumn = (side: ColumnKey) => {
  if (side === 'middle') {
    pickMergeTarget()
    return
  }
  pickSideFolder(side)
}

// 列头入口文案：中栏按是否已指定合并目标区分"指定/重新指定"
const colHeadTip = (key: ColumnKey) =>
  key === 'middle'
    ? state.mergeTargetFolder
      ? '重新指定合并目标文件夹'
      : '指定合并目标文件夹'
    : '重新选择文件夹'

// ---------- 刷新 ----------

const refreshable = computed(() => !!leftFolder.value?.handle && !!rightFolder.value?.handle)
const handleRefresh = async () => {
  if (!refreshable.value) {
    message.warning('当前来源是只读快照（拖拽兜底或旧浏览器），无法刷新，请重新拖入')
    return
  }
  loading.value = true
  try {
    const left = leftFolder.value!
    const right = rightFolder.value!
    const leftDirs = new Set<string>()
    const rightDirs = new Set<string>()
    left.files = await walkDirHandle(left.handle!, leftDirs)
    left.dirs = leftDirs
    right.files = await walkDirHandle(right.handle!, rightDirs)
    right.dirs = rightDirs
    fileStates.clear()
    clearWriteTimers()
    await walkTarget()
    await runCompare()
  } catch (e) {
    // 来源文件夹被删除/移动后句柄仍在，刷新重读会抛 NotFoundError
    if ((e as DOMException)?.name === 'NotFoundError') {
      message.error('文件夹已不存在，请重新选择文件夹')
    } else {
      message.error(`刷新失败：${(e as Error)?.message || e}`)
    }
  } finally {
    loading.value = false
  }
}

// ---------- 整页拖拽：单个来源按栏接收，两个来源整块放入左右，逻辑与首页一致 ----------

const topRef = ref<HTMLElement>()
const dropBusy = ref(false)
const hoverZone = ref<ColumnKey>('left')

// ---------- 实时重比对：轮询两侧目录签名，有变化自动重读重比（手动刷新按钮保留） ----------

const POLL_INTERVAL = 3000
// 签名只含路径 + 修改时间 + 大小，不读文件内容，轮询本身很便宜
const dirSig = (files: Map<string, FileEntry>, dirs?: Set<string>) => {
  const parts: string[] = []
  for (const [path, entry] of files) {
    parts.push(`${path}:${entry.file.lastModified}:${entry.file.size}`)
  }
  dirs?.forEach((d) => parts.push(`dir:${d}`))
  return parts.sort().join('\n')
}

let lastPollSig = ''
const pollChanges = async () => {
  // 比对/拖拽进行中不插手；轮询失败（句柄失效、文件夹被删）静默跳过，手动刷新会给明确报错
  if (!refreshable.value || loading.value || dropBusy.value) {
    return
  }
  const left = leftFolder.value!
  const right = rightFolder.value!
  try {
    const leftDirs = new Set<string>()
    const rightDirs = new Set<string>()
    const leftFiles = await walkDirHandle(left.handle!, leftDirs)
    const rightFiles = await walkDirHandle(right.handle!, rightDirs)
    // 合并目标也纳入签名：目标侧变化（合并写回、外部修改）同样要刷新中栏列表
    const target = state.mergeTargetFolder
    const targetDirs = new Set<string>()
    const walkedTarget = target ? await walkDirHandle(target, targetDirs) : null
    const sig = [
      dirSig(leftFiles, leftDirs),
      dirSig(rightFiles, rightDirs),
      walkedTarget ? dirSig(walkedTarget, targetDirs) : ''
    ].join('\u0000')
    if (sig === lastPollSig) {
      return
    }
    lastPollSig = sig
    left.files = leftFiles
    left.dirs = leftDirs
    right.files = rightFiles
    right.dirs = rightDirs
    if (target) {
      targetFiles.value = walkedTarget ?? new Map()
    } else {
      await walkTarget()
    }
    await runCompare()
  } catch {
    /* 静默跳过 */
  }
}

let pollTimer: number | undefined
onMounted(() => {
  pollTimer = window.setInterval(pollChanges, POLL_INTERVAL)
})
onUnmounted(() => window.clearInterval(pollTimer))

// 落点换算成栏：按 fc-top 宽度均分（合并模式三等分，对比模式二等分）。
// 栏名数组必须与等分数一致：对比模式只有左右两栏，索引 1 对应右栏而不是中栏
const zoneFor = (clientX: number): ColumnKey => {
  const rect = topRef.value?.getBoundingClientRect()
  const zones = isMerge.value
    ? (['left', 'middle', 'right'] as const)
    : (['left', 'right'] as const)
  if (!rect || rect.width <= 0) {
    return 'left'
  }
  const index = Math.max(
    0,
    Math.min(zones.length - 1, Math.floor(((clientX - rect.left) / rect.width) * zones.length))
  )
  return zones[index]
}

const onDragOver = (e: DragEvent) => {
  if (dragPlan.value?.kind !== 'single') {
    return
  }
  e.preventDefault()
  hoverZone.value = zoneFor(e.clientX)
}

// 拖拽结束清掉悬停栏位：残留的 middle 等值在下次拖拽首帧会让覆盖层没有任何高亮
watch(dragPlan, (plan) => {
  if (!plan) {
    hoverZone.value = 'left'
  }
})

// ---------- 三栏滚动同步：路径对齐后各栏行数/行高一致，滚动高度天然相等，scrollTop 直接对齐 ----------

// 同步用差值判断而非锁存标志：程序化设置触发的 scroll 事件回环时差值≈0 自然收敛，
// 不依赖 rAF/timeout 复位（后台标签页里这些回调会被节流，锁存会永久卡死同步）
const onColumnScroll = (key: ColumnKey, e: Event) => {
  const source = e.target as HTMLElement
  topRef.value?.querySelectorAll<HTMLElement>('.fc-col-scroll').forEach((el) => {
    if (el.getAttribute('data-col') !== key && Math.abs(el.scrollTop - source.scrollTop) > 1) {
      el.scrollTop = source.scrollTop
    }
  })
  updateGutter()
}

const onDrop = async (e: DragEvent) => {
  const plan = dragPlan.value
  if (!plan) {
    return
  }
  e.preventDefault()
  e.stopPropagation()
  dragPlan.value = null
  if (plan.kind === 'unsupported') {
    message.warning(plan.reason)
    return
  }
  dropBusy.value = true
  try {
    const dropped = await readDropItems(e)
    if (plan.kind === 'single') {
      const first = dropped[0]
      if (!first) {
        message.error('未读取到有效内容')
        return
      }
      const zone = zoneFor(e.clientX)
      if (first.kind === 'file') {
        // 文件落进文件夹视图：与首页一致切换成文件对比；合并模式的中栏不收文件，就近归到左右
        let side: SideKey = zone === 'left' ? 'left' : 'right'
        if (zone === 'middle') {
          const rect = topRef.value?.getBoundingClientRect()
          side = rect && e.clientX >= rect.left + rect.width / 2 ? 'right' : 'left'
        }
        syncTargetWith('file')
        const slot = await droppedToSlot(first)
        if (slot) {
          setSide(side, slot)
        }
        return
      }
      if (zone === 'middle') {
        // 中栏接收合并目标文件夹：只读快照（无句柄）不能作为写回目标
        if (first.handle) {
          await applyMergeTarget(first.handle, first.path)
        } else {
          message.warning('该来源是只读快照，不能作为合并目标')
        }
        return
      }
      syncTargetWith('folder')
      const slot = await droppedToSlot(first)
      if (slot) {
        setSide(zone, slot)
      }
      return
    }
    // pair：两条同类才成立，依次放入左右两侧；entry 探测不了的混拖在这里兜底校验
    if (dropped.length !== 2) {
      message.error('需要同时拖入两个来源')
      return
    }
    if (dropped[0].kind !== dropped[1].kind) {
      message.warning('文件和文件夹不能混合对比')
      return
    }
    syncTargetWith(dropped[0].kind)
    const sides: SideKey[] = ['left', 'right']
    for (const [index, side] of sides.entries()) {
      const slot = await droppedToSlot(dropped[index])
      if (slot) {
        setSide(side, slot)
      }
    }
  } finally {
    dropBusy.value = false
  }
}
</script>

<template>
  <div class="folder-compare" @dragover="onDragOver" @drop="onDrop">
    <CompareNavBar />
    <a-space :size="8" style="margin-bottom: 8px">
      <a-tooltip
        :title="
          refreshable ? '重新读取两侧文件并重新比对' : '只读快照来源无法刷新，请重新拖入文件夹'
        "
      >
        <ActionLink label="刷新" :class="{ 'is-disabled': !refreshable }" @click="handleRefresh()">
          <icon icon="material-symbols:refresh" />
        </ActionLink>
      </a-tooltip>
      <a-divider type="vertical" class="divider-border-obvious" />
      <a-tooltip :title="viewMode === 'tree' ? '切换列表视图' : '切换树形视图'">
        <ActionLink
          :label="viewMode === 'tree' ? '树形视图' : '列表视图'"
          :aria-pressed="viewMode === 'tree'"
          @click="viewMode = viewMode === 'tree' ? 'flat' : 'tree'"
        >
          <icon :icon="viewMode === 'tree' ? 'material-symbols:account-tree' : 'tabler:list'" />
        </ActionLink>
      </a-tooltip>
      <template v-if="viewMode === 'tree'">
        <a-tooltip title="全部展开">
          <ActionLink label="全部展开" @click="expandedKeys = [...allDirKeys]">
            <icon icon="material-symbols:expand-all" />
          </ActionLink>
        </a-tooltip>
        <a-tooltip title="全部收缩">
          <ActionLink label="全部收缩" @click="expandedKeys = []">
            <icon icon="material-symbols:collapse-all" />
          </ActionLink>
        </a-tooltip>
      </template>
      <a-divider type="vertical" class="divider-border-obvious" />
      <a-tooltip
        v-for="item in filterItems"
        :key="item.key"
        :title="`${filters[item.key] ? '隐藏' : '显示'}${item.label}文件`"
      >
        <ActionLink
          :label="item.label"
          :aria-pressed="filters[item.key]"
          @click="filters[item.key] = !filters[item.key]"
        >
          <icon
            :icon="STATUS_META[item.key].icon"
            :color="filters[item.key] ? STATUS_META[item.key].color : undefined"
          />
          <span class="fc-filter-count">{{ counts[item.key] }}</span>
        </ActionLink>
      </a-tooltip>
      <!-- 合并模式：整棵树一次性合并到目标文件夹；对比模式：整棵树左右互覆 -->
      <template v-if="isMerge">
        <a-tooltip title="接受全部左侧差异文件">
          <ActionLink label="接受全部左侧差异文件" @click="acceptAllIntoTarget('left')">
            <icon icon="material-symbols:keyboard-double-arrow-right" />
          </ActionLink>
        </a-tooltip>
        <a-tooltip title="接受全部右侧差异文件">
          <ActionLink label="接受全部右侧差异文件" @click="acceptAllIntoTarget('right')">
            <icon icon="material-symbols:keyboard-double-arrow-left" />
          </ActionLink>
        </a-tooltip>
      </template>
      <template v-else>
        <a-tooltip title="接受全部左侧差异文件">
          <ActionLink label="接受全部左侧差异文件" @click="acceptAll('left')">
            <icon icon="material-symbols:keyboard-double-arrow-right" />
          </ActionLink>
        </a-tooltip>
        <a-tooltip title="接受全部右侧差异文件">
          <ActionLink label="接受全部右侧差异文件" @click="acceptAll('right')">
            <icon icon="material-symbols:keyboard-double-arrow-left" />
          </ActionLink>
        </a-tooltip>
      </template>
    </a-space>

    <div ref="splitRef" class="fc-split" :class="{ 'is-dragging': dragging }">
      <div ref="topRef" class="fc-top" :style="{ height: `${topHeight}px` }">
        <div ref="columnsRef" class="fc-columns">
          <template v-for="col in columns" :key="col.key">
            <div class="fc-column" :data-col="col.key">
              <div v-if="col.placeholder" class="fc-empty fc-col-empty">
                <template v-if="col.key === 'middle'">
                  <ActionLink label="指定合并目标文件夹" @click="repickColumn('middle')">
                    <icon icon="tabler:folder-plus" />
                    指定合并目标文件夹
                  </ActionLink>
                  <span class="fc-col-pick-tip">{{ col.placeholder }}</span>
                </template>
                <template v-else>
                  <ActionLink label="选择文件夹" @click="repickColumn(col.key)">
                    <icon icon="tabler:folder-plus" />
                    选择文件夹
                  </ActionLink>
                  <span class="fc-col-pick-tip"
                  >或拖入{{ col.key === 'left' ? '左' : '右' }}侧文件夹</span
                  >
                </template>
              </div>
              <template v-else>
                <div class="fc-col-head">
                  <icon icon="tabler:folder" :size="14" />
                  <span class="fc-col-root" :title="col.rootName">{{ col.rootName }}</span>
                  <span class="fc-col-head-actions">
                    <a-tooltip :title="colHeadTip(col.key)">
                      <ActionLink :label="colHeadTip(col.key)" @click="repickColumn(col.key)">
                        <icon icon="tabler:folder-plus" :size="14" />
                      </ActionLink>
                    </a-tooltip>
                  </span>
                </div>
                <div v-if="!col.total" class="fc-empty fc-col-body">
                  {{
                    col.key === 'middle' && !state.mergeTargetFolder
                      ? '尚未指定合并目标'
                      : '空文件夹'
                  }}
                </div>
                <div v-else-if="!col.items.length" class="fc-empty fc-col-body">
                  全部 {{ col.total }} 个文件已被状态过滤隐藏
                </div>
                <div
                  v-else
                  class="fc-col-scroll"
                  :data-col="col.key"
                  @scroll="onColumnScroll(col.key, $event)"
                >
                  <div class="fc-col-content">
                    <a-tree
                      v-if="viewMode === 'tree'"
                      :tree-data="col.tree"
                      :selected-keys="selectedPath ? [selectedPath] : []"
                      v-model:expanded-keys="expandedKeys"
                      block-node
                      @select="handleTreeSelect"
                    >
                      <template #title="{ dataRef }">
                        <!-- 树数据变化触发收起动画时，MotionTreeNode 会以空数据调用插槽，渲染占位行保住高度 -->
                        <span v-if="!dataRef" class="fc-node is-placeholder">&nbsp;</span>
                        <span
                          v-else-if="dataRef.placeholder"
                          class="fc-node is-placeholder"
                          :class="{ 'is-hover': dataRef.path === hoverPath }"
                          @mouseenter="hoverPath = dataRef.path"
                          @mouseleave="hoverPath = ''"
                        >&nbsp;</span
                        >
                        <span
                          v-else
                          class="fc-node"
                          :class="{ 'is-hover': dataRef.path === hoverPath }"
                          :data-dir="dataRef.dir ? 'true' : undefined"
                          @click="onNodeClick($event, dataRef)"
                          @mouseenter="hoverPath = dataRef.path"
                          @mouseleave="hoverPath = ''"
                        >
                          <icon :icon="dataRef.icon" :size="14" :color="dataRef.color" />
                          <!-- 目录差异角标紧跟文件夹图标、放在名字前面；文件夹名同样按状态色 -->
                          <icon
                            v-if="dataRef.dir && dataRef.status"
                            :icon="statusIcon(dataRef.status)"
                            :size="14"
                            :color="statusColor(dataRef.status)"
                          />
                          <span
                            class="fc-node-name"
                            :title="dataRef.path"
                            :style="
                              dataRef.status ? { color: statusColor(dataRef.status) } : undefined
                            "
                          >{{ dataRef.name }}</span
                          >
                        </span>
                      </template>
                    </a-tree>
                    <a-flex v-else vertical gap="4">
                      <template v-for="item in col.items" :key="item.path">
                        <div
                          v-if="item.placeholder"
                          class="fc-flat-row is-placeholder"
                          :class="{
                            'is-selected': item.path === selectedPath,
                            'is-hover': item.path === hoverPath
                          }"
                          @click="selectedPath = item.path"
                          @mouseenter="hoverPath = item.path"
                          @mouseleave="hoverPath = ''"
                        />
                        <div
                          v-else
                          class="fc-flat-row"
                          :class="{
                            'is-selected': item.path === selectedPath,
                            'is-dir': item.isDir,
                            'is-hover': item.path === hoverPath
                          }"
                          @click="item.isDir || (selectedPath = item.path)"
                          @mouseenter="hoverPath = item.path"
                          @mouseleave="hoverPath = ''"
                        >
                          <icon :icon="item.icon" :size="14" :color="item.color" />
                          <span
                            class="fc-flat-name"
                            :title="item.path"
                            :style="item.status ? { color: item.color } : undefined"
                          >{{ item.path }}</span
                          >
                        </div>
                      </template>
                    </a-flex>
                  </div>
                </div>
              </template>
            </div>
            <!-- 整文件/整目录接受按钮的占位盒：真实占一列宽，头部留空，按钮不与列头、树内容重叠。
                 对比模式单盒双按钮；合并模式双盒单按钮——左盒接受左侧、右盒接受右侧，都写入中栏合并目标 -->
            <div
              v-if="col.key === 'left' && (leftFolder || rightFolder)"
              class="fc-accept-col"
              aria-hidden="true"
            >
              <div class="fc-accept-head" />
              <div class="fc-accept-area">
                <div v-if="gutterRows.length" class="fc-accept-gutter">
                  <template v-if="isMerge">
                    <div
                      v-for="item in gutterRows"
                      :key="item.path"
                      v-show="item.left"
                      class="fc-accept-row"
                      :style="{ top: `${item.top + item.height / 2}px` }"
                    >
                      <a-tooltip title="把左侧内容合并到目标文件夹">
                        <button
                          class="fc-accept-btn"
                          @click="
                            item.isDirRow
                              ? acceptDirIntoTarget('left', item.path)
                              : acceptIntoTarget('left', item.path)
                          "
                        >
                          <icon icon="material-symbols:east" :size="13" />
                        </button>
                      </a-tooltip>
                    </div>
                  </template>
                  <template v-else>
                    <div
                      v-for="item in gutterRows"
                      :key="item.path"
                      class="fc-accept-row"
                      :class="{
                        'is-only-left': !item.right,
                        'is-only-right': !item.left
                      }"
                      :style="{ top: `${item.top + item.height / 2}px` }"
                    >
                      <a-tooltip v-if="item.left" title="用左侧内容覆盖右侧">
                        <button
                          class="fc-accept-btn"
                          @click="
                            item.isDirRow
                              ? acceptDir('left', item.path)
                              : acceptRow('left', item.path)
                          "
                        >
                          <icon icon="material-symbols:east" :size="13" />
                        </button>
                      </a-tooltip>
                      <a-tooltip v-if="item.right" title="用右侧内容覆盖左侧">
                        <button
                          class="fc-accept-btn"
                          @click="
                            item.isDirRow
                              ? acceptDir('right', item.path)
                              : acceptRow('right', item.path)
                          "
                        >
                          <icon icon="material-symbols:west" :size="13" />
                        </button>
                      </a-tooltip>
                    </div>
                  </template>
                </div>
              </div>
            </div>
            <div
              v-else-if="isMerge && col.key === 'middle' && (leftFolder || rightFolder)"
              class="fc-accept-col"
              aria-hidden="true"
            >
              <div class="fc-accept-head" />
              <div class="fc-accept-area">
                <div v-if="gutterRows.length" class="fc-accept-gutter">
                  <div
                    v-for="item in gutterRows"
                    :key="item.path"
                    v-show="item.right"
                    class="fc-accept-row"
                    :style="{ top: `${item.top + item.height / 2}px` }"
                  >
                    <a-tooltip title="把右侧内容合并到目标文件夹">
                      <button
                        class="fc-accept-btn"
                        @click="
                          item.isDirRow
                            ? acceptDirIntoTarget('right', item.path)
                            : acceptIntoTarget('right', item.path)
                        "
                      >
                        <icon icon="material-symbols:west" :size="13" />
                      </button>
                    </a-tooltip>
                  </div>
                </div>
              </div>
            </div>
          </template>
        </div>
        <a-spin v-if="loading" class="fc-loading" :spinning="loading" />
        <!-- 拖拽覆盖层：单个来源按栏接收（合并模式中栏为合并目标），两个来源整块放入左右 -->
        <div v-if="dragPlan" class="fc-drag-overlay" :data-kind="dragPlan.kind">
          <template v-if="dragPlan.kind === 'single'">
            <div class="drag-half" :class="{ 'is-hover': hoverZone === 'left' }">
              <icon icon="tabler:arrow-bar-to-left" :size="28" />
              <span>放到左侧</span>
            </div>
            <div v-if="isMerge" class="drag-half" :class="{ 'is-hover': hoverZone === 'middle' }">
              <icon icon="lucide:git-merge" :size="28" />
              <span>放到中间（合并目标）</span>
            </div>
            <div class="drag-half" :class="{ 'is-hover': hoverZone === 'right' }">
              <icon icon="tabler:arrow-bar-to-right" :size="28" />
              <span>放到右侧</span>
            </div>
          </template>
          <div v-else-if="dragPlan.kind === 'pair'" class="drag-full">
            <icon icon="tabler:columns-2" :size="34" />
            <span>松开同时放入左右两侧</span>
          </div>
          <div v-else class="drag-full is-unsupported">
            <icon icon="tabler:alert-triangle" :size="34" />
            <span>{{ dragPlan.reason }}</span>
          </div>
        </div>
        <div v-if="dropBusy" class="fc-drag-busy">
          <a-spin />
          <span>正在读取拖入的来源…</span>
        </div>
      </div>
      <div class="fc-divider" title="拖动调整上下高度" @pointerdown="startDrag">
        <span class="fc-divider-grip" />
      </div>
      <div class="fc-bottom">
        <div v-if="!selectedRow" class="fc-empty">
          在上方选择文件查看{{ isMerge ? '合并' : '差异' }}
        </div>
        <div v-else-if="paneNotice" class="fc-empty">{{ paneNotice }}</div>
        <div v-else class="fc-editor">
          <div class="fc-editor-head">
            <a-tag :bordered="false" class="fc-status-tag" :data-status="selectedRow.status">
              <span
                class="fc-filter-dot"
                :style="{ backgroundColor: STATUS_META[selectedRow.status].color }"
              />
              {{ STATUS_META[selectedRow.status].label }}
            </a-tag>
            <span class="fc-editor-path" :title="selectedRow.path">
              <icon
                :icon="STATUS_META[selectedRow.status].icon"
                :size="14"
                :color="STATUS_META[selectedRow.status].color"
              />
              <span
                class="fc-editor-path-name"
                :style="{ color: STATUS_META[selectedRow.status].color }"
              >
                {{ selectedRow.path }}
              </span>
            </span>
            <a-tooltip v-if="canAcceptSide" title="用左侧内容覆盖右侧">
              <ActionLink label="接受左侧" @click="acceptSide('left')">
                <icon icon="material-symbols:east" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip v-if="canAcceptSide" title="用右侧内容覆盖左侧">
              <ActionLink label="接受右侧" @click="acceptSide('right')">
                <icon icon="material-symbols:west" />
              </ActionLink>
            </a-tooltip>
          </div>
          <MonacoEditor
            ref="mergeEditor"
            v-model="leftContent"
            v-model:modified-value="rightContent"
            v-model:merged-value="mergedContent"
            :mode="mode"
            :modes="null"
            :language="lang"
            :sources="editorSources"
            :manage-sources="false"
            height="100%"
            class="any-monaco-editor"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.is-disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
/* 工具栏开关型按钮：与 MonacoEditor 工具栏同一套选中态样式 */
.folder-compare a[aria-pressed] {
  display: inline-flex;
  align-items: center;
  padding: 2px 6px;
  border-radius: 4px;
  color: var(--af-text);
}
.folder-compare a[aria-pressed='false'] {
  color: var(--af-text-secondary);
}
.folder-compare a[aria-pressed]:hover {
  background-color: var(--af-surface-hover);
}
.folder-compare a[aria-pressed='true'] {
  color: var(--af-toggle-on-text);
  background-color: var(--af-toggle-on-bg);
}
.fc-filter-count {
  font-size: 12px;
  margin-left: 2px;
}
.fc-filter-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 4px;
  vertical-align: middle;
}

/* 上下分栏：整块撑一屏，避免页面整体滚动 */
.fc-split {
  position: relative;
  display: flex;
  flex-direction: column;
  height: calc(100vh - 250px);
  min-height: 420px;
}
.fc-split.is-dragging {
  cursor: row-resize;
  user-select: none;
}
.fc-top {
  position: relative;
  min-height: 120px;
  overflow: hidden;
  border: 1px solid var(--af-border);
  border-radius: 6px;
  background-color: var(--af-bg);
}
/* 顶部栏拆成独立列：左侧/右侧各一列，合并模式中间是合并目标栏 */
.fc-columns {
  position: relative;
  display: flex;
  height: 100%;
}
.fc-column {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.fc-column + .fc-column,
.fc-accept-col + .fc-column,
.fc-column + .fc-accept-col {
  border-left: 1px solid var(--af-border);
}
/* 整文件/整目录接受按钮的占位盒：夹在左右栏之间的真实列宽，头部留空与列头对齐，
   按钮只出现在列表区里，不会浮到列头上、也不会压住树里的图标 */
.fc-accept-col {
  flex: none;
  width: 37px;
  display: flex;
  flex-direction: column;
}
.fc-accept-head {
  flex: none;
  height: 30px;
  border-bottom: 1px solid var(--af-border);
  background-color: var(--af-fill-weak);
}
.fc-accept-area {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.fc-accept-gutter {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.fc-accept-row {
  position: absolute;
  left: 50%;
  display: flex;
  justify-content: center;
  gap: 1px;
  /* 固定为双按钮宽：单按钮行靠 justify-content 对齐到双按钮行的对应槽位 */
  width: 37px;
  /* 横向居中于占位盒，纵向对齐文件行 */
  transform: translate(-50%, -50%);
  pointer-events: auto;
}
.fc-accept-row.is-only-left {
  justify-content: flex-start;
}
.fc-accept-row.is-only-right {
  justify-content: flex-end;
}
.fc-accept-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--af-border);
  border-radius: 4px;
  background-color: var(--af-glass-bg);
  color: var(--af-primary);
  cursor: pointer;
}
.fc-accept-btn:hover {
  border-color: var(--af-primary);
  background-color: var(--af-surface-hover);
}
.fc-col-empty {
  flex: 1;
}
.fc-col-pick-tip {
  margin-left: 4px;
}
/* 根文件夹头部：拖入的文件夹名始终可见，列表内容按相对路径展示在其下 */
.fc-col-head {
  flex: none;
  height: 30px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  border-bottom: 1px solid var(--af-border);
  background-color: var(--af-fill-weak);
}
.fc-col-root {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fc-col-head-actions {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
}
.fc-col-head-actions a {
  color: var(--af-text-secondary);
  padding: 0 5px;
}
.fc-col-head-actions a:hover {
  color: var(--af-primary);
}
.fc-col-body {
  flex: 1;
  min-height: 0;
}
/* 三栏共用滚动容器：路径对齐后各栏行数一致，滚动高度天然相等，scrollTop 才能逐栏对齐 */
.fc-col-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
}
/* 拖拽覆盖层：单个来源按栏高亮当前落点，两个来源整块接收 */
.fc-drag-overlay {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  gap: 12px;
  background-color: var(--af-glass-bg);
}
.drag-half {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 2px dashed var(--af-divider-strong);
  border-radius: 8px;
  color: var(--af-text-secondary);
  background-color: transparent;
}
.drag-half.is-hover {
  border-color: var(--af-primary);
  color: var(--af-primary);
  background-color: var(--af-toggle-on-bg);
}
.drag-full {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 2px dashed var(--af-primary);
  border-radius: 8px;
  color: var(--af-primary);
  background-color: var(--af-toggle-on-bg);
}
.drag-full.is-unsupported {
  border-color: var(--af-warning);
  color: var(--af-warning);
  background-color: transparent;
}
.fc-drag-busy {
  position: absolute;
  inset: 0;
  z-index: 6;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background-color: var(--af-glass-bg);
  color: var(--af-text-secondary);
}
.fc-loading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--af-glass-bg);
  z-index: 2;
}
.fc-divider {
  position: relative;
  flex: none;
  height: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: row-resize;
}
/* 贯穿整宽的细线，中间的短粗把手压在线上 */
.fc-divider::before {
  content: '';
  position: absolute;
  inset: 50% 0 auto;
  height: 1px;
  background-color: var(--af-divider);
}
.fc-divider-grip {
  position: relative;
  width: 48px;
  height: 4px;
  border-radius: 2px;
  background-color: var(--af-divider-strong);
}
.fc-divider:hover .fc-divider-grip {
  background-color: var(--af-primary);
}
.fc-bottom {
  flex: 1;
  min-height: 160px;
  display: flex;
  flex-direction: column;
}
.fc-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--af-text-secondary);
  border: 1px dashed var(--af-border);
  border-radius: 6px;
}
.fc-editor {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fc-editor-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.fc-status-tag {
  margin-inline-end: 0;
}
/* 与目录区域行样式一致：状态差异图标 + 全路径名 + 状态色 */
.fc-editor-path {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
}
.fc-editor-path-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* MonacoEditor 撑满剩余高度：编辑区行内 height:100% 依赖外层给足弹性高度。
   组件把外部 class 落在内部 .a-monaco-editor 上（inheritAttrs: false），
   写在组件标签上的选择器够不到根节点，要从 .fc-editor 用 :deep 穿透根节点和编辑区容器 */
.fc-editor :deep(.a-monaco-editor-root),
.fc-editor :deep(.a-monaco-editor-area) {
  flex: 1;
  min-height: 0;
}

/* 树节点标题：自定义 title 渲染函数产出的结构；滚动由外层 .fc-col-scroll 统一接管。
   节点占满整行，目录行名字后的空白处点击同样能切换展开 */
:deep(.fc-node) {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  width: 100%;
}
:deep(.fc-node[data-dir]) {
  cursor: pointer;
}
/* 悬停同步：任一栏悬停文件行时，其他栏的同名行（含占位行）用同一套高亮 */
:deep(.fc-node.is-hover) {
  border-radius: 4px;
  background-color: var(--af-surface-hover);
}
/* 缺文件的占位节点：斜纹占位，&nbsp; 撑起与真实行相同的行高 */
:deep(.fc-node.is-placeholder) {
  background-image: repeating-linear-gradient(-45deg, var(--af-divider) 0 1px, transparent 1px 8px);
  border-radius: 4px;
  color: transparent;
  user-select: none;
}
:deep(.fc-node-name) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 平铺列表：整行显示相对路径；固定行高保证占位行与真实行逐行对齐。
   选中/悬停的圆角高亮与树形视图的 ant-tree-node-selected 保持同一形态与颜色 */
.fc-flat {
}
.fc-flat-row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 24px;
  padding: 0 10px;
  cursor: pointer;
  /* 空目录行不可选中 */
  &.is-dir {
    cursor: default;
  }
  /* 大目录下跳过视口外行的布局与绘制，缓解平铺视图数千行的 DOM 压力 */
  content-visibility: auto;
  contain-intrinsic-size: auto 30px;
}
.fc-flat-row.is-placeholder {
  background-image: repeating-linear-gradient(-45deg, var(--af-divider) 0 1px, transparent 1px 8px);
  user-select: none;
}
.fc-flat-row:hover,
.fc-flat-row.is-hover {
  border-radius: 6px;
  background-color: var(--af-surface-hover);
}
.fc-flat-row.is-selected {
  border-radius: 6px;
  background-color: var(--af-tree-selected-bg);
}
.fc-flat-name {
  flex: 1;
  min-width: 0;
  color: var(--af-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
