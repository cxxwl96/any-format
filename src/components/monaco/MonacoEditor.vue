<script setup lang="ts">
import * as monaco from 'monaco-editor/editor/editor.api'
import './languages'
import { computed, h, nextTick, onBeforeUnmount, onMounted, type PropType, ref, watch } from 'vue'
import {
  addCursorPositionWidget,
  addEmptyHintWidget,
  bindResponsiveMinimap,
  defaultDiffOptions,
  defaultHeight,
  initMonacoEnvironment,
  isDarkTheme,
  linkifyHint,
  openLanguageMenu,
  openThemeMenu,
  replaceAllText,
  themeByDark,
  usedLang,
  warnUnknownLanguage,
  type HintPart,
  type Language,
  type Mode,
  type PaneKey,
  type Theme
} from '@/components/monaco/data'
import { handleToggleFullScreen as requestToggleFullScreen } from '@/utils/FullScreen'
import { bindDiffAccept } from '@/components/monaco/diffAccept'
import {
  bindMergeScrollSync,
  createMergeController,
  type MergeController,
  type Stats
} from '@/components/monaco/merge'
import {
  ensureReadPermission,
  ensureWritePermission,
  fileSignature,
  langForFileName,
  pickTextFile,
  queryWritePermission,
  dragFileCount,
  readDropSources,
  saveTextFile,
  writeSourceText,
  type FileSource
} from '@/components/monaco/fileSource'
import { useClipboard } from '@/utils/Clipboard'
import { StrUtil } from '@/utils/StrUtil'
import { Modal, Tooltip, message } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'
import ShortcutHelp from '@/components/monaco/ShortcutHelp.vue'
import {
  SAVE_PANE_SOURCE_EVENT,
  TOGGLE_COLUMN_SELECTION_HINT,
  TOGGLE_WORD_WRAP_HINT,
  WORD_WRAP_TOGGLE_EVENT
} from '@/components/monaco/shortcuts'
import { Icon } from '@/components/icon'
import { isDark } from '@/views/setting/appSetting'

// value 是单编辑器/合并视图左侧内容，modified 是对比右侧；result 只在合并模式存在（中栏合并结果）。
// 两侧接线一模一样，统一按 pane 处理，切换模式只是换一次挂载
type Pane = {
  key: PaneKey
  editor: monaco.editor.IStandaloneCodeEditor
  model: monaco.editor.ITextModel
}
// 组件能改的选项：单编辑器和对比两侧的公共项，加上会转发给两侧的对比项
type PaneOptions = monaco.editor.IEditorOptions &
  monaco.editor.IGlobalEditorOptions &
  monaco.editor.IDiffEditorBaseOptions

// 页面传的 class 只该落在编辑区上：根节点再吃一遍 max-height 会把标题行挤出盒子，
// 后面的内容就会盖住编辑区底部，右下角状态条点不动
defineOptions({ inheritAttrs: false })

const props = defineProps({
  modelValue: { type: String, required: false, default: '' },
  modifiedValue: { type: String, required: false, default: '' },
  mergedValue: { type: String, required: false, default: '' },
  mode: { type: String as PropType<Mode>, required: false, default: 'edit' },
  language: { type: String, required: false, default: usedLang('plaintext') },
  // 不给默认值才能分辨“页面没指定”和“页面指定了浅色”：前者跟随全局主题，后者以页面为准
  theme: {
    type: String as PropType<Theme>,
    required: false,
    default: undefined as Theme | undefined
  },
  readOnly: { type: Boolean, required: false, default: false },
  showTool: { type: Boolean, required: false, default: true },
  // 允许切换的模式（编辑器/文本对比/文本合并的分段选择器只显示列表内的项）；
  // 外部传空数组或 null 视为不可切换，选择器整个隐藏
  modes: {
    type: Array as PropType<Mode[] | null>,
    required: false,
    default: () => ['edit', 'diff', 'merge']
  },
  wordWrap: { type: Boolean, required: false, default: false },
  minimap: { type: Boolean, required: false, default: true },
  lineNumbers: { type: Boolean, required: false, default: true },
  height: { type: String || 'auto', required: false, default: 'auto' },
  placeholder: { type: String, required: false },
  // 各栏内容的磁盘文件来源：存在 handle 的栏在内容变更时自动写回磁盘（防抖）
  sources: {
    type: Object as PropType<Partial<Record<PaneKey, FileSource>>>,
    required: false,
    default: undefined
  },
  // 比较页等页面只把组件当纯编辑器用：关闭来源管理（不绑句柄、不读写 IDB 持久化，
  // 拖入/另存为只取内容不建来源），避免来源恢复覆盖页面内容、与页面自己的写回形成双写。
  // 页面仍可通过 sources 传入来源：路径条与自动保存/重载正常工作，只隐藏选择文件与解除
  manageSources: { type: Boolean, required: false, default: true },
  options: {
    type: Object as PropType<
      monaco.editor.IStandaloneEditorConstructionOptions &
      monaco.editor.IStandaloneDiffEditorConstructionOptions
    >,
    required: false
  }
})
const emits = defineEmits([
  'update:modelValue',
  'update:modifiedValue',
  'update:mergedValue',
  'update:mode',
  'update:language',
  'update:theme',
  'update:sources',
  'change',
  'mergedChange',
  'modifiedChange',
  'dblClick',
  'mergedDblClick',
  'modifiedDblClick',
  'sourceChange',
  'sourceSaved',
  'sourceSaveError'
])

const rootRef = ref<HTMLElement>()
const editorRef = ref<HTMLElement>()
const shortcutHelpRef = ref<InstanceType<typeof ShortcutHelp>>()
// 允许切换的模式：外部传空数组或 null 时为空列表；当前模式不在列表里时归一到第一个允许项。
// modes 为空只表示"不可切换"，传入的 mode（比较页固定 diff/merge）仍要尊重，只挡未知值；
// 归一也兜住旧缓存里遗留的非法 mode 值（如改名前的 'editor'）
const KNOWN_MODES: Mode[] = ['edit', 'diff', 'merge']
const allowedModes = computed<Mode[]>(() => (props.modes?.length ? props.modes : []))
const normalizeMode = (value: Mode): Mode => {
  const allowed = allowedModes.value
  if (!allowed.length) {
    return KNOWN_MODES.includes(value) ? value : 'edit'
  }
  return allowed.includes(value) ? value : allowed[0]
}
const mode = ref<Mode>(normalizeMode(props.mode))
// 状态条就地切主题时 props 不会变，本地存一份当前主题；页面没指定就跟随全局主题
const theme = ref<Theme>(props.theme ?? themeByDark(isDark.value))
const wordWrap = ref(props.wordWrap)
// 列选择和自动换行一样是编辑器选项，本地存一份喂给工具栏开关（初值跟创建选项一致）
const columnSelection = ref(Boolean(defaultDiffOptions.columnSelection))
const isFullscreen = ref(false)
const showDiff = ref(false) // 是否只显示差异
// 并排/统一只由这一个状态决定（Monaco 自己的窄度接管已关掉），窄屏默认统一对比，避免两栏各占一半宽度
const SPLIT_MIN_WIDTH = 768
const sideBySide = ref(window.innerWidth >= SPLIT_MIN_WIDTH)
// 窗口宽度只负责初次和跟随，用户手动切过一次就以手动为准，否则拖宽窗口会把他选的视图又改回去
let sideBySideByUser = false
const onWindowResize = () => {
  if (!sideBySideByUser) {
    sideBySide.value = window.innerWidth >= SPLIT_MIN_WIDTH
  }
}
const toggleSideBySide = () => {
  sideBySideByUser = true
  sideBySide.value = !sideBySide.value
}
const diffCount = ref(0) // 差异个数
const currentDiffIndex = ref(0) // 当前差异索引（从1开始）
const focusedKey = ref<PaneKey>('value') // 快捷键说明和选项转发都按当前聚焦的一侧取
const valueText = ref(props.modelValue)
const modifiedText = ref(props.modifiedValue)
const resultText = ref(props.mergedValue)

let panes: Pane[] = []
let diffHost: monaco.editor.IStandaloneDiffEditor | undefined
let mergeHost: MergeController | undefined
const mergeStats = ref<Stats>({ pending: 0, total: 0 })
const currentBlockIndex = ref(0) // 当前差异块索引（从1开始）
let lineChanges: monaco.editor.ILineChange[] = []
// 两侧状态条都要跟着刷新：语言和主题是一次改两侧的
let refreshStatusBars: (() => void)[] = []
let disposeResponsiveMinimap: (() => void) | undefined
let measureAutoHeight: (() => void) | undefined
let unbindDiffAccept: (() => void) | undefined
let unbindMergeScroll: (() => void) | undefined

// 各栏磁盘文件来源：本地存一份（选择/拖入文件后组件自己更新），页面传新对象时整体覆盖
const paneSources = ref<{ value?: FileSource; modified?: FileSource; result?: FileSource }>({})
watch(
  () => props.sources,
  (value) => {
    paneSources.value = value ? { ...value } : {}
  },
  { immediate: true }
)
// 磁盘状态基线：sig 比对外部修改，text 判断编辑器是否有未保存的本地修改（非响应式，只参与逻辑）；
// path 记录基线属于哪个来源文件——换文件后旧基线不能再用本地脏判断挡新文件的回灌
const diskSync = new Map<PaneKey, { sig: string; text: string; path?: string }>()
// 各栏句柄是否已授权（刷新页面恢复的句柄可能回到 prompt 态，需点刷新按钮补授权）
const handleGranted = ref<Partial<Record<PaneKey, boolean>>>({})
// 用户用锁图标主动暂停自动保存（应用层开关，与浏览器授权状态分开记）
const writePaused = ref<Partial<Record<PaneKey, boolean>>>({})
// 浏览器授权被拒绝过（或无手势弹不出授权框）：暂停反复弹框，锁图标重新开启时复位
const writeDenied = ref<Partial<Record<PaneKey, boolean>>>({})
// 路径条保存状态：dirty=内容与磁盘基线不一致（未保存显示一个点）；saving 区分自动写回与手动保存（显示文字提示），已保存/一致时不渲染
const paneDirty = ref<Partial<Record<PaneKey, boolean>>>({})
const paneSaving = ref<Partial<Record<PaneKey, 'auto' | 'manual'>>>({})
// 页面注入的句柄来源没经过 applyFileToPane（拖入首页读出的内容就是磁盘内容），
// 这里补建磁盘基线：当前栏内容视为已与磁盘同步，sig 留空由下次轮询用真实签名覆盖。
// 栏还没建好时不设（空文本不是有效基线），交给 mount 末尾再补
const syncSourceBaselines = () => {
  ;(Object.keys(paneSources.value) as PaneKey[]).forEach((key) => {
    const source = paneSources.value[key]
    // 页面直接传入的来源没经过 setSource，这里补查真实授权态，锁图标才不会误显示为已授权
    if (source?.handle && handleGranted.value[key] === undefined) {
      queryWritePermission(source.handle).then((granted) => {
        if (handleGranted.value[key] === undefined) {
          handleGranted.value[key] = granted
        }
      })
    }
    const pane = paneOf(key)
    if (source?.handle && pane && !diskSync.has(key)) {
      diskSync.set(key, { sig: '', text: pane.model.getValue(), path: source.path })
      paneDirty.value[key] = false
    }
  })
}
watch(
  () => props.sources,
  () => syncSourceBaselines()
)
// 保存提示最短显示时长：本地写回通常几毫秒就完成，文字一闪而过读不出来
const SAVE_STATE_MIN_MS = 600
const savingStartAt = new Map<PaneKey, number>()
const savingHideTimers = new Map<PaneKey, number>()

const setPaneSaving = (key: PaneKey, mode: 'auto' | 'manual') => {
  const hideTimer = savingHideTimers.get(key)
  if (hideTimer) {
    clearTimeout(hideTimer)
    savingHideTimers.delete(key)
  }
  savingStartAt.set(key, Date.now())
  paneSaving.value[key] = mode
}

const clearPaneSaving = (key: PaneKey) => {
  if (savingHideTimers.get(key)) {
    return
  }
  const rest = SAVE_STATE_MIN_MS - (Date.now() - (savingStartAt.get(key) ?? 0))
  if (rest <= 0) {
    paneSaving.value[key] = undefined
    return
  }
  savingHideTimers.set(
    key,
    window.setTimeout(() => {
      savingHideTimers.delete(key)
      paneSaving.value[key] = undefined
    }, rest)
  )
}

const resetPaneSaving = (key: PaneKey) => {
  const hideTimer = savingHideTimers.get(key)
  if (hideTimer) {
    clearTimeout(hideTimer)
    savingHideTimers.delete(key)
  }
  savingStartAt.delete(key)
  paneSaving.value[key] = undefined
}
// 拖拽覆盖层：dragenter/dragleave 按嵌套计数，归零或落下时收起。
// 单文件拖入时覆盖层只罩住当前悬停的分栏；对比/合并视图拖入两个文件时整块提示
const dropActive = ref(false)
const dropPaneKey = ref<PaneKey>()
const dropOverlayStyle = ref<Record<string, string>>()
// 拖入的文件条目数：dragenter 阶段同步可读，决定覆盖层形态与文案
const dropCount = ref(0)
let dragDepth = 0

const isDiff = computed(() => mode.value === 'diff')
const isMerge = computed(() => mode.value === 'merge')
const withModeTip = (title: string, icon: string) => () =>
  h(
    Tooltip,
    { title },
    {
      default: () =>
        // 负 margin + 同值 padding 把 tooltip 热区从图标扩到整个 item（antd 默认 item padding 0 11px、高 28px），图标位置不变
        h(
          'span',
          {
            style:
              'display: inline-flex; vertical-align: middle; margin: -6px -11px; padding: 6px 11px'
          },
          [h(Icon, { icon })]
        )
    }
  )
const modeOptions = computed(() =>
  (
    [
      { value: 'edit', label: withModeTip('编辑器', 'tabler:edit') },
      { value: 'diff', label: withModeTip('文本对比', 'ix:compare') },
      { value: 'merge', label: withModeTip('文本合并', 'uix-sharp:merge') }
    ] as { value: Mode; label: ReturnType<typeof withModeTip> }[]
  ).filter((option) => allowedModes.value.includes(option.value))
)
const currentDiffLabel = computed(() =>
  diffCount.value > 0 ? `${currentDiffIndex.value}/${diffCount.value}` : '0/0'
)
const currentBlockLabel = computed(() =>
  mergeStats.value.total > 0 ? `${currentBlockIndex.value}/${mergeStats.value.total}` : '0/0'
)
const hasContent = computed(() => !!(valueText.value || modifiedText.value))
const paneOf = (key: PaneKey) => panes.find((pane) => pane.key === key)
const editors = () => panes.map((pane) => pane.editor)
const getFocusedEditor = () => paneOf(focusedKey.value)?.editor
// 选项一次改两侧：差异编辑器会把选项转发给内部两个编辑器；合并模式三个编辑器都改
const applyOptions = (options: PaneOptions) => {
  if (diffHost) {
    diffHost.updateOptions(options)
  } else {
    panes.forEach((pane) => pane.editor.updateOptions(options))
  }
}
// 键位动作只把通知发到这里：翻 ref 才能同时带动工具栏开关和 updateOptions
const toggleWordWrap = () => (wordWrap.value = !wordWrap.value)

const emitContent = (key: PaneKey, value: string) => {
  if (key === 'value') {
    valueText.value = value
    emits('update:modelValue', value)
    emits('change', value)
  } else if (key === 'modified') {
    modifiedText.value = value
    emits('update:modifiedValue', value)
    emits('modifiedChange', value)
  } else {
    resultText.value = value
    emits('update:mergedValue', value)
    emits('mergedChange', value)
  }
}
// 单编辑器模式下没有右侧，先记账，切到对比再建模型
// diff 模式整体换内容：同一次换文件左右两侧的 props watch 会先后进来，攒到同一个 tick
// 合并成一次模型交换，避免连续两次 setModel 各自触发一轮全量重算
const pendingDiffSwap = new Map<PaneKey, string>()
let diffSwapTimer: number | undefined

const flushDiffSwap = () => {
  diffSwapTimer = undefined
  const originalPane = paneOf('value')
  const modifiedPane = paneOf('modified')
  if (!diffHost || !originalPane || !modifiedPane) {
    // 栏还没建好（如模式切换重建中）：保留待换内容，栏建好后由下一次 props 变更重试
    return
  }
  const targets = new Map(pendingDiffSwap)
  pendingDiffSwap.clear()
  try {
    for (const key of ['value', 'modified'] as PaneKey[]) {
      const value = targets.get(key)
      const pane = paneOf(key)
      if (!pane || value === undefined) {
        continue
      }
      if (pane.model.getValue() === value) {
        // 内容已一致也要走基线同步：换文件但两份内容恰好相同时，基线得跟到新文件
        onSwapPaneContent(key, value)
        continue
      }
      const oldModel = pane.model
      pane.model = monaco.editor.createModel(value, oldModel.getLanguageId())
      bindContentListener(pane)
      // 旧模型不能立刻 dispose：worker 可能还在对它算 diff，算到一半模型没了会以
      // "no diff result available" 形成未处理的 Promise rejection，留 3 秒让在途计算跑完
      window.setTimeout(() => oldModel.dispose(), 3000)
      onSwapPaneContent(key, value)
    }
    diffHost.setModel({ original: originalPane.model, modified: modifiedPane.model })
  } catch (e) {
    // 交换失败绝不能吞掉：内容镜像若先于交换更新，去重守卫会把后续同值交换全部挡掉，
    // 编辑器就永远停在旧内容（只能靠轮询回灌或手动重载救回）。这里以编辑器实际挂载的
    // 模型回正镜像，没换出去的目标值放回队列，下一次 props 变更自动重试
    console.error('[monaco] diff swap failed', e)
    panes.forEach((pane) => {
      const attached = pane.editor.getModel()
      if (attached) {
        pane.model = attached
      }
    })
    for (const [key, value] of targets) {
      const pane = paneOf(key)
      if (pane && pane.model.getValue() !== value) {
        pendingDiffSwap.set(key, value)
      }
    }
  }
}

// 模型换入成功后的记账：内容镜像 + 磁盘基线跟随新文件
const onSwapPaneContent = (key: PaneKey, value: string) => {
  if (key === 'value') {
    valueText.value = value
  } else if (key === 'modified') {
    modifiedText.value = value
  } else {
    resultText.value = value
  }
  const source = paneSources.value[key]
  const baseline = diskSync.get(key)
  if (source?.path !== baseline?.path) {
    // 换了来源文件：基线重置为换入内容（换入内容本来就取自磁盘），sig 留空由轮询补真值。
    // 不重置的话旧文件基线会让轮询把新文件内容误判成"本地有未保存修改"而拒绝回灌
    diskSync.set(key, { sig: '', text: value, path: source?.path })
    paneDirty.value[key] = false
    return
  }
  // props 驱动的换模型（接受左侧/右侧、缓存回填）不产生内容事件，自动保存在这里补触发；
  // 同文件换入与磁盘基线一致的内容（如重选同一文件）不用写
  if (
    source?.handle &&
    !props.readOnly &&
    !writePaused.value[key] &&
    !writeDenied.value[key] &&
    value !== baseline?.text
  ) {
    scheduleSave(key, source, value)
  }
}

// props 驱动的模型程序性写入（换文件/缓存回填）进行中：产生的 content 事件是回显，
// 不能当成用户编辑外发——换文件瞬间磁盘基线还停留在旧文件上，回显触发会把空/旧内容排定自动保存
let applyingProps = false

const setContent = (key: PaneKey, value: string) => {
  const pane = paneOf(key)
  if (pane && pane.model.getValue() !== value) {
    if (isDiff.value && diffHost && paneOf('value') && paneOf('modified')) {
      // Monaco 的 diff 编辑器在模型内容变更时会给新模型套上一次 diff 结果重建未变更区域，
      // 行数骤减（如快速切换文件）时旧行号越界抛 LineRange 校验错误，且发生在库内部无法捕获。
      // 整体换内容改为换全新模型走 setModel：diff 状态干净重置、按新内容全量重算。
      // 内容镜像延迟到 onSwapPaneContent（交换成功后）才更新，失败时不会误标"已换"
      pendingDiffSwap.set(key, value)
      if (diffSwapTimer === undefined) {
        diffSwapTimer = window.setTimeout(flushDiffSwap, 0)
      }
      return
    }
    applyingProps = true
    try {
      pane.model.setValue(value)
      if (key === 'result' && mergeHost) {
        // 外部回填的中栏内容（换文件缓存恢复/页面接受回填）登记为参照：
        // 随后左右内容变化触发的 rebuild 按中栏现文反推块决策，否则回填里已取右的块会退回未决
        mergeHost.setReference()
      }
    } finally {
      applyingProps = false
    }
  }
  if (key === 'value') {
    valueText.value = value
  } else if (key === 'modified') {
    modifiedText.value = value
  } else {
    resultText.value = value
  }
}

watch(
  () => props.modelValue,
  (value) => {
    if (value !== valueText.value) {
      setContent('value', value)
    }
  }
)
watch(
  () => props.modifiedValue,
  (value) => {
    if (value !== modifiedText.value) {
      setContent('modified', value)
    }
  }
)
watch(
  () => props.mergedValue,
  (value) => {
    if (value !== resultText.value) {
      setContent('result', value)
    }
  }
)
watch([() => props.theme, isDark], ([propTheme, dark]) => {
  theme.value = propTheme ?? themeByDark(dark)
})
// 语言绑了 v-model 就要跟着 props 走，否则页面改了 props 编辑器无感
watch(
  () => props.language,
  (value) => applyLanguage(value)
)
watch(wordWrap, (value) => {
  applyOptions({ wordWrap: value ? 'on' : 'off', diffWordWrap: value ? 'on' : 'off' })
})
watch(columnSelection, (value) => {
  applyOptions({ columnSelection: value })
})
// 主题作用于两侧：差异编辑器上改一次即可，改单个 side 的 theme 是不生效的
watch(theme, (value) => {
  applyOptions({ theme: value })
  refreshStatusBars.forEach((refresh) => refresh())
})
// 重算差异后 Monaco 会把未变更区域留成全展开态，而库只在 hideUnchangedRegions 发生 true→false 时才复位折叠状态。
// 选项本来就是 false 时再写 false 不算变更、复位不会跑，所以开启要走 true→false→true 三步（同一 tick，中间态
// 不会绘制），最终停在开启态。
function applyShowDiff() {
  const write = (enabled: boolean) => {
    diffHost?.updateOptions({
      hideUnchangedRegions: { ...defaultDiffOptions.hideUnchangedRegions, enabled }
    })
  }
  if (!showDiff.value) {
    write(false)
    return
  }
  write(true)
  write(false)
  write(true)
}
watch(showDiff, applyShowDiff)
watch(showDiff, (value) => {
  mergeHost?.setHideUnchanged(value)
})
watch(sideBySide, (value) => {
  diffHost?.updateOptions({ renderSideBySide: value })
})
watch(
  () => props.mode,
  (value) => setMode(value)
)

// 以模型为准：页面没接 update:language 时 props.language 会停在初始值
function currentLanguage(key: PaneKey): Language {
  return paneOf(key)?.model.getLanguageId() || props.language
}
// 对比模式两侧语言要一致，只改一侧会让同一份文本左右按两种语法渲染
function applyLanguage(lang: Language) {
  warnUnknownLanguage(lang)
  panes.forEach((pane) => monaco.editor.setModelLanguage(pane.model, lang))
  // 改语言不会触发 Monaco 的任何编辑器事件，状态条只能手动刷
  refreshStatusBars.forEach((refresh) => refresh())
}
// 菜单打开后焦点在搜索框里，选完要还给触发它的那一侧
function handlePickLanguage(key: PaneKey, lang: Language) {
  applyLanguage(lang)
  emits('update:language', lang)
  paneOf(key)?.editor.focus()
}
function handlePickTheme(value: Theme) {
  theme.value = value
  emits('update:theme', value)
}

// 空内容提示：粘贴写回所在侧；快捷键弹窗挂在工具栏上，隐藏工具栏时不留死链接
function buildHintLines(key: PaneKey): HintPart[][] {
  if (props.readOnly) {
    return []
  }
  const shortcuts: HintPart[] = props.showTool
    ? [
      { text: '查看' },
      { text: '快捷键', action: () => openShortcutHelp(key) },
      { text: '、选择' }
    ]
    : [{ text: '选择' }]
  return [
    linkifyHint(props.placeholder || defaultDiffOptions.placeholder || '', [
      { label: '粘贴文本', action: () => handlePaste(key) },
      { label: '选择文件', action: () => handlePickFile(key) }
    ]),
    [
      ...shortcuts,
      {
        text: '语言',
        action: (el: HTMLElement) =>
          openLanguageMenu(el, currentLanguage(key), (lang) => handlePickLanguage(key, lang))
      },
      { text: '、切换' },
      { text: '主题', action: (el: HTMLElement) => openThemeMenu(el, theme.value, handlePickTheme) }
    ]
  ]
}
const openShortcutHelp = (key: PaneKey) => {
  paneOf(key)?.editor.focus()
  shortcutHelpRef.value?.open()
}

// 差异导航：光标落在哪一段就显示第几处，落在两段之间取最近的一处
function updateCurrentDiffIndex(key: PaneKey) {
  if (lineChanges.length === 0) {
    currentDiffIndex.value = 0
    return
  }
  const position = paneOf(key)?.editor.getPosition()
  if (!position) {
    return
  }
  const line = position.lineNumber
  const startOf = (change: monaco.editor.ILineChange) =>
    key === 'modified' ? change.modifiedStartLineNumber : change.originalStartLineNumber
  const endOf = (change: monaco.editor.ILineChange) =>
    (key === 'modified' ? change.modifiedEndLineNumber : change.originalEndLineNumber) ||
    startOf(change)
  if (line < startOf(lineChanges[0])) {
    currentDiffIndex.value = 1
    return
  }
  for (let i = 0; i < lineChanges.length; i++) {
    const end = endOf(lineChanges[i])
    if (line <= end) {
      currentDiffIndex.value = i + 1
      return
    }
    const next = lineChanges[i + 1]
    if (!next) {
      currentDiffIndex.value = lineChanges.length
      return
    }
    const nextStart = startOf(next)
    if (line < nextStart) {
      currentDiffIndex.value = line - end < nextStart - line ? i + 1 : i + 2
      return
    }
  }
}

// 合并视图的差异块导航：只看中栏光标（块的行窗口都是中栏坐标）
function updateCurrentBlockIndex() {
  const position = paneOf('result')?.editor.getPosition()
  if (!position) {
    return
  }
  currentBlockIndex.value = mergeHost?.getBlockIndexAtLine(position.lineNumber) ?? 0
}

// 模型内容监听：内容变化回传页面 + 来源写回/脏标记。换模型（diff 模式整体换内容）后要重挂
function bindContentListener(pane: Pane) {
  const { key, model } = pane
  model.onDidChangeContent(() => {
    // 合并控制器重建中栏（换文件/左右编辑后恢复未决态，内容以左栏为底）是程序性写回，
    // 不能当成用户编辑外发：否则 v-model 会把重建内容带进页面缓存、自动保存会把左栏
    // 为底的内容写进目标文件（中栏文件被左栏内容覆盖的根因）。用户的决策/手动编辑不走 syncing
    if (key === 'result' && mergeHost?.isSyncing()) {
      return
    }
    // setContent 程序性回填的回显事件同样不算用户编辑：
    // 换文件瞬间基线还在旧文件上，回显触发会把空/旧内容排定自动保存写进目标文件
    if (applyingProps) {
      return
    }
    const value = model.getValue()
    emitContent(key, value)
    // 来源是磁盘文件就防抖写回；程序性回填（props 驱动）也会走这里，内容一致时写回无副作用。
    // 与磁盘基线相同（如恢复来源时的回读）不用写；被用户暂停或授权被拒过时不再排定，
    // 缺授权但没被拒过的（如拖入的只读句柄）照常排定，由自动保存申请授权弹框
    const source = paneSources.value[key]
    // 保存状态指示：有句柄的来源才谈得上与磁盘一致
    paneDirty.value[key] = !!source?.handle && value !== diskSync.get(key)?.text
    if (
      source?.handle &&
      !props.readOnly &&
      !writePaused.value[key] &&
      !writeDenied.value[key] &&
      value !== diskSync.get(key)?.text
    ) {
      scheduleSave(key, source, value)
    }
  })
}

// 每个内容区都要挂的接线：内容/双击事件、列选回显、焦点、拖拽、状态条、空内容提示
function mountPane(pane: Pane) {
  panes.push(pane)
  const { key, editor } = pane
  bindContentListener(pane)
  editor.onMouseDown((e) => {
    if (e.event.detail === 2) {
      const event =
        key === 'value' ? 'dblClick' : key === 'result' ? 'mergedDblClick' : 'modifiedDblClick'
      // 换文件走模型交换且旧模型延迟 dispose，闭包捕获的 model 引用会过期，必须取当前模型
      emits(event, pane.model.getValue())
    }
  })
  // 快捷键只作用于当前聚焦的一侧，开关回显后会把两侧拉回同一种模式
  editor.onDidChangeConfiguration((e) => {
    if (e.hasChanged(monaco.editor.EditorOption.columnSelection)) {
      columnSelection.value = !!editor.getOption(monaco.editor.EditorOption.columnSelection)
    }
  })
  editor.onDidFocusEditorText(() => (focusedKey.value = key))
  // 分栏拖拽、窗口缩放都会触发所在栏重排，路径条跟着对齐
  editor.onDidLayoutChange(updateSourceBarGeometry)
  if (!props.readOnly) {
    bindDropSource(editor, key)
  }
  refreshStatusBars.push(
    addCursorPositionWidget(editor, {
      getTheme: () => theme.value,
      getLanguage: () => currentLanguage(key),
      onPickLanguage: (lang) => handlePickLanguage(key, lang),
      onPickTheme: handlePickTheme
    })
  )
  addEmptyHintWidget(editor, buildHintLines(key))
}

// 高度：auto 跟随内容，固定值则按容器宽度收放小地图
function applyHeight() {
  measureAutoHeight = undefined
  const el = editorRef.value
  if (!el) {
    return
  }
  if (String(props.height) === 'auto') {
    const measure = () => {
      const height = Math.max(
        defaultHeight,
        ...editors().map((editor) => editor.getContentHeight())
      )
      el.style.height = `${height}px`
    }
    editors().forEach((editor) => editor.onDidContentSizeChange(measure))
    // 不显示小地图
    applyOptions({ minimap: { enabled: false } })
    measure()
    measureAutoHeight = measure
    return
  }
  el.style.height = props.height
  // 窄容器隐藏小地图，避免遮挡光标位置浮层
  disposeResponsiveMinimap = bindResponsiveMinimap(
    { updateOptions: applyOptions },
    el,
    props.minimap
  )
}

function mount() {
  const el = editorRef.value
  if (!el) {
    return
  }
  initMonacoEnvironment()
  warnUnknownLanguage(props.language)
  const baseOptions = {
    ...defaultDiffOptions,
    ...props.options,
    theme: theme.value,
    readOnly: props.readOnly,
    wordWrap: wordWrap.value ? ('on' as const) : ('off' as const),
    minimap: { enabled: props.minimap },
    lineNumbers: props.lineNumbers ? ('on' as const) : ('off' as const),
    columnSelection: columnSelection.value,
    // 空内容提示由 addEmptyHintWidget 自绘，Monaco 内置的纯文本 placeholder 会重叠
    placeholder: ''
  }
  diffCount.value = 0
  currentDiffIndex.value = 0
  currentBlockIndex.value = 0
  lineChanges = []
  if (isDiff.value) {
    diffHost = monaco.editor.createDiffEditor(el, {
      ...baseOptions,
      renderSideBySide: sideBySide.value,
      // Monaco 默认在差异编辑器窄于 900px 时自行改用统一视图，工具栏按钮就成了骗人的开关
      // （按下去视图不动，窗口缩放却自己换布局），并排/统一只认 sideBySide 这一个状态
      useInlineViewWhenSpaceIsLimited: false,
      originalEditable: !props.readOnly,
      hideUnchangedRegions: { ...defaultDiffOptions.hideUnchangedRegions, enabled: showDiff.value }
    })
    // 单编辑器写的内容就是对比的左侧，切模式不用搬文本
    const original = monaco.editor.createModel(valueText.value, props.language)
    const modified = monaco.editor.createModel(modifiedText.value, props.language)
    diffHost.setModel({ original, modified })
    mountPane({ key: 'value', editor: diffHost.getOriginalEditor(), model: original })
    mountPane({ key: 'modified', editor: diffHost.getModifiedEditor(), model: modified })
    // 差异块上的“接受右侧”按钮靠 uri 找回这两个实例，模型建好才能登记
    unbindDiffAccept = bindDiffAccept(diffHost)
    // 差异编辑器只认 originalEditable，右侧的只读要在两侧编辑器上单独设
    if (props.readOnly) {
      editors().forEach((editor) => editor.updateOptions({ readOnly: true }))
    }
    diffHost.onDidUpdateDiff(() => {
      lineChanges = diffHost?.getLineChanges() || []
      diffCount.value = lineChanges.length
      updateCurrentDiffIndex(focusedKey.value)
      // 差异重算会把折叠状态冲掉，开关还开着就重新收缩一次
      if (showDiff.value) {
        applyShowDiff()
      }
    })
    // 光标位置变化决定当前是第几处差异
    panes.forEach((pane) =>
      pane.editor.onDidChangeCursorPosition(() => updateCurrentDiffIndex(pane.key))
    )
  } else if (isMerge.value) {
    // 三栏合并：Monaco 独立版没有合并编辑器，布局自己拼；三栏都可编辑
    const wrap = document.createElement('div')
    wrap.className = 'merge-panes'
    el.appendChild(wrap)
    const paneEl = () => {
      const pane = document.createElement('div')
      pane.className = 'merge-pane'
      wrap.appendChild(pane)
      return pane
    }
    const leftModel = monaco.editor.createModel(valueText.value, props.language)
    const rightModel = monaco.editor.createModel(modifiedText.value, props.language)
    // 中栏用缓存的历史结果初始化，控制器首算时据此恢复已解决的差异块；为空时走正常重算
    const resultModel = monaco.editor.createModel(resultText.value || '', props.language)
    const leftEditor = monaco.editor.create(paneEl(), { ...baseOptions })
    const centerEditor = monaco.editor.create(paneEl(), { ...baseOptions })
    const rightEditor = monaco.editor.create(paneEl(), { ...baseOptions })
    leftEditor.setModel(leftModel)
    centerEditor.setModel(resultModel)
    rightEditor.setModel(rightModel)
    unbindMergeScroll = bindMergeScrollSync([leftEditor, centerEditor, rightEditor])
    // 控制器构造时会立刻重算差异并填中栏，之后 mountPane 的内容监听才能接住结果回传
    mergeHost = createMergeController(
      leftEditor,
      centerEditor,
      rightEditor,
      leftModel,
      resultModel,
      rightModel
    )
    mergeStats.value = mergeHost.getStats()
    mergeHost.onDidChange(() => {
      if (mergeHost) {
        mergeStats.value = mergeHost.getStats()
        updateCurrentBlockIndex()
      }
    })
    // 与 diff 视图共用「只显示差异行」开关，进视图时按当前开关收起未变更行
    mergeHost.setHideUnchanged(showDiff.value)
    mountPane({ key: 'value', editor: leftEditor, model: leftModel })
    mountPane({ key: 'result', editor: centerEditor, model: resultModel })
    mountPane({ key: 'modified', editor: rightEditor, model: rightModel })
    // 当前块序号跟随中栏光标
    paneOf('result')?.editor.onDidChangeCursorPosition(() => updateCurrentBlockIndex())
    updateCurrentBlockIndex()
    // 控制器在 mountPane 注册内容监听前就填好了中栏，这里把结果手动对齐并回传给页面
    emitContent('result', resultModel.getValue())
  } else {
    const editor = monaco.editor.create(el, {
      ...baseOptions,
      renderLineHighlight: props.readOnly ? 'none' : 'all'
    })
    const model = monaco.editor.createModel(valueText.value, props.language)
    editor.setModel(model)
    if (valueText.value) {
      // 解决创建Model时传入的value与placeholder重叠问题
      model.setValue(valueText.value)
    }
    mountPane({ key: 'value', editor, model })
  }
  // 建栏完成后补一次来源基线：首帧 props.sources 的 watch 触发时栏还不存在
  syncSourceBaselines()
  applyHeight()
  nextTick(updateSourceBarGeometry)
}

function unmount() {
  unbindDiffAccept?.()
  unbindDiffAccept = undefined
  disposeResponsiveMinimap?.()
  disposeResponsiveMinimap = undefined
  measureAutoHeight = undefined
  refreshStatusBars = []
  const models = panes.map((pane) => pane.model)
  window.clearTimeout(diffSwapTimer)
  diffSwapTimer = undefined
  pendingDiffSwap.clear()
  // 合并视图的三个编辑器是自己建的，走下面的 panes 分支；控制器和拼出来的三栏容器要单独收
  unbindMergeScroll?.()
  unbindMergeScroll = undefined
  mergeHost?.dispose()
  mergeHost = undefined
  editorRef.value?.querySelector('.merge-panes')?.remove()
  if (diffHost) {
    // 两侧编辑器归差异编辑器管，它自己会销毁
    diffHost.dispose()
    diffHost = undefined
  } else {
    // 单编辑器的实例是我们建的，不销毁就会一直挂在 monaco 的编辑器注册表里
    panes.forEach((pane) => pane.editor.dispose())
  }
  panes = []
  // 编辑器只回收自己创建的模型，setModel 换进去的要手动销毁，否则每次切模式都漏一个
  models.forEach((model) => model.dispose())
  if (editorRef.value) {
    editorRef.value.style.height = ''
  }
}

function setMode(raw: Mode) {
  // 不在允许列表的模式归一到第一个允许项（props 直接传入非法值时也走这里纠正）
  const value = normalizeMode(raw)
  if (value === mode.value) {
    return
  }
  mode.value = value
  emits('update:mode', value)
  // 旧栏的几何位置对新模式是脏数据，重挂后按新栏重算
  sourceBarRects.value = {}
  unmount()
  mount()
  nextTick(updateSourceBarGeometry)
}

// 全屏整个组件：全屏 editorRef 会把右上角工具栏甩到屏幕外，按钮全点不动
function syncFullscreenState() {
  const active = document.fullscreenElement === rootRef.value
  if (active === isFullscreen.value) {
    return
  }
  isFullscreen.value = active
  // automaticLayout 靠 ResizeObserver 轮询，这里立刻重排一次，免得工具栏和状态条错位
  editors().forEach((editor) => editor.layout())
  measureAutoHeight?.()
}
const handleToggleFullScreen = () => requestToggleFullScreen(rootRef.value)

onMounted(() => {
  mount()
  // 自动换行没有内置命令，shortcuts 里的动作只发通知，由组件翻 ref 让开关和编辑器一起动。
  // 监听挂在自建容器上：两侧内部编辑器都会把通知冒泡到这里，切换模式重挂也不会丢
  editorRef.value?.addEventListener(WORD_WRAP_TOGGLE_EVENT, toggleWordWrap)
  // 保存当前栏快捷键：动作在编辑器里发通知，组件按聚焦栏保存（句柄写回 / 另存为）
  editorRef.value?.addEventListener(SAVE_PANE_SOURCE_EVENT, handleSavePaneSource)
  // 拖拽覆盖层的显隐走捕获阶段：必须赶在编辑器内部 stopPropagation 之前看到事件
  const area = editorRef.value
  area?.addEventListener('dragenter', onDragEnter, true)
  area?.addEventListener('dragover', onDragOverCapture, true)
  area?.addEventListener('dragleave', onDragLeave, true)
  area?.addEventListener('drop', onDropCapture, true)
  document.addEventListener('fullscreenchange', syncFullscreenState)
  window.addEventListener('resize', onWindowResize)
})

onBeforeUnmount(() => {
  const area = editorRef.value
  area?.removeEventListener('dragenter', onDragEnter, true)
  area?.removeEventListener('dragover', onDragOverCapture, true)
  area?.removeEventListener('dragleave', onDragLeave, true)
  area?.removeEventListener('drop', onDropCapture, true)
  editorRef.value?.removeEventListener(WORD_WRAP_TOGGLE_EVENT, toggleWordWrap)
  editorRef.value?.removeEventListener(SAVE_PANE_SOURCE_EVENT, handleSavePaneSource)
  document.removeEventListener('fullscreenchange', syncFullscreenState)
  window.removeEventListener('resize', onWindowResize)
  savingHideTimers.forEach((timer) => clearTimeout(timer))
  savingHideTimers.clear()
  stopSourcePolling()
  unmount()
})

// 粘贴
const handlePaste = (key: PaneKey = 'value') => {
  const pane = paneOf(key)
  if (!pane) {
    return
  }
  useClipboard().pasteTextTo((value) => {
    replaceAllText(pane.editor, value)
    pane.editor.focus()
  })
}
// 复制
const handleCopy = () => {
  const value = paneOf('value')?.model.getValue() || valueText.value
  if (value) {
    useClipboard().copyText(value)
  }
}
// 复制合并结果：中栏编辑过以后以中栏实际内容为准
const handleCopyResult = () => {
  const value = paneOf('result')?.model.getValue() || resultText.value
  if (value) {
    useClipboard().copyText(value)
  }
}
// 另存合并结果：不走保存对话框，直接按固定文件名下载到本地
const handleDownloadResult = () => {
  const value = paneOf('result')?.model.getValue() || resultText.value
  if (!value) {
    message.warning('合并结果为空')
    return
  }
  const url = URL.createObjectURL(new Blob([value], { type: 'text/plain' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = '合并结果.txt'
  anchor.click()
  URL.revokeObjectURL(url)
}
// 文本压缩：逐行去掉首尾空白后拼成一行
const handleCompress = (key: PaneKey = 'value') => {
  const pane = paneOf(key)
  if (!pane) {
    return
  }
  const value = pane.model.getValue()
  const compressed = StrUtil.compress(value)
  if (compressed !== value) {
    replaceAllText(pane.editor, compressed)
  }
  pane.editor.focus()
}
// 清除：对比模式两侧一起清，单编辑器只有当前这一侧
const handleClearText = () => {
  if (!panes.some((pane) => pane.model.getValueLength() > 0)) {
    return
  }
  Modal.confirm({
    title: isMerge.value
      ? '确定清空三栏内容？'
      : isDiff.value
        ? '确定清空两侧内容？'
        : '确定清空编辑器内容？',
    content: '清空后可用 Ctrl/Cmd + Z 撤销',
    okText: '清空',
    cancelText: '取消',
    onOk: () => editors().forEach((editor) => replaceAllText(editor, ''))
  })
}
// 交换内容
const handleSwitch = () => {
  const original = paneOf('value')
  const modified = paneOf('modified')
  if (!original || !modified) {
    return
  }
  const value = original.model.getValue()
  replaceAllText(original.editor, modified.model.getValue())
  replaceAllText(modified.editor, value)
}
// diff 工具栏整文件接受：一侧内容覆盖另一侧，走内容事件链路（页面 v-model 更新 + 自动保存写回）
const handleAcceptAllSide = (from: 'left' | 'right') => {
  const source = from === 'left' ? paneOf('value') : paneOf('modified')
  const target = from === 'left' ? paneOf('modified') : paneOf('value')
  if (!source || !target) {
    return
  }
  replaceAllText(target.editor, source.model.getValue())
}
// 置顶/置底：滚当前聚焦的编辑器，没聚焦过就滚第一栏。
// Monaco 的 setScrollTop 本身没有动画，这里用 rAF 缓动做过渡；同编辑器连点时旧动画按代数失效，最新一次生效
const scrollGenerations = new WeakMap<monaco.editor.IStandaloneCodeEditor, number>()
const handleScrollEdge = (edge: 'top' | 'bottom') => {
  const editor = getFocusedEditor() ?? panes[0]?.editor
  if (!editor) {
    return
  }
  const from = editor.getScrollTop()
  const to = edge === 'top' ? 0 : editor.getContentHeight()
  if (from === to) {
    return
  }
  const generation = (scrollGenerations.get(editor) ?? 0) + 1
  scrollGenerations.set(editor, generation)
  const start = performance.now()
  const duration = 200
  const step = (now: number) => {
    if (scrollGenerations.get(editor) !== generation) {
      return
    }
    const p = Math.min((now - start) / duration, 1)
    editor.setScrollTop(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))))
    if (p < 1) {
      requestAnimationFrame(step)
    }
  }
  requestAnimationFrame(step)
}

// ---------- 文件来源：拖入/选择文件、路径展示、自动写回 ----------

const paneSourceLabel = (key: PaneKey) =>
  key === 'value'
    ? mode.value === 'edit'
      ? '文件'
      : '左侧'
    : key === 'modified'
      ? '右侧'
      : '合并结果'

// 当前模式实际存在的栏（按视觉顺序）：diff 下没有合并结果栏，残留的 result 来源不显示
const activePaneKeys = computed<PaneKey[]>(() =>
  mode.value === 'merge'
    ? ['value', 'result', 'modified']
    : mode.value === 'diff'
      ? ['value', 'modified']
      : ['value']
)

const sourceItems = computed(() =>
  activePaneKeys.value
    .filter((key) => paneSources.value[key])
    .map((key) => ({
      key,
      label: paneSourceLabel(key),
      source: paneSources.value[key] as FileSource
    }))
)

// 路径条按栏对齐：每个 chip 覆盖所在栏的宽度（grid 列宽按栏的实时几何生成，分栏拖拽、
// 窗口缩放都跟着重算）。有栏拿不到真实几何时整条退回 flex 平铺
const sourceBarRef = ref<HTMLElement>()
const sourceBarRects = ref<Partial<Record<PaneKey, { left: number; width: number }>>>({})
const updateSourceBarGeometry = () => {
  const bar = sourceBarRef.value
  if (!bar) {
    sourceBarRects.value = {}
    return
  }
  const barRect = bar.getBoundingClientRect()
  // 统一视图下原始侧只剩一条行号槽（实测 42px），按它排 grid 会把 chip 挤成竖排；
  // 两栏各占一半、三栏各占三分之一，四分之一宽以下的不算真正的分栏
  const minColumnWidth = barRect.width / 4
  const rects: Partial<Record<PaneKey, { left: number; width: number }>> = {}
  panes.forEach((pane) => {
    const rect = pane.editor.getDomNode()?.getBoundingClientRect()
    if (rect && rect.width >= minColumnWidth) {
      rects[pane.key] = { left: rect.left - barRect.left, width: rect.width }
    }
  })
  sourceBarRects.value = rects
}
// 栏与栏之间有 Monaco 中缝 gutter（如 diff 双栏间 35px），grid 模板要插间隔列，
// chip 用显式 gridColumn 跳过间隔列，才能逐像素对齐各栏
const sourceBarLayout = computed(() => {
  const rects = sourceBarRects.value
  const items = sourceItems.value
  if (!items.length || !items.every((item) => rects[item.key])) {
    return undefined
  }
  const columns: string[] = []
  const chipColumns: Partial<Record<PaneKey, string>> = {}
  let prev: { left: number; width: number } | undefined
  for (const item of items) {
    const rect = rects[item.key]!
    if (prev) {
      const gap = Math.round(rect.left - prev.left - prev.width)
      if (gap > 0) {
        columns.push(`${gap}px`)
      }
    }
    chipColumns[item.key] = `${columns.length + 1}`
    columns.push(`${rect.width}px`)
    prev = rect
  }
  return {
    bar: {
      display: 'grid',
      gridTemplateColumns: columns.join(' '),
      paddingLeft: `${rects[items[0].key]!.left}px`
    },
    chipColumns
  }
})
watch(sourceItems, () => nextTick(updateSourceBarGeometry))

// 写回防抖：同一栏连续变更只保留最后一次
const WRITE_DELAY = 600
const saveTimers = new Map<PaneKey, number>()
const scheduleSave = (key: PaneKey, source: FileSource, text: string) => {
  const handle = source.handle
  if (!handle) {
    return
  }
  const timer = saveTimers.get(key)
  if (timer) {
    clearTimeout(timer)
  }
  saveTimers.set(
    key,
    window.setTimeout(() => {
      saveTimers.delete(key)
      void autoSavePane(key, source, text)
    }, WRITE_DELAY)
  )
}

// 自动保存一栏内容。缺浏览器写授权时申请授权弹框：防抖保存离输入过去不远，
// 通常还带着 transient activation，浏览器能弹出授权框让用户点"允许"，允许后直接补写这次内容；
// 被拒绝或没有手势弹不出框则记为拒绝态，暂停反复弹框（锁图标重新开启时复位）
const autoSavePane = async (key: PaneKey, source: FileSource, text: string) => {
  const handle = source.handle
  if (!handle) {
    return
  }
  setPaneSaving(key, 'auto')
  try {
    let ok = await writeSourceText(handle, text)
    let denyReason = ''
    if (!ok && !writeDenied.value[key]) {
      denyReason = (await ensureWritePermission(handle)) ?? ''
      if (!denyReason) {
        ok = await writeSourceText(handle, text)
        if (ok) {
          handleGranted.value[key] = true
        }
      }
    }
    clearPaneSaving(key)
    if (ok) {
      try {
        // 记下写回后的磁盘签名，轮询不会把自己的写入当成外部修改
        const file = await handle.getFile()
        diskSync.set(key, { sig: fileSignature(file), text, path: source.path })
        paneDirty.value[key] = false
      } catch {
        /* 签名拿不到只影响下次比对精度 */
      }
      emits('sourceSaved', { key, source, content: text })
      return
    }
    emits('sourceSaveError', { key, source, error: new Error('写权限被拒绝') })
    if (!writeDenied.value[key]) {
      // 只在第一次失败时提示并记为拒绝态，之后的输入不再反复弹框/报错
      writeDenied.value[key] = true
      handleGranted.value[key] = false
      message.error(
        `「${source.path}」没有写权限，自动保存已暂停（${denyReason || '未授权'}），点锁图标或刷新按钮可重新授权`
      )
    }
  } catch (e) {
    clearPaneSaving(key)
    message.error(`「${source.path}」自动保存失败：${(e as Error)?.message || e}`)
    emits('sourceSaveError', { key, source, error: e as Error })
  }
}

// 轮询磁盘变更：其他编辑器改了文件后回灌编辑器；本地有未保存修改时让本地赢。
// 间隔短（300ms），但轮询是异步的：读文件一旦慢于间隔（网络盘/慢盘），setInterval 的
// tick 会重叠堆积、读请求越滚越多，所以在途守卫保证同一时刻只有一个轮询在跑
const POLL_INTERVAL = 300
let pollTimer: number | undefined
let pollInFlight = false
const pollExternalChanges = async () => {
  if (pollInFlight) {
    return
  }
  pollInFlight = true
  try {
    await pollSources()
  } finally {
    pollInFlight = false
  }
}
const pollSources = async () => {
  for (const item of sourceItems.value) {
    const handle = item.source.handle
    const pane = paneOf(item.key)
    if (!handle || !pane || props.readOnly) {
      continue
    }
    const state = diskSync.get(item.key)
    let file: File
    try {
      file = await handle.getFile()
    } catch {
      // 读授权不在 granted 态（重启后 prompt）：跳过回灌，点刷新/权限图标补授权后自动恢复
      continue
    }
    const sig = fileSignature(file)
    if (state?.sig === sig) {
      continue
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      continue
    }
    diskSync.set(item.key, { sig, text, path: item.source.path })
    const current = pane.model.getValue()
    if (text === current) {
      paneDirty.value[item.key] = false
      continue
    }
    // 编辑器有未保存的本地修改（和上次同步的磁盘内容对不上）时不回灌，下次自动保存会覆盖磁盘；
    // 基线属于别的文件（刚换过来还没对齐）时谈不上本地修改，直接回灌
    if (state && state.path === item.source.path && current !== state.text) {
      continue
    }
    // 合并模式回灌左右栏：先把中栏登记为参照，重建时按参照反推块决策（中栏文本本身不会被重写）
    if (isMerge.value && item.key !== 'result') {
      mergeHost?.setReference()
    }
    replaceAllText(pane.editor, text)
    emitContent(item.key, text)
  }
}
const stopSourcePolling = () => {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = undefined
  }
}
watch(
  () => sourceItems.value.some((item) => item.source.handle),
  (needed) => {
    if (needed && !pollTimer) {
      pollTimer = window.setInterval(pollExternalChanges, POLL_INTERVAL)
    }
    if (!needed) {
      stopSourcePolling()
    }
  },
  { immediate: true }
)

// 切换自动保存开关：关闭只是应用层暂停自动写回（浏览器授权无法用 JS 撤销）；
// 再次开启时复位拒绝态并尝试补授权（点击自带用户手势，缺授权就弹浏览器授权框），
// 弹不出/被拒也不阻塞开关——之后的自动保存仍会尝试申请。
// 读与写无关：轮询回灌/刷新走 read 权限，不受此开关影响
const handleTogglePermission = async (key: PaneKey) => {
  const source = paneSources.value[key]
  if (!source?.handle || props.readOnly) {
    return
  }
  if (!writePaused.value[key]) {
    writePaused.value[key] = true
    return
  }
  writePaused.value[key] = false
  writeDenied.value[key] = false
  const deny = handleGranted.value[key] !== true ? await ensureWritePermission(source.handle) : null
  if (deny) {
    handleGranted.value[key] = false
    message.error(`「${source.path}」没有获得写权限（${deny}）`)
  } else {
    handleGranted.value[key] = true
  }
}

const handleRefreshSource = async (key: PaneKey) => {
  const source = paneSources.value[key]
  if (!source?.handle || props.readOnly) {
    return
  }
  // 读不要求写授权：缺读授权时只申请 read（点击自带用户手势）
  if (!(await ensureReadPermission(source.handle))) {
    message.error(`「${source.path}」没有读取权限`)
    return
  }
  try {
    const file = await source.handle.getFile()
    const text = await file.text()
    diskSync.set(key, { sig: fileSignature(file), text, path: source.path })
    paneDirty.value[key] = false
    const pane = paneOf(key)
    if (pane) {
      // 合并模式重载左右栏：先把中栏登记为参照，随后由内容变化触发的重建按参照反推块决策
      if (isMerge.value && key !== 'result') {
        mergeHost?.setReference()
      }
      replaceAllText(pane.editor, text)
      emitContent(key, text)
    }
  } catch (e) {
    message.error(`「${source.path}」读取失败：${(e as Error)?.message || e}`)
  }
}

// 解除文件来源：取消未落盘的防抖写回，清空该栏内容和路径条
const handleCloseSource = (key: PaneKey) => {
  const timer = saveTimers.get(key)
  if (timer) {
    clearTimeout(timer)
    saveTimers.delete(key)
  }
  paneDirty.value[key] = false
  resetPaneSaving(key)
  setSource(key, undefined)
  const pane = paneOf(key)
  if (pane) {
    replaceAllText(pane.editor, '')
    emitContent(key, '')
  }
}

// 快捷键保存当前聚焦栏：有句柄写回来源文件（键盘事件自带用户手势，可弹浏览器授权框），
// 没有句柄弹另存为并绑成该栏来源，后续保存与自动写回都落到这个文件
const handleSavePaneSource = async () => {
  if (props.readOnly) {
    return
  }
  const key = focusedKey.value
  const pane = paneOf(key)
  if (!pane) {
    return
  }
  const text = pane.model.getValue()
  const source = paneSources.value[key]
  if (source?.handle) {
    const handle = source.handle
    setPaneSaving(key, 'manual')
    try {
      const deny = await ensureWritePermission(handle)
      if (deny) {
        message.error(`「${source.path}」没有写权限，保存失败（${deny}）`)
        return
      }
      // 只清写回开始前挂起的防抖（内容已过期）；保存期间的新输入会重新排定，不能误清
      const pending = saveTimers.get(key)
      const ok = await writeSourceText(handle, text)
      if (!ok) {
        message.error(`「${source.path}」保存失败`)
        return
      }
      if (saveTimers.get(key) === pending) {
        clearTimeout(pending)
        saveTimers.delete(key)
      }
      const file = await handle.getFile()
      diskSync.set(key, { sig: fileSignature(file), text, path: source.path })
      paneDirty.value[key] = false
      emits('sourceSaved', { key, source, content: text })
      message.success(`已保存到「${source.path}」`)
    } catch (e) {
      message.error(`「${source.path}」保存失败：${(e as Error)?.message || e}`)
    } finally {
      clearPaneSaving(key)
    }
    return
  }
  setPaneSaving(key, 'manual')
  try {
    const handle = await saveTextFile(text, `${paneSourceLabel(key)}.txt`)
    if (!handle) {
      // 取消了对话框，或浏览器退回了下载兜底（拿不到句柄，不绑来源）
      return
    }
    if (!props.manageSources) {
      // 来源管理关闭的页面（比较页）只落盘，不把句柄绑成来源
      message.success(`已保存到「${handle.name}」`)
      return
    }
    const newSource: FileSource = { path: handle.name, handle }
    setSource(key, newSource)
    // 与选文件一致：写开关默认关，要自动写回再点锁图标授权
    handleGranted.value[key] = false
    const file = await handle.getFile()
    diskSync.set(key, { sig: fileSignature(file), text, path: newSource.path })
    paneDirty.value[key] = false
    const lang = langForFileName(handle.name)
    if (lang) {
      applyLanguage(lang)
      emits('update:language', lang)
    }
    emits('sourceChange', { key, source: newSource, content: text })
    message.success(`已保存到「${handle.name}」`)
  } catch (e) {
    message.error(`另存为失败：${(e as Error)?.message || e}`)
  } finally {
    clearPaneSaving(key)
  }
}

// 记录/更新某一栏的文件来源并通知页面
const setSource = (key: PaneKey, source?: FileSource) => {
  if (!source) {
    diskSync.delete(key)
    delete handleGranted.value[key]
  }
  paneSources.value = { ...paneSources.value, [key]: source }
  emits('update:sources', { ...paneSources.value })
  // 状态图标需要真实授权态：queryPermission 只查询不弹框；异步回来时调用方可能已显式
  // 设置过（如选文件后写开关默认关），不再覆盖
  if (source?.handle && handleGranted.value[key] === undefined) {
    queryWritePermission(source.handle).then((granted) => {
      if (handleGranted.value[key] === undefined) {
        handleGranted.value[key] = granted
      }
    })
  }
}

// 选择/拖入的文件落到某一栏：内容替换、按扩展名切语言、登记来源
const applyFileToPane = (key: PaneKey, picked: FileSource & { text: string; sig: string }) => {
  const pane = paneOf(key)
  if (!pane) {
    return
  }
  if (!props.manageSources) {
    // 来源管理关闭的页面只取内容与语言，不绑句柄
    replaceAllText(pane.editor, picked.text)
    const lang = langForFileName(picked.path)
    if (lang) {
      applyLanguage(lang)
      emits('update:language', lang)
    }
    return
  }
  // 必须先换来源再换内容：内容变更事件触发防抖写回时，写的是新文件而不是旧来源
  const source: FileSource = { path: picked.path, handle: picked.handle }
  setSource(key, source)
  if (picked.handle) {
    diskSync.set(key, { sig: picked.sig, text: picked.text, path: picked.path })
    paneDirty.value[key] = false
    // 读自动生效（轮询回灌/刷新都走 read 权限），写回必须用户点图标单独授权
    handleGranted.value[key] = false
  }
  replaceAllText(pane.editor, picked.text)
  const lang = langForFileName(picked.path)
  if (lang) {
    applyLanguage(lang)
    emits('update:language', lang)
  }
  emits('sourceChange', { key, source, content: picked.text })
  pane.editor.focus()
}

const handlePickFile = async (key: PaneKey) => {
  if (props.readOnly) {
    return
  }
  const picked = await pickTextFile()
  if (picked) {
    applyFileToPane(key, picked)
  }
}

// 拖到哪个分栏，覆盖层就罩住哪个分栏的编辑器区域
const dropOverlayFor = (node: HTMLElement) => {
  const area = editorRef.value?.getBoundingClientRect()
  const rect = node.getBoundingClientRect()
  if (!area || !rect.width) {
    return undefined
  }
  return {
    left: `${rect.left - area.left}px`,
    top: `${rect.top - area.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    right: 'auto',
    bottom: 'auto'
  }
}

// 两文件拖入对比/合并视图：覆盖层是一整块，落下后依次进左右栏（中栏是合并结果，不参与）
const isPairDrag = computed(() => mode.value !== 'edit' && dropCount.value === 2)
const dropOverlayText = computed(() => {
  if (dropCount.value > 2) {
    return '最多支持拖入两个文件'
  }
  if (mode.value === 'edit') {
    return dropCount.value > 1 ? '仅支持拖入单个文件' : '释放鼠标打开文件'
  }
  return isPairDrag.value ? '释放鼠标载入左右两栏' : '释放鼠标打开文件'
})
const dropOverlayIcon = computed(() => (dropCount.value >= 2 ? 'tabler:files' : 'tabler:file-plus'))

// 每栏编辑器接管 drop：拿到句柄的文件具备后续自动写回能力
const bindDropSource = (editor: monaco.editor.IStandaloneCodeEditor, key: PaneKey) => {
  const node = editor.getDomNode()
  node?.addEventListener('dragenter', (e) => {
    // 分栏内部的嵌套元素也会冒泡 dragenter，relatedTarget 还在本栏里说明只是栏内移动
    if (node.contains(e.relatedTarget as Node)) {
      return
    }
    // 双文件拖入时不按栏高亮，保持整块覆盖层
    if (isPairDrag.value) {
      dropPaneKey.value = undefined
      dropOverlayStyle.value = undefined
      return
    }
    dropPaneKey.value = key
    dropOverlayStyle.value = dropOverlayFor(node)
  })
  node?.addEventListener('dragleave', (e) => {
    if (dropPaneKey.value === key && !node.contains(e.relatedTarget as Node)) {
      dropPaneKey.value = undefined
    }
  })
  node?.addEventListener('dragover', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  node?.addEventListener('drop', (e) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepth = 0
    dropActive.value = false
    dropPaneKey.value = undefined
    handlePaneDrop(e, key)
  })
}

const handlePaneDrop = async (e: DragEvent, key: PaneKey) => {
  const pickedList = await readDropSources(e, mode.value === 'edit' ? 1 : 2)
  if (!pickedList?.length) {
    return
  }
  if (pickedList.length === 1) {
    applyFileToPane(key, pickedList[0])
    return
  }
  // 两个文件依次进左右栏，与拖入位置无关
  applyFileToPane('value', pickedList[0])
  applyFileToPane('modified', pickedList[1])
}

// 覆盖层显隐：事件挂在容器上用捕获阶段，编辑器内部的 stopPropagation 不会拦住它
const hasDragFiles = (e: DragEvent) => !!e.dataTransfer?.types?.includes('Files')
const onDragEnter = (e: DragEvent) => {
  if (props.readOnly || !hasDragFiles(e)) {
    return
  }
  dragDepth += 1
  dropCount.value = dragFileCount(e)
  dropActive.value = true
}
const onDragOverCapture = (e: DragEvent) => {
  if (hasDragFiles(e)) {
    e.preventDefault()
  }
}
const onDragLeave = () => {
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) {
    dropActive.value = false
    dropPaneKey.value = undefined
  }
}
const onDropCapture = () => {
  dragDepth = 0
  dropActive.value = false
  dropPaneKey.value = undefined
}

// 页面驱动整体决策的唯一入口（合并模式下页面级接受后同步中栏状态），与工具栏「全部取左/右」同链路；
// force 用于页面级接受：已决到另一侧的块也要翻转；非合并模式 mergeHost 不存在，静默无操作
defineExpose({
  resolveAll: (side: 'left' | 'right', force?: boolean) => mergeHost?.resolveAll(side, force)
})
</script>

<template>
  <div
    ref="rootRef"
    class="a-monaco-editor-root"
    :class="{ 'is-fullscreen': isFullscreen }"
    :data-theme="isDarkTheme(theme) ? 'dark' : 'light'"
  >
    <!-- 手机宽度下工具栏一行放不下，允许换行才不会把整页撑出横向滚动 -->
    <a-flex gap="middle" align="center" justify="space-between" wrap="wrap" style="margin-bottom: 8px">
      <a-space v-if="showTool" wrap style="margin-bottom: unset">
        <!-- 公共按钮：两种模式通用 -->
        <a-segmented
          v-if="modeOptions.length > 1"
          :value="mode"
          :options="modeOptions"
          @change="(value) => setMode(value as Mode)"
          size="small"
        />
        <a-tooltip :title="`自动换行（${TOGGLE_WORD_WRAP_HINT}）`">
          <ActionLink label="自动换行" :aria-pressed="wordWrap" @click="wordWrap = !wordWrap">
            <icon icon="mdi:wrap" />
          </ActionLink>
        </a-tooltip>
        <a-tooltip :title="`列选择模式（${TOGGLE_COLUMN_SELECTION_HINT}）`">
          <ActionLink
            label="列选择模式"
            :aria-pressed="columnSelection"
            @click="columnSelection = !columnSelection"
          >
            <icon icon="uix:column-select" />
          </ActionLink>
        </a-tooltip>
        <a-tooltip
          v-if="!readOnly"
          :title="isMerge ? '清空三栏内容' : isDiff ? '清空两侧内容' : '清除编辑器内容'"
        >
          <ActionLink :label="isMerge || isDiff ? '清空' : '清除'" @click="handleClearText()">
            <icon icon="lucide:trash" />
          </ActionLink>
        </a-tooltip>
        <a-tooltip :title="isFullscreen ? '退出全屏' : '全屏'">
          <ActionLink
            :label="isFullscreen ? '退出全屏' : '全屏'"
            :aria-pressed="isFullscreen"
            @click="handleToggleFullScreen()"
          >
            <icon icon="bx:expand" />
          </ActionLink>
        </a-tooltip>
        <ShortcutHelp ref="shortcutHelpRef" :get-editor="getFocusedEditor" />
        <a-divider type="vertical" class="divider-border-obvious" />
        <!-- editor 按钮：只作用于单编辑器的内容 -->
        <template v-if="mode === 'edit'">
          <a-tooltip title="粘贴">
            <ActionLink v-if="!readOnly" label="粘贴" @click="handlePaste('value')">
              <icon icon="tabler:clipboard" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="复制">
            <ActionLink label="复制" @click="handleCopy()">
              <icon icon="tabler:copy" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="文本压缩">
            <ActionLink v-if="!readOnly" label="文本压缩" @click="handleCompress()">
              <icon icon="material-symbols:compress" />
            </ActionLink>
          </a-tooltip>
        </template>
        <!-- diffEditor 按钮：两侧对照才需要的导航与操作 -->
        <template v-else-if="isDiff">
          <a-space v-if="diffCount > 0 || hasContent" :size="2">
            <a-tooltip title="上一处差异">
              <ActionLink label="上一处差异" @click="diffHost?.goToDiff('previous')">
                <icon icon="material-symbols:chevron-left" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip title="差异个数">
              <span class="un-select" :class="diffCount > 0 ? 'diff-exist' : 'diff-none'">
                <icon icon="boxicons:not-equal" v-if="diffCount > 0" />
                <icon icon="boxicons:equal" v-else />
                {{ currentDiffLabel }}
              </span>
            </a-tooltip>
            <a-tooltip title="下一处差异">
              <ActionLink label="下一处差异" @click="diffHost?.goToDiff('next')">
                <icon icon="material-symbols:chevron-right" />
              </ActionLink>
            </a-tooltip>
            <a-divider type="vertical" />
            <a-tooltip title="接受左侧全部差异">
              <ActionLink label="接受左侧全部差异" @click="handleAcceptAllSide('left')">
                <icon icon="material-symbols:keyboard-double-arrow-right" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip title="接受右侧全部差异">
              <ActionLink label="接受右侧全部差异" @click="handleAcceptAllSide('right')">
                <icon icon="material-symbols:keyboard-double-arrow-left" />
              </ActionLink>
            </a-tooltip>
          </a-space>
          <a-tooltip :title="showDiff ? '显示全部行' : '显示差异行'">
            <ActionLink label="只显示差异行" :aria-pressed="showDiff" @click="showDiff = !showDiff">
              <icon icon="material-symbols:compress" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip :title="sideBySide ? '统一视图' : '并排视图'">
            <ActionLink label="并排视图" :aria-pressed="sideBySide" @click="toggleSideBySide">
              <icon icon="rivet-icons:sidebyside" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="交换内容">
            <ActionLink label="交换内容" @click="handleSwitch()">
              <icon icon="tabler:replace" />
            </ActionLink>
          </a-tooltip>
        </template>
        <!-- merge 按钮：差异块导航与未决计数，批量决策，逐块决策按钮在行内悬停区 -->
        <template v-else>
          <template v-if="mergeStats.total > 0 || hasContent">
            <a-space :size="2">
              <a-tooltip title="上一处差异">
                <ActionLink label="上一处差异" @click="mergeHost?.goToBlock('previous')">
                  <icon icon="material-symbols:chevron-left" />
                </ActionLink>
              </a-tooltip>
              <a-tooltip title="差异个数">
                <span class="un-select" :class="mergeStats.total > 0 ? 'diff-exist' : 'diff-none'">
                  <icon icon="boxicons:not-equal" v-if="mergeStats.total > 0" />
                  <icon icon="boxicons:equal" v-else />
                  {{ currentBlockLabel }}
                </span>
              </a-tooltip>
              <a-divider type="vertical" />
              <a-tooltip title="待合并个数">
                <span
                  class="un-select"
                  :class="mergeStats.pending > 0 ? 'diff-exist' : 'diff-none'"
                >
                  <a-tag :color="mergeStats.pending > 0 ? 'error' : 'success'" :bordered="false">
                    {{ mergeStats.pending }}
                  </a-tag>
                </span>
              </a-tooltip>
              <a-tooltip title="下一处差异">
                <ActionLink label="下一处差异" @click="mergeHost?.goToBlock('next')">
                  <icon icon="material-symbols:chevron-right" />
                </ActionLink>
              </a-tooltip>
            </a-space>
            <a-tooltip title="接受左侧全部差异">
              <ActionLink label="接受左侧全部差异" @click="mergeHost?.resolveAll('left', true)">
                <icon icon="material-symbols:keyboard-double-arrow-right" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip title="接受右侧全部差异">
              <ActionLink label="接受右侧全部差异" @click="mergeHost?.resolveAll('right', true)">
                <icon icon="material-symbols:keyboard-double-arrow-left" />
              </ActionLink>
            </a-tooltip>
          </template>
          <a-tooltip :title="showDiff ? '显示全部行' : '显示差异行'">
            <ActionLink label="只显示差异行" :aria-pressed="showDiff" @click="showDiff = !showDiff">
              <icon icon="material-symbols:compress" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="复制合并结果">
            <ActionLink label="复制结果" @click="handleCopyResult()">
              <icon icon="tabler:copy" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="另存合并结果">
            <ActionLink label="另存结果" @click="handleDownloadResult()">
              <icon icon="tabler:download" />
            </ActionLink>
          </a-tooltip>
        </template>
      </a-space>
      <slot name="title" />
    </a-flex>
    <!-- 磁盘文件来源栏：grid 列宽按各栏几何生成使路径条与所在栏对齐，无来源时整行不渲染 -->
    <div
      v-if="sourceItems.length"
      ref="sourceBarRef"
      class="a-monaco-source-bar"
      :class="{ 'is-aligned': !!sourceBarLayout }"
      :style="sourceBarLayout?.bar"
    >
      <span
        v-for="item in sourceItems"
        :key="item.key"
        class="a-monaco-source-chip"
        :style="
          sourceBarLayout?.chipColumns[item.key]
            ? { gridColumn: sourceBarLayout.chipColumns[item.key] }
            : undefined
        "
      >
        <icon icon="tabler:file" :size="14" class="a-monaco-source-icon" />
        <span class="a-monaco-source-path" :title="item.source.path">{{ item.source.path }}</span>
        <template v-if="item.source.handle && !readOnly">
          <!-- 保存状态：未保存=一个点，保存进行中=文字提示，已保存/与文件一致不显示 -->
          <span v-if="paneSaving[item.key]" class="a-monaco-save-state">
            {{ paneSaving[item.key] === 'auto' ? '自动保存中...' : '保存中...' }}
          </span>
          <span
            v-else-if="paneDirty[item.key]"
            class="a-monaco-save-state is-dot"
            title="有未保存的修改"
          >
            <a-tooltip title="有未保存的修改">
              <span class="a-monaco-save-dot" />
            </a-tooltip>
          </span>
          <a-tooltip :title="writePaused[item.key] ? '开启自动保存' : '关闭自动保存'">
            <ActionLink
              label="切换文件写权限"
              class="a-monaco-source-status"
              :aria-pressed="!writePaused[item.key]"
              :class="{ 'is-denied': writePaused[item.key] || handleGranted[item.key] === false }"
              @click="handleTogglePermission(item.key)"
            >
              <icon :icon="writePaused[item.key] ? 'tabler:lock' : 'tabler:lock-open'" :size="14" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="重载磁盘文件">
            <ActionLink
              label="刷新文件"
              class="a-monaco-source-pick"
              @click="handleRefreshSource(item.key)"
            >
              <icon icon="tabler:refresh" :size="14" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip v-if="manageSources" title="选择文件">
            <ActionLink
              :label="sourceItems.length > 1 ? `选择文件（${item.label}）` : '选择文件'"
              class="a-monaco-source-pick"
              @click="handlePickFile(item.key)"
            >
              <icon icon="tabler:folder-open" :size="14" />
            </ActionLink>
          </a-tooltip>
        </template>
        <!-- 这条提示最长，居中的浮层会顶出视口右缘触发横向滚动条，滚动条来回出现让 Monaco 反复重排（肉眼即闪烁），
             所以靠右对齐浮层，让它始终落在视口内 -->
        <a-tooltip
          v-if="manageSources && !readOnly"
          :title="item.source.handle ? '解除文件句柄并清空当前栏内容' : '移除文件并清空当前栏内容'"
          placement="topRight"
        >
          <ActionLink
            label="解除文件"
            class="a-monaco-source-pick"
            @click="handleCloseSource(item.key)"
          >
            <icon icon="tabler:x" :size="14" />
          </ActionLink>
        </a-tooltip>
      </span>
    </div>
    <div class="a-monaco-editor-area">
      <div ref="editorRef" v-bind="$attrs" class="a-monaco-editor" />
      <!-- 拖入文件覆盖层：单文件只罩住当前悬停的分栏；对比/合并视图双文件时整块提示。
           纯视觉提示，不拦截指针，落下时由编辑器各自的 drop 处理 -->
      <div
        v-if="dropActive && !readOnly && (dropPaneKey || isPairDrag)"
        class="a-monaco-drop-overlay"
        :class="{ 'is-pair': isPairDrag }"
        :style="dropPaneKey ? dropOverlayStyle : undefined"
      >
        <icon :icon="dropOverlayIcon" :size="28" />
        <span>{{ dropOverlayText }}</span>
      </div>
      <!-- 右下角悬浮按钮：置顶/置底，默认半透明悬浮不透明 -->
      <div class="a-monaco-jump-btns">
        <button
          class="a-monaco-jump-btn"
          type="button"
          title="置顶"
          @click="handleScrollEdge('top')"
        >
          <icon icon="material-symbols:vertical-align-top" />
        </button>
        <button
          class="a-monaco-jump-btn"
          type="button"
          title="置底"
          @click="handleScrollEdge('bottom')"
        >
          <icon icon="material-symbols:vertical-align-bottom" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 磁盘文件来源栏：在工具栏与编辑区之间展示路径，含只读标识、刷新与选择文件按钮；
   is-aligned 时由 inline style 的 grid 列宽按各栏几何铺排，chip 铺满所在列 */
.a-monaco-source-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.a-monaco-source-bar.is-aligned {
  /* grid 列模板自带栏间间隔，flex 的 gap 会叠加进来破坏逐像素对齐 */
  gap: 0;
}
.a-monaco-source-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  padding: 2px 8px;
  border: 1px solid var(--af-border);
  border-bottom: none;
  font-size: 12px;
  line-height: 1.5;
}
.a-monaco-source-icon {
  flex-shrink: 0;
  white-space: nowrap;
  color: var(--af-text-secondary);
}
/* 句柄授权状态：绿=可自动保存，锁=未授权 */
.a-monaco-source-status {
  display: inline-flex;
  flex-shrink: 0;
  white-space: nowrap;
  color: var(--af-success);
}
.a-monaco-source-status.is-denied {
  color: var(--af-text-secondary);
}
/* 保存状态：未保存是一个圆点，保存进行中是文字提示 */
.a-monaco-save-state {
  flex-shrink: 0;
  color: var(--af-text-secondary);
  white-space: nowrap;
}
.a-monaco-save-state.is-dot {
  display: inline-flex;
  align-items: center;
}
.a-monaco-save-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: var(--af-warning);
}
/* 全路径展示：放不下时换行而不是截断 */
.a-monaco-source-path {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--af-text);
}
.a-monaco-source-pick {
  display: inline-flex;
  flex-shrink: 0;
  /* chip 有富余宽度时按钮贴到所在栏的右缘 */
  margin-left: auto;
  color: var(--af-text);
}
.a-monaco-source-pick:hover {
  color: var(--af-primary);
}

.diff-exist {
  color: var(--af-danger);
}

.diff-none {
  color: var(--af-success);
}

/* 工具栏里的开关型按钮：用选中态表达开/关，不再用 Switch */
.a-monaco-editor-root a[aria-pressed] {
  display: inline-flex;
  align-items: center;
  padding: 2px 6px;
  border-radius: 4px;
  color: var(--af-text);
}
.a-monaco-editor-root a[aria-pressed]:hover {
  background-color: var(--af-surface-hover);
}
.a-monaco-editor-root a[aria-pressed='true'] {
  color: var(--af-toggle-on-text);
  background-color: var(--af-toggle-on-bg);
}
</style>
